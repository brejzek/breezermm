# BMR Breeze RMM iOS — iPhone Duo Safe-Area & Native Back-Navigation Fix Report

Date: 2026-12-09
Branch: `feature/ios-remote-reliability`
Baseline commit: `a01414f02` (`1.0.0 (2)`)
Fix implementation commit: `2ab4edf18` (`2ab4edf18eace59716919c30c887e127acb59ae2`)
Release version: `1.0.0 (3)` (`net.bmrsystems.breezermm`, Team `H6BG2XF96D`)

## Executive Summary

This focused usability bug-fix release (`1.0.0 (3)`) resolves two physical iPhone Duo defects reported against `1.0.0 (2)` while preserving all existing WebRTC remote desktop, floating virtual mouse, interactive terminal, file browser, authentication, and security behavior:

1. **Bug 1 — Close button overlapping the system status bar / corner indicators:** Fixed by adopting reactive UIKit corner-adapted safe-area insets (`useEffectiveSafeAreaInsets()`), isolating React Native `<Modal>` surfaces inside `<ModalSafeAreaFrame>` (`SafeAreaProvider`), switching remote tool routes from `fullScreenModal` to native push cards so root safe-area updates stay live during fold/unfold/rotation, fixing the stale landscape safe-area heuristic in `keyboardLayout.ts`, and clamping floating controls using measured bounds.
2. **Bug 2 — Native iOS interactive swipe-to-go-back not working:** Fixed by restoring native stack card presentation and explicit `gestureEnabled: true` across standard navigation stacks and idle/browsing remote tool screens via a shared navigation gesture policy (`navigationGesturePolicy.ts`), adding the missing native navigation header/back action on `SystemsDevices` (`DevicesListScreen`), and using React Navigation's `beforeRemove` cleanup hook with reactive `gestureEnabled` gating so active remote sessions cannot be silently killed while canceled swipe-back gestures remain completely non-destructive.

All existing `1.0.0 (1)` and `1.0.0 (2)` local archives, internal TestFlight IPAs, verification metadata, and `SHA256SUMS` entries were preserved untouched.

---

## Root Cause Analysis

### Bug 1 — Close button overlaps the system status bar on iPhone Duo

Four interacting defects caused top-corner close buttons and floating controls to collide with the system status bar (clock / signal indicators) on iPhone Duo:

1. **Missing horizontal and corner-adapted safe-area insets:** `TerminalScreen`, `RemoteFilesScreen`, `SettingsSheet`, `MonitorPickerModal`, and shared screens read raw `useSafeAreaInsets()` and applied only `insets.top` (and sometimes `insets.bottom`), ignoring asymmetric `insets.left` / `insets.right` and iOS 26+/27+ UIKit corner-adapted layout regions (`UIViewLayoutRegion safeAreaLayoutRegionWithCornerAdaptation:` exposed by `react-native-safe-area-context ~5.11.1`). On iPhone Duo's curved/asymmetric corners and compact-to-expanded transitions, top-trailing controls (`Close`, floating toolbar, sheet headers) rendered inside the corner status region.
2. **Detached `SafeAreaProvider` during modal presentation & geometry changes:** `MainNavigator` presented `RemoteDesktop`, `Terminal`, and `RemoteFiles` with `presentation: 'fullScreenModal'`, and React Native `<Modal>` overlays (`SettingsSheet`, `MonitorPickerModal`, `RemoteFilesScreen` prompt dialog) rendered in separate `UIWindow` / modal view-controller trees without a dedicated `<SafeAreaProvider>`. During fold, unfold, rotation, and dynamic window resizing, safe-area insets became stale or collapsed to zero.
3. **Over-aggressive landscape safe-area normalization heuristic:** `resolveEffectiveSafeAreaInsets()` in `apps/mobile/src/services/remote/keyboardLayout.ts` previously treated any landscape viewport with `height < 500 && width > height` as a classic notch iPhone with stale portrait insets, unconditionally zeroing `top` and forcing `left = right = max(safeLeft, safeRight, safeTop)`. On iPhone Duo compact landscape (e.g., `678x466`, aspect ratio `~1.45`), this discarded genuine top safe-area insets and broke asymmetric side insets.
4. **Hardcoded floating toolbar clamp dimensions:** `RemoteDesktopScreen` clamped `FloatingToolbar` using hardcoded `{ width: 280, height: 96 }` rather than actual measured `toolbarBounds`, and `FloatingToolbar` enforced `Math.max(260, ...)` for `maxWidth`, permitting overflow outside narrow/asymmetric safe areas.

### Bug 2 — Native iOS swipe-to-go-back gesture does not work

Three navigation architecture defects blocked native iOS interactive pop navigation (`UINavigationController.interactivePopGestureRecognizer` / iOS 26+ `interactiveContentPopGestureRecognizer`):

1. **Remote tools configured as `fullScreenModal` with `gestureEnabled: false`:** In `MainNavigator.tsx`, `MainRootStack` registered `RemoteDesktop`, `Terminal`, and `RemoteFiles` as `presentation: 'fullScreenModal', gestureEnabled: false`. In `react-native-screens` (`RNSScreenStack.mm`), `[topScreen isModal] || !topScreen.gestureEnabled` unconditionally disables interactive pop gestures — even when browsing files, viewing an ended/failed remote session, or sitting in a disconnected terminal.
2. **Missing native header on `SystemsDevices` (`DevicesListScreen`):** `SystemsDevices` hid the native stack header (`headerShown: false`) while rendering a custom title without a back affordance, creating an inconsistent back-navigation experience when drilling from Organizations -> Devices -> Device Details.
3. **Inconsistent explicit `gestureEnabled` stack configuration:** Nested native stacks (`HomeStack`, `SystemsStack`, `TicketsStack`, `TimeStack`, `AuthNavigator`) relied on implicit defaults instead of a shared tested policy guaranteeing `gestureEnabled: true` on all standard push routes.

---

## Exact Source Files Modified & Added

### New shared modules & automated regression suites

| File | Purpose |
| --- | --- |
| `apps/mobile/src/lib/safeAreaLayout.ts` | Pure-TS safe-area sanitization, UIKit corner-adapted inset merging (`mergeSafeAreaInsets`), non-doubling edge padding (`computeSafeAreaPadding`), floating-control safe-area bounds & clamping (`computeFloatingControlBounds`, `clampFloatingControlPosition`), and trailing header button frame geometry (`MIN_INTERACTIVE_TOUCH_TARGET = 44`). |
| `apps/mobile/src/lib/safeAreaLayout.test.ts` | Automated Vitest regression suite covering asymmetric insets, corner adaptation merging, dynamic fold/unfold/rotation resizing, non-doubling padding, floating control clamping, keyboard avoidance, and `>= 44x44pt` touch-target guarantees. |
| `apps/mobile/src/lib/useEffectiveSafeAreaInsets.tsx` | Reactive hook combining `useSafeAreaInsets()`, `useSafeAreaInsets({ cornerAdaptation: 'horizontal' })`, and `useSafeAreaInsets({ cornerAdaptation: 'vertical' })`, plus `<ModalSafeAreaFrame>` wrapping React Native `<Modal>` surfaces in an isolated `<SafeAreaProvider initialMetrics={initialWindowMetrics}>`. |
| `apps/mobile/src/navigation/navigationGesturePolicy.ts` | Pure-TS shared native stack screen options (`STANDARD_STACK_SCREEN_OPTIONS`, `MAIN_ROOT_STACK_OPTIONS`, `REMOTE_TOOL_PUSH_OPTIONS`, `REMOTE_FILES_PUSH_OPTIONS`) and reactive swipe-back / disconnect-confirmation policy gates for Remote Desktop, Terminal, and File Browser. |
| `apps/mobile/src/navigation/navigationGesturePolicy.test.ts` | Automated Vitest regression suite verifying native stack `gestureEnabled: true`, card presentation, active-session swipe-back protection, idle/ended/error swipe-back restoration, canceled vs. committed navigation cleanup contracts, and disconnect confirmation rules. |

### Modified source files

| File | Changes |
| --- | --- |
| `apps/mobile/src/services/remote/keyboardLayout.ts` | Tightened stale-portrait-inset landscape heuristic to elongated phones only (`aspectRatio >= 1.8 && height < 450 && safeTop >= 44 && safeBottom >= 30 && safeLeft === 0 && safeRight === 0`), preserving genuine top and asymmetric horizontal insets on iPhone Duo compact/expanded and iPad. |
| `apps/mobile/src/navigation/MainNavigator.tsx` | Applied shared `STANDARD_STACK_SCREEN_OPTIONS` (`gestureEnabled: true`) across `HomeStack`, `SystemsStack`, `TicketsStack`, `TimeStack`; enabled native header on `SystemsDevices` (`headerShown: true, title: 'Devices'`); switched `Terminal`, `RemoteFiles`, and `RemoteDesktop` from `fullScreenModal` to `presentation: 'card', headerShown: false` with dynamic gesture gating. |
| `apps/mobile/src/navigation/AuthNavigator.tsx` | Explicitly enabled `gestureEnabled: true` on the native auth stack. |
| `apps/mobile/src/screens/remote/RemoteDesktopScreen.tsx` | Switched to `useEffectiveSafeAreaInsets()`; clamped floating toolbar using actual measured `toolbarBounds`; applied asymmetric safe-area insets to privacy cover, connecting overlay, ended/error card, and reconnecting banner; added reactive `navigation.setOptions({ gestureEnabled: shouldEnableRemoteDesktopSwipeBack(...) })`; added `beforeRemove` cleanup releasing held mouse buttons, keyboard modifiers, gesture arbiter state, and disconnecting only on committed removal (never on canceled swipe-back); added explicit `End` disconnect confirmation while connected/reconnecting; preserved `ensureSession` deps `[device.id, device.name]` and worklet thread safety. |
| `apps/mobile/src/screens/remote/FloatingToolbar.tsx` | Replaced hardcoded width floor with `computeFloatingControlBounds` & `clampFloatingControlPosition` across drags, viewport resizes, and safe-area updates. |
| `apps/mobile/src/screens/remote/MonitorPickerModal.tsx` | Wrapped modal content in `<ModalSafeAreaFrame>` and inner `MonitorPickerContent` applying `useEffectiveSafeAreaInsets()`. |
| `apps/mobile/src/screens/terminal/TerminalScreen.tsx` | Applied `useEffectiveSafeAreaInsets()` with asymmetric `left`/`right`/`top`/`bottom` padding across header (`Close` button `>= 44x44pt`), actions bar, WebView wrapper, and keyboard shortcuts bar; added reactive `gestureEnabled` via `shouldEnableTerminalSwipeBack(status)`; added disconnect confirmation on explicit `Close` while connected/connecting. |
| `apps/mobile/src/screens/files/RemoteFilesScreen.tsx` | Applied `useEffectiveSafeAreaInsets()` with asymmetric padding across header (`Close` button `>= 44x44pt`), content, and footer; extracted `RemoteFilesPromptDialog` inside `<ModalSafeAreaFrame>` + `KeyboardAvoidingView`; added reactive `gestureEnabled` via `shouldEnableRemoteFilesSwipeBack(busy, prompt !== null)`; added cancel confirmation on `Close` while a transfer is in progress. |
| `apps/mobile/src/screens/chat/components/SettingsSheet.tsx` | Wrapped in `<ModalSafeAreaFrame>` with inner `SheetBody` reading `useEffectiveSafeAreaInsets()`, applying asymmetric right/top/bottom safe-area padding, and adding an explicit accessible `>= 44x44pt` `Close` button (`accessibilityLabel="Close Settings"`) inside the safe-area header. |
| `apps/mobile/src/screens/devices/DevicesListScreen.tsx` | Bound organization name to native header title (`navigation.setOptions({ title: orgName ?? 'Devices' })`), removed duplicate top safe-area padding and header title to prevent double-padding, and applied asymmetric `left`/`right`/`bottom` insets. |
| `apps/mobile/src/screens/devices/DeviceDetailScreen.tsx` | Applied asymmetric `left`/`right`/`bottom` insets while letting the native stack header own the top safe area (zero double-padding). |
| `apps/mobile/src/screens/chat/HomeScreen.tsx` | Adopted `useEffectiveSafeAreaInsets()` with asymmetric `left`/`right` safe-area padding. |
| `apps/mobile/src/screens/chat/components/ChatHeader.tsx` | Adopted `useEffectiveSafeAreaInsets()` with asymmetric `left`/`right`/`top` safe-area padding and ensured header icon buttons meet `>= 44x44pt` touch targets. |
| `apps/mobile/src/screens/chat/components/ChangePasswordSheet.tsx` | Adopted `useEffectiveSafeAreaInsets()` with asymmetric safe-area insets. |
| `apps/mobile/src/screens/chat/components/SessionsSheet.tsx` | Adopted `useEffectiveSafeAreaInsets()` with asymmetric safe-area insets. |
| `apps/mobile/src/screens/search/SearchSheet.tsx` | Adopted `useEffectiveSafeAreaInsets()` with asymmetric safe-area insets. |
| `apps/mobile/src/screens/systems/SystemsScreen.tsx` | Adopted `useEffectiveSafeAreaInsets()` with asymmetric safe-area insets. |
| `apps/mobile/src/screens/tickets/TicketsScreen.tsx` | Adopted `useEffectiveSafeAreaInsets()` with asymmetric safe-area insets. |
| `apps/mobile/src/screens/time/TimesheetScreen.tsx` | Adopted `useEffectiveSafeAreaInsets()` with asymmetric safe-area insets. |
| `apps/mobile/src/screens/wisp/WispThreadScreen.tsx` | Adopted `useEffectiveSafeAreaInsets()` with asymmetric safe-area insets. |
| `apps/mobile/src/components/Toast.tsx` | Adopted `useEffectiveSafeAreaInsets()` with asymmetric horizontal and top safe-area insets. |
| `apps/mobile/app.json` | Bumped `expo.ios.buildNumber` from `"2"` to `"3"` (marketing version remains `"1.0.0"`). |
| `apps/mobile/.gitignore` | Added `!/ios/IOS_DUO_NAVIGATION_FIX_REPORT.md` so this report is tracked in Git alongside existing iOS audit reports. |

*(Native project files updated in local workspace to match `app.json`: `apps/mobile/ios/BreezeRMM/Info.plist` `CFBundleVersion=3`, `apps/mobile/ios/BreezeRMM.xcodeproj/project.pbxproj` `CURRENT_PROJECT_VERSION=3`. AI approval screens, App Attest, APNs, Associated Domains, server code, and endpoint agents were intentionally left untouched.)*

---

## Explanation of Implemented Fixes & Active Session Safety

### Reactive Corner-Adapted Safe Areas
- `useEffectiveSafeAreaInsets()` combines standard safe-area insets with native UIKit corner-adapted horizontal and vertical insets (`react-native-safe-area-context` `cornerAdaptation: 'horizontal'` / `'vertical'`), taking the component-wise maximum after finite non-negative sanitization.
- Zero hardcoded status-bar heights or device-specific offsets were added; all layouts react dynamically to `useWindowDimensions()` and live safe-area context changes during fold, unfold, rotation, and Stage Manager / Split View resizing.
- Screens with native stack headers (`DevicesListScreen`, `DeviceDetailScreen`) let `UINavigationBar` own top safe area and apply only `left`/`right`/`bottom` insets, preventing double safe-area padding.
- Modal sheets (`SettingsSheet`, `MonitorPickerModal`, `RemoteFilesPromptDialog`) render inside `<ModalSafeAreaFrame>` (`SafeAreaProvider`) with `KeyboardAvoidingView` so buttons remain reachable above the software keyboard.

### Native iOS Swipe-to-Go-Back & Active Remote Session Protection
- Standard push stacks (`HomeStack`, `SystemsStack`, `TicketsStack`, `TimeStack`, `AuthNavigator`) enforce native `presentation: 'card'` with `gestureEnabled: true`, preserving the native UIKit interactive pop transition and edge gesture without installing any custom global swipe gesture or disabling `GestureHandlerRootView`.
- **Remote Desktop (`RemoteDesktopScreen`):**
  - While `connected`, `connecting`, or `reconnecting`, `gestureEnabled` is dynamically set to `false` so edge touches cannot conflict with remote canvas/virtual-mouse gestures or silently tear down an active session; the explicit safe-area-positioned `End` button prompts a disconnect confirmation alert.
  - When `ended` or showing a failure card, `gestureEnabled` becomes `true`, restoring native swipe-to-go-back.
  - `beforeRemove` runs cleanup (`dismiss_requested` keyboard lifecycle, `releaseMouse()`, `releaseRemoteModifiers()`, `arbiter.suppressAndRelease()`, `remoteSessionController.disconnect()`) **only** when route removal actually commits — canceled interactive back gestures never tear down sessions.
  - `ensureSession` effect dependencies remain strictly `[device.id, device.name]`, preventing duplicate sessions or session recreation during fold/unfold/rotation layout changes.
  - `remoteDesktopWorkletSafety.test.ts` continues to pass with zero `scheduleOnRN` / `runOnJS` threading regressions.
- **Terminal (`TerminalScreen`):**
  - Native swipe-back is disabled while `connected`/`connecting` (with explicit safe-area `Close` confirmation) and re-enabled automatically once disconnected/idle/error.
- **File Browser (`RemoteFilesScreen`):**
  - Native swipe-back is **enabled during normal directory browsing** and disabled only while an active file transfer (`busy`) or modal rename/mkdir prompt is open, with explicit cancel confirmation on `Close` while busy.

---

## Automated Regression Results

Executed under pinned Node `v22.23.4` (`/Users/brejzek/Library/Developer/BMR/toolchains/node-v22.23.4-darwin-arm64/bin/node`):

| Check | Command | Result |
| --- | --- | --- |
| TypeScript check | `npm --prefix .. run typecheck` | **PASSED** (0 errors) |
| Full mobile Vitest suite | `npm --prefix .. run test` | **PASSED — 206/206 test files passed, 2,549 passed, 3 skipped (2,552 total)** in `1.83s` |
| New safe-area regression suite | `src/lib/safeAreaLayout.test.ts` | **6/6 passed** |
| New navigation gesture policy suite | `src/navigation/navigationGesturePolicy.test.ts` | **8/8 passed** |
| Existing remote & layout suites | `keyboardLayout.test.ts`, `adaptiveLayout.test.ts`, `remoteDesktopWorkletSafety.test.ts`, `homeStackNavigation.test.ts`, `virtualMouse.test.ts` | **All passed** |
| Release preflight | `BREEZE_MOBILE_ALLOW_NO_SENTRY=1 EXPO_PUBLIC_SENTRY_DSN= SENTRY_DISABLE_AUTO_UPLOAD=true npm --prefix .. run preflight` | **PASSED (`preflight: OK`)** |

---

## Simulator Verification Results & Screenshots

Built standalone Release Simulator binary (`/tmp/breeze-sim-release-dd/Build/Products/Release-iphonesimulator/BreezeRMM.app`, ad-hoc signed with entitlements, embedded Hermes v98 bytecode, embedded `WebRTC.framework`, zero Metro dependency) and verified launch and layout across four simulator configurations:

| Simulator Configuration | Display / Resolution | Screenshot (under `apps/mobile/ios/build/verification-screenshots/`) | Observed Result |
| --- | --- | --- | --- |
| iPhone Duo — Compact (outer display `--display=1`) | `1398 x 2034` | `duo-compact-1.0.0-3.png` | Launches cleanly without Metro or Keychain errors; content respects top status bar and curved outer corners with clean margins. |
| iPhone Duo — Expanded (inner display `--display=3`) | `2007 x 2853` | `duo-expanded-1.0.0-3.png` | Launches cleanly; expanded dual-pane aspect ratio renders cleanly within asymmetric corner safe areas without clipping or overlap. |
| iPhone 17 | `1206 x 2622` | `iphone17-1.0.0-3.png` | Launches cleanly; standard iPhone safe-area and App Lock/authentication framing intact. |
| iPad Pro 13-inch (M5) | `2064 x 2752` | `ipad-pro-13-1.0.0-3.png` | Launches cleanly; tablet adaptive layout and safe-area margins intact. |

### Simulator Limitations

- The iPhone Duo and iPad Pro 13-inch simulators did not hold an authenticated session (and no credentials were entered by the agent per policy); iPhone 17 simulator was gated behind biometric App Lock. Therefore, interactive post-login remote desktop, terminal, file browser, and mid-session fold/unfold gesture verification was **not** performed end-to-end in the simulator.
- Simulator results **do not** substitute for physical iPhone Duo hardware verification. Physical iPhone Duo interactive verification remains required (see checklist below).

---

## Signed Release `1.0.0 (3)`, Archive, IPA & Physical Device Verification

All three `1.0.0 (3)` outputs were built with pinned Node `v22.23.4`, Team `H6BG2XF96D`, Bundle ID `net.bmrsystems.breezermm`, and supported local Sentry opt-out (`BREEZE_MOBILE_ALLOW_NO_SENTRY=1`, `EXPO_PUBLIC_SENTRY_DSN=`, `SENTRY_DISABLE_AUTO_UPLOAD=true`). Nothing was uploaded to App Store Connect or TestFlight.

### Verification Summary

| Check | Direct-install Release `.app` | Local Archive `.xcarchive` | Store-signed IPA (local-only export) |
| --- | --- | --- | --- |
| Path | `/private/tmp/bmr-ios-confirmed-release-3/Build/Products/Release-iphoneos/BreezeRMM.app` | `build/distribution/BMRBreezeRMM-1.0.0-3.xcarchive` | `build/distribution/TestFlightInternal-1.0.0-3/BreezeRMM.ipa` |
| Version / Build | `1.0.0` / `3` | `1.0.0` / `3` | `1.0.0` / `3` |
| `codesign --verify --deep --strict` | **PASSED** | **PASSED** | **PASSED** |
| Application Identifier | `H6BG2XF96D.net.bmrsystems.breezermm` | `H6BG2XF96D.net.bmrsystems.breezermm` | `H6BG2XF96D.net.bmrsystems.breezermm` |
| Team Identifier | `H6BG2XF96D` | `H6BG2XF96D` | `H6BG2XF96D` |
| App Attest Environment | `production` | `production` | `production` |
| Custom Associated Domain | Present | Present | Present |
| APNs Environment | `development` | `development` | `production` |
| `get-task-allow` | `true` | `true` | `false` (`beta-reports-active=true`) |
| Provisioning Profile | `iOS Team Provisioning Profile: net.bmrsystems.breezermm` (exp `2027-12-09T03:53:59`, registered device included) | Same | `iOS Team Store Provisioning Profile: net.bmrsystems.breezermm` (exp `2027-09-24T02:58:20`) |
| Embedded `main.jsbundle` | **8,167,852 bytes**, Hermes bytecode v98 | **8,167,852 bytes**, Hermes bytecode v98 | **8,167,852 bytes**, Hermes bytecode v98 |
| `main.jsbundle` SHA-256 | `b62104ea5ff5725ec9519a7f9f9c19fc5c4b77854cd04d00d331318e6ee69552` | Identical | Identical |
| Embedded `WebRTC.framework` | `Frameworks/WebRTC.framework` | `Frameworks/WebRTC.framework` | `Frameworks/WebRTC.framework` |
| Device Families | `[1, 2]` (iPhone & iPad) | `[1, 2]` | `[1, 2]` |
| Verification JSON | `build/distribution/bmr-ios-signed-release-1.0.0-3-verification.json` | `build/distribution/bmr-ios-local-archive-1.0.0-3-verification.json` | `build/distribution/bmr-ios-store-ipa-1.0.0-3-verification.json` |

### IPA Checksums (`build/distribution/SHA256SUMS` — all verified `OK`)

| Release | IPA Path | Size (bytes) | SHA-256 |
| --- | --- | --- | --- |
| `1.0.0 (1)` (preserved) | `build/distribution/TestFlightInternal/BreezeRMM.ipa` | 20,158,276 | `0800c9c9d445b92d84204f0dfa2c8b9597df110e54df6e112d7e2a38a1b062fa` |
| `1.0.0 (2)` (preserved) | `build/distribution/TestFlightInternal-1.0.0-2/BreezeRMM.ipa` | 20,348,131 | `fdae6ad676b35940eb0c1397826bdab16a8fe9e8774f4ec20a13b102307d7bc9` |
| **`1.0.0 (3)` (current)** | **`build/distribution/TestFlightInternal-1.0.0-3/BreezeRMM.ipa`** | **20,352,413** | **`2cb074474c2f851b044ac7a40c0e36aa43f6efb41d183defcd74990c1943169e`** |

### Physical Device Install & Metro-Free Launch

- **Target device:** Bailey's iPhone (`iPhone19,4` — physical iPhone Duo, UDID `00008160-0001211C1A90000A`)
- **Install:** `xcrun devicectl device install app` succeeded (`/private/tmp/bmr-ios-release-1.0.0-3-install.json`).
- **Launch:** `xcrun devicectl device process launch` launched `net.bmrsystems.breezermm` (`/private/tmp/bmr-ios-release-1.0.0-3-launch.json`).
- **Metro independence:** Confirmed no listener on port `8081` (`NO_METRO_LISTENING`); `devicectl device info processes` confirmed `BreezeRMM` (`PID 41556`) remained running standalone using its embedded Hermes bundle.

---

## Remaining Physical iPhone Duo Verification Checklist

Because live authenticated UI interaction on physical iPhone Duo hardware cannot be driven automatically by `devicectl`, please perform the following hands-on verification pass on Bailey's iPhone (`1.0.0 (3)` already installed):

1. **Close & Back Button Safe-Area Placement (Bug 1):**
   - Inspect **Settings** sheet, **Remote Desktop** (connecting/toolbar/monitor picker/error card), **Terminal** (`Close` button), **File Browser** (`Close` button & rename/mkdir modal), **Device Details**, **Devices list**, and **Home/Chat header** in:
     - iPhone Duo **compact** (folded) portrait & landscape
     - iPhone Duo **expanded** (unfolded) portrait & landscape
     - Mid-session **fold -> unfold** and **unfold -> fold** transitions
   - Confirm no close/back button or floating toolbar overlaps the system clock, signal indicators, or rounded display corners, and all buttons have comfortable touch targets (`>= 44x44pt`) even with the software keyboard visible.
2. **Native iOS Swipe-to-Go-Back (Bug 2):**
   - Swipe inward from the left edge to verify native interactive pop animation (including canceling a half-completed swipe without state corruption) on:
     - **Customer / Organization -> Devices list -> Device Details**
     - **Home -> Wisp Thread / Device Details**
     - **File Browser** (during normal browsing)
     - **Terminal** (after disconnecting)
     - **Remote Desktop** (on ended / failure screen)
   - Confirm **Settings** sheet dismisses cleanly via both its safe-area `Close` button and modal gesture.
3. **Active Remote Session Protection & Existing Remote Functionality:**
   - Confirm active **Remote Desktop** (`connected`/`reconnecting`) and active **Terminal** (`connected`) do **not** silently disconnect on accidental edge swipes, and tapping explicit `End` / `Close` displays the disconnect confirmation alert.
   - Verify no duplicate session is created during fold/unfold or rotation.
   - Smoke-test existing remote capabilities: WebRTC video, virtual trackpad, direct touch, pinch-to-zoom, two-finger pan, floating virtual mouse (L/R/M click, scroll wheel, drag lock), native keyboard & accessory toolbar, clipboard, interactive terminal commands/shortcuts, and file browser transfer + cancel confirmation.

---

## Known Limitations

- **Hardware attestation & critical AI approvals:** Intentionally untouched and deferred to the low-priority backlog per project scope.
- **Simulator coverage gap:** Authenticated remote sessions, mid-session physical hinge folding/unfolding, and physical touch-edge arbitration cannot be fully exercised on unauthenticated simulators and require the physical iPhone Duo verification checklist above.
- **No App Store Connect / TestFlight upload:** Per instructions, `TestFlightInternal-1.0.0-3/BreezeRMM.ipa` is a local-only export awaiting explicit user approval before any upload.
