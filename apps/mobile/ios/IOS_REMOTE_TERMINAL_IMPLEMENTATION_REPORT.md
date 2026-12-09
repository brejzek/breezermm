# iOS remote terminal implementation

Date: 2026-12-08. Branch: `feature/ios-remote-reliability`.

## Implementation

Independent Terminal action opens a native full-screen terminal with the connected device name and agent execution context. It does not establish remote desktop. Local bundled xterm.js 6.0.0 plus fit addon 0.11.0 render ANSI colors, cursor, scrollback (2,000 lines), selection and full-screen terminal applications where the endpoint PTY supports them. The existing Expo DOM WebView native module renders a static encoded HTML data URI; no external scripts, credentials or authenticated URLs enter its document. Native code owns authenticated HTTP and WebSocket access.

Source files (relative to `apps/mobile`):

- `src/services/terminal/protocol.ts`: actual JSON frame parsing, bounded Unicode input chunks, resize validation, paste classification and shortcut sequences.
- `src/services/terminal/TerminalSession.ts`: independent creation/ticket/WS lifecycle, consistent `TERMINAL_WS_USER_AGENT` binding across ticket creation and WebSocket upgrade, heartbeat, authorization-generation checks, session termination and stale-event fencing.
- `src/screens/terminal/TerminalScreen.tsx`: native status/actions/shortcuts, explicit clipboard operations and paste confirmation, permission-loss/background cleanup, keyboard avoidance and modal exit.
- `src/screens/terminal/terminalHtml.ts`: bundled renderer, resize observation, CSP, OSC clipboard/link suppression and one-at-a-time output acknowledgement.
- `src/screens/terminal/xtermAssets.generated.ts`: generated renderer assets; root integration owns reproducible generation/dependency updates.
- Corresponding `protocol.test.ts`, `TerminalSession.test.ts`, `terminalHtml.test.ts` cover protocol/lifecycle/security behavior.

Native controls include keyboard focus, Copy selected text, Paste, clear visible scrollback, font size 10–28, Ctrl+C/D/Z, Tab, Escape, arrows, Home and End. Shell history remains in the remote shell only. Terminal dimensions follow WebView/keyboard/window geometry; layout transitions do not recreate the session. Close, explicit Disconnect, background/inactive, auth-generation change and permission loss stop the PTY. Reconnect creates a fresh shell with a fresh ticket and cleared display. No local commands, transcript or credential persistence is added.

Input is queued in at most 128 KiB of JavaScript characters, split into <=4,096-character chunks without splitting surrogate pairs, paced every 20 ms. Each chunk stays under server character and agent UTF-8 limits. Display queue is capped at 512 KiB of characters; overrun closes the session rather than silently losing output. Renderer writes are acknowledged and bounded per batch. Paste from either native button or WebView keyboard paste is intercepted; multiline/control-containing paste requires confirmation. A confirmation is bound to its originating session so a delayed approval cannot execute in a replacement shell. No terminal output or server error detail is logged or sent to telemetry.

## Authoritative architecture audit

- `apps/api/src/routes/remote/index.ts`: auth + `remote:access` + MFA gate. Actual terminal endpoint does not use the legacy shared `remote:terminal` constant as a separate permission.
- `apps/api/src/routes/remote/sessions.ts`: `POST /api/v1/remote/sessions` with `{deviceId,type:"terminal"}` enforces tenant/site membership, online status, `remoteTools` policy and concurrent session limits; `POST /:id/ws-ticket` enforces ownership/current capability and issues a single-use ticket bound to IP and User-Agent. `POST /:id/end` terminates the session.
- `apps/web/src/components/remote/RemoteTerminal.tsx`: browser reference for ticket creation, connected gating, WS frame forwarding, resize and HTTP-first disconnect reference (mobile deliberately closes WS first for immediate suspension-safe teardown).
- `apps/api/src/routes/terminalWs.ts`: `/api/v1/remote/sessions/:id/ws?ticket=…`; frames `{type:"data",data}`, `{type:"resize",cols,rows}`, ping/pong. Data max 16,384 characters; size integers 1–500. Server frames connected/output/error/ping/pong. Default input abuse ceilings are 6,000 messages/min and 8 MiB/min; warning can mean input was dropped, so technician must inspect command state. Server heartbeat every 30 seconds revalidates authority and revocation fail closed.
- `apps/api/src/services/remoteWsAuthorization.ts`: ownership, tenant/org/site membership, MFA/session authority, roles, partner trust and policy continuation. Terminal has no separate interactive consent handshake exposed; mobile preserves the actual server decision without inventing consent bypasses.
- `apps/api/src/routes/agentWs.ts`: agent output optional base64 decoded before UTF-8 browser/mobile output; endpoint ownership enforced.
- `agent/internal/remote/tools/terminal.go`, `agent/internal/terminal/terminal.go`, `pty_unix.go`, `pty_darwin.go`, `pty_windows.go`: terminal_start/data/resize/stop agent commands. Unix/macOS use real PTY/login shell with `TERM=xterm-256color`. Windows uses ConPTY where available and pipe fallback otherwise. Process context is the existing agent service identity, never changed by mobile.
- `apps/viewer/src`: desktop viewer input only, no independent terminal to reuse.
- `packages/shared/src/constants/index.ts`: session types/legacy permissions; actual terminal wire validator is in API `terminalWs.ts`.

Server lifecycle auditing and `terminal.session.summary` (bytes/duration) remain authoritative; mobile does not replace or disable auditing. Socket close ends the PTY and marks the session disconnected. Explicit mobile Disconnect attempts HTTP End first; closes socket even when HTTP fails. No disconnected PTY reattachment, transcript replay or durable reconnect exists in the current protocol.

## Live integration fix: WebSocket ticket User-Agent binding

During live standalone Release Simulator verification against the production-protocol API, `POST /api/v1/remote/sessions/:id/ws-ticket` succeeded via iOS `NSURLSession` (`fetch`, which automatically sends a `CFNetwork` `User-Agent`), whereas React Native's `RCTWebSocketModule`/`SRWebSocket` omits `User-Agent` on the WebSocket upgrade request unless explicitly supplied in `new WebSocket(url, undefined, { headers })`. Because `apps/api/src/services/remoteSessionAuth.ts` enforces strict `record.uaHash === hashUa(caller.userAgent)` matching when consuming a single-use WS ticket, the server rejected the upgrade (`ua_mismatch`).

Fix applied in `src/services/terminal/TerminalSession.ts` (with regression assertions in `TerminalSession.test.ts`):

- Exported `TERMINAL_WS_USER_AGENT = 'BreezeRMM-iOS-Terminal/1.0'`.
- Passed `{ 'User-Agent': TERMINAL_WS_USER_AGENT }` on both `POST /remote/sessions/:id/ws-ticket` and `new WebSocket(url, undefined, { headers: { 'User-Agent': TERMINAL_WS_USER_AGENT } })`.
- Preserved 100% of server-side IP and User-Agent ticket validation without modifying API code or weakening security.

## Shell compatibility and deferred operations

Current API forces Windows PowerShell. Unix agent selects `$SHELL`, otherwise macOS `/bin/zsh`, Linux `/bin/bash`, fallback `/bin/sh`. Agent internals support CMD, but current public session/WS API does not expose shell selection. CMD/custom shell picker is deferred rather than inventing a field or changing API/agents. Windows pipe fallback does not provide full ConPTY behavior; full-screen applications require actual endpoint verification. Ctrl shortcut semantics depend on endpoint shell/PTY and existing agent signal handling. Mobile labels service context; it cannot determine the precise account name from current connected frame.

## Validation and outstanding runtime work

Focused run: `apps/mobile/node_modules/.bin/vitest run src/services/terminal src/screens/terminal` — 3 files, 12 tests passed (including the `TERMINAL_WS_USER_AGENT` regression check). Full mobile TypeScript `tsc --noEmit` and full suite (`204/204` files, `2,535` passed, `3` skipped) passed after the integration fix.

Live standalone Release Simulator verification (detailed in `IOS_MOBILE_TOOLKIT_VERIFICATION_REPORT.md`) confirmed static data-URI xterm.js rendering under nonce CSP inside `@expo/dom-webview` WKWebView, live Windows PowerShell prompt delivery (`PS C:\WINDOWS\system32>`), `Keyboard` focus, live `Ctrl+C` (new prompt line rendered), `Tab`, and clean `Disconnect`/`Close`. Remaining physical-device runtime checks: arbitrary typed interactive commands and `Ctrl+D`/`Ctrl+Z`, full-screen terminal apps, hardware/floating keyboard, text selection and Copy/Paste confirmation modal, font/adaptive resize across iPad/iPhone Duo, background/logout/revocation cleanup, and fresh-session reconnect.

Maintained renderer references: [Expo DOM components](https://docs.expo.dev/guides/dom-components/) documents SDK56+ default `@expo/dom-webview`; [xterm security](https://xtermjs.org/docs/guides/security/) requires treating terminal bytes as untrusted. Installed Expo57 module's actual source is URI-only, so integration uses static bundled data URI rather than unsupported `source.html`.
