import {
  type FetchLike,
  pollViewerSession,
  postViewerIceCandidate,
} from './desktopApi';
import type { RemoteDesktopSessionAuth } from './types';

/**
 * Trickle ICE coordinator for mobile WebRTC sessions.
 *
 * Adapted from apps/viewer/src/lib/iceTrickle.ts against a minimal
 * PeerConnection interface compatible with react-native-webrtc and unit mocks.
 */

export const TRICKLE_POLL_INTERVAL_MS = 1000;
export const TRICKLE_MAX_DURATION_MS = 30_000;
export const TRICKLE_CONNECTED_GRACE_MS = 5_000;
export const TRICKLE_POLLS_AFTER_COMPLETE = 3;

export interface IceCandidateInitLike {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export interface PeerConnectionTrickleLike {
  connectionState?: string;
  addEventListener?: (type: string, listener: (event: unknown) => void) => void;
  removeEventListener?: (type: string, listener: (event: unknown) => void) => void;
  addIceCandidate: (candidate: IceCandidateInitLike) => Promise<void>;
}

export interface IceTrickle {
  markOfferSent(offerSdp?: string): void;
  start(answerSdp: string): void;
  stop(): void;
}

interface AgentIceEntry {
  seq: number;
  candidate?: IceCandidateInitLike;
  complete?: boolean;
}

function parseAgentEntries(raw: unknown): AgentIceEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: AgentIceEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    if (typeof e.seq !== 'number' || !Number.isInteger(e.seq) || e.seq < 0) continue;
    if (e.complete === true) {
      out.push({ seq: e.seq, complete: true });
      continue;
    }
    const c = e.candidate as Record<string, unknown> | undefined;
    if (!c || typeof c.candidate !== 'string' || c.candidate.length === 0) {
      out.push({ seq: e.seq });
      continue;
    }
    const init: IceCandidateInitLike = { candidate: c.candidate };
    if (typeof c.sdpMid === 'string') init.sdpMid = c.sdpMid;
    if (typeof c.sdpMLineIndex === 'number') init.sdpMLineIndex = c.sdpMLineIndex;
    if (typeof c.usernameFragment === 'string') init.usernameFragment = c.usernameFragment;
    out.push({ seq: e.seq, candidate: init });
  }
  return out;
}

export function createIceTrickle(
  pc: PeerConnectionTrickleLike,
  auth: RemoteDesktopSessionAuth,
  fetchFn: FetchLike = fetch,
): IceTrickle {
  let offerSent = false;
  let offerSdp = '';
  let started = false;
  let stopped = false;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let deadline = 0;
  const queued: IceCandidateInitLike[] = [];
  const seenSeqs = new Set<number>();
  let completeSeq: number | null = null;
  let pollsSinceComplete = 0;
  let connectedAt: number | null = null;

  const canListen =
    typeof pc.addEventListener === 'function' && typeof pc.removeEventListener === 'function';

  const post = (candidate: IceCandidateInitLike) => {
    void postViewerIceCandidate(auth, candidate, fetchFn).catch(() => {
      // Best-effort late candidate relay
    });
  };

  const onLocalCandidate = (event: unknown) => {
    if (stopped || !offerSent) return;
    const candidate = (event as { candidate?: { candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null; toJSON?: () => IceCandidateInitLike } | null })?.candidate;
    if (!candidate || !candidate.candidate) return;
    const line = candidate.candidate.replace(/^candidate:/, '');
    if (offerSdp && offerSdp.includes(`a=candidate:${line}`)) return;
    const init: IceCandidateInitLike =
      typeof candidate.toJSON === 'function'
        ? candidate.toJSON()
        : {
            candidate: candidate.candidate,
            sdpMid: candidate.sdpMid ?? undefined,
            sdpMLineIndex: candidate.sdpMLineIndex ?? undefined,
            usernameFragment: candidate.usernameFragment ?? undefined,
          };
    if (started) post(init);
    else queued.push(init);
  };

  if (canListen) {
    pc.addEventListener!('icecandidate', onLocalCandidate);
  }

  const finished = () =>
    completeSeq !== null &&
    Array.from({ length: completeSeq }, (_, i) => i).every((i) => seenSeqs.has(i));

  const poll = async () => {
    pollTimer = null;
    if (stopped) return;
    const now = Date.now();
    if (now > deadline) return;
    if (pc.connectionState === 'closed' || pc.connectionState === 'failed') return;
    if (pc.connectionState === 'connected') {
      connectedAt ??= now;
      if (now - connectedAt >= TRICKLE_CONNECTED_GRACE_MS) return;
    }

    try {
      const resp = await pollViewerSession(auth, fetchFn);
      if (stopped) return;
      if (resp.ok) {
        const data = (await resp.json()) as { agentIceCandidates?: unknown };
        if (stopped) return;
        for (const entry of parseAgentEntries(data?.agentIceCandidates)) {
          if (seenSeqs.has(entry.seq)) continue;
          seenSeqs.add(entry.seq);
          if (entry.complete) {
            completeSeq = entry.seq;
            continue;
          }
          if (entry.candidate) {
            pc.addIceCandidate(entry.candidate).catch(() => {
              // ignore individual stale candidate failures
            });
          }
        }
        if (finished()) return;
        if (completeSeq !== null && ++pollsSinceComplete > TRICKLE_POLLS_AFTER_COMPLETE) {
          return;
        }
      } else if (
        resp.status >= 400 &&
        resp.status < 500 &&
        resp.status !== 408 &&
        resp.status !== 429
      ) {
        return;
      }
    } catch {
      // Transient error: continue until deadline
    }

    if (!stopped) {
      pollTimer = setTimeout(() => void poll(), TRICKLE_POLL_INTERVAL_MS);
    }
  };

  return {
    markOfferSent(sdp?: string) {
      offerSent = true;
      offerSdp = sdp ?? '';
    },
    start(answerSdp: string) {
      if (stopped || started) return;
      started = true;
      for (const c of queued.splice(0)) post(c);
      if (/^a=end-of-candidates/m.test(answerSdp)) return;
      deadline = Date.now() + TRICKLE_MAX_DURATION_MS;
      void poll();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      queued.length = 0;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = null;
      if (canListen) {
        pc.removeEventListener!('icecandidate', onLocalCandidate);
      }
    },
  };
}
