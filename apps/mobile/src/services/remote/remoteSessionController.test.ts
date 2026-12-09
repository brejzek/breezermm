import { describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({
  ApiError: class ApiError extends Error {
    statusCode?: number;
    code?: string;
    constructor(opts: { message: string; statusCode?: number; code?: string }) {
      super(opts.message);
      this.statusCode = opts.statusCode;
      this.code = opts.code;
    }
  },
  coreRequest: vi.fn(),
}));

vi.mock('../serverConfig', () => ({
  getServerUrl: vi.fn(async () => 'https://breezermm.bmrsystems.net'),
}));

import { RemoteSessionController } from './remoteSessionController';
import type {
  DataChannelLike,
  PeerConnectionLike,
  WebRTCAdapter,
} from './webrtcSession';

class MockDataChannel implements DataChannelLike {
  readyState = 'open';
  bufferedAmount = 0;
  sent: string[] = [];
  private listeners = new Map<string, Set<(e: unknown) => void>>();
  constructor(public readonly label: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 'closed';
  }
  addEventListener(type: string, cb: (e: unknown) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(cb);
  }
  removeEventListener(type: string, cb: (e: unknown) => void) {
    this.listeners.get(type)?.delete(cb);
  }
  emit(type: string, event: unknown) {
    for (const cb of this.listeners.get(type) ?? []) cb(event);
  }
}

class MockPeerConnection implements PeerConnectionLike {
  iceGatheringState = 'complete';
  connectionState = 'connected';
  localDescription: { type?: string; sdp?: string } | null = null;
  channels = new Map<string, MockDataChannel>();
  closed = false;
  private listeners = new Map<string, Set<(e: unknown) => void>>();

  addEventListener(type: string, cb: (e: unknown) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(cb);
  }
  removeEventListener(type: string, cb: (e: unknown) => void) {
    this.listeners.get(type)?.delete(cb);
  }
  emit(type: string, event: unknown) {
    for (const cb of this.listeners.get(type) ?? []) cb(event);
  }
  addTransceiver() {
    return {};
  }
  createDataChannel(label: string) {
    const ch = new MockDataChannel(label);
    this.channels.set(label, ch);
    return ch;
  }
  async createOffer() {
    return { type: 'offer', sdp: 'v=0\r\n' };
  }
  async setLocalDescription(d: { type: string; sdp?: string }) {
    this.localDescription = d;
  }
  async setRemoteDescription() {}
  async addIceCandidate() {}
  close() {
    this.closed = true;
  }
}

function makeMockDeps(options: { endOnReconnect?: boolean; relayBlockedOnReconnect?: boolean } = {}) {
  const pcs: MockPeerConnection[] = [];
  let sessionSeq = 0;
  const createSessionFn = vi.fn(async (deviceId: string) => ({
    id: `sess-${deviceId}-${++sessionSeq}`,
  }));
  const mintCodeFn = vi.fn(async () => ({ code: 'code-1', expiresInSeconds: 120 }));
  let offerCount = 0;

  const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/connect/exchange')) {
      return new Response(
        JSON.stringify({ accessToken: 'vt-1', expiresInSeconds: 7200, osType: 'windows' }),
        { status: 200 },
      );
    }
    if (url.endsWith('/viewer/ice-servers')) {
      if (options.relayBlockedOnReconnect && offerCount >= 1) {
        return new Response(
          JSON.stringify({ code: 'isolation_relay_not_permitted' }),
          { status: 409 },
        );
      }
      return new Response(
        JSON.stringify({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }),
        { status: 200 },
      );
    }
    if (url.endsWith('/viewer/offer')) {
      offerCount += 1;
      if (options.endOnReconnect && offerCount > 1) {
        return new Response('{}', { status: 401 });
      }
      return new Response('{}', { status: 200 });
    }
    if (url.endsWith('/viewer/session')) {
      return new Response(
        JSON.stringify({ status: 'active', webrtcAnswer: 'v=0\r\n' }),
        { status: 200 },
      );
    }
    return new Response('{}', { status: 200 });
  });

  const adapter: WebRTCAdapter = {
    createPeerConnection() {
      const pc = new MockPeerConnection();
      pcs.push(pc);
      return pc;
    },
    createSessionDescription: (d) => d,
    createIceCandidate: (c) => c,
  };

  return {
    pcs,
    createSessionFn,
    mintCodeFn,
    deps: {
      adapter,
      fetchFn: fetchFn as unknown as typeof fetch,
      createSessionFn,
      mintCodeFn,
      apiUrlOverride: 'https://breezermm.bmrsystems.net',
      reconnectDelayScale: 0,
    },
  };
}

describe('RemoteSessionController (Phase 3 reliability, duplicate prevention, reconnect, logout)', () => {
  it('prevents duplicate sessions on concurrent ensureSession calls and isolates device switches', async () => {
    const controller = new RemoteSessionController();
    const { pcs, createSessionFn, deps } = makeMockDeps();

    // Concurrent calls for the same device share one session
    await Promise.all([
      controller.ensureSession('dev-1', 'Workstation 1', 'trackpad', deps),
      controller.ensureSession('dev-1', 'Workstation 1', 'trackpad', deps),
    ]);
    expect(createSessionFn).toHaveBeenCalledTimes(1);
    expect(pcs.length).toBe(1);

    // Switching to another device cleanly disconnects old session and isolates new one
    await controller.ensureSession('dev-2', 'Workstation 2', 'direct', deps);
    expect(createSessionFn).toHaveBeenCalledTimes(2);
    expect(pcs[0].closed).toBe(true);
    expect(controller.getHandle()?.getSessionId()).toContain('sess-dev-2');
  });

  it('reconnects on the same sessionId, suppresses input while reconnecting, and preserves preferences', async () => {
    const controller = new RemoteSessionController();
    const { pcs, createSessionFn, deps } = makeMockDeps();

    await controller.ensureSession('dev-1', 'Workstation', 'trackpad', deps);
    controller.setInputMode('direct');
    controller.setQualityPreset('cellular');
    const firstSessionId = controller.getHandle()!.getSessionId();

    // Simulate connected -> failed -> reconnect
    pcs[0].emit('connectionstatechange', {});
    pcs[0].connectionState = 'failed';
    pcs[0].emit('connectionstatechange', {});

    // Input must be suppressed while reconnecting
    expect(controller.getSnapshot().sessionState).toBe('reconnecting');
    expect(controller.getHandle()?.isPointerSuppressed()).toBe(true);

    // Geometry transition during reconnecting does not kill session
    controller.onGeometryTransition(200);

    await new Promise((r) => setTimeout(r, 40));

    // Reused the exact same sessionId (did not create a second session)
    expect(createSessionFn).toHaveBeenCalledTimes(1);
    expect(pcs.length).toBe(2);
    expect(controller.getHandle()?.getSessionId()).toBe(firstSessionId);
    expect(controller.getSnapshot().inputMode).toBe('direct');
    expect(controller.getSnapshot().qualityPreset).toBe('cellular');
  });

  it('stops reconnection immediately if server returns 401 (revoked/ended) during reconnect', async () => {
    const controller = new RemoteSessionController();
    const { pcs, deps } = makeMockDeps({ endOnReconnect: true });

    await controller.ensureSession('dev-1', 'Workstation', 'trackpad', deps);
    pcs[0].emit('connectionstatechange', {});
    pcs[0].connectionState = 'failed';
    pcs[0].emit('connectionstatechange', {});

    await new Promise((r) => setTimeout(r, 40));

    expect(controller.getSnapshot().sessionState).toBe('ended');
    expect(controller.getSnapshot().isTerminalEnd).toBe(true);
    expect(controller.getHandle()?.isAuthorized()).toBe(false);
  });

  it('stops reconnection immediately if server returns 409 RelayRequiredError during reconnect', async () => {
    const controller = new RemoteSessionController();
    const { pcs, deps } = makeMockDeps({ relayBlockedOnReconnect: true });

    await controller.ensureSession('dev-1', 'Workstation', 'trackpad', deps);
    pcs[0].emit('connectionstatechange', {});
    pcs[0].connectionState = 'failed';
    pcs[0].emit('connectionstatechange', {});

    await new Promise((r) => setTimeout(r, 40));

    expect(controller.getSnapshot().sessionState).toBe('error');
    expect(controller.getSnapshot().errorMessage).toContain('network-isolated');
    expect(controller.getHandle()?.isAuthorized()).toBe(false);
  });

  it('releases held input and cleans up all resources on disconnect / logout', async () => {
    const controller = new RemoteSessionController();
    const { pcs, deps } = makeMockDeps();

    await controller.ensureSession('dev-1', 'Workstation', 'trackpad', deps);
    const handle = controller.getHandle()!;
    const inputCh = pcs[0].channels.get('input')!;

    handle.sendMouseDown(100, 100, 'left');
    handle.sendKeyDown('ctrl');
    await controller.disconnect();

    expect(pcs[0].closed).toBe(true);
    expect(controller.getSnapshot().sessionState).toBe('idle');
    const sent = inputCh.sent.map((s) => JSON.parse(s));
    expect(sent.some((m) => m.type === 'mouse_up' && m.button === 'left')).toBe(true);
    expect(sent.some((m) => m.type === 'key_up' && m.key === 'ctrl')).toBe(true);
  });
});
