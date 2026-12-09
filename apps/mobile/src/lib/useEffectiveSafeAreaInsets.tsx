import { useMemo, type ReactNode } from 'react';
import {
  SafeAreaProvider,
  initialWindowMetrics,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import type { SafeAreaInsetsLike } from './adaptiveLayout';
import { mergeSafeAreaInsets } from './safeAreaLayout';

/**
 * Reactive safe-area hook combining regular UIKit safe-area insets with
 * Apple UIViewLayoutRegion corner-adapted insets (horizontal & vertical axes).
 *
 * Automatically updates across iPhone Duo fold/unfold display switches,
 * rotation, Split View / Stage Manager resizing, and keyboard presentation.
 */
export function useEffectiveSafeAreaInsets(): SafeAreaInsetsLike {
  const regular = useSafeAreaInsets();
  const horizontalCorner = useSafeAreaInsets({ cornerAdaptation: 'horizontal' });
  const verticalCorner = useSafeAreaInsets({ cornerAdaptation: 'vertical' });

  return useMemo(
    () => mergeSafeAreaInsets(regular, horizontalCorner, verticalCorner),
    [
      regular.top,
      regular.right,
      regular.bottom,
      regular.left,
      horizontalCorner.top,
      horizontalCorner.right,
      horizontalCorner.bottom,
      horizontalCorner.left,
      verticalCorner.top,
      verticalCorner.right,
      verticalCorner.bottom,
      verticalCorner.left,
    ],
  );
}

/**
 * Wraps React Native `<Modal>` contents in a dedicated `<SafeAreaProvider>`
 * so modal presentations (which live in a separate UIKit presentation/window)
 * always receive live `safeAreaInsetsDidChange` and `layoutSubviews` updates
 * during fold/unfold/rotation/resize transitions instead of reading stale
 * insets from an obscured root provider.
 */
export function ModalSafeAreaFrame({ children }: { children: ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      {children}
    </SafeAreaProvider>
  );
}
