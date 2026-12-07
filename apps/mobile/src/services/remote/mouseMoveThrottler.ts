/**
 * Coalesces high-frequency touch/trackpad `mouse_move` updates to ~60 Hz (16ms)
 * and skips sending when the lossy `input` DataChannel is backed up (>512 KiB).
 * Provides `flush()` so discrete clicks/downs always land at the latest cursor.
 */

export const MOUSE_MOVE_INTERVAL_MS = 16;
export const MAX_LOSSY_BUFFERED_BYTES = 512 * 1024;

export interface MouseMoveThrottlerDeps {
  sendMove: (x: number, y: number) => void;
  getBufferedAmount?: () => number;
  now?: () => number;
}

export class MouseMoveThrottler {
  private pending: { x: number; y: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastSentAt = 0;
  private readonly now: () => number;

  constructor(private readonly deps: MouseMoveThrottlerDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  enqueue(x: number, y: number): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    this.pending = { x: rx, y: ry };

    const elapsed = this.now() - this.lastSentAt;
    if (elapsed >= MOUSE_MOVE_INTERVAL_MS && this.timer === null) {
      this.flush();
      return;
    }

    if (this.timer === null) {
      const delay = Math.max(1, MOUSE_MOVE_INTERVAL_MS - elapsed);
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flush();
      }, delay);
    }
  }

  flush(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const point = this.pending;
    this.pending = null;
    if (!point) return;

    const buffered = this.deps.getBufferedAmount?.() ?? 0;
    if (buffered > MAX_LOSSY_BUFFERED_BYTES) {
      return;
    }

    this.lastSentAt = this.now();
    this.deps.sendMove(point.x, point.y);
  }

  clear(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;
  }
}
