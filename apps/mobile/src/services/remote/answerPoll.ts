/**
 * Answer-poll classification and pacing for GET /api/v1/desktop-ws/:id/viewer/session.
 *
 * Adapted from apps/viewer/src/lib/answerPoll.ts so mobile honors the exact
 * same termination-phase precedence, consent-mode timeout budgets, and backoff.
 */

export type AnswerPollSession = {
  status?: string | null;
  terminationPhase?: 'none' | 'pending' | 'confirmed' | string | null;
  webrtcAnswer?: string | null;
  errorMessage?: string | null;
  promptMode?: string | null;
  answerTimeoutMs?: number | null;
};

export type AnswerPollVerdict =
  | { kind: 'answer'; answer: string }
  | { kind: 'wait' }
  | { kind: 'failed'; message: string | null }
  | { kind: 'denied'; message: string }
  | { kind: 'ended' };

export const CONSENT_DENIED_DEFAULT_MESSAGE =
  'The remote session was not approved on the device.';

export const ANSWER_POLL_INITIAL_INTERVAL_MS = 50;
export const ANSWER_POLL_MAX_INTERVAL_MS = 500;
const ANSWER_POLL_BACKOFF_FACTOR = 1.5;

export const DEFAULT_ANSWER_TIMEOUT_MS = 15_000;
export const MAX_ANSWER_TIMEOUT_MS = 180_000;

export function nextAnswerPollInterval(currentMs: number): number {
  return Math.min(
    Math.round(currentMs * ANSWER_POLL_BACKOFF_FACTOR),
    ANSWER_POLL_MAX_INTERVAL_MS,
  );
}

export function resolveAnswerTimeoutMs(data: AnswerPollSession, defaultMs: number): number {
  const budget = data.answerTimeoutMs;
  if (typeof budget !== 'number' || !Number.isFinite(budget) || budget <= defaultMs) {
    return defaultMs;
  }
  return Math.min(budget, MAX_ANSWER_TIMEOUT_MS);
}

const ENDED_STATUSES = new Set(['disconnected']);

export function classifyAnswerPoll(data: AnswerPollSession): AnswerPollVerdict {
  if (data.status === 'failed') {
    return {
      kind: 'failed',
      message:
        typeof data.errorMessage === 'string' && data.errorMessage.length > 0
          ? data.errorMessage
          : null,
    };
  }

  if (data.status === 'denied') {
    return {
      kind: 'denied',
      message:
        typeof data.errorMessage === 'string' && data.errorMessage.length > 0
          ? data.errorMessage
          : CONSENT_DENIED_DEFAULT_MESSAGE,
    };
  }

  const phase = data.terminationPhase ?? 'none';
  if (phase === 'pending' || phase === 'confirmed') {
    return { kind: 'ended' };
  }

  if (data.status && ENDED_STATUSES.has(data.status)) {
    return { kind: 'ended' };
  }

  if (typeof data.webrtcAnswer === 'string' && data.webrtcAnswer.length > 0) {
    return { kind: 'answer', answer: data.webrtcAnswer };
  }

  return { kind: 'wait' };
}
