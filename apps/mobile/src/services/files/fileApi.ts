import { coreRequest } from '../api';
import { validPath, assertOperationResults, type OperationResult, type RemoteDrive, type RemoteFile } from './fileModel';
const base = (deviceId: string) => `/system-tools/devices/${encodeURIComponent(deviceId)}/files`;
function checked(path: string): string { if (!validPath(path)) throw new Error('Unsupported path.'); return path; }
export async function listFiles(deviceId: string, path: string, signal?: AbortSignal): Promise<{ data: RemoteFile[]; path: string }> {
    return coreRequest(`${base(deviceId)}?${new URLSearchParams({ path: checked(path) })}`, { signal }, 45000);
}
export async function listDrives(deviceId: string, signal?: AbortSignal): Promise<RemoteDrive[]> {
    const response = await coreRequest<{ data: RemoteDrive[] }>(`${base(deviceId)}/drives`, { signal }, 30000);
    return response.data;
}
export async function mutateFiles(deviceId: string, operation: 'mkdir' | 'copy' | 'move' | 'delete' | 'upload', body: object, expected = 1, signal?: AbortSignal): Promise<void> {
    const response = await coreRequest<{ success?: boolean; results?: OperationResult[] }>(`${base(deviceId)}/${operation}`, { method: 'POST', body: JSON.stringify(body), signal }, 125000);
    if (response.results) assertOperationResults(response.results, expected);
    else if (response.success !== true) throw new Error('The device did not confirm completion. Refresh before retrying.');
}
