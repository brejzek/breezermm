import { applyTrackpadDelta } from './pointerAcceleration';
import type { InputMode } from './remoteSessionController';
import {
  type Dimensions2D,
  type ViewportTransform,
  applyPinchZoom,
  clampTransform,
  screenToRemote,
} from './viewportMath';

/**
 * Deterministic gesture arbiter for Virtual Trackpad and Direct Touch modes.
 *
 * Prevents pinch, pan, and 2-finger scroll gestures from generating unintended
 * mouse clicks, handles double-tap-and-hold drag + drag-lock, and immediately
 * cancels/releases held buttons on geometry transitions.
 */

export type GestureState =
  | 'idle'
  | 'potential_tap'
  | 'trackpad_move'
  | 'direct_drag'
  | 'double_tap_hold_drag'
  | 'two_finger_scroll'
  | 'pinch_zoom'
  | 'suppressed';

export interface GestureSink {
  sendPointerMove: (x: number, y: number) => void;
  sendMouseDown: (x: number, y: number, button: string) => void;
  sendMouseUp: (x: number, y: number, button: string) => void;
  sendMouseClick: (x: number, y: number, button: string) => void;
  sendMouseScroll: (x: number, y: number, delta: number, deltaX?: number) => void;
  onCursorUpdate?: (cursor: { x: number; y: number }) => void;
  onTransformChange?: (next: ViewportTransform) => void;
  onHaptic?: (kind: 'light' | 'medium') => void;
}

export interface GestureContext {
  mode: InputMode;
  dragLocked: boolean;
  sensitivity: number;
  viewport: Dimensions2D;
  remote: Dimensions2D;
  transform: ViewportTransform;
  suppressed: boolean;
}

export const DOUBLE_TAP_WINDOW_MS = 280;
export const DOUBLE_TAP_MAX_DIST_PX = 28;
export const TAP_SLOP_PX = 8;

export class GestureArbiter {
  private state: GestureState = 'idle';
  private cursor = { x: 0, y: 0 };
  private lastTapAt = 0;
  private lastTapScreen = { x: 0, y: 0 };
  private downScreen = { x: 0, y: 0 };
  private lastMoveAt = 0;
  private lastMoveScreen = { x: 0, y: 0 };
  private pinchStartScale = 1;
  private scrollAccY = 0;
  private scrollAccX = 0;

  constructor(private readonly sink: GestureSink) {}

  getState(): GestureState {
    return this.state;
  }

  getCursor(): { x: number; y: number } {
    return { ...this.cursor };
  }

  setCursor(x: number, y: number, remote: Dimensions2D): void {
    if (remote.width <= 0 || remote.height <= 0) return;
    this.cursor = {
      x: Math.max(0, Math.min(remote.width - 1, Math.round(x))),
      y: Math.max(0, Math.min(remote.height - 1, Math.round(y))),
    };
  }

  suppressAndRelease(ctx: GestureContext): void {
    if (
      this.state === 'double_tap_hold_drag' ||
      this.state === 'direct_drag' ||
      ctx.dragLocked
    ) {
      this.sink.sendMouseUp(this.cursor.x, this.cursor.y, 'left');
    }
    this.state = 'suppressed';
    this.scrollAccX = 0;
    this.scrollAccY = 0;
  }

  onSingleTap(
    screenX: number,
    screenY: number,
    now: number,
    ctx: GestureContext,
  ): void {
    if (ctx.suppressed || this.state === 'pinch_zoom' || this.state === 'two_finger_scroll') {
      return;
    }

    if (ctx.mode === 'direct') {
      const target = screenToRemote(screenX, screenY, ctx.viewport, ctx.remote, ctx.transform);
      if (!target) return; // Letterbox click prevention
      this.cursor = target;
      this.sink.onCursorUpdate?.(this.cursor);
      this.sink.sendPointerMove(target.x, target.y);
      this.sink.sendMouseClick(target.x, target.y, 'left');
      this.sink.onHaptic?.('light');
      return;
    }

    // Trackpad mode: single tap = left click, double tap within window = double click
    const isDouble =
      now - this.lastTapAt <= DOUBLE_TAP_WINDOW_MS &&
      Math.hypot(screenX - this.lastTapScreen.x, screenY - this.lastTapScreen.y) <=
        DOUBLE_TAP_MAX_DIST_PX;

    this.lastTapAt = now;
    this.lastTapScreen = { x: screenX, y: screenY };

    if (isDouble) {
      this.sink.sendMouseClick(this.cursor.x, this.cursor.y, 'left');
      this.sink.onHaptic?.('medium');
    } else {
      this.sink.sendMouseClick(this.cursor.x, this.cursor.y, 'left');
      this.sink.onHaptic?.('light');
    }
  }

  onTwoFingerTap(ctx: GestureContext): void {
    if (ctx.suppressed || this.state === 'pinch_zoom' || this.state === 'two_finger_scroll') {
      return;
    }
    this.sink.sendMouseClick(this.cursor.x, this.cursor.y, 'right');
    this.sink.onHaptic?.('medium');
  }

  onLongPress(screenX: number, screenY: number, ctx: GestureContext): void {
    if (ctx.suppressed || this.state === 'pinch_zoom' || this.state === 'two_finger_scroll') {
      return;
    }
    if (ctx.mode === 'direct') {
      const target = screenToRemote(screenX, screenY, ctx.viewport, ctx.remote, ctx.transform);
      if (!target) return;
      this.cursor = target;
      this.sink.onCursorUpdate?.(this.cursor);
      this.sink.sendPointerMove(target.x, target.y);
    }
    this.sink.sendMouseClick(this.cursor.x, this.cursor.y, 'right');
    this.sink.onHaptic?.('medium');
  }

  onPanStart(
    screenX: number,
    screenY: number,
    pointerCount: number,
    now: number,
    ctx: GestureContext,
  ): void {
    if (ctx.suppressed) {
      this.state = 'suppressed';
      return;
    }
    this.downScreen = { x: screenX, y: screenY };
    this.lastMoveScreen = { x: screenX, y: screenY };
    this.lastMoveAt = now;

    if (pointerCount >= 2) {
      this.state = 'two_finger_scroll';
      this.scrollAccX = 0;
      this.scrollAccY = 0;
      return;
    }

    if (ctx.mode === 'trackpad') {
      const isDoubleHold =
        now - this.lastTapAt <= DOUBLE_TAP_WINDOW_MS &&
        Math.hypot(screenX - this.lastTapScreen.x, screenY - this.lastTapScreen.y) <=
          DOUBLE_TAP_MAX_DIST_PX;
      if (isDoubleHold || ctx.dragLocked) {
        this.state = 'double_tap_hold_drag';
        if (isDoubleHold && !ctx.dragLocked) {
          this.sink.sendMouseDown(this.cursor.x, this.cursor.y, 'left');
          this.sink.onHaptic?.('medium');
        }
      } else {
        this.state = 'trackpad_move';
      }
      return;
    }

    // Direct touch mode
    if (ctx.dragLocked) {
      const target = screenToRemote(screenX, screenY, ctx.viewport, ctx.remote, ctx.transform);
      if (target) {
        this.cursor = target;
        this.sink.onCursorUpdate?.(this.cursor);
        this.sink.sendMouseDown(target.x, target.y, 'left');
      }
      this.state = 'direct_drag';
    } else {
      this.state = 'potential_tap';
    }
  }

  onPanUpdate(
    screenX: number,
    screenY: number,
    pointerCount: number,
    now: number,
    ctx: GestureContext,
  ): void {
    if (ctx.suppressed || this.state === 'suppressed' || this.state === 'pinch_zoom') {
      return;
    }

    const dx = screenX - this.lastMoveScreen.x;
    const dy = screenY - this.lastMoveScreen.y;
    const dtMs = now - this.lastMoveAt;
    this.lastMoveScreen = { x: screenX, y: screenY };
    this.lastMoveAt = now;

    if (pointerCount >= 2 || this.state === 'two_finger_scroll') {
      if (this.state === 'direct_drag' || this.state === 'double_tap_hold_drag') {
        this.sink.sendMouseUp(this.cursor.x, this.cursor.y, 'left');
      }
      this.state = 'two_finger_scroll';
      if (ctx.mode === 'direct' && ctx.transform.scale > 1) {
        const next = clampTransform(
          ctx.transform.scale,
          ctx.transform.translateX + dx,
          ctx.transform.translateY + dy,
          ctx.viewport,
        );
        this.sink.onTransformChange?.(next);
        return;
      }
      // 2-finger scroll in trackpad mode (or unzoomed direct mode)
      this.scrollAccY += dy;
      this.scrollAccX += dx;
      const stepPx = 24;
      const stepsY = Math.trunc(this.scrollAccY / stepPx);
      const stepsX = Math.trunc(this.scrollAccX / stepPx);
      if (stepsY !== 0 || stepsX !== 0) {
        this.scrollAccY -= stepsY * stepPx;
        this.scrollAccX -= stepsX * stepPx;
        this.sink.sendMouseScroll(this.cursor.x, this.cursor.y, -stepsY, -stepsX);
      }
      return;
    }

    if (this.state === 'trackpad_move' || this.state === 'double_tap_hold_drag') {
      this.cursor = applyTrackpadDelta(
        this.cursor,
        dx,
        dy,
        dtMs,
        ctx.sensitivity,
        ctx.remote,
      );
      this.sink.onCursorUpdate?.(this.cursor);
      this.sink.sendPointerMove(this.cursor.x, this.cursor.y);
      return;
    }

    if (this.state === 'direct_drag') {
      const target = screenToRemote(screenX, screenY, ctx.viewport, ctx.remote, ctx.transform);
      if (target) {
        this.cursor = target;
        this.sink.onCursorUpdate?.(this.cursor);
        this.sink.sendPointerMove(target.x, target.y);
      }
      return;
    }

    if (this.state === 'potential_tap') {
      const moved = Math.hypot(screenX - this.downScreen.x, screenY - this.downScreen.y);
      if (moved > TAP_SLOP_PX && ctx.transform.scale > 1) {
        // Pan zoomed viewport with 1 finger when dragLock is off
        const next = clampTransform(
          ctx.transform.scale,
          ctx.transform.translateX + dx,
          ctx.transform.translateY + dy,
          ctx.viewport,
        );
        this.sink.onTransformChange?.(next);
      }
    }
  }

  onPanEnd(ctx: GestureContext): void {
    if (
      (this.state === 'double_tap_hold_drag' || this.state === 'direct_drag') &&
      !ctx.dragLocked
    ) {
      this.sink.sendMouseUp(this.cursor.x, this.cursor.y, 'left');
    } else if (this.state === 'direct_drag' && ctx.dragLocked) {
      this.sink.sendMouseUp(this.cursor.x, this.cursor.y, 'left');
    }
    this.state = 'idle';
  }

  onPinchStart(ctx: GestureContext): void {
    if (ctx.suppressed) return;
    if (this.state === 'double_tap_hold_drag' || this.state === 'direct_drag') {
      this.sink.sendMouseUp(this.cursor.x, this.cursor.y, 'left');
    }
    this.state = 'pinch_zoom';
    this.pinchStartScale = ctx.transform.scale;
  }

  onPinchUpdate(
    pinchScale: number,
    focalX: number,
    focalY: number,
    ctx: GestureContext,
  ): void {
    if (ctx.suppressed || this.state !== 'pinch_zoom') return;
    const next = applyPinchZoom(
      ctx.transform,
      focalX,
      focalY,
      this.pinchStartScale * pinchScale,
      ctx.viewport,
    );
    this.sink.onTransformChange?.(next);
  }

  onPinchEnd(): void {
    if (this.state === 'pinch_zoom') {
      this.state = 'idle';
    }
  }
}
