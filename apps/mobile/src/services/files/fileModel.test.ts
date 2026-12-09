import { describe, expect, it } from 'vitest';
import { assertOperationResults, assertTransferSize, childPath, MAX_DOWNLOAD_BYTES, MAX_UPLOAD_BYTES, parentPath, transferProgress, validPath, visibleFiles } from './fileModel';

describe('remote file navigation and transfer bounds', () => {
    it('navigates Unix and Windows without escaping roots', () => {
        expect(parentPath('/')).toBe('/');
        expect(parentPath('/tmp/test')).toBe('/tmp');
        expect(parentPath('C:\\')).toBe('C:\\');
        expect(parentPath('C:\\Temp\\test')).toBe('C:\\Temp');
        expect(childPath('/tmp', 'hello.txt')).toBe('/tmp/hello.txt');
        expect(childPath('C:\\', 'Temp')).toBe('C:\\Temp');
    });
    it.each(['../secrets', '/tmp/../secret', 'C:relative', '\\\\server\\share', '/tmp/\0', '//server/share'])('rejects unsupported path %s', path => expect(validPath(path)).toBe(false));
    it.each(['../a', 'a/b', 'a\\b', '', '..'])('rejects unsafe names %s', name => expect(() => childPath('/tmp', name)).toThrow());
    it('bounds decoded transfer memory and rejects unknown sizes', () => {
        expect(() => assertTransferSize(MAX_UPLOAD_BYTES, MAX_UPLOAD_BYTES)).not.toThrow();
        expect(() => assertTransferSize(MAX_UPLOAD_BYTES + 1, MAX_UPLOAD_BYTES)).toThrow();
        expect(() => assertTransferSize(undefined, MAX_DOWNLOAD_BYTES)).toThrow();
        expect(() => assertTransferSize(NaN, MAX_DOWNLOAD_BYTES)).toThrow();
        expect(() => assertTransferSize(-1, MAX_DOWNLOAD_BYTES)).toThrow();
    });
    it('never treats HTTP-200 partial failure or missing results as success', () => {
        expect(() => assertOperationResults([{ status: 'success' }, { status: 'failure' }], 2)).toThrow();
        expect(() => assertOperationResults([], 1)).toThrow();
        expect(() => assertOperationResults([{ status: 'failure', unverified: true }], 1)).toThrow('Outcome unknown');
    });
    it('clamps measured network progress without fabricating unknown totals', () => {
        expect(transferProgress(50, 100)).toBe(50);
        expect(transferProgress(200, 100)).toBe(100);
        expect(transferProgress(50, -1)).toBeNull();
    });
    it('filters and sorts a copy with directories first', () => {
        const entries = [{ name: 'z.log', path: '/z.log', type: 'file' as const, size: 30 }, { name: 'a.log', path: '/a.log', type: 'file' as const, size: 10 }, { name: 'logs', path: '/logs', type: 'directory' as const }];
        expect(visibleFiles(entries, 'LOG', 'size').map(file => file.name)).toEqual(['logs', 'a.log', 'z.log']);
        expect(entries[0]?.name).toBe('z.log');
    });
});
