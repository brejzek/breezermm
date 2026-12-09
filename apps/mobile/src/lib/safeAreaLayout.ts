import type { Point2D, SafeAreaInsetsLike, Size2D } from './adaptiveLayout';

/**
 * Pure-TS safe-area geometry helpers supporting standard iPhones, iPads, and
 * adaptive/foldable displays (including iPhone Duo outer & inner displays with
 * asymmetric horizontal/vertical insets and corner-adapted safe areas).
 *
 * Zero hardcoded device offsets or status-bar heights: every edge is derived
 * solely from reactive UIKit / SafeAreaProvider metrics.
 */

export const MIN_INTERACTIVE_TOUCH_TARGET = 44;

function sanitizeEdge(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Normalize a raw safe-area inset object so every edge is a finite, non-negative number.
 * Preserves asymmetric left/right insets and never zeroes genuine top/bottom insets.
 */
export function sanitizeSafeAreaInsets(
  insets: Partial<SafeAreaInsetsLike> | null | undefined,
): SafeAreaInsetsLike {
  return {
    top: sanitizeEdge(insets?.top),
    right: sanitizeEdge(insets?.right),
    bottom: sanitizeEdge(insets?.bottom),
    left: sanitizeEdge(insets?.left),
  };
}

/**
 * Merge regular safe-area insets with Apple UIKit corner-adapted safe-area insets
 * (UIViewLayoutRegion cornerAdaptation horizontal + vertical) by taking the per-edge
 * maximum across all active safe-area regions.
 *
 * On standard rectangular screens, corner-adapted insets equal regular insets.
 * On iPhone Duo and displays with pronounced rounded corners or trailing-edge
 * status bars/camera cutouts, corner-adapted insets enlarge the affected edges so
 * corner-anchored controls (close/back buttons, floating toolbars) never collide
 * with the system clock, signal indicators, or rounded display corners.
 */
export function mergeSafeAreaInsets(
  regular: Partial<SafeAreaInsetsLike> | null | undefined,
  horizontalCorner?: Partial<SafeAreaInsetsLike> | null,
  verticalCorner?: Partial<SafeAreaInsetsLike> | null,
): SafeAreaInsetsLike {
  const base = sanitizeSafeAreaInsets(regular);
  const horiz = sanitizeSafeAreaInsets(horizontalCorner);
  const vert = sanitizeSafeAreaInsets(verticalCorner);

  return {
    top: Math.max(base.top, vert.top, horiz.top),
    right: Math.max(base.right, horiz.right, vert.right),
    bottom: Math.max(base.bottom, vert.bottom, horiz.bottom),
    left: Math.max(base.left, horiz.left, vert.left),
  };
}

export interface SafeAreaPaddingOptions {
  /** Base visual gutter added on top of each active safe-area edge. */
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
  /**
   * Set false when a native UINavigationBar already owns the top safe area,
   * preventing double safe-area padding. Defaults to true.
   */
  includeTop?: boolean;
  /**
   * Set false when a docked keyboard or native tab bar already owns the bottom
   * safe area, preventing double safe-area padding. Defaults to true.
   */
  includeBottom?: boolean;
  /** Set false to omit left safe-area padding. Defaults to true. */
  includeLeft?: boolean;
  /** Set false to omit right safe-area padding. Defaults to true. */
  includeRight?: boolean;
}

export interface SafeAreaPadding {
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
}

/**
 * Compute reactive per-edge container padding from safe-area insets and visual
 * gutters without double-applying insets that native headers, tab bars, or
 * docked keyboards already cover.
 */
export function computeSafeAreaPadding(
  insets: SafeAreaInsetsLike,
  options: SafeAreaPaddingOptions = {},
): SafeAreaPadding {
  const safe = sanitizeSafeAreaInsets(insets);
  const baseTop = sanitizeEdge(options.top);
  const baseRight = sanitizeEdge(options.right);
  const baseBottom = sanitizeEdge(options.bottom);
  const baseLeft = sanitizeEdge(options.left);

  return {
    paddingTop: (options.includeTop === false ? 0 : safe.top) + baseTop,
    paddingRight: (options.includeRight === false ? 0 : safe.right) + baseRight,
    paddingBottom: (options.includeBottom === false ? 0 : safe.bottom) + baseBottom,
    paddingLeft: (options.includeLeft === false ? 0 : safe.left) + baseLeft,
  };
}

export interface FloatingControlBoundsOptions {
  margin?: number;
  /**
   * Height obstructed from the bottom of the window by a docked software keyboard
   * + accessory bar. Combined with `insets.bottom` via `Math.max` (never summed)
   * so bottom safe area is not double-applied when the keyboard covers the home
   * indicator.
   */
  keyboardObstructionHeight?: number;
  /** Minimum width floor when viewport width is unavailable. */
  minWidth?: number;
}

export interface FloatingControlBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Maximum width that fits cleanly between left and right safe-area margins. */
  maxWidth: number;
  /** Effective insets applied when bounding the floating control. */
  effectiveInsets: SafeAreaInsetsLike;
}

/**
 * Compute the interactive safe rectangle for floating overlays (such as the
 * Remote Desktop FloatingToolbar), respecting asymmetric insets, corner
 * adaptation, dynamic window resizing, and software keyboard obstruction.
 */
export function computeFloatingControlBounds(
  viewport: Size2D,
  insets: SafeAreaInsetsLike,
  controlSize: Size2D,
  options: FloatingControlBoundsOptions = {},
): FloatingControlBounds {
  const safe = sanitizeSafeAreaInsets(insets);
  const margin = sanitizeEdge(options.margin ?? 8);
  const keyboardObstruction = sanitizeEdge(options.keyboardObstructionHeight);
  const effectiveInsets: SafeAreaInsetsLike = {
    top: safe.top,
    right: safe.right,
    bottom: Math.max(safe.bottom, keyboardObstruction),
    left: safe.left,
  };

  const viewWidth = sanitizeEdge(viewport.width);
  const viewHeight = sanitizeEdge(viewport.height);
  const ctrlWidth = sanitizeEdge(controlSize.width);
  const ctrlHeight = sanitizeEdge(controlSize.height);

  const availableWidth = Math.max(
    0,
    viewWidth - effectiveInsets.left - effectiveInsets.right - margin * 2,
  );
  const minWidth = sanitizeEdge(options.minWidth ?? 160);
  const maxWidth = availableWidth > 0 ? availableWidth : minWidth;

  const effectiveCtrlWidth = Math.min(ctrlWidth, availableWidth > 0 ? availableWidth : ctrlWidth);
  const minX = effectiveInsets.left + margin;
  const maxX = Math.max(minX, viewWidth - effectiveInsets.right - effectiveCtrlWidth - margin);
  const minY = effectiveInsets.top + margin;
  const maxY = Math.max(minY, viewHeight - effectiveInsets.bottom - ctrlHeight - margin);

  return {
    minX,
    maxX,
    minY,
    maxY,
    maxWidth,
    effectiveInsets,
  };
}

/**
 * Clamp a floating control position strictly within the interactive safe bounds.
 */
export function clampFloatingControlPosition(
  pos: Point2D,
  controlSize: Size2D,
  viewport: Size2D,
  insets: SafeAreaInsetsLike,
  options: FloatingControlBoundsOptions = {},
): Point2D {
  const bounds = computeFloatingControlBounds(viewport, insets, controlSize, options);
  const rawX = Number.isFinite(pos.x) ? pos.x : bounds.minX;
  const rawY = Number.isFinite(pos.y) ? pos.y : bounds.minY;

  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, rawX)),
    y: Math.max(bounds.minY, Math.min(bounds.maxY, rawY)),
  };
}

/**
 * Compute the bounding rect of an interactive header action button anchored at
 * the top-trailing corner of a screen header with the given safe-area padding.
 * Primarily used for layout verification & regression testing.
 */
export function computeTrailingHeaderButtonFrame(
  viewport: Size2D,
  insets: SafeAreaInsetsLike,
  buttonSize: Size2D = {
    width: MIN_INTERACTIVE_TOUCH_TARGET,
    height: MIN_INTERACTIVE_TOUCH_TARGET,
  },
  gutters: { top?: number; right?: number } = { top: 8, right: 16 },
): { x: number; y: number; width: number; height: number } {
  const padding = computeSafeAreaPadding(insets, {
    top: gutters.top ?? 8,
    right: gutters.right ?? 16,
    includeBottom: false,
    includeLeft: false,
  });
  const width = Math.max(MIN_INTERACTIVE_TOUCH_TARGET, sanitizeEdge(buttonSize.width));
  const height = Math.max(MIN_INTERACTIVE_TOUCH_TARGET, sanitizeEdge(buttonSize.height));
  const x = Math.max(
    sanitizeEdge(insets.left),
    sanitizeEdge(viewport.width) - padding.paddingRight - width,
  );
  const y = padding.paddingTop;
  return { x, y, width, height };
}
