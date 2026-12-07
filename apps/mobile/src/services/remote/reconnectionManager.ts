import { MAX_NEVER_CONNECTED_ICE_FAILURES } from './iceFailure';

/**
 * Bounded reconnection coordinator matching Breeze's 20s server reconnect grace
 * and 30s viewer retry budget.
 *
 * Uses full offer/answer renegotiation on the same `sessionId` (the Go agent
 * does not support mid-session ICE restart).
 */

export const RECONNECT_MAX_WINDOW_MS = 30_000;
export const RECONNECT_BACKOFF_MS = [1500, 3000, 5000] as const;
export const MAX_RECONNECT_ATTEMPTS = 5;

export class ReconnectionManager {
  private hasEverConnected = false;
  private attemptCount = 0;
  private neverConnectedFailures = 0;
  private windowStartedAt: number | null = null;
  private terminal = false;
  private cancelled = false;

  constructor(private readonly now: () => number = () => Date.now()) {}

  markConnected(): void {
    this.hasEverConnected = true;
    this.attemptCount = 0;
    this.neverConnectedFailures = 0;
    this.windowStartedAt = null;
  }

  markTerminal(): void {
    this.terminal = true;
  }

  cancel(): void {
    this.cancelled = true;
  }

  isTerminal(): boolean {
    return this.terminal || this.cancelled;
  }

  getAttemptCount(): number {
    return this.attemptCount;
  }

  getHasEverConnected(): boolean {
    return this.hasEverConnected;
  }

  recordNeverConnectedFailure(): { exhausted: boolean; count: number } {
    this.neverConnectedFailures += 1;
    return {
      exhausted:
        !this.hasEverConnected &&
        this.neverConnectedFailures >= MAX_NEVER_CONNECTED_ICE_FAILURES,
      count: this.neverConnectedFailures,
    };
  }

  canAttemptReconnect(): boolean {
    if (this.terminal || this.cancelled) return false;
    if (!this.hasEverConnected) {
      return this.neverConnectedFailures < MAX_NEVER_CONNECTED_ICE_FAILURES;
    }
    if (this.attemptCount >= MAX_RECONNECT_ATTEMPTS) return false;
    const t = this.now();
    if (this.windowStartedAt === null) {
      this.windowStartedAt = t;
    }
    return t - this.windowStartedAt < RECONNECT_MAX_WINDOW_MS;
  }

  nextAttemptDelayMs(): number | null {
    if (!this.canAttemptReconnect()) return null;
    const idx = Math.min(this.attemptCount, RECONNECT_BACKOFF_MS.length - 1);
    this.attemptCount += 1;
    return RECONNECT_BACKOFF_MS[idx];
  }
}
