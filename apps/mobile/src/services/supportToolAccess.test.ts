import { describe, expect, it } from 'vitest';
import { supportToolAccess } from './supportToolAccess';
describe('support tool permission gates', () => {
  it('denies absent grants without inferring from roles', () => {
    expect(Object.values(supportToolAccess([])).every(v => !v)).toBe(true);
  });
  it('separates terminal/desktop from files and write permission', () => {
    const remote = supportToolAccess([{ resource: 'remote', action: 'access' }]);
    expect(remote.terminal).toBe(true); expect(remote.filesRead).toBe(false);
    const files = supportToolAccess([{ resource: 'devices', action: 'execute' }]);
    expect(files.filesRead).toBe(true); expect(files.filesDelete).toBe(true);
    expect(files.filesWrite).toBe(false); expect(files.desktop).toBe(false);
    expect(supportToolAccess([{resource:'devices',action:'execute'}, {resource:'scripts',action:'execute'}]).filesWrite).toBe(true);
  });
  it('matches server resource and action wildcards', () => {
    expect(Object.values(supportToolAccess([{ resource: '*', action: '*' }])).every(Boolean)).toBe(true);
    expect(supportToolAccess([{resource:'remote',action:'*'}]).terminal).toBe(true);
    expect(supportToolAccess([{resource:'scripts',action:'*'}]).filesRead).toBe(false);
  });
});
