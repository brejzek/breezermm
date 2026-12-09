import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../api', () => ({ coreRequest: vi.fn(), FALLBACK_API_BASE_URL: 'https://api.test' }));
vi.mock('../serverConfig', () => ({ getServerUrl: vi.fn() }));
import { TERMINAL_WS_USER_AGENT, TerminalSession } from './TerminalSession';

class Socket {
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  send = vi.fn();
  close = vi.fn();
  frame(value: object) { this.onmessage?.({ data: JSON.stringify(value) }); }
}
function setup() {
  let generation = 0;
  const socket = new Socket();
  const request = vi.fn(async (path: string) => path.endsWith('ws-ticket') ? { ticket: 'private' } : path.endsWith('/end') ? {} : { id: 'session' });
  const status = vi.fn(); const output = vi.fn(); const reset = vi.fn(); const makeSocket = vi.fn(() => socket as unknown as WebSocket);
  const session = new TerminalSession({ status, output, reset }, {
    request: request as never, server: async () => 'https://api.test', generation: () => generation, socket: makeSocket,
  });
  return { session, request, status, output, reset, socket, makeSocket, revoke: () => { generation++; } };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('independent terminal lifecycle', () => {
  it('uses server session and one-use ticket, waits connected, then forwards bounded data and resize', async () => {
    const t = setup();
    await t.session.connect('device');
    expect(t.request.mock.calls[0][0]).toBe('/remote/sessions');
    expect(t.request.mock.calls[1]).toEqual(['/remote/sessions/session/ws-ticket', { method: 'POST', headers: { 'User-Agent': TERMINAL_WS_USER_AGENT } }]);
    expect(t.makeSocket).toHaveBeenCalledWith('wss://api.test/api/v1/remote/sessions/session/ws?ticket=private', { 'User-Agent': TERMINAL_WS_USER_AGENT });
    expect(t.session.input('early')).toBe(false);
    t.session.resize(100, 40);
    t.socket.frame({ type: 'connected' });
    expect(t.socket.send).toHaveBeenCalledWith(JSON.stringify({ type: 'resize', cols: 100, rows: 40 }));
    t.session.input('echo hi\r');
    await vi.advanceTimersByTimeAsync(20);
    expect(t.socket.send).toHaveBeenCalledWith(JSON.stringify({ type: 'data', data: 'echo hi\r' }));
    t.socket.frame({ type: 'output', data: '\x1b[31mhello' });
    expect(t.output).toHaveBeenCalledWith('\x1b[31mhello');
    t.socket.frame({ type: 'ping' });
    expect(t.socket.send).toHaveBeenCalledWith(expect.stringContaining('"type":"pong"'));
    await t.session.disconnect();
    expect(t.request.mock.calls.at(-1)?.[0]).toBe('/remote/sessions/session/end');
    expect(t.socket.close).toHaveBeenCalledWith(1000);
    expect(t.session.input('late')).toBe(false);
  });
  it('stops input immediately on authorization loss and closes the PTY', async () => {
    const t = setup(); await t.session.connect('device'); t.socket.frame({ type: 'connected' });
    t.session.input('queued'); t.revoke();
    expect(t.session.input('forbidden')).toBe(false);
    await vi.advanceTimersByTimeAsync(250);
    expect(t.socket.close).toHaveBeenCalled();
    expect(t.socket.send.mock.calls.some(([data]) => JSON.parse(data).type === 'data')).toBe(false);
  });
  it('rejects delayed paste for a replaced shell and ignores stale frames after disconnect', async () => {
    const t = setup(); await t.session.connect('device'); t.socket.frame({ type: 'connected' });
    const paste = t.session.captureInput();
    const lateOutput = t.socket.onmessage;
    await t.session.disconnect();
    expect(paste('dangerous\r')).toBe(false);
    lateOutput?.({ data: JSON.stringify({ type: 'output', data: 'late' }) });
    expect(t.output).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('ends a newly created session if disconnect wins the creation race', async () => {
    const t = setup(); let resolve!: (value: { id: string }) => void;
    t.request.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const connection = t.session.connect('device'); await Promise.resolve();
    await t.session.disconnect(); resolve({ id: 'orphan' }); await connection;
    expect(t.request).toHaveBeenCalledWith('/remote/sessions/orphan/end', expect.anything(), 5000);
    expect(t.makeSocket).not.toHaveBeenCalled();
  });
  it('closes synchronously even when the best-effort end request is pending', async () => {
    const t = setup(); await t.session.connect('device'); t.socket.frame({ type: 'connected' });
    let finish!: () => void;
    t.request.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve({}); }));
    const ending = t.session.disconnect();
    expect(t.socket.close).toHaveBeenCalledWith(1000);
    expect(t.socket.onmessage).toBeNull();
    expect(t.session.input('forbidden')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    finish(); await ending;
  });
  it('new connection clears transcript and never resumes a spent session', async () => {
    const t = setup(); await t.session.connect('device'); t.socket.frame({ type: 'connected' });
    await t.session.connect('device');
    expect(t.reset).toHaveBeenCalledTimes(2);
    expect(t.request.mock.calls.filter(([path]) => path === '/remote/sessions')).toHaveLength(2);
    await t.session.disconnect();
  });
});
