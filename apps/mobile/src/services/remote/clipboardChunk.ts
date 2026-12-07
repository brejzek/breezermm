/**
 * Clipboard chunk transport — TypeScript port of apps/viewer/src/lib/clipboardChunk.ts
 * and agent/internal/remote/clipboard/chunk.go (W4a).
 */

export const CHUNK_PIECE_BYTES = 32 * 1024;
export const CHUNK_FRAME_MAX_BYTES = 48 * 1024;
export const MAX_ASSEMBLED_BYTES = 12 * 1024 * 1024;
export const CHUNK_TRANSFER_TIMEOUT_MS = 30_000;
export const MAX_TRANSFER_ID_BYTES = 64;

const MAX_TOTAL_FRAMES = Math.floor(MAX_ASSEMBLED_BYTES / CHUNK_PIECE_BYTES) + 1;

export interface ChunkFrame {
  type: 'chunk';
  id: string;
  seq: number;
  total: number;
  data: string;
}

export function newTransferId(): string {
  const b = new Uint8Array(8);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(b);
  } else {
    for (let i = 0; i < b.length; i++) {
      b[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

const B64_ALPHA =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;
    const trip = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHA[(trip >> 18) & 0x3f];
    out += B64_ALPHA[(trip >> 12) & 0x3f];
    out += hasB1 ? B64_ALPHA[(trip >> 6) & 0x3f] : '=';
    out += hasB2 ? B64_ALPHA[trip & 0x3f] : '=';
  }
  return out;
}

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

export function base64ToBytes(s: string): Uint8Array {
  if (s.length % 4 !== 0 || !BASE64_RE.test(s)) {
    throw new Error('invalid base64');
  }
  if (s.length === 0) return new Uint8Array(0);

  let pad = 0;
  if (s.endsWith('==')) pad = 2;
  else if (s.endsWith('=')) pad = 1;

  const outLen = (s.length / 4) * 3 - pad;
  const out = new Uint8Array(outLen);
  let j = 0;

  for (let i = 0; i < s.length; i += 4) {
    const c0 = B64_ALPHA.indexOf(s[i]);
    const c1 = B64_ALPHA.indexOf(s[i + 1]);
    const c2 = s[i + 2] === '=' ? 0 : B64_ALPHA.indexOf(s[i + 2]);
    const c3 = s[i + 3] === '=' ? 0 : B64_ALPHA.indexOf(s[i + 3]);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
      throw new Error('invalid base64');
    }
    const trip = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (j < outLen) out[j++] = (trip >> 16) & 0xff;
    if (j < outLen) out[j++] = (trip >> 8) & 0xff;
    if (j < outLen) out[j++] = trip & 0xff;
  }

  return out;
}

export function utf8ByteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}

export function encodeChunks(id: string, inner: Uint8Array): string[] {
  if (inner.length > MAX_ASSEMBLED_BYTES) {
    throw new Error(`clipboard message exceeds maximum ${MAX_ASSEMBLED_BYTES} bytes`);
  }
  const total = Math.max(1, Math.ceil(inner.length / CHUNK_PIECE_BYTES));
  const frames: string[] = [];
  for (let seq = 0; seq < total; seq++) {
    const piece = inner.subarray(
      seq * CHUNK_PIECE_BYTES,
      (seq + 1) * CHUNK_PIECE_BYTES,
    );
    const frame: ChunkFrame = {
      type: 'chunk',
      id,
      seq,
      total,
      data: bytesToBase64(piece),
    };
    frames.push(JSON.stringify(frame));
  }
  return frames;
}

export class ChunkAssembler {
  private id = '';
  private next = 0;
  private total = 0;
  private parts: Uint8Array[] = [];
  private size = 0;
  private lastFrameAt = 0;

  constructor(private readonly now: () => number = Date.now) {}

  private reset(): void {
    this.id = '';
    this.next = 0;
    this.total = 0;
    this.parts = [];
    this.size = 0;
  }

  private fail(msg: string): never {
    this.reset();
    throw new Error(msg);
  }

  add(f: ChunkFrame): Uint8Array | null {
    if (
      typeof f.id !== 'string' ||
      f.id === '' ||
      utf8ByteLength(f.id) > MAX_TRANSFER_ID_BYTES ||
      !Number.isInteger(f.total) ||
      f.total < 1 ||
      f.total > MAX_TOTAL_FRAMES ||
      !Number.isInteger(f.seq) ||
      f.seq < 0 ||
      f.seq >= f.total
    ) {
      this.fail('invalid clipboard chunk header');
    }

    if (f.seq === 0) {
      this.reset();
      this.id = f.id;
      this.total = f.total;
      this.lastFrameAt = this.now();
    } else if (f.id !== this.id) {
      this.fail('clipboard chunk for an unknown transfer');
    }

    if (this.now() - this.lastFrameAt > CHUNK_TRANSFER_TIMEOUT_MS) {
      this.fail('clipboard transfer timed out');
    }
    this.lastFrameAt = this.now();

    if (f.seq !== this.next || f.total !== this.total) {
      this.fail('clipboard chunk out of sequence');
    }

    let piece: Uint8Array;
    try {
      piece = base64ToBytes(typeof f.data === 'string' ? f.data : '');
    } catch {
      this.fail('clipboard chunk data: invalid base64');
    }

    if (
      piece.length > CHUNK_PIECE_BYTES ||
      this.size + piece.length > MAX_ASSEMBLED_BYTES
    ) {
      this.fail('clipboard chunk exceeds size limits');
    }

    this.parts.push(piece);
    this.size += piece.length;
    this.next += 1;
    if (this.next < this.total) return null;

    const out = new Uint8Array(this.size);
    let off = 0;
    for (const p of this.parts) {
      out.set(p, off);
      off += p.length;
    }
    this.reset();
    return out;
  }
}
