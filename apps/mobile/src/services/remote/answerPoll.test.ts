import { describe, expect, it } from 'vitest';
import {
  ANSWER_POLL_INITIAL_INTERVAL_MS,
  ANSWER_POLL_MAX_INTERVAL_MS,
  CONSENT_DENIED_DEFAULT_MESSAGE,
  DEFAULT_ANSWER_TIMEOUT_MS,
  MAX_ANSWER_TIMEOUT_MS,
  classifyAnswerPoll,
  nextAnswerPollInterval,
  resolveAnswerTimeoutMs,
} from './answerPoll';

describe('answerPoll', () => {
  it('prioritizes failed and denied over stale answers', () => {
    expect(
      classifyAnswerPoll({
        status: 'failed',
        errorMessage: 'No active display',
        webrtcAnswer: 'v=0...',
      }),
    ).toEqual({ kind: 'failed', message: 'No active display' });

    expect(
      classifyAnswerPoll({
        status: 'denied',
        webrtcAnswer: 'v=0...',
      }),
    ).toEqual({ kind: 'denied', message: CONSENT_DENIED_DEFAULT_MESSAGE });
  });

  it('treats pending/confirmed terminationPhase as ended even if answer exists', () => {
    expect(
      classifyAnswerPoll({
        status: 'active',
        terminationPhase: 'pending',
        webrtcAnswer: 'v=0...',
      }),
    ).toEqual({ kind: 'ended' });

    expect(
      classifyAnswerPoll({
        status: 'disconnected',
        webrtcAnswer: 'v=0...',
      }),
    ).toEqual({ kind: 'ended' });
  });

  it('returns answer when active and non-terminal', () => {
    expect(
      classifyAnswerPoll({
        status: 'connecting',
        terminationPhase: 'none',
        webrtcAnswer: 'v=0\r\n',
      }),
    ).toEqual({ kind: 'answer', answer: 'v=0\r\n' });

    expect(classifyAnswerPoll({ status: 'connecting' })).toEqual({ kind: 'wait' });
  });

  it('caps consent answerTimeoutMs and backs off poll interval geometrically', () => {
    expect(resolveAnswerTimeoutMs({}, DEFAULT_ANSWER_TIMEOUT_MS)).toBe(DEFAULT_ANSWER_TIMEOUT_MS);
    expect(resolveAnswerTimeoutMs({ answerTimeoutMs: 87_000 }, DEFAULT_ANSWER_TIMEOUT_MS)).toBe(87_000);
    expect(resolveAnswerTimeoutMs({ answerTimeoutMs: 500_000 }, DEFAULT_ANSWER_TIMEOUT_MS)).toBe(
      MAX_ANSWER_TIMEOUT_MS,
    );

    let interval = ANSWER_POLL_INITIAL_INTERVAL_MS;
    for (let i = 0; i < 10; i++) {
      interval = nextAnswerPollInterval(interval);
    }
    expect(interval).toBe(ANSWER_POLL_MAX_INTERVAL_MS);
  });
});
