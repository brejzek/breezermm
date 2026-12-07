import type { RemoteDesktopSessionHandle } from './webrtcSession';
import {
  type ModifierKey,
  type ModifierStateMap,
  activeModifiersList,
  consumeLatchedModifiers,
} from './modifierState';

/**
 * Remote keyboard translation, `type_text` UTF-16 chunking, and key-synthesis
 * fallback for Breeze mobile.
 *
 * Adapted from apps/viewer/src/lib/pasteText.ts and apps/viewer/src/lib/paste.ts.
 * Never logs entered text or keystroke payloads.
 */

export const TYPE_TEXT_CHUNK_UNITS = 2000;

export const SHIFTED_TO_BASE: Record<string, string> = {
  '~': '`',
  '!': '1',
  '@': '2',
  '#': '3',
  $: '4',
  '%': '5',
  '^': '6',
  '&': '7',
  '*': '8',
  '(': '9',
  ')': '0',
  _: '-',
  '+': '=',
  '{': '[',
  '}': ']',
  '|': '\\',
  ':': ';',
  '"': "'",
  '<': ',',
  '>': '.',
  '?': '/',
};

export interface SynthesizedKeyEvent {
  key: string;
  modifiers: ModifierKey[];
}

export function chunkTextForInjection(
  text: string,
  maxUnits: number = TYPE_TEXT_CHUNK_UNITS,
): string[] {
  if (!text) return [];
  const limit = Math.max(1, Math.floor(maxUnits));
  const chunks: string[] = [];
  let current = '';
  for (const codePoint of text) {
    if (current.length > 0 && current.length + codePoint.length > limit) {
      chunks.push(current);
      current = '';
    }
    current += codePoint;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export function charToKeyEvent(char: string): SynthesizedKeyEvent | null {
  if (char === '\n' || char === '\r') {
    return { key: 'return', modifiers: [] };
  }
  if (char === '\t') {
    return { key: 'tab', modifiers: [] };
  }
  if (char >= 'A' && char <= 'Z') {
    return { key: char.toLowerCase(), modifiers: ['shift'] };
  }
  if (char in SHIFTED_TO_BASE) {
    return { key: SHIFTED_TO_BASE[char], modifiers: ['shift'] };
  }
  if (char.length === 1) {
    return { key: char, modifiers: [] };
  }
  return null;
}

export function textToKeyEvents(text: string): SynthesizedKeyEvent[] {
  const events: SynthesizedKeyEvent[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\r' && text[i + 1] === '\n') {
      events.push({ key: 'return', modifiers: [] });
      i += 1;
      continue;
    }
    const ev = charToKeyEvent(ch);
    if (ev) events.push(ev);
  }
  return events;
}

export const SPECIAL_KEYS = [
  { id: 'escape', label: 'Esc' },
  { id: 'tab', label: 'Tab' },
  { id: 'delete', label: 'Del' },
  { id: 'up', label: '↑' },
  { id: 'down', label: '↓' },
  { id: 'left', label: '←' },
  { id: 'right', label: '→' },
] as const;

export const FUNCTION_KEYS = [
  'f1',
  'f2',
  'f3',
  'f4',
  'f5',
  'f6',
  'f7',
  'f8',
  'f9',
  'f10',
  'f11',
  'f12',
] as const;

/**
 * Send committed software-keyboard text to the remote host.
 * Uses `type_text` when no non-Shift modifiers are active and the agent
 * advertises `typeText: true`; otherwise falls back to `key_press` synthesis
 * with active modifiers merged.
 */
export function sendSoftwareText(
  text: string,
  modifiers: ModifierStateMap,
  handle: Pick<RemoteDesktopSessionHandle, 'sendTypeText' | 'sendKeyPress'>,
): ModifierStateMap {
  if (!text) return modifiers;
  const active = activeModifiersList(modifiers);
  const hasChordModifier = active.some((m) => m !== 'shift');

  if (!hasChordModifier) {
    const chunks = chunkTextForInjection(text);
    let allSentViaTypeText = true;
    for (const chunk of chunks) {
      if (!handle.sendTypeText(chunk)) {
        allSentViaTypeText = false;
        break;
      }
    }
    if (allSentViaTypeText) {
      return consumeLatchedModifiers(modifiers);
    }
  }

  for (const ev of textToKeyEvents(text)) {
    const merged = Array.from(new Set<ModifierKey>([...ev.modifiers, ...active]));
    handle.sendKeyPress(ev.key, merged, false);
  }
  return consumeLatchedModifiers(modifiers);
}

/**
 * Send a named special key (`backspace`, `return`, `escape`, `tab`, `delete`,
 * `up`/`down`/`left`/`right`, `f1`..`f12`) with active sticky modifiers.
 */
export function sendSpecialKey(
  key: string,
  modifiers: ModifierStateMap,
  handle: Pick<RemoteDesktopSessionHandle, 'sendKeyPress'>,
): ModifierStateMap {
  const active = activeModifiersList(modifiers);
  handle.sendKeyPress(key, active, false);
  return consumeLatchedModifiers(modifiers);
}
