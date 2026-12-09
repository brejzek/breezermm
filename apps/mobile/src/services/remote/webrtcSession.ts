import {
  ANSWER_POLL_INITIAL_INTERVAL_MS,
  ANSWER_POLL_MAX_INTERVAL_MS,
  DEFAULT_ANSWER_TIMEOUT_MS,
  classifyAnswerPoll,
  nextAnswerPollInterval,
  resolveAnswerTimeoutMs,
} from './answerPoll';
import {
  type ClipboardPolicyState,
  ClipboardSyncSession,
  INITIAL_CLIPBOARD_POLICY,
} from './clipboardSync';
import {
  type FetchLike,
  announceViewerReconnect,
  createDesktopSession,
  endViewerSession,
  exchangeDesktopConnectCode,
  fetchViewerIceServers,
  isSessionEndedStatus,
  isUnretryableViewerStatus,
  mintDesktopConnectCode,
  pollViewerSession,
  postViewerOffer,
} from './desktopApi';
import { GeometryHold, ViewportTransitionHold } from './geometryHold';
import { HeldInputTracker } from './heldInputTracker';
import {
  type IceStatsPeerLike,
  classifyIceFailure,
  iceFailureMessage,
  summarizeIcePath,
} from './iceFailure';
import {
  type IceCandidateInitLike,
  type PeerConnectionTrickleLike,
  createIceTrickle,
} from './iceTrickle';
import {
  type InputCapabilitiesSnapshot,
  createInputCapabilitiesGate,
} from './inputCapabilities';
import { InputSequencer } from './inputSequencer';
import { type MonitorStateSnapshot, MonitorManager } from './monitorManager';
import { MouseMoveThrottler } from './mouseMoveThrottler';
import {
  type QualityPreset,
  applyQualityPreset,
  sendKeyframeRequest,
} from './qualityManager';
import { ReconnectionManager } from './reconnectionManager';
import { type InputChannelLike, ReliableInputRouter } from './reliableInput';
import {
  LEASE_LOST_MESSAGE,
  LEASE_REVOKED_MESSAGE,
  startRevocationLeaseRenewal,
} from './revocationLease';
import { parseSessionEndingMessage, sessionEndingText } from './sessionEnd';
import { createStatsReporter } from './statsReporter';
import {
  AgentSessionError,
  type ConnectionMetrics,
  type IceServerConfig,
  RelayRequiredError,
  type RemoteDesktopSessionAuth,
  type RemoteSessionState,
  SessionEndedError,
} from './types';

export const ICE_GATHER_TIMEOUT_MS = 3000;

export interface RemoteCursorState {
  x: number;
  y: number;
  visible: boolean;
  shape?: string;
}

export interface DataChannelLike extends InputChannelLike {
  label?: string;
  addEventListener?: (
    type: 'open' | 'close' | 'error' | 'message',
    cb: (event?: unknown) => void,
  ) => void;
  removeEventListener?: (
    type: 'open' | 'close' | 'error' | 'message',
    cb: (event?: unknown) => void,
  ) => void;
  onmessage?: ((event: { data: unknown }) => void) | null;
  onopen?: (() => void) | null;
}

export interface MediaStreamLike {
  toURL?: () => string;
  getVideoTracks?: () => Array<{ kind?: string }>;
}

export interface PeerConnectionLike extends PeerConnectionTrickleLike, IceStatsPeerLike {
  iceGatheringState?: string;
  iceConnectionState?: string;
  connectionState?: string;
  localDescription?: { type?: string; sdp?: string } | null;
  remoteDescription?: { type?: string; sdp?: string } | null;
  addTransceiver: (kind: 'video' | 'audio', init?: { direction?: string }) => unknown;
  createDataChannel: (
    label: string,
    options?: { ordered?: boolean; maxRetransmits?: number },
  ) => DataChannelLike;
  createOffer: () => Promise<{ type: string; sdp?: string }>;
  setLocalDescription: (desc: { type: string; sdp?: string }) => Promise<void>;
  setRemoteDescription: (desc: { type: string; sdp: string }) => Promise<void>;
  close: () => void;
}

export interface WebRTCAdapter {
  createPeerConnection: (config: {
    iceServers: IceServerConfig[];
    iceTransportPolicy?: 'all' | 'relay';
  }) => PeerConnectionLike;
  createSessionDescription: (init: { type: 'answer' | 'offer'; sdp: string }) => {
    type: string;
    sdp: string;
  };
  createIceCandidate: (init: IceCandidateInitLike) => IceCandidateInitLike;
}

export interface RemoteDesktopCallbacks {
  onStateChange: (state: RemoteSessionState, detail?: string) => void;
  onRemoteStream: (streamUrl: string) => void;
  onMetricsUpdate?: (metrics: ConnectionMetrics) => void;
  onMonitorsChange?: (snapshot: MonitorStateSnapshot) => void;
  onCapabilitiesChange?: (caps: InputCapabilitiesSnapshot) => void;
  onClipboardChange?: (state: ClipboardPolicyState) => void;
  onRemoteCursor?: (cursor: RemoteCursorState) => void;
  onNotice?: (message: string) => void;
  onEnded: (reason: string, terminal: boolean) => void;
  onError: (error: Error) => void;
}

export interface RemoteDesktopSessionHandle {
  getSessionId: () => string | null;
  getOsType: () => string | null;
  isAuthorized: () => boolean;
  isReliableInput: () => boolean;
  isPointerSuppressed: () => boolean;
  sendPointerMove: (x: number, y: number) => void;
  sendMouseDown: (x: number, y: number, button: string) => void;
  sendMouseUp: (x: number, y: number, button: string) => void;
  sendMouseClick: (x: number, y: number, button: string) => void;
  sendMouseScroll: (x: number, y: number, delta: number, deltaX?: number) => void;
  sendKeyPress: (key: string, modifiers?: string[], capsLock?: boolean) => void;
  sendKeyDown: (key: string, modifiers?: string[], capsLock?: boolean) => void;
  sendKeyUp: (key: string, modifiers?: string[], capsLock?: boolean) => void;
  sendTypeText: (text: string) => boolean;
  sendSas: () => void;
  lockWorkstation: () => void;
  releaseHeldInput: () => void;
  switchMonitor: (index: number) => void;
  refreshMonitors: () => void;
  noteVideoDimensions: (width: number, height: number) => void;
  setQualityPreset: (preset: QualityPreset) => void;
  requestKeyframe: () => void;
  getClipboardState: () => ClipboardPolicyState;
  takeRemoteClipboardText: () => string;
  pasteClipboardText: (text: string) => Promise<void>;
  triggerReconnect: () => void;
  onGeometryTransition: (durationMs?: number) => void;
  onBackgrounded: () => void;
  disconnect: () => Promise<void>;
}

export interface StartRemoteDesktopDeps {
  adapter: WebRTCAdapter;
  fetchFn?: FetchLike;
  createSessionFn?: (deviceId: string) => Promise<{ id: string }>;
  mintCodeFn?: (sessionId: string) => Promise<{ code: string; expiresInSeconds: number }>;
  apiUrlOverride?: string;
  now?: () => number;
  reconnectDelayScale?: number;
}

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs)) return Math.max(0, dateMs - Date.now());
  return null;
}

function waitForIceGathering(
  pc: PeerConnectionLike,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted || pc.iceGatheringState === 'complete') {
      resolve();
      return;
    }

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      pc.removeEventListener?.('icegatheringstatechange', onState);
      resolve();
    };

    const onAbort = () => finish();
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };

    const timer = setTimeout(finish, timeoutMs);
    signal.addEventListener('abort', onAbort);
    pc.addEventListener?.('icegatheringstatechange', onState);
  });
}

async function pollForAnswer(
  auth: RemoteDesktopSessionAuth,
  defaultTimeoutMs: number,
  signal: AbortSignal,
  onAwaitingConsent: () => void,
  fetchFn: FetchLike,
): Promise<string> {
  const start = Date.now();
  let timeoutMs = defaultTimeoutMs;
  let awaitingConsentReported = false;
  let intervalMs = ANSWER_POLL_INITIAL_INTERVAL_MS;
  let lastErrorStatus: number | null = null;

  while (!signal.aborted && Date.now() - start < timeoutMs) {
    const resp = await pollViewerSession(auth, fetchFn, signal);
    if (signal.aborted) throw new SessionEndedError('Connection cancelled.');

    if (resp.ok) {
      const data = (await resp.json()) as Record<string, unknown>;
      const verdict = classifyAnswerPoll(data);
      if (verdict.kind === 'failed') {
        throw new AgentSessionError(
          verdict.message || 'Remote desktop failed to start on agent.',
        );
      }
      if (verdict.kind === 'denied') {
        throw new SessionEndedError(verdict.message);
      }
      if (verdict.kind === 'ended') {
        throw new SessionEndedError();
      }
      if (verdict.kind === 'answer') {
        return verdict.answer;
      }
      timeoutMs = resolveAnswerTimeoutMs(data, defaultTimeoutMs);
      if (data.promptMode === 'consent' && !awaitingConsentReported) {
        awaitingConsentReported = true;
        onAwaitingConsent();
      }
    } else if (isSessionEndedStatus(resp.status)) {
      throw new SessionEndedError();
    } else if (isUnretryableViewerStatus(resp.status)) {
      const detail = (await resp.text().catch(() => '')).trim();
      throw new Error(
        `Remote session rejected (${resp.status})${detail ? `: ${detail}` : ''}`,
      );
    } else if (resp.status === 429) {
      const retryAfterMs = parseRetryAfterMs(resp.headers?.get?.('Retry-After') ?? null);
      const remainingMs = timeoutMs - (Date.now() - start);
      if (retryAfterMs !== null && retryAfterMs >= remainingMs) {
        throw new Error('Remote session is rate limited — please retry in a moment.');
      }
      intervalMs = Math.max(retryAfterMs ?? 0, ANSWER_POLL_MAX_INTERVAL_MS);
    } else {
      lastErrorStatus = resp.status;
    }

    await new Promise<void>((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, intervalMs);
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
    intervalMs = nextAnswerPollInterval(intervalMs);
  }

  if (signal.aborted) {
    throw new SessionEndedError('Connection cancelled.');
  }

  throw new Error(
    lastErrorStatus === null
      ? 'Timed out waiting for WebRTC answer from agent.'
      : `Timed out waiting for WebRTC answer from agent (last response: HTTP ${lastErrorStatus}).`,
  );
}

function attachChannelListener(
  ch: DataChannelLike,
  type: 'open' | 'message',
  handler: (event: unknown) => void,
): void {
  if (typeof ch.addEventListener === 'function') {
    ch.addEventListener(type, handler);
  } else if (type === 'open') {
    ch.onopen = () => handler({});
  } else if (type === 'message') {
    ch.onmessage = handler as (event: { data: unknown }) => void;
  }
}

export async function startRemoteDesktopSession(
  deviceId: string,
  callbacks: RemoteDesktopCallbacks,
  deps: StartRemoteDesktopDeps,
): Promise<RemoteDesktopSessionHandle> {
  const fetchFn = deps.fetchFn ?? fetch;
  const now = deps.now ?? Date.now;
  const createSessionFn = deps.createSessionFn ?? createDesktopSession;
  const mintCodeFn = deps.mintCodeFn ?? mintDesktopConnectCode;
  const delayScale = deps.reconnectDelayScale ?? 1;

  const abortController = new AbortController();
  const signal = abortController.signal;
  const connectStartedAt = now();

  let auth: RemoteDesktopSessionAuth | null = null;
  let pc: PeerConnectionLike | null = null;
  let inputChannel: DataChannelLike | null = null;
  let controlChannel: DataChannelLike | null = null;
  let cursorChannel: DataChannelLike | null = null;
  let clipboardChannel: DataChannelLike | null = null;
  let trickle: ReturnType<typeof createIceTrickle> | null = null;
  let stopLease: (() => void) | null = null;
  let stopStats: (() => void) | null = null;
  let tokenExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnecting = false;
  let disconnected = false;
  let terminalNotified = false;
  let authorized = false;
  let currentQuality: QualityPreset = 'auto';
  let desiredMonitorIndex: number | null = null;

  const sequencer = new InputSequencer();
  const capsGate = createInputCapabilitiesGate();
  const geometryHold = new GeometryHold();
  const viewportHold = new ViewportTransitionHold();
  const heldTracker = new HeldInputTracker();
  const monitorManager = new MonitorManager(geometryHold, now);
  const reconnectMgr = new ReconnectionManager(now);
  const clipboardSync = new ClipboardSyncSession(
    (st) => callbacks.onClipboardChange?.(st),
    now,
  );

  const sendControl = (payload: Record<string, unknown>): boolean => {
    if (!controlChannel || controlChannel.readyState !== 'open' || !authorized) {
      return false;
    }
    controlChannel.send(JSON.stringify(payload));
    return true;
  };

  const router = new ReliableInputRouter(sequencer, {
    lossyChannel: () => inputChannel,
    openReliableChannel: () => {
      if (!pc || disconnected) return null;
      return pc.createDataChannel('input-r', { ordered: true });
    },
    reconcileHeld: () => {
      heldTracker.clearLocal();
    },
    onNotice: (msg) => callbacks.onNotice?.(msg),
    now,
  });

  const moveThrottler = new MouseMoveThrottler({
    sendMove: (x, y) => {
      if (!authorized || reconnecting) return;
      heldTracker.notePointerPosition(x, y);
      router.send({ type: 'mouse_move', x, y });
    },
    getBufferedAmount: () => inputChannel?.bufferedAmount ?? 0,
    now,
  });

  const isPointerSuppressed = () =>
    !authorized ||
    reconnecting ||
    disconnected ||
    terminalNotified ||
    viewportHold.isHeld(now()) ||
    monitorManager.isPointerHeldByGeometry(now());

  const releaseHeldInput = () => {
    moveThrottler.clear();
    heldTracker.releaseAll(
      router,
      (payload) => {
        sendControl(payload);
      },
      capsGate.snapshot().releaseHeldOnRequest,
    );
  };

  const teardownPeerOnly = () => {
    moveThrottler.clear();
    geometryHold.clear();
    heldTracker.clearLocal();
    capsGate.release();
    router.detach();
    clipboardSync.close();
    trickle?.stop();
    trickle = null;
    try {
      clipboardChannel?.close();
    } catch {
      // ignore
    }
    try {
      cursorChannel?.close();
    } catch {
      // ignore
    }
    try {
      inputChannel?.close();
    } catch {
      // ignore
    }
    try {
      controlChannel?.close();
    } catch {
      // ignore
    }
    try {
      pc?.close();
    } catch {
      // ignore
    }
    clipboardChannel = null;
    cursorChannel = null;
    inputChannel = null;
    controlChannel = null;
    pc = null;
  };

  const cleanupAll = () => {
    authorized = false;
    reconnecting = false;
    reconnectMgr.cancel();
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (tokenExpiryTimer) {
      clearTimeout(tokenExpiryTimer);
      tokenExpiryTimer = null;
    }
    stopStats?.();
    stopStats = null;
    stopLease?.();
    stopLease = null;
    viewportHold.clear();
    teardownPeerOnly();
  };

  const zeroAuth = () => {
    if (auth) {
      auth.viewerToken = '';
      auth = null;
    }
  };

  const endWithReason = (reason: string, terminal: boolean) => {
    if (disconnected || terminalNotified) return;
    terminalNotified = true;
    authorized = false;
    if (terminal) reconnectMgr.markTerminal();
    releaseHeldInput();
    cleanupAll();
    zeroAuth();
    callbacks.onStateChange('ended', reason);
    callbacks.onEnded(reason, terminal);
  };

  const failWithError = (err: Error) => {
    if (disconnected || terminalNotified) return;
    terminalNotified = true;
    authorized = false;
    cleanupAll();
    zeroAuth();
    callbacks.onStateChange('error', err.message);
    callbacks.onError(err);
  };

  const scheduleReconnect = async (failedPc: PeerConnectionLike | null) => {
    if (disconnected || terminalNotified || reconnecting || !auth) return;
    if (reconnectMgr.isTerminal()) return;

    if (!reconnectMgr.getHasEverConnected()) {
      const budget = reconnectMgr.recordNeverConnectedFailure();
      if (budget.exhausted) {
        let msg = 'Remote desktop WebRTC connection failed before media could start.';
        if (failedPc) {
          const summary = await summarizeIcePath(failedPc);
          msg = iceFailureMessage(classifyIceFailure(summary));
        }
        failWithError(new Error(msg));
        return;
      }
    }

    const delay = reconnectMgr.nextAttemptDelayMs();
    if (delay === null) {
      failWithError(new Error('Remote desktop connection lost after reconnect attempts.'));
      return;
    }

    reconnecting = true;
    callbacks.onStateChange('reconnecting');
    releaseHeldInput();

    // Announce reconnect while session is still active BEFORE closing old peer
    await announceViewerReconnect(auth, 2000, fetchFn);
    if (disconnected || terminalNotified) return;

    teardownPeerOnly();

    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (disconnected || terminalNotified || !auth) return;
      void negotiatePeer(true).catch((err) => {
        if (err instanceof SessionEndedError) {
          endWithReason(err.message, true);
          return;
        }
        if (err instanceof RelayRequiredError) {
          failWithError(err);
          return;
        }
        reconnecting = false;
        void scheduleReconnect(pc);
      });
    }, Math.max(0, Math.round(delay * delayScale)));
  };

  const negotiatePeer = async (isReconnect: boolean) => {
    if (!auth || disconnected || terminalNotified) return;

    if (!isReconnect) {
      callbacks.onStateChange('fetching_ice');
    }
    const icePlan = await fetchViewerIceServers(auth, fetchFn, signal);
    if (signal.aborted || disconnected || terminalNotified) return;

    const currentPc = deps.adapter.createPeerConnection(
      icePlan.relayOnly
        ? { iceServers: icePlan.iceServers, iceTransportPolicy: 'relay' }
        : { iceServers: icePlan.iceServers },
    );
    pc = currentPc;

    currentPc.addTransceiver('video', { direction: 'recvonly' });
    inputChannel = currentPc.createDataChannel('input', {
      ordered: true,
      maxRetransmits: 0,
    });
    controlChannel = currentPc.createDataChannel('control', { ordered: true });
    authorized = true;

    attachChannelListener(controlChannel, 'open', () => {
      if (disconnected || pc !== currentPc || !authorized) return;
      capsGate.arm();
      sendControl({ type: 'input_capabilities' });
      monitorManager.requestList((p) => sendControl(p));
      sendControl({ type: 'set_cursor_stream', value: 1 });
      if (desiredMonitorIndex !== null) {
        monitorManager.switchMonitor(desiredMonitorIndex, (p) => sendControl(p));
      }
      if (currentQuality !== 'auto') {
        applyQualityPreset(currentQuality, sendControl);
      }
    });

    attachChannelListener(controlChannel, 'message', (event) => {
      if (pc !== currentPc) return;
      const raw = (event as { data?: unknown })?.data;
      if (typeof raw !== 'string') return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object') return;
      const msg = parsed as Record<string, unknown>;

      const ending = parseSessionEndingMessage(msg);
      if (ending) {
        endWithReason(sessionEndingText(ending), true);
        return;
      }

      if (msg.type === 'input_capabilities') {
        capsGate.apply(msg);
        const snap = capsGate.snapshot();
        router.onCapabilities(snap);
        callbacks.onCapabilitiesChange?.(snap);
        return;
      }

      router.onControlMessage(msg);

      if (monitorManager.onControlMessage(msg, (p) => sendControl(p))) {
        callbacks.onMonitorsChange?.(monitorManager.snapshot());
      }
    });

    currentPc.addEventListener?.('datachannel', (event) => {
      if (pc !== currentPc) return;
      const ch = (event as { channel?: DataChannelLike })?.channel;
      if (!ch) return;
      if (ch.label === 'cursor') {
        cursorChannel = ch;
        attachChannelListener(ch, 'message', (msgEvent) => {
          const raw = (msgEvent as { data?: unknown })?.data;
          if (typeof raw !== 'string') return;
          try {
            const c = JSON.parse(raw) as { x?: unknown; y?: unknown; v?: unknown; s?: unknown };
            if (typeof c.x === 'number' && typeof c.y === 'number') {
              callbacks.onRemoteCursor?.({
                x: c.x,
                y: c.y,
                visible: c.v !== 0,
                shape: typeof c.s === 'string' ? c.s : undefined,
              });
            }
          } catch {
            // ignore
          }
        });
      } else if (ch.label === 'clipboard') {
        clipboardChannel = ch;
        clipboardSync.attachChannel(ch);
        attachChannelListener(ch, 'message', (msgEvent) => {
          clipboardSync.onMessage((msgEvent as { data?: unknown })?.data);
        });
      }
    });

    currentPc.addEventListener?.('track', (event) => {
      if (pc !== currentPc) return;
      const e = event as {
        track?: { kind?: string };
        streams?: MediaStreamLike[];
      };
      if (e.track?.kind === 'video' && e.streams && e.streams[0]) {
        const streamUrl =
          typeof e.streams[0].toURL === 'function' ? e.streams[0].toURL() : '';
        if (streamUrl) {
          callbacks.onRemoteStream(streamUrl);
        }
      }
    });

    const onConnectionState = () => {
      if (pc !== currentPc || disconnected || terminalNotified) return;
      const state = currentPc.connectionState ?? currentPc.iceConnectionState;
      if (state === 'connected') {
        reconnecting = false;
        reconnectMgr.markConnected();
        callbacks.onStateChange('connected');
      } else if (state === 'failed') {
        void scheduleReconnect(currentPc);
      }
    };
    currentPc.addEventListener?.('connectionstatechange', onConnectionState);
    currentPc.addEventListener?.('iceconnectionstatechange', onConnectionState);

    trickle = createIceTrickle(currentPc, auth, fetchFn);

    if (!isReconnect) callbacks.onStateChange('gathering_offer');
    const offer = await currentPc.createOffer();
    await currentPc.setLocalDescription(offer);
    await waitForIceGathering(currentPc, ICE_GATHER_TIMEOUT_MS, signal);
    if (signal.aborted || disconnected || terminalNotified) return;

    const offerSdp = currentPc.localDescription?.sdp ?? offer.sdp;
    if (!offerSdp) {
      throw new Error('Failed to generate local WebRTC SDP offer.');
    }

    trickle.markOfferSent(offerSdp);
    if (!isReconnect) callbacks.onStateChange('awaiting_answer');
    await postViewerOffer(auth, offerSdp, fetchFn, signal);

    const answerSdp = await pollForAnswer(
      auth,
      DEFAULT_ANSWER_TIMEOUT_MS,
      signal,
      () => callbacks.onStateChange('awaiting_consent'),
      fetchFn,
    );

    if (!isReconnect) callbacks.onStateChange('connecting_media');
    await currentPc.setRemoteDescription(
      deps.adapter.createSessionDescription({ type: 'answer', sdp: answerSdp }),
    );
    trickle.start(answerSdp);
    reconnecting = false;
  };

  const disconnect = async () => {
    if (disconnected) return;
    if (authorized) {
      releaseHeldInput();
    }
    disconnected = true;
    authorized = false;
    reconnectMgr.markTerminal();
    abortController.abort();

    const activeAuth = auth ? { ...auth } : null;
    if (activeAuth && activeAuth.viewerToken.length > 0) {
      await endViewerSession(activeAuth, 2000, fetchFn);
    }

    cleanupAll();
    zeroAuth();
  };

  const handle: RemoteDesktopSessionHandle = {
    getSessionId: () => auth?.sessionId ?? null,
    getOsType: () => auth?.osType ?? null,
    isAuthorized: () => authorized && !disconnected && !terminalNotified,
    isReliableInput: () => router.isReliable(),
    isPointerSuppressed,
    sendPointerMove(x, y) {
      if (isPointerSuppressed()) return;
      moveThrottler.enqueue(x, y);
    },
    sendMouseDown(x, y, button) {
      if (isPointerSuppressed()) return;
      moveThrottler.flush();
      const rx = Math.round(x);
      const ry = Math.round(y);
      heldTracker.noteMouseDown(button, rx, ry);
      router.send({ type: 'mouse_down', x: rx, y: ry, button });
    },
    sendMouseUp(x, y, button) {
      if (!authorized || reconnecting || disconnected || terminalNotified) return;
      moveThrottler.flush();
      const rx = Math.round(x);
      const ry = Math.round(y);
      heldTracker.noteMouseUp(button, rx, ry);
      router.send({ type: 'mouse_up', x: rx, y: ry, button });
    },
    sendMouseClick(x, y, button) {
      if (isPointerSuppressed()) return;
      moveThrottler.flush();
      const rx = Math.round(x);
      const ry = Math.round(y);
      heldTracker.notePointerPosition(rx, ry);
      router.send({ type: 'mouse_click', x: rx, y: ry, button });
    },
    sendMouseScroll(x, y, delta, deltaX) {
      if (isPointerSuppressed()) return;
      moveThrottler.flush();
      const payload: Record<string, unknown> = {
        type: 'mouse_scroll',
        x: Math.round(x),
        y: Math.round(y),
        delta: Math.round(delta),
      };
      if (typeof deltaX === 'number' && router.extended().horizontalWheel) {
        payload.deltaX = Math.round(deltaX);
      }
      router.send(payload);
    },
    sendKeyPress(key, modifiers = [], capsLock = false) {
      if (!authorized || reconnecting || disconnected || terminalNotified) return;
      router.send({ type: 'key_press', key, modifiers, capsLock });
    },
    sendKeyDown(key, modifiers = [], capsLock = false) {
      if (!authorized || reconnecting || disconnected || terminalNotified) return;
      heldTracker.noteKeyDown(key);
      router.send({ type: 'key_down', key, modifiers, capsLock });
    },
    sendKeyUp(key, modifiers = [], capsLock = false) {
      if (!authorized || reconnecting || disconnected || terminalNotified) return;
      heldTracker.noteKeyUp(key);
      router.send({ type: 'key_up', key, modifiers, capsLock });
    },
    sendTypeText(text) {
      if (!authorized || reconnecting || !capsGate.supportsTypeText()) return false;
      return sendControl({ type: 'type_text', text });
    },
    sendSas() {
      if (!reconnecting) sendControl({ type: 'send_sas' });
    },
    lockWorkstation() {
      if (!reconnecting) sendControl({ type: 'lock_workstation' });
    },
    releaseHeldInput,
    switchMonitor(index) {
      if (!authorized || reconnecting) return;
      desiredMonitorIndex = index;
      releaseHeldInput();
      monitorManager.switchMonitor(index, (p) => sendControl(p));
    },
    refreshMonitors() {
      if (!authorized || reconnecting) return;
      monitorManager.requestList((p) => sendControl(p));
    },
    noteVideoDimensions(width, height) {
      monitorManager.noteVideoDimensions(width, height);
      callbacks.onMonitorsChange?.(monitorManager.snapshot());
    },
    setQualityPreset(preset) {
      currentQuality = preset;
      if (!reconnecting) {
        applyQualityPreset(preset, sendControl);
      }
    },
    requestKeyframe() {
      if (!reconnecting) sendKeyframeRequest(sendControl);
    },
    getClipboardState: () => clipboardSync.getState() ?? INITIAL_CLIPBOARD_POLICY,
    takeRemoteClipboardText: () => clipboardSync.takeRemoteText(),
    pasteClipboardText: (text) => clipboardSync.sendTextToRemote(text),
    triggerReconnect() {
      if (!reconnecting && !disconnected && !terminalNotified && auth) {
        void scheduleReconnect(pc);
      }
    },
    onGeometryTransition(durationMs) {
      viewportHold.trigger(now(), durationMs);
      if (authorized && !reconnecting) {
        releaseHeldInput();
      }
    },
    onBackgrounded() {
      if (authorized) {
        releaseHeldInput();
      }
    },
    disconnect,
  };

  try {
    callbacks.onStateChange('creating_session');
    const created = await createSessionFn(deviceId);
    if (signal.aborted) throw new SessionEndedError('Connection cancelled.');

    callbacks.onStateChange('exchanging_token');
    const { code } = await mintCodeFn(created.id);
    if (signal.aborted) throw new SessionEndedError('Connection cancelled.');

    auth = await exchangeDesktopConnectCode(
      created.id,
      code,
      deps.apiUrlOverride,
      fetchFn,
      signal,
    );
    if (signal.aborted) {
      await disconnect();
      throw new SessionEndedError('Connection cancelled.');
    }

    const ttlMs = Math.max(1000, auth.expiresInSeconds * 1000);
    tokenExpiryTimer = setTimeout(() => {
      endWithReason('Your viewer session token expired.', true);
    }, ttlMs);

    stopLease = startRevocationLeaseRenewal(
      {
        apiUrl: auth.apiUrl,
        sessionId: auth.sessionId,
        viewerToken: auth.viewerToken,
      },
      {
        onRevoked: () => endWithReason(LEASE_REVOKED_MESSAGE, true),
        onLost: () => endWithReason(LEASE_LOST_MESSAGE, true),
      },
      { fetchFn, now },
    );

    stopStats = createStatsReporter({
      getConnection: () => (pc ? { pc, controlChannel } : null),
      connectStartedAt,
      onMetrics: (m) => callbacks.onMetricsUpdate?.(m),
      now,
    });

    await negotiatePeer(false);
    return handle;
  } catch (err) {
    if (err instanceof SessionEndedError && !disconnected) {
      reconnectMgr.markTerminal();
      cleanupAll();
      zeroAuth();
      callbacks.onStateChange('ended', err.message);
      callbacks.onEnded(err.message, true);
      return handle;
    }
    await disconnect();
    const normalized = err instanceof Error ? err : new Error(String(err));
    callbacks.onStateChange('error', normalized.message);
    callbacks.onError(normalized);
    return handle;
  }
}
