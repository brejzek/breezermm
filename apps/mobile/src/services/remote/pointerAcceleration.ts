import type { Dimensions2D } from './viewportMath';

/**
 * Virtual trackpad pointer acceleration curve and remote display clamping.
 */

export const MIN_POINTER_SENSITIVITY = 0.4;
export const MAX_POINTER_SENSITIVITY = 3.0;

export function applyTrackpadDelta(
  cursor: { x: number; y: number },
  dx: number,
  dy: number,
  dtMs: number,
  sensitivity: number,
  remote: Dimensions2D,
): { x: number; y: number } {
  if (remote.width <= 0 || remote.height <= 0) return cursor;

  const clampedSensitivity = Math.max(
    MIN_POINTER_SENSITIVITY,
    Math.min(MAX_POINTER_SENSITIVITY, sensitivity),
  );
  const safeDt = Math.max(4, Math.min(100, dtMs || 16));
  const dist = Math.hypot(dx, dy);
  const velocityPxPerMs = dist / safeDt;

  // Smooth acceleration curve: slow precision for small motions, faster travel
  // for quick swipes across 1440p/4K displays.
  const accel = 1 + Math.min(2.2, velocityPxPerMs * 0.85);
  const scaleFactor = clampedSensitivity * accel;

  const nextX = Math.max(
    0,
    Math.min(remote.width - 1, cursor.x + dx * scaleFactor),
  );
  const nextY = Math.max(
    0,
    Math.min(remote.height - 1, cursor.y + dy * scaleFactor),
  );

  return { x: Math.round(nextX), y: Math.round(nextY) };
}
