export interface Permission { resource: string; action: string }
export function supportToolAccess(permissions: readonly Permission[]) {
  const has = (resource: string, action: string) => permissions.some(p =>
    (p.resource === resource || p.resource === '*') && (p.action === action || p.action === '*'));
  const remote = has('remote', 'access');
  const files = has('devices', 'execute');
  return { desktop: remote, terminal: remote, filesRead: files, filesDelete: files,
    filesWrite: files && has('scripts', 'execute') };
}
export const NO_TOOL_ACCESS = supportToolAccess([]);
