import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const remoteScreens = [
  'RemoteDesktopScreen.tsx',
  'useRemoteDesktopGestures.ts',
  'FloatingToolbar.tsx',
  'VirtualMouseOverlay.tsx',
  'KeyboardAccessoryBar.tsx',
  'MonitorPickerModal.tsx',
];

describe('remote desktop worklet & runtime boundary safety', () => {
  it('never passes locally defined inline functions to scheduleOnRN or uses Reanimated runOnJS', () => {
    for (const file of remoteScreens) {
      const src = readFileSync(resolve(here, file), 'utf8');

      // Disallow Reanimated runOnJS imports/calls (RNGH Gesture.runOnJS(true) uses a dot prefix).
      expect(src, `${file} must not import or call Reanimated runOnJS`).not.toMatch(
        /(?<![.\w])runOnJS\s*\(/,
      );

      // Every scheduleOnRN(...) first argument must be a bare identifier referencing a stable RN callback.
      const calls = [...src.matchAll(/scheduleOnRN\s*\(\s*([^,)\n]+)/g)];
      for (const match of calls) {
        const firstArg = match[1].trim();
        expect(
          firstArg,
          `${file} scheduleOnRN first argument must be a stable RN function identifier, got: ${firstArg}`,
        ).toMatch(/^[A-Za-z_$][A-Za-z0-9_$]*$/);
      }
    }
  });

  it('uses scheduleOnRN in useRemoteDesktopGestures with stable RN callbacks', () => {
    const src = readFileSync(resolve(here, 'useRemoteDesktopGestures.ts'), 'utf8');
    const calls = [...src.matchAll(/scheduleOnRN\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]*)/g)];
    expect(calls.length).toBeGreaterThanOrEqual(8);

    const referenced = new Set(calls.map((m) => m[1]));
    for (const fnName of referenced) {
      expect(
        src,
        `RN callback "${fnName}" must be defined with useCallback on RN runtime`,
      ).toMatch(new RegExp(`const\\s+${fnName}\\s*=\\s*useCallback\\s*\\(`));
    }
  });

  it('marks all UI-thread viewportMath helpers as worklets', () => {
    const mathSrc = readFileSync(resolve(here, '../../services/remote/viewportMath.ts'), 'utf8');
    const requiredWorklets = [
      'clampZoomScale',
      'computeLetterboxRect',
      'clampTransform',
      'screenToRemote',
      'remoteToScreen',
      'applyPinchGesture',
    ];
    for (const fn of requiredWorklets) {
      const pattern = new RegExp(
        `export\\s+function\\s+${fn}\\b[\\s\\S]*?\\)\\s*:[^{]*\\{\\s*'worklet';`,
      );
      expect(mathSrc, `viewportMath.${fn} must declare 'worklet'`).toMatch(pattern);
    }
  });
});

// The mouse uses native RN responders, outside the desktop recognizer, so it cannot
// accidentally invoke desktop gestures or capture non-shareable objects in a worklet.
describe('virtual mouse gesture isolation', () => {
  it('keeps overlay gestures on the RN runtime with dedicated move and wheel responders', () => {
    const src = readFileSync(resolve(here, 'VirtualMouseOverlay.tsx'), 'utf8');
    expect(src).not.toMatch(/GestureDetector|useSharedValue|scheduleOnRN|['"]worklet['"]/);
    expect(src).toContain('...move.panHandlers');
    expect(src).toContain('...wheel.panHandlers');
    expect(src).toContain('onStartShouldSetResponder={() => true}');
    expect(src).toContain('onPanResponderTerminate: () => latest.current.props.onRelease()');
    expect(src).toContain('!wheelMoved.current && c.enabled');
  });
  it('renders controls after the desktop gesture canvas and wires shared cleanup', () => {
    const src = readFileSync(resolve(here, 'RemoteDesktopScreen.tsx'), 'utf8');
    expect(src.indexOf('<VirtualMouseOverlay')).toBeGreaterThan(src.lastIndexOf('</GestureDetector>'));
    expect(src).toContain('onToggleDragLock={toggleMouseDrag}');
    expect(src).toContain('onToggleDrag={toggleMouseDrag} onRelease={releaseMouse}');
    expect(src).toContain("snap.sessionState !== 'connected' || appState !== 'active' || !mousePrefs.visible");
  });
});
