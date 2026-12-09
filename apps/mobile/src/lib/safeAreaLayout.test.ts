import { describe, expect, it } from 'vitest';
import {
  MIN_INTERACTIVE_TOUCH_TARGET,
  clampFloatingControlPosition,
  computeFloatingControlBounds,
  computeSafeAreaPadding,
  computeTrailingHeaderButtonFrame,
  mergeSafeAreaInsets,
  sanitizeSafeAreaInsets,
} from './safeAreaLayout';
import { resolveEffectiveSafeAreaInsets } from '../services/remote/keyboardLayout';

describe('safeAreaLayout (asymmetric insets, corner adaptation, dynamic geometry)', () => {
  it('sanitizes invalid/negative edge values while preserving asymmetric insets', () => {
    expect(
      sanitizeSafeAreaInsets({
        top: 59,
        right: 48,
        bottom: -10,
        left: Number.NaN,
      }),
    ).toEqual({
      top: 59,
      right: 48,
      bottom: 0,
      left: 0,
    });
  });

  it('merges regular and UIKit corner-adapted insets per edge without forcing symmetry', () => {
    // Simulated iPhone Duo outer/inner display where trailing corner adaptation
    // enlarges the right & top insets past regular safeAreaInsets.
    const regular = { top: 44, right: 0, bottom: 21, left: 0 };
    const horizontalCorner = { top: 44, right: 54, bottom: 21, left: 16 };
    const verticalCorner = { top: 62, right: 0, bottom: 34, left: 0 };

    const merged = mergeSafeAreaInsets(regular, horizontalCorner, verticalCorner);
    expect(merged).toEqual({
      top: 62,
      right: 54,
      bottom: 34,
      left: 16,
    });
    // Left and right stay asymmetric rather than being forced equal
    expect(merged.right).not.toBe(merged.left);
  });

  it('positions top-trailing Close buttons inside interactive safe areas with >=44pt touch target', () => {
    // iPhone Duo compact outer display with trailing status bar + corner inset
    const duoCompactViewport = { width: 466, height: 678 };
    const duoCompactInsets = mergeSafeAreaInsets(
      { top: 48, right: 0, bottom: 24, left: 0 },
      { top: 48, right: 56, bottom: 24, left: 12 },
      { top: 58, right: 0, bottom: 28, left: 0 },
    );
    const closeBtn = computeTrailingHeaderButtonFrame(
      duoCompactViewport,
      duoCompactInsets,
      { width: 64, height: 44 },
      { top: 8, right: 16 },
    );

    expect(closeBtn.width).toBeGreaterThanOrEqual(MIN_INTERACTIVE_TOUCH_TARGET);
    expect(closeBtn.height).toBeGreaterThanOrEqual(MIN_INTERACTIVE_TOUCH_TARGET);
    // Must stay strictly below top safe area (clock / top status indicators)
    expect(closeBtn.y).toBeGreaterThanOrEqual(duoCompactInsets.top);
    // Must stay strictly inside trailing safe area (right clock / signal / corner)
    expect(closeBtn.x + closeBtn.width).toBeLessThanOrEqual(
      duoCompactViewport.width - duoCompactInsets.right,
    );
  });

  it('avoids double-applying safe-area padding when native header or keyboard owns an edge', () => {
    const insets = { top: 62, right: 44, bottom: 34, left: 16 };

    // Pushed screen under native UINavigationBar: top safe area already owned by header
    const underNativeHeader = computeSafeAreaPadding(insets, {
      top: 16,
      right: 16,
      bottom: 16,
      left: 16,
      includeTop: false,
    });
    expect(underNativeHeader).toEqual({
      paddingTop: 16,
      paddingRight: 60,
      paddingBottom: 50,
      paddingLeft: 32,
    });

    // Docked keyboard covers home indicator: bottom safe area not double-applied
    const aboveDockedKeyboard = computeSafeAreaPadding(insets, {
      top: 8,
      right: 12,
      bottom: 8,
      left: 12,
      includeBottom: false,
    });
    expect(aboveDockedKeyboard).toEqual({
      paddingTop: 70,
      paddingRight: 56,
      paddingBottom: 8,
      paddingLeft: 28,
    });
  });

  it('bounds and clamps floating controls across fold/unfold/resize and software keyboard', () => {
    // Expanded iPhone Duo inner display (669x951) -> user drags toolbar near trailing corner
    const expandedViewport = { width: 669, height: 951 };
    const expandedInsets = { top: 32, right: 24, bottom: 20, left: 12 };
    const toolbarSize = { width: 340, height: 112 };

    const expandedPos = clampFloatingControlPosition(
      { x: 500, y: 10 },
      toolbarSize,
      expandedViewport,
      expandedInsets,
    );
    expect(expandedPos.y).toBe(32 + 8);
    expect(expandedPos.x + toolbarSize.width).toBeLessThanOrEqual(
      expandedViewport.width - expandedInsets.right - 8,
    );

    // Fold to compact outer display (466x678) with asymmetric right corner inset and keyboard visible (320pt)
    const compactViewport = { width: 466, height: 678 };
    const compactInsets = { top: 58, right: 56, bottom: 28, left: 12 };
    const bounds = computeFloatingControlBounds(compactViewport, compactInsets, toolbarSize, {
      margin: 8,
      keyboardObstructionHeight: 320,
    });

    // maxWidth never exceeds available safe width between left & right insets
    expect(bounds.maxWidth).toBe(466 - 12 - 56 - 16);
    // keyboard obstruction uses Math.max (never sums bottom inset + keyboard height)
    expect(bounds.effectiveInsets.bottom).toBe(320);

    const reclamped = clampFloatingControlPosition(
      { x: expandedPos.x, y: 600 },
      toolbarSize,
      compactViewport,
      compactInsets,
      { margin: 8, keyboardObstructionHeight: 320 },
    );
    expect(reclamped.x).toBeGreaterThanOrEqual(compactInsets.left + 8);
    expect(reclamped.x + Math.min(toolbarSize.width, bounds.maxWidth)).toBeLessThanOrEqual(
      compactViewport.width - compactInsets.right - 8,
    );
    expect(reclamped.y + toolbarSize.height).toBeLessThanOrEqual(compactViewport.height - 320 - 8);
  });

  it('does not erase genuine top safe-area insets on iPhone Duo compact landscape or asymmetric windows', () => {
    // iPhone Duo compact outer display rotated landscape (678x466, aspect ~1.45)
    const duoCompactLandscape = resolveEffectiveSafeAreaInsets(
      { width: 678, height: 466 },
      { top: 48, right: 0, bottom: 21, left: 0 },
    );
    expect(duoCompactLandscape.top).toBe(48);
    expect(duoCompactLandscape.left).toBe(0);
    expect(duoCompactLandscape.right).toBe(0);

    // Asymmetric left/right insets must be preserved verbatim
    const asymmetric = resolveEffectiveSafeAreaInsets(
      { width: 844, height: 390 },
      { top: 24, right: 59, bottom: 21, left: 16 },
    );
    expect(asymmetric).toEqual({ top: 24, right: 59, bottom: 21, left: 16 });
  });
});
