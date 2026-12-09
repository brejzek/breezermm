/**
 * Connection quality preset controller using existing Breeze `control` channel
 * messages (`set_fps`, `set_bitrate`, `request_keyframe`).
 */

export type QualityPreset = 'auto' | 'cellular' | 'balanced' | 'high';

export interface QualityPresetSpec {
  id: QualityPreset;
  label: string;
  fps: number;
  bitrateBps: number | null; // null = let agent ABR manage bitrate
}

export const QUALITY_PRESETS: Record<QualityPreset, QualityPresetSpec> = {
  auto: { id: 'auto', label: 'Auto', fps: 30, bitrateBps: null },
  cellular: { id: 'cellular', label: 'Cellular', fps: 15, bitrateBps: 1_000_000 },
  balanced: { id: 'balanced', label: 'Balanced', fps: 30, bitrateBps: 3_000_000 },
  high: { id: 'high', label: 'High', fps: 60, bitrateBps: 8_000_000 },
};

export function applyQualityPreset(
  preset: QualityPreset,
  sendControl: (payload: Record<string, unknown>) => boolean,
): void {
  const spec = QUALITY_PRESETS[preset];
  sendControl({ type: 'set_fps', value: spec.fps });
  if (spec.bitrateBps !== null) {
    sendControl({ type: 'set_bitrate', value: spec.bitrateBps });
  }
}

export function sendKeyframeRequest(
  sendControl: (payload: Record<string, unknown>) => boolean,
): void {
  sendControl({ type: 'request_keyframe' });
}
