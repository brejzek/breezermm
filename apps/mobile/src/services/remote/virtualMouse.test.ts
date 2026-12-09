import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MOUSE_PREFS, normalizeMousePosition, parseMousePreferences, placeMouse, rectsOverlap, VirtualMouseInput } from './virtualMouse';

function fixture() {
  const h = { isPointerSuppressed: vi.fn(() => false), sendMouseClick: vi.fn(), sendMouseDown: vi.fn(), sendMouseUp: vi.fn(), sendMouseScroll: vi.fn(), releaseHeldInput: vi.fn() };
  let handle: typeof h | null = h;
  let cursor = { x: 101, y: 209 };
  const input = new VirtualMouseInput(() => handle, () => cursor);
  return { h, input, move: () => { cursor = { x: 700, y: 300 }; }, detach: () => { handle = null; } };
}
describe('virtual mouse trusted input adapter', () => {
  it('routes all buttons and exactly two double-clicks at the current remote cursor', () => {
    const { h, input, move } = fixture();
    input.click('left'); input.click('right'); input.click('middle'); move(); input.click('left', 2);
    expect(h.sendMouseClick.mock.calls).toEqual([[101,209,'left'],[101,209,'right'],[101,209,'middle'],[700,300,'left'],[700,300,'left']]);
    expect(h.sendMouseDown).not.toHaveBeenCalled();
  });
  it('uses bounded sensitivity, accumulates fractional wheel steps, and supports both axes', () => {
    const { h, input } = fixture();
    expect(input.scroll(0, 12, 1)).toBe(false);
    input.scroll(0, 12, 1);
    expect(h.sendMouseScroll).toHaveBeenLastCalledWith(101,209,-1,0);
    input.scroll(-12, -12, 2);
    expect(h.sendMouseScroll).toHaveBeenLastCalledWith(101,209,1,1);
    input.scroll(0,24,999);
    expect(h.sendMouseScroll).toHaveBeenLastCalledWith(101,209,-3,0);
  });
  it('does not carry a cancelled wheel remainder into a new interaction', () => {
    const { h, input } = fixture();
    input.scroll(0,23,1); input.resetWheel(); input.scroll(0,1,1);
    expect(h.sendMouseScroll).not.toHaveBeenCalled();
    input.scroll(0,23,1); expect(h.sendMouseScroll).toHaveBeenCalledTimes(1);
  });
  it('holds the real left button for drag lock and releases through existing held-input cleanup', () => {
    const { h, input } = fixture();
    expect(input.setDrag(true)).toBe(true);
    expect(h.sendMouseDown).toHaveBeenCalledWith(101,209,'left');
    input.setDrag(false); input.release();
    expect(h.releaseHeldInput).toHaveBeenCalledTimes(2);
  });
  it('blocks click, drag and scroll on authorization/reconnect/geometry suppression', () => {
    const { h, input, detach } = fixture();
    input.scroll(0,23,1); h.isPointerSuppressed.mockReturnValue(true);
    expect(input.click('right')).toBe(false); expect(input.setDrag(true)).toBe(false); input.scroll(0,50,1);
    expect(h.sendMouseClick).not.toHaveBeenCalled(); expect(h.sendMouseDown).not.toHaveBeenCalled(); expect(h.sendMouseScroll).not.toHaveBeenCalled();
    h.isPointerSuppressed.mockReturnValue(false); input.scroll(0,1,1); expect(h.sendMouseScroll).not.toHaveBeenCalled();
    detach(); expect(input.click('left')).toBe(false); expect(() => input.release()).not.toThrow();
  });
  it('rejects invalid wheel numbers without poisoning subsequent valid input', () => {
    const { h, input } = fixture(); input.scroll(NaN,24,1); input.scroll(0,24,1);
    expect(h.sendMouseScroll.mock.calls).toEqual([[101,209,-1,0]]);
  });
});
const insets = { top: 24, bottom: 20, left: 0, right: 0 };
const viewport = { width: 390, height: 844 };
const size = { width: 192, height: 284 };
describe('adaptive virtual mouse positioning and preferences', () => {
  it('round-trips normalized position and clamps to safe bounds', () => {
    const p = placeMouse({ x: 1, y: 1 },size,viewport,insets,null)!;
    expect(p).toEqual({ x: 190, y: 532 });
    expect(normalizeMousePosition(p,size,viewport,insets)).toEqual({ x: 1,y: 1 });
  });
  it('avoids the native keyboard, accessory and measured floating toolbar', () => {
    const obstacle = { x: 8, y: 32, width: 280, height: 148 };
    const keyboardInsets = { ...insets, bottom: 360 };
    const p = placeMouse({ x: 0, y: 0 },size,viewport,keyboardInsets,obstacle)!;
    expect(p).not.toBeNull();
    expect(rectsOverlap({ ...p,...size },obstacle)).toBe(false);
    expect(p.y + size.height).toBeLessThanOrEqual(844-360-8);
  });
  it('returns unavailable when controls cannot safely fit compact or expanded geometry', () => {
    expect(placeMouse({ x: 1,y: 1 },size,{ width: 350,height: 220 },insets,null)).toBeNull();
    expect(placeMouse({ x: 0,y: 0 },size,viewport,insets,{ x: 0,y: 0,width: 390,height: 844 })).toBeNull();
  });
  it('adapts to landscape, tablet split view and changed safe areas', () => {
    for (const dims of [{ width: 844,height: 390 },{ width: 600,height: 900 },{ width: 1366,height: 1024 }]) {
      const p = placeMouse({ x: 1,y: 1 },size,dims,insets,null)!;
      expect(p.x + size.width).toBeLessThanOrEqual(dims.width-8);
      expect(p.y + size.height).toBeLessThanOrEqual(dims.height-insets.bottom-8);
    }
  });
  it('sanitizes malformed persisted settings and retains no remote content', () => {
    expect(parseMousePreferences('broken')).toEqual(DEFAULT_MOUSE_PREFS);
    expect(parseMousePreferences('null')).toEqual(DEFAULT_MOUSE_PREFS);
    const p = parseMousePreferences(JSON.stringify({ visible: true, sensitivity: 9, position: { x: -8,y: 12 },handedness: 'left',haptics: true,transcript: 'secret' }));
    expect(p).toEqual({ visible: true,sensitivity: 3,position: { x: 0,y: 1 },handedness: 'left',haptics: true });
  });
});
