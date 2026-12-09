# iOS Remote File Browser Implementation Report

Date: 2026-12-08. Scope: custom BMR Breeze RMM iOS/iPadOS application only.

## Implementation

- `apps/mobile/src/screens/files/RemoteFilesScreen.tsx`: independent native Files screen; device name; explicit accessible Close; drive/root navigation, breadcrumbs, parent, refresh, local directory filter and name/size/type/date sorting; metadata/properties; long-press multi-selection; mkdir, upload, export/download, rename, copy, move and confirmed delete to agent trash.
- `apps/mobile/src/services/files/fileApi.ts`: existing authenticated core API adapter, request cancellation and strict per-item mutation outcome handling.
- `apps/mobile/src/services/files/fileModel.ts`: absolute local path/name validation, root-aware Windows/Unix navigation, bounded sizes, filtering/sorting, progress and partial/unverified outcomes.
- Adjacent `fileApi.test.ts` and `fileModel.test.ts`: 22 focused regression tests.
- Shared `useSupportToolAccess` controls enablement from authoritative server permissions. API authorization remains mandatory for every command.

Layout uses live window dimensions, safe-area insets, 44-point minimum action targets and keyboard avoidance. At 900 points and wider a selected bounded text preview shares the content area with the directory list. Smaller windows stack the preview. Layout changes do not create desktop or terminal sessions.

## Source-authoritative protocol audit

The authoritative API is `apps/api/src/routes/systemTools/fileBrowser.ts`, with schemas in `schemas.ts` and router middleware in `index.ts`. Existing web reference: `apps/web/src/components/remote/FileManager.tsx` and `fileOperations.ts`. Agent implementation: `agent/internal/remote/tools/fileops.go`, `types.go`, `drives_windows.go`, `drives_darwin.go`, `drives_other.go`, containment/path helper files. Shared read cap: `packages/shared/src/constants/agentFileTransfer.ts`.

All operations are rooted at `/api/v1/system-tools/devices/{deviceId}/files`. There is no independent file-session creation API and none is invented.

| Operation | Existing contract |
| --- | --- |
| List | GET `?path=...` returns `{data:entries,path:resolvedPath}` |
| Drives/mounts | GET `/drives` returns `{data:drives}` |
| Download | GET `/download?path=...`, octet-stream, 1 MiB agent read cap |
| Upload | POST `/upload`, `{path,content,encoding:'base64'}`, 4 MiB decoded cap |
| Create folder | POST `/mkdir`, `{path}`, recursive agent MkdirAll |
| Copy | POST `/copy`, `{items:[{sourcePath,destPath}]}` |
| Move/rename | POST `/move`, same item shape |
| Delete | POST `/delete`, `{paths,permanent:false}`, agent trash |

Batch mutation HTTP 200 does not prove success: every item is checked. Failed/unverified outcomes remain failures; aborted dispatched writes are reported as unknown and require refresh before retry. A destination listing is checked before transfer/copy/move/rename confirmation, but the protocol exposes no atomic overwrite precondition. Every such action explicitly warns about overwrites.

Listing metadata includes name/path/type/size/modified/permissions and optional macOS alias fields. The client honors the resolved listing path. Alias download/preview is conservatively refused because target size is not known before download. Drives expose mountPoint, optional letter/label/fileSystem/driveType and capacity/free bytes.

## Security and local data handling

Existing API middleware requires authentication, MFA, devices:execute, allowed system/partner/organization scope, device organization and site access, and remoteTools policy. Upload/copy/move/mkdir additionally require scripts:execute. Tenant/site/path/agent credential protection, existing agent privilege levels and server audit logs are unchanged. API and agent reject unsafe paths and protect sensitive targets, linked paths, opened file identity and system roots.

JSON uses existing coreRequest, preserving token refresh, CSRF and device identity enforcement. Binary download uses authenticated native GET with installation headers; HTTP 401/403 closes access and clears visible/local data. The release telemetry opt-out remains unchanged. No feature code sends names, content, paths or transcripts to telemetry.

Expo57 native File.downloadFileAsync writes downloads to disk with measured network progress and AbortSignal; no binary download is materialized in JS. Upload reads only a stat-checked file of at most 4 MiB into base64 because the server accepts single JSON commands, not streaming uploads. Native Files document picker and share sheet support import/export and Save to Files. Upload processing progress is intentionally indeterminate after dispatch because agent progress is unavailable.

Temporary download directories and document-picker copies are removed on exit, cancellation, backgrounding, authorization loss and session-generation change. Share-sheet files remain available until sharing resolves, then are removed; deliberate logout still clears them. Generation checks reject late callbacks. User-selected exported copies are owned by the user and cannot subsequently be removed by the app. Plain text/log preview is at most 64 KiB, rendered as selectable React Native text; no HTML, scripts or downloaded executables run. No file history is persisted. Files use the existing app sandbox/iOS protection defaults; custom native Data Protection class changes are not introduced.

## Unsupported/deferred behavior

- No files over the existing 1 MiB download/4 MiB upload caps; no protocol workaround, chunking, resumable transport or agent modification.
- Client cancellation cannot stop/undo an already dispatched endpoint write; outcomes can remain unknown.
- No device-side progress or cancellation API. Native download progress covers the server-to-phone leg, not agent command preparation.
- Agent defaults to 1,000 directory entries; API drops agent truncation metadata and exposes no pagination. Screen warns listings may be incomplete. Search/sort apply to returned entries only.
- Empty-file downloads may fail in the current API, which rejects empty base64 agent content.
- Trash restore/purge APIs exist but are not exposed in this initial mobile screen. Permanent delete is deliberately not offered.
- No atomic overwrite guarantee; checking a listing cannot prevent a race with another operator.
- No independent filesystem stat endpoint; properties use directory metadata.
- Maximum batch operation is 100 selected items, matching API schema.
- Larger text or arbitrary binary previews are not offered; export uses native sharing without execution.

## Validation and runtime evidence

Executed with pinned Node 22.23.4:

- Focused Vitest run `vitest run --root apps/mobile src/services/files/`: **2 files, 22 tests passed**.
- Mobile TypeScript `tsc --noEmit -p apps/mobile/tsconfig.json`: **passed** after integration.

Tests cover actual path/root behavior, unsafe names/paths, filter/sort nonmutation, decoded size/unknown-size bounds, progress clamping, core device-scoped protocol requests and cancellation signals, no dispatch for invalid paths, authorization error propagation without retries, and HTTP-200 partial/unverified mutation outcomes.

No live authorized endpoint mutation, Simulator screenshot, harmless test-file transfer or physical-device file operation was performed by the implementation subtask. These remain runtime acceptance requirements, to be recorded in `IOS_MOBILE_TOOLKIT_VERIFICATION_REPORT.md` by the coordinating task. Source compilation and logic tests do not prove native picker/share behavior, background cache behavior or endpoint compatibility. Test destructive operations only inside a designated temporary directory, never against customer data.
