# iOS virtual mouse implementation

Implemented 2026-12-08. Source implementation and automated regression checks completed; live endpoint verification and screenshots remain pending the toolkit verification pass.

## Source files

- `apps/mobile/src/screens/remote/VirtualMouseOverlay.tsx`: translucent mouse overlay with Left, Right, two-axis wheel, wheel-tap Middle, Double, drag lock, dedicated move handle, Fold/Open and Hide. Settings replace controls to conserve space. Interactive targets are at least 44 points. Handedness mirrors buttons and selects a resting edge; click haptics are optional.
- `apps/mobile/src/services/remote/virtualMouse.ts`: validated preferences, normalized positioning, safe-area/toolbar collision placement, wheel residual/sensitivity and session input adapter.
- `apps/mobile/src/screens/remote/RemoteDesktopScreen.tsx`: Mouse toggle, existing current cursor binding, persisted settings, common drag-lock callback, keyboard bounds and lifecycle cleanup.
- `apps/mobile/src/screens/remote/FloatingToolbar.tsx`: Mouse action and measured toolbar bounds.
- `apps/mobile/src/services/remote/virtualMouse.test.ts`: input, suppression, drag, wheel, malformed preferences and adaptive geometry regressions.
- `apps/mobile/src/screens/remote/remoteDesktopWorkletSafety.test.ts`: RN-runtime and desktop-gesture isolation checks.

## Protocol and security

Uses existing `RemoteDesktopSessionHandle.sendMouseClick`, `sendMouseDown`, `sendMouseScroll` and `releaseHeldInput`. No new wire messages, endpoints, servers or agent behavior. Existing reliable sequencing, authorization suppression, geometry holds and reconnect checks remain authoritative. Left/right/middle are baseline supported; horizontal wheel is omitted by the existing handle unless negotiated through `horizontalWheel`.

Wheel motion uses existing 24-point steps with fractional residuals and bounded 0.25–3.0 sensitivity. Buttons act at the current remote cursor without moving it to the overlay. Double sends two existing left-click messages; rapid Left taps retain ordinary host double-click behavior. Drag lock now sends an actual left-down before enabling the shared lock state. Cleanup uses existing held-input release and synchronizes sticky-key UI.

The overlay is a sibling of the desktop `GestureDetector`; its surface consumes touches and separate RN responders handle wheel and movement. No Worklets, Reanimated callbacks, new threading boundaries or dependencies were introduced. Existing direct touch, trackpad, pinch/pan, keyboard and clipboard implementations remain.

Release covers hide, collapse, unmount, background/inactive, leaving connected state, keyboard/safe-area/window geometry and overlay relocation. Underlying session enforcement remains responsible for authorization revocation and transport teardown. Collapsed controls do not retain drag lock.

## Preferences and adaptive behavior

AsyncStorage key `breeze.remoteMouse.v1` stores visibility, normalized position, sensitivity, handedness and haptic preference only. Invalid values are discarded or bounded. No remote content or credentials are persisted.

Placement uses existing effective safe areas and keyboard/accessory obstruction, avoiding actual toolbar bounds. Controls collapse when full geometry cannot fit. If compact controls also cannot fit, the overlay is temporarily omitted; Mouse remains the restoration control. Layout transitions preserve the remote desktop session. No device-name checks or undocumented APIs are used.

## Actual verification

Pinned Node 22.23.4 ran these targeted Vitest suites:

```text
src/services/remote/virtualMouse.test.ts
src/services/remote/gestureArbiter.test.ts
src/services/remote/remoteSessionController.test.ts
src/screens/remote/remoteDesktopWorkletSafety.test.ts
src/services/remote/keyboardLayout.test.ts
src/services/remote/viewportMath.test.ts
```

Result: **6 test files passed, 60 tests passed**. Coverage includes all button types and double click, current cursor, drag/release, authorization/suppression/missing handles, fractional/sensitive/horizontal wheel, cancellation, malformed preferences, safe-area/keyboard constraints, toolbar avoidance, compact fallback, landscape/tablet geometry and runtime boundaries.

Initial whole-mobile TypeScript passed. A later check during concurrent terminal/files implementation reported only diagnostics in those concurrently edited features; final whole-toolkit results belong in `IOS_MOBILE_TOOLKIT_VERIFICATION_REPORT.md`.

## Remaining verification and limitations

This implementation subtask produced no Simulator screenshots or live endpoint interactions. Verify actual left/right/middle/double click behavior, scroll direction/speed, drag movement, touch isolation, preference restoration, keyboard transitions and background/revocation release on a harmless authorized endpoint. Physical iPhone and larger Apple viewport verification remain required. Horizontal wheel depends on negotiated agent support. Automatic collapse with a keyboard or large toolbar is intentional; move/collapse the toolbar to obtain room for full controls.

No signing, native prebuild, server configuration, endpoint agent, archive or distribution artifact changed in this subtask.
