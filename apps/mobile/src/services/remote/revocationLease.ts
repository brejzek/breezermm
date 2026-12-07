/**
 * Viewer-side revocation-lease renewal for mobile.
 *
 * Adapted from apps/viewer/src/lib/revocationLease.ts, replacing
 * `AbortSignal.timeout()` with Hermes-safe `AbortController` + `setTimeout`.
 */

export const LEASE_RENEW_EVERY_MS = 25_000;
export const LEASE_GRACE_MS = 90_000;
export const LEASE_MIN_CONSECUTIVE_FAILURES = 2;

export type LeaseRenewOutcome =
  | { kind: 'renewed'; expiresAt?: number; hardDeadline?: number }
  | { kind: 'revoked'; reason: string }
  | { kind: 'unavailable' };

export const LEASE_REVOKED_MESSAGE = 'Session ended: access revoked.';
export const LEASE_LOST_MESSAGE = 'Session ended: connection lost.';

export function leaseOutcomeForStatus(status: number, reason?: string): LeaseRenewOutcome {
  if (status === 403 || status === 410) {
    return { kind: 'revoked', reason: reason ?? 'revoked' };
  }
  if (status >= 200 && status < 300) {
    return { kind: 'renewed' };
  }
  return { kind: 'unavailable' };
}

export interface RevocationLeaseParams {
  apiUrl: string;
  sessionId: string;
  viewerToken: string;
}

function leaseRenewUrl(apiUrl: string, sessionId: string): string {
  const base = apiUrl.endsWith('/') ? apiUrl.slice(0, -1) : apiUrl;
  return `${base}/api/v1/desktop-ws/${encodeURIComponent(sessionId)}/viewer/lease/renew`;
}

export async function renewRevocationLeaseOnce(
  params: RevocationLeaseParams,
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = LEASE_RENEW_EVERY_MS,
): Promise<LeaseRenewOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetchFn(leaseRenewUrl(params.apiUrl, params.sessionId), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.viewerToken}`,
      },
      signal: controller.signal,
    });
  } catch {
    return { kind: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }

  type LeaseBody = { reason?: string; expiresAt?: number; hardDeadline?: number };
  let body: LeaseBody | null = null;
  try {
    body = (await response.json()) as LeaseBody;
  } catch {
    // status carries the verdict if body is non-JSON
  }

  const outcome = leaseOutcomeForStatus(response.status, body?.reason);
  if (outcome.kind === 'renewed' && body) {
    return {
      kind: 'renewed',
      expiresAt: body.expiresAt,
      hardDeadline: body.hardDeadline,
    };
  }
  return outcome;
}

export interface RevocationLeaseCallbacks {
  onRevoked: (reason: string) => void;
  onLost: () => void;
}

export interface RevocationLeaseDeps {
  fetchFn?: typeof fetch;
  now?: () => number;
  setIntervalFn?: (fn: () => void, ms: number) => unknown;
  clearIntervalFn?: (handle: unknown) => void;
  renewEveryMs?: number;
  graceMs?: number;
}

export function startRevocationLeaseRenewal(
  params: RevocationLeaseParams,
  callbacks: RevocationLeaseCallbacks,
  deps: RevocationLeaseDeps = {},
): () => void {
  const now = deps.now ?? Date.now;
  const setIntervalFn = deps.setIntervalFn ?? ((fn, ms) => setInterval(fn, ms));
  const clearIntervalFn = deps.clearIntervalFn ?? ((h) => clearInterval(h as never));
  const renewEveryMs = deps.renewEveryMs ?? LEASE_RENEW_EVERY_MS;
  const graceMs = deps.graceMs ?? LEASE_GRACE_MS;

  let stopped = false;
  let inFlight = false;
  let consecutiveFailures = 0;
  let firstFailureAt: number | null = null;
  let handle: unknown;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (handle !== undefined) clearIntervalFn(handle);
  };

  const tick = async () => {
    if (stopped || inFlight) return;
    inFlight = true;
    let outcome: LeaseRenewOutcome;
    try {
      outcome = await renewRevocationLeaseOnce(params, deps.fetchFn, renewEveryMs);
    } finally {
      inFlight = false;
    }
    if (stopped) return;

    if (outcome.kind === 'revoked') {
      stop();
      callbacks.onRevoked(outcome.reason);
      return;
    }
    if (outcome.kind === 'renewed') {
      consecutiveFailures = 0;
      firstFailureAt = null;
      return;
    }

    consecutiveFailures += 1;
    const at = now();
    if (firstFailureAt === null) firstFailureAt = at;
    if (
      consecutiveFailures >= LEASE_MIN_CONSECUTIVE_FAILURES &&
      at - firstFailureAt >= graceMs
    ) {
      stop();
      callbacks.onLost();
    }
  };

  handle = setIntervalFn(() => {
    void tick();
  }, renewEveryMs);
  return stop;
}
