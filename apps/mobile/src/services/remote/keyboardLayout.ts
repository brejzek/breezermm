import type { SafeAreaInsetsLike } from '../../lib/adaptiveLayout';
import type { Dimensions2D } from './viewportMath';

/**
 * Pure-TS geometry, safe-area, text-diffing, and lifecycle synchronization
 * helpers for the iOS / iPadOS remote desktop keyboard and accessory toolbar.
 *
 * Keeps keyboard math deterministic and unit-testable without native mocks.
 */

export interface KeyboardRectLike {
  screenX: number;
  screenY: number;
  width: number;
  height: number;
}

export type KeyboardDockMode = 'hidden' | 'docked' | 'floating' | 'undocked';

export interface KeyboardFrameLayout {
  dockMode: KeyboardDockMode;
  /**
   * Distance from the physical bottom of the window to place the accessory bar
   * so it sits flush above a docked native keyboard (0 when hidden, floating,
   * or undocked).
   */
  bottomOffset: number;
  /**
   * Bottom safe-area padding to apply inside the accessory bar container.
   * Zero when docked above the native keyboard (the keyboard already covers the
   * home indicator, preventing double padding); equals `insets.bottom` when the
   * bar sits at the bottom of the screen (hidden keyboard, hardware keyboard,
   * or floating/undocked iPad keyboard).
   */
  safeAreaPaddingBottom: number;
  /** Horizontal safe-area padding for landscape Dynamic Island / camera insets. */
  safeAreaPaddingLeft: number;
  safeAreaPaddingRight: number;
  /** Raw vertical intersection between the docked keyboard and the window. */
  keyboardOverlapHeight: number;
}

export interface KeyboardLifecycleState {
  /** Whether the remote keyboard input mode is active (toolbar + accessory bar). */
  isOpen: boolean;
  /** Whether the hidden capture TextInput currently holds native first responder. */
  inputFocused: boolean;
  /** Whether a native software keyboard is currently presented on screen. */
  nativeKeyboardVisible: boolean;
  /** True between `native_will_hide` and `native_did_hide` (cleared by a new show). */
  hidingNativeKeyboard: boolean;
  /** Incremented whenever the user explicitly requests opening the keyboard. */
  focusRequestId: number;
}

export type KeyboardLifecycleEvent =
  | { type: 'toggle_requested' }
  | { type: 'open_requested' }
  | { type: 'dismiss_requested' }
  | { type: 'input_focus' }
  | { type: 'input_blur' }
  | { type: 'native_will_show' }
  | { type: 'native_did_show' }
  | { type: 'native_will_hide' }
  | { type: 'native_did_hide' }
  | { type: 'session_backgrounded' };

export interface KeyboardLifecycleTransition {
  state: KeyboardLifecycleState;
  /** True when the caller should synchronously focus the capture TextInput. */
  shouldFocusInput: boolean;
  /** True when the caller should blur the TextInput and dismiss native keyboard. */
  shouldDismissInput: boolean;
  /** True when held remote modifiers should be released safely. */
  shouldReleaseModifiers: boolean;
  /** True when the hidden TextInput buffer should be wiped for privacy. */
  shouldClearBuffer: boolean;
}

export interface TextInputDiff {
  backspaces: number;
  inserted: string;
}

const FLOATING_WIDTH_RATIO = 0.75;
const FLOATING_MIN_WINDOW_WIDTH = 540;
const UNDOCKED_BOTTOM_GAP_PT = 20;
const DOCKED_EDGE_TOLERANCE_PT = 2;

export function createInitialKeyboardLifecycle(): KeyboardLifecycleState {
  return {
    isOpen: false,
    inputFocused: false,
    nativeKeyboardVisible: false,
    hidingNativeKeyboard: false,
    focusRequestId: 0,
  };
}

/**
 * Normalize reactive safe-area insets without erasing genuine top/bottom insets
 * or forcing symmetric left/right edges.
 *
 * Previously a landscape-phone heuristic zeroed `top` whenever `width > height &&
 * height < 500` and `left === right === 0`, which could strip real top status-bar
 * insets on wide/compact displays (such as iPhone Duo outer/resized windows) and
 * force symmetric side insets over asymmetric display geometry.
 */
export function resolveEffectiveSafeAreaInsets(
  windowDims: Dimensions2D,
  insets: SafeAreaInsetsLike,
): SafeAreaInsetsLike {
  const safeTop = Math.max(0, Number.isFinite(insets.top) ? insets.top : 0);
  const safeBottom = Math.max(0, Number.isFinite(insets.bottom) ? insets.bottom : 0);
  const safeLeft = Math.max(0, Number.isFinite(insets.left) ? insets.left : 0);
  const safeRight = Math.max(0, Number.isFinite(insets.right) ? insets.right : 0);

  // Only recover from classic elongated-iPhone landscape Fabric safe-area lag
  // (aspect ratio >= 1.8, height < 450, stale portrait notch + portrait home
  // indicator with zero side insets). Never strip top insets or symmetrize
  // side insets on iPhone Duo (~1.45 aspect ratio), tablets, or asymmetric layouts.
  const isElongatedLandscapePhone =
    Number.isFinite(windowDims.width) &&
    Number.isFinite(windowDims.height) &&
    windowDims.height > 0 &&
    windowDims.height < 450 &&
    windowDims.width / windowDims.height >= 1.8;

  if (
    isElongatedLandscapePhone &&
    safeLeft === 0 &&
    safeRight === 0 &&
    safeTop >= 44 &&
    safeBottom >= 30
  ) {
    return {
      top: 0,
      bottom: Math.min(safeBottom, 21),
      left: safeTop,
      right: safeTop,
    };
  }

  return {
    top: safeTop,
    bottom: safeBottom,
    left: safeLeft,
    right: safeRight,
  };
}

/**
 * Compute keyboard docking mode, bottom offset, and safe-area padding from the
 * actual keyboard `endCoordinates` frame, current window dimensions, and safe
 * area insets.
 *
 * Handles:
 *  - Standard iPhone portrait & landscape
 *  - iPhone Duo compact & expanded layouts
 *  - iPad docked full keyboard and hardware-keyboard shortcut bar
 *  - iPad floating pill keyboard & undocked/split keyboard
 *  - Zero double application of keyboard height or home-indicator insets
 */
export function computeKeyboardFrameLayout(
  endCoordinates: KeyboardRectLike | null,
  windowDims: Dimensions2D,
  insets: SafeAreaInsetsLike,
  isVisible: boolean,
): KeyboardFrameLayout {
  const effectiveInsets = resolveEffectiveSafeAreaInsets(windowDims, insets);
  const safeBottom = effectiveInsets.bottom;
  const safeLeft = effectiveInsets.left;
  const safeRight = effectiveInsets.right;

  if (
    !isVisible ||
    !endCoordinates ||
    !Number.isFinite(windowDims.width) ||
    !Number.isFinite(windowDims.height) ||
    windowDims.width <= 0 ||
    windowDims.height <= 0
  ) {
    return {
      dockMode: 'hidden',
      bottomOffset: 0,
      safeAreaPaddingBottom: safeBottom,
      safeAreaPaddingLeft: safeLeft,
      safeAreaPaddingRight: safeRight,
      keyboardOverlapHeight: 0,
    };
  }

  const kbHeight = Number.isFinite(endCoordinates.height) ? endCoordinates.height : 0;
  const kbWidth = Number.isFinite(endCoordinates.width) ? endCoordinates.width : 0;
  const kbX = Number.isFinite(endCoordinates.screenX) ? endCoordinates.screenX : 0;
  const kbY = Number.isFinite(endCoordinates.screenY) ? endCoordinates.screenY : windowDims.height;

  if (kbHeight <= 0) {
    return {
      dockMode: 'hidden',
      bottomOffset: 0,
      safeAreaPaddingBottom: safeBottom,
      safeAreaPaddingLeft: safeLeft,
      safeAreaPaddingRight: safeRight,
      keyboardOverlapHeight: 0,
    };
  }

  // Detect iPad floating keyboard: narrow width relative to wide window.
  const isFloating =
    windowDims.width >= FLOATING_MIN_WINDOW_WIDTH &&
    kbWidth > 0 &&
    kbWidth < windowDims.width * FLOATING_WIDTH_RATIO;

  if (isFloating) {
    return {
      dockMode: 'floating',
      bottomOffset: 0,
      safeAreaPaddingBottom: safeBottom,
      safeAreaPaddingLeft: safeLeft,
      safeAreaPaddingRight: safeRight,
      keyboardOverlapHeight: 0,
    };
  }

  // Some Android or synthetic events report screenY === 0 with only height populated.
  const hasScreenY = kbY > 0 || kbHeight >= windowDims.height;
  const bottomEdge = hasScreenY ? kbY + kbHeight : windowDims.height;

  // Off-screen below the window (keyboard dismissed frame).
  if (hasScreenY && kbY >= windowDims.height - DOCKED_EDGE_TOLERANCE_PT) {
    return {
      dockMode: 'hidden',
      bottomOffset: 0,
      safeAreaPaddingBottom: safeBottom,
      safeAreaPaddingLeft: safeLeft,
      safeAreaPaddingRight: safeRight,
      keyboardOverlapHeight: 0,
    };
  }

  // Undocked / split iPad keyboard lifted well above the bottom edge.
  if (hasScreenY && bottomEdge < windowDims.height - UNDOCKED_BOTTOM_GAP_PT) {
    return {
      dockMode: 'undocked',
      bottomOffset: 0,
      safeAreaPaddingBottom: safeBottom,
      safeAreaPaddingLeft: safeLeft,
      safeAreaPaddingRight: safeRight,
      keyboardOverlapHeight: 0,
    };
  }

  // Docked keyboard (iPhone portrait/landscape, Duo, docked iPad, or iPad shortcut bar).
  const rawOverlap = hasScreenY ? windowDims.height - kbY : kbHeight;
  const overlap = Math.max(0, Math.min(windowDims.height, Math.round(rawOverlap)));

  if (overlap <= 0) {
    return {
      dockMode: 'hidden',
      bottomOffset: 0,
      safeAreaPaddingBottom: safeBottom,
      safeAreaPaddingLeft: safeLeft,
      safeAreaPaddingRight: safeRight,
      keyboardOverlapHeight: 0,
    };
  }

  // On landscape notched/Dynamic Island iPhones, iOS insets the docked keyboard
  // horizontally (e.g. screenX = 75, width = 724 inside 874pt window). Merge
  // those gutters with `insets.left/right` so the accessory bar never overlaps
  // the Dynamic Island even if safe-area insets lag during rotation.
  const maxSafeGutter = 100;
  const kbLeftGutter =
    kbWidth > 0 && kbX > 0 && kbX <= maxSafeGutter ? Math.round(kbX) : 0;
  const rawRightGutter =
    kbWidth > 0 ? Math.round(windowDims.width - (kbX + kbWidth)) : 0;
  const kbRightGutter =
    rawRightGutter > 0 && rawRightGutter <= maxSafeGutter ? rawRightGutter : 0;

  return {
    dockMode: 'docked',
    bottomOffset: overlap,
    // The docked native keyboard already occupies the bottom home-indicator region;
    // keep paddingBottom at 0 to avoid double-applying safe-area insets.
    safeAreaPaddingBottom: 0,
    safeAreaPaddingLeft: Math.max(safeLeft, kbLeftGutter),
    safeAreaPaddingRight: Math.max(safeRight, kbRightGutter),
    keyboardOverlapHeight: overlap,
  };
}

/**
 * Compute total bottom obstruction height (in points) for remote-cursor
 * keyboard avoidance (`computeKeyboardPanOffset`).
 */
export function computeKeyboardObstructionHeight(
  layout: KeyboardFrameLayout,
  accessoryHeight: number,
  accessoryVisible: boolean,
): number {
  const barHeight = accessoryVisible ? Math.max(0, accessoryHeight) : 0;
  if (layout.dockMode === 'docked') {
    return layout.bottomOffset + barHeight;
  }
  return barHeight;
}

/**
 * Normalize native keyboard animation duration to a sensible Reanimated timing value.
 */
export function resolveKeyboardAnimationDuration(rawDuration: number | undefined): number {
  if (typeof rawDuration !== 'number' || !Number.isFinite(rawDuration) || rawDuration <= 0) {
    return 250;
  }
  // iOS occasionally reports seconds (< 10) vs milliseconds depending on bridge/version.
  const ms = rawDuration < 10 ? rawDuration * 1000 : rawDuration;
  return Math.max(80, Math.min(500, Math.round(ms)));
}

/**
 * Pure state machine keeping `keyboardOpen`, TextInput focus, and native
 * keyboard presentation synchronized without double-tap reopen desyncs.
 */
export function reduceKeyboardLifecycle(
  state: KeyboardLifecycleState,
  event: KeyboardLifecycleEvent,
): KeyboardLifecycleTransition {
  const noop = (next: KeyboardLifecycleState = state): KeyboardLifecycleTransition => ({
    state: next,
    shouldFocusInput: false,
    shouldDismissInput: false,
    shouldReleaseModifiers: false,
    shouldClearBuffer: false,
  });

  switch (event.type) {
    case 'toggle_requested':
      return reduceKeyboardLifecycle(
        state,
        state.isOpen ? { type: 'dismiss_requested' } : { type: 'open_requested' },
      );

    case 'open_requested':
      return {
        state: {
          ...state,
          isOpen: true,
          hidingNativeKeyboard: false,
          focusRequestId: state.focusRequestId + 1,
        },
        shouldFocusInput: true,
        shouldDismissInput: false,
        shouldReleaseModifiers: false,
        shouldClearBuffer: false,
      };

    case 'dismiss_requested': {
      const wasActive = state.isOpen || state.inputFocused || state.nativeKeyboardVisible;
      return {
        state: {
          ...state,
          isOpen: false,
          inputFocused: false,
          nativeKeyboardVisible: false,
          hidingNativeKeyboard: false,
        },
        shouldFocusInput: false,
        shouldDismissInput: true,
        shouldReleaseModifiers: wasActive,
        shouldClearBuffer: true,
      };
    }

    case 'input_focus':
      return noop({
        ...state,
        isOpen: true,
        inputFocused: true,
        hidingNativeKeyboard: false,
      });

    case 'input_blur': {
      const wasActive = state.isOpen || state.inputFocused || state.nativeKeyboardVisible;
      return {
        state: {
          ...state,
          isOpen: false,
          inputFocused: false,
          nativeKeyboardVisible: false,
          hidingNativeKeyboard: false,
        },
        shouldFocusInput: false,
        shouldDismissInput: false,
        shouldReleaseModifiers: wasActive,
        shouldClearBuffer: true,
      };
    }

    case 'native_will_show':
    case 'native_did_show':
      return noop({
        ...state,
        isOpen: true,
        nativeKeyboardVisible: true,
        hidingNativeKeyboard: false,
      });

    case 'native_will_hide':
      // Animate accessory bar immediately, but wait for `input_blur` or
      // `native_did_hide` before tearing down focus so iOS rotation
      // hide->show frames cannot prematurely kill first responder.
      return noop({
        ...state,
        nativeKeyboardVisible: false,
        hidingNativeKeyboard: state.nativeKeyboardVisible || state.hidingNativeKeyboard,
      });

    case 'native_did_hide': {
      // Collapse `isOpen` whenever a visible native keyboard finished hiding
      // (even if TextInput didn't fire `onBlur` on its own). Preserves
      // hardware-keyboard sessions where no native software keyboard was shown.
      const wasNativeKeyboardShown = state.nativeKeyboardVisible || state.hidingNativeKeyboard;
      if (!wasNativeKeyboardShown && state.inputFocused) {
        return noop({
          ...state,
          nativeKeyboardVisible: false,
          hidingNativeKeyboard: false,
        });
      }
      const wasActive = state.isOpen || state.inputFocused || wasNativeKeyboardShown;
      return {
        state: {
          ...state,
          isOpen: false,
          inputFocused: false,
          nativeKeyboardVisible: false,
          hidingNativeKeyboard: false,
        },
        shouldFocusInput: false,
        shouldDismissInput: state.inputFocused,
        shouldReleaseModifiers: wasActive,
        shouldClearBuffer: wasActive,
      };
    }

    case 'session_backgrounded': {
      const wasActive = state.isOpen || state.inputFocused || state.nativeKeyboardVisible;
      return {
        state: {
          ...state,
          isOpen: false,
          inputFocused: false,
          nativeKeyboardVisible: false,
          hidingNativeKeyboard: false,
        },
        shouldFocusInput: false,
        shouldDismissInput: wasActive,
        shouldReleaseModifiers: true,
        shouldClearBuffer: true,
      };
    }
  }
}

/**
 * Longest-common-prefix diff between consecutive uncontrolled `TextInput`
 * values, operating on Unicode code points so surrogate pairs (emoji, CJK
 * extensions) count as single characters rather than two backspaces.
 *
 * Eliminates the sentinel-space controlled-input race that duplicates
 * characters under rapid consecutive typing on React 19 / RN Fabric.
 */
export function diffTextInput(prev: string, next: string): TextInputDiff {
  if (prev === next) {
    return { backspaces: 0, inserted: '' };
  }
  const prevChars = Array.from(prev);
  const nextChars = Array.from(next);
  let prefix = 0;
  const maxPrefix = Math.min(prevChars.length, nextChars.length);
  while (prefix < maxPrefix && prevChars[prefix] === nextChars[prefix]) {
    prefix += 1;
  }
  return {
    backspaces: prevChars.length - prefix,
    inserted: nextChars.slice(prefix).join(''),
  };
}

/**
 * Map special hardware-keyboard `onKeyPress` event names to Breeze protocol
 * special-key identifiers. Returns `null` for ordinary printable characters
 * (handled via `onChangeText`) and `Enter` (handled via `onSubmitEditing`).
 */
export function mapHardwareKeyPressToSpecialKey(key: string): string | null {
  switch (key) {
    case 'Escape':
      return 'escape';
    case 'Tab':
      return 'tab';
    case 'Delete':
      return 'delete';
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    case 'ArrowLeft':
      return 'left';
    case 'ArrowRight':
      return 'right';
    default:
      return null;
  }
}
