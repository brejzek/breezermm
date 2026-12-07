/**
 * Types and error classes for the view-only mobile remote desktop session.
 *
 * All sensitive credentials (viewerToken, connect code, TURN credentials)
 * exist strictly in memory for the lifetime of a session and are never persisted
 * or logged.
 */

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceServersResult {
  iceServers: IceServerConfig[];
  relayOnly: boolean;
}

export interface RemoteDesktopSessionAuth {
  sessionId: string;
  apiUrl: string;
  viewerToken: string;
  expiresInSeconds: number;
  hostname?: string | null;
  osType?: string | null;
  previewFeatures: string[];
}

export type RemoteSessionState =
  | 'idle'
  | 'creating_session'
  | 'exchanging_token'
  | 'fetching_ice'
  | 'gathering_offer'
  | 'awaiting_answer'
  | 'awaiting_consent'
  | 'connecting_media'
  | 'connected'
  | 'reconnecting'
  | 'ended'
  | 'error';

export type IceCandidatePairType = 'direct' | 'relay' | 'unknown';

export interface ConnectionMetrics {
  connectStartedAt: number;
  connectedAt: number | null;
  connectDurationMs: number | null;
  iceCandidatePairType: IceCandidatePairType;
  fps: number | null;
  rttMs: number | null;
  kbps: number | null;
  lossPct?: number | null;
}

export const RELAY_REQUIRED_MESSAGE =
  'This device is network-isolated and requires a TURN relay to connect, but no relay server is available.';

export const SESSION_ENDED_DEFAULT_MESSAGE =
  'The remote desktop session has ended.';

/**
 * Thrown when a network-isolated device requires `relayOnly` WebRTC transport
 * and either the server refused relay access or no TURN server is available.
 */
export class RelayRequiredError extends Error {
  readonly code: string;

  constructor(message: string = RELAY_REQUIRED_MESSAGE, code = 'isolation_relay_unavailable') {
    super(message);
    this.name = 'RelayRequiredError';
    this.code = code;
  }
}

export function relayRequiredErrorFromResponse(data: unknown): RelayRequiredError | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  const code = typeof obj.code === 'string' ? obj.code : '';
  if (code === 'isolation_relay_not_permitted') {
    return new RelayRequiredError(
      'Remote desktop relay is not permitted while this device is network-isolated.',
      code,
    );
  }
  if (code === 'isolation_relay_unavailable') {
    return new RelayRequiredError(RELAY_REQUIRED_MESSAGE, code);
  }
  return null;
}

/**
 * Terminal error indicating the remote session was ended, denied, or revoked
 * server-side and cannot be retried on the same sessionId.
 */
export class SessionEndedError extends Error {
  constructor(message: string = SESSION_ENDED_DEFAULT_MESSAGE) {
    super(message);
    this.name = 'SessionEndedError';
  }
}

/**
 * Error returned when the endpoint agent fails to start desktop capture/WebRTC.
 */
export class AgentSessionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentSessionError';
  }
}

/**
 * Error returned when RBAC, MFA, tenant isolation, or remote-access policy
 * denies session creation.
 */
export class RemoteAccessDeniedError extends Error {
  readonly statusCode?: number;
  readonly code?: string;

  constructor(message: string, statusCode?: number, code?: string) {
    super(message);
    this.name = 'RemoteAccessDeniedError';
    this.statusCode = statusCode;
    this.code = code;
  }
}
