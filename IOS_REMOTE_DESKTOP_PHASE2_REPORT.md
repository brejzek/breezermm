# iOS Remote Desktop Phase 2 Report (Interactive Input & Adaptive Layouts)

**Branch:** `feature/ios-remote-input` (branched from `feature/ios-remote-desktop` at `76af99ea6`)  
**Remote:** `origin` (`https://github.com/brejzek/breezermm.git`) — `upstream` (`LanternOps/breeze.git`) untouched  
**Target Server:** `https://breezermm.bmrsystems.net` (Breeze `v0.131.0`)  
**Host Environment:** Windows 11 — **macOS, Xcode, CocoaPods, iOS Simulator, and physical iOS/iPadOS hardware unavailable on this host**

---

## 1. Completed Features

- **Phase 2A (Phase 1 Code Review & Hardening):**
  - Propagated `AbortSignal` into `exchangeDesktopConnectCode`, `fetchViewerIceServers`, `postViewerOffer`, and `pollViewerSession` so mid-auth/mid-signaling cancellation aborts immediately.
  - Added Viewer JWT expiration watchdog (`expiresInSeconds * 1000` → clean session end).
  - Decoupled WebRTC session ownership into `RemoteSessionController` outside React component mount lifecycles so fold/unfold, orientation, and Split View resizes never destroy or recreate the `RTCPeerConnection`.
- **Phase 2B (Reliable Input Protocol):**
  - Implemented `InputSequencer`, `createInputCapabilitiesGate`, `ReliableInputRouter` (`input` lossy + `input-r` reliable/ordered, `256 KiB` backpressure cap dropping presses while always delivering `key_up`/`mouse_up`/`input_reset`), `MouseMoveThrottler` (`16ms` coalescing, `512 KiB` lossy cap), `HeldInputTracker`, `GeometryHold`, and `ViewportTransitionHold`.
- **Phase 2C & 2D (Coordinate Mapping, Trackpad & Direct Touch):**
  - Implemented `viewportMath.ts` (letterbox rect, letterbox click rejection, `1×–5×` pinch zoom, clamped pan, resize center preservation, keyboard pan offset, edge auto-pan).
  - Implemented `pointerAcceleration.ts` and deterministic `GestureArbiter` supporting Virtual Trackpad (move, tap, double-tap, 2-finger right-click, 2-finger scroll, double-tap-and-hold drag, drag-lock, sensitivity, haptics) and Direct Touch (tap-to-click, long-press right-click, drag, pinch-zoom, pan).
- **Phase 2E (Keyboard & Special Keys):**
  - Implemented `ModifierStateMap` (`off` → `latched` → `locked`), `keyboardProtocol.ts` (`type_text` 2000-unit UTF-16 chunking + `key_press` fallback, Esc/Tab/Del/Arrows/F1–F12, Windows `send_sas` / `lock_workstation`, `release_held_input`), and `KeyboardAccessoryBar.tsx` with `autoCorrect={false}` / `autoComplete="off"` / `spellCheck={false}` / `textContentType="none"`.
- **Phase 2F & 2G (Viewer Interface & Multi-Monitor):**
  - Implemented collapsible, safe-area-clamped `FloatingToolbar.tsx` (light/dark aware, `>=44pt` touch targets), `MonitorPickerModal.tsx` (`list_monitors`, `switch_monitor`, `monitor_switched`, `request_keyframe` without `previewFeatures` dependency), remote cursor overlay, and optional dedicated trackpad dock on expanded/tablet layouts.
- **Phase 2H (Adaptive Apple Device & iPhone Duo Support):**
  - Implemented geometry-driven `adaptiveLayout.ts` (`compact`, `expanded`, `tablet`) using `useWindowDimensions` and `useSafeAreaInsets` rather than hardcoded device model checks, plus responsive `maxWidth` centering on `DeviceDetailScreen.tsx` and `LoginScreen.tsx`.

---

## 2. Files Added and Modified

### Added (`apps/mobile/src/`)
- `services/remote/inputSequencer.ts` & `inputSequencer.test.ts`
- `services/remote/inputCapabilities.ts`
- `services/remote/reliableInput.ts`
- `services/remote/geometryHold.ts`
- `services/remote/mouseMoveThrottler.ts`
- `services/remote/heldInputTracker.ts`
- `services/remote/monitorManager.ts` & `monitorManager.test.ts`
- `services/remote/remoteSessionController.ts` & `remoteSessionController.test.ts`
- `services/remote/viewportMath.ts` & `viewportMath.test.ts`
- `services/remote/pointerAcceleration.ts`
- `services/remote/gestureArbiter.ts` & `gestureArbiter.test.ts`
- `services/remote/modifierState.ts`
- `services/remote/keyboardProtocol.ts` & `keyboardProtocol.test.ts`
- `lib/adaptiveLayout.ts` & `adaptiveLayout.test.ts`
- `screens/remote/FloatingToolbar.tsx`
- `screens/remote/KeyboardAccessoryBar.tsx`
- `screens/remote/MonitorPickerModal.tsx`

### Modified
- `apps/mobile/src/services/remote/desktopApi.ts` — Added `AbortSignal` propagation.
- `apps/mobile/src/services/remote/webrtcSession.ts` & `webrtcSession.test.ts` — Integrated reliable input, `input-r`, `cursor` channel, monitor manager, JWT expiry, and lifecycle release guards.
- `apps/mobile/src/screens/remote/RemoteDesktopScreen.tsx` — Integrated gestures, zoom/pan, HUD, keyboard bar, monitor picker, adaptive resize handling, and session controller.
- `apps/mobile/src/screens/devices/DeviceDetailScreen.tsx` & `apps/mobile/src/screens/auth/LoginScreen.tsx` — Added responsive `maxWidth` centering for expanded/tablet windows.
- `IOS_MACBOOK_BUILD_GUIDE.md` & `IOS_REMOTE_DESKTOP_PHASE2_REPORT.md`

---

## 3. Architecture Decisions & Protocol Compatibility

- **Authoritative Protocol Parity:** All wire formats match `apps/viewer/src/lib/` and `agent/internal/remote/desktop/` without modifying the server or endpoint agent:
  - `input` (`ordered: true, maxRetransmits: 0`) carries `mouse_move` (with `after` seq) and legacy fallback.
  - `input-r` (`ordered: true`) carries sequenced discrete pointer/key events and `input_reset` once `input_capabilities` confirms `reliableInput: true`.
  - `control` (`ordered: true`) carries `input_capabilities`, `type_text`, `send_sas`, `lock_workstation`, `release_held_input`, `list_monitors`, `switch_monitor`, `request_keyframe`, `set_cursor_stream`, and receives `session_ending`.
  - `list_monitors` is sent directly on `control` open without gating on `previewFeatures` (preserving `v0.131.0` compatibility).
- **Session Ownership Separation:** `RemoteSessionController` owns the active session outside React's component tree so layout/fold/orientation changes cannot trigger accidental disconnects.

---

## 4. Adaptive Layout Architecture

- **Compact (`classifyLayoutTier` when `width < 540` and `minDim < 700`):** Standard iPhone, iPhone Pro/Max portrait, folded iPhone Duo outer display. Defaults to **Virtual Trackpad**, uses collapsible floating pill HUD, maximizes video area.
- **Expanded (`width >= 540` and `minDim < 700`):** Unfolded iPhone Duo inner display, landscape large phones, narrow iPad Split View. Defaults to **Direct Touch**, unlocks optional **Dedicated Trackpad Dock**, preserves user-selected input mode across transitions.
- **Tablet (`minDim >= 700`):** iPad mini, iPad Air, Standard iPad, iPad Pro. Native full-screen, Split View & Stage Manager resize continuity, optional docked trackpad, `44pt+` touch targets.

---

## 5. Automated Test Results (Windows Host)

| Check | Result | Scope |
|---|---|---|
| `tsc --noEmit -p apps/mobile/tsconfig.json` | **Passed (`0` errors)** | Full `apps/mobile` TypeScript project |
| `vitest run` (`apps/mobile`) | **Passed (`189` files, `2,428` passed, `3` skipped)** | All existing mobile tests + 7 new Phase 2 pure-TS suites |

---

## 6. Security Review

- **Zero Auth/Policy Bypass:** Reuses `coreRequest`, MFA, RBAC, site scope, RLS, consent, and 25s revocation lease renewal.
- **Credential & Input Hygiene:** Viewer JWTs, TURN credentials, connect codes, and typed text (`type_text`) are never persisted or logged; `TextInput` disables autocorrect, autofill, and spellcheck.
- **Fail-Closed Input Guards:** Input is immediately disabled on `session_ending` / revocation / disconnect; held keys and mouse buttons are released on backgrounding (`AppState !== 'active'`) and geometry transitions.
- **App Switcher Privacy:** `RemoteDesktopScreen` hides `RTCView` behind an opaque cover whenever `AppState !== 'active'`.

---

## 7. Known Limitations & Deferred Physical-Device Verification

- **No macOS/iOS Runtime Execution on Windows:** Xcode compilation, CocoaPods, Simulator, physical iPhone/iPad rendering, H.264 `4d001f` decoding, live RNGH gesture feel, and actual foldable hardware transitions have **not** been executed on Windows and remain deferred to the MacBook verification pass.
- **Out of Scope for Phase 2 (Deferred to Phase 3+):** Clipboard synchronization, automatic network reconnection across Wi-Fi/cellular handoffs, and external hardware keyboard/mouse/Apple Pencil optimizations.
