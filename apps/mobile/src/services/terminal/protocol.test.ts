import { describe, expect, it } from 'vitest';
import { inputChunks, MAX_INPUT_CHARACTERS, parseTerminalFrame, requiresPasteConfirmation, terminalSize, TERMINAL_KEYS } from './protocol';

describe('terminal wire protocol', () => {
  it('passes ANSI and Unicode output unchanged, rejecting malformed and oversized frames', () => {
    const data = '\x1b[31mred\x1b[0m 😀';
    expect(parseTerminalFrame(JSON.stringify({ type: 'output', data }))).toEqual({ type: 'output', data });
    expect(parseTerminalFrame('{')).toBeNull();
    expect(parseTerminalFrame(JSON.stringify({ type: 'output', data: {} }))).toBeNull();
    expect(parseTerminalFrame('x'.repeat(524289))).toBeNull();
    expect(parseTerminalFrame(JSON.stringify({ type: 'unknown' }))).toBeNull();
  });
  it('bounds geometry from every adaptive resize and rejects nonfinite geometry', () => {
    expect(terminalSize(0, 900)).toEqual({ cols: 1, rows: 500 });
    expect(terminalSize(90.8, 24.1)).toEqual({ cols: 90, rows: 24 });
    expect(terminalSize(Infinity, 10)).toBeNull();
    expect(terminalSize('80', 10)).toBeNull();
  });
  it('chunks Unicode losslessly without splitting surrogate pairs or exceeding byte limits', () => {
    const input = '😀'.repeat(5000) + '\x1b[A';
    const chunks = inputChunks(input);
    expect(chunks.join('')).toBe(input);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(4096);
      expect(Buffer.byteLength(chunk)).toBeLessThanOrEqual(16384);
      expect(/[\uD800-\uDBFF]$/.test(chunk)).toBe(false);
    }
    expect(() => inputChunks('x'.repeat(MAX_INPUT_CHARACTERS + 1))).toThrow();
  });
  it('requires confirmation for pasted execution/control characters', () => {
    for (const data of ['echo one\necho two', 'cmd\r', '\x1b[200~x', '\x03']) expect(requiresPasteConfirmation(data)).toBe(true);
    expect(requiresPasteConfirmation('echo safe')).toBe(false);
    expect(TERMINAL_KEYS['Ctrl+C']).toBe('\x03');
    expect(TERMINAL_KEYS['↑']).toBe('\x1b[A');
  });
});
