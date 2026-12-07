import { ApiError, coreRequest } from '../api';
import { getServerUrl } from '../serverConfig';
import type { AnswerPollSession } from './answerPoll';
import { serverEndReasonText } from './sessionEnd';
import {
  type IceServerConfig,
  type IceServersResult,
  type RemoteDesktopSessionAuth,
  RelayRequiredError,
  RemoteAccessDeniedError,
  SessionEndedError,
  relayRequiredErrorFromResponse,
} from './types';

export type FetchLike = typeof fetch;

export const END_DESKTOP_SESSION_TIMEOUT_MS = 2000;
export type EndDesktopSessionResult = 'ended' | 'already_ended' | 'failed';

export interface CreateDesktopSessionResponse {
  id: string;
  deviceId: string;
  status: string;
  device?: {
    id: string;
    hostname?: string | null;
    osType?: string | null;
  };
}

export interface ViewerSessionPollResponse extends AnswerPollSession {
  id?: string;
  agentIceCandidates?: unknown[];
  startedAt?: string | null;
  endedAt?: string | null;
}

function buildUrl(apiUrl: string, path: string): string {
  const base = apiUrl.endsWith('/') ? apiUrl.slice(0, -1) : apiUrl;
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${base}${suffix}`;
}

export function isSessionEndedStatus(status: number): boolean {
  return status === 401;
}

export function isUnretryableViewerStatus(status: number): boolean {
  return status === 400 || status === 403 || status === 404;
}

/**
 * Create a desktop session using the authenticated mobile operator's session
 * (`coreRequest` handles Bearer JWT, refresh, CSRF, device ID, MFA, and
 * `device_blocked`).
 */
export async function createDesktopSession(
  deviceId: string,
): Promise<CreateDesktopSessionResponse> {
  try {
    return await coreRequest<CreateDesktopSessionResponse>('/remote/sessions', {
      method: 'POST',
      body: JSON.stringify({ deviceId, type: 'desktop' }),
    });
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.statusCode === 403 || err.statusCode === 401) {
        throw new RemoteAccessDeniedError(err.message, err.statusCode, err.code);
      }
    }
    throw err;
  }
}

/**
 * Mint a single-use 120s desktop connect code for `sessionId`.
 */
export async function mintDesktopConnectCode(
  sessionId: string,
): Promise<{ code: string; expiresInSeconds: number }> {
  try {
    return await coreRequest<{ code: string; expiresInSeconds: number }>(
      `/remote/sessions/${encodeURIComponent(sessionId)}/desktop-connect-code`,
      { method: 'POST' },
    );
  } catch (err) {
    if (err instanceof ApiError && (err.statusCode === 403 || err.statusCode === 401)) {
      throw new RemoteAccessDeniedError(err.message, err.statusCode, err.code);
    }
    throw err;
  }
}

/**
 * Resolve the configured Breeze server base URL and exchange a one-time connect
 * code for a scoped single-session Viewer JWT (`aud: 'breeze-viewer'`).
 */
export async function exchangeDesktopConnectCode(
  sessionId: string,
  code: string,
  apiUrlOverride?: string,
  fetchFn: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<RemoteDesktopSessionAuth> {
  const apiUrl = apiUrlOverride ?? (await getServerUrl());
  if (!apiUrl) {
    throw new Error('No Breeze server URL is configured.');
  }
  const resp = await fetchFn(buildUrl(apiUrl, '/api/v1/desktop-ws/connect/exchange'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, code }),
    ...(signal ? { signal } : {}),
  });

  if (!resp.ok) {
    let message = `Unable to start remote desktop session (HTTP ${resp.status}).`;
    let errorCode: string | undefined;
    try {
      const body = (await resp.json()) as { error?: string; message?: string; code?: string };
      if (typeof body.error === 'string' && body.error.length > 0) message = body.error;
      else if (typeof body.message === 'string' && body.message.length > 0) message = body.message;
      if (typeof body.code === 'string') errorCode = body.code;
    } catch {
      // ignore non-JSON body
    }
    if (resp.status === 403 || resp.status === 401) {
      throw new RemoteAccessDeniedError(message, resp.status, errorCode);
    }
    throw new Error(message);
  }

  const body = (await resp.json()) as {
    accessToken?: string;
    expiresInSeconds?: number;
    hostname?: string | null;
    osType?: string | null;
    previewFeatures?: unknown;
  };
  if (typeof body.accessToken !== 'string' || body.accessToken.length === 0) {
    throw new Error('Server did not return a viewer access token.');
  }

  const previewFeatures = Array.isArray(body.previewFeatures)
    ? body.previewFeatures.filter((k): k is string => typeof k === 'string')
    : [];

  return {
    sessionId,
    apiUrl,
    viewerToken: body.accessToken,
    expiresInSeconds: typeof body.expiresInSeconds === 'number' ? body.expiresInSeconds : 7200,
    hostname: body.hostname ?? null,
    osType: body.osType ?? null,
    previewFeatures,
  };
}

async function viewerFetch(
  auth: RemoteDesktopSessionAuth,
  path: string,
  options: RequestInit = {},
  fetchFn: FetchLike = fetch,
): Promise<Response> {
  return fetchFn(buildUrl(auth.apiUrl, path), {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${auth.viewerToken}`,
      ...(options.headers ?? {}),
    },
  });
}

export async function fetchSessionEndedReason(
  auth: RemoteDesktopSessionAuth,
  fetchFn: FetchLike = fetch,
): Promise<string | null> {
  try {
    const resp = await viewerFetch(
      auth,
      `/api/v1/desktop-ws/${encodeURIComponent(auth.sessionId)}/viewer/session`,
      {},
      fetchFn,
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as { errorMessage?: unknown };
    return typeof data.errorMessage === 'string' && data.errorMessage.length > 0
      ? serverEndReasonText(data.errorMessage)
      : null;
  } catch {
    return null;
  }
}

export async function fetchViewerIceServers(
  auth: RemoteDesktopSessionAuth,
  fetchFn: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<IceServersResult> {
  const resp = await viewerFetch(
    auth,
    `/api/v1/desktop-ws/${encodeURIComponent(auth.sessionId)}/viewer/ice-servers`,
    signal ? { signal } : {},
    fetchFn,
  );

  if (isSessionEndedStatus(resp.status)) {
    const reason = await fetchSessionEndedReason(auth, fetchFn);
    throw new SessionEndedError(reason ?? undefined);
  }

  if (resp.status === 409) {
    const data = await resp.json().catch(() => null);
    const relayErr = relayRequiredErrorFromResponse(data);
    if (relayErr) throw relayErr;
  }

  if (!resp.ok) {
    throw new Error(`Failed to fetch ICE servers (HTTP ${resp.status}).`);
  }

  const data = (await resp.json()) as {
    iceServers?: IceServerConfig[];
    relayOnly?: boolean;
  };
  const relayOnly = data.relayOnly === true;
  const iceServers = Array.isArray(data.iceServers) ? data.iceServers : [];

  if (relayOnly && iceServers.length === 0) {
    throw new RelayRequiredError();
  }

  return {
    iceServers:
      iceServers.length > 0
        ? iceServers
        : [{ urls: 'stun:stun.l.google.com:19302' }],
    relayOnly,
  };
}

export async function postViewerOffer(
  auth: RemoteDesktopSessionAuth,
  offerSdp: string,
  fetchFn: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<void> {
  const resp = await viewerFetch(
    auth,
    `/api/v1/desktop-ws/${encodeURIComponent(auth.sessionId)}/viewer/offer`,
    {
      method: 'POST',
      body: JSON.stringify({ offer: offerSdp }),
      ...(signal ? { signal } : {}),
    },
    fetchFn,
  );

  if (resp.ok) return;

  if (isSessionEndedStatus(resp.status)) {
    const reason = await fetchSessionEndedReason(auth, fetchFn);
    throw new SessionEndedError(reason ?? undefined);
  }

  const rawText = await resp.text().catch(() => '');
  if (resp.status === 409) {
    let data: unknown = null;
    try {
      data = JSON.parse(rawText);
    } catch {
      // keep generic error below
    }
    const relayErr = relayRequiredErrorFromResponse(data);
    if (relayErr) throw relayErr;
  }

  throw new Error(
    rawText.trim().length > 0
      ? `Failed to submit WebRTC offer (${resp.status}): ${rawText.trim()}`
      : `Failed to submit WebRTC offer (HTTP ${resp.status}).`,
  );
}

export async function pollViewerSession(
  auth: RemoteDesktopSessionAuth,
  fetchFn: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<Response> {
  return viewerFetch(
    auth,
    `/api/v1/desktop-ws/${encodeURIComponent(auth.sessionId)}/viewer/session`,
    signal ? { signal } : {},
    fetchFn,
  );
}

export async function postViewerIceCandidate(
  auth: RemoteDesktopSessionAuth,
  candidate: {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    usernameFragment?: string | null;
  },
  fetchFn: FetchLike = fetch,
): Promise<Response> {
  return viewerFetch(
    auth,
    `/api/v1/desktop-ws/${encodeURIComponent(auth.sessionId)}/viewer/ice`,
    {
      method: 'POST',
      body: JSON.stringify({ candidate }),
    },
    fetchFn,
  );
}

/**
 * Tell the API a viewer reconnect is starting before closing the old peer,
 * arming the server's 20s reconnect grace window instead of treating the
 * agent's peer-drop report as a terminal disconnect.
 */
export async function announceViewerReconnect(
  auth: RemoteDesktopSessionAuth,
  timeoutMs = 2000,
  fetchFn: FetchLike = fetch,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    await viewerFetch(
      auth,
      `/api/v1/desktop-ws/${encodeURIComponent(auth.sessionId)}/viewer/ice-servers`,
      { signal: controller.signal },
      fetchFn,
    );
  } catch {
    // Best-effort; reconnect proceeds and surfaces any real session end.
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Best-effort bounded hang-up notification so the API records `operator_ended`
 * instead of `peer_disconnected` before the RTCPeerConnection closes.
 */
export async function endViewerSession(
  auth: RemoteDesktopSessionAuth,
  timeoutMs: number = END_DESKTOP_SESSION_TIMEOUT_MS,
  fetchFn: FetchLike = fetch,
): Promise<EndDesktopSessionResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await viewerFetch(
      auth,
      `/api/v1/desktop-ws/${encodeURIComponent(auth.sessionId)}/viewer/end`,
      {
        method: 'POST',
        signal: controller.signal,
      },
      fetchFn,
    );
    if (resp.ok) return 'ended';
    if (resp.status === 400 || resp.status === 401 || resp.status === 404) {
      return 'already_ended';
    }
    return 'failed';
  } catch {
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}
