import { coreRequest, FALLBACK_API_BASE_URL } from '../api';
import { getServerUrl } from '../serverConfig';
import { currentSessionGeneration } from '../sessionGeneration';
import { inputChunks, MAX_INPUT_CHARACTERS, parseTerminalFrame, terminalSize } from './protocol';

export type TerminalStatus = 'disconnected' | 'connecting' | 'connected' | 'failed';
interface Callbacks {
  status: (status: TerminalStatus, notice?: string) => void;
  output: (data: string) => void;
  reset: () => void;
}
// React Native fetch (NSURLSession) sends a CFNetwork User-Agent while iOS
// RCTWebSocketModule/SRWebSocket omits User-Agent by default. Sending the same
// explicit User-Agent on both ticket issuance and WS upgrade satisfies server
// IP+UA ticket binding without changing server security enforcement.
export const TERMINAL_WS_USER_AGENT = 'BreezeRMM-iOS-Terminal/1.0';
type ReactNativeWebSocketCtor = new (
  url: string,
  protocols?: string | string[],
  options?: { headers?: Record<string, string> },
) => WebSocket;
interface TerminalDependencies {
  request: typeof coreRequest;
  server: () => Promise<string | null>;
  generation: () => number;
  socket: (url: string, headers?: Record<string, string>) => WebSocket;
}
const defaults: TerminalDependencies = {
  request: coreRequest, server: getServerUrl, generation: currentSessionGeneration,
  socket: (url, headers) => new (WebSocket as unknown as ReactNativeWebSocketCtor)(
    url,
    undefined,
    headers ? { headers } : undefined,
  ),
};

/** One independently authorized PTY. No reconnect replay or local persistence. */
export class TerminalSession {
  private socket: WebSocket | null = null;
  private sessionId: string | null = null;
  private attempt = 0;
  private authority = 0;
  private ready = false;
  private size = { cols: 80, rows: 24 };
  private authorityTimer?: ReturnType<typeof setInterval>;
  private heartbeatTimer?: ReturnType<typeof setInterval>;
  private inputTimer?: ReturnType<typeof setInterval>;
  private queue: string[] = [];
  private lastFrame = 0;

  constructor(private callbacks: Callbacks, private dependencies = defaults) {}

  async connect(deviceId: string): Promise<void> {
    const stopping = this.disconnect();
    const attempt = this.attempt;
    await stopping;
    if (attempt !== this.attempt) return;
    this.authority = this.dependencies.generation();
    const current = () => attempt === this.attempt && this.authority === this.dependencies.generation();
    this.callbacks.reset();
    this.callbacks.status('connecting');
    this.authorityTimer = setInterval(() => {
      if (!current()) void this.disconnect();
    }, 250);
    try {
      const session = await this.dependencies.request<{ id: string }>('/remote/sessions', {
        method: 'POST', body: JSON.stringify({ deviceId, type: 'terminal' }),
      });
      if (!current()) { await this.end(session.id); return; }
      if (typeof session.id !== 'string' || !session.id) throw new Error('Invalid session');
      this.sessionId = session.id;
      const { ticket } = await this.dependencies.request<{ ticket: string }>(`/remote/sessions/${session.id}/ws-ticket`, { method: 'POST', headers: { 'User-Agent': TERMINAL_WS_USER_AGENT } });
      const server = (await this.dependencies.server()) || FALLBACK_API_BASE_URL;
      if (!current()) return;
      if (typeof ticket !== 'string' || !ticket || !/^https?:\/\//.test(server)) throw new Error('Invalid ticket');
      const url = `${server.replace(/^http/, 'ws').replace(/\/$/, '')}/api/v1/remote/sessions/${encodeURIComponent(session.id)}/ws?ticket=${encodeURIComponent(ticket)}`;
      const socket = this.dependencies.socket(url, { 'User-Agent': TERMINAL_WS_USER_AGENT });
      this.socket = socket;
      this.lastFrame = Date.now();
      this.heartbeatTimer = setInterval(() => {
        if (!current()) { void this.disconnect(); return; }
        if (Date.now() - this.lastFrame > 90000) { void this.fail('Connection timed out. Reconnect starts a new shell.'); return; }
        this.send({ type: 'ping' });
      }, 20000);
      socket.onmessage = (event) => {
        if (!current() || this.socket !== socket) return;
        const frame = parseTerminalFrame(event.data);
        if (!frame) { void this.fail('Unsupported terminal response.'); return; }
        this.lastFrame = Date.now();
        if (frame.type === 'connected') {
          this.ready = true;
          this.callbacks.status('connected');
          this.send({ type: 'resize', ...this.size });
        } else if (frame.type === 'output') this.callbacks.output(frame.data);
        else if (frame.type === 'ping') this.send({ type: 'pong', timestamp: Date.now() });
        else if (frame.type === 'error') {
          if (frame.code === 'INPUT_RATE_LIMITED') this.callbacks.status('connected', 'Input was throttled; check the remote command before continuing.');
          else void this.fail('Terminal rejected the request. Verify permissions and reconnect.');
        }
      };
      socket.onerror = () => { if (current()) void this.fail('Terminal connection failed.'); };
      socket.onclose = () => { if (current()) void this.disconnect(); };
    } catch {
      if (current()) await this.fail('Unable to open terminal. Verify connection, MFA, permissions and remote tools policy.');
    }
  }

  resize(cols: number, rows: number): void {
    const size = terminalSize(cols, rows);
    if (!size) return;
    this.size = size;
    if (this.ready) this.send({ type: 'resize', ...size });
  }

  captureInput(): (data: string) => boolean {
    const attempt = this.attempt;
    return (data) => attempt === this.attempt && this.input(data);
  }

  input(data: string): boolean {
    if (!this.ready || this.authority !== this.dependencies.generation()) return false;
    if (this.queue.reduce((sum, item) => sum + item.length, 0) + data.length > MAX_INPUT_CHARACTERS) return false;
    try { this.queue.push(...inputChunks(data)); } catch { return false; }
    if (!this.inputTimer) this.inputTimer = setInterval(() => {
      if (this.authority !== this.dependencies.generation()) { void this.disconnect(); return; }
      const chunk = this.queue.shift();
      if (chunk) this.send({ type: 'data', data: chunk });
      if (!this.queue.length) { clearInterval(this.inputTimer); this.inputTimer = undefined; }
    }, 20);
    return true;
  }

  private send(frame: object): void {
    if (this.socket?.readyState === 1 && this.authority === this.dependencies.generation()) this.socket.send(JSON.stringify(frame));
  }

  private async end(id: string): Promise<void> {
    try { await this.dependencies.request(`/remote/sessions/${encodeURIComponent(id)}/end`, { method: 'POST', body: '{}' }, 5000); } catch { /* Socket close independently ends the PTY. */ }
  }

  private async fail(notice: string): Promise<void> {
    const stopping = this.disconnect();
    const attempt = this.attempt;
    await stopping;
    if (attempt === this.attempt) this.callbacks.status('failed', notice);
  }

  async disconnect(): Promise<void> {
    ++this.attempt;
    this.ready = false;
    clearInterval(this.authorityTimer); clearInterval(this.heartbeatTimer); clearInterval(this.inputTimer);
    this.authorityTimer = undefined; this.heartbeatTimer = undefined; this.inputTimer = undefined;
    this.queue = [];
    const socket = this.socket;
    const id = this.sessionId;
    this.socket = null; this.sessionId = null;
    if (socket) { socket.onmessage = null; socket.onclose = null; socket.onerror = null; }
    this.callbacks.status('disconnected');
    // iOS can suspend immediately on background/auth loss. Close synchronously;
    // the server's onClose independently stops the PTY. HTTP End is best effort.
    socket?.close(1000);
    if (id) await this.end(id);
  }
}
