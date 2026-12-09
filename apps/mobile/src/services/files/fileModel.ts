export const MAX_DOWNLOAD_BYTES = 1024 * 1024;
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_PREVIEW_BYTES = 64 * 1024;
export interface RemoteFile { name: string; path: string; type: 'file' | 'directory'; size?: number; modified?: string; permissions?: string; isAlias?: boolean; aliasTarget?: string }
export interface RemoteDrive { letter?: string; mountPoint: string; label?: string; fileSystem?: string; totalBytes: number; freeBytes: number; driveType?: string }
export type FileSort = 'name' | 'size' | 'type' | 'modified';
export function validPath(path: string): boolean {
    return path.length <= 2048 && !path.includes('\0') && !/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path) && (/^\/(?!\/)/.test(path) || /^[a-z]:[\\/]/i.test(path)) && !/[\r\n]/.test(path);
}
export function childPath(parent: string, name: string): string {
    if (!name.trim() || /[\\/\0\r\n]/.test(name) || name === '.' || name === '..') throw new Error('Use a single file or folder name.');
    const separator = /^[a-z]:/i.test(parent) ? '\\' : '/';
    const result = parent.replace(/[\\/]+$/, '') + separator + name;
    if (!validPath(result)) throw new Error('Unsupported path.');
    return result;
}
export function parentPath(path: string): string {
    const root = /^[a-z]:/i.test(path) ? path.slice(0, 2) + '\\' : '/';
    const parts = path.replace(/[\\/]+$/, '').split(/[\\/]/);
    parts.pop();
    const result = parts.join(root === '/' ? '/' : '\\');
    return result.length < root.length ? root : result;
}
export function visibleFiles(entries: RemoteFile[], filter: string, sort: FileSort): RemoteFile[] {
    return entries.filter(entry => entry.name.toLocaleLowerCase().includes(filter.toLocaleLowerCase())).sort((a, b) => {
        if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
        const comparison = sort === 'size' ? (a.size ?? 0) - (b.size ?? 0) : sort === 'modified' ? (a.modified ?? '').localeCompare(b.modified ?? '') : sort === 'type' ? (a.name.split('.').pop() ?? '').localeCompare(b.name.split('.').pop() ?? '') : 0;
        return comparison || a.name.localeCompare(b.name, undefined, { numeric: true });
    });
}
export function transferProgress(written: number, total: number): number | null {
    return total > 0 ? Math.max(0, Math.min(100, Math.round(written / total * 100))) : null;
}
export interface OperationResult { status: 'success' | 'failure'; unverified?: boolean; code?: string }
export function assertOperationResults(results: OperationResult[], expected: number): void {
    if (results.length !== expected || results.some(result => result.status !== 'success')) throw new Error(results.some(result => result.unverified) ? 'Outcome unknown. Refresh and verify before retrying.' : 'The device refused one or more operations. Refresh to verify.');
}
export function assertTransferSize(size: number | undefined, max: number): void {
    if (size === undefined || !Number.isFinite(size) || size < 0 || size > max) throw new Error(`Transfer requires a known size no larger than ${max / 1024 / 1024} MiB.`);
}
export function isTextPreview(name: string): boolean { return /\.(txt|log|csv|json|xml|md|ini|conf|yaml|yml)$/i.test(name); }
