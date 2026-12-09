# Breeze Mobile — MacBook iOS Build & Physical Device Test Guide

**Branches:**
- Phase 1 (view-only checkpoint): `feature/ios-remote-desktop`
- Phase 2 (interactive input & adaptive layouts): `feature/ios-remote-input`
- Phase 3 (reconnection, clipboard & quality): `feature/ios-remote-reliability`

**Target Production Server:** `https://breezermm.bmrsystems.net` (Breeze `v0.131.0`, TURN enabled)  
**Scope:** iOS & iPadOS remote desktop (`apps/mobile`)

---

## 0. Step-by-Step MacBook Verification Sequence

Follow these 10 steps in order so each phase is validated independently:

1. **Clone the repository** from `origin` (`https://github.com/brejzek/breezermm.git`).
2. **Check out Phase 1:** `git checkout feature/ios-remote-desktop`
3. **Install dependencies:** `nvm use && pnpm --filter breeze-mobile... install`
4. **Generate the native iOS project:** `cd apps/mobile && EXPO_PUBLIC_API_URL=https://breezermm.bmrsystems.net npx expo prebuild --platform ios --clean`
5. **Configure Xcode signing:** Open `apps/mobile/ios/BreezeRMM.xcworkspace`, select your paid Apple Developer Team (or export `BREEZE_IOS_BUNDLE_ID` before prebuild).
6. **Install on a physical iPhone:** Connect iPhone with Developer Mode enabled and run `EXPO_PUBLIC_API_URL=https://breezermm.bmrsystems.net npx expo run:ios --device` (or ⌘R in Xcode).
7. **Verify authentication & live remote video:** Sign in + complete MFA on `https://breezermm.bmrsystems.net`, tap **Connect Desktop**, and confirm H.264 video renders over Direct LAN and cellular TURN.
8. **Switch to Phase 2 & verify interactive controls:**
   ```bash
   git checkout feature/ios-remote-input
   pnpm --filter breeze-mobile... install
   cd apps/mobile && EXPO_PUBLIC_API_URL=https://breezermm.bmrsystems.net npx expo prebuild --platform ios --clean
   npx expo run:ios --device
   ```
   Verify Virtual Trackpad, Direct Touch, pinch-zoom, keyboard/modifiers, `Ctrl+Alt+Del` (`send_sas`), and multi-monitor switching (Section 11).
9. **Switch to Phase 3 & verify clipboard, quality & reconnection:**
   ```bash
   git checkout feature/ios-remote-reliability
   pnpm --filter breeze-mobile... install
   cd apps/mobile && EXPO_PUBLIC_API_URL=https://breezermm.bmrsystems.net npx expo prebuild --platform ios --clean
   npx expo run:ios --device
   ```
   Verify Copy/Paste clipboard sync, quality presets (`Auto`/`Cellular`/`Balanced`/`High`), and Wi-Fi ↔ 5G automatic reconnection (Section 12).
10. **Validate adaptive layouts** on Standard iPhone, iPhone Pro/Pro Max, iPhone Duo folded/unfolded (when hardware/tooling available), and iPad (portrait, landscape, Split View, Stage Manager).

---

## 1. Required macOS Toolchain Versions

| Tool | Required Version | Notes |
|---|---|---|
| **macOS** | Sequoia 15+ (or Sonoma 14.5+ matching Xcode 16) | Required for iOS 18+ SDK & physical device pairing |
| **Xcode** | **16.x** (with iOS 18+ Platform SDK installed) | Open Xcode once after install to accept license & install components |
| **CocoaPods** | **1.15.x or 1.16.x** (`gem install cocoapods` or `brew install cocoapods`) | Required for `react-native-webrtc` (`WebRTC-SDK`) & Expo pods |
| **Node.js** | **22.23.4** (per `.nvmrc`; `>=22.22.2`) | Avoids `ERR_PNPM_UNSUPPORTED_ENGINE` from `jsdom@30.1.3` |
| **pnpm** | **10.34.5** (`corepack enable` or `npm i -g pnpm@10.34.5`) | Matches root `package.json` `packageManager` |
| **Watchman** | Latest (`brew install watchman`) | Recommended for Metro file watching on macOS |

---

## 2. Repository Checkout & Dependency Installation

```bash
git clone <your-repo-url> breeze
cd breeze
git fetch origin
git checkout feature/ios-remote-desktop

# Ensure Node 22.23.4 is active (nvm / fnm)
nvm use

# Install mobile workspace dependencies
pnpm --filter breeze-mobile... install

# Verify TypeScript and Vitest unit tests pass before generating iOS project
pnpm --filter breeze-mobile typecheck
pnpm --filter breeze-mobile test
```

---

## 3. Expo iOS Prebuild & CocoaPods Setup

`apps/mobile/ios/` is gitignored and generated fresh on macOS via Expo Continuous Native Generation (CNG).

```bash
cd apps/mobile

# Optional: set a development bundle ID if you do not have provisioning
# access to com.breeze.rmm (see Section 5 below)
export BREEZE_IOS_BUNDLE_ID="com.<your-org>.breeze.rmm.dev"

# Optional: if testing a self-hosted domain for Associated Domains
export BREEZE_ASSOCIATED_DOMAINS="breezermm.bmrsystems.net"

# Required for release-mode builds; recommended for dev builds too
export EXPO_PUBLIC_API_URL="https://breezermm.bmrsystems.net"

# Generate ios/ Xcode project and run pod install
npx expo prebuild --platform ios --clean
```

If you need to re-run CocoaPods manually later:
```bash
cd apps/mobile/ios
pod install --repo-update
```

---

## 4. Xcode Workspace Location

After `expo prebuild --platform ios`, open the **workspace** (never the `.xcodeproj`):

```
apps/mobile/ios/BreezeRMM.xcworkspace
```

> Note: The exact `.xcworkspace` filename matches `expo.name` sanitized (`BreezeRMM.xcworkspace`). Verify with `ls apps/mobile/ios/*.xcworkspace`.

---

## 5. Development Signing & Bundle Identifier Requirements

1. **Production Bundle ID (`com.breeze.rmm`):**
   - Configured in `apps/mobile/app.json` (`ios.bundleIdentifier: "com.breeze.rmm"`).
   - `apps/mobile/eas.json` lists Apple Team ID `D8W6N2JYMA`.
2. **Local Development Bundle ID Override:**
   - `apps/mobile/app.config.js` supports `BREEZE_IOS_BUNDLE_ID`. If your personal/dev Apple Developer team cannot provision `com.breeze.rmm`, export `BREEZE_IOS_BUNDLE_ID` **before** running `npx expo prebuild --platform ios --clean`.
   - In Xcode → **BreezeRMM** target → **Signing & Capabilities**:
     - Select your **Team**.
     - Ensure **Automatically manage signing** is checked.

---

## 6. Device Attestation & Entitlement Considerations

`apps/mobile/app.json` declares two Apple entitlements that affect local signing:

1. **Apple App Attest (`com.apple.developer.devicecheck.appattest-environment: "production"`):**
   - Implemented in `apps/mobile/modules/breeze-attestation/ios/BreezeAttestationModule.swift`.
   - Requires a paid Apple Developer Program account (free Personal Team accounts cannot provision App Attest entitlements).
   - **Important:** Do **not** strip this entitlement in committed code. If a free Personal Team blocks local signing in Xcode, temporarily inspect/test only on a paid Apple Developer Team, or verify whether your Team supports App Attest in **Signing & Capabilities**.
   - Note that the app's `ensureApproverDevice` flow in `RootNavigator.tsx` fails open for non-approver actions if attestation is unavailable, while L4 PAM/UAC approvals require hardware attestation.
2. **Associated Domains (`webcredentials:us.2breeze.app`, `webcredentials:eu.2breeze.app`):**
   - Also requires a paid Apple Developer Team provisioning profile with the **Associated Domains** capability enabled.

---

## 7. Installing & Running on a Physical iPhone / iPad

1. Connect your physical iPhone (or iPad) via USB-C/Lightning and trust the MacBook.
2. Enable **Developer Mode** on the iPhone (`Settings → Privacy & Security → Developer Mode`).
3. Start Metro bundler in one terminal:
   ```bash
   cd apps/mobile
   EXPO_PUBLIC_API_URL=https://breezermm.bmrsystems.net npx expo start --dev-client
   ```
4. Build and install to the connected iPhone either via CLI:
   ```bash
   cd apps/mobile
   EXPO_PUBLIC_API_URL=https://breezermm.bmrsystems.net npx expo run:ios --device
   ```
   Or in Xcode (`apps/mobile/ios/BreezeRMM.xcworkspace`):
   - Select your physical iPhone as the run destination.
   - Press **⌘R** (Product → Run).
5. On first launch on the iPhone:
   - Tap **Select Server** / enter `https://breezermm.bmrsystems.net` (or sign in directly if `EXPO_PUBLIC_API_URL` is set).
   - Complete login + MFA challenge as normal.

---

## 8. Direct WebRTC & TURN Connectivity Test Procedures

### Test A: Direct LAN / Wi-Fi WebRTC
1. Connect both the iPhone and an authorized internal test workstation (running Breeze Agent `v0.131.0`) to the same LAN/Wi-Fi.
2. Open the **Systems** tab → select the test workstation → tap **Connect Desktop**.
3. Observe the status progression:
   - `Creating remote session…` → `Authorizing viewer session…` → `Fetching ICE & TURN configuration…` → `Gathering network candidates…` → `Connecting to <device>…` → `Negotiating H.264 video stream…` → `Connected`.
4. Verify the top HUD metrics badge reports `DIRECT` (or `RELAY` if NAT hairpinning forces TURN), along with `FPS`, `RTT (ms)`, `kbps`, and `init Xs`.

### Test B: TURN-Relayed Cellular Connectivity
1. Disable Wi-Fi on the iPhone so it uses **5G / LTE cellular data** only.
2. Tap **Connect Desktop** on the same authorized test workstation.
3. Verify the connection establishes through `breezermm.bmrsystems.net` TURN relay, HUD shows `RELAY`, and live video streams smoothly.

### Test C: Consent, Permission Denial & Clean Termination
1. **End-User Consent:** On a device/org configured with `promptMode = 'consent'`, tap **Connect Desktop**:
   - Verify mobile UI shows `Waiting for user approval on <device>…`.
   - Test **Allow** → video starts.
   - Test **Deny** → mobile UI shows terminal **Session Ended** card with `Close` only (no `Retry`).
2. **Clean Termination:** Tap red **Disconnect** → verify Breeze Web Dashboard (`Remote Access → Session History`) records `endReason: operator_ended` (not `peer_disconnected`).
3. **Background Privacy:** Switch apps / open iOS App Switcher while connected → verify the remote desktop video is hidden behind `"Remote session protected while in background"` / `AppLockGate` cover.

---

## 9. H.264 Decoding Verification

The Breeze Go agent (`agent/internal/remote/desktop/session_webrtc.go`) hardcodes H.264 Main Profile Level 3.1 (`profile-level-id=4d001f;packetization-mode=1;level-asymmetry-allowed=1`) with no VP8/VP9 fallback.

To verify iOS VideoToolbox negotiation:
1. Run the app from Xcode so native WebRTC logs appear in the Xcode Debug Console.
2. Connect to a Windows or macOS workstation and confirm:
   - `RTCView` renders live desktop frames (not a black screen).
   - Rotate the iPhone between portrait and landscape — `objectFit="contain"` scales without cropping or freezing.
   - Test on an iPad in full screen (`supportsTablet: true`) and verify crisp scaling.
3. Record baseline metrics from the HUD (`init` time, `FPS`, `RTT`, `kbps`) for both Direct and TURN sessions.

---

## 10. Troubleshooting

| Symptom | Likely Cause & Fix |
|---|---|
| `Command PhaseScriptExecution failed` / Sentry DSN error on Archive | Release builds in `app.config.js` require `SENTRY_DSN` and `EXPO_PUBLIC_API_URL`. Use **Debug** configuration for dev testing, or export both env vars. |
| Xcode signing fails on `App Attest` or `Associated Domains` | Free Personal Apple Team doesn't support these entitlements. Sign with a paid Apple Developer Team and set `BREEZE_IOS_BUNDLE_ID`. |
| `pod install` fails on `WebRTC-SDK` | Run `pod repo update && pod install` inside `apps/mobile/ios`. Ensure Xcode Command Line Tools (`xcode-select -p`) are set. |
| Black video / ICE failed on cellular | Verify `https://breezermm.bmrsystems.net` TURN UDP/TCP ports (`3478` / `5349`) are reachable from carrier network, and inspect `GET /api/v1/desktop-ws/:id/viewer/ice-servers` response. |
| `RTCView` stays black after `Connected` | Inspect Xcode console for H.264 `4d001f` fmtp negotiation warnings between iOS WebRTC and `pion/webrtc/v4`. |

---

## 11. Phase 2 Physical-Device & Adaptive Verification Matrix (`feature/ios-remote-input`)

Run these checks on `feature/ios-remote-input` after Phase 1 live video is confirmed:

1. **Device & Adaptive Display Coverage:**
   - **Standard iPhone & iPhone Pro/Pro Max:** Verify portrait + landscape rotation, collapsible floating toolbar inside Dynamic Island / Home Indicator safe areas, and Virtual Trackpad default.
   - **iPhone Duo (folded & unfolded, when supported hardware or official tooling is available):** Verify compact outer display → expanded inner display transition preserves the active WebRTC session (no reconnect/new session), recalculates letterboxing, preserves zoom center, and unlocks the optional Dedicated Trackpad Dock.
   - **iPad (mini / Air / Standard / Pro):** Verify full-screen edge-to-edge layout, Direct Touch default, Split View & Stage Manager window resizing without dropping the session, and responsive width on Login / Device Details.
2. **Interactive Mouse & Touch Controls:**
   - **Virtual Trackpad:** 1-finger move (with acceleration), tap (left click), double-tap, 2-finger tap (right click), 2-finger scroll, double-tap-and-hold drag, Drag Lock toggle, and edge auto-panning while zoomed.
   - **Direct Touch:** Tap-to-click, long-press right-click, pinch-to-zoom (`1×–5×`), pan, and verify clicks in letterbox bars are ignored.
3. **Keyboard & Special Keys:**
   - Software keyboard text entry (ASCII + Unicode via `type_text`), Backspace, Enter, Esc, Tab, Del, Arrows, F1–F12, sticky `Ctrl`/`Alt`/`Shift`/`Win` (`off` → `latched` → `locked`), `Ctrl+Alt+Del` (`send_sas` on Windows), `Lock PC`, and `Release Stuck Keys`.
4. **Multi-Monitor Switching:**
   - On a multi-display workstation, open the Monitor Picker, verify monitor names/dimensions/Primary badge, switch monitors, and confirm coordinates align accurately after `monitor_switched`.
5. **Security & Backgrounding:**
   - Background the app mid-drag or with a modifier latched → verify held keys/buttons are released and the video stream is hidden behind the privacy shield in the iOS App Switcher.

---

## 12. Phase 3 Physical-Device Verification Matrix (`feature/ios-remote-reliability`)

Run these checks on `feature/ios-remote-reliability`:

1. **Automatic Reconnection (Wi-Fi ↔ Cellular Handoff):**
   - Connect over Wi-Fi, then toggle Wi-Fi off on the iPhone so it switches to 5G/LTE.
   - Verify the **Reconnecting… Input paused** banner appears, remote input is suppressed, and the stream resumes on the **same session ID** within the 20s server grace window without creating a duplicate session in Breeze Session History.
2. **Clipboard Synchronization v2:**
   - Copy text on the remote workstation → tap **Copy** in the mobile toolbar → verify text pastes into iOS Notes.
   - Copy text on the iPhone → tap **Paste** in the mobile toolbar → verify text arrives on the remote workstation.
   - Verify **Copy** / **Paste** buttons are hidden when disabled by org/agent clipboard policy.
3. **Connection Quality & ABR:**
   - Cycle **Qual** (`Auto` → `Cellular` → `Balanced` → `High`) and tap **Keyframe** → verify HUD displays `DIRECT`/`TURN`, `FPS`, `RTT`, and `% loss`.
4. **Revocation & Logout Cleanup:**
   - End/revoke the session from the Breeze web dashboard mid-session → verify mobile terminates cleanly without attempting to reconnect.
