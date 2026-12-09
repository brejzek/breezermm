import { useEffect, useState } from 'react';
import { useAppSelector } from '../store';
import { coreRequest } from '../services/api';
import { currentSessionGeneration } from '../services/sessionGeneration';
import { NO_TOOL_ACCESS, supportToolAccess, type Permission } from '../services/supportToolAccess';

/** UX gate only: every operation is independently authorized by the API. */
export function useSupportToolAccess() {
  const userId = useAppSelector(s => s.auth.user?.id);
  const [state, setState] = useState({ ...NO_TOOL_ACCESS, loading: true });
  useEffect(() => {
    let active = true;
    const generation = currentSessionGeneration();
    setState({ ...NO_TOOL_ACCESS, loading: true });
    const refresh = async () => {
      try {
        const user = await coreRequest<{ id: string; permissions: Permission[] }>('/users/me');
        if (!active || generation !== currentSessionGeneration()) return;
        const permissions = user.id === userId && Array.isArray(user.permissions)
          ? user.permissions.filter(p => p && typeof p.resource === 'string' && typeof p.action === 'string') : [];
        setState({ ...supportToolAccess(permissions), loading: false });
      } catch {
        if (active) setState({ ...NO_TOOL_ACCESS, loading: false });
      }
    };
    void refresh();
    const timer = setInterval(() => {
      if (generation !== currentSessionGeneration()) setState({ ...NO_TOOL_ACCESS, loading: false });
      else void refresh();
    }, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [userId]);
  return userId ? state : { ...NO_TOOL_ACCESS, loading: false };
}
