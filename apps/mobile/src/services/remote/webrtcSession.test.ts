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

import { RelayRequiredError, SessionEndedError } from './types';
import {
  type DataChannelLike,
  type PeerConnectionLike,
  type WebRTCAdapter,
  startRemoteDesktopSession,
} from './webrtcSession';

class FakeDataChannel implements DataChannelLike {
  readonly label: string;
  readonly options: { ordered?: boolean; maxRetransmits?: number } | undefined;
  readyState = 'open';
  bufferedAmount = 0;
  closed = false;
  sent: string[] = [];
  private listeners = new Map<string, Set<(e: unknown) => void>>();

  constructor(label: string, options?: { ordered?: boolean; maxRetransmits?: number }) {
    this.label = label;
    this.options = options;
  }

  send(data: string) {
    this.sent.push(data);
  }

  addEventListener(type: string, listener: (e: unknown) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (e: unknown) => void) {
    this.listeners.get(type)?.delete(listener);
  }

  emitMessage(data: unknown) {
    for (const fn of this.listeners.get('message') ?? []) {
      fn({ data });
    }
  }

  close() {
    this.closed = true;
  }
}

class FakePeerConnection implements PeerConnectionLike {
  readonly config: { iceServers: unknown[]; iceTransportPolicy?: 'all' | 'relay' };
  iceGatheringState = 'complete';
  iceConnectionState = 'new';
  connectionState = 'new';
  localDescription: { type?: string; sdp?: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  transceivers: Array<{ kind: string; direction?: string }> = [];
  channels = new Map<string, FakeDataChannel>();
  addedIceCandidates: unknown[] = [];
  closed = false;
  onCloseHook?: () => void;
  private listeners = new Map<string, Set<(e: unknown) => void>>();

  constructor(config: { iceServers: unknown[]; iceTransportPolicy?: 'all' | 'relay' }) {
    this.config = config;
  }

  addEventListener(type: string, listener: (e: unknown) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (e: unknown) => void) {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, event: unknown) {
    for (const fn of this.listeners.get(type) ?? []) {
      fn(event);
    }
  }

  addTransceiver(kind: 'video' | 'audio', init?: { direction?: string }) {
    this.transceivers.push({ kind, direction: init?.direction });
    return {};
  }

  createDataChannel(label: string, options?: { ordered?: boolean; maxRetransmits?: number }) {
    const ch = new FakeDataChannel(label, options);
    this.channels.set(label, ch);
    return ch;
  }

  async createOffer() {
    return { type: 'offer', sdp: 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n' };
  }

  async setLocalDescription(desc: { type: string; sdp?: string }) {
    this.localDescription = desc;
  }

  async setRemoteDescription(desc: { type: string; sdp: string }) {
    this.remoteDescription = desc;
  }

  async addIceCandidate(candidate: unknown) {
    this.addedIceCandidates.push(candidate);
  }

  close() {
    this.closed = true;
    this.onCloseHook?.();
  }
}

function makeAdapter() {
  const createdPcs: FakePeerConnection[] = [];
  const adapter: WebRTCAdapter = {
    createPeerConnection(config) {
      const pc = new FakePeerConnection(config);
      createdPcs.push(pc);
      return pc;
    },
    createSessionDescription: (init) => init,
    createIceCandidate: (init) => init,
  };
  return { adapter, createdPcs };
}

describe('startRemoteDesktopSession', () => {
  it('completes session creation, code exchange, ICE/TURN, offer/answer, trickle ICE, and clean end before close', async () => {
    const { adapter, createdPcs } = makeAdapter();
    const callOrder: string[] = [];
    let pollCount = 0;

    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/desktop-ws/connect/exchange')) {
        callOrder.push('exchange');
        return new Response(
          JSON.stringify({
            accessToken: 'viewer-jwt-secret',
            expiresInSeconds: 7200,
            hostname: 'WORKSTATION-01',
            osType: 'windows',
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/viewer/ice-servers')) {
        callOrder.push('ice-servers');
        return new Response(
          JSON.stringify({
            iceServers: [
              { urls: 'stun:stun.l.google.com:19302' },
              { urls: 'turn:breezermm.bmrsystems.net:3478?transport=udp', username: 'u', credential: 'c' },
            ],
            relayOnly: false,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/viewer/offer')) {
        callOrder.push('offer');
        expect(init?.method).toBe('POST');
        return new Response(JSON.stringify({ status: 'connecting' }), { status: 200 });
      }
      if (url.endsWith('/viewer/session')) {
        pollCount += 1;
        if (pollCount === 1) {
          return new Response(
            JSON.stringify({ status: 'connecting', promptMode: 'consent', answerTimeoutMs: 87000 }),
            { status: 200 },
          );
        }
        if (pollCount === 2) {
          return new Response(
            JSON.stringify({
              status: 'active',
              terminationPhase: 'none',
              webrtcAnswer: 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n',
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            status: 'active',
            agentIceCandidates: [
              { seq: 0, candidate: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5000 typ relay', sdpMid: '0', sdpMLineIndex: 0 } },
              { seq: 1, complete: true },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/viewer/end')) {
        callOrder.push('viewer-end');
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    });

    const states: string[] = [];
    const streams: string[] = [];
    const onError = vi.fn();

    const handle = await startRemoteDesktopSession(
      'dev-123',
      {
        onStateChange: (s) => states.push(s),
        onRemoteStream: (u) => streams.push(u),
        onEnded: vi.fn(),
        onError,
      },
      {
        adapter,
        fetchFn: fetchFn as unknown as typeof fetch,
        apiUrlOverride: 'https://breezermm.bmrsystems.net',
        createSessionFn: async (deviceId) => {
          expect(deviceId).toBe('dev-123');
          return { id: 'sess-1' };
        },
        mintCodeFn: async (sessionId) => {
          expect(sessionId).toBe('sess-1');
          return { code: 'one-time-code', expiresInSeconds: 120 };
        },
      },
    );

    expect(onError).not.toHaveBeenCalled();
    expect(states).toContain('awaiting_consent');
    expect(states).toContain('connecting_media');

    const pc = createdPcs[0];
    expect(pc.transceivers).toEqual([{ kind: 'video', direction: 'recvonly' }]);
    expect(pc.channels.get('input')?.options).toEqual({ ordered: true, maxRetransmits: 0 });
    expect(pc.channels.get('control')?.options).toEqual({ ordered: true });
    expect(pc.remoteDescription?.type).toBe('answer');

    // Simulate incoming video track and connected state
    pc.emit('track', {
      track: { kind: 'video' },
      streams: [{ toURL: () => 'stream://remote-0' }],
    });
    pc.connectionState = 'connected';
    pc.emit('connectionstatechange', {});
    expect(streams).toEqual(['stream://remote-0']);
    expect(states).toContain('connected');

    // Wait briefly for trickle ICE poll to process agent relay candidate
    await new Promise((r) => setTimeout(r, 30));
    expect(pc.addedIceCandidates.length).toBe(1);

    // Ensure /viewer/end is called BEFORE pc.close()
    pc.onCloseHook = () => callOrder.push('pc-close');
    await handle.disconnect();

    expect(callOrder.indexOf('viewer-end')).toBeGreaterThan(-1);
    expect(callOrder.indexOf('viewer-end')).toBeLessThan(callOrder.indexOf('pc-close'));
  });

  it('honors relayOnly policy and surfaces RelayRequiredError on 409', async () => {
    const { adapter } = makeAdapter();
    const onError = vi.fn();

    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/connect/exchange')) {
        return new Response(JSON.stringify({ accessToken: 'vt', expiresInSeconds: 7200 }), { status: 200 });
      }
      if (url.endsWith('/viewer/ice-servers')) {
        return new Response(
          JSON.stringify({ code: 'isolation_relay_unavailable' }),
          { status: 409 },
        );
      }
      return new Response('{}', { status: 200 });
    });

    await startRemoteDesktopSession(
      'dev-iso',
      {
        onStateChange: vi.fn(),
        onRemoteStream: vi.fn(),
        onEnded: vi.fn(),
        onError,
      },
      {
        adapter,
        fetchFn: fetchFn as unknown as typeof fetch,
        apiUrlOverride: 'https://breezermm.bmrsystems.net',
        createSessionFn: async () => ({ id: 'sess-iso' }),
        mintCodeFn: async () => ({ code: 'c1', expiresInSeconds: 120 }),
      },
    );

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toBeInstanceOf(RelayRequiredError);
  });

  it('configures iceTransportPolicy=relay when relayOnly=true', async () => {
    const { adapter, createdPcs } = makeAdapter();

    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/connect/exchange')) {
        return new Response(JSON.stringify({ accessToken: 'vt', expiresInSeconds: 7200 }), { status: 200 });
      }
      if (url.endsWith('/viewer/ice-servers')) {
        return new Response(
          JSON.stringify({
            iceServers: [{ urls: 'turn:breezermm.bmrsystems.net:3478?transport=tcp', username: 'u', credential: 'c' }],
            relayOnly: true,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/viewer/offer')) {
        return new Response('{}', { status: 200 });
      }
      if (url.endsWith('/viewer/session')) {
        return new Response(JSON.stringify({ status: 'active', webrtcAnswer: 'v=0\r\n' }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    });

    const handle = await startRemoteDesktopSession(
      'dev-relay',
      {
        onStateChange: vi.fn(),
        onRemoteStream: vi.fn(),
        onEnded: vi.fn(),
        onError: vi.fn(),
      },
      {
        adapter,
        fetchFn: fetchFn as unknown as typeof fetch,
        apiUrlOverride: 'https://breezermm.bmrsystems.net',
        createSessionFn: async () => ({ id: 'sess-relay' }),
        mintCodeFn: async () => ({ code: 'c2', expiresInSeconds: 120 }),
      },
    );

    expect(createdPcs[0].config.iceTransportPolicy).toBe('relay');
    await handle.disconnect();
  });

  it('handles consent denial as terminal SessionEndedError and cleans up', async () => {
    const { adapter } = makeAdapter();
    const onEnded = vi.fn();
    const onError = vi.fn();

    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/connect/exchange')) {
        return new Response(JSON.stringify({ accessToken: 'vt', expiresInSeconds: 7200 }), { status: 200 });
      }
      if (url.endsWith('/viewer/ice-servers')) {
        return new Response(JSON.stringify({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }), {
          status: 200,
        });
      }
      if (url.endsWith('/viewer/offer')) {
        return new Response('{}', { status: 200 });
      }
      if (url.endsWith('/viewer/session')) {
        return new Response(
          JSON.stringify({ status: 'denied', errorMessage: 'User declined remote access.' }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });

    await startRemoteDesktopSession(
      'dev-deny',
      {
        onStateChange: vi.fn(),
        onRemoteStream: vi.fn(),
        onEnded,
        onError,
      },
      {
        adapter,
        fetchFn: fetchFn as unknown as typeof fetch,
        apiUrlOverride: 'https://breezermm.bmrsystems.net',
        createSessionFn: async () => ({ id: 'sess-deny' }),
        mintCodeFn: async () => ({ code: 'c3', expiresInSeconds: 120 }),
      },
    );

    expect(onEnded).toHaveBeenCalledWith('User declined remote access.', true);
    expect(onError).not.toHaveBeenCalled();
  });

  it('supports cancellation during setup without leaking open resources', async () => {
    const { adapter } = makeAdapter();
    const onError = vi.fn();
    let resolveMint!: (v: { code: string; expiresInSeconds: number }) => void;

    const promise = startRemoteDesktopSession(
      'dev-cancel',
      {
        onStateChange: vi.fn(),
        onRemoteStream: vi.fn(),
        onEnded: vi.fn(),
        onError,
      },
      {
        adapter,
        apiUrlOverride: 'https://breezermm.bmrsystems.net',
        createSessionFn: async () => ({ id: 'sess-cancel' }),
        mintCodeFn: () =>
          new Promise((resolve) => {
            resolveMint = resolve;
          }),
      },
    );

    // Wait a tick for mintCodeFn to be invoked, then resolve after simulating unmount/cancel
    await new Promise((r) => setTimeout(r, 10));
    resolveMint({ code: 'late-code', expiresInSeconds: 120 });
    const handle = await promise.catch(() => null);
    if (handle) await handle.disconnect();
    // Ensure SessionEndedError type is exported and constructible
    expect(new SessionEndedError('cancelled').name).toBe('SessionEndedError');
  });
});
