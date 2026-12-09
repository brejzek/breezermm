# iOS Remote Desktop Phase 1 Report (View-Only POC)

**Branch:** `feature/ios-remote-desktop`  
**Baseline Commit:** `290df65f0` (`v0.131.0-rc.1-286-g290df65f0`)  
**Target Production Server:** `https://breezermm.bmrsystems.net` (Breeze `v0.131.0`)  
**Host Environment:** Windows 11 (Node `v24.11.1`, pnpm `10.34.5`) — **macOS, Xcode, CocoaPods, and iOS Simulator unavailable on this host**

---

## 1. Implementation Progress Summary

All Windows-feasible Phase 1A and Phase 1B deliverables are complete and isolated strictly within `apps/mobile/` (plus root documentation and `pnpm-lock.yaml`):

- **Phase 1A (Build Environment & Config):**
  - Created `feature/ios-remote-desktop` from `main` (`290df65f0`).
  - Verified baseline `tsc --noEmit` and `vitest run` (`178` files, `2,390` passed, `3` skipped).
  - Installed `react-native-webrtc@155.0.2`, `@config-plugins/react-native-webrtc@15.0.2`, `expo-screen-orientation@~57.0.3`, and `expo-keep-awake@~57.0.2`.
  - Enabled `ios.supportsTablet: true`, `orientation: "default"`, WebRTC & screen-orientation Expo plugins in `apps/mobile/app.json`, and optional `BREEZE_IOS_BUNDLE_ID` override in `apps/mobile/app.config.js`.
  - Verified Expo config introspection (`expo config --type introspect --json`) exits `0` with `supportsTablet: true`, `bitcode: false`, all 4 iOS/iPadOS interface orientations, and preserved App Attest + Associated Domains entitlements.
- **Phase 1B (View-Only Remote Desktop POC):**
  - Implemented pure-TS protocol & session services in `apps/mobile/src/services/remote/` (zero changes to `apps/viewer`, `apps/api`, `apps/web`, `agent/`, or `packages/`).
  - Implemented `RemoteDesktopScreen.tsx` using `RTCView` (`objectFit="contain"`), `useKeepAwake()`, `expo-screen-orientation` dynamic rotation, `AppState` background privacy cover, consent wait UI, baseline metrics HUD (`Direct`/`RELAY`, `FPS`, `RTT`, `kbps`, `init`), error/terminal cards, and clean `/viewer/end` termination.
  - Added `RemoteDesktop` full-screen modal route in `MainNavigator.tsx` and experimental `Connect Desktop` button in `DeviceDetailScreen.tsx`.
  - Added unit tests covering answer polling, revocation lease renewal, `session_ending` parsing, `relayOnly` enforcement, consent denial, trickle ICE, cancellation, and `/viewer/end` ordering.

---

## 2. Files Added and Modified

### Added
- `apps/mobile/src/services/remote/types.ts` — Session auth, ICE, state, metrics, and typed error classes (`RelayRequiredError`, `SessionEndedError`, `AgentSessionError`, `RemoteAccessDeniedError`).
- `apps/mobile/src/services/remote/answerPoll.ts` — Answer classification, `answerTimeoutMs` capping, and geometric backoff.
- `apps/mobile/src/services/remote/sessionEnd.ts` — `session_ending` control message parser and revocation reason copy.
- `apps/mobile/src/services/remote/desktopApi.ts` — `createDesktopSession`, `mintDesktopConnectCode`, `exchangeDesktopConnectCode`, `fetchViewerIceServers`, `postViewerOffer`, `pollViewerSession`, `postViewerIceCandidate`, and `endViewerSession` (Hermes-safe `AbortController`).
- `apps/mobile/src/services/remote/revocationLease.ts` — 25s lease renewal loop with 90s transient grace and immediate `403`/`410` termination.
- `apps/mobile/src/services/remote/iceTrickle.ts` — Outbound local candidate relay + inbound `agentIceCandidates` polling.
- `apps/mobile/src/services/remote/webrtcSession.ts` — End-to-end view-only WebRTC orchestrator (`recvonly` video transceiver, `input` + `control` DataChannels, `getStats()` baseline metrics, clean `/viewer/end` before `pc.close()`).
- `apps/mobile/src/services/remote/webrtcAdapter.ts` — Thin `react-native-webrtc` runtime adapter.
- `apps/mobile/src/screens/remote/RemoteDesktopScreen.tsx` — Full-screen view-only viewer UI with `RTCView`, HUD, orientation unlock, wake lock, and background privacy cover.
- `apps/mobile/src/services/remote/answerPoll.test.ts`
- `apps/mobile/src/services/remote/revocationLease.test.ts`
- `apps/mobile/src/services/remote/sessionEnd.test.ts`
- `apps/mobile/src/services/remote/webrtcSession.test.ts`
- `IOS_MACBOOK_BUILD_GUIDE.md`
- `IOS_REMOTE_DESKTOP_PHASE1_REPORT.md`

### Modified
- `apps/mobile/package.json` & `pnpm-lock.yaml` — Added WebRTC and Expo dependencies.
- `apps/mobile/app.json` — Enabled `supportsTablet: true`, `orientation: "default"`, `@config-plugins/react-native-webrtc`, and `expo-screen-orientation`.
- `apps/mobile/app.config.js` — Added optional `BREEZE_IOS_BUNDLE_ID` env override for local dev signing.
- `apps/mobile/src/navigation/MainNavigator.tsx` — Wrapped `MainTabs` in `MainRootStack` with `RemoteDesktop` `fullScreenModal`.
- `apps/mobile/src/screens/devices/DeviceDetailScreen.tsx` — Added experimental `Connect Desktop` button.

---

## 3. Dependency Changes (`apps/mobile/package.json`)

| Package | Resolved Version | Purpose |
|---|---|---|
| `react-native-webrtc` | `155.0.2` | Native iOS/iPadOS WebRTC (`RTCPeerConnection`, `RTCDataChannel`, `RTCView`). |
| `@config-plugins/react-native-webrtc` | `15.0.2` | Expo prebuild plugin (disables Bitcode, configures native build). |
| `expo-screen-orientation` | `~57.0.3` | Portrait/landscape rotation during remote desktop viewing. |
| `expo-keep-awake` | `~57.0.2` | Prevents screen auto-lock during active viewing. |

---

## 4. Build & Automated Test Results (Windows Host)

| Check | Baseline (`290df65f0`) | Post-Phase 1 | Status |
|---|---|---|---|
| `tsc --noEmit -p apps/mobile/tsconfig.json` | `0` errors | `0` errors | **Passed** |
| `vitest run` (`apps/mobile`) | `178` files, `2,390` passed, `3` skipped | `182` files, `2,404` passed, `3` skipped | **Passed** |
| `expo config --type introspect --json` | — | Exit `0`, valid iOS/iPadOS config | **Passed** |
| `expo prebuild --platform ios` / `pod install` | — | **Not run** (requires macOS + CocoaPods) | **Deferred to MacBook** |
| Xcode Simulator / Physical iPhone Build | — | **Not run** (requires macOS + Xcode) | **Deferred to MacBook** |

---

## 5. Deferred Verification (macOS & Physical iPhone Required)

The following items have **not** been executed because this host is Windows without Xcode, CocoaPods, or an iOS Simulator:

- **iOS Native Compilation:** `npx expo prebuild --platform ios --clean`, `pod install`, and Xcode `.xcworkspace` build for Simulator and physical iPhone/iPad.
- **H.264 Negotiation:** Live SDP & VideoToolbox verification of the Go agent's hardcoded `profile-level-id=4d001f` H.264 stream on iOS (`react-native-webrtc@155.0.2` ↔ `pion/webrtc/v4`).
- **Direct & TURN Connectivity:** Live end-to-end tests against `https://breezermm.bmrsystems.net` (`v0.131.0`) on LAN Wi-Fi and cellular-only TURN, plus baseline FPS, RTT, bitrate, and connection-establishment measurements.
- **Live Consent, RBAC & Background Privacy:** Physical-device validation of endpoint consent Allow/Deny, App Switcher privacy cover over Metal `RTCView`, and `operator_ended` session history recording.

See [IOS_MACBOOK_BUILD_GUIDE.md](file:///c:/Dev/breeezrmm/breeze/IOS_MACBOOK_BUILD_GUIDE.md) for exact step-by-step instructions to complete these checks on your MacBook and iPhone.

---

## 6. Known Limitations (Phase 1 POC)

- **View-Only:** Interactive mouse, trackpad, direct touch, pinch-to-zoom, on-screen keyboard, clipboard sync, and multi-monitor switching are intentionally deferred until Phase 2+ after live video is verified on hardware.
- **No Mid-Session Reconnect Loop Yet:** Automatic Wi-Fi ↔ cellular reconnection and `IceFailureBudget` are deferred to Phase 3.
- **macOS `loginwindow`:** macOS endpoints at the login window cannot stream WebRTC (VNC fallback is out of scope for Phase 1).
