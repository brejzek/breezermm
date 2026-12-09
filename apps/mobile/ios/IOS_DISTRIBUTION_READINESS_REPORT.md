# BMR Breeze RMM iOS distribution readiness

Updated: 2026-12-08. Branch: `feature/ios-remote-reliability`.

**Signed physical-device Release, local archive and internal-TestFlight IPA export succeeded. The Release is installed and launches on Bailey’s iPhone; the user confirms remote access works. Critical approvals remain blocked by rejected hardware attestation. Nothing was uploaded to App Store Connect, and no production server or endpoint-agent configuration was changed.**

## Confirmed identity and persistent configuration

| Item | Actual value / status |
| --- | --- |
| Display name | BMR Breeze RMM |
| Bundle identifier | `net.bmrsystems.breezermm` |
| Marketing version / build | `1.0.0` / `1` |
| Apple Developer Team ID | `H6BG2XF96D` |
| App ID Prefix | `H6BG2XF96D` |
| Full Application Identifier | `H6BG2XF96D.net.bmrsystems.breezermm` |
| Registered App ID description | BreezeRMM with Remote Desktop (user-confirmed) |
| Native target / scheme | `BreezeRMM` |
| Xcode signing | Automatic, confirmed team, now valid development and store profiles |
| Physical device | Bailey’s iPhone, iOS 27.2.1; connected, Developer Mode enabled and included in the development profile |

`app.json` persists the custom name, identifier, version and build number; `package.json` matches the version. Ignored `apps/mobile/.env.local` persists `BREEZE_IOS_APPLE_TEAM_ID=H6BG2XF96D`, `BREEZE_IOS_BUNDLE_ID=net.bmrsystems.breezermm`, the requested `EXPO_PUBLIC_API_URL`, and `BREEZE_ASSOCIATED_DOMAINS`. Deployment hostname values remain outside public source in accordance with repository rules.

`app.config.js` maps the local team to Expo `ios.appleTeamId`. `src/config/iosAutomaticSigning.js` reapplies automatic signing to application targets during prebuild and leaves extension targets alone. `expo-build-properties` remains last, preserving scene lifecycle setup. Upstream EAS submission-team and API URL overrides were removed; EAS submission identity matches this custom app. EAS cloud environments and an App Store Connect app record were not independently verified.

Generated native files and distribution artifacts remain ignored; the readiness report is explicitly trackable. Back up `.env.local` and native `.xcode.env.local` when moving this checkout. EAS `distribution: internal` means ad hoc distribution on iOS; the actual TestFlight artifact here uses `app-store-connect` export instead.

## Build and runtime results

| Check | Actual result |
| --- | --- |
| Pinned Node | Installed and verified `v22.23.4` |
| Configuration / push regression tests | 12 files / 184 tests passed under the pinned Node toolchain in the preceding preparation pass |
| TypeScript | `tsc --noEmit` passed |
| Real Release preflight | Passed with explicit supported Sentry telemetry opt-out; unusable API URLs still fail regression tests |
| Signed physical-device Release | `xcodebuild ... -configuration Release -destination 'platform=iOS,id=<registered-device>' -allowProvisioningUpdates build` succeeded after refreshing provisioning |
| Signature validation | `codesign --verify --deep --strict` passed for the direct-install app, archived app and exported IPA’s app |
| Embedded production bundle | Actual compiled apps contain nonempty `main.jsbundle`: Hermes bytecode v98, 7,099,400 bytes |
| WebRTC | Signed apps contain `Frameworks/WebRTC.framework` |
| iPhone installation | `devicectl device install app` succeeded for the verified standalone Release |
| Launch | `devicectl` launched the installed exact bundle and a subsequent process check confirmed it remained running |
| Metro independence | No listener on local default Metro port 8081; Release uses its embedded bundle and launched successfully |
| User runtime confirmation | Supplied screenshots show authenticated Home/device data; user reports remote works |
| Local archive | `xcodebuild ... -configuration Release ... archive` succeeded |
| Internal-TestFlight export | `xcodebuild -exportArchive` succeeded with local-only export destination and automatic store signing |
| App Store Connect upload | Not performed |

Initial cached Xcode retries still reported the earlier registration failure. The explicit Release retry with provisioning updates refreshed the signing assets and proceeded through compilation successfully. No signing-disable flags or source workaround were needed. The earlier forced Apple Distribution archive experiment failed because it conflicted with automatic development signing; the successful archive retained default automatic signing and was re-signed for store distribution at export.

## Reviewable local distribution artifacts

All paths below are relative to `apps/mobile/ios`:

| Artifact | Location |
| --- | --- |
| Release archive | `build/distribution/BMRBreezeRMM-1.0.0-1.xcarchive` |
| Internal-TestFlight signed IPA | `build/distribution/TestFlightInternal/BreezeRMM.ipa` |
| Export options / distribution summary | `build/distribution/TestFlightInternal/ExportOptions.plist`, `DistributionSummary.plist` |
| Export checksum | `build/distribution/SHA256SUMS` |
| Signed Release verification | `build/distribution/bmr-ios-signed-release-verification.json` |
| Archive verification | `build/distribution/bmr-ios-local-archive-verification.json` |
| Store IPA verification | `build/distribution/bmr-ios-store-ipa-verification.json` |

The IPA is 20,158,276 bytes. SHA-256:

```text
0800c9c9d445b92d84204f0dfa2c8b9597df110e54df6e112d7e2a38a1b062fa
```

The embedded Hermes bundle matches the separately generated production export, the direct-install app, the archived app and the store-signed IPA. Its SHA-256 is `4b73dc3ca1b62c394b80f8675ecb694d4e40740b960ba87fb349e709bf94b823`.

The successful export uses `method=app-store-connect`, `destination=export`, `signingStyle=automatic`, `teamID=H6BG2XF96D`, `testFlightInternalTestingOnly=true`, `manageAppVersionAndBuildNumber=false` and `uploadSymbols=false`. The resulting build is restricted to internal TestFlight, not external testing or App Store release. These options produced local files only; neither the app nor symbols were uploaded. The version/build remain 1.0.0 (1).

## Signed entitlement and profile verification

| Check | Direct-install Release / archive | Store-signed IPA |
| --- | --- | --- |
| Application identifier | `H6BG2XF96D.net.bmrsystems.breezermm` | Same |
| Team identifier | `H6BG2XF96D` | Same |
| App Attest environment | `production` | `production` |
| Custom password domain | Present in signed Associated Domains | Present |
| APNs environment | `development` | `production` |
| `get-task-allow` | `true`, normal for development-signed installation | `false` |
| Profile | iOS Team Provisioning Profile for custom bundle; includes registered iPhone | iOS Team Store Provisioning Profile for custom bundle; no device restriction; `beta-reports-active=true` |
| Profile expiration (UTC) | 2027-12-09 03:53:59 | 2027-09-24 02:58:20 |
| Device families | iPhone and iPad, `[1, 2]` | Same |

The archive is normally development-signed; export successfully creates the distribution-signed artifact. Do not install the store IPA directly on an iPhone; the development-signed Release is already installed, and the store IPA is for the approved TestFlight upload path.

Existing SecureStore, biometric keys, Face ID, privacy declarations and foreground-only location configuration are preserved. No new App Group, shared keychain group, background location, PushKit/VoIP or critical-alert entitlement was introduced. No authentication, MFA, RBAC, approval tier, device binding or App Attest verifier enforcement was disabled.

## Runtime hardware-attestation warning

The user supplied screenshots of “This phone can’t approve critical actions yet” and the more specific explanation that the server did not accept its hardware attestation. The user reports that remote access works.

The exact copy maps to `attestation_rejected_by_server` in `apps/mobile/src/navigation/approverBannerCopy.ts`, around line 46. `apps/mobile/src/services/approverDevice.ts`, around lines 198–225, sets this state after the attested enrollment branch receives successful ordinary registration but no trusted `platformBoundBasis`. This establishes the client-visible result; it does not identify the verifier’s precise rejection reason. Ordinary approval capability is reported by the app, but no actual approval action was exercised by this agent.

The signed app identity and production App Attest entitlement have now been verified. The server code’s default `APPLE_APP_ATTEST_APP_ID` is still the upstream `D8W6N2JYMA.com.breeze.rmm` (`apps/api/src/config/env.ts`, around line 1124). A mismatch with this custom identity is a strong likely explanation if the deployed default remains in use. Actual deployed environment and registration audit details were not inspected. The exact reason should be obtained from registration audit `details.attestationFailureReason` (`apps/api/src/routes/authenticator.ts`, around line 782). The verifier compares the App ID hash in `apps/api/src/services/attestation/appleAppAttest.ts`, around line 318; rejection is converted to unattested registration by `authenticatorAttestation.ts`, around line 435.

An authorized server administrator must confirm the intended trusted identity:

```dotenv
APPLE_APP_ATTEST_APP_ID=H6BG2XF96D.net.bmrsystems.breezermm
APPLE_APP_ATTEST_ENVIRONMENT=production
```

Do not change these values blindly: the current server verifier has a single configured App ID, so replacing an upstream identity can affect existing clients. Confirm the audit reason and the intended supported client population before approving a production change. Keep production verification and all existing security policy enforced.

**Existing unattested enrollment will not automatically become trusted after a server configuration correction.** `approverDevice.ts`, around line 376, skips enrollment when a local approver credential already exists, and sign-out does not clear that credential. Re-signing, toggling Face ID or simply signing out/in is not a reliable fix. A supported, explicit attested re-enrollment/replacement flow must be resolved after correcting server trust, with legitimate revocation of the old device where required. No supported reset path was established in this read-only audit. Do not directly promote the existing database row or delete security credentials as a workaround. No production or enrollment changes were made by the agent to remove the warning.

## Associated Domains and APNs compatibility

The earlier anonymous AASA GET from the configured custom server returned HTTP 200 with `Content-Type: application/json`, no redirect, and `webcredentials.apps` containing only the upstream App ID. No `applinks` object was present. The signed custom entitlement alone does not fix this mismatch. An approved AASA update must add `H6BG2XF96D.net.bmrsystems.breezermm` while preserving other necessary entries. Repository reference: static AASA in `docker/Caddyfile.prod`, around lines 346–350. No update was applied.

These Associated Domains entries enable password/autofill association. The existing `breeze://` scheme is preserved, but universal-link support was not invented: there is no added `applinks` entitlement or path contract.

Mobile push uses native APNs tokens (`src/services/notifications.ts`), not an Expo push relay or EAS project ID. Server sender configuration (`apps/api/src/services/apns.ts`) must authorize the custom topic using its team’s `.p8` key:

```text
APNS_AUTH_KEY=<private key, server only>
APNS_KEY_ID=<authorized key ID>
APNS_TEAM_ID=H6BG2XF96D
APNS_BUNDLE_ID=net.bmrsystems.breezermm
APNS_ENVIRONMENT=production
```

TestFlight uses production APNs; the installed development-signed Release uses sandbox APNs as verified above. The current server sender has one global topic/environment and cannot automatically route both environments and upstream/custom identities concurrently. A separate approved routing/configuration plan is needed; do not change the production sender for a local sandbox test. No real notification delivery was verified.

## Toolchain, telemetry and native recovery

Pinned Node 22.23.4 is installed at `/Users/brejzek/Library/Developer/BMR/toolchains/node-v22.23.4-darwin-arm64/bin/node`. The official HTTPS archive matched its published SHA-256, `c9e1dbc748b33ed2d14f42445191ecaf14c56259c7a9a26d0042c49ec2b66428`. The ignored native `.xcode.env.local` uses this executable and prepends its bin directory to PATH. No global Homebrew Node or dependency version was changed. Recreate that local file after an intentional clean native regeneration and use the pinned Node in Expo/pod commands.

The local supported Sentry opt-out is explicit:

```dotenv
BREEZE_MOBILE_ALLOW_NO_SENTRY=1
EXPO_PUBLIC_SENTRY_DSN=
SENTRY_DISABLE_AUTO_UPLOAD=true
```

The existing DSN resolver permits this deliberate Release choice with a warning; a valid DSN would take precedence, so it is intentionally empty. Release config omits `extra.sentryDsn`, and runtime source disables Sentry when neither DSN path resolves. `app.config.js` maps the upload flag to the installed plugin’s supported `disableAutoUpload` option for prebuild persistence; `.xcode.env.local` also exports it for this working native project. Real bundling still runs and its failures propagate. No fake DSN, broad development-mode flag, `SKIP_BUNDLING`, `SENTRY_ALLOW_FAILURE` or signing-disable flag was used. PostHog remains independently controlled by its existing key configuration.

`preflight.mjs` now follows Expo dotenv priority, including local/mode-specific files and empty/process overrides, and uses the shared DSN resolver. Its new CLI regressions cover the narrow opt-out and continued API rejection. The separate symbol-upload flag is exported for the shell scripts; putting it only in Sentry’s credentials dotenv would not reliably skip their upload branches.

Historical recovery: a non-clean live Expo prebuild unexpectedly entered its malformed-project clearing path and failed. The app/Xcode project had been backed up; restored those files, the tracked report and CI script, and native Podfile properties for the existing target. `pod install --deployment` restored all 125 pods / 118 declared dependencies with unchanged Podfile, lockfile and AppDelegate. An idle Xcode build-service restart resolved a stale PIF transfer. Subsequent signed Release and archive builds succeeded. A fresh prebuild also completed in an isolated temporary copy and preserved identity/entitlements; automatic-signing behavior is regression-tested. Do not run unattended prebuild on the working native tree until its malformed-project detection behavior is understood; it can clear files without `--clean`.

## Remote desktop and adaptive layouts

The remote desktop implementation remains unchanged. It uses reactive window sizing, safe-area geometry, viewport layout callbacks and gesture release/suppression during resizing. WebRTC, clipboard, keyboard and gesture dependencies remain present, and WebRTC is embedded in signed artifacts. The user confirms remote access works with this installed build; the agent did not initiate an endpoint session or perform privileged operations.

Tablet support, all four orientations, Expo scene lifecycle and resizable-window settings are preserved. Onboarding and settings width reads were narrowly changed to reactive dimensions; onboarding preserves its selected page through resizing. No settings/security concept was added.

Physical launch was confirmed by CoreDevice. Xcode’s screenshot/UI-interaction tool exposed simulator targets only, so it did not capture the physical display; the supplied screenshots are user-provided evidence. No interaction session remains open. No credentials were entered by the agent.

Further QA remains: iPad Split View/Stage Manager, iPhone Duo fold/unfold, safe-area asymmetry, rotation, remote cursor mapping, drag/button release, pinch/pan, clipboard in both directions, hardware/floating keyboard behavior and session continuity. Basic user-confirmed remote functionality does not certify every one of these cases.

## Licensing and redistribution

The root `LICENSE` is AGPLv3; `README.md` distinguishes commercially licensed `ee/` code. Preserve copyright, license/warranty notices and modification dates; provide compliant Corresponding Source for the exact conveyed build and its required build material. Review sections 4–6 and 10, and section 13 where modified network-interactive software requires a source offer. An unmodified upstream link is insufficient source for this custom binary. Internal TestFlight does not automatically settle conveyance obligations.

No dedicated trademark policy or compulsory mobile “Powered by” requirement was found in the reviewed material. Existing upstream notices/assets were preserved. AGPL does not establish trademark permission or endorsement. Review separate commercial-component authorization and Apple distribution terms/additional restrictions with qualified licensing review before redistribution. Existing `ITSAppUsesNonExemptEncryption=false` was preserved, not independently certified; complete export-compliance review.

Sources: repository `LICENSE`, `ee/LICENSE`, `README.md`; [AGPLv3 text via SPDX](https://spdx.org/licenses/AGPL-3.0-only); [Apple agreements](https://developer.apple.com/support/terms/). This is a blocker audit, not legal clearance.

## Remaining distribution gates

- Confirm the server attestation rejection reason, approve any needed trusted-identity change, and establish secure re-enrollment before relying on critical approvals.
- Approve AASA and APNs configuration/routing changes and verify real autofill/push behavior.
- Complete iPad/iPhone Duo and detailed remote-input/clipboard QA.
- Resolve licensing/source/notices, privacy and export-compliance requirements; confirm the App Store Connect app record for this exact team/bundle.
- **Obtain the user’s explicit approval before any App Store Connect upload.** The local archive and hashed internal-only IPA are now concrete, reviewable artifacts. No approval to upload has been given.

After approval and the required clearances, upload the prepared internal-only build through Xcode/App Store Connect, allow processing, and assign it to eligible internal testers. Internal TestFlight supports up to 100 eligible App Store Connect users and builds expire after 90 days. Validate production App Attest/APNs and remote features on the actual TestFlight-installed binary. Increment the build only when a subsequent upload requires it.

Apple references: [distribution preparation](https://developer.apple.com/documentation/xcode/preparing-your-app-for-distribution), [App Attest validation](https://developer.apple.com/documentation/devicecheck/validating-apps-that-connect-to-your-server), [App Attest environments](https://developer.apple.com/documentation/devicecheck/preparing-to-use-the-app-attest-service), [Associated Domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains), [internal testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/). Expo: [app configuration](https://docs.expo.dev/versions/latest/config/app/), [iOS capabilities](https://docs.expo.dev/build-reference/ios-capabilities/).

## Local evidence

- `/private/tmp/bmr-ios-registered-release-build.log`: successful signed Release build.
- `/private/tmp/bmr-ios-registered-archive.log`: successful archive.
- `/private/tmp/bmr-ios-internal-export.log`: successful local-only store export.
- `/private/tmp/bmr-ios-release-install.json`: successful iPhone installation.
- `/private/tmp/breeze-release-launch.json`: installed app launch.
- `/private/tmp/bmr-ios-isolated-prebuild.log`, `/private/tmp/bmr-ios-pod-restore.log`: isolated regeneration and native recovery.

Temporary process/device dumps contain private device information and are not copied into source. The development toolchain, local signing assets, ignored archive/IPA, export metadata and recovery copies remain for continuation. No background Metro/Docker development server or agent-controlled remote session remains running. The app is installed on the iPhone; no production configuration or endpoint-agent change was made.
