# iOS Prebuild Readiness & Final Integration Audit Report

**Audit Date:** 2026-12-07  
**Host Environment:** Windows 11 (Node `v24.11.1`, pnpm `10.34.5`)  
**Target Server:** `https://breezermm.bmrsystems.net` (Breeze `v0.131.0`)  
**Upstream Status:** `upstream` (`LanternOps/breeze.git`) untouched at `main` (`290df65f0`)

---

## 1. Branch & Lineage Verification

| Branch | Remote Tracking (`origin`) | Commit Hash (Pre-Audit / Final) | Scope |
|---|---|---|---|
| `feature/ios-remote-desktop` | `origin/feature/ios-remote-desktop` | `76af99ea6` | Phase 1: View-only WebRTC POC |
| `feature/ios-remote-input` | `origin/feature/ios-remote-input` | `1e9b2838e` | Phase 2: Reliable input, trackpad/direct touch, keyboard, multi-monitor, adaptive layouts |
| `feature/ios-remote-reliability` | `origin/feature/ios-remote-reliability` | `a163ef824` → audit commit | Phase 3: Reconnection, Clipboard Sync v2, quality/ABR, hardening |

`git log --oneline main..feature/ios-remote-reliability` confirms a clean linear ancestry (`290df65f0` → `76af99ea6` → `1e9b2838e` → `a163ef824` → audit commit), verifying Phase 3 includes all Phase 1 and Phase 2 functionality.

---

## 2. Protocol, Security & Lifecycle Audit Findings

### Reconnect Timing vs. Server 20-Second Grace Period
- **Confirmed:** `apps/api/src/services/desktopReconnectGrace.ts` enforces `DESKTOP_RECONNECT_INTENT_WINDOW_MS = 10_000` and `DESKTOP_RECONNECT_GRACE_MS = 20_000`.
- **Confirmed:** `webrtcSession.ts` calls `announceViewerReconnect` (`GET .../viewer/ice-servers`) **before** `teardownPeerOnly()`, and Attempt 1 waits `1500ms` (`RECONNECT_BACKOFF_MS[0]`), landing well inside the `10s` intent window and `20s` grace window.

### Agent-Side Held-Input Cleanup on Unexpected Disconnection
- **Confirmed:** `agent/internal/remote/desktop/session_webrtc.go:667-671` invokes `go session.onPeerDisconnected()` immediately upon `PeerConnectionStateDisconnected` (not waiting for the 20s grace timer) to release any held keys/buttons on the endpoint.

### Session Cleanup (Logout, Backgrounding, Navigation, Device Switching)
- **Logout:** `RootNavigator.tsx` disconnects `remoteSessionController` whenever `token` clears.
- **Backgrounding:** `RemoteDesktopScreen.tsx` listens to `AppState`, hides `RTCView` behind an opaque privacy cover when `appState !== 'active'`, and calls `remoteSessionController.onBackgrounded()` to release held keys/buttons and reset local sticky modifiers.
- **Navigation & Device Switching:** `MainNavigator.tsx` mounts `RemoteDesktop` as a `fullScreenModal` with `gestureEnabled: false`, and `RemoteSessionController` deduplicates concurrent `ensureSession` calls (`inFlightStart`) while disconnecting any prior device session when switching devices.

### Clipboard Buffer Limits, Policy & Cleanup
- **Confirmed:** `clipboardChunk.ts` matches the agent's `32 KiB` piece size, `48 KiB` frame cap, `12 MiB` assembled cap, and `30s` inactivity timeout.
- **Confirmed:** `clipboardSync.ts` never polls the iOS clipboard, requires explicit **Copy** / **Paste** taps, enforces `hostToViewer` / `viewerToHost` and `maxTextBytes`, and zeroes `latestRemoteText` on `close()`.

### Expo Config, Bundle ID, Signing & Attestation
- **Confirmed:** `app.json` enables `ios.supportsTablet: true`, `orientation: "default"`, `@config-plugins/react-native-webrtc`, `expo-screen-orientation`, and preserves `com.apple.developer.devicecheck.appattest-environment: "production"` and `associatedDomains`.
- **Confirmed:** `app.config.js` supports optional `BREEZE_IOS_BUNDLE_ID` for local dev signing without modifying committed defaults.
- **Secret Hygiene:** Diff scan of `main..feature/ios-remote-reliability` found zero committed tokens, secrets, passwords, or private keys.

---

## 3. Defects Fixed During Final Audit

1. **`RelayRequiredError` retry during reconnect (`apps/mobile/src/services/remote/webrtcSession.ts`):**
   - **Defect:** `scheduleReconnect` caught `RelayRequiredError` (`409 isolation_relay_not_permitted` / `isolation_relay_unavailable`) and scheduled another reconnect attempt instead of failing immediately.
   - **Fix:** Added explicit `if (err instanceof RelayRequiredError) { failWithError(err); return; }` inside `scheduleReconnect`, plus a regression test in `remoteSessionController.test.ts`.
2. **Unawaited rejection assertion (`apps/mobile/src/services/remote/clipboardSync.test.ts`):**
   - **Fix:** Added `await` on `expect(sync.sendTextToRemote('test')).rejects.toThrow(...)` to eliminate the Vitest async-assertion warning.

---

## 4. Automated Test & Skipped-Test Review

- **`tsc --noEmit -p apps/mobile/tsconfig.json`:** **Passed (`0` errors)**
- **`vitest run` (`apps/mobile`):** **192 test files passed, 2,439 tests passed, 3 skipped (2,442 total)**
- **3 Skipped Tests Audit:** All 3 reside in `apps/mobile/src/services/systemsRealtime.test.ts` (lines `157`, `253`, `301`) for the Systems tab alert/incident WebSocket client (`systemsRealtime.ts`). They are pre-existing skips unrelated to remote desktop.

---

## 5. Unresolved Blockers & Deferred Physical-Device Verification

All Windows-side checks are complete. The following require macOS, Xcode 16+, CocoaPods, and physical Apple hardware (per `IOS_MACBOOK_BUILD_GUIDE.md`):
- `npx expo prebuild --platform ios --clean` & `pod install` (`WebRTC-SDK` + `expo-clipboard` + `BreezeAttestation`)
- Xcode `.xcworkspace` compilation & paid-team signing (App Attest + Associated Domains)
- Physical iPhone / iPad H.264 `profile-level-id=4d001f` decoding, Direct LAN & cellular TURN connectivity against `https://breezermm.bmrsystems.net`
- Live Virtual Trackpad, Direct Touch, keyboard, `Ctrl+Alt+Del`, multi-monitor switching, Clipboard Sync v2, Wi-Fi ↔ 5G handoff recovery, and adaptive fold/Split View/Stage Manager validation.
