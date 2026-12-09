import { describe, expect, it } from 'vitest';
import {
  clampToolbarPosition,
  classifyLayoutTier,
  defaultInputModeForTier,
  getAdaptiveContainerMaxWidth,
} from './adaptiveLayout';

describe('adaptiveLayout (iPhone, iPhone Duo, iPad)', () => {
  it('classifies standard iPhone, Pro Max, and folded Duo outer display as compact in portrait', () => {
    expect(classifyLayoutTier(390, 844)).toBe('compact'); // iPhone 15/16
    expect(classifyLayoutTier(430, 932)).toBe('compact'); // iPhone Pro Max
    expect(classifyLayoutTier(375, 812)).toBe('compact'); // Standard/folded compact width
    expect(defaultInputModeForTier('compact')).toBe('trackpad');
  });

  it('classifies unfolded foldable inner display, landscape phone, and narrow iPad Split View as expanded', () => {
    expect(classifyLayoutTier(680, 760)).toBe('expanded'); // Unfolded inner display
    expect(classifyLayoutTier(844, 390)).toBe('expanded'); // Landscape phone
    expect(classifyLayoutTier(540, 1024)).toBe('expanded'); // Narrow Split View
    expect(defaultInputModeForTier('expanded')).toBe('direct');
  });

  it('classifies iPad mini, Air, Standard, and Pro full-screen as tablet', () => {
    expect(classifyLayoutTier(744, 1133)).toBe('tablet'); // iPad mini
    expect(classifyLayoutTier(820, 1180)).toBe('tablet'); // iPad Air / Standard
    expect(classifyLayoutTier(1024, 1366)).toBe('tablet'); // iPad Pro 12.9/13
    expect(defaultInputModeForTier('tablet')).toBe('direct');
    expect(getAdaptiveContainerMaxWidth('tablet')).toBe(720);
    expect(getAdaptiveContainerMaxWidth('compact')).toBeUndefined();
  });

  it('clamps floating toolbar position inside safe areas across fold/orientation transitions', () => {
    const toolbar = { width: 280, height: 96 };
    const insets = { top: 59, right: 0, bottom: 34, left: 0 };
    const compact = { width: 390, height: 844 };

    // Out-of-bounds position (e.g. after transitioning from iPad/unfolded to compact)
    const clamped = clampToolbarPosition(
      { x: 900, y: 1200 },
      toolbar,
      compact,
      insets,
    );
    expect(clamped.x).toBe(390 - 280 - 8);
    expect(clamped.y).toBe(844 - 34 - 96 - 8);

    const topClamped = clampToolbarPosition({ x: -50, y: 0 }, toolbar, compact, insets);
    expect(topClamped.x).toBe(8);
    expect(topClamped.y).toBe(59 + 8);
  });
});
