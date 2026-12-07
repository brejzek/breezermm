import {
  CHUNK_FRAME_MAX_BYTES,
  ChunkAssembler,
  type ChunkFrame,
  encodeChunks,
  newTransferId,
  utf8ByteLength,
} from './clipboardChunk';
import type { InputChannelLike } from './reliableInput';

/**
 * Breeze Clipboard Sync v2 protocol handler for iOS/iPadOS.
 *
 * Security & platform rules:
 *  - Never continuously polls or monitors the iOS clipboard.
 *  - Never persists or logs clipboard contents.
 *  - Requires explicit user actions (`takeRemoteText` / `sendTextToRemote`).
 *  - Strictly honors agent-provided `hostToViewer` / `viewerToHost` policy
 *    and `maxTextBytes` size limits.
 */

export const DEFAULT_MAX_CLIPBOARD_TEXT_BYTES = 1024 * 1024; // 1 MiB
export const CLIPBOARD_ACK_TIMEOUT_MS = 3000;

export interface ClipboardPolicyState {
  ready: boolean;
  hostToViewer: boolean;
  viewerToHost: boolean;
  chunked: boolean;
  maxTextBytes: number;
  hasRemoteText: boolean;
  remoteTextBytes: number;
}

export const INITIAL_CLIPBOARD_POLICY: ClipboardPolicyState = {
  ready: false,
  hostToViewer: false,
  viewerToHost: false,
  chunked: false,
  maxTextBytes: DEFAULT_MAX_CLIPBOARD_TEXT_BYTES,
  hasRemoteText: false,
  remoteTextBytes: 0,
};

export class ClipboardSyncSession {
  private channel: InputChannelLike | null = null;
  private policy: ClipboardPolicyState = { ...INITIAL_CLIPBOARD_POLICY };
  private latestRemoteText: string | null = null;
  private assembler: ChunkAssembler;
  private pendingAck: {
    resolve: () => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;

  constructor(
    private readonly onPolicyChange?: (state: ClipboardPolicyState) => void,
    now: () => number = Date.now,
  ) {
    this.assembler = new ChunkAssembler(now);
  }

  getState(): ClipboardPolicyState {
    return { ...this.policy };
  }

  attachChannel(ch: InputChannelLike): void {
    this.channel = ch;
    this.policy = { ...INITIAL_CLIPBOARD_POLICY };
    this.emit();
  }

  onMessage(raw: unknown): void {
    if (typeof raw !== 'string') return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'chunk') {
      try {
        const assembled = this.assembler.add(msg as unknown as ChunkFrame);
        if (assembled) {
          const decoded = new TextDecoder().decode(assembled);
          this.onMessage(decoded);
        }
      } catch {
        // Ignore malformed/timed-out chunk transfer and reset assembler
      }
      return;
    }

    if (msg.type === 'status') {
      const hostToViewer = msg.hostToViewer === true;
      const viewerToHost = msg.viewerToHost === true;
      const chunked = msg.chunked === true;
      const maxTextBytes =
        typeof msg.maxTextBytes === 'number' && msg.maxTextBytes > 0
          ? msg.maxTextBytes
          : DEFAULT_MAX_CLIPBOARD_TEXT_BYTES;

      this.policy = {
        ...this.policy,
        ready: true,
        hostToViewer,
        viewerToHost,
        chunked,
        maxTextBytes,
      };
      this.emit();

      if (this.channel?.readyState === 'open') {
        this.channel.send(
          JSON.stringify({
            type: 'hello',
            chunked: true,
            changeNotices: true,
          }),
        );
      }
      return;
    }

    if (msg.type === 'ack') {
      if (this.pendingAck) {
        clearTimeout(this.pendingAck.timer);
        const r = this.pendingAck.resolve;
        this.pendingAck = null;
        r();
      }
      return;
    }

    if (msg.type === 'text' && typeof msg.text === 'string') {
      if (!this.policy.hostToViewer) return;
      const bytes = utf8ByteLength(msg.text);
      if (bytes > this.policy.maxTextBytes) return;
      this.latestRemoteText = msg.text;
      this.policy = {
        ...this.policy,
        hasRemoteText: true,
        remoteTextBytes: bytes,
      };
      this.emit();
    }
  }

  /**
   * Retrieve the latest remote clipboard text for explicit user-initiated
   * Copy from Remote. Throws if disabled by policy or unavailable.
   */
  takeRemoteText(): string {
    if (!this.policy.ready) {
      throw new Error('Clipboard channel is not ready.');
    }
    if (!this.policy.hostToViewer) {
      throw new Error('Copying from the remote device is disabled by policy.');
    }
    if (this.latestRemoteText === null) {
      throw new Error('No text has been received from the remote clipboard yet.');
    }
    return this.latestRemoteText;
  }

  /**
   * Explicitly push local clipboard text to the remote host.
   * Enforces policy, UTF-8 byte limits, chunking >48 KiB, and awaits `ack`.
   */
  async sendTextToRemote(text: string): Promise<void> {
    if (!this.channel || this.channel.readyState !== 'open' || !this.policy.ready) {
      throw new Error('Clipboard channel is not connected.');
    }
    if (!this.policy.viewerToHost) {
      throw new Error('Pasting to the remote device is disabled by policy.');
    }
    if (!text) {
      throw new Error('Local clipboard is empty.');
    }
    const bytes = utf8ByteLength(text);
    if (bytes > this.policy.maxTextBytes) {
      throw new Error(
        `Clipboard text exceeds the ${Math.round(this.policy.maxTextBytes / 1024)} KiB limit.`,
      );
    }

    const serialized = JSON.stringify({ type: 'text', text });
    const serializedBytes = utf8ByteLength(serialized);

    if (serializedBytes > CHUNK_FRAME_MAX_BYTES) {
      if (!this.policy.chunked) {
        throw new Error('Clipboard text is too large for this agent version.');
      }
      const frames = encodeChunks(newTransferId(), new TextEncoder().encode(serialized));
      for (const frame of frames) {
        this.channel.send(frame);
      }
    } else {
      this.channel.send(serialized);
    }

    await new Promise<void>((resolve, reject) => {
      if (this.pendingAck) {
        clearTimeout(this.pendingAck.timer);
        this.pendingAck.reject(new Error('Superseded by a newer clipboard paste.'));
      }
      const timer = setTimeout(() => {
        this.pendingAck = null;
        reject(new Error('Remote device did not acknowledge clipboard paste in time.'));
      }, CLIPBOARD_ACK_TIMEOUT_MS);
      this.pendingAck = { resolve, reject, timer };
    });
  }

  close(): void {
    this.latestRemoteText = null;
    if (this.pendingAck) {
      clearTimeout(this.pendingAck.timer);
      this.pendingAck.reject(new Error('Clipboard session closed.'));
      this.pendingAck = null;
    }
    this.channel = null;
    this.policy = { ...INITIAL_CLIPBOARD_POLICY };
    this.emit();
  }

  private emit(): void {
    this.onPolicyChange?.({ ...this.policy });
  }
}
