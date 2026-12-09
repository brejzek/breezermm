/**
 * Pure-TS coordinate transformation, letterboxing, zoom/pan clamping,
 * resize center-preservation, keyboard pan offset, and edge auto-panning.
 *
 * Prevents clicks in letterboxed regions from reaching the remote host and
 * maps screen touches accurately across 1x-5x zoom, orientation changes,
 * safe-area changes, and foldable/iPad window resizes.
 */

export interface Dimensions2D {
  width: number;
  height: number;
}

export interface Rect2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewportTransform {
  scale: number;
  translateX: number;
  translateY: number;
}

export const MIN_ZOOM_SCALE = 1;
export const MAX_ZOOM_SCALE = 5;

export const IDENTITY_TRANSFORM: ViewportTransform = {
  scale: 1,
  translateX: 0,
  translateY: 0,
};

export function clampZoomScale(scale: number): number {
  'worklet';
  if (!Number.isFinite(scale)) return MIN_ZOOM_SCALE;
  return Math.max(MIN_ZOOM_SCALE, Math.min(MAX_ZOOM_SCALE, scale));
}

/**
 * Compute the `objectFit="contain"` video rectangle inside `viewport` before
 * pan/zoom transforms are applied.
 */
export function computeLetterboxRect(
  viewport: Dimensions2D,
  remote: Dimensions2D,
): Rect2D {
  'worklet';
  if (
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    remote.width <= 0 ||
    remote.height <= 0
  ) {
    return { x: 0, y: 0, width: Math.max(0, viewport.width), height: Math.max(0, viewport.height) };
  }

  const viewportAspect = viewport.width / viewport.height;
  const remoteAspect = remote.width / remote.height;

  if (remoteAspect > viewportAspect) {
    const width = viewport.width;
    const height = width / remoteAspect;
    return {
      x: 0,
      y: (viewport.height - height) / 2,
      width,
      height,
    };
  }

  const height = viewport.height;
  const width = height * remoteAspect;
  return {
    x: (viewport.width - width) / 2,
    y: 0,
    width,
    height,
  };
}

/**
 * Clamp pan offsets so the scaled viewport stays bounded within `viewport`
 * (centered around the viewport center).
 */
export function clampTransform(
  scale: number,
  translateX: number,
  translateY: number,
  viewport: Dimensions2D,
): ViewportTransform {
  'worklet';
  const s = clampZoomScale(scale);
  if (s <= 1 || viewport.width <= 0 || viewport.height <= 0) {
    return { scale: s, translateX: 0, translateY: 0 };
  }
  const maxTx = ((s - 1) * viewport.width) / 2;
  const maxTy = ((s - 1) * viewport.height) / 2;
  return {
    scale: s,
    translateX: Math.max(-maxTx, Math.min(maxTx, translateX)),
    translateY: Math.max(-maxTy, Math.min(maxTy, translateY)),
  };
}

/**
 * Convert local screen coordinates `(screenX, screenY)` into absolute remote
 * display pixels `[0..remote.width-1, 0..remote.height-1]`.
 *
 * Returns `null` if the touch falls inside a letterboxed margin or dimensions
 * are invalid.
 */
export function screenToRemote(
  screenX: number,
  screenY: number,
  viewport: Dimensions2D,
  remote: Dimensions2D,
  transform: ViewportTransform = IDENTITY_TRANSFORM,
): { x: number; y: number } | null {
  'worklet';
  if (
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    remote.width <= 0 ||
    remote.height <= 0
  ) {
    return null;
  }

  const cx = viewport.width / 2;
  const cy = viewport.height / 2;
  const s = clampZoomScale(transform.scale);

  // Invert transform around viewport center: screen = cx + (base - cx) * s + tx
  const baseX = (screenX - cx - transform.translateX) / s + cx;
  const baseY = (screenY - cy - transform.translateY) / s + cy;

  const box = computeLetterboxRect(viewport, remote);
  if (
    baseX < box.x ||
    baseX > box.x + box.width ||
    baseY < box.y ||
    baseY > box.y + box.height
  ) {
    return null;
  }

  const normX = (baseX - box.x) / box.width;
  const normY = (baseY - box.y) / box.height;

  const rx = Math.max(0, Math.min(remote.width - 1, Math.round(normX * (remote.width - 1))));
  const ry = Math.max(0, Math.min(remote.height - 1, Math.round(normY * (remote.height - 1))));
  return { x: rx, y: ry };
}

/**
 * Map absolute remote display pixels back to screen coordinates inside `viewport`.
 */
export function remoteToScreen(
  remoteX: number,
  remoteY: number,
  viewport: Dimensions2D,
  remote: Dimensions2D,
  transform: ViewportTransform = IDENTITY_TRANSFORM,
): { x: number; y: number } | null {
  'worklet';
  if (
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    remote.width <= 0 ||
    remote.height <= 0
  ) {
    return null;
  }

  const box = computeLetterboxRect(viewport, remote);
  const normX = remote.width > 1 ? remoteX / (remote.width - 1) : 0;
  const normY = remote.height > 1 ? remoteY / (remote.height - 1) : 0;

  const baseX = box.x + Math.max(0, Math.min(1, normX)) * box.width;
  const baseY = box.y + Math.max(0, Math.min(1, normY)) * box.height;

  const cx = viewport.width / 2;
  const cy = viewport.height / 2;
  const s = clampZoomScale(transform.scale);

  return {
    x: cx + (baseX - cx) * s + transform.translateX,
    y: cy + (baseY - cy) * s + transform.translateY,
  };
}

/**
 * Apply pinch zoom around focal point `(focalX, focalY)` while keeping the
 * focal remote pixel anchored under the fingers.
 */
export function applyPinchZoom(
  prev: ViewportTransform,
  focalX: number,
  focalY: number,
  nextScale: number,
  viewport: Dimensions2D,
): ViewportTransform {
  const s1 = clampZoomScale(prev.scale);
  const s2 = clampZoomScale(nextScale);
  if (s2 <= 1) return { scale: 1, translateX: 0, translateY: 0 };

  const cx = viewport.width / 2;
  const cy = viewport.height / 2;
  const baseX = (focalX - cx - prev.translateX) / s1 + cx;
  const baseY = (focalY - cy - prev.translateY) / s1 + cy;

  const nextTx = focalX - cx - (baseX - cx) * s2;
  const nextTy = focalY - cy - (baseY - cy) * s2;
  return clampTransform(s2, nextTx, nextTy, viewport);
}

/**
 * Apply cumulative native pinch scale against a captured start transform.
 * The moving focal point translates the same remote pixel with the fingers.
 */
export function applyPinchGesture(
  start: ViewportTransform,
  startFocalX: number,
  startFocalY: number,
  focalX: number,
  focalY: number,
  gestureScale: number,
  viewport: Dimensions2D,
): ViewportTransform {
  'worklet';
  if (
    !Number.isFinite(start.scale) || start.scale <= 0 ||
    !Number.isFinite(start.translateX) || !Number.isFinite(start.translateY) ||
    !Number.isFinite(startFocalX) || !Number.isFinite(startFocalY) ||
    !Number.isFinite(focalX) || !Number.isFinite(focalY) ||
    !Number.isFinite(gestureScale) || gestureScale <= 0 ||
    !Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) ||
    viewport.width <= 0 || viewport.height <= 0
  ) {
    return { scale: 1, translateX: 0, translateY: 0 };
  }

  const nextScale = clampZoomScale(start.scale * gestureScale);
  const ratio = nextScale / start.scale;
  const cx = viewport.width / 2;
  const cy = viewport.height / 2;
  return clampTransform(
    nextScale,
    focalX - cx - (startFocalX - cx - start.translateX) * ratio,
    focalY - cy - (startFocalY - cy - start.translateY) * ratio,
    viewport,
  );
}

/**
 * Preserve the visible remote center point when the local viewport resizes
 * (orientation change, fold/unfold, Split View / Stage Manager).
 */
export function preserveViewportCenterOnResize(
  prevTransform: ViewportTransform,
  prevViewport: Dimensions2D,
  nextViewport: Dimensions2D,
  remote: Dimensions2D,
): ViewportTransform {
  const s = clampZoomScale(prevTransform.scale);
  if (s <= 1) return { scale: 1, translateX: 0, translateY: 0 };

  const centerRemote = screenToRemote(
    prevViewport.width / 2,
    prevViewport.height / 2,
    prevViewport,
    remote,
    prevTransform,
  );
  if (!centerRemote) {
    return clampTransform(s, prevTransform.translateX, prevTransform.translateY, nextViewport);
  }

  const nextBox = computeLetterboxRect(nextViewport, remote);
  const normX = remote.width > 1 ? centerRemote.x / (remote.width - 1) : 0.5;
  const normY = remote.height > 1 ? centerRemote.y / (remote.height - 1) : 0.5;
  const baseX = nextBox.x + normX * nextBox.width;
  const baseY = nextBox.y + normY * nextBox.height;

  const cx = nextViewport.width / 2;
  const cy = nextViewport.height / 2;
  const tx = -(baseX - cx) * s;
  const ty = -(baseY - cy) * s;
  return clampTransform(s, tx, ty, nextViewport);
}

/**
 * Compute an additional vertical pan (negative translateY) so the active
 * remote cursor stays visible above the software keyboard.
 */
export function computeKeyboardPanOffset(
  cursorRemote: { x: number; y: number },
  viewport: Dimensions2D,
  remote: Dimensions2D,
  transform: ViewportTransform,
  keyboardHeight: number,
  margin = 48,
): ViewportTransform {
  if (keyboardHeight <= 0) return transform;
  const pos = remoteToScreen(cursorRemote.x, cursorRemote.y, viewport, remote, transform);
  if (!pos) return transform;
  const visibleBottom = viewport.height - keyboardHeight - margin;
  if (pos.y <= visibleBottom) return transform;
  const shiftY = visibleBottom - pos.y;
  return {
    ...transform,
    translateY: transform.translateY + shiftY,
  };
}

/**
 * While zoomed in (`scale > 1`), pan the viewport gently when the trackpad
 * cursor approaches within `edgeMargin` px of the viewport edge.
 */
export function computeEdgeAutoPan(
  cursorRemote: { x: number; y: number },
  viewport: Dimensions2D,
  remote: Dimensions2D,
  transform: ViewportTransform,
  edgeMargin = 36,
  stepPx = 12,
): ViewportTransform {
  if (transform.scale <= 1) return transform;
  const pos = remoteToScreen(cursorRemote.x, cursorRemote.y, viewport, remote, transform);
  if (!pos) return transform;

  let dx = 0;
  let dy = 0;
  if (pos.x < edgeMargin) dx = stepPx;
  else if (pos.x > viewport.width - edgeMargin) dx = -stepPx;

  if (pos.y < edgeMargin) dy = stepPx;
  else if (pos.y > viewport.height - edgeMargin) dy = -stepPx;

  if (dx === 0 && dy === 0) return transform;
  return clampTransform(
    transform.scale,
    transform.translateX + dx,
    transform.translateY + dy,
    viewport,
  );
}
