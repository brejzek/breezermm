import { describe, expect, it, vi } from 'vitest';
import {
  CHUNK_FRAME_MAX_BYTES,
  ChunkAssembler,
  encodeChunks,
} from './clipboardChunk';
import { ClipboardSyncSession } from './clipboardSync';
import type { InputChannelLike } from './reliableInput';

class FakeClipboardChannel implements InputChannelLike {
  readyState = 'open';
  sent: string[] = [];
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 'closed';
  }
}

describe('clipboardSync & clipboardChunk', () => {
  it('completes status -> hello handshake, enforces policy directions, and clears on close', async () => {
    const ch = new FakeClipboardChannel();
    const states: Array<{ ready: boolean; hasRemoteText: boolean }> = [];
    const sync = new ClipboardSyncSession((st) =>
      states.push({ ready: st.ready, hasRemoteText: st.hasRemoteText }),
    );
    sync.attachChannel(ch);

    sync.onMessage(
      JSON.stringify({
        type: 'status',
        hostToViewer: true,
        viewerToHost: false,
        chunked: true,
        maxTextBytes: 1024,
      }),
    );

    expect(JSON.parse(ch.sent[0])).toEqual({
      type: 'hello',
      chunked: true,
      changeNotices: true,
    });

    // Remote -> local works
    sync.onMessage(JSON.stringify({ type: 'text', text: 'Hello from remote' }));
    expect(sync.takeRemoteText()).toBe('Hello from remote');

    // Local -> remote is blocked by viewerToHost: false
    await expect(sync.sendTextToRemote('test')).rejects.toThrow('disabled by policy');

    // Close zeroes remote text
    sync.close();
    expect(() => sync.takeRemoteText()).toThrow('not ready');
  });

  it('chunks and reassembles large Unicode clipboard payloads >48 KiB and awaits ack', async () => {
    const ch = new FakeClipboardChannel();
    const sync = new ClipboardSyncSession();
    sync.attachChannel(ch);

    sync.onMessage(
      JSON.stringify({
        type: 'status',
        hostToViewer: true,
        viewerToHost: true,
        chunked: true,
        maxTextBytes: 1024 * 1024,
      }),
    );
    ch.sent.length = 0;

    // 60 KiB Unicode string exceeds CHUNK_FRAME_MAX_BYTES
    const largeText = 'é'.repeat(30_000);
    const pastePromise = sync.sendTextToRemote(largeText);

    expect(ch.sent.length).toBeGreaterThan(1);
    for (const frame of ch.sent) {
      expect(frame.length).toBeLessThanOrEqual(CHUNK_FRAME_MAX_BYTES);
      expect(JSON.parse(frame).type).toBe('chunk');
    }

    // Reassemble on receiver side and verify content
    const assembler = new ChunkAssembler();
    let reassembled: Uint8Array | null = null;
    for (const frame of ch.sent) {
      reassembled = assembler.add(JSON.parse(frame));
    }
    expect(reassembled).not.toBeNull();
    const decodedMsg = JSON.parse(new TextDecoder().decode(reassembled!));
    expect(decodedMsg).toEqual({ type: 'text', text: largeText });

    // Ack resolves pastePromise
    sync.onMessage(JSON.stringify({ type: 'ack', hash: 'abc' }));
    await expect(pastePromise).resolves.toBeUndefined();
  });

  it('enforces maxTextBytes size limits and rejects out-of-sequence chunks', async () => {
    const ch = new FakeClipboardChannel();
    const sync = new ClipboardSyncSession();
    sync.attachChannel(ch);
    sync.onMessage(
      JSON.stringify({
        type: 'status',
        hostToViewer: true,
        viewerToHost: true,
        chunked: true,
        maxTextBytes: 10,
      }),
    );

    await expect(sync.sendTextToRemote('12345678901')).rejects.toThrow('exceeds');

    const assembler = new ChunkAssembler();
    const frames = encodeChunks('t1', new TextEncoder().encode('x'.repeat(40_000)));
    expect(() => assembler.add(JSON.parse(frames[1]))).toThrow('unknown transfer');
  });
});
