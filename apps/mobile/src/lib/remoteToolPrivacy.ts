let sensitiveViews = 0;
export function beginRemoteToolPrivacy(): () => void {
  sensitiveViews++;
  let ended = false;
  return () => { if (!ended) { ended = true; sensitiveViews = Math.max(0, sensitiveViews - 1); } };
}
export function remoteToolTelemetryAllowed(value?: unknown): boolean {
  if (sensitiveViews > 0) return false;
  // Network breadcrumbs can arrive after a screen unmounts. Never retain paths,
  // ticket URLs or filesystem request bodies from these endpoints.
  try {
    const text = JSON.stringify(value ?? '');
    return !/system-tools.*files|remote\/sessions|ticket=/i.test(text);
  } catch { return false; }
}
