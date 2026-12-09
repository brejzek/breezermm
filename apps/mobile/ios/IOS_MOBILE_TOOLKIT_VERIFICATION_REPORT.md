# BMR Breeze RMM iOS Mobile Toolkit Verification Report

Date: 2026-12-08. Branch: `feature/ios-remote-reliability`.
Release under verification: **BMR Breeze RMM `1.0.0 (2)`** (`net.bmrsystems.breezermm`, Apple Team `H6BG2XF96D`, scheme `BreezeRMM`).
Preserved baseline checkpoint: `d32a3e132` (`1.0.0 (1)` archive and IPA preserved untouched).

## 1. Scope and source inventory

This verification covers the full iOS/iPadOS usability toolkit update across Phases A–I:

| Feature area | Primary source and test files (relative to `apps/mobile`) |
| --- | --- |
| Floating virtual mouse (Phase A) | `src/screens/remote/VirtualMouseOverlay.tsx`, `src/services/remote/virtualMouse.ts`, `src/screens/remote/FloatingToolbar.tsx`, `src/screens/remote/RemoteDesktopScreen.tsx`, `src/services/remote/virtualMouse.test.ts`, `src/screens/remote/remoteDesktopWorkletSafety.test.ts` |
| Independent remote terminal (Phases B–C) | `src/screens/terminal/TerminalScreen.tsx`, `src/screens/terminal/terminalHtml.ts`, `src/screens/terminal/xtermAssets.generated.ts`, `src/services/terminal/TerminalSession.ts`, `src/services/terminal/protocol.ts`, `scripts/build-terminal-assets.mjs`, `src/services/terminal/TerminalSession.test.ts`, `src/services/terminal/protocol.test.ts`, `src/screens/terminal/terminalHtml.test.ts` |
| Independent remote file browser (Phases D–E) | `src/screens/files/RemoteFilesScreen.tsx`, `src/services/files/fileApi.ts`, `src/services/files/fileModel.ts`, `src/services/files/fileApi.test.ts`, `src/services/files/fileModel.test.ts` |
| Redesigned Device Details & shared gating/privacy (Phases F–G) | `src/screens/devices/SupportToolActions.tsx`, `src/screens/devices/DeviceDetailScreen.tsx`, `src/navigation/MainNavigator.tsx`, `src/services/supportToolAccess.ts`, `src/services/supportToolAccess.test.ts`, `src/lib/useSupportToolAccess.ts`, `src/lib/remoteToolPrivacy.ts`, `src/lib/remoteToolPrivacy.test.ts`, `src/lib/useRemoteToolPrivacy.ts`, `App.tsx` |
| Companion implementation reports | `ios/IOS_VIRTUAL_MOUSE_IMPLEMENTATION_REPORT.md`, `ios/IOS_REMOTE_TERMINAL_IMPLEMENTATION_REPORT.md`, `ios/IOS_REMOTE_FILE_BROWSER_IMPLEMENTATION_REPORT.md`, `ios/IOS_DISTRIBUTION_READINESS_REPORT.md` |

All six required native Expo pods (`ExpoClipboard`, `ExpoDocumentPicker`, `ExpoDomWebView`, `ExpoFileSystem`, `ExpoHaptics`, `ExpoSharing`) were already linked in `ios/Podfile.lock`; no `pod install` or destructive Expo prebuild was performed.

## 2. Static checks and automated test suite

Executed under the pinned Node toolchain (`v22.23.4` at `/Users/brejzek/Library/Developer/BMR/toolchains/node-v22.23.4-darwin-arm64/bin/node`) after all live bug fixes and the `1.0.0 (2)` build-number increment:

| Check | Command | Actual result |
| --- | --- | --- |
| TypeScript | `npm run typecheck` (`tsc --noEmit`) | **Passed** (0 errors) |
| Release preflight | `npm run preflight` (with `SENTRY_DISABLE_AUTO_UPLOAD=true` and explicit local Sentry opt-out) | **Passed** (`preflight: OK`, expected opt-out warning) |
| Full mobile unit & regression suite | `npm run test` (`vitest run`) | **Passed** — **204/204 test files passed, 2,535 passed, 3 skipped (2,538 total)** |

## 3. Integration defects discovered and fixed during live testing

1. **Terminal WebSocket ticket `User-Agent` mismatch (`ua_mismatch`)** — fixed in `apps/mobile/src/services/terminal/TerminalSession.ts` with regression coverage in `TerminalSession.test.ts`:
   - **Root cause**: `apps/api/src/services/remoteSessionAuth.ts` enforces strict `record.uaHash === hashUa(caller.userAgent)` validation when consuming a single-use WS ticket. On iOS, `fetch` (`NSURLSession`) sends a `CFNetwork` `User-Agent` on `POST /remote/sessions/:id/ws-ticket`, whereas React Native's `RCTWebSocketModule`/`SRWebSocket` omits `User-Agent` on the WebSocket upgrade request unless explicitly provided in `new WebSocket(url, undefined, { headers })`.
   - **Fix**: Exported `TERMINAL_WS_USER_AGENT = 'BreezeRMM-iOS-Terminal/1.0'` and passed `{ 'User-Agent': TERMINAL_WS_USER_AGENT }` on both `POST /remote/sessions/:id/ws-ticket` and `new WebSocket(url, undefined, { headers: { 'User-Agent': TERMINAL_WS_USER_AGENT } })`. Server-side IP and User-Agent ticket validation remains 100% enforced with zero backend changes.
2. **React key uniqueness in File Browser drive/breadcrumb lists** — fixed in `apps/mobile/src/screens/files/RemoteFilesScreen.tsx`:
   - Updated the internal `button` helper to accept an optional `key?: string` prop and passed unique keys for rendered drives and breadcrumbs.

## 4. Live standalone Release Simulator verification

Verified on booted **iPhone 17 Simulator (iOS 27.2)** running a standalone Release Simulator build (embedded Hermes v98 `main.jsbundle`, embedded `WebRTC.framework`, zero Metro server running), signed in interactively by the user, targeting an authorized internal Windows 11 Pro 24H2 test endpoint:

| Area | Live verification result | Evidence screenshot (`apps/mobile/ios/build/verification-screenshots/`) |
| --- | --- | --- |
| Device Details toolkit hub | Primary actions (`Remote Desktop`, `Terminal`, `File Browser`) enabled via authoritative server permissions and rendered cleanly (`112.7x90.7` pt cards, well above 44pt minimum) | `01-device-details.png` |
| Floating virtual mouse (Remote Desktop) | Connected `DIRECT · 3–9ms`; toggled overlay via toolbar `Mouse`; verified `>=44pt` controls (`Move`, `Fold`, `Hide`, `Left`, `Scroll wheel`, `Right`, `Double`, `Drag`, `Mouse settings`); verified live Right/Left/Middle clicks against remote desktop; confirmed shared `Drag: On` synchronization across toolbar and overlay; opened mouse settings; disconnected cleanly | `05-remote-virtual-mouse.png`, `05b-remote-right-click.png`, `05c-remote-mouse-settings.png` |
| Independent interactive remote terminal | Loaded bundled xterm.js 6.0.0 + FitAddon 0.11.0 via static `data:` URI under nonce CSP in `@expo/dom-webview` WKWebView; connected independently without starting remote desktop; received live Windows PowerShell banner and prompt (`PS C:\WINDOWS\system32>`, verified via OCR); verified `Keyboard` focus, live `Ctrl+C` (rendered second prompt line), `Tab`, and clean `Disconnect` + `Close` | `02-terminal-live.png` |
| Independent remote file browser | Connected independently without desktop or terminal session; enumerated live drives (system drive `C:\` plus mapped network mount); listed `C:\`; navigated into `C:\inetpub` with updated breadcrumbs (`C:\`, `inetpub`); opened `New folder` modal and verified empty-name validation rejection; closed cleanly without mutating remote files | `03-files-browser.png` |

Screenshots are stored locally in ignored `apps/mobile/ios/build/verification-screenshots/` to keep internal endpoint details out of git history.

## 5. Signed Release `1.0.0 (2)` build, archive, IPA, and physical iPhone installation

All three `1.0.0 (2)` binary outputs were built with pinned Node `v22.23.4`, `SENTRY_DISABLE_AUTO_UPLOAD=true`, and automatic signing for Team `H6BG2XF96D`, and independently verified:

| Artifact | Verification result | Location / details |
| --- | --- | --- |
| Direct-install Release `.app` | `codesign --verify --deep --strict` passed; `H6BG2XF96D.net.bmrsystems.breezermm`; `appattest-environment=production`; `aps-environment=development`; `get-task-allow=true`; registered iPhone included; Hermes v98 `8,164,240` bytes; `Frameworks/WebRTC.framework` present | `build/distribution/bmr-ios-signed-release-1.0.0-2-verification.json` |
| Local Release archive | `xcodebuild ... archive` succeeded; identical `main.jsbundle` SHA-256 (`066e1bef831c621104492308670ba98d533d5f5d207db43cbe62c779c50192cb`) | `build/distribution/BMRBreezeRMM-1.0.0-2.xcarchive` (`bmr-ios-local-archive-1.0.0-2-verification.json`) |
| Local-only internal-TestFlight IPA | `xcodebuild -exportArchive` succeeded (`method=app-store-connect`, `destination=export`, `testFlightInternalTestingOnly=true`, `uploadSymbols=false`); `aps-environment=production`; `get-task-allow=false`; `beta-reports-active=true`; identical `main.jsbundle` SHA-256; **20,348,131 bytes**, SHA-256 `fdae6ad676b35940eb0c1397826bdab16a8fe9e8774f4ec20a13b102307d7bc9` | `build/distribution/TestFlightInternal-1.0.0-2/BreezeRMM.ipa` (`bmr-ios-store-ipa-1.0.0-2-verification.json`, `SHA256SUMS`) |
| Preserved `1.0.0 (1)` baseline | Verified untouched (`BMRBreezeRMM-1.0.0-1.xcarchive` and `TestFlightInternal/BreezeRMM.ipa` SHA-256 `0800c9c9d445b92d84204f0dfa2c8b9597df110e54df6e112d7e2a38a1b062fa`) | `build/distribution/SHA256SUMS`, commit `d32a3e132` |
| Physical iPhone install & launch | Installed via `xcrun devicectl device install app` onto **Bailey’s iPhone** (`iPhone19,4`, iOS `27.2.1`) and launched via `devicectl` with no Metro server on port `8081`; subsequent `devicectl device info processes` confirmed running process | `/private/tmp/bmr-ios-release-1.0.0-2-install.json`, `/private/tmp/bmr-ios-release-1.0.0-2-launch.json` |
| App Store Connect / TestFlight upload | **Not performed** (explicit user approval required) | Local artifacts only |

## 6. Known limitations and remaining physical-device QA

- **Simulator pasteboard limitation**: `xcrun simctl pbcopy` did not propagate into the iOS Simulator pasteboard while host clipboard synchronization was active, so live terminal testing verified prompt output, `Keyboard` focus, `Ctrl+C`, `Tab`, and clean teardown rather than pasted multi-character commands.
- **No remote file mutations performed**: Live Simulator file browser checks validated drive enumeration, directory traversal, breadcrumbs, and dialog validation without creating, modifying, or deleting files on the endpoint.
- **Physical-device QA remaining on `Bailey’s iPhone` (and iPad / iPhone Duo)**:
  - Virtual mouse: scroll wheel speed/direction, drag-move across windows, touch isolation vs. direct touch/trackpad, preference persistence across app relaunch, keyboard/toolbar auto-collapse, and background/revocation release.
  - Remote terminal: typed interactive PowerShell and Unix shell commands, `Ctrl+D`/`Ctrl+Z`, full-screen terminal apps, hardware/floating keyboard, text selection + explicit Copy/Paste confirmation modal, font scaling, adaptive resize, background/logout/revocation cleanup, and fresh-session reconnect.
  - Remote file browser: harmless end-to-end test inside a dedicated temporary folder covering `mkdir`, native Files picker upload (`<=4 MiB`), download/export via share sheet (`<=1 MiB`), preview (`<=64 KiB`), rename, copy, move, confirmed delete to agent trash, and background temporary-cache cleanup.
  - Adaptive layouts: iPad Split View / Stage Manager (`>=900pt` split preview in File Browser), iPhone Duo fold/unfold, all four orientations, and safe-area asymmetry.
- **Server-side / distribution gates unchanged**: Hardware attestation rejection (`APPLE_APP_ATTEST_APP_ID`), AASA `webcredentials`, APNs sender config, and licensing/TestFlight approval remain documented in `IOS_DISTRIBUTION_READINESS_REPORT.md`. No production server or endpoint agent configuration was modified.
