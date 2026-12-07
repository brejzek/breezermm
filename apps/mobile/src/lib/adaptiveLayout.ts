import type { InputMode } from '../services/remote/remoteSessionController';

/**
 * Geometry-driven adaptive layout classification for iOS & iPadOS.
 *
 * Uses reactive window dimensions and safe-area insets rather than hardcoded
 * device model checks, aligning with Apple's UIWindowScene / trait-collection
 * multitasking guidance across:
 *  - Compact: standard iPhone, iPhone Pro/Max portrait, folded iPhone Duo outer display
 *  - Expanded: unfolded iPhone Duo inner display, landscape large phones, narrow iPad Split View
 *  - Tablet: iPad mini / Air / Standard / Pro full-screen & larger Stage Manager windows
 */

export type AdaptiveLayoutTier = 'compact' | 'expanded' | 'tablet';

export interface SafeAreaInsetsLike {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Size2D {
  width: number;
  height: number;
}

/**
 * Classify layout tier purely from current window dimensions.
 * - `tablet`: shortest side >= 700pt (all iPad full-screen & large Stage Manager windows)
 * - `expanded`: width >= 540pt (unfolded foldable inner displays, landscape phones, iPad Split View)
 * - `compact`: everything narrower (standard iPhones & folded outer displays)
 */
export function classifyLayoutTier(width: number, height: number): AdaptiveLayoutTier {
  const minDim = Math.min(width, height);
  if (minDim >= 700) return 'tablet';
  if (width >= 540) return 'expanded';
  return 'compact';
}

export function defaultInputModeForTier(tier: AdaptiveLayoutTier): InputMode {
  return tier === 'compact' ? 'trackpad' : 'direct';
}

export function getAdaptiveContainerMaxWidth(tier: AdaptiveLayoutTier): number | undefined {
  if (tier === 'tablet') return 720;
  if (tier === 'expanded') return 600;
  return undefined;
}

/**
 * Clamp floating toolbar coordinates inside the visible window safe areas so
 * orientation flips, fold/unfold transitions, and Split View resizes never
 * strand controls off-screen or under the Dynamic Island / Home Indicator.
 */
export function clampToolbarPosition(
  pos: Point2D,
  toolbarSize: Size2D,
  viewport: Size2D,
  insets: SafeAreaInsetsLike,
  margin = 8,
): Point2D {
  const minX = insets.left + margin;
  const maxX = Math.max(minX, viewport.width - insets.right - toolbarSize.width - margin);
  const minY = insets.top + margin;
  const maxY = Math.max(minY, viewport.height - insets.bottom - toolbarSize.height - margin);

  return {
    x: Math.max(minX, Math.min(maxX, pos.x)),
    y: Math.max(minY, Math.min(maxY, pos.y)),
  };
}
