/**
 * ICE failure classification & never-connected failure budget.
 * Adapted from apps/viewer/src/lib/iceFailure.ts.
 */

export type IceCandidateType = 'host' | 'srflx' | 'prflx' | 'relay';
export type CandidateCounts = Record<IceCandidateType, number>;

export interface IcePathSummary {
  local: CandidateCounts;
  remote: CandidateCounts;
}

export type IceFailureCause =
  | 'device_network'
  | 'viewer_network'
  | 'no_path'
  | 'unknown';

export const MAX_NEVER_CONNECTED_ICE_FAILURES = 2;
export const ICE_STATS_TIMEOUT_MS = 2_000;

const CANDIDATE_TYPES: readonly IceCandidateType[] = [
  'host',
  'srflx',
  'prflx',
  'relay',
];

function emptyCounts(): CandidateCounts {
  return { host: 0, srflx: 0, prflx: 0, relay: 0 };
}

function isCandidateType(value: unknown): value is IceCandidateType {
  return (
    typeof value === 'string' &&
    (CANDIDATE_TYPES as readonly string[]).includes(value)
  );
}

function total(counts: CandidateCounts): number {
  return counts.host + counts.srflx + counts.prflx + counts.relay;
}

export function countSdpCandidates(sdp: string | undefined): CandidateCounts {
  const counts = emptyCounts();
  if (!sdp) return counts;
  for (const match of sdp.matchAll(/^a=candidate:.*\btyp (\w+)/gm)) {
    if (isCandidateType(match[1])) counts[match[1]] += 1;
  }
  return counts;
}

function maxCounts(a: CandidateCounts, b: CandidateCounts): CandidateCounts {
  return {
    host: Math.max(a.host, b.host),
    srflx: Math.max(a.srflx, b.srflx),
    prflx: Math.max(a.prflx, b.prflx),
    relay: Math.max(a.relay, b.relay),
  };
}

export interface IceStatsPeerLike {
  localDescription?: { sdp?: string } | null;
  remoteDescription?: { sdp?: string } | null;
  getStats?: () => Promise<Map<string, Record<string, unknown>> | Array<Record<string, unknown>>>;
}

export async function summarizeIcePath(
  pc: IceStatsPeerLike,
  statsTimeoutMs = ICE_STATS_TIMEOUT_MS,
): Promise<IcePathSummary> {
  const local = emptyCounts();
  const remote = emptyCounts();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (typeof pc.getStats === 'function') {
      const raw = await Promise.race([
        pc.getStats(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`getStats timeout after ${statsTimeoutMs}ms`)),
            statsTimeoutMs,
          );
        }),
      ]);
      const rows = Array.isArray(raw) ? raw : Array.from(raw.values());
      for (const stat of rows) {
        if (!isCandidateType(stat.candidateType)) continue;
        if (stat.type === 'local-candidate') local[stat.candidateType] += 1;
        else if (stat.type === 'remote-candidate') remote[stat.candidateType] += 1;
      }
    }
  } catch {
    // Fallback to SDP candidate lines
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  return {
    local: maxCounts(local, countSdpCandidates(pc.localDescription?.sdp)),
    remote: maxCounts(remote, countSdpCandidates(pc.remoteDescription?.sdp)),
  };
}

export function classifyIceFailure(summary: IcePathSummary): IceFailureCause {
  const { local, remote } = summary;
  if (total(remote) === 0) return 'unknown';
  if (remote.srflx + remote.relay + remote.prflx === 0) return 'device_network';
  if (total(local) === 0) return 'unknown';
  if (local.srflx + local.relay + local.prflx === 0) return 'viewer_network';
  return 'no_path';
}

export function iceFailureMessage(cause: IceFailureCause): string {
  switch (cause) {
    case 'device_network':
      return (
        'Remote desktop could not connect. Only local network addresses arrived from ' +
        'the device — the device network may be blocking outbound STUN/TURN traffic.'
      );
    case 'viewer_network':
      return (
        'Remote desktop could not connect. This device gathered only local network ' +
        'addresses — your current Wi-Fi or cellular network may be blocking STUN/TURN.'
      );
    case 'no_path':
      return (
        'Remote desktop could not establish a peer-to-peer or TURN-relayed path ' +
        'between this device and the endpoint.'
      );
    case 'unknown':
    default:
      return 'Remote desktop WebRTC connection failed before media could start.';
  }
}
