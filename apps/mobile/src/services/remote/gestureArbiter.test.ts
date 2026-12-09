import { describe, expect, it, vi } from 'vitest';
import { GestureArbiter, type GestureContext } from './gestureArbiter';
import { applyTrackpadDelta } from './pointerAcceleration';
import { IDENTITY_TRANSFORM } from './viewportMath';

function makeContext(overrides: Partial<GestureContext> = {}): GestureContext {
  return {
    mode: 'trackpad',
    dragLocked: false,
    sensitivity: 1.0,
    viewport: { width: 390, height: 844 },
    remote: { width: 1920, height: 1080 },
    transform: IDENTITY_TRANSFORM,
    suppressed: false,
    ...overrides,
  };
}

describe('gestureArbiter & pointerAcceleration', () => {
  it('applies velocity-based pointer acceleration and clamps to remote bounds', () => {
    const slow = applyTrackpadDelta({ x: 500, y: 500 }, 5, 0, 50, 1.0, {
      width: 1920,
      height: 1080,
    });
    const fast = applyTrackpadDelta({ x: 500, y: 500 }, 50, 0, 10, 1.0, {
      width: 1920,
      height: 1080,
    });
    expect(fast.x - 500).toBeGreaterThan((slow.x - 500) * 10);

    const clamped = applyTrackpadDelta({ x: 1900, y: 1070 }, 500, 500, 10, 2.0, {
      width: 1920,
      height: 1080,
    });
    expect(clamped).toEqual({ x: 1919, y: 1079 });
  });

  it('prevents pinch and 2-finger scroll from generating unintended mouse clicks', () => {
    const sink = {
      sendPointerMove: vi.fn(),
      sendMouseDown: vi.fn(),
      sendMouseUp: vi.fn(),
      sendMouseClick: vi.fn(),
      sendMouseScroll: vi.fn(),
    };
    const arbiter = new GestureArbiter(sink);
    const ctx = makeContext();

    arbiter.onPinchStart(ctx);
    expect(arbiter.getState()).toBe('pinch_zoom');
    arbiter.onSingleTap(100, 400, 1000, ctx);
    expect(sink.sendMouseClick).not.toHaveBeenCalled();
    arbiter.onPinchEnd();
    expect(arbiter.getState()).toBe('idle');

    // 2-finger scroll sends mouse_scroll without clicks
    arbiter.onPanStart(150, 400, 2, 1100, ctx);
    arbiter.onPanUpdate(150, 340, 2, 1120, ctx);
    expect(sink.sendMouseScroll).toHaveBeenCalled();
    expect(sink.sendMouseClick).not.toHaveBeenCalled();
    arbiter.onPanEnd(ctx);
  });

  it('supports double-tap-and-hold drag in trackpad mode and tap/long-press in direct mode', () => {
    const sink = {
      sendPointerMove: vi.fn(),
      sendMouseDown: vi.fn(),
      sendMouseUp: vi.fn(),
      sendMouseClick: vi.fn(),
      sendMouseScroll: vi.fn(),
    };
    const arbiter = new GestureArbiter(sink);
    const trackpadCtx = makeContext({ mode: 'trackpad' });
    arbiter.setCursor(400, 300, trackpadCtx.remote);

    // First tap + second tap-hold enters drag
    arbiter.onSingleTap(200, 400, 1000, trackpadCtx);
    arbiter.onPanStart(200, 400, 1, 1150, trackpadCtx);
    expect(arbiter.getState()).toBe('double_tap_hold_drag');
    expect(sink.sendMouseDown).toHaveBeenCalledWith(400, 300, 'left');
    arbiter.onPanUpdate(220, 410, 1, 1170, trackpadCtx);
    expect(sink.sendPointerMove).toHaveBeenCalled();
    arbiter.onPanEnd(trackpadCtx);
    expect(sink.sendMouseUp).toHaveBeenCalled();

    // Direct touch mode: tap moves + clicks; long-press right-clicks; letterbox ignores
    const directCtx = makeContext({
      mode: 'direct',
      viewport: { width: 844, height: 390 },
    });
    sink.sendMouseClick.mockClear();
    arbiter.onSingleTap(422, 195, 2000, directCtx);
    expect(sink.sendMouseClick).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 'left');

    arbiter.onLongPress(422, 195, directCtx);
    expect(sink.sendMouseClick).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 'right');
  });

  it('suppresses pointer input and releases held buttons on geometry transitions', () => {
    const sink = {
      sendPointerMove: vi.fn(),
      sendMouseDown: vi.fn(),
      sendMouseUp: vi.fn(),
      sendMouseClick: vi.fn(),
      sendMouseScroll: vi.fn(),
    };
    const arbiter = new GestureArbiter(sink);
    const ctx = makeContext({ dragLocked: true });
    arbiter.onPanStart(100, 200, 1, 1000, ctx);
    arbiter.suppressAndRelease(ctx);
    expect(arbiter.getState()).toBe('suppressed');
    expect(sink.sendMouseUp).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 'left');
  });

  it('releases held drag mouse button when transitioning to 2-finger pan/scroll or pinch', () => {
    const sink = {
      sendPointerMove: vi.fn(),
      sendMouseDown: vi.fn(),
      sendMouseUp: vi.fn(),
      sendMouseClick: vi.fn(),
      sendMouseScroll: vi.fn(),
    };
    const arbiter = new GestureArbiter(sink);
    const directLocked = makeContext({
      mode: 'direct',
      dragLocked: true,
      viewport: { width: 844, height: 390 },
      transform: { scale: 2, translateX: 40, translateY: -20 },
    });

    arbiter.onPanStart(422, 195, 1, 1000, directLocked);
    expect(arbiter.getState()).toBe('direct_drag');
    expect(sink.sendMouseDown).toHaveBeenCalledTimes(1);

    // Adding a second finger transitions to 2-finger pan/scroll and releases the held drag.
    arbiter.onPanUpdate(440, 210, 2, 1020, directLocked);
    expect(arbiter.getState()).toBe('two_finger_scroll');
    expect(sink.sendMouseUp).toHaveBeenCalledTimes(1);

    // Pinch starting during an active drag also releases the held button cleanly.
    sink.sendMouseDown.mockClear();
    sink.sendMouseUp.mockClear();
    arbiter.onPanEnd(directLocked);
    arbiter.onPanStart(422, 195, 1, 1100, directLocked);
    expect(arbiter.getState()).toBe('direct_drag');
    arbiter.onPinchStart(directLocked);
    expect(arbiter.getState()).toBe('pinch_zoom');
    expect(sink.sendMouseUp).toHaveBeenCalledTimes(1);
    arbiter.onSingleTap(422, 195, 1120, directLocked);
    expect(sink.sendMouseClick).not.toHaveBeenCalled();
    arbiter.onPinchEnd();
    expect(arbiter.getState()).toBe('idle');
  });

  it('maps direct-touch tap and long-press accurately while zoomed and panned', () => {
    const sink = {
      sendPointerMove: vi.fn(),
      sendMouseDown: vi.fn(),
      sendMouseUp: vi.fn(),
      sendMouseClick: vi.fn(),
      sendMouseScroll: vi.fn(),
    };
    const arbiter = new GestureArbiter(sink);
    const viewport = { width: 1000, height: 500 };
    const remote = { width: 1920, height: 1080 };
    const transform = { scale: 2.5, translateX: 120, translateY: -60 };
    const zoomedCtx = makeContext({ mode: 'direct', viewport, remote, transform });

    arbiter.onSingleTap(620, 190, 1000, zoomedCtx);
    expect(sink.sendMouseClick).toHaveBeenCalledWith(960, 540, 'left');

    arbiter.onLongPress(620, 190, zoomedCtx);
    expect(sink.sendMouseClick).toHaveBeenCalledWith(960, 540, 'right');
  });
});
