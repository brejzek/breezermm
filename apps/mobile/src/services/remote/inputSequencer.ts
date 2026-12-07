/**
 * Reliable input protocol sequencer for Breeze mobile.
 *
 * Adapted directly from apps/viewer/src/lib/inputSequencer.ts (W2b/W2c):
 *  - Legacy mode: events go on `input` with no extra fields.
 *  - Reliable mode: every event carries strictly increasing `seq` across both
 *    channels and `epoch`; pointer events also carry `geoEpoch`.
 *  - `mouse_move` stays on lossy `input` and carries `after` (last discrete seq).
 *  - Discrete events go on `input-r` (ordered, reliable).
 */

export type InputRoute = 'input' | 'input-r';

export interface RoutedInput {
  channel: InputRoute;
  payload: Record<string, unknown>;
}

export const MAX_INPUT_SEQ = Number.MAX_SAFE_INTEGER;
const MAX_EPOCH = 2 ** 32 - 1;

export const MAX_INPUT_COORDINATE_ABS = 100_000;
export const MAX_INPUT_SCROLL_DELTA = 120;
export const MAX_INPUT_KEY_BYTES = 64;
export const MAX_INPUT_MODIFIERS = 8;

const ALLOWED_TYPES = new Set([
  'mouse_move',
  'mouse_click',
  'mouse_down',
  'mouse_up',
  'mouse_scroll',
  'key_press',
  'key_down',
  'key_up',
  'input_reset',
]);
const BASE_BUTTONS = new Set(['', 'left', 'right', 'middle']);
const EXTRA_BUTTONS = new Set(['back', 'forward']);
const KEY_EVENTS = new Set(['key_press', 'key_down', 'key_up']);

export const RESYNC_RESEND_AFTER_MS = 2000;

export interface ExtendedInput {
  keyCodes: boolean;
  extraButtons: boolean;
  horizontalWheel: boolean;
}

const NO_EXTENDED: ExtendedInput = {
  keyCodes: false,
  extraButtons: false,
  horizontalWheel: false,
};

export function parseEpoch(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  if (value < 1 || value > MAX_EPOCH) return null;
  return value;
}

export function isPointerEvent(type: unknown): boolean {
  return typeof type === 'string' && type.startsWith('mouse_');
}

function utf8Bytes(s: string): number {
  return new TextEncoder().encode(s).length;
}

function clampAbs(v: unknown, max: number): unknown {
  if (typeof v !== 'number' || !Number.isFinite(v)) return v;
  return Math.max(-max, Math.min(max, Math.trunc(v)));
}

export function clampInputEvent(
  event: Record<string, unknown>,
): Record<string, unknown> | null {
  if (typeof event.type !== 'string' || !ALLOWED_TYPES.has(event.type)) return null;
  const out: Record<string, unknown> = { ...event };
  if ('x' in out) out.x = clampAbs(out.x, MAX_INPUT_COORDINATE_ABS);
  if ('y' in out) out.y = clampAbs(out.y, MAX_INPUT_COORDINATE_ABS);
  if ('delta' in out) out.delta = clampAbs(out.delta, MAX_INPUT_SCROLL_DELTA);
  if ('deltaX' in out) out.deltaX = clampAbs(out.deltaX, MAX_INPUT_SCROLL_DELTA);
  if ('button' in out) {
    const b = out.button;
    if (typeof b !== 'string' || !(BASE_BUTTONS.has(b) || EXTRA_BUTTONS.has(b))) {
      return null;
    }
  }
  if (KEY_EVENTS.has(out.type as string)) {
    const key = out.key;
    if (typeof key !== 'string' || key.length === 0 || utf8Bytes(key) > MAX_INPUT_KEY_BYTES) {
      return null;
    }
  }
  if (
    'modifiers' in out &&
    Array.isArray(out.modifiers) &&
    out.modifiers.length > MAX_INPUT_MODIFIERS
  ) {
    return null;
  }
  if (
    'code' in out &&
    (typeof out.code !== 'string' ||
      out.code.length === 0 ||
      utf8Bytes(out.code) > MAX_INPUT_KEY_BYTES)
  ) {
    delete out.code;
  }
  return out;
}

export class InputSequencer {
  private seq: number;
  private reliable = false;
  private exhausted = false;
  private epoch = 0;
  private geoEpoch = 0;
  private lastDiscrete = 0;
  private knownEpoch = 0;
  private knownGeoEpoch = 0;
  private lastResetEpoch = 0;
  private lastResetAt = 0;
  private extendedCaps: ExtendedInput = NO_EXTENDED;

  constructor(startSeq = 0) {
    this.seq = startSeq;
  }

  isReliable(): boolean {
    return this.reliable;
  }

  extended(): ExtendedInput {
    return this.reliable ? this.extendedCaps : NO_EXTENDED;
  }

  setExtendedInput(caps: ExtendedInput): void {
    this.extendedCaps = { ...caps };
  }

  noteEpochs(inputEpoch: unknown, geoEpoch: unknown): void {
    const e = parseEpoch(inputEpoch);
    const g = parseEpoch(geoEpoch);
    if (e !== null) this.knownEpoch = e;
    if (g !== null) {
      this.knownGeoEpoch = g;
      if (this.reliable) this.geoEpoch = g;
    }
  }

  latestEpochs(): { inputEpoch: number; geoEpoch: number } {
    return { inputEpoch: this.knownEpoch, geoEpoch: this.knownGeoEpoch };
  }

  enter(inputEpoch: unknown, geoEpoch: unknown, now: number): RoutedInput | null {
    const e = parseEpoch(inputEpoch);
    const g = parseEpoch(geoEpoch);
    if (e === null || g === null || this.exhausted) return null;
    this.knownEpoch = e;
    this.knownGeoEpoch = g;
    this.epoch = e;
    this.geoEpoch = g;
    this.reliable = true;
    return this.makeReset(now);
  }

  leave(): void {
    this.reliable = false;
  }

  setGeoEpoch(geoEpoch: unknown): void {
    this.noteEpochs(undefined, geoEpoch);
  }

  onInputEpoch(epoch: unknown, now: number, reason?: string): RoutedInput | null {
    const e = parseEpoch(epoch);
    if (e === null) return null;
    this.knownEpoch = e;
    if (!this.reliable) return null;
    if (e === this.lastResetEpoch) {
      if (reason !== 'resync' || now - this.lastResetAt < RESYNC_RESEND_AFTER_MS) {
        return null;
      }
    }
    this.epoch = e;
    return this.makeReset(now);
  }

  isNewEpoch(epoch: unknown): boolean {
    const e = parseEpoch(epoch);
    return e !== null && e !== this.lastResetEpoch;
  }

  resetCurrent(now = Date.now()): RoutedInput | null {
    if (!this.reliable) return null;
    return this.makeReset(now);
  }

  route(event: Record<string, unknown>): RoutedInput | null {
    if (!this.reliable) return { channel: 'input', payload: event };
    const ext = this.extendedCaps;
    if (
      !ext.extraButtons &&
      typeof event.button === 'string' &&
      EXTRA_BUTTONS.has(event.button)
    ) {
      return null;
    }
    const clamped = clampInputEvent(event);
    if (!clamped) return null;
    if (!ext.keyCodes) {
      delete clamped.code;
      delete clamped.numLock;
    }
    if (!ext.horizontalWheel) delete clamped.deltaX;

    const seq = this.nextSeq();
    if (seq === null) return { channel: 'input', payload: event };
    clamped.seq = seq;
    clamped.epoch = this.epoch;
    if (isPointerEvent(clamped.type)) clamped.geoEpoch = this.geoEpoch;
    if (clamped.type === 'mouse_move') {
      clamped.after = this.lastDiscrete;
      return { channel: 'input', payload: clamped };
    }
    this.lastDiscrete = seq;
    return { channel: 'input-r', payload: clamped };
  }

  private makeReset(now: number): RoutedInput | null {
    const seq = this.nextSeq();
    if (seq === null) return null;
    this.lastDiscrete = seq;
    this.lastResetEpoch = this.epoch;
    this.lastResetAt = now;
    return {
      channel: 'input-r',
      payload: { type: 'input_reset', seq, epoch: this.epoch },
    };
  }

  private nextSeq(): number | null {
    if (this.seq >= MAX_INPUT_SEQ) {
      this.exhausted = true;
      this.reliable = false;
      return null;
    }
    this.seq += 1;
    return this.seq;
  }
}
