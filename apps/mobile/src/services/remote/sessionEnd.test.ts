import { describe, expect, it } from 'vitest';
import {
  parseSessionEndingMessage,
  serverEndReasonText,
  sessionEndingText,
} from './sessionEnd';

describe('sessionEnd', () => {
  it('parses valid session_ending control messages and ignores invalid ones', () => {
    expect(parseSessionEndingMessage(null)).toBeNull();
    expect(parseSessionEndingMessage({ type: 'other', reason: 'x' })).toBeNull();
    expect(
      parseSessionEndingMessage({
        type: 'session_ending',
        reason: 'idle_timeout_exceeded',
        idleTimeoutMinutes: 15,
      }),
    ).toEqual({
      type: undefined,
      reason: 'idle_timeout_exceeded',
      idleTimeoutMinutes: 15,
    } as never);
    expect(
      parseSessionEndingMessage({
        type: 'session_ending',
        reason: 'revoked',
        detail: 'mfa_required',
      }),
    ).toEqual({ reason: 'revoked', detail: 'mfa_required' });
  });

  it('formats idle timeout, max duration, and revocation reasons', () => {
    expect(sessionEndingText({ reason: 'idle_timeout_exceeded', idleTimeoutMinutes: 10 })).toContain(
      '10 minutes of inactivity',
    );
    expect(
      sessionEndingText({ reason: 'max_session_duration_exceeded', maxDurationMinutes: 120 }),
    ).toContain('2 hours');
    expect(sessionEndingText({ reason: 'revoked', detail: 'site_scope_lost' })).toContain('site');
    expect(serverEndReasonText('revoked:org_suspended')).toContain('suspended');
  });
});
