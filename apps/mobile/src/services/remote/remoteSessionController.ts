import type { InputCapabilitiesSnapshot } from './inputCapabilities';
import type { MonitorStateSnapshot } from './monitorManager';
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
 * Ensures that responsive layout changes (iPhone Duo fold/unfold, iPad Split
 * View / Stage Manager resizing, portrait/landscape rotation) never recreate or
 * destroy the active WebRTC PeerConnection, Viewer JWT, sessionId, revocation
 * lease, selected monitor, or user-selected input mode.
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
    if (
      this.handle &&
      this.snap.deviceId === deviceId &&
      this.snap.sessionState !== 'ended' &&
      this.snap.sessionState !== 'error'
    ) {
      return;
    }

    await this.startNewSession(deviceId, deviceName, defaultInputMode, deps);
  }

  async startNewSession(
    deviceId: string,
    deviceName: string,
    defaultInputMode: InputMode,
    deps: StartRemoteDesktopDeps,
  ): Promise<void> {
    const prev = this.handle;
    this.handle = null;
    if (prev) {
      await prev.disconnect();
    }

    const gen = ++this.generation;
    const preserveMode = this.snap.inputModeUserSelected;
    this.emit({
      deviceId,
      deviceName,
      sessionState: 'creating_session',
      streamUrl: null,
      metrics: null,
      monitors: EMPTY_MONITORS,
      capabilities: null,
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

  setPointerSensitivity(sensitivity: number): void {
    this.emit({ pointerSensitivity: Math.max(0.4, Math.min(3.0, sensitivity)) });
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
