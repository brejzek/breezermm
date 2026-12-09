import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../api', () => ({ coreRequest: vi.fn() }));
import { coreRequest } from '../api';
import { listDrives, listFiles, mutateFiles } from './fileApi';
const request = vi.mocked(coreRequest);
beforeEach(() => { request.mockReset(); });
describe('independent command-backed file protocol', () => {
    it('uses the core device-scoped route and forwards cancellation', async () => {
        const signal = new AbortController().signal;
        request.mockResolvedValue({ data: [], path: '/resolved' });
        expect(await listFiles('device-id', '/tmp', signal)).toEqual({ data: [], path: '/resolved' });
        expect(request).toHaveBeenCalledWith('/system-tools/devices/device-id/files?path=%2Ftmp', { signal }, 45000);
    });
    it('does not dispatch invalid paths', async () => {
        await expect(listFiles('device-id', '../secret')).rejects.toThrow();
        expect(request).not.toHaveBeenCalled();
    });
    it('keeps drive enumeration independent of desktop sessions', async () => {
        request.mockResolvedValue({ data: [{ mountPoint: '/' }] });
        expect(await listDrives('device-id')).toEqual([{ mountPoint: '/' }]);
    });
    it('propagates authorization rejection without retrying mutation', async () => {
        const denied = Object.assign(new Error('Permission denied'), { statusCode: 403 });
        request.mockRejectedValue(denied);
        await expect(mutateFiles('device-id', 'delete', { paths: ['/tmp/file'], permanent: false })).rejects.toBe(denied);
        expect(request).toHaveBeenCalledTimes(1);
    });
    it('validates batch outcomes despite HTTP success', async () => {
        request.mockResolvedValue({ results: [{ status: 'failure', unverified: true }] });
        await expect(mutateFiles('device-id', 'move', { items: [] })).rejects.toThrow('Outcome unknown');
    });
    it('does not infer mutation success from an empty response', async () => {
        request.mockResolvedValue({});
        await expect(mutateFiles('device-id', 'mkdir', { path: '/tmp/test' })).rejects.toThrow('did not confirm');
    });
});
