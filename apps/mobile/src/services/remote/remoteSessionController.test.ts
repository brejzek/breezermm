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

function makeMockDeps() {
  const pcs: MockPeerConnection[] = [];
  const createSessionFn = vi.fn(async () => ({ id: 'sess-preserve-1' }));
  const mintCodeFn = vi.fn(async () => ({ code: 'code-1', expiresInSeconds: 120 }));
  const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/connect/exchange')) {
      return new Response(
        JSON.stringify({ accessToken: 'vt-1', expiresInSeconds: 7200, osType: 'windows' }),
        { status: 200 },
      );
    }
    if (url.endsWith('/viewer/ice-servers')) {
      return new Response(
        JSON.stringify({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }),
        { status: 200 },
      );
    }
    if (url.endsWith('/viewer/offer')) {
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
    },
  };
}

describe('RemoteSessionController (fold/unfold/resize continuity & security)', () => {
  it('preserves session identity, PeerConnection, and user-selected input mode across layout transitions', async () => {
    const controller = new RemoteSessionController();
    const { pcs, createSessionFn, deps } = makeMockDeps();

    await controller.ensureSession('dev-1', 'Workstation', 'trackpad', deps);
    expect(createSessionFn).toHaveBeenCalledTimes(1);
    expect(pcs.length).toBe(1);
    expect(controller.getHandle()?.getSessionId()).toBe('sess-preserve-1');

    // User switches to direct mode; subsequent layout tier change must preserve it
    controller.setInputMode('direct');
    controller.applyDefaultInputModeIfUnset('trackpad');
    expect(controller.getSnapshot().inputMode).toBe('direct');

    // Simulate fold/unfold or Split View resize calling ensureSession again
    await controller.ensureSession('dev-1', 'Workstation', 'trackpad', deps);
    expect(createSessionFn).toHaveBeenCalledTimes(1);
    expect(pcs.length).toBe(1);
    expect(pcs[0].closed).toBe(false);

    // Geometry transition suppresses pointer input temporarily without killing session
    controller.onGeometryTransition(250);
    expect(controller.getHandle()?.isPointerSuppressed()).toBe(true);
    expect(pcs[0].closed).toBe(false);

    await controller.disconnect();
    expect(pcs[0].closed).toBe(true);
  });

  it('releases held input on backgrounding and disables input immediately on authorization loss', async () => {
    const controller = new RemoteSessionController();
    const { pcs, deps } = makeMockDeps();

    await controller.ensureSession('dev-1', 'Workstation', 'trackpad', deps);
    const handle = controller.getHandle()!;
    const inputCh = pcs[0].channels.get('input')!;

    handle.sendMouseDown(100, 100, 'left');
    handle.sendKeyDown('ctrl');
    controller.onBackgrounded();

    const sent = inputCh.sent.map((s) => JSON.parse(s));
    expect(sent.some((m) => m.type === 'mouse_up' && m.button === 'left')).toBe(true);
    expect(sent.some((m) => m.type === 'key_up' && m.key === 'ctrl')).toBe(true);

    // Simulate server session_ending revocation on control channel
    const controlCh = pcs[0].channels.get('control')!;
    controlCh.emit('message', {
      data: JSON.stringify({
        type: 'session_ending',
        reason: 'revoked',
        detail: 'permissions_changed',
      }),
    });

    expect(controller.getSnapshot().sessionState).toBe('ended');
    expect(handle.isAuthorized()).toBe(false);
    const countBefore = inputCh.sent.length;
    handle.sendMouseClick(200, 200, 'left');
    expect(inputCh.sent.length).toBe(countBefore);
  });
});
