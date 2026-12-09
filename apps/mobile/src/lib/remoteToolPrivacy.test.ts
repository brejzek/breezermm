import { expect, it } from 'vitest';
import { beginRemoteToolPrivacy, remoteToolTelemetryAllowed } from './remoteToolPrivacy';
it('suppresses sensitive tool telemetry across overlapping lifetimes and delayed network breadcrumbs', () => {
 const first = beginRemoteToolPrivacy(); const second = beginRemoteToolPrivacy();
 expect(remoteToolTelemetryAllowed({ message: 'private command' })).toBe(false);
 first(); first(); expect(remoteToolTelemetryAllowed()).toBe(false);
 second(); expect(remoteToolTelemetryAllowed({ message: 'ordinary event' })).toBe(true);
 expect(remoteToolTelemetryAllowed({ url: '/api/v1/system-tools/devices/id/files?path=secret' })).toBe(false);
 expect(remoteToolTelemetryAllowed({url:'/remote/sessions/id/ws?ticket=secret'})).toBe(false);
});
