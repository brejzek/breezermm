# Breeze RMM Mobile Remote Desktop Viewer — Architecture & Implementation Proposal

**Target Production Server:** `https://breezermm.bmrsystems.net` (Breeze `v0.131.0`, TURN relay enabled)  
**Local Repository Baseline:** Branch `main`, commit `290df65f0` (`v0.131.0-rc.1-286-g290df65f0`)  
**Primary Platforms:** iOS & iPadOS first, with a clear path to Android parity  
**Status:** Architecture & Audit Report (No implementation started)

---

## Findings Classification: Confirmed vs. Assumed

Throughout this document, every technical statement is classified as either:

- **Confirmed (from source):** Directly verified in the local repository at commit `290df65f0` (and `git diff v0.131.0..HEAD`), with exact file paths and symbol names cited.
- **Assumption / Open Verification Item:** Behavior that depends on third-party native runtime libraries (e.g., `react-native-webrtc` on React Native `0.86.3` / Expo `57`), Apple/Android OS behavior, or live production state on `https://breezermm.bmrsystems.net` and must be validated in Phase 0.

| Area | Confirmed from Source | Assumptions Requiring Runtime Verification |
|---|---|---|
| **Backend & Agent Compatibility** | Zero protocol-breaking changes between `v0.131.0` and `HEAD`; `v0.131.0` lacks `previewFeatures` on `/connect/exchange` (additive field only). | Live `https://breezermm.bmrsystems.net` has `TURN_SECRET` / `TURN_HOST` configured and `ENABLE_2FA` / remote-access policies aligned with standard `v0.131.0`. |
| **Existing Viewers** | `apps/web` has **no** browser WebRTC viewer (only Tauri deep-link launcher + noVNC fallback). All WebRTC viewing lives in `apps/viewer` (Tauri 2). | None. |
| **Mobile Runtime** | `apps/mobile` is Expo `~57.0.34`, RN `0.86.3`, React `19.3.1`, portrait-locked, `ios.supportsTablet: false`, zero WebView/WebRTC usage today. | `react-native-webrtc` compatibility with RN `0.86.3` / Expo 57 New Architecture (Fabric/TurboModules) and Xcode/CocoaPods/Gradle builds. |
| **Video Codec** | Agent hardcodes H.264 Main Profile Level 3.1 (`profile-level-id=4d001f`) with no VP8/VP9 fallback. | iOS VideoToolbox via `react-native-webrtc` negotiates and decodes `4d001f` from `pion/webrtc/v4` smoothly without SDP munging. |
| **Android Hardware** | Android `minSdkVersion 24`, `compileSdk 35` in `breeze-attestation`. | Android hardware H.264 decoders across target devices handle 1080p/1440p/4K streams without `SurfaceViewRenderer` frame drops. |

---

## 1. Existing Architecture

### 1.1 Repository & Version Baseline (Confirmed)
- **Branch & Commit:** `main` tracking `origin/main` at `290df65f0` (`git describe`: `v0.131.0-rc.1-286-g290df65f0`). Tag `v0.131.0` exists in local git history.
- **Monorepo Tooling:** `pnpm@10.34.5`, `turbo@2.11.7`, Node `>=22.22.2` (`.nvmrc`: `22.23.4`).
- **Workspace Layout:**
  - `apps/api` — Hono + TypeScript API server, PostgreSQL + Drizzle ORM, BullMQ + Redis.
  - `apps/web` — Astro + React islands web dashboard.
  - `apps/viewer` — Standalone Tauri 2 desktop remote viewer (`com.breeze.viewer`, `v0.13.14` in `tauri.conf.json`).
  - `apps/mobile` — Expo / React Native mobile app (`breeze-mobile`, `v1.0.6`).
  - `apps/portal`, `apps/helper`, `apps/docs`, Office add-ins, and M365 executors.
  - `agent/` — Go endpoint agent (`github.com/pion/webrtc/v4 v4.2.29`).
  - `packages/shared` (`@breeze/shared`), `document-ui`, `extension-sdk`, `extension-web-sdk`, `extension-testkit`, `office-addin-core`.
  - `ee/` — Commercial enterprise extensions (`ee/workspace` only; **zero** remote desktop code lives in `ee/`).

### 1.2 Mobile Application (`apps/mobile`) (Confirmed)
- **Framework & Stack (`apps/mobile/package.json`):**
  - `expo` `~57.0.34`, `react-native` `0.86.3`, `react` `19.3.1`, `typescript` `~5.9.2`.
  - Navigation: `@react-navigation/native` `^7.5.0`, `native-stack` `^7.14.6`, `bottom-tabs` `^7.21.0`.
  - State: `@reduxjs/toolkit` `^2.14.0` + `react-redux` `^9.3.1` with `10` slices (`auth`, `alerts`, `approvals`, `aiChat`, `tickets`, `time`, `timeSuggestions`, `notificationPrefs`, `wispPrefs`, `lifecycle`) wrapped in `withLogoutReset`.
  - UI & Gestures: `react-native-paper` `^5.15.5`, `react-native-gesture-handler` `~2.33.1` (`GestureHandlerRootView` at app root in `App.tsx`), `react-native-reanimated` `4.7.1`, `react-native-worklets` `^0.13.1`, `expo-haptics` `~57.0.3`, `react-native-safe-area-context` `~5.11.1`, `react-native-screens` `~4.30.1`.
  - Security & Platform: `expo-secure-store`, `expo-local-authentication`, `react-native-biometrics`, `@react-native-community/netinfo`, local native module `apps/mobile/modules/breeze-attestation` (Apple App Attest / Android Key Attestation + Play Integrity).
  - Observability: `@sentry/react-native` `^8.30.0`, `posthog-react-native` `4.87.0`.
  - Testing: `vitest` `^4.1.12` running pure-logic `.test.ts` files in Node (`apps/mobile/vitest.config.ts`).
- **Current App Configuration (`apps/mobile/app.json`):**
  - `orientation`: `"portrait"` (globally locked).
  - `ios.supportsTablet`: `false` (iPad tablet mode disabled).
  - `bundleIdentifier` / Android `package`: `"com.breeze.rmm"`, `scheme`: `"breeze"`.
  - `@expo/dom-webview` (`~57.0.1`) is listed in `package.json`, **but has zero imports or usages** anywhere in `apps/mobile/src/`. `react-native-webview` is not installed.
  - **No remote desktop, VNC, RDP, WebRTC, or terminal viewer exists** in `apps/mobile`.
- **Authentication & Network Architecture:**
  - Dual credential model: short-lived Access JWT stored in `expo-secure-store` (`breeze_auth_token`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`) sent as `Authorization: Bearer <token>`, paired with an HttpOnly refresh cookie managed by the native cookie jar (`credentials: 'include'`).
  - Double-submit CSRF cookie `breeze_csrf_token` echoed in `x-breeze-csrf`.
  - Device binding headers: `x-breeze-mobile-device-id` (per-install ID), `x-breeze-native-auth-binding`, `x-breeze-auth-transition: v1`.
  - Single-flight token refresh (`tokenRefresh.ts`) with session generation guards (`sessionGeneration.ts`) and automatic 401 retry in `requestWithPrefix` (`api.ts`) and `fetchWithAuthRefresh` (`authedFetch.ts`).
  - Fail-closed custom server URL configuration (`serverConfig.ts`), MFA challenge & enrollment handoff (`LoginScreen.tsx`, `MfaChallengeScreen.tsx`, `MfaEnrollmentRequiredScreen.tsx`), `AppLockGate` (biometric unlock + app-switcher privacy cover), and `ApprovalGate` (full-screen approval takeover).
- **Device Details Screen (`apps/mobile/src/screens/devices/DeviceDetailScreen.tsx`):**
  - Registered as `SystemsDeviceDetail` inside `SystemsStackNavigator` (`MainNavigator.tsx`).
  - Displays status badge, device metadata (`HOSTNAME`, `IP ADDRESS`, `LOGGED-IN USER`, `OPERATING SYSTEM`, `Open alerts`, `Open tickets`, `AGENT VERSION`, `LAST SEEN`, `ORGANIZATION`, `SITE`), live CPU/Memory/Disk tiles (`GET /api/v1/devices/:id/metrics`), and an `ActionButton` wrap-row (`Reboot`, `Shutdown`, `Wake`).
  - Currently receives `{ route }` only (does not destructure `navigation`).

### 1.3 Existing Desktop & Browser Viewers (Confirmed)
- **`apps/web` has NO browser WebRTC remote desktop viewer:**
  - Zero references to `RTCPeerConnection` exist in `apps/web`.
  - `ConnectDesktopButton.tsx` creates a session (`POST /api/v1/remote/sessions`), mints a one-time connect code (`POST /api/v1/remote/sessions/:id/desktop-connect-code`), and launches the standalone native desktop viewer via `breeze://connect?session=...&code=...&api=...&device=...`.
  - `apps/web` only embeds `@novnc/novnc@1.7.0` (`VncViewer.tsx` / `VncViewerPage.tsx`) for VNC / macOS Screen Sharing over WebSocket tunnel (`wss://<host>/api/v1/tunnel-ws/:tunnelId/ws?ticket=...`).
- **`apps/viewer` is the actual WebRTC Remote Desktop Client:**
  - Built with **Tauri 2** (`tauri = "2.11"`), **React 19.3.1**, **Vite 8.2.0**, **TypeScript 5.5.4**, **Zustand 5.0.15**, and **`@novnc/novnc` 1.7.0**.
  - Imports **zero** `@breeze/*` workspace packages and shares no runtime code with `apps/web`.
  - Supports 3 transports: **WebRTC** (primary), **WebSocket JPEG** (fallback), and **noVNC** (macOS Screen Sharing / fallback).

### 1.4 End-to-End Signaling & Media Architecture (Confirmed)

```
+-------------------+         HTTPS (Bearer + Cookies)         +------------------------+
|   Mobile App      | ---------------------------------------> |   Breeze API Server    |
| (breeze-mobile)   |  1. POST /api/v1/remote/sessions         |   (apps/api, Hono)     |
|                   |  2. POST .../desktop-connect-code        |                        |
|  Session Setup    |  3. POST /desktop-ws/connect/exchange    |  - Postgres (RLS)      |
|  & Signaling      |     -> Viewer JWT (aud: breeze-viewer)   |  - Redis (codes,       |
|  (HTTP + Polling) |  4. GET  /desktop-ws/:id/viewer/ice-srv  |    reconnect holds,    |
|                   |  5. POST /desktop-ws/:id/viewer/offer    |    rate limits)        |
|                   |  6. GET  /desktop-ws/:id/viewer/session  |                        |
|                   |     (poll answer + agent trickle ICE)    |                        |
|                   |  7. POST /desktop-ws/:id/viewer/ice      |                        |
|                   |  8. POST .../lease/renew (every 25s)     |                        |
|                   |  9. POST .../viewer/end (before close)   |                        |
+-------------------+                                          +-----------+------------+
         ^                                                                 |
         |                                                    Agent WS (/api/v1/agent-ws/:id/ws)
         |   WebRTC Peer-to-Peer or TURN Relay                start_desktop / desktop_ice_candidate /
         |   - Video: H.264 (4d001f) recvonly                 command_result (answer, consent_denied)
         |   - Audio: PCMU 8kHz (Win WASAPI, opt)             revocation_lease_renew / stop_desktop
         |   - DataChannels:                                               v
         |     input, input-r, control, cursor, clipboard      +------------------------+
         +---------------------------------------------------> |   Go Endpoint Agent    |
                   (via STUN / coturn TURN Relay)              |  (pion/webrtc/v4)      |
                                                               +------------------------+
```

---

## 2. Relevant Source Files

### 2.1 Mobile Application (`apps/mobile`)
| File | Role |
|---|---|
| `apps/mobile/package.json` | Dependencies (`expo ~57.0.34`, `react-native 0.86.3`, `react 19.3.1`, `reanimated 4.7.1`, `gesture-handler ~2.33.1`). |
| `apps/mobile/app.json`, `apps/mobile/app.config.js` | Orientation (`portrait`), `ios.supportsTablet: false`, entitlements, permissions, release gates. |
| `apps/mobile/metro.config.js`, `apps/mobile/babel.config.js` | Workspace `watchFolders` for monorepo packages; `react-native-reanimated/plugin`. |
| `apps/mobile/App.tsx` | Root tree (`GestureHandlerRootView` → `ReduxProvider` → `PaperProvider` → `SafeAreaProvider` → `AppLockGate` → `ToastHost` → `RootNavigator`). |
| `apps/mobile/src/navigation/RootNavigator.tsx` | Auth / Onboarding / `ApprovalGate` / `MainNavigator` routing. |
| `apps/mobile/src/navigation/MainNavigator.tsx` | 4-tab navigator + `SystemsStackNavigator` (`SystemsDeviceDetail`). |
| `apps/mobile/src/navigation/AppLockGate.tsx`, `ApprovalGate.tsx` | Privacy cover / biometric lock and approval takeover overlay. |
| `apps/mobile/src/screens/devices/DeviceDetailScreen.tsx` | Device metadata, metrics, and `ActionButton` row (`Reboot`, `Shutdown`, `Wake`). |
| `apps/mobile/src/services/api.ts`, `authedFetch.ts`, `tokenRefresh.ts`, `serverConfig.ts` | Bearer + cookie auth, CSRF, device binding, single-flight refresh, server URL selection. |
| `apps/mobile/src/services/systemsRealtime.ts` | Reference WebSocket client pattern (one-time ticket + heartbeat + backoff). |
| `apps/mobile/src/lib/useNetworkConnected.ts`, `motion.ts` | NetInfo reachability hook, Reanimated motion curves, and haptics helpers. |
| `apps/mobile/vitest.config.ts` | Pure-TS unit test config (`src/**/*.test.ts`, Node environment). |

### 2.2 Desktop & Browser Viewers (`apps/viewer`, `apps/web`)
| File | Role |
|---|---|
| `apps/viewer/src/components/DesktopViewer.tsx` | Main React WebRTC/WS/VNC orchestrator (3,377 lines). |
| `apps/viewer/src/lib/api.ts`, `protocol.ts` | Connect-code exchange, Viewer JWT REST client, deep-link parser. |
| `apps/viewer/src/lib/webrtc.ts`, `iceTrickle.ts`, `iceFailure.ts`, `answerPoll.ts` | `RTCPeerConnection` setup, 3s ICE gather, offer/answer polling, trickle ICE, failure budget. |
| `apps/viewer/src/lib/transports/webrtc.ts`, `websocket.ts`, `types.ts` | WebRTC & WS-fallback transport wrappers. |
| `apps/viewer/src/lib/inputSequencer.ts`, `reliableInput.ts`, `inputCapabilities.ts`, `inputSafety.ts` | Reliable `input-r` + lossy `input` sequencing, epochs, clamping, backpressure cap. |
| `apps/viewer/src/lib/keymap.ts`, `wheel.ts`, `geometryHold.ts`, `keyboardMode.ts`, `paste.ts`, `pasteText.ts`, `compositionCapture.ts` | Key mapping, wheel step accumulator, geometry hold, `type_text` chunking. |
| `apps/viewer/src/lib/clipboardSync.ts`, `clipboardChunk.ts`, `clipboardIO.ts` | Clipboard Sync v2 protocol + chunking (`LocalClipboardIO` DI interface; `clipboardIO.ts` is Tauri-specific). |
| `apps/viewer/src/lib/revocationLease.ts`, `sessionEnd.ts`, `sessionHangUp.ts`, `statsReporter.ts`, `blockLocalInput.ts` | 25s lease renewal, terminal error handling, `/viewer/end` hangup, 1s `viewer_stats` ABR reporting. |
| `apps/web/src/components/remote/ConnectDesktopButton.tsx`, `VncViewer.tsx`, `VncViewerPage.tsx` | Web session launcher (`breeze://`) and browser noVNC fallback. |

### 2.3 Backend API & Shared Contracts (`apps/api`, `packages/shared`)
| File | Role |
|---|---|
| `apps/api/src/index.ts` | Mounts `/api/v1/remote`, `/api/v1/desktop-ws`, `/api/v1/agent-ws`. |
| `apps/api/src/routes/remote/index.ts`, `sessions.ts`, `schemas.ts`, `helpers.ts`, `desktopRelayPolicy.ts` | Authenticated session CRUD, connect-code minting, ICE/TURN HMAC generation, isolated relay policy, consent timing. |
| `apps/api/src/routes/desktopWs.ts` | Viewer-token endpoints (`/connect/exchange`, `/viewer/ice-servers`, `/viewer/offer`, `/viewer/ice`, `/viewer/session`, `/viewer/lease/renew`, `/viewer/end`) and WS fallback. |
| `apps/api/src/routes/agentWs.ts` | Agent WebSocket command dispatch (`start_desktop`, `stop_desktop`, `desktop_ice_candidate`) and `command_result` handling. |
| `apps/api/src/middleware/auth.ts` | `authMiddleware` (Bearer JWT, `mdid` mobile device block check), `requireMfa()`. |
| `apps/api/src/services/remoteSessionAuth.ts`, `remoteWsAuthorization.ts`, `jwt.ts` | Connect codes (120s), Viewer JWT (`aud: 'breeze-viewer'`, 2h TTL), WS tickets (60s IP+UA bound), live RBAC/site/trust checks. |
| `apps/api/src/services/remoteDesktopIceTrickle.ts`, `desktopReconnectGrace.ts`, `remoteRevocationLease.ts`, `remoteAccessPolicy.ts` | Trickle ICE storage (32/source cap), 20s reconnect grace, 60s/25s revocation lease, consent & device access policy. |
| `apps/api/migrations/2026-04-11-bucket-c-phase-4-session-execution-rls.sql` | `ENABLE` + `FORCE ROW LEVEL SECURITY` on `remote_sessions`. |
| `packages/shared/src/constants/permissions.ts`, `types/remoteSessionEndReason.ts` | `remote:access`, `devices:read`, closed `endReason` enum. |

### 2.4 Go Endpoint Agent (`agent/`)
| File | Role |
|---|---|
| `agent/go.mod` | `github.com/pion/webrtc/v4 v4.2.29`, `pion/ice/v4`, `pion/turn/v5`, `go-openh264`. |
| `agent/internal/remote/desktop/session_webrtc.go` | Pion `PeerConnection`, H.264 track (`4d001f`), PCMU audio track, DataChannels, 20s disconnect grace. |
| `agent/internal/remote/desktop/session_control.go`, `session_input.go`, `session_geometry.go`, `session_ending.go` | `control`/`input`/`input-r` handlers, monitor switch, geometry reset, `session_ending`. |
| `agent/internal/remote/desktop/encoder*.go`, `adaptive.go`, `bitrate_ceiling.go` | AMF/NVENC/MFT/VideoToolbox/OpenH264 encoders, ABR driven by `viewer_stats`. |
| `agent/internal/remote/desktop/input*.go`, `sas_windows.go`, `monitor*.go`, `cursor_*.go`, `audio*.go` | OS input injection (Win/Mac/X11), `send_sas`, multi-monitor, cursor stream, WASAPI audio. |
| `agent/internal/remote/clipboard/*.go` | Clipboard Sync v2 provider, chunking, SHA-256 ack, policy enforcement. |

---

## 3. Remote Desktop Protocol Documentation (Confirmed)

### 3.1 Session Creation & Viewer Token Exchange
1. **Create Session:** `POST /api/v1/remote/sessions` with User Bearer JWT and body `{ "deviceId": "<uuid>", "type": "desktop" }`. Returns `201` with `{ id, deviceId, userId, type, status, createdAt, device: { id, hostname, osType } }`. Terminates the caller's own lingering sessions on the same `deviceId + type` (`endReason: 'superseded'`).
2. **Mint Connect Code:** `POST /api/v1/remote/sessions/:id/desktop-connect-code` (`Cache-Control: no-store`). Returns `{ code, expiresInSeconds: 120 }` (24 random bytes base64url, single-use atomic Redis `GET+DEL`).
3. **Exchange for Viewer JWT:** `POST /api/v1/desktop-ws/connect/exchange` with `{ sessionId, code }`. Returns `{ accessToken, expiresInSeconds, hostname, osType, previewFeatures? }`.
   - `accessToken` is a Viewer JWT (`purpose: 'viewer'`, `aud: 'breeze-viewer'`, bound to `sessionId`, `mfaSatisfied: true`, 2-hour TTL).
   - All subsequent `/api/v1/desktop-ws/:id/viewer/*` calls authenticate with `Authorization: Bearer <viewerToken>`.

### 3.2 STUN / TURN & ICE Configuration
- **Endpoint:** `GET /api/v1/desktop-ws/:id/viewer/ice-servers` → `{ iceServers, relayOnly?: true }`.
- **Server Configuration (`apps/api/src/routes/remote/helpers.ts`):**
  - Env vars: `TURN_SECRET`, `TURN_HOST`, `TURN_PORT` (default `3478`), `TURN_TLS_HOST` (optional), `TURN_TLS_PORT` (default `5349`), `TURN_CREDENTIAL_TTL_SECONDS` (default `600`, clamped `[60, 900]`).
  - Rate limit: `TURN_CREDENTIAL_MINT_LIMIT_PER_WINDOW` (default `30` requests per `600s` window).
  - Coturn HMAC-SHA1 credentials:
    - `username = "${expiry}:breeze:${userId.slice(0,12)}.${sessionId.slice(0,12)}.${deviceId.slice(0,12)}.${rand8}"`
    - `credential = base64(HMAC-SHA1(TURN_SECRET, username))`
  - Default `iceServers`: `stun:stun.l.google.com:19302` plus `turn:<host>:<port>?transport=udp`, `turn:<host>:<port>?transport=tcp`, and optional `turns:<tlsHost>:<tlsPort>?transport=tcp`.
- **Network-Isolated Devices (`desktopRelayPolicy.ts`):**
  - When `relayOnly: true`, STUN is omitted and both viewer and agent must configure `iceTransportPolicy: 'relay'`.
  - Refuses with `409 isolation_relay_not_permitted` or `409 isolation_relay_unavailable` if relay is disallowed or TURN is unconfigured.

### 3.3 WebRTC Signaling & Trickle ICE (HTTP + Polling)
WebRTC signaling does **not** use a viewer-to-API WebSocket (`/api/v1/desktop-ws/:id/ws?ticket=...` is exclusively for the 60-events/s JPEG WebSocket fallback).
1. **Create PeerConnection & Offer:**
   - Viewer adds `video` transceiver (`direction: 'recvonly'`) and creates DataChannels `input` and `control`.
   - Calls `createOffer()` → `setLocalDescription(offer)` → waits up to `3000ms` for initial ICE gathering.
2. **Submit Offer:** `POST /api/v1/desktop-ws/:id/viewer/offer` with `{ offer: sdp, displayIndex?, targetSessionId? }`. API bumps `desktopStartGeneration` and dispatches `start_desktop` to the agent.
3. **Poll Answer & Agent Trickle ICE:** `GET /api/v1/desktop-ws/:id/viewer/session`.
   - Answer polling: starts at `50ms`, `1.5×` backoff up to `500ms`. Timeout budget: `15s` (`off`), `45s` (`notify`), `87s` (`consent`).
   - Returns `{ id, status, terminationPhase, webrtcAnswer, agentIceCandidates, errorMessage, promptMode, answerTimeoutMs, startedAt, endedAt }`.
   - Agent trickle ICE candidates (`{ seq, candidate?, complete? }`) are polled every `1000ms` for up to `30s` (or `5s` after `connected`).
4. **Send Viewer Trickle ICE:** `POST /api/v1/desktop-ws/:id/viewer/ice` with `{ candidate: { candidate, sdpMid?, sdpMLineIndex?, usernameFragment? } }` (capped at `32` candidates per source per generation).

### 3.4 Media & Video Encoding
- **Video:** H.264 **only** (`MimeType: video/H264`, `ClockRate: 90000`, `SDPFmtpLine: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=4d001f"`). Native display resolution (even-aligned), `30` default / `60` max FPS, `2.5 Mbps` initial / `500 Kbps` min bitrate, ceilings `8 Mbps` (≤1080p), `30 Mbps` (≤1440p), `50 Mbps` (4K+), capped at `4 Mbps` for OpenH264 software encoding.
- **Audio:** PCMU `8000 Hz` mono (`trackId: "audio"`, `streamId: "desktop-audio"`), Windows WASAPI loopback only, muted by default, toggled via `{ type: 'toggle_audio', value: 1 | 0 }`.

### 3.5 DataChannel Inventory & Wire Schemas

| Label | Creator | Options | Max Payload | Purpose |
|---|---|---|---|---|
| `input` | Viewer | `{ ordered: true, maxRetransmits: 0 }` | `8 KiB` | Lossy sequenced `mouse_move` (with `after` seq) + legacy fallback input. |
| `input-r` | Viewer | `{ ordered: true }` (reliable, mandatory) | `8 KiB` (`256 KiB` buffered cap) | Reliable discrete events (`mouse_down`, `mouse_up`, `mouse_click`, `mouse_scroll`, `key_*`, `input_reset`). Opened after `input_capabilities` confirms `reliableInput: true`. |
| `control` | Viewer | `{ ordered: true }` (reliable) | `32 KiB` | `list_monitors`, `switch_monitor`, `type_text`, `send_sas`, `lock_workstation`, `release_held_input`, `block_local_input`, `set_bitrate`, `set_fps`, `request_keyframe`, `toggle_audio`, `set_cursor_stream`, `viewer_stats`, `session_ending`. |
| `cursor` | Agent | `{ ordered: false, maxRetransmits: 0 }` | Small JSON | Remote cursor position, visibility, and CSS shape `{ x, y, v, s? }` at up to 120 Hz. |
| `clipboard` | Agent | Reliable, ordered | `2 MiB` frame (32 KiB chunks >48 KiB) | Clipboard Sync v2 (`status`, `hello`, `text`, `rtf`, `image`, `chunk`, `ack`, `unsupported`). |

### 3.6 Input, Multi-Monitor, Clipboard & Telemetry Protocols
- **Reliable Input Sequencing (`inputSequencer.ts`):**
  - Every event carries `seq` (monotonic across `input` + `input-r`) and `epoch`; pointer events carry `geoEpoch`.
  - Coordinates clamped to `±100_000`, scroll delta to `±120`, key name `≤64` bytes, modifiers `≤8`.
  - `input_reset` (`{ type: 'input_reset', seq, epoch }`) sent on `input-r` on handshake, epoch change, or focus loss.
- **Mouse:**
  - **Absolute integer remote display pixels** `[0..videoWidth-1, 0..videoHeight-1]`: `mouse_move`, `mouse_down`, `mouse_up`, `mouse_click` (`button`: `'left' | 'right' | 'middle' | 'back' | 'forward'`), `mouse_scroll` (`delta`, `deltaX?`).
- **Keyboard:**
  - `key_down`, `key_up`, `key_press` with lowercase agent key names (`'a'..'z'`, `'0'..'9'`, `'f1'..'f12'`, `'return'`, `'backspace'`, `'delete'`, `'tab'`, `'escape'`, `'space'`, `'up'|'down'|'left'|'right'`, `'shift'|'ctrl'|'alt'|'meta'`), `modifiers: string[]`, `capsLock: boolean`, optional `code`/`numLock`.
  - Unicode / IME / Paste: `{ type: 'type_text', text }` on `control` DC, chunked at `2000` UTF-16 code units. Agent replies `type_text_result` only on failure.
  - Windows SAS (Ctrl+Alt+Del): `{ type: 'send_sas' }` on `control` DC → `sas_result`.
  - Windows Lock (Win+L): `{ type: 'lock_workstation' }` on `control` DC → `lock_result`.
- **Multi-Monitor:**
  - `{ type: 'list_monitors' }` → `{ type: 'monitors', monitors: [{ index, name, width, height, x, y, isPrimary }] }`.
  - `{ type: 'switch_monitor', value: index }` → `{ type: 'monitor_switched', index, width, height, inputEpoch, geoEpoch, reason? }`. Viewer arms `GeometryHold` on resolution change and sends `{ type: 'request_keyframe' }`.
- **Clipboard v2 (`clipboard` DC):**
  - Agent sends `{ type: 'status', hostToViewer, viewerToHost, chunked: true, suppressesBaseline: true, changeNotices, maxTextBytes: 1048576, maxImageBytes: 8388608 }`.
  - Viewer replies `{ type: 'hello', chunked: true, changeNotices: true }`.
  - Payloads: `{ type: 'text', text }` (≤1 MiB), `{ type: 'image', image: base64, image_format: 'png'|'jpeg' }` (≤8 MiB); payloads >48 KiB split into `32 KiB` chunks (`{ type: 'chunk', id, seq, total, data }`). Agent sends `{ type: 'ack', hash }`.
- **Adaptive Bitrate:** Viewer sends `{ type: 'viewer_stats', rttMs, jitterMs, packetsLost, packetsLostDelta, packetsReceived, packetsReceivedDelta, framesReceived, framesDecoded, framesDropped, framesDroppedDelta, kbps, iceLocal, iceRemote }` every `1000ms` on `control`.

### 3.7 Reconnection, Revocation Lease & Clean Termination
- **No `restartIce()`:** Confirmed in both `apps/viewer` and `agent/internal/remote/desktop/session_webrtc.go:689-691`.
- **Reconnect Protocol:** Call `GET /api/v1/desktop-ws/:id/viewer/ice-servers` while `active` (sets 10s Redis reconnect intent → 20s server/agent grace window) → close old `RTCPeerConnection` → run full new offer/answer on the same `sessionId` (`3s` interval, `30s` timeout; `IceFailureBudget` caps never-connected failures at `2`).
- **Revocation Lease:** `POST /api/v1/desktop-ws/:id/viewer/lease/renew` every `25s` (`60s` TTL, `90s` grace on transient errors, immediate termination on `403`/`410`, `12h` hard cap).
- **Clean Termination:** Always call `POST /api/v1/desktop-ws/:id/viewer/end` (`2000ms` timeout) **before** closing `RTCPeerConnection` so `endReason` records `operator_ended`.

---

## 4. Reusable Components

### 4.1 Backend & Agent (100% Reused, Zero Changes)
All `/api/v1/remote/*` and `/api/v1/desktop-ws/*` routes, STUN/TURN credential minting, consent/policy/RLS/RBAC/revocation-lease enforcement, and the Go endpoint agent (`pion/webrtc/v4`) can be reused as-is with Breeze `v0.131.0`.

### 4.2 Extractable Pure-TypeScript Protocol Core (`apps/viewer/src/lib/`)
The following `apps/viewer/src/lib/` modules have **zero React and zero Tauri dependencies** and can be extracted into a shared workspace package (e.g., `packages/remote-protocol`) consumed by both `apps/viewer` and `apps/mobile` (since `apps/mobile/metro.config.js` already configures `watchFolders = [workspaceRoot]`):
- **Signaling & Lifecycle:** `api.ts`, `answerPoll.ts`, `iceTrickle.ts`, `iceFailure.ts`, `revocationLease.ts`, `sessionEnd.ts`, `sessionHangUp.ts`, `statsReporter.ts`.
- **Input & Geometry:** `inputSequencer.ts`, `reliableInput.ts`, `inputCapabilities.ts`, `inputSafety.ts`, `geometryHold.ts`, `pasteText.ts`, `blockLocalInput.ts`.
- **Clipboard:** `clipboardChunk.ts`, `clipboardSync.ts` (already decoupled via `LocalClipboardIO` dependency injection).

### 4.3 Existing `apps/mobile` Infrastructure Reused
- `coreRequest` (`api.ts`), `fetchWithAuthRefresh` (`authedFetch.ts`), `getServerUrl` (`serverConfig.ts`).
- `GestureHandlerRootView` + `react-native-gesture-handler` + `react-native-reanimated` + `expo-haptics`.
- `useNetworkConnected` (`@react-native-community/netinfo`), `ToastHost`, `theme/tokens.ts`, `AppLockGate`, `ApprovalGate`.
- Pure-logic `.test.ts` Vitest pattern (`vitest.config.ts`).

### 4.4 Why the Browser Viewer Cannot Be Reused
- **Confirmed:** `apps/web` has **no** browser WebRTC viewer to reuse (only a Tauri deep-link launcher and a `@novnc/novnc` fallback).
- Wrapping `apps/viewer`'s React web UI inside `@expo/dom-webview` or `react-native-webview` is **rejected** in favor of native mobile WebRTC (`react-native-webrtc`) because:
  1. iOS `WKWebView` imposes strict WebRTC media/autoplay/background restrictions and blocks background `navigator.clipboard` access without a DOM user gesture.
  2. WebView touch events conflict with native pinch-to-zoom, pan, momentum scrolling, and custom trackpad acceleration curves.
  3. iOS soft keyboards inside `WKWebView` fire unreliable `KeyboardEvent.key`/`code` values (often `'Unidentified'`) and cannot easily host a native sticky `Ctrl`/`Alt`/`Shift`/`Win`/`Esc` accessory bar without viewport thrashing.
  4. Native `RTCView` renders H.264 frames directly via Metal/CoreVideo on iOS and SurfaceView on Android with lower latency and power draw.

---

## 5. Required Dependencies & Licensing Analysis

### 5.1 New `apps/mobile` Dependencies
| Package | Purpose | Native Build Impact |
|---|---|---|
| `react-native-webrtc` | Native `RTCPeerConnection`, `RTCDataChannel`, `RTCView` (`objectFit="contain"`), `RTCSessionDescription`, `RTCIceCandidate`. | Requires Expo config plugin + custom dev client / EAS prebuild (cannot run in Expo Go). |
| `expo-screen-orientation` (`~57.x`) | Dynamic portrait/landscape unlock during remote desktop sessions while keeping phone tabs portrait-locked. | Standard Expo SDK 57 module. |
| `expo-keep-awake` (`~57.x`) | Prevents screen auto-lock/dimming during active remote viewing. | Standard Expo SDK 57 module. |
| `expo-clipboard` (`~57.x`) | Implements `LocalClipboardIO` for Clipboard Sync v2 (text & image). | Standard Expo SDK 57 module. |

### 5.2 Native Manifest & Expo Config Changes (`apps/mobile/app.json`)
- **`ios.supportsTablet`: `true`** — required for native iPad full-screen resolution, Stage Manager, and Split View.
- **`orientation`: `"default"`** — allows landscape/portrait rotation; `App.tsx` locks phones to `PORTRAIT_UP` at boot via `expo-screen-orientation` and unlocks `ALL_BUT_UPSIDE_DOWN` on iPads and inside the remote desktop viewer.
- **Permissions:** Viewer uses `recvonly` video/audio and does **not** capture local camera or microphone. Configure `react-native-webrtc` plugin without adding unused camera/mic prompts (or retain existing `NSMicrophoneUsageDescription` already present in `app.json` for voice features) and configure `AVAudioSession` playback category for optional remote audio.

### 5.3 Licensing Audit (Confirmed)
- **Root `LICENSE`:** **GNU Affero General Public License v3.0 (AGPL-3.0)**.
- **`ee/LICENSE`:** Breeze Commercial License (applies **only** to `ee/`; explicitly states code outside `ee/` is licensed under AGPL-3.0).
- **Mobile App Coverage:** `apps/mobile` is outside `ee/` and is governed by **AGPL-3.0**.
- **New Dependency Licenses:** `react-native-webrtc` (MIT), WebRTC native framework (BSD-3-Clause), `expo-*` packages (MIT). All are compatible with AGPL-3.0.
- **Distribution Note:** First-party App Store / Play Store distribution by the copyright holder (LanternOps, Inc.) is unaffected. Third-party forks distributing modified binaries through the Apple App Store must account for AGPL-3.0 copyleft obligations vs. App Store Terms of Service.

---

## 6. Recommended Implementation Approach

### 6.1 Navigation & Entry Point
1. **Device Details (`apps/mobile/src/screens/devices/DeviceDetailScreen.tsx`):**
   - Accept `navigation` prop in `DeviceDetailScreen` (`SystemsDeviceDetail`).
   - Add a primary `Connect` (`Remote Desktop`) `ActionButton` alongside `Reboot`, `Shutdown`, and `Wake`, enabled when `device.status === 'online'` or `'warning'`.
2. **Full-Screen Viewer Route (`RemoteDesktopScreen`):**
   - Register `RemoteDesktopSession` in `RootNavigator` (above `MainNavigator` so bottom tabs and `TimerBar` are hidden) with `presentation: 'fullScreenModal'`, `gestureEnabled: false`, and `headerShown: false`.
   - **Gate Coordination:** If `AppLockGate` activates (`inactive`/`background`), immediately release held keys/buttons (`input_reset` + `release_held_input`) and let `AppLockGate`'s privacy cover obscure the remote desktop frame in the OS app switcher. If `ApprovalGate` receives a push takeover during an active session, show a non-destructive banner or confirm before suspending the remote session.

### 6.2 Viewport, Zoom, Pan & Coordinate Mapping
- Render `RTCView` (`objectFit="contain"`) inside a `GestureDetector` (`react-native-gesture-handler`) + `Animated.View` (`react-native-reanimated`) supporting `1.0×` to `5.0×` pinch-to-zoom and clamped pan (`translateX`, `translateY`).
- **Coordinate Transform:** Convert screen touch `(tx, ty)` → invert current Reanimated `(scale, translateX, translateY)` → subtract `objectFit="contain"` letterbox offsets inside the container → scale proportionally to `[0..remoteWidth - 1, 0..remoteHeight - 1]` integer pixels.
- Respect `GeometryHold` during `monitor_switched` / `resolution_change` so touches are buffered/held until the new video dimensions arrive.

### 6.3 Dual Input Modes (ScreenConnect-Comparable)
Provide a one-tap toggle in the floating HUD, defaulting to **Virtual Trackpad** on iPhone/phones and **Direct Touchscreen** (or user preference) on iPad:

| Gesture | Virtual Trackpad Mode | Direct Touchscreen Mode |
|---|---|---|
| **1-finger drag** | Relative cursor move with velocity acceleration curve; local/remote cursor crosshair moves across screen; auto-pans viewport if cursor nears edge while zoomed. | Moves cursor to finger & drags (when Drag Lock is active) or pans zoomed viewport. |
| **1-finger tap** | Left click (`mouse_down` + `mouse_up` `'left'`) at current cursor `(x, y)`. | Moves cursor to tapped remote pixel `(x, y)` + left click. |
| **2-finger tap** | Right click (`'right'`) at current cursor `(x, y)`. | Right click at midpoint (or long-press with haptic feedback + visual ring). |
| **Long-press / Double-tap-hold** | Double-tap-and-hold enters left-button drag (`mouse_down` → `mouse_move` → `mouse_up`); also expose a dedicated **Drag Lock** toggle button. | Long-press (350ms + haptic) triggers right click (`'right'`). |
| **2-finger drag** | Vertical & horizontal scroll (`mouse_scroll` with `delta` & `deltaX`). | Pans zoomed viewport (or scrolls when at `1.0×` or in scroll lock). |
| **2-finger pinch** | Pinch-to-zoom (`1.0×–5.0×`) + pan. | Pinch-to-zoom (`1.0×–5.0×`) + pan. |

### 6.4 On-Screen Keyboard & Sticky Modifier Bar
- **Soft Keyboard:** Focus an off-screen/accessory `TextInput` to summon the native iOS/iPadOS/Android keyboard. Auto-pan the video canvas when the keyboard opens so the active cursor stays visible above the keyboard.
- **Text Routing:** Send committed text/autocorrect/dictation via `{ type: 'type_text', text }` on `control` DC (falling back to `key_press` synthesis when `typeText` is unsupported or on Linux non-ASCII); map Backspace/Enter directly to `key_press` (`'backspace'`, `'return'`).
- **Sticky Accessory Bar (docked above keyboard):**
  - **Modifiers:** `Ctrl`, `Alt`, `Shift`, `Win`/`Cmd` (`meta`) with 3-state sticky behavior: *Off → Latched (1 tap, consumed on next key) → Locked (double-tap, stays held)*. Always clear and send `input_reset` on keyboard dismiss, blur, or backgrounding.
  - **Special Keys:** `Esc`, `Tab`, `Del`, Arrow cluster, `F1–F12` drawer.
  - **OS Actions:** `Ctrl+Alt+Del` (`send_sas` on Windows), `Lock` (`lock_workstation` on Windows), `Release Stuck Keys` (`release_held_input`).

### 6.5 Orientation, iPad Full-Screen & Floating HUD
- Unlock orientation to `ALL_BUT_UPSIDE_DOWN` on mount via `expo-screen-orientation`, restore `PORTRAIT_UP` on unmount (on phones).
- Use `useWindowDimensions()` to recompute letterbox bounds dynamically on rotation and iPad Split View / Stage Manager resizes.
- **Collapsible Floating Pill HUD:** Semi-transparent, draggable edge pill containing: Input Mode toggle (Trackpad / Direct), Keyboard toggle, Special Keys / SAS menu, Monitor Picker (shown when `monitors.length > 1`), Clipboard sync sheet, Audio toggle (Windows), Quality/Bandwidth preset (`Auto`, `Cellular/Low`, `High`), Stats badge (`rttMs`, `kbps`), and **Disconnect** button.

### 6.6 Multi-Monitor Selection
- Send `{ type: 'list_monitors' }` immediately when `control` DC opens — **do not gate on `previewFeatures`** so multi-monitor works against `v0.131.0` production servers.
- Display monitor list (`name`, `width × height`, `Primary` badge). Selecting a monitor sends `{ type: 'switch_monitor', value: index }`, arms `GeometryHold`, resets zoom/pan to `1.0×`, and sends `{ type: 'request_keyframe' }`.

### 6.7 Automatic Reconnection & Secure Session Termination
- **Reconnection:** Subscribe to `NetInfo` and `RTCPeerConnection` state (`disconnected`/`failed`). When dropping mid-session:
  1. Release held input (`input_reset`).
  2. Call `GET /api/v1/desktop-ws/:id/viewer/ice-servers` (arms 10s Redis reconnect intent / 20s grace).
  3. Close old PC and execute full new offer/answer exchange on the same `sessionId` (`3s` interval, `30s` budget; `IceFailureBudget` caps never-connected failures at `2`).
- **Termination:** On user Disconnect, call `POST /api/v1/desktop-ws/:id/viewer/end` (2s bounded timeout) **before** closing `RTCPeerConnection` (`operator_ended`), clear in-memory Viewer JWT, stop `revocationLease` and `statsReporter` timers, release `expo-keep-awake`, and restore orientation.

---

## 7. Potential Compatibility Issues

1. **`v0.131.0` Missing `previewFeatures` (Confirmed):** `v0.131.0` `/desktop-ws/connect/exchange` does not return `previewFeatures`. Mobile must probe `list_monitors` directly on `control` DC open.
2. **H.264 Profile Negotiation on iOS (Confirmed constraint / Assumption to test):** Agent hardcodes `profile-level-id=4d001f` (Main Level 3.1) with no VP8/VP9 fallback. Must verify `react-native-webrtc` on iOS negotiates `4d001f` cleanly with `pion/webrtc/v4` (if iOS only advertises `42e01f`, test SDP fmtp compatibility).
3. **`react-native-webrtc` on Expo 57 / RN `0.86.3` (Assumption to test):** `apps/mobile` uses React Native `0.86.3` and React `19.3.1` with Reanimated 4.7. Must verify `react-native-webrtc` compiles and links cleanly under Xcode & Gradle in Phase 0.
4. **`ios.supportsTablet: true` Layout Impact (Confirmed config change):** Enabling iPad support affects all existing tabs (`Home`, `Systems`, `Tickets`, `Time`, `Auth`), requiring a responsive layout audit and App Store Connect iPad screenshots.
5. **No Mid-Session ICE Restart (Confirmed):** Network handoffs (Wi-Fi ↔ 5G) require a full offer/answer renegotiation inside the 20s grace window, causing a ~1–3s video pause.
6. **macOS `loginwindow` State (Confirmed):** macOS agents at the login window cannot stream WebRTC (`apps/viewer` falls back to VNC). Mobile v1 (WebRTC-only) must display a clear actionable message when `desktop_state: 'loginwindow'` arrives.
7. **Linux X11 Unicode Input (Confirmed):** Linux agents lack native Unicode string injection; `type_text` falls back to US-layout key synthesis and skips non-ASCII characters.
8. **iOS Background Suspension (Platform behavior):** iOS suspends WebRTC sockets shortly after backgrounding; sessions backgrounded longer than the 20s reconnect grace / 60s lease will end cleanly.
9. **Windows-Only Controls (Confirmed):** `send_sas`, `lock_workstation`, `block_local_input`, and `toggle_audio` are Windows-only; hide or disable them when `osType !== 'windows'`.
10. **Network-Isolated Devices (Confirmed):** Must honor `relayOnly: true` (`iceTransportPolicy: 'relay'`) and surface `409 isolation_relay_unavailable` / `isolation_relay_not_permitted` errors clearly.

---

## 8. Security Considerations

- **Zero Auth/Policy Bypass:** Uses standard `/api/v1/remote/sessions` (`authMiddleware` + `requirePermission('remote', 'access')` + `requireMfa()` + site scope + RLS + partner trust gate + device remote-access policy) and single-session Viewer JWT (`aud: 'breeze-viewer'`, 2h TTL).
- **Volatile Credential Hygiene:** Keep the Viewer JWT and TURN HMAC credentials strictly in volatile RAM; never persist them to `SecureStore` or `AsyncStorage`. Connect codes are 120s single-use atomic Redis tokens (`Cache-Control: no-store`).
- **Lost-Device & Revocation Enforcement:** `mdid` bound-device checks (`device_blocked`) + mandatory 25s `revocationLease` renewal (`403`/`410` terminates immediately, 90s grace on transient errors, 12h hard cap).
- **Tenant Isolation & RLS:** `remote_sessions` enforces `ENABLE + FORCE ROW LEVEL SECURITY` via `breeze_has_org_access(org_id)`, backed by app-layer `canAccessOrg`, `canAccessSite`, and `userId` ownership checks.
- **Consent & Transparency:** Respects org/partner `mode` (`off` / `notify` / `consent`), dynamic answer poll budgets (`15s` / `45s` / `87s`), and immediate termination on `consent_denied` or `ended_by_user`.
- **App Switcher Privacy & Stuck-Key Safety:** Coordinate with `AppLockGate` to cover remote desktop frames on `inactive`/`background` and immediately send `input_reset` + `release_held_input`.
- **Clipboard Policy Enforcement:** Enforce agent `status.hostToViewer` and `status.viewerToHost` flags; require explicit user action in the mobile UI to push/pull clipboard contents (never silently exfiltrate the iOS/Android clipboard).
- **Telemetry Redaction:** Never log or send SDP payloads, TURN credentials, connect codes, Viewer JWTs, `type_text` strings, or clipboard contents to Sentry or PostHog.

---

## 9. Phased Implementation Roadmap

### Phase 0: Feasibility Spike & Compatibility Verification
- Install `react-native-webrtc` in a spike branch of `apps/mobile`, run `expo prebuild` / EAS dev build on iOS (iPhone + iPad) and Android.
- Verify RN `0.86.3` / Expo `57` compilation and test H.264 `4d001f` WebRTC streaming + `input`/`control` DataChannels against a real Breeze `v0.131.0` agent over TURN.
- **Exit Criteria:** Live 30–60 FPS video renders in `RTCView` on iOS over cellular TURN with `<150ms` glass-to-glass latency.

### Phase 1: Core Session Lifecycle, Signaling & Live Streaming (Read-Only MVP)
- Extract pure-TS protocol modules from `apps/viewer/src/lib/` into `packages/remote-protocol` (or `apps/mobile/src/services/remote/`).
- Add `Connect` button to `DeviceDetailScreen.tsx` and full-screen `RemoteDesktopSession` route in `RootNavigator`.
- Implement session creation, connect-code exchange, ICE/TURN (`relayOnly` support), consent wait UI, `RTCView` streaming, `statsReporter`, `revocationLease` (25s), `expo-keep-awake`, `expo-screen-orientation` (portrait/landscape), and clean `/viewer/end` termination.
- **Exit Criteria:** Operator can connect from Device Details, view live desktop in portrait/landscape, and disconnect cleanly with `operator_ended` in session history.

### Phase 2: Interactive Input — Trackpad, Direct Touch, Zoom/Pan & Keyboard
- Implement `input` + `input-r` reliable sequencing (`inputSequencer`, `reliableInput`, `geometryHold`).
- Build Reanimated + Gesture Handler pinch-to-zoom (`1.0×–5.0×`), pan, and exact coordinate-mapping math.
- Implement **Virtual Trackpad** mode and **Direct Touchscreen** mode (left/right click, drag, 2-finger scroll).
- Build on-screen keyboard integration (`type_text` + fallback), sticky modifier bar (`Ctrl`, `Alt`, `Shift`, `Win`, `Esc`, arrows, `F1–F12`), and Windows `send_sas` / `lock_workstation`.
- **Exit Criteria:** Full interactive mouse and keyboard control on iPhone and iPad with zero stuck keys.

### Phase 3: Multi-Monitor, iPad Full-Screen, Clipboard & Reconnection Hardening
- Implement `list_monitors` / `switch_monitor` UI and `GeometryHold` handling.
- Enable `ios.supportsTablet: true`, audit existing mobile screens for iPad layouts, and polish iPad full-screen HUD + Stage Manager resize handling.
- Implement automatic reconnection (`NetInfo` Wi-Fi ↔ cellular handoff + 20s grace + `IceFailureBudget`), `AppLockGate`/`ApprovalGate` coordination, Clipboard Sync v2 (`expo-clipboard`), and optional Windows audio toggle.
- **Exit Criteria:** Multi-monitor switching, cellular handoff recovery, and iPad full-screen UX pass soak testing.

### Phase 4: Android Parity & Production Release Readiness
- Validate Android `SurfaceViewRenderer` H.264 hardware decoding across target devices, Android back-gesture handling, and soft-keyboard behavior.
- Run full acceptance suite against Breeze `v0.131.0` (`https://breezermm.bmrsystems.net` staging/test org), verify App Store / Play Store metadata & iPad screenshots, and confirm zero regressions in `pnpm --filter breeze-mobile test` and `typecheck`.

---

## 10. Acceptance Testing Criteria

1. **Connection, Auth & Tenancy:**
   - [ ] Authorized user with `remote:access` + `devices:read` + satisfied MFA connects from `DeviceDetailScreen` to an online device on Breeze `v0.131.0`.
   - [ ] User without `remote:access`, outside allowed `siteId`, or on a parked/policy-disabled device receives a clear error without creating an orphan session.
   - [ ] Cellular-only connection traverses coturn TURN relay (`https://breezermm.bmrsystems.net`).
   - [ ] Network-isolated device enforces `iceTransportPolicy: 'relay'` (`relayOnly: true`) and surfaces `409` errors cleanly if relay is unavailable.
2. **Consent & Policy:**
   - [ ] `notify` and `consent` modes wait up to `45s` / `87s` respectively; denying consent on the endpoint terminates cleanly with a clear message.
   - [ ] Clipboard sync respects `hostToViewer: false` / `viewerToHost: false` policy flags.
3. **Video, Orientation & iPad Full-Screen:**
   - [ ] Live H.264 stream renders smoothly in portrait and landscape on iPhone and edge-to-edge full-screen on iPad (`supportsTablet: true`).
   - [ ] Pinch-to-zoom (`1.0×–5.0×`) and pan remain smooth at 60 FPS UI frame rate without drifting touch coordinates.
4. **Interactive Input:**
   - [ ] Virtual Trackpad mode: cursor movement, 1-finger tap (left click), 2-finger tap (right click), double-tap-hold / Drag Lock (drag), and 2-finger scroll work accurately.
   - [ ] Direct Touchscreen mode: tap-to-click, long-press right click, and drag work accurately even when zoomed in.
   - [ ] On-screen keyboard types ASCII and Unicode (`type_text`) without obscuring the cursor; `Ctrl`, `Alt`, `Shift`, `Win`, `Esc`, and `Ctrl+Alt+Del` (`send_sas` on Windows) work as expected.
   - [ ] Backgrounding or disconnecting releases all held keys/buttons (`input_reset` / `release_held_input`) with zero stuck modifiers on the remote host.
5. **Multi-Monitor:**
   - [ ] Devices with 2+ displays list all monitors and switch cleanly (`switch_monitor`), adjusting aspect ratio and click coordinates accurately after `monitor_switched`.
6. **Reconnection & Termination:**
   - [ ] Switching between Wi-Fi and 5G/LTE mid-session triggers automatic reconnect within the 20s grace window without creating a duplicate session.
   - [ ] Tapping Disconnect calls `/viewer/end` before closing `RTCPeerConnection`, recording `operator_ended` in session history.
   - [ ] Revoking user/session permissions mid-session terminates the viewer within the 25s `revocationLease` interval.
   - [ ] Backgrounding the app triggers `AppLockGate` privacy cover so remote screen contents are hidden in the OS app switcher.
7. **Regression:**
   - [ ] All existing mobile tabs (`Home`, `Systems`, `Tickets`, `Time`), `ApprovalGate`, `AppLockGate`, `pnpm --filter breeze-mobile test`, and `pnpm --filter breeze-mobile typecheck` pass with zero regressions.
