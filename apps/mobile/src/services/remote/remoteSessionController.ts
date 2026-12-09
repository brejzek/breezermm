import {
  type ClipboardPolicyState,
  INITIAL_CLIPBOARD_POLICY,
} from './clipboardSync';
import type { InputCapabilitiesSnapshot } from './inputCapabilities';
import type { MonitorStateSnapshot } from './monitorManager';
import type { QualityPreset } from './qualityManager';
import type {
  ConnectionMetrics,
  RemoteSessionState,
  SessionEndedError,
} from './types';
import {
  type RemoteCursorState,
  type RemoteDesktopSessionHandle,
  type StartRemoteDesktopDeps,
  startRemoteDesktopSession,
} from './webrtcSession';

/**
 * Independent remote desktop session owner that lives outside React component
 * mount/unmount lifecycles.
 *
 * Phase 3 hardening:
 *  - Prevents duplicate sessions when `ensureSession` is called concurrently
 *    for the same `deviceId` (`inFlightStart`).
 *  - Isolates device switches (disconnecting any prior device's session).
 *  - Tracks clipboard policy & quality preset across layout/reconnect cycles.
 */

export type InputMode = 'trackpad' | 'direct';

export interface RemoteControllerSnapshot {
  deviceId: string | null;
  deviceName: string | null;
  sessionState: RemoteSessionState;
  streamUrl: string | null;
  metrics: ConnectionMetrics | null;
  monitors: MonitorStateSnapshot;
  capabilities: InputCapabilitiesSnapshot | null;
  clipboard: ClipboardPolicyState;
  qualityPreset: QualityPreset;
  remoteCursor: RemoteCursorState | null;
  notice: string | null;
  errorMessage: string | null;
  isTerminalEnd: boolean;
  inputMode: InputMode;
  inputModeUserSelected: boolean;
  dragLocked: boolean;
  dedicatedTrackpadVisible: boolean;
  pointerSensitivity: number;
}

const EMPTY_MONITORS: MonitorStateSnapshot = {
  monitors: [],
  activeIndex: 0,
  remoteWidth: 0,
  remoteHeight: 0,
};

function initialSnapshot(): RemoteControllerSnapshot {
  return {
    deviceId: null,
    deviceName: null,
    sessionState: 'idle',
    streamUrl: null,
    metrics: null,
    monitors: EMPTY_MONITORS,
    capabilities: null,
    clipboard: { ...INITIAL_CLIPBOARD_POLICY },
    qualityPreset: 'auto',
    remoteCursor: null,
    notice: null,
    errorMessage: null,
    isTerminalEnd: false,
    inputMode: 'trackpad',
    inputModeUserSelected: false,
    dragLocked: false,
    dedicatedTrackpadVisible: false,
    pointerSensitivity: 1.0,
  };
}

export class RemoteSessionController {
  private snap: RemoteControllerSnapshot = initialSnapshot();
  private handle: RemoteDesktopSessionHandle | null = null;
  private listeners = new Set<(snap: RemoteControllerSnapshot) => void>();
  private generation = 0;
  private inFlightStart: { deviceId: string; promise: Promise<void> } | null = null;

  getSnapshot(): RemoteControllerSnapshot {
    return this.snap;
  }

  getHandle(): RemoteDesktopSessionHandle | null {
    return this.handle;
  }

  subscribe(listener: (snap: RemoteControllerSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<RemoteControllerSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const fn of this.listeners) {
      fn(this.snap);
    }
  }

  async ensureSession(
    deviceId: string,
    deviceName: string,
    defaultInputMode: InputMode,
    deps: StartRemoteDesktopDeps,
  ): Promise<void> {
    if (this.inFlightStart?.deviceId === deviceId) {
      return this.inFlightStart.promise;
    }

    if (
      this.handle &&
      this.snap.deviceId === deviceId &&
      this.snap.sessionState !== 'ended' &&
      this.snap.sessionState !== 'error'
    ) {
      return;
    }

    return this.startNewSession(deviceId, deviceName, defaultInputMode, deps);
  }

  async startNewSession(
    deviceId: string,
    deviceName: string,
    defaultInputMode: InputMode,
    deps: StartRemoteDesktopDeps,
  ): Promise<void> {
    const gen = ++this.generation;
    const run = async () => {
      const prev = this.handle;
      this.handle = null;
      if (prev) {
        await prev.disconnect();
      }
      if (gen !== this.generation) return;

      const preserveMode = this.snap.inputModeUserSelected;
      this.emit({
        deviceId,
        deviceName,
        sessionState: 'creating_session',
        streamUrl: null,
        metrics: null,
        monitors: EMPTY_MONITORS,
        capabilities: null,
        clipboard: { ...INITIAL_CLIPBOARD_POLICY },
        remoteCursor: null,
        notice: null,
        errorMessage: null,
        isTerminalEnd: false,
        inputMode: preserveMode ? this.snap.inputMode : defaultInputMode,
        dragLocked: false,
      });

      const handle = await startRemoteDesktopSession(
        deviceId,
        {
          onStateChange: (next) => {
            if (gen !== this.generation) return;
            this.emit({ sessionState: next });
          },
          onRemoteStream: (url) => {
            if (gen !== this.generation) return;
            this.emit({ streamUrl: url });
          },
          onMetricsUpdate: (metrics) => {
            if (gen !== this.generation) return;
            this.emit({ metrics });
          },
          onMonitorsChange: (monitors) => {
            if (gen !== this.generation) return;
            this.emit({ monitors });
          },
          onCapabilitiesChange: (capabilities) => {
            if (gen !== this.generation) return;
            this.emit({ capabilities });
          },
          onClipboardChange: (clipboard) => {
            if (gen !== this.generation) return;
            this.emit({ clipboard });
          },
          onRemoteCursor: (remoteCursor) => {
            if (gen !== this.generation) return;
            this.emit({ remoteCursor });
          },
          onNotice: (notice) => {
            if (gen !== this.generation) return;
            this.emit({ notice });
          },
          onEnded: (reason, terminal) => {
            if (gen !== this.generation) return;
            this.emit({
              streamUrl: null,
              errorMessage: reason,
              isTerminalEnd: terminal,
              sessionState: 'ended',
              dragLocked: false,
            });
          },
          onError: (err) => {
            if (gen !== this.generation) return;
            const isTerminal = (err as SessionEndedError).name === 'SessionEndedError';
            this.emit({
              streamUrl: null,
              errorMessage: err.message,
              isTerminalEnd: isTerminal,
              sessionState: 'error',
              dragLocked: false,
            });
          },
        },
        deps,
      );

      if (gen !== this.generation) {
        await handle.disconnect();
        return;
      }
      this.handle = handle;
      if (this.snap.qualityPreset !== 'auto') {
        handle.setQualityPreset(this.snap.qualityPreset);
      }
    };

    const promise = run().finally(() => {
      if (this.inFlightStart?.promise === promise) {
        this.inFlightStart = null;
      }
    });
    this.inFlightStart = { deviceId, promise };
    return promise;
  }

  applyDefaultInputModeIfUnset(mode: InputMode): void {
    if (!this.snap.inputModeUserSelected && this.snap.inputMode !== mode) {
      this.emit({ inputMode: mode });
    }
  }

  setInputMode(mode: InputMode): void {
    this.handle?.releaseHeldInput();
    this.emit({ inputMode: mode, inputModeUserSelected: true, dragLocked: false });
  }

  setDragLocked(locked: boolean): void {
    this.emit({ dragLocked: locked });
  }

  setDedicatedTrackpadVisible(visible: boolean): void {
    this.emit({ dedicatedTrackpadVisible: visible });
  }

  setQualityPreset(preset: QualityPreset): void {
    this.emit({ qualityPreset: preset });
    this.handle?.setQualityPreset(preset);
  }

  setPointerSensitivity(sensitivity: number): void {
    this.emit({ pointerSensitivity: Math.max(0.4, Math.min(3.0, sensitivity)) });
  }

  onNetworkChanged(isConnected: boolean): void {
    if (
      isConnected &&
      this.handle &&
      this.snap.sessionState === 'connected'
    ) {
      this.handle.triggerReconnect();
    }
  }

  clearNotice(): void {
    this.emit({ notice: null });
  }

  onGeometryTransition(durationMs?: number): void {
    this.handle?.onGeometryTransition(durationMs);
    this.emit({ dragLocked: false });
  }

  onBackgrounded(): void {
    this.handle?.onBackgrounded();
    this.emit({ dragLocked: false });
  }

  async disconnect(): Promise<void> {
    this.generation += 1;
    this.inFlightStart = null;
    const current = this.handle;
    this.handle = null;
    if (current) {
      await current.disconnect();
    }
    this.snap = initialSnapshot();
    for (const fn of this.listeners) {
      fn(this.snap);
    }
  }
}

export const remoteSessionController = new RemoteSessionController();
