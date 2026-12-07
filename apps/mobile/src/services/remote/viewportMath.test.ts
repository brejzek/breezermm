import { describe, expect, it } from 'vitest';
import {
  IDENTITY_TRANSFORM,
  MAX_ZOOM_SCALE,
  applyPinchZoom,
  clampTransform,
  computeEdgeAutoPan,
  computeKeyboardPanOffset,
  computeLetterboxRect,
  preserveViewportCenterOnResize,
  remoteToScreen,
  screenToRemote,
} from './viewportMath';

describe('viewportMath', () => {
  const remote = { width: 1920, height: 1080 }; // 16:9

  it('computes letterbox rect accurately for portrait phone and rejects letterbox clicks', () => {
    const portraitPhone = { width: 390, height: 844 };
    const box = computeLetterboxRect(portraitPhone, remote);
    expect(box.x).toBe(0);
    expect(box.width).toBe(390);
    expect(Math.round(box.height)).toBe(219);
    expect(box.y).toBeGreaterThan(300);

    // Top/bottom letterbox clicks return null
    expect(screenToRemote(195, 20, portraitPhone, remote, IDENTITY_TRANSFORM)).toBeNull();
    expect(screenToRemote(195, 800, portraitPhone, remote, IDENTITY_TRANSFORM)).toBeNull();

    // Center click maps to center of 1920x1080
    const center = screenToRemote(195, 422, portraitPhone, remote, IDENTITY_TRANSFORM);
    expect(center).not.toBeNull();
    expect(Math.abs(center!.x - 960)).toBeLessThanOrEqual(2);
    expect(Math.abs(center!.y - 540)).toBeLessThanOrEqual(3);
  });

  it('supports 1x-5x pinch zoom and clamps pan within viewport bounds', () => {
    const viewport = { width: 844, height: 390 }; // landscape
    const zoomed = applyPinchZoom(IDENTITY_TRANSFORM, 422, 195, 8.0, viewport);
    expect(zoomed.scale).toBe(MAX_ZOOM_SCALE);

    const clamped = clampTransform(2, 5000, -5000, viewport);
    expect(clamped.translateX).toBe(422);
    expect(clamped.translateY).toBe(-195);
  });

  it('preserves visible remote center across compact <-> expanded resize transitions', () => {
    const compact = { width: 390, height: 844 };
    const expanded = { width: 760, height: 700 };

    // Zoom to 2.5x focused on top-left quadrant
    const zoomed = applyPinchZoom(IDENTITY_TRANSFORM, 100, 350, 2.5, compact);
    const centerBefore = screenToRemote(
      compact.width / 2,
      compact.height / 2,
      compact,
      remote,
      zoomed,
    );
    expect(centerBefore).not.toBeNull();

    const resized = preserveViewportCenterOnResize(zoomed, compact, expanded, remote);
    const centerAfter = screenToRemote(
      expanded.width / 2,
      expanded.height / 2,
      expanded,
      remote,
      resized,
    );
    expect(centerAfter).not.toBeNull();
    expect(Math.abs(centerAfter!.x - centerBefore!.x)).toBeLessThanOrEqual(15);
    expect(Math.abs(centerAfter!.y - centerBefore!.y)).toBeLessThanOrEqual(15);
  });

  it('pans viewport upward when software keyboard covers active cursor', () => {
    const viewport = { width: 390, height: 844 };
    const bottomRemote = { x: 960, y: 1050 };
    const screenBefore = remoteToScreen(
      bottomRemote.x,
      bottomRemote.y,
      viewport,
      remote,
      IDENTITY_TRANSFORM,
    )!;
    const panned = computeKeyboardPanOffset(
      bottomRemote,
      viewport,
      remote,
      IDENTITY_TRANSFORM,
      360,
    );
    if (screenBefore.y > viewport.height - 360 - 48) {
      expect(panned.translateY).toBeLessThan(0);
    }
  });

  it('auto-pans zoomed viewport when cursor approaches edge', () => {
    const viewport = { width: 400, height: 400 };
    const zoomed = { scale: 2, translateX: 0, translateY: 0 };
    const nearLeft = { x: 20, y: 540 };
    const screenPt = remoteToScreen(nearLeft.x, nearLeft.y, viewport, remote, zoomed)!;
    if (screenPt.x < 36) {
      const panned = computeEdgeAutoPan(nearLeft, viewport, remote, zoomed);
      expect(panned.translateX).toBeGreaterThan(0);
    }
  });
});
