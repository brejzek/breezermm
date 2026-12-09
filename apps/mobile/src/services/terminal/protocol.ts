/** Existing terminalWs.ts JSON protocol. Never interpret terminal output as HTML. */
export const MAX_INPUT_CHARACTERS = 131072;
export const MAX_OUTPUT_CHARACTERS = 524288;
export type TerminalFrame =
  | { type: 'output'; data: string }
  | { type: 'connected' }
  | { type: 'ping' | 'pong' }
  | { type: 'error'; code?: string };

export function parseTerminalFrame(raw: unknown): TerminalFrame | null {
  if (typeof raw !== 'string' || raw.length > MAX_OUTPUT_CHARACTERS) return null;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    if (value.type === 'output' && typeof value.data === 'string') return { type: 'output', data: value.data };
    if (value.type === 'connected' || value.type === 'ping' || value.type === 'pong') return { type: value.type };
    if (value.type === 'error') return { type: 'error', code: typeof value.code === 'string' ? value.code : undefined };
    return null;
  } catch { return null; }
}

export function terminalSize(cols: unknown, rows: unknown): { cols: number; rows: number } | null {
  if (typeof cols !== 'number' || typeof rows !== 'number' || !Number.isFinite(cols) || !Number.isFinite(rows)) return null;
  return { cols: Math.max(1, Math.min(500, Math.floor(cols))), rows: Math.max(1, Math.min(500, Math.floor(rows))) };
}

/** Keep frames under both the JS character and agent UTF-8 byte ceilings. */
export function inputChunks(data: string): string[] {
  if (data.length > MAX_INPUT_CHARACTERS) throw new Error('Paste is too large. Use File Browser to transfer a file.');
  const result: string[] = [];
  let chunk = '';
  for (const character of data) {
    if (chunk.length + character.length > 4096) { result.push(chunk); chunk = ''; }
    chunk += character;
  }
  if (chunk) result.push(chunk);
  return result;
}

export function requiresPasteConfirmation(data: string): boolean {
  return /[\r\n\x00-\x08\x0b-\x1f\x7f]/.test(data);
}

export const TERMINAL_KEYS = {
  'Ctrl+C': '\x03', 'Ctrl+D': '\x04', 'Ctrl+Z': '\x1a', Tab: '\t', Esc: '\x1b',
  '↑': '\x1b[A', '↓': '\x1b[B', '→': '\x1b[C', '←': '\x1b[D', Home: '\x1b[H', End: '\x1b[F',
} as const;
