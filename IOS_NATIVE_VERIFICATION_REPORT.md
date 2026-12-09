# iOS Native Verification Report

Updated: 2026-12-07 (macOS simulator verification)

## Scope

Simulator-only verification supersedes the earlier physical-device gate. No physical device, Developer Mode or distribution profile is required. Physical-device acceptance is deferred. No production infrastructure, endpoint agents, upstream repository, authentication or security enforcement modified.

## Environment and dependencies

| Check | Actual result |
|---|---|
| macOS / Xcode | 27.2.1 (26B131) / 27.2 (27B52) |
| Node | Installed 22.23.4 with isolated `n` version manager under `/private/tmp/breeze-ios-tools/node`; global Node 26.7.0 unchanged |
| pnpm | Installed 10.34.5 under `/private/tmp/breeze-ios-tools/manager` |
| CocoaPods | 1.17.0 successfully installed native dependencies |
| Dependencies | `pnpm --filter breeze-mobile... install --frozen-lockfile --store-dir /private/tmp/breeze-ios-tools/pnpm-store` passed |
| Lockfile | Phase 1 SHA-256 remains `f8b3a4974817e1dd7db5d937c97dd5d6128891f6bcc21f11a40557e98715f88a` |

Use this PATH for commands in this session:

```sh
export PATH=/private/tmp/breeze-ios-tools/node/bin:/private/tmp/breeze-ios-tools/manager/node_modules/.bin:$PATH
```

Temporary tooling is not a permanent shell installation. npm's default cache was sandbox-inaccessible; isolated cache used instead. Repository dependency lifecycle policy was preserved; Sentry CLI install scripts remain blocked by existing pnpm allowlist.

Expo SDK 57.0.34 dependency check reported ten version mismatches (AsyncStorage, Sentry, React, Gesture Handler, Reanimated, Safe Area Context, Screens, SVG, Worklets and React types). No versions or lockfile were changed to satisfy recommendations. Actual native build below passed with React Native 0.86.3 and current dependencies.

## Simulator inventory

CoreSimulator works outside the command sandbox. The initial sandbox failure was not missing runtimes. Installed iOS runtimes: 26.5, 27.0, 27.2, plus dedicated iOS 27.2 iPhone Duo runtime. Available models include standard iPhone 17, iPhone 18 Pro/Pro Max, iPhone 17e/Air, iPad mini, iPad Air and iPad Pro. No runtime download needed.

Active standard device: iPhone 17 / iOS 27.2, UUID `4DEA9B5E-D930-4BCC-BE5D-C5BD59D47BC3` (already booted). Duo tooling availability alone does not demonstrate physical fold/unfold compatibility.

## Phase 1 — feature/ios-remote-desktop at 76af99ea6

| Verification | Actual result |
|---|---|
| TypeScript | Passed, zero errors |
| Vitest | 182 files passed; 2,404 tests passed, 3 pre-existing skips |
| Expo generation | `expo prebuild --platform ios --no-install` passed |
| CocoaPods | Passed: 117 Podfile dependencies, 124 total pods |
| Native WebRTC | react-native-webrtc 155.0.2 and JitsiWebRTC 155.0.1 resolved; native compile/link passed |
| BreezeAttestation | Swift simulator compilation passed; App Attest entitlement retained |
| Initial unsigned Debug build | BUILD SUCCEEDED, but runtime SecureStore Keychain access failed with missing entitlement; server selection could not render |
| Ad hoc signed Debug build | BUILD SUCCEEDED using `CODE_SIGN_IDENTITY=- CODE_SIGNING_ALLOWED=YES`; no distribution provisioning required |
| Install and launch | `simctl install` and `simctl launch` succeeded, signed app PID 61488 |
| UI | Signed app renders Choose your server; initial secure-storage error resolved |

Native workspace: `apps/mobile/ios/BreezeRMM.xcworkspace`. Xcode MCP BuildProject was attempted but remained bound to the empty Files workspace and could not locate a build log; direct xcodebuild fallback used. DerivedData: `/private/tmp/breeze-ios-tools/DerivedData`.

Reproducible build:

```sh
cd apps/mobile/ios
EXPO_PUBLIC_API_URL=https://breezermm.bmrsystems.net xcodebuild \
  -workspace BreezeRMM.xcworkspace -scheme BreezeRMM -configuration Debug \
  -sdk iphonesimulator -destination 'id=4DEA9B5E-D930-4BCC-BE5D-C5BD59D47BC3' \
  -derivedDataPath /private/tmp/breeze-ios-tools/DerivedData \
  CODE_SIGN_IDENTITY=- CODE_SIGNING_ALLOWED=YES build
```

Do not use CODE_SIGNING_ALLOWED=NO for runtime testing: secure Keychain access failed in that build. Xcode's simulated entitlements include application-identifier, Associated Domains and production App Attest environment. This does not establish hardware attestation support. Expo generation removed tracked ios/ci_scripts/ci_post_clone.sh; restored exact HEAD contents and executable mode. No source fix was necessary for native compilation.

Logs: `/private/tmp/breeze-ios-tools/phase1-tests.log`, `phase1-pods.log`, `phase1-build.log`, `phase1-signed-build.log`, `metro.log`.

## Server connectivity and authentication

Live Mac HTTPS request to the requested server `/health`: HTTP 200, status ok, version and binariesVersion 0.131.0. This is not authenticated app connectivity or media acceptance.

Source review: ordinary login/MFA and native install binding do not require App Attest. RootNavigator performs approver registration after authentication without blocking main UI. Native attestation availability checks DCAppAttestService.isSupported and hardware/biometric readiness; genuine App Attest/Secure Enclave assurance cannot be claimed on Simulator. Existing unsupported/legacy handling remains unchanged. No mock login, fake signature or production enforcement bypass added.

Live login/MFA, inventory, details, session creation, signaling, live H.264, selected TURN relay and operator-ended termination: pending authentication in Simulator. No credentials entered or auth attempts fabricated.

## Remaining work

Phase 1 portrait/landscape login screenshots captured; software keyboard remained hidden under Simulator hardware-keyboard mode, so keyboard avoidance is not verified. Phase 2 and Phase 3 compilation and launch passed below. Multi-model layout capture is complete below; remote toolbar controls remain unverified without an authenticated remote session. Mocked protocol unit tests above are distinct from live WebRTC media tests; no runtime mock environment added.

Physical device requirements remain: genuine App Attest/SE assurance, provisioning/Associated Domains validation, hardware H.264 decoding/performance, cellular TURN and Wi-Fi/cellular handoff, background privacy/termination, and real iPhone/iPad/fold transitions.

Metro is running on localhost:8081 for simulator launch, process session 68456. No commit or push made; development branch checkpoints preserved.

## Progressive branch verification

| Phase | Branch checkpoint | TypeScript | Automated tests | Native and launch |
|---|---|---|---|---|
| 1 | feature/ios-remote-desktop, 76af99ea6 | Pass | 182 files; 2,404 passed, 3 skipped | Ad hoc simulator build/install/launch pass |
| 2 | feature/ios-remote-input, 1e9b2838e | Pass | 189 files; 2,428 passed, 3 skipped | Ad hoc simulator build/install/launch pass, PID 67586 |
| 3 | feature/ios-remote-reliability, 4b67102c4 | Pass | 192 files; 2,439 passed, 3 skipped | Ad hoc simulator build/install/launch pass, PID 70159 |

No branch commits rewritten or build fixes cherry-picked: native compilation required no source changes. Phase 2 lockfile is identical to Phase 1. Phase 3 frozen install added only its existing locked expo-clipboard dependency; branch lockfile SHA-256 is `4a255de11d91364cc93072f346f6b0a0087afe2362c7c3168b067b51fd50571d`, unchanged from origin/feature/ios-remote-reliability. Phase 3 pod install: 118 Podfile dependencies, 125 total pods including ExpoClipboard 57.0.2.

During branch hot reload, Phase 2's older installed binary temporarily reported missing ExpoClipboard. Reinstalling Phase 3's rebuilt binary resolved it; signed Phase 3 login renders correctly. WebRTCModule native symbols are present in the built debug dylib and RTCMTLVideoView is linked from its framework. This is linking evidence, not proof of decoding live H.264.

Automated mocked/injected coverage passed for trackpad/direct-touch gestures, keyboard sequencing, monitor switching, viewport/zoom math, clipboard policy/chunking, reconnect budgets/terminal revocation, same-session reconnection and quality management. These are Node/Vitest protocol tests, not native gesture or live endpoint acceptance. No simulator-only runtime mock environment was needed for app launch or added.

Additional live read-only Mac checks: inventory API without credentials returned HTTP 401 with missing/invalid authorization header. AASA returned HTTP 200 and webcredentials app ID `D8W6N2JYMA.com.breeze.rmm`. The generated simulator entitlement retains only hosted Associated Domains; custom-domain credential association was not configured or verified. No AASA or server changes made.

### Captured screenshots

- [Phase 1 iPhone portrait login](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/phase1-iphone-portrait.png)
- [Phase 1 iPhone landscape login, scrolled](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/phase1-iphone-landscape.png)

Artifacts are local development evidence, not committed source. Logs for later phases use `phase2-tests.log`, `phase2-build.log`, `phase3-tests.log`, `phase3-pods.log`, `phase3-build.log` in the same tools directory.

## Final simulator layout results (Phase 3 binary)

| Model | Native UI observed | Result / limits |
|---|---|---|
| Standard iPhone 17 | Login 402×874; Phase 1 also 874×402 landscape | Renders; self-hosted selection persisted through Keychain |
| iPhone 18 Pro | Server selection 402×874 / 874×402 | Portrait/landscape render and scroll |
| iPhone 18 Pro Max | Server selection 440×956 / 956×440 | Portrait/landscape render and scroll |
| iPad mini (A20 Pro) | Login 756×1158 / 1158×756 | Centered form; software keyboard verified; portrait controls above keyboard; landscape email visible and dismissal restores form |
| iPad Air 11-inch (M4) | Login 820×1180 / 1180×820 | Centered responsive maxWidth, no observed overlap |
| iPad Pro 11-inch (M5) | Server selection 834×1210 / 1210×834 | Portrait/landscape render, no observed overlap |
| iPhone Duo | Login compact 466×678, app content approximately 382 wide | Compact layout scrolls; respects right-side system area; expanded transition NOT verified |

No confirmed source layout defect was found in these captured screens. These results cover server selection/login only, not inventory, remote video, floating toolbar positioning during a session, or every app screen. A possible Duo title-clipping observation was withdrawn after screenshot review; the title is visible and the compact footer requires scrolling.

Duo orientation attempt left screenshot/window dimensions unchanged. Its primary display enumerated 1398×2034 at scale 3 with an alternate 2007×2853 display; forcing the latter geometry on primary failed with POSIX code 22 (no compatible mode). iPad Pro arbitrary 1080×1600 at scale 2 likewise failed with code 22. Pro resize-grabber interaction opened app switcher rather than producing a scene resize. Dynamic scene resizing and native compact/expanded Duo transitions therefore remain **NOT VERIFIED**. Passing viewport/classification unit tests simulate compact/expanded transitions, but do not prove native folding or Stage Manager behavior.

### Saved runtime evidence

Screenshots and build logs were copied into gitignored `internal/ios-native-verification/` so evidence survives temporary-directory cleanup. They are local artifacts, not committed images/logs.

- [Current iPhone 17 login](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/standard-portrait.png)
- [Pro portrait](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/pro-portrait.png) / [landscape](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/pro-landscape.png)
- [Pro Max portrait](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/promax-portrait.png) / [landscape](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/promax-landscape.png)
- [iPad mini login](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/mini-portrait.png) / [software keyboard](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/mini-keyboard.png) / [landscape keyboard](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/mini-landscape-keyboard.png)
- [iPad Air portrait](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/air-portrait.png) / [landscape](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/air-landscape.png)
- [iPad Pro portrait](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/ipadpro-portrait.png) / [landscape](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/ipadpro-landscape.png)
- [Duo compact login](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/duo-portrait.png). The separate duo-landscape.png is evidence of an unsuccessful orientation attempt, not a successful expanded/landscape test.

### Remaining acceptance and handoff

- User login/MFA directly in Simulator is still needed. No passwords or MFA codes collected, no credential-based login attempted. Lack of credentials, rather than an observed App Attest rejection, currently prevents authenticated verification.
- Inventory/details, session creation/signaling, live H.264 rendering, selected direct/relay path and clean server-recorded termination remain NOT RUN. Native controls, monitor switching, clipboard exchange and quality/reconnect behavior against a live endpoint remain NOT RUN; only the automated injected tests passed.
- Genuine hardware attestation, real cellular networking, hardware decoder performance, physical-device background behavior and real fold transitions remain deferred as requested.
- No runtime mock environment was added. Actual server probes were live Mac HTTPS requests; protocol tests used mocks. No claim of mocked media being live video.
- All interaction sessions closed; extra simulators booted for this pass shut down. Original iPhone 17 remains booted with signed Phase 3 app launched (PID 70159 at launch). Metro localhost:8081 remains running intentionally for continued Simulator use.
- Standalone Simulator.app could not be opened by application name or its conventional bundle path from this tool environment; successful UI verification used Xcode's device-interaction tools and simctl.
- Current branch: feature/ios-remote-reliability at 4b67102c4. Original phase checkpoints unchanged. No app/lockfile diff, commit, push, production or endpoint changes. Only the verification report is added to tracked files; native generated output and internal evidence remain ignored.
- Historical physical devicectl initialization timeout from the earlier pass is superseded as a gate; no physical-device discovery was used for this simulator pass.

## Pinch-to-zoom Worklets crash fix & live remote desktop verification

### Root cause & changes

- `RemoteDesktopScreen.tsx` previously passed locally defined inline arrow functions directly into Reanimated `runOnJS(...)` inside RNGH gesture worklets (including pinch-to-zoom around line 403), crashing at runtime under `react-native-worklets 0.13.1` + `react-native-reanimated 4.7.1` + `react-native-gesture-handler 2.33.1` with: `Exception in HostFunction: [Worklets] Locally defined function passed to scheduleOnRN`.
- Extracted gesture composition into `apps/mobile/src/screens/remote/useRemoteDesktopGestures.ts`:
  - All RN-runtime callbacks (`commitTransform`, `tap`, `rightTap`, `longPress`, `panStart`, `panUpdate`, `panEnd`, `pinchStart`, `pinchEnd`, plus dedicated trackpad dock handlers) are defined on the RN runtime with `useCallback` and invoked from UI worklets via `scheduleOnRN` with only serializable primitive arguments.
  - High-frequency pinch-to-zoom (`applyPinchGesture`) and direct-mode zoomed viewport panning (`clampTransform`) execute on the UI thread via Reanimated shared values (`scaleSv`, `txSv`, `tySv`, `keyboardShiftYSv`), with `viewportMath.ts` worklet helpers annotated with `'worklet'`.
  - Kept keyboard vertical shift in a dedicated `keyboardShiftYSv` shared value so remote cursor updates never clobber an active pinch/pan and edge auto-pan never double-applies keyboard offsets.
  - Updated `animatedCursorStyle` to read shared values (`cursorXSv`, `cursorYSv`, `viewportWidthSv`, `viewportHeightSv`, `remoteWidthSv`, `remoteHeightSv`, `scaleSv`, `txSv`, `tySv`, `keyboardShiftYSv`) exclusively on the UI thread.
  - Decoupled `remoteSessionController.ensureSession` from layout `tier` changes so orientation/adaptive layout transitions do not recreate the WebRTC session.
  - Hardened `GestureArbiter` to release held left-button drag state when transitioning to 2-finger pan/scroll or pinch, and fixed `FloatingToolbar` drag origin accumulation via `useMemo` + refs.
- Added automated regression tests in `apps/mobile/src/screens/remote/remoteDesktopWorkletSafety.test.ts`, `apps/mobile/src/services/remote/viewportMath.test.ts`, and `apps/mobile/src/services/remote/gestureArbiter.test.ts` (TypeScript `tsc --noEmit` zero errors; Vitest: 193 test files, 2,454 passed, 3 pre-existing skips).

### Live Simulator verification (iPhone 17 / iOS 27.2, live WebRTC session to `DESKTOP-AUE99BT`)

Verified via fresh Metro JS reload (no native rebuild, no dependency upgrades, no server/agent changes):

| Scenario | Result |
|---|---|
| Trackpad mode pinch-to-zoom IN (`1.0x` -> `3.5x` -> `5.0x` clamp) | Passed; smooth UI transform, `5.0x` clamp enforced, zero exceptions |
| Pinch-to-zoom OUT (`2.2x` -> `1.0x`) & zoom reset pill (`5.0x` -> `1.0x`) | Passed; returns cleanly to `1.0x` and restores cursor alignment |
| Off-center pinch with moving focal point & asymmetric finger release | Passed; focal pixel anchored, no unintended remote click, zero exceptions |
| Trackpad zoomed 1-finger move, 2-finger scroll, double tap, long press | Passed; cursor moved cleanly while zoomed (`2.2x`), zero exceptions |
| Direct Touch mode zoomed pan, tap, long press, focal pinch (`2.2x` -> `5.0x`) | Passed; tap at `(200, 480)` anchored cursor at `{199.3, 479.0}` after zooming to `5.0x` |
| Drag Lock ON + 1-finger drag + 2-finger pan + pinch out (`5.0x` -> `2.4x`) | Passed; held drag released cleanly, zero exceptions |
| Floating toolbar drag repositioning | Passed; dragged cleanly from `y=80` to `y=216.3` |
| Orientation transitions (`Portrait` -> `Landscape Left` -> `Portrait`) & `Pad Dock` | Passed; `2.4x` zoom preserved, `Drag` auto-released, `Pad Dock` gesture verified, single `RTCPeerConnection` (`createOffer` count = 1, `DIRECT` stream uninterrupted) |

### Remaining native verification requirements

- Multi-monitor switching against a live multi-display host (tested endpoint `DESKTOP-AUE99BT` had a single monitor).
- Physical iPhone / iPad hardware validation (real multi-touch ergonomics, haptic motor feedback, hardware H.264 decoder throughput, cellular/Wi-Fi handoff, App Attest).
- Native iPhone Duo compact <-> expanded fold transition and iPad Split View / Stage Manager live dynamic scene resize during an active remote desktop session (simulator display mode changes returned POSIX code 22).
- Authenticated live remote desktop session on iPad and iPhone Duo simulators (only iPhone 17 had an authenticated Keychain session; no auth bypasses or fabricated logins were used).

## iOS Remote Keyboard Fixes & Live Simulator Acceptance

### Root causes & changes

- **Pure geometry, safe-area & lifecycle state machine** (`apps/mobile/src/services/remote/keyboardLayout.ts`):
  - Added `computeKeyboardFrameLayout` using actual keyboard frame intersection (`endCoordinates`), window dimensions, and safe-area insets to place the accessory bar flush above the docked native software keyboard (`safeAreaPaddingBottom: 0` when docked to eliminate double home-indicator padding; `insets.bottom` when hidden, floating, undocked, or under hardware-keyboard mode).
  - Added `resolveEffectiveSafeAreaInsets` to normalize stale portrait safe-area insets during iOS Fabric phone landscape transitions (`top >= 44`, `left === 0`, `right === 0` in `< 500pt`-tall landscape windows -> `left/right = top`, `bottom <= 21`), ensuring neither the floating toolbar nor the keyboard accessory bar overlaps the Dynamic Island in landscape while leaving iPad and non-notched devices unaffected.
  - Added floating and undocked iPad keyboard detection (`dockMode: 'floating' | 'undocked'`) so the accessory bar anchors cleanly above the bottom safe area instead of floating mid-screen.
  - Added `reduceKeyboardLifecycle` to synchronize `keyboardOpen`, `TextInput` focus, and native `keyboardWillShow`/`DidShow`/`WillChangeFrame`/`DidChangeFrame`/`WillHide`/`DidHide` + `onBlur` events, eliminating the double-tap reopen bug, preserving hardware-keyboard sessions, surviving iOS rotation `willHide -> willShow` transitions, and releasing held modifiers + wiping the hidden input buffer on dismiss/blur/background.
  - Added `diffTextInput` (Unicode code-point longest-common-prefix diffing) and `mapHardwareKeyPressToSpecialKey` (`Escape`, `Tab`, `Delete`, `Arrow*`) to replace the fragile React 19 sentinel-space controlled `TextInput` pattern that caused duplicated/dropped characters.
- **Fabric-safe native keyboard activation & compact accessory toolbar** (`apps/mobile/src/screens/remote/KeyboardAccessoryBar.tsx`, `apps/mobile/src/screens/remote/FloatingToolbar.tsx`):
  - Replaced the zero-sized/off-screen hidden `TextInput` with a permanently mounted Fabric-safe capture `TextInput` (`opacity: 0.01`, `top: 8, left: 8, width: 32, height: 24, zIndex: -1`, `editable`, `caretHidden`, `contextMenuHidden`, `showSoftInputOnFocus`, `submitBehavior="submit"`, `autoCorrect={false}`, `autoCapitalize="none"`, `autoComplete="off"`, `spellCheck={false}`, `textContentType="none"`, `importantForAutofill="no"`, uncontrolled buffer wiped on blur/dismiss/unmount).
  - Exposed imperative `KeyboardAccessoryBarHandle` (`focus`, `blur`, `clear`) so `Show keyboard` / `Hide keyboard` invokes `.focus()` synchronously inside `onPress` for reliable single-tap activation under React Native Fabric.
  - Positioned the accessory bar via an absolutely positioned Reanimated `Animated.View` driven by `keyboardOffsetSv` (`withTiming` synced to native keyboard animation duration), never squishing the video viewport container in flex flow.
  - Built a compact horizontally scrollable strip (`keyboardShouldPersistTaps="always"`) with `Ctrl`, `Alt`, `Shift`, `Win` (distinct off, latched `•`, and locked `🔒` + border states), `Esc`, `Tab`, `Del`, arrow keys (`↑ ↓ ← →`), `Fn` (`F1–F12`, `Ctrl+Alt+Del`, `Lock PC`, `Release Stuck Keys` drawer), `CAD`, `Release`, and a pinned right-side `Hide` button.
- **Modifier protocol & screen wiring** (`apps/mobile/src/services/remote/keyboardProtocol.ts`, `apps/mobile/src/screens/remote/RemoteDesktopScreen.tsx`):
  - Fixed `sendSoftwareText` so any active sticky modifier (including accessory-bar latched/locked `Shift`) routes through `key_press` synthesis with active modifiers merged.
  - Wired `keyboardWillShow`/`DidShow`/`WillChangeFrame`/`DidChangeFrame`/`WillHide`/`DidHide`, Reanimated `keyboardOffsetSv`/`keyboardShiftYSv` animations, `activeCursor` keyboard avoidance, `effectiveToolbarInsets` clamping above the keyboard, `AppState` background cleanup, and disconnect cleanup without touching WebRTC session ownership or UI-thread gesture worklets.
- **Regression tests**:
  - Added `apps/mobile/src/services/remote/keyboardLayout.test.ts` and expanded `apps/mobile/src/services/remote/keyboardProtocol.test.ts` and `apps/mobile/src/screens/remote/remoteDesktopWorkletSafety.test.ts`.
  - Final checks: `pnpm --dir apps/mobile typecheck` passed (zero errors); Vitest: **194 test files passed, 2,472 tests passed, 3 pre-existing skips**.

### Live Simulator acceptance (iPhone 17 / iOS 27.2 against `DESKTOP-AUE99BT`, Notepad)

Verified via fresh Metro JS reload (no native rebuild, no dependency upgrades, no server/agent/auth modifications). Simulated hardware keyboard was disconnected via `com.apple.keyboard.preferences` (`AutomaticMinimizationEnabled = false`, `HardwareKeyboardLastSeen = false`, `killall kbd`).

| Scenario | Actual observed result |
|---|---|
| Single-tap `Show keyboard` (portrait & landscape) | Passed; native iOS software keyboard presented immediately on first tap (`TextField` `Keyboard Focused`, toggle synced to `Hide keyboard, Selected`) |
| Portrait accessory positioning & bottom safe area | Passed; accessory bar at `y=531..569` flush above native keyboard (`y=590..816`, top chrome `573`), zero double safe-area padding; under hardware-keyboard mode bar sat at `y=798..836` with `34pt` home-indicator clearance |
| Landscape accessory & toolbar Dynamic Island gutters | Passed; in `874×402` landscape, `Ctrl` aligned at `x=70..115` and pinned `Hide` at `x=754..804` (`y=180..218`) flush above landscape keyboard (`x=75..799, y=222..399`), clearing the Dynamic Island (`x=14..51`) with floating toolbar clamped above (`y=13..113`) |
| Remote Notepad launch & typing (`DESKTOP-AUE99BT`) | Passed; `Ctrl+Esc` opened Windows 11 Start Menu, typed `notep` + `Return` to launch Notepad, verified latched accessory `Shift` + `h` -> `H`, lowercase `i`, `z` + `Backspace`, numbers & symbols `12@!`, `Tab`, `Return`, `Ctrl+A`, `Ctrl+C`, `→`, `Ctrl+V`, forward `Del`, and `Alt+F4` cleanup; Retina Vision OCR confirmed exact `Hi12@!` in Notepad with zero duplicated or missing characters |
| Accessory controls & `F1–F12` drawer without dismissing keyboard | Passed; tapping `Ctrl`, `Alt`, `Shift` (latched & double-tap locked `Shift modifier, locked on`), `Win`, `Tab`, arrows, and `Fn` (`F1–F12`, `Ctrl+Alt+Del`, `Lock PC`, `Release Stuck Keys`) kept native keyboard open and `TextField` focused |
| Keyboard dismissal, modifier safety & single-tap reopen | Passed; pinned `Hide` dismissed native keyboard, restored full remote viewport, wiped `TextField` buffer, safely released locked `Shift` (`Shift modifier, off` on reopen), and single-tap `Show keyboard` reopened native keyboard immediately (zero double-tap bug) |
| Concurrent gestures with keyboard open & WebRTC stability | Passed; pinch-to-zoom (`2.2x`), zoomed panning, direct touch, and floating toolbar collapse/expand worked while software keyboard remained open; Metro log showed single `RTCPeerConnection` (`rn-webrtc:pc:DEBUG 0 ctor`) across the full session with zero runtime exceptions and zero WebRTC reconnections |
| Additional simulators (iPad mini A20 Pro, iPhone Duo) | Captured native software keyboard screenshots on unauthenticated sign-in screens: `iPad mini (A20 Pro)` (`756×1158`, keyboard `{{0, 873}, {756, 282}}`) and `iPhone Duo` compact (`--display=1`, `466×678`, keyboard `{{0, 418}, {466, 245}}`). Expanded Duo fold transition remains **NOT VERIFIED** (`simctl` exposes no fold-transition command; forcing `--display=3` failed with POSIX code 22) |

### Saved keyboard verification screenshots (local, gitignored)

- [iPhone 17 portrait remote desktop + keyboard open](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/iphone17-portrait-keyboard-open.png)
- [iPhone 17 landscape remote desktop + keyboard open](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/iphone17-landscape-keyboard-open.png)
- [iPad mini (A20 Pro) software keyboard open (sign-in screen)](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/ipad-mini-keyboard-open.png)
- [iPhone Duo compact software keyboard open (sign-in screen)](/Users/brejzek/Developer/breezermm/breezermm/internal/ios-native-verification/screenshots/duo-compact-keyboard-open.png)

