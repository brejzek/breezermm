import { describe, expect, it, vi } from 'vitest';
import {
  LEASE_GRACE_MS,
  LEASE_RENEW_EVERY_MS,
  leaseOutcomeForStatus,
  startRevocationLeaseRenewal,
} from './revocationLease';

describe('revocationLease', () => {
  it('maps HTTP statuses to renewed, revoked, or unavailable', () => {
    expect(leaseOutcomeForStatus(200)).toEqual({ kind: 'renewed' });
    expect(leaseOutcomeForStatus(403, 'site_scope_lost')).toEqual({
      kind: 'revoked',
      reason: 'site_scope_lost',
    });
    expect(leaseOutcomeForStatus(410)).toEqual({ kind: 'revoked', reason: 'revoked' });
    expect(leaseOutcomeForStatus(503)).toEqual({ kind: 'unavailable' });
    expect(leaseOutcomeForStatus(401)).toEqual({ kind: 'unavailable' });
  });

  it('terminates immediately on 403 revocation', async () => {
    let tickFn: (() => void) | null = null;
    const onRevoked = vi.fn();
    const onLost = vi.fn();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ reason: 'policy_denied' }), { status: 403 }));

    startRevocationLeaseRenewal(
      { apiUrl: 'https://breezermm.bmrsystems.net', sessionId: 's1', viewerToken: 'vt' },
      { onRevoked, onLost },
      {
        fetchFn: fetchFn as unknown as typeof fetch,
        setIntervalFn: (fn) => {
          tickFn = fn;
          return 1;
        },
        clearIntervalFn: vi.fn(),
        renewEveryMs: LEASE_RENEW_EVERY_MS,
      },
    );

    tickFn!();
    await new Promise((r) => setTimeout(r, 10));
    expect(onRevoked).toHaveBeenCalledWith('policy_denied');
    expect(onLost).not.toHaveBeenCalled();
  });

  it('requires at least 2 failures past the 90s grace window before calling onLost', async () => {
    let tickFn: (() => void) | null = null;
    let currentTime = 0;
    const onRevoked = vi.fn();
    const onLost = vi.fn();
    const fetchFn = vi.fn(async () => new Response('{}', { status: 503 }));

    startRevocationLeaseRenewal(
      { apiUrl: 'https://breezermm.bmrsystems.net', sessionId: 's1', viewerToken: 'vt' },
      { onRevoked, onLost },
      {
        fetchFn: fetchFn as unknown as typeof fetch,
        now: () => currentTime,
        setIntervalFn: (fn) => {
          tickFn = fn;
          return 1;
        },
        clearIntervalFn: vi.fn(),
        graceMs: LEASE_GRACE_MS,
      },
    );

    tickFn!();
    await new Promise((r) => setTimeout(r, 10));
    expect(onLost).not.toHaveBeenCalled();

    currentTime = LEASE_GRACE_MS + 1000;
    tickFn!();
    await new Promise((r) => setTimeout(r, 10));
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(onRevoked).not.toHaveBeenCalled();
  });
});
