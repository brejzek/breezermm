import { describe, expect, it } from 'vitest';
import {
  MAX_NEVER_CONNECTED_ICE_FAILURES,
  classifyIceFailure,
  iceFailureMessage,
  summarizeIcePath,
} from './iceFailure';
import {
  MAX_RECONNECT_ATTEMPTS,
  RECONNECT_BACKOFF_MS,
  RECONNECT_MAX_WINDOW_MS,
  ReconnectionManager,
} from './reconnectionManager';

describe('reconnectionManager & iceFailure', () => {
  it('enforces never-connected ICE failure budget and classifies network failure causes', async () => {
    const mgr = new ReconnectionManager();
    expect(mgr.canAttemptReconnect()).toBe(true);

    const first = mgr.recordNeverConnectedFailure();
    expect(first.exhausted).toBe(false);
    expect(mgr.canAttemptReconnect()).toBe(true);

    const second = mgr.recordNeverConnectedFailure();
    expect(second.exhausted).toBe(true);
    expect(second.count).toBe(MAX_NEVER_CONNECTED_ICE_FAILURES);
    expect(mgr.canAttemptReconnect()).toBe(false);

    const summaryDeviceBlocked = await summarizeIcePath({
      localDescription: {
        sdp: 'a=candidate:1 1 udp 1 192.168.1.5 5000 typ host\r\na=candidate:2 1 udp 1 1.2.3.4 5000 typ relay\r\n',
      },
      remoteDescription: {
        sdp: 'a=candidate:1 1 udp 1 10.0.0.5 5000 typ host\r\n',
      },
    });
    const cause = classifyIceFailure(summaryDeviceBlocked);
    expect(cause).toBe('device_network');
    expect(iceFailureMessage(cause)).toContain('device network');
  });

  it('uses bounded exponential backoff within 30s window after initial connection', () => {
    let now = 10_000;
    const mgr = new ReconnectionManager(() => now);
    mgr.markConnected();

    expect(mgr.nextAttemptDelayMs()).toBe(RECONNECT_BACKOFF_MS[0]);
    expect(mgr.nextAttemptDelayMs()).toBe(RECONNECT_BACKOFF_MS[1]);
    expect(mgr.nextAttemptDelayMs()).toBe(RECONNECT_BACKOFF_MS[2]);
    expect(mgr.nextAttemptDelayMs()).toBe(RECONNECT_BACKOFF_MS[2]);
    expect(mgr.nextAttemptDelayMs()).toBe(RECONNECT_BACKOFF_MS[2]);
    // 6th attempt exceeds MAX_RECONNECT_ATTEMPTS (5)
    expect(mgr.getAttemptCount()).toBe(MAX_RECONNECT_ATTEMPTS);
    expect(mgr.nextAttemptDelayMs()).toBeNull();

    // Window timeout also stops reconnect
    const mgr2 = new ReconnectionManager(() => now);
    mgr2.markConnected();
    expect(mgr2.nextAttemptDelayMs()).toBe(RECONNECT_BACKOFF_MS[0]);
    now += RECONNECT_MAX_WINDOW_MS + 1;
    expect(mgr2.nextAttemptDelayMs()).toBeNull();
  });

  it('never reconnects once marked terminal or cancelled', () => {
    const mgr = new ReconnectionManager();
    mgr.markConnected();
    mgr.markTerminal();
    expect(mgr.canAttemptReconnect()).toBe(false);
    expect(mgr.nextAttemptDelayMs()).toBeNull();

    const mgr2 = new ReconnectionManager();
    mgr2.markConnected();
    mgr2.cancel();
    expect(mgr2.canAttemptReconnect()).toBe(false);
  });
});
