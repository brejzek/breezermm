import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import type { SharedValue } from 'react-native-reanimated';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { GestureArbiter, GestureContext } from '../../services/remote/gestureArbiter';
import { applyPinchGesture, clampTransform } from '../../services/remote/viewportMath';

interface Options {
  arbiter: GestureArbiter;
  getContext: () => GestureContext;
  onTransform: (scale: number, x: number, y: number, finished: boolean) => void;
  scale: SharedValue<number>;
  x: SharedValue<number>;
  y: SharedValue<number>;
  keyboardShiftY: SharedValue<number>;
  width: number;
  height: number;
  direct: boolean;
  dragLocked: boolean;
}

/** Keep visual transforms on UI; only RN-defined callbacks cross the runtime boundary. */
export function useRemoteDesktopGestures({
  arbiter,
  getContext,
  onTransform,
  scale,
  x,
  y,
  keyboardShiftY,
  width,
  height,
  direct,
  dragLocked,
}: Options) {
  const viewportWidth = useSharedValue(width);
  const viewportHeight = useSharedValue(height);
  const directSv = useSharedValue(direct);
  const dragLockedSv = useSharedValue(dragLocked);
  const geometryVersion = useSharedValue(0);
  const pinchActive = useSharedValue(false);
  const pinched = useSharedValue(false);
  const panStarted = useSharedValue(false);
  const pannedVisually = useSharedValue(false);
  const multiTouch = useSharedValue(false);
  const startScale = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startFocalX = useSharedValue(0);
  const startFocalY = useSharedValue(0);
  const pinchVersion = useSharedValue(0);
  const panVersion = useSharedValue(0);
  const lastPanX = useSharedValue(0);
  const lastPanY = useSharedValue(0);

  // These refs are read exclusively on RN, never captured by a worklet.
  const live = useRef({ arbiter, getContext, onTransform });
  live.current = { arbiter, getContext, onTransform };

  useEffect(() => {
    viewportWidth.value = width;
    viewportHeight.value = height;
    geometryVersion.value += 1;
  }, [width, height, viewportWidth, viewportHeight, geometryVersion]);

  useEffect(() => {
    directSv.value = direct;
    dragLockedSv.value = dragLocked;
  }, [direct, dragLocked, directSv, dragLockedSv]);

  const commitTransform = useCallback((s: number, tx: number, ty: number, finished: boolean) => {
    live.current.onTransform(s, tx, ty, finished);
  }, []);

  const tap = useCallback((px: number, py: number, s: number, tx: number, displayedTy: number) => {
    const { arbiter: a, getContext: ctx } = live.current;
    a.onSingleTap(px, py, Date.now(), {
      ...ctx(),
      transform: { scale: s, translateX: tx, translateY: displayedTy },
    });
  }, []);

  const rightTap = useCallback(() => {
    const { arbiter: a, getContext: ctx } = live.current;
    a.onTwoFingerTap(ctx());
  }, []);

  const longPress = useCallback(
    (px: number, py: number, s: number, tx: number, displayedTy: number) => {
      const { arbiter: a, getContext: ctx } = live.current;
      a.onLongPress(px, py, {
        ...ctx(),
        transform: { scale: s, translateX: tx, translateY: displayedTy },
      });
    },
    [],
  );

  const panStart = useCallback(
    (px: number, py: number, count: number, s: number, tx: number, displayedTy: number) => {
      const { arbiter: a, getContext: ctx } = live.current;
      if (a.getState() === 'pinch_zoom') return;
      a.onPanStart(px, py, count, Date.now(), {
        ...ctx(),
        transform: { scale: s, translateX: tx, translateY: displayedTy },
      });
    },
    [],
  );

  const panUpdate = useCallback(
    (
      px: number,
      py: number,
      count: number,
      s: number,
      tx: number,
      ty: number,
      displayedTy: number,
      visualPan: boolean,
    ) => {
      const { arbiter: a, getContext: ctx, onTransform: updateTransform } = live.current;
      if (a.getState() === 'pinch_zoom') return;
      if (visualPan) {
        const state = a.getState();
        if (state === 'direct_drag' || state === 'double_tap_hold_drag') {
          a.onPanEnd(ctx());
        }
        updateTransform(s, tx, ty, false);
        return;
      }
      a.onPanUpdate(px, py, count, Date.now(), {
        ...ctx(),
        transform: { scale: s, translateX: tx, translateY: displayedTy },
      });
    },
    [],
  );

  const panEnd = useCallback(() => {
    const { arbiter: a, getContext: ctx } = live.current;
    if (a.getState() !== 'pinch_zoom') a.onPanEnd(ctx());
  }, []);

  const pinchStart = useCallback((s: number, tx: number, ty: number) => {
    const { arbiter: a, getContext: ctx, onTransform: updateTransform } = live.current;
    updateTransform(s, tx, ty, false);
    a.onPinchStart({
      ...ctx(),
      transform: { scale: s, translateX: tx, translateY: ty },
    });
  }, []);

  const pinchEnd = useCallback((s: number, tx: number, ty: number) => {
    const { arbiter: a, onTransform: updateTransform } = live.current;
    updateTransform(s, tx, ty, true);
    a.onPinchEnd();
  }, []);

  const dockPanStart = useCallback((px: number, py: number, count: number) => {
    const { arbiter: a, getContext: ctx } = live.current;
    a.onPanStart(px, py, count, Date.now(), { ...ctx(), mode: 'trackpad' });
  }, []);

  const dockPanUpdate = useCallback((px: number, py: number, count: number) => {
    const { arbiter: a, getContext: ctx } = live.current;
    a.onPanUpdate(px, py, count, Date.now(), { ...ctx(), mode: 'trackpad' });
  }, []);

  const dockPanEnd = useCallback(() => {
    const { arbiter: a, getContext: ctx } = live.current;
    a.onPanEnd({ ...ctx(), mode: 'trackpad' });
  }, []);

  const composedGestures = useMemo(() => {
    const singleTap = Gesture.Tap()
      .maxDeltaX(10)
      .maxDeltaY(10)
      .onBegin(() => {
        multiTouch.value = false;
      })
      .onTouchesDown((e) => {
        if (e.numberOfTouches > 1) multiTouch.value = true;
      })
      .onEnd((e, success) => {
        if (success && !multiTouch.value && !pinchActive.value && !pinched.value) {
          scheduleOnRN(tap, e.x, e.y, scale.value, x.value, y.value + keyboardShiftY.value);
        }
      });

    const twoFingerTap = Gesture.Tap()
      .minPointers(2)
      .maxDeltaX(16)
      .maxDeltaY(16)
      .onEnd((_, success) => {
        if (success && !pinchActive.value && !pinched.value) {
          scheduleOnRN(rightTap);
        }
      });

    const hold = Gesture.LongPress()
      .numberOfPointers(1)
      .minDuration(380)
      .onStart((e) => {
        if (!multiTouch.value && !pinchActive.value && !pinched.value) {
          scheduleOnRN(longPress, e.x, e.y, scale.value, x.value, y.value + keyboardShiftY.value);
        }
      });

    const pan = Gesture.Pan()
      .minPointers(1)
      .maxPointers(2)
      .minDistance(6)
      .onBegin(() => {
        if (!pinchActive.value) pinched.value = false;
        panStarted.value = false;
        pannedVisually.value = false;
      })
      .onStart((e) => {
        lastPanX.value = e.translationX;
        lastPanY.value = e.translationY;
        panVersion.value = geometryVersion.value;
        if (!pinchActive.value) {
          panStarted.value = true;
          scheduleOnRN(
            panStart,
            e.x,
            e.y,
            e.numberOfPointers,
            scale.value,
            x.value,
            y.value + keyboardShiftY.value,
          );
        }
      })
      .onUpdate((e) => {
        const dx = e.translationX - lastPanX.value;
        const dy = e.translationY - lastPanY.value;
        lastPanX.value = e.translationX;
        lastPanY.value = e.translationY;
        if (pinchActive.value || pinched.value || panVersion.value !== geometryVersion.value) {
          return;
        }
        const visualPan =
          directSv.value &&
          scale.value > 1 &&
          (!dragLockedSv.value || e.numberOfPointers >= 2);
        if (visualPan) {
          const next = clampTransform(scale.value, x.value + dx, y.value + dy, {
            width: viewportWidth.value,
            height: viewportHeight.value,
          });
          x.value = next.translateX;
          y.value = next.translateY;
          pannedVisually.value = true;
        }
        scheduleOnRN(
          panUpdate,
          e.x,
          e.y,
          e.numberOfPointers,
          scale.value,
          x.value,
          y.value,
          y.value + keyboardShiftY.value,
          visualPan,
        );
      })
      .onFinalize(() => {
        if (panStarted.value) {
          scheduleOnRN(panEnd);
          if (pannedVisually.value && !pinchActive.value) {
            scheduleOnRN(commitTransform, scale.value, x.value, y.value, true);
          }
        }
        panStarted.value = false;
        pannedVisually.value = false;
      });

    const pinch = Gesture.Pinch()
      .onStart((e) => {
        pinchActive.value = true;
        pinched.value = true;
        pinchVersion.value = geometryVersion.value;
        startScale.value = scale.value;
        startX.value = x.value;
        startY.value = y.value;
        startFocalX.value = e.focalX;
        startFocalY.value = e.focalY - keyboardShiftY.value;
        scheduleOnRN(pinchStart, scale.value, x.value, y.value);
      })
      .onUpdate((e) => {
        if (pinchVersion.value !== geometryVersion.value) return;
        const next = applyPinchGesture(
          { scale: startScale.value, translateX: startX.value, translateY: startY.value },
          startFocalX.value,
          startFocalY.value,
          e.focalX,
          e.focalY - keyboardShiftY.value,
          e.scale,
          { width: viewportWidth.value, height: viewportHeight.value },
        );
        scale.value = next.scale;
        x.value = next.translateX;
        y.value = next.translateY;
        scheduleOnRN(commitTransform, next.scale, next.translateX, next.translateY, false);
      })
      .onFinalize(() => {
        if (pinchActive.value) {
          scheduleOnRN(pinchEnd, scale.value, x.value, y.value);
        }
        pinchActive.value = false;
      });

    // Pan must not win a race against pinch: pinch can take over an active pan.
    // Once either activates, taps/holds fail, preventing pinch-release clicks.
    return Gesture.Race(
      Gesture.Simultaneous(pinch, pan),
      Gesture.Exclusive(twoFingerTap, hold, singleTap),
    );
  }, [
    scale,
    x,
    y,
    keyboardShiftY,
    viewportWidth,
    viewportHeight,
    directSv,
    dragLockedSv,
    geometryVersion,
    pinchActive,
    pinched,
    panStarted,
    pannedVisually,
    multiTouch,
    startScale,
    startX,
    startY,
    startFocalX,
    startFocalY,
    pinchVersion,
    panVersion,
    lastPanX,
    lastPanY,
    tap,
    rightTap,
    longPress,
    panStart,
    panUpdate,
    panEnd,
    pinchStart,
    pinchEnd,
    commitTransform,
  ]);

  // A recognizer cannot be attached to both the canvas and the trackpad dock.
  // The dock only emits remote input, so its callbacks intentionally run on RN.
  const dockGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .onStart((e) => {
          dockPanStart(e.x, e.y, e.numberOfPointers);
        })
        .onUpdate((e) => {
          dockPanUpdate(e.x, e.y, e.numberOfPointers);
        })
        .onFinalize(() => {
          dockPanEnd();
        }),
    [dockPanStart, dockPanUpdate, dockPanEnd],
  );

  return { composedGestures, dockGesture };
}
