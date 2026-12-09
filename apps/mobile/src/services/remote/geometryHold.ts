/**
 * Pointer input hold guards across remote resolution changes and local
 * viewport/fold/orientation geometry transitions.
 *
 * `GeometryHold` is adapted from apps/viewer/src/lib/geometryHold.ts.
 */

export const GEOMETRY_HOLD_MAX_MS = 1500;
export const VIEWPORT_TRANSITION_HOLD_MS = 250;

interface PendingGeometry {
  width: number;
  height: number;
  until: number;
}

function positiveInt(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;
}

export class GeometryHold {
  private pending: PendingGeometry | null = null;

  onControlMessage(msg: Record<string, unknown>, now: number): void {
    if (msg.type !== 'monitor_switched') return;
    if (msg.reason !== 'resolution_change') {
      this.pending = null;
      return;
    }
    const width = positiveInt(msg.width);
    const height = positiveInt(msg.height);
    if (width === null || height === null) return;
    this.pending = { width, height, until: now + GEOMETRY_HOLD_MAX_MS };
  }

  shouldHold(videoWidth: number, videoHeight: number, now: number): boolean {
    const p = this.pending;
    if (!p) return false;
    if (now >= p.until || (videoWidth === p.width && videoHeight === p.height)) {
      this.pending = null;
      return false;
    }
    return true;
  }

  clear(): void {
    this.pending = null;
  }
}

export class ViewportTransitionHold {
  private holdUntil = 0;

  trigger(now: number, durationMs: number = VIEWPORT_TRANSITION_HOLD_MS): void {
    this.holdUntil = Math.max(this.holdUntil, now + durationMs);
  }

  isHeld(now: number): boolean {
    return now < this.holdUntil;
  }

  clear(): void {
    this.holdUntil = 0;
  }
}
