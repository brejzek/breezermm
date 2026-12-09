import type { ConnectionMetrics, IceCandidatePairType } from './types';

/**
 * WebRTC stats reporter — polls `pc.getStats()` every 1000ms and ships
 * `viewer_stats` on the `control` DataChannel to drive the agent's ABR
 * controller, while emitting UI metrics (RTT, FPS, kbps, lossPct, direct/relay).
 *
 * Adapted from apps/viewer/src/lib/statsReporter.ts. Resets delta baselines
 * whenever the PeerConnection identity changes across reconnects.
 */

export interface StatsConnection {
  pc: {
    getStats?: () => Promise<Map<string, Record<string, unknown>> | Array<Record<string, unknown>>>;
  };
  controlChannel: {
    readyState?: string;
    send: (data: string) => void;
  } | null;
}

export interface StatsReporterOptions {
  getConnection: () => StatsConnection | null;
  connectStartedAt: number;
  intervalMs?: number;
  onMetrics: (metrics: ConnectionMetrics) => void;
  now?: () => number;
}

export function createStatsReporter(opts: StatsReporterOptions): () => void {
  const intervalMs = opts.intervalMs ?? 1000;
  const now = opts.now ?? (() => Date.now());

  let prevPc: unknown = null;
  let prevBytesReceived = 0;
  let prevTimestampMs = 0;
  let prevPacketsLost = 0;
  let prevPacketsReceived = 0;
  let prevFramesDropped = 0;
  let havePrev = false;
  let connectedAt: number | null = null;
  let stopped = false;

  const timer = setInterval(() => {
    if (stopped) return;
    const conn = opts.getConnection();
    if (!conn || typeof conn.pc.getStats !== 'function') return;

    if (conn.pc !== prevPc) {
      prevPc = conn.pc;
      prevBytesReceived = 0;
      prevTimestampMs = 0;
      prevPacketsLost = 0;
      prevPacketsReceived = 0;
      prevFramesDropped = 0;
      havePrev = false;
    }

    void conn.pc
      .getStats()
      .then((raw) => {
        if (stopped) return;
        const rows = Array.isArray(raw) ? raw : Array.from(raw.values());
        const byId = new Map<string, Record<string, unknown>>();
        for (const r of rows) {
          if (typeof r.id === 'string') byId.set(r.id, r);
        }

        let rttMs = 0;
        let localType = '';
        let remoteType = '';
        let protocol = '';
        let pairType: IceCandidatePairType = 'unknown';
        let framesReceived = 0;
        let framesDecoded = 0;
        let framesDropped = 0;
        let fps: number | null = null;
        let jitterMs = 0;
        let packetsLost = 0;
        let packetsReceived = 0;
        let kbps = 0;

        for (const report of rows) {
          if (
            report.type === 'candidate-pair' &&
            (report.state === 'succeeded' || report.nominated === true)
          ) {
            rttMs =
              typeof report.currentRoundTripTime === 'number'
                ? Math.round(report.currentRoundTripTime * 1000)
                : 0;
            const local =
              typeof report.localCandidateId === 'string'
                ? byId.get(report.localCandidateId)
                : undefined;
            const remote =
              typeof report.remoteCandidateId === 'string'
                ? byId.get(report.remoteCandidateId)
                : undefined;
            if (local) {
              localType = String(local.candidateType ?? '');
              protocol = String(local.protocol ?? '');
            }
            if (remote) {
              remoteType = String(remote.candidateType ?? '');
            }
            if (localType === 'relay' || remoteType === 'relay') pairType = 'relay';
            else if (localType || remoteType) pairType = 'direct';
          }

          if (report.type === 'inbound-rtp' && report.kind === 'video') {
            const bytesNow = typeof report.bytesReceived === 'number' ? report.bytesReceived : 0;
            const tsNow = typeof report.timestamp === 'number' ? report.timestamp : now();
            if (havePrev && prevTimestampMs > 0 && tsNow > prevTimestampMs) {
              kbps = Math.round(((bytesNow - prevBytesReceived) * 8) / (tsNow - prevTimestampMs));
            }
            prevBytesReceived = bytesNow;
            prevTimestampMs = tsNow;
            framesReceived = typeof report.framesReceived === 'number' ? report.framesReceived : 0;
            framesDecoded = typeof report.framesDecoded === 'number' ? report.framesDecoded : 0;
            framesDropped = typeof report.framesDropped === 'number' ? report.framesDropped : 0;
            if (typeof report.framesPerSecond === 'number') {
              fps = Math.round(report.framesPerSecond);
            }
            jitterMs =
              typeof report.jitter === 'number' ? Math.round(report.jitter * 1000) : 0;
            packetsLost = typeof report.packetsLost === 'number' ? report.packetsLost : 0;
            packetsReceived =
              typeof report.packetsReceived === 'number' ? report.packetsReceived : 0;
          }
        }

        const packetsLostDelta = havePrev ? packetsLost - prevPacketsLost : 0;
        const packetsReceivedDelta = havePrev ? packetsReceived - prevPacketsReceived : 0;
        const framesDroppedDelta = havePrev ? framesDropped - prevFramesDropped : 0;

        if (conn.controlChannel && conn.controlChannel.readyState === 'open') {
          conn.controlChannel.send(
            JSON.stringify({
              type: 'viewer_stats',
              rttMs,
              jitterMs,
              packetsLost,
              packetsLostDelta,
              packetsReceived,
              packetsReceivedDelta,
              framesReceived,
              framesDecoded,
              framesDropped,
              framesDroppedDelta,
              kbps,
              iceLocal: localType ? `${localType}/${protocol}` : '',
              iceRemote: remoteType,
            }),
          );
        }

        const expected = packetsReceivedDelta + packetsLostDelta;
        const lossPct =
          havePrev && expected > 0
            ? Math.max(0, Math.round((packetsLostDelta / expected) * 1000) / 10)
            : null;

        if (connectedAt === null) connectedAt = now();
        opts.onMetrics({
          connectStartedAt: opts.connectStartedAt,
          connectedAt,
          connectDurationMs: connectedAt - opts.connectStartedAt,
          iceCandidatePairType: pairType,
          fps,
          rttMs,
          kbps,
          lossPct,
        });

        prevPacketsLost = packetsLost;
        prevPacketsReceived = packetsReceived;
        prevFramesDropped = framesDropped;
        havePrev = true;
      })
      .catch(() => {
        // ignore transient stats errors during peer teardown
      });
  }, intervalMs);

  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
