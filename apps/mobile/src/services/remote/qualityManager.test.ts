import { describe, expect, it, vi } from 'vitest';
import {
  applyQualityPreset,
  sendKeyframeRequest,
} from './qualityManager';
import { createStatsReporter } from './statsReporter';

describe('qualityManager & statsReporter', () => {
  it('sends set_fps, set_bitrate, and request_keyframe control messages', () => {
    const sent: Array<Record<string, unknown>> = [];
    const sendControl = (p: Record<string, unknown>) => {
      sent.push(p);
      return true;
    };

    applyQualityPreset('cellular', sendControl);
    expect(sent).toEqual([
      { type: 'set_fps', value: 15 },
      { type: 'set_bitrate', value: 1_000_000 },
    ]);

    sent.length = 0;
    applyQualityPreset('auto', sendControl);
    expect(sent).toEqual([{ type: 'set_fps', value: 30 }]);

    sent.length = 0;
    sendKeyframeRequest(sendControl);
    expect(sent).toEqual([{ type: 'request_keyframe' }]);
  });

  it('reports viewer_stats on control channel and resets delta baselines across PC reconnect', async () => {
    vi.useFakeTimers();
    try {
      const sent: Array<Record<string, unknown>> = [];
      const metricsList: Array<{ rttMs: number | null; iceCandidatePairType: string }> = [];

      let currentPc: { getStats: () => Promise<Array<Record<string, unknown>>> } = {
        getStats: vi.fn(async () => [
          {
            id: 'cp1',
            type: 'candidate-pair',
            state: 'succeeded',
            currentRoundTripTime: 0.042,
            localCandidateId: 'lc1',
            remoteCandidateId: 'rc1',
          },
          { id: 'lc1', type: 'local-candidate', candidateType: 'relay', protocol: 'udp' },
          { id: 'rc1', type: 'remote-candidate', candidateType: 'srflx' },
          {
            id: 'rtp1',
            type: 'inbound-rtp',
            kind: 'video',
            bytesReceived: 100_000,
            timestamp: 1000,
            framesReceived: 30,
            framesDecoded: 30,
            framesDropped: 0,
            framesPerSecond: 30,
            packetsLost: 1,
            packetsReceived: 100,
          },
        ]),
      };

      const stop = createStatsReporter({
        getConnection: () => ({
          pc: currentPc,
          controlChannel: {
            readyState: 'open',
            send: (d) => sent.push(JSON.parse(d)),
          },
        }),
        connectStartedAt: 0,
        intervalMs: 1000,
        onMetrics: (m) => metricsList.push(m),
      });

      await vi.advanceTimersByTimeAsync(1050);
      expect(sent.length).toBe(1);
      expect(sent[0].type).toBe('viewer_stats');
      expect(sent[0].rttMs).toBe(42);
      expect(metricsList[0].iceCandidatePairType).toBe('relay');

      // Replace PC (simulating reconnect) with lower counters -> deltas must reset to 0, not negative
      currentPc = {
        getStats: vi.fn(async () => [
          {
            id: 'rtp2',
            type: 'inbound-rtp',
            kind: 'video',
            bytesReceived: 5000,
            timestamp: 2000,
            framesReceived: 5,
            framesDecoded: 5,
            framesDropped: 0,
            packetsLost: 0,
            packetsReceived: 10,
          },
        ]),
      };

      await vi.advanceTimersByTimeAsync(1000);
      expect(sent[1].packetsLostDelta).toBe(0);
      expect(sent[1].packetsReceivedDelta).toBe(0);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
