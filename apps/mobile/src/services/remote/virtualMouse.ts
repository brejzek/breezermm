import type { Point2D, SafeAreaInsetsLike, Size2D } from '../../lib/adaptiveLayout';
import { clampToolbarPosition } from '../../lib/adaptiveLayout';

export interface MousePreferences {
  visible: boolean;
  position: Point2D;
  sensitivity: number;
  handedness: 'left' | 'right';
  haptics: boolean;
}
export const MOUSE_PREF_KEY = 'breeze.remoteMouse.v1';
export const DEFAULT_MOUSE_PREFS: MousePreferences = {
  visible: false, position: { x: 1, y: 0.65 }, sensitivity: 1, handedness: 'right', haptics: false,
};
const finite = (n: unknown, fallback: number) => typeof n === 'number' && Number.isFinite(n) ? n : fallback;
const unit = (n: unknown, fallback: number) => Math.max(0, Math.min(1, finite(n, fallback)));
export function parseMousePreferences(raw: string | null): MousePreferences {
  try {
    const p = JSON.parse(raw ?? '{}');
    return {
      visible: p.visible === true,
      position: { x: unit(p.position?.x, 1), y: unit(p.position?.y, 0.65) },
      sensitivity: Math.max(0.25, Math.min(3, finite(p.sensitivity, 1))),
      handedness: p.handedness === 'left' ? 'left' : 'right', haptics: p.haptics === true,
    };
  } catch { return { ...DEFAULT_MOUSE_PREFS, position: { ...DEFAULT_MOUSE_PREFS.position } }; }
}
export interface MouseRect extends Point2D, Size2D {}
export const rectsOverlap = (a: MouseRect, b: MouseRect) =>
  a.x < b.x + b.width + 8 && a.x + a.width + 8 > b.x &&
  a.y < b.y + b.height + 8 && a.y + a.height + 8 > b.y;
export function placeMouse(position: Point2D, size: Size2D, viewport: Size2D, insets: SafeAreaInsetsLike, obstacle: MouseRect | null): Point2D | null {
  const min = clampToolbarPosition({ x: -Infinity, y: -Infinity }, size, viewport, insets);
  const max = clampToolbarPosition({ x: Infinity, y: Infinity }, size, viewport, insets);
  if (size.width > viewport.width - insets.left - insets.right - 16 || size.height > viewport.height - insets.top - insets.bottom - 16) return null;
  const desired = { x: min.x + position.x * (max.x - min.x), y: min.y + position.y * (max.y - min.y) };
  if (!obstacle || !rectsOverlap({ ...desired, ...size }, obstacle)) return desired;
  // Try each edge of the toolbar, then safe-area corners; choose the nearest free location.
  const candidates = [
    { x: desired.x, y: obstacle.y + obstacle.height + 8 },
    { x: desired.x, y: obstacle.y - size.height - 8 },
    { x: obstacle.x - size.width - 8, y: desired.y },
    { x: obstacle.x + obstacle.width + 8, y: desired.y },
    min, max, { x: min.x, y: max.y }, { x: max.x, y: min.y },
  ].map(p => clampToolbarPosition(p, size, viewport, insets))
    .filter(p => !rectsOverlap({ ...p, ...size }, obstacle));
  candidates.sort((a, b) => Math.hypot(a.x - desired.x, a.y - desired.y) - Math.hypot(b.x - desired.x, b.y - desired.y));
  return candidates[0] ?? null;
}
export function normalizeMousePosition(p: Point2D, size: Size2D, viewport: Size2D, insets: SafeAreaInsetsLike): Point2D {
  const min = clampToolbarPosition({ x: -Infinity, y: -Infinity }, size, viewport, insets);
  const max = clampToolbarPosition({ x: Infinity, y: Infinity }, size, viewport, insets);
  return { x: unit((p.x - min.x) / (max.x - min.x || 1), 0), y: unit((p.y - min.y) / (max.y - min.y || 1), 0) };
}
export interface MouseInputHandle {
  isPointerSuppressed(): boolean;
  sendMouseClick(x: number, y: number, button: string): void;
  sendMouseDown(x: number, y: number, button: string): void;
  sendMouseUp(x: number, y: number, button: string): void;
  sendMouseScroll(x: number, y: number, delta: number, deltaX?: number): void;
  releaseHeldInput(): void;
}
/** RN-runtime adapter; all authorization, capability and reliable-channel gates remain in the handle. */
export class VirtualMouseInput {
  private residual = { x: 0, y: 0 };
  constructor(private getHandle: () => MouseInputHandle | null, private getCursor: () => Point2D) {}
  click(button: 'left' | 'right' | 'middle', count = 1): boolean {
    const h = this.getHandle();
    if (!h || h.isPointerSuppressed()) return false;
    const p = this.getCursor();
    for (let i = 0; i < Math.min(2, count); i++) h.sendMouseClick(p.x, p.y, button);
    return true;
  }
  setDrag(held: boolean): boolean {
    const h = this.getHandle();
    if (!held) { this.release(); return true; }
    if (!h || h.isPointerSuppressed()) return false;
    const p = this.getCursor();
    h.sendMouseDown(p.x, p.y, 'left');
    return true;
  }
  scroll(dx: number, dy: number, sensitivity: number): boolean {
    const h = this.getHandle();
    if (!h || h.isPointerSuppressed()) { this.resetWheel(); return false; }
    if (![dx, dy, sensitivity].every(Number.isFinite)) return false;
    const factor = Math.max(0.25, Math.min(3, sensitivity));
    this.residual.x += dx * factor; this.residual.y += dy * factor;
    const x = Math.trunc(this.residual.x / 24), y = Math.trunc(this.residual.y / 24);
    this.residual.x -= x * 24; this.residual.y -= y * 24;
    if (!x && !y) return false;
    const p = this.getCursor();
    h.sendMouseScroll(p.x, p.y, -y || 0, -x || 0);
    return true;
  }
  resetWheel(): void { this.residual = { x: 0, y: 0 }; }
  release(): void { this.resetWheel(); this.getHandle()?.releaseHeldInput(); }
}
