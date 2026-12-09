import { describe, expect, it, vi } from 'vitest';
import { GEOMETRY_HOLD_MAX_MS, GeometryHold } from './geometryHold';
import { MonitorManager } from './monitorManager';

describe('monitorManager & GeometryHold', () => {
  it('lists and switches monitors without depending on previewFeatures', () => {
    let now = 1000;
    const hold = new GeometryHold();
    const mgr = new MonitorManager(hold, () => now);
    const sendControl = vi.fn();

    mgr.requestList(sendControl);
    expect(sendControl).toHaveBeenCalledWith({ type: 'list_monitors' });

    mgr.onControlMessage(
      {
        type: 'monitors',
        monitors: [
          { index: 0, name: 'Built-in Retina', width: 2560, height: 1600, isPrimary: false },
          { index: 1, name: 'Dell 4K', width: 3840, height: 2160, isPrimary: true },
        ],
      },
      sendControl,
    );

    const snap = mgr.snapshot();
    expect(snap.monitors.length).toBe(2);
    expect(snap.activeIndex).toBe(1);
    expect(snap.remoteWidth).toBe(3840);

    mgr.switchMonitor(0, sendControl);
    expect(sendControl).toHaveBeenCalledWith({ type: 'switch_monitor', value: 0 });

    mgr.onControlMessage(
      {
        type: 'monitor_switched',
        index: 0,
        width: 2560,
        height: 1600,
        inputEpoch: 2,
        geoEpoch: 3,
      },
      sendControl,
    );
    expect(sendControl).toHaveBeenCalledWith({ type: 'request_keyframe' });
    expect(mgr.snapshot().activeIndex).toBe(0);
    expect(mgr.snapshot().remoteWidth).toBe(2560);
  });

  it('holds pointer input during resolution_change until dimensions match or timeout expires', () => {
    let now = 1000;
    const hold = new GeometryHold();
    hold.onControlMessage(
      {
        type: 'monitor_switched',
        index: 0,
        width: 1920,
        height: 1080,
        reason: 'resolution_change',
      },
      now,
    );

    expect(hold.shouldHold(2560, 1440, now)).toBe(true);
    expect(hold.shouldHold(1920, 1080, now + 100)).toBe(false);

    // Timeout expiration releases hold even if video dimensions never matched
    hold.onControlMessage(
      {
        type: 'monitor_switched',
        index: 0,
        width: 1280,
        height: 720,
        reason: 'resolution_change',
      },
      now,
    );
    expect(hold.shouldHold(1920, 1080, now + GEOMETRY_HOLD_MAX_MS - 1)).toBe(true);
    expect(hold.shouldHold(1920, 1080, now + GEOMETRY_HOLD_MAX_MS)).toBe(false);
  });
});
