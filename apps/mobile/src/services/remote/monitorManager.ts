import { GeometryHold } from './geometryHold';

/**
 * Multi-monitor state and control protocol manager.
 *
 * Uses existing Breeze control messages (`list_monitors`, `switch_monitor`,
 * `monitors`, `monitor_switched`, `request_keyframe`) and does NOT depend on
 * `previewFeatures` (which is absent on Breeze v0.131.0).
 */

export interface RemoteMonitorInfo {
  index: number;
  name: string;
  width: number;
  height: number;
  x?: number;
  y?: number;
  isPrimary: boolean;
}

export interface MonitorStateSnapshot {
  monitors: RemoteMonitorInfo[];
  activeIndex: number;
  remoteWidth: number;
  remoteHeight: number;
}

function parseMonitor(raw: unknown): RemoteMonitorInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (typeof m.index !== 'number' || !Number.isInteger(m.index)) return null;
  if (typeof m.width !== 'number' || typeof m.height !== 'number') return null;
  return {
    index: m.index,
    name: typeof m.name === 'string' && m.name.length > 0 ? m.name : `Display ${m.index + 1}`,
    width: m.width,
    height: m.height,
    x: typeof m.x === 'number' ? m.x : undefined,
    y: typeof m.y === 'number' ? m.y : undefined,
    isPrimary: m.isPrimary === true,
  };
}

export class MonitorManager {
  private monitors: RemoteMonitorInfo[] = [];
  private activeIndex = 0;
  private remoteWidth = 0;
  private remoteHeight = 0;

  constructor(
    private readonly geometryHold: GeometryHold,
    private readonly now: () => number = () => Date.now(),
  ) {}

  snapshot(): MonitorStateSnapshot {
    return {
      monitors: this.monitors.map((m) => ({ ...m })),
      activeIndex: this.activeIndex,
      remoteWidth: this.remoteWidth,
      remoteHeight: this.remoteHeight,
    };
  }

  noteVideoDimensions(width: number, height: number): void {
    if (width > 0 && height > 0) {
      this.remoteWidth = width;
      this.remoteHeight = height;
    }
  }

  isPointerHeldByGeometry(now = this.now()): boolean {
    return this.geometryHold.shouldHold(this.remoteWidth, this.remoteHeight, now);
  }

  requestList(sendControl: (payload: Record<string, unknown>) => void): void {
    sendControl({ type: 'list_monitors' });
  }

  switchMonitor(
    index: number,
    sendControl: (payload: Record<string, unknown>) => void,
  ): void {
    sendControl({ type: 'switch_monitor', value: index });
  }

  onControlMessage(
    msg: Record<string, unknown>,
    sendControl?: (payload: Record<string, unknown>) => void,
  ): boolean {
    if (msg.type === 'monitors' && Array.isArray(msg.monitors)) {
      const wasEmpty = this.monitors.length === 0;
      const parsed = msg.monitors
        .map(parseMonitor)
        .filter((m): m is RemoteMonitorInfo => m !== null);
      this.monitors = parsed;
      const primary = parsed.find((m) => m.isPrimary);
      if (
        parsed.length > 0 &&
        (wasEmpty || !parsed.some((m) => m.index === this.activeIndex))
      ) {
        this.activeIndex = primary ? primary.index : parsed[0].index;
      }
      const active = parsed.find((m) => m.index === this.activeIndex);
      if (active && this.remoteWidth === 0) {
        this.remoteWidth = active.width;
        this.remoteHeight = active.height;
      }
      return true;
    }

    if (msg.type === 'monitor_switched') {
      this.geometryHold.onControlMessage(msg, this.now());
      if (typeof msg.index === 'number' && Number.isInteger(msg.index)) {
        this.activeIndex = msg.index;
      }
      if (typeof msg.width === 'number' && msg.width > 0) {
        this.remoteWidth = msg.width;
      }
      if (typeof msg.height === 'number' && msg.height > 0) {
        this.remoteHeight = msg.height;
      }
      sendControl?.({ type: 'request_keyframe' });
      return true;
    }

    return false;
  }
}
