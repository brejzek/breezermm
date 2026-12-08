import { describe, expect, it } from 'vitest';
import {
  computeKeyboardFrameLayout,
  computeKeyboardObstructionHeight,
  createInitialKeyboardLifecycle,
  diffTextInput,
  mapHardwareKeyPressToSpecialKey,
  reduceKeyboardLifecycle,
  resolveKeyboardAnimationDuration,
} from './keyboardLayout';

describe('computeKeyboardFrameLayout (positioning & safe areas)', () => {
  it('positions accessory bar directly above docked iPhone portrait keyboard without double safe-area padding', () => {
    const windowDims = { width: 402, height: 874 };
    const insets = { top: 62, right: 0, bottom: 34, left: 0 };
    const kbFrame = { screenX: 0, screenY: 538, width: 402, height: 336 };

    const layout = computeKeyboardFrameLayout(kbFrame, windowDims, insets, true);
    expect(layout.dockMode).toBe('docked');
    expect(layout.bottomOffset).toBe(336);
    expect(layout.safeAreaPaddingBottom).toBe(0);
    expect(layout.keyboardOverlapHeight).toBe(336);
  });

  it('preserves horizontal Dynamic Island insets in iPhone landscape without double bottom padding', () => {
    const windowDims = { width: 874, height: 402 };
    const insets = { top: 0, right: 62, bottom: 21, left: 62 };
    const kbFrame = { screenX: 0, screenY: 186, width: 874, height: 216 };

    const layout = computeKeyboardFrameLayout(kbFrame, windowDims, insets, true);
    expect(layout.dockMode).toBe('docked');
    expect(layout.bottomOffset).toBe(216);
    expect(layout.safeAreaPaddingBottom).toBe(0);
    expect(layout.safeAreaPaddingLeft).toBe(62);
    expect(layout.safeAreaPaddingRight).toBe(62);

    // Also aligns with iOS landscape keyboard horizontal gutters even if safe-area insets lag at 0
    const landscapeInsetKb = { screenX: 75, screenY: 222, width: 724, height: 177 };
    const gutterLayout = computeKeyboardFrameLayout(
      landscapeInsetKb,
      windowDims,
      { top: 0, right: 0, bottom: 21, left: 0 },
      true,
    );
    expect(gutterLayout.dockMode).toBe('docked');
    expect(gutterLayout.bottomOffset).toBe(180);
    expect(gutterLayout.safeAreaPaddingBottom).toBe(0);
    expect(gutterLayout.safeAreaPaddingLeft).toBe(75);
    expect(gutterLayout.safeAreaPaddingRight).toBe(75);
  });

  it('supports iPhone Duo compact (folded) and expanded (unfolded) layouts across transitions', () => {
    const insetsCompact = { top: 59, right: 0, bottom: 34, left: 0 };
    const compactLayout = computeKeyboardFrameLayout(
      { screenX: 0, screenY: 520, width: 390, height: 324 },
      { width: 390, height: 844 },
      insetsCompact,
      true,
    );
    expect(compactLayout.dockMode).toBe('docked');
    expect(compactLayout.bottomOffset).toBe(324);
    expect(compactLayout.safeAreaPaddingBottom).toBe(0);

    // Unfolded inner display (expanded tier >= 540pt)
    const insetsExpanded = { top: 24, right: 0, bottom: 20, left: 0 };
    const expandedLayout = computeKeyboardFrameLayout(
      { screenX: 0, screenY: 560, width: 680, height: 284 },
      { width: 680, height: 844 },
      insetsExpanded,
      true,
    );
    expect(expandedLayout.dockMode).toBe('docked');
    expect(expandedLayout.bottomOffset).toBe(284);
    expect(expandedLayout.safeAreaPaddingBottom).toBe(0);
  });

  it('handles iPad docked keyboard and compact hardware-keyboard shortcut bar cleanly', () => {
    const iPadWindow = { width: 820, height: 1180 };
    const iPadInsets = { top: 24, right: 0, bottom: 20, left: 0 };

    const fullDocked = computeKeyboardFrameLayout(
      { screenX: 0, screenY: 816, width: 820, height: 364 },
      iPadWindow,
      iPadInsets,
      true,
    );
    expect(fullDocked.dockMode).toBe('docked');
    expect(fullDocked.bottomOffset).toBe(364);
    expect(fullDocked.safeAreaPaddingBottom).toBe(0);

    // iPad hardware-keyboard docked shortcut bar (~55pt at bottom)
    const shortcutBar = computeKeyboardFrameLayout(
      { screenX: 0, screenY: 1125, width: 820, height: 55 },
      iPadWindow,
      iPadInsets,
      true,
    );
    expect(shortcutBar.dockMode).toBe('docked');
    expect(shortcutBar.bottomOffset).toBe(55);
    expect(shortcutBar.safeAreaPaddingBottom).toBe(0);
  });

  it('anchors accessory bar cleanly above home indicator for iPad floating and undocked keyboards', () => {
    const iPadWindow = { width: 1024, height: 1366 };
    const iPadInsets = { top: 24, right: 0, bottom: 20, left: 0 };

    // Floating compact pill keyboard dragged into upper-right quadrant
    const floating = computeKeyboardFrameLayout(
      { screenX: 620, screenY: 420, width: 320, height: 254 },
      iPadWindow,
      iPadInsets,
      true,
    );
    expect(floating.dockMode).toBe('floating');
    expect(floating.bottomOffset).toBe(0);
    expect(floating.safeAreaPaddingBottom).toBe(20);
    expect(floating.keyboardOverlapHeight).toBe(0);

    // Undocked / split full-width keyboard lifted mid-screen
    const undocked = computeKeyboardFrameLayout(
      { screenX: 0, screenY: 650, width: 1024, height: 320 },
      iPadWindow,
      iPadInsets,
      true,
    );
    expect(undocked.dockMode).toBe('undocked');
    expect(undocked.bottomOffset).toBe(0);
    expect(undocked.safeAreaPaddingBottom).toBe(20);
    expect(undocked.keyboardOverlapHeight).toBe(0);
  });

  it('returns hidden layout with home-indicator safe area when keyboard is closed or off-screen', () => {
    const windowDims = { width: 402, height: 874 };
    const insets = { top: 62, right: 0, bottom: 34, left: 0 };

    const hidden = computeKeyboardFrameLayout(null, windowDims, insets, false);
    expect(hidden.dockMode).toBe('hidden');
    expect(hidden.bottomOffset).toBe(0);
    expect(hidden.safeAreaPaddingBottom).toBe(34);

    // Dismissed frame where screenY === windowDims.height
    const offscreen = computeKeyboardFrameLayout(
      { screenX: 0, screenY: 874, width: 402, height: 336 },
      windowDims,
      insets,
      true,
    );
    expect(offscreen.dockMode).toBe('hidden');
    expect(offscreen.bottomOffset).toBe(0);
    expect(offscreen.safeAreaPaddingBottom).toBe(34);
  });

  it('computes total obstruction height without leaving empty space when hidden', () => {
    const windowDims = { width: 402, height: 874 };
    const insets = { top: 62, right: 0, bottom: 34, left: 0 };

    const docked = computeKeyboardFrameLayout(
      { screenX: 0, screenY: 538, width: 402, height: 336 },
      windowDims,
      insets,
      true,
    );
    expect(computeKeyboardObstructionHeight(docked, 50, true)).toBe(386);

    const hidden = computeKeyboardFrameLayout(null, windowDims, insets, false);
    expect(computeKeyboardObstructionHeight(hidden, 50, false)).toBe(0);
    // Special keys drawer open without native keyboard
    expect(computeKeyboardObstructionHeight(hidden, 160, true)).toBe(160);
  });

  it('projects stale portrait Dynamic Island inset onto horizontal gutters in phone landscape', () => {
    // Reproduces iOS Fabric safe-area lag where rotated 874x402 landscape still reports portrait insets
    const landscapeWindow = { width: 874, height: 402 };
    const stalePortraitInsets = { top: 62, right: 0, bottom: 34, left: 0 };
    const fullWidthKbFrame = { screenX: 0, screenY: 222, width: 874, height: 180 };

    const docked = computeKeyboardFrameLayout(
      fullWidthKbFrame,
      landscapeWindow,
      stalePortraitInsets,
      true,
    );
    expect(docked.dockMode).toBe('docked');
    expect(docked.bottomOffset).toBe(180);
    expect(docked.safeAreaPaddingBottom).toBe(0);
    expect(docked.safeAreaPaddingLeft).toBe(62);
    expect(docked.safeAreaPaddingRight).toBe(62);

    const hidden = computeKeyboardFrameLayout(null, landscapeWindow, stalePortraitInsets, false);
    expect(hidden.safeAreaPaddingBottom).toBe(21);
    expect(hidden.safeAreaPaddingLeft).toBe(62);
    expect(hidden.safeAreaPaddingRight).toBe(62);

    // Must not falsely add horizontal gutters on iPad or non-notched phones
    const iPadLandscape = computeKeyboardFrameLayout(
      null,
      { width: 1133, height: 744 },
      { top: 24, right: 0, bottom: 20, left: 0 },
      false,
    );
    expect(iPadLandscape.safeAreaPaddingLeft).toBe(0);
    expect(iPadLandscape.safeAreaPaddingRight).toBe(0);
  });

  it('normalizes keyboard animation durations across seconds, milliseconds, and missing values', () => {
    expect(resolveKeyboardAnimationDuration(undefined)).toBe(250);
    expect(resolveKeyboardAnimationDuration(0)).toBe(250);
    expect(resolveKeyboardAnimationDuration(0.25)).toBe(250);
    expect(resolveKeyboardAnimationDuration(280)).toBe(280);
    expect(resolveKeyboardAnimationDuration(20)).toBe(80);
    expect(resolveKeyboardAnimationDuration(1200)).toBe(500);
  });
});

describe('reduceKeyboardLifecycle (focus & native sync)', () => {
  it('opens in a single tap, syncs native dismissal, releases modifiers, and reopens in a single tap', () => {
    let state = createInitialKeyboardLifecycle();

    // Tap 1: Open
    let tx = reduceKeyboardLifecycle(state, { type: 'toggle_requested' });
    state = tx.state;
    expect(state.isOpen).toBe(true);
    expect(tx.shouldFocusInput).toBe(true);
    expect(state.focusRequestId).toBe(1);

    // Native focus + keyboard presentation
    state = reduceKeyboardLifecycle(state, { type: 'input_focus' }).state;
    state = reduceKeyboardLifecycle(state, { type: 'native_will_show' }).state;
    state = reduceKeyboardLifecycle(state, { type: 'native_did_show' }).state;
    expect(state.isOpen).toBe(true);
    expect(state.inputFocused).toBe(true);
    expect(state.nativeKeyboardVisible).toBe(true);

    // Native dismissal (e.g. iPad dismiss key): willHide + blur + didHide
    tx = reduceKeyboardLifecycle(state, { type: 'native_will_hide' });
    state = tx.state;
    expect(state.nativeKeyboardVisible).toBe(false);
    expect(state.hidingNativeKeyboard).toBe(true);

    tx = reduceKeyboardLifecycle(state, { type: 'input_blur' });
    state = tx.state;
    expect(state.isOpen).toBe(false);
    expect(state.inputFocused).toBe(false);
    expect(tx.shouldReleaseModifiers).toBe(true);
    expect(tx.shouldClearBuffer).toBe(true);

    // Next single tap on Keys immediately reopens (no double-tap bug)
    tx = reduceKeyboardLifecycle(state, { type: 'toggle_requested' });
    state = tx.state;
    expect(state.isOpen).toBe(true);
    expect(tx.shouldFocusInput).toBe(true);
    expect(state.focusRequestId).toBe(2);
  });

  it('synchronizes native keyboard dismissal even if TextInput blur is delayed or missing', () => {
    let state = createInitialKeyboardLifecycle();
    state = reduceKeyboardLifecycle(state, { type: 'open_requested' }).state;
    state = reduceKeyboardLifecycle(state, { type: 'input_focus' }).state;
    state = reduceKeyboardLifecycle(state, { type: 'native_will_show' }).state;
    state = reduceKeyboardLifecycle(state, { type: 'native_did_show' }).state;

    state = reduceKeyboardLifecycle(state, { type: 'native_will_hide' }).state;
    const tx = reduceKeyboardLifecycle(state, { type: 'native_did_hide' });
    state = tx.state;
    expect(state.isOpen).toBe(false);
    expect(state.inputFocused).toBe(false);
    expect(tx.shouldDismissInput).toBe(true);
    expect(tx.shouldReleaseModifiers).toBe(true);
    expect(tx.shouldClearBuffer).toBe(true);
  });

  it('survives iOS orientation transition willHide -> willShow without dropping keyboard focus', () => {
    let state = createInitialKeyboardLifecycle();
    state = reduceKeyboardLifecycle(state, { type: 'open_requested' }).state;
    state = reduceKeyboardLifecycle(state, { type: 'input_focus' }).state;
    state = reduceKeyboardLifecycle(state, { type: 'native_will_show' }).state;

    // Orientation transition posts willHide immediately followed by willShow
    const hideTx = reduceKeyboardLifecycle(state, { type: 'native_will_hide' });
    state = hideTx.state;
    expect(hideTx.shouldDismissInput).toBe(false);
    expect(state.isOpen).toBe(true);

    const showTx = reduceKeyboardLifecycle(state, { type: 'native_will_show' });
    state = showTx.state;
    expect(state.isOpen).toBe(true);
    expect(state.nativeKeyboardVisible).toBe(true);
    expect(state.hidingNativeKeyboard).toBe(false);
  });

  it('preserves physical hardware-keyboard focus when no software keyboard was shown', () => {
    let state = createInitialKeyboardLifecycle();
    state = reduceKeyboardLifecycle(state, { type: 'open_requested' }).state;
    state = reduceKeyboardLifecycle(state, { type: 'input_focus' }).state;

    // Spurious native_did_hide while using hardware keyboard should not drop focus
    const tx = reduceKeyboardLifecycle(state, { type: 'native_did_hide' });
    state = tx.state;
    expect(state.isOpen).toBe(true);
    expect(state.inputFocused).toBe(true);

    // Explicit dismiss button closes cleanly and releases modifiers
    const dismissTx = reduceKeyboardLifecycle(state, { type: 'dismiss_requested' });
    expect(dismissTx.state.isOpen).toBe(false);
    expect(dismissTx.shouldDismissInput).toBe(true);
    expect(dismissTx.shouldReleaseModifiers).toBe(true);
    expect(dismissTx.shouldClearBuffer).toBe(true);
  });

  it('releases modifiers, clears buffer, and dismisses keyboard when app backgrounds', () => {
    let state = createInitialKeyboardLifecycle();
    state = reduceKeyboardLifecycle(state, { type: 'open_requested' }).state;
    state = reduceKeyboardLifecycle(state, { type: 'input_focus' }).state;
    state = reduceKeyboardLifecycle(state, { type: 'native_did_show' }).state;

    const tx = reduceKeyboardLifecycle(state, { type: 'session_backgrounded' });
    expect(tx.state.isOpen).toBe(false);
    expect(tx.state.inputFocused).toBe(false);
    expect(tx.state.nativeKeyboardVisible).toBe(false);
    expect(tx.shouldDismissInput).toBe(true);
    expect(tx.shouldReleaseModifiers).toBe(true);
    expect(tx.shouldClearBuffer).toBe(true);
  });
});

describe('diffTextInput & hardware key mapping', () => {
  it('handles rapid consecutive typing without duplicated or dropped characters', () => {
    const stream = ['H', 'He', 'Hel', 'Hell', 'Hello', 'Hello ', 'Hello 1', 'Hello 123!'];
    let prev = '';
    let remote = '';
    for (const next of stream) {
      const diff = diffTextInput(prev, next);
      expect(diff.backspaces).toBe(0);
      remote += diff.inserted;
      prev = next;
    }
    expect(remote).toBe('Hello 123!');
  });

  it('computes single Backspace per Unicode code point including surrogate pairs', () => {
    expect(diffTextInput('Hi 🚀', 'Hi ')).toEqual({ backspaces: 1, inserted: '' });
    expect(diffTextInput('abc', 'ab')).toEqual({ backspaces: 1, inserted: '' });
    expect(diffTextInput('a', '')).toEqual({ backspaces: 1, inserted: '' });
    expect(diffTextInput('', '')).toEqual({ backspaces: 0, inserted: '' });
  });

  it('computes minimal backspaces + insertion for dead-key or replacement edits', () => {
    expect(diffTextInput('teh', 'the')).toEqual({ backspaces: 2, inserted: 'he' });
    expect(diffTextInput('cafe', 'café')).toEqual({ backspaces: 1, inserted: 'é' });
  });

  it('maps hardware special keys while leaving ordinary characters to onChangeText', () => {
    expect(mapHardwareKeyPressToSpecialKey('Escape')).toBe('escape');
    expect(mapHardwareKeyPressToSpecialKey('Tab')).toBe('tab');
    expect(mapHardwareKeyPressToSpecialKey('Delete')).toBe('delete');
    expect(mapHardwareKeyPressToSpecialKey('ArrowUp')).toBe('up');
    expect(mapHardwareKeyPressToSpecialKey('ArrowDown')).toBe('down');
    expect(mapHardwareKeyPressToSpecialKey('ArrowLeft')).toBe('left');
    expect(mapHardwareKeyPressToSpecialKey('ArrowRight')).toBe('right');
    expect(mapHardwareKeyPressToSpecialKey('a')).toBeNull();
    expect(mapHardwareKeyPressToSpecialKey('Enter')).toBeNull();
  });
});
