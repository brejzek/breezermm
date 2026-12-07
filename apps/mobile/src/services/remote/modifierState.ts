/**
 * Sticky modifier state machine for mobile on-screen remote keyboard.
 * Supports `off` -> `latched` (consumed after 1 key) -> `locked` (stays held).
 */

export type ModifierKey = 'ctrl' | 'alt' | 'shift' | 'meta';
export type ModifierStatus = 'off' | 'latched' | 'locked';

export type ModifierStateMap = Record<ModifierKey, ModifierStatus>;

export const MODIFIER_KEYS: readonly ModifierKey[] = ['ctrl', 'alt', 'shift', 'meta'];

export function createInitialModifiers(): ModifierStateMap {
  return {
    ctrl: 'off',
    alt: 'off',
    shift: 'off',
    meta: 'off',
  };
}

/**
 * Cycle a modifier key:
 * - `off` -> `latched`
 * - `latched` -> `locked`
 * - `locked` -> `off`
 */
export function toggleModifier(
  state: ModifierStateMap,
  key: ModifierKey,
): ModifierStateMap {
  const cur = state[key];
  const next: ModifierStatus =
    cur === 'off' ? 'latched' : cur === 'latched' ? 'locked' : 'off';
  return { ...state, [key]: next };
}

export function activeModifiersList(state: ModifierStateMap): ModifierKey[] {
  return MODIFIER_KEYS.filter((k) => state[k] !== 'off');
}

/**
 * Consume all `latched` modifiers after a key press while keeping `locked`
 * modifiers active.
 */
export function consumeLatchedModifiers(state: ModifierStateMap): ModifierStateMap {
  let changed = false;
  const next: ModifierStateMap = { ...state };
  for (const k of MODIFIER_KEYS) {
    if (next[k] === 'latched') {
      next[k] = 'off';
      changed = true;
    }
  }
  return changed ? next : state;
}
