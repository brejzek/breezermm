import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  Pressable,
  Text,
  View,
  useColorScheme,
} from 'react-native';

import {
  type AdaptiveLayoutTier,
  type Point2D,
  type SafeAreaInsetsLike,
  type Size2D,
} from '../../lib/adaptiveLayout';
import {
  clampFloatingControlPosition,
  computeFloatingControlBounds,
} from '../../lib/safeAreaLayout';
import type { MouseRect } from '../../services/remote/virtualMouse';
import type { ClipboardPolicyState } from '../../services/remote/clipboardSync';
import { QUALITY_PRESETS, type QualityPreset } from '../../services/remote/qualityManager';
import type { InputMode } from '../../services/remote/remoteSessionController';
import type { ConnectionMetrics } from '../../services/remote/types';
import { palette, radii, spacing, type } from '../../theme';

interface Props {
  mouseVisible: boolean;
  onToggleMouse: () => void;
  onBoundsChange: (bounds: MouseRect) => void;
  tier: AdaptiveLayoutTier;
  position: Point2D;
  viewport: Size2D;
  insets: SafeAreaInsetsLike;
  onPositionChange: (next: Point2D) => void;
  deviceName: string;
  inputMode: InputMode;
  dragLocked: boolean;
  keyboardOpen: boolean;
  specialKeysOpen: boolean;
  dedicatedTrackpadVisible: boolean;
  monitorCount: number;
  activeMonitorIndex: number;
  clipboard: ClipboardPolicyState;
  qualityPreset: QualityPreset;
  metrics: ConnectionMetrics | null;
  zoomScale: number;
  onToggleInputMode: () => void;
  onToggleDragLock: () => void;
  onToggleKeyboard: () => void;
  onToggleSpecialKeys: () => void;
  onOpenMonitorPicker: () => void;
  onCopyFromRemote: () => void;
  onPasteToRemote: () => void;
  onCycleQuality: () => void;
  onRequestKeyframe: () => void;
  onToggleDedicatedTrackpad: () => void;
  onResetZoom: () => void;
  onDisconnect: () => void;
}

export function FloatingToolbar({
  mouseVisible,
  onToggleMouse,
  onBoundsChange,
  tier,
  position,
  viewport,
  insets,
  onPositionChange,
  deviceName,
  inputMode,
  dragLocked,
  keyboardOpen,
  specialKeysOpen,
  dedicatedTrackpadVisible,
  monitorCount,
  activeMonitorIndex,
  clipboard,
  qualityPreset,
  metrics,
  zoomScale,
  onToggleInputMode,
  onToggleDragLock,
  onToggleKeyboard,
  onToggleSpecialKeys,
  onOpenMonitorPicker,
  onCopyFromRemote,
  onPasteToRemote,
  onCycleQuality,
  onRequestKeyframe,
  onToggleDedicatedTrackpad,
  onResetZoom,
  onDisconnect,
}: Props) {
  const scheme = useColorScheme();
  const isDark = scheme !== 'light';
  const [collapsed, setCollapsed] = useState(false);
  const [size, setSize] = useState<Size2D>({ width: 280, height: 52 });

  const bg = isDark ? 'rgba(18, 18, 22, 0.92)' : 'rgba(248, 248, 250, 0.94)';
  const border = isDark ? palette.dark.border : 'rgba(0, 0, 0, 0.14)';
  const textHi = isDark ? '#F5F5F7' : '#111114';
  const textLo = isDark ? '#9A9AA4' : '#5E5E68';
  const chipBg = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)';
  const activeBg = palette.brand.base;

  useEffect(() => { onBoundsChange({ ...position, ...size }); }, [position.x, position.y, size.width, size.height, onBoundsChange]);

  const toolbarBoundsConfig = useMemo(
    () => computeFloatingControlBounds(viewport, insets, size),
    [viewport.width, viewport.height, insets.top, insets.right, insets.bottom, insets.left, size.width, size.height],
  );

  useEffect(() => {
    const clamped = clampFloatingControlPosition(position, size, viewport, insets);
    if (clamped.x !== position.x || clamped.y !== position.y) {
      onPositionChange(clamped);
    }
  }, [
    position.x,
    position.y,
    size.width,
    size.height,
    viewport.width,
    viewport.height,
    insets.top,
    insets.right,
    insets.bottom,
    insets.left,
    onPositionChange,
  ]);

  const dragOrigin = useRef(position);
  const dragContext = useRef({ position, size, viewport, insets, onPositionChange });
  dragContext.current = { position, size, viewport, insets, onPositionChange };
  const panResponder = useMemo(() => PanResponder.create({
    // Let header buttons receive taps; claim only an intentional drag.
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4,
    onPanResponderGrant: () => {
      dragOrigin.current = dragContext.current.position;
    },
    onPanResponderMove: (_, g) => {
      const current = dragContext.current;
      current.onPositionChange(clampFloatingControlPosition(
        { x: dragOrigin.current.x + g.dx, y: dragOrigin.current.y + g.dy },
        current.size, current.viewport, current.insets,
      ));
    },
  }), []);

  const qualityLabel = metrics
    ? [
        metrics.iceCandidatePairType === 'relay'
          ? 'TURN'
          : metrics.iceCandidatePairType === 'direct'
            ? 'DIRECT'
            : null,
        metrics.fps !== null ? `${metrics.fps}fps` : null,
        metrics.rttMs !== null ? `${metrics.rttMs}ms` : null,
        metrics.lossPct !== undefined && metrics.lossPct !== null
          ? `${metrics.lossPct}% loss`
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Connecting';

  if (collapsed) {
    return (
      <View
        onLayout={(e) => setSize(e.nativeEvent.layout)}
        style={{
          position: 'absolute',
          left: position.x,
          top: position.y,
          maxWidth: toolbarBoundsConfig.maxWidth,
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: bg,
          borderRadius: radii.full,
          borderWidth: 1,
          borderColor: border,
          paddingHorizontal: spacing[2],
          paddingVertical: spacing[1],
          gap: spacing[2],
        }}
      >
        <View
          {...panResponder.panHandlers}
          style={{
            minWidth: 44,
            minHeight: 44,
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <Pressable
            accessibilityLabel="Expand remote desktop toolbar"
            onPress={() => setCollapsed(false)}
            style={{
              minWidth: 44,
              minHeight: 44,
              justifyContent: 'center',
              alignItems: 'center',
              paddingHorizontal: spacing[2],
            }}
          >
            <Text style={[type.metaCaps, { color: textHi }]}>Controls</Text>
          </Pressable>
        </View>
        <Pressable
          accessibilityLabel="Disconnect remote desktop"
          onPress={onDisconnect}
          style={{
            minWidth: 44,
            minHeight: 44,
            borderRadius: radii.full,
            backgroundColor: palette.deny.base,
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: spacing[3],
          }}
        >
          <Text style={[type.bodyMd, { color: '#fff', fontSize: 13 }]}>End</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View
      onLayout={(e) => setSize(e.nativeEvent.layout)}
      style={{
        position: 'absolute',
        left: position.x,
        top: position.y,
        maxWidth: toolbarBoundsConfig.maxWidth,
        backgroundColor: bg,
        borderRadius: radii.xl,
        borderWidth: 1,
        borderColor: border,
        padding: spacing[2],
        gap: spacing[2],
      }}
    >
      {/* Top Drag Handle + Status + Disconnect */}
      <View
        {...panResponder.panHandlers}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing[2],
          paddingHorizontal: spacing[1],
        }}
      >
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={[type.bodyMd, { color: textHi, fontSize: 13 }]}>
            {deviceName}
          </Text>
          <Text numberOfLines={1} style={[type.meta, { color: textLo, fontSize: 11 }]}>
            {qualityLabel}
          </Text>
        </View>

        <Pressable
          accessibilityLabel="Collapse toolbar"
          onPress={() => setCollapsed(true)}
          style={{
            minWidth: 44,
            minHeight: 44,
            borderRadius: radii.md,
            backgroundColor: chipBg,
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: spacing[2],
          }}
        >
          <Text style={[type.metaCaps, { color: textHi }]}>Hide</Text>
        </Pressable>

        <Pressable
          accessibilityLabel="Disconnect remote desktop"
          onPress={onDisconnect}
          style={{
            minWidth: 44,
            minHeight: 44,
            borderRadius: radii.md,
            backgroundColor: palette.deny.base,
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: spacing[3],
          }}
        >
          <Text style={[type.bodyMd, { color: '#fff', fontSize: 13 }]}>End</Text>
        </Pressable>
      </View>

      {/* Action Buttons Row */}
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: spacing[2],
        }}
      >
        <ToolbarButton label="Mouse" active={mouseVisible} chipBg={chipBg} activeBg={activeBg} textColor={textHi} onPress={onToggleMouse} />
        <ToolbarButton
          label={inputMode === 'trackpad' ? 'Trackpad' : 'Direct'}
          active={false}
          chipBg={chipBg}
          activeBg={activeBg}
          textColor={textHi}
          onPress={onToggleInputMode}
        />
        <ToolbarButton
          label={dragLocked ? 'Drag: On' : 'Drag'}
          active={dragLocked}
          chipBg={chipBg}
          activeBg={activeBg}
          textColor={textHi}
          onPress={onToggleDragLock}
        />
        <ToolbarButton
          label={keyboardOpen ? 'Hide KB' : 'Keys'}
          accessibilityLabel={keyboardOpen ? 'Hide keyboard' : 'Show keyboard'}
          active={keyboardOpen}
          chipBg={chipBg}
          activeBg={activeBg}
          textColor={textHi}
          onPress={onToggleKeyboard}
        />
        <ToolbarButton
          label="Fn/Mod"
          accessibilityLabel={specialKeysOpen ? 'Hide function keys' : 'Show function and system keys'}
          active={specialKeysOpen}
          chipBg={chipBg}
          activeBg={activeBg}
          textColor={textHi}
          onPress={onToggleSpecialKeys}
        />
        {monitorCount > 1 ? (
          <ToolbarButton
            label={`Mon ${activeMonitorIndex + 1}/${monitorCount}`}
            active={false}
            chipBg={chipBg}
            activeBg={activeBg}
            textColor={textHi}
            onPress={onOpenMonitorPicker}
          />
        ) : null}
        {clipboard.ready && clipboard.hostToViewer && clipboard.hasRemoteText ? (
          <ToolbarButton
            label="Copy"
            active={false}
            chipBg={chipBg}
            activeBg={activeBg}
            textColor={textHi}
            onPress={onCopyFromRemote}
          />
        ) : null}
        {clipboard.ready && clipboard.viewerToHost ? (
          <ToolbarButton
            label="Paste"
            active={false}
            chipBg={chipBg}
            activeBg={activeBg}
            textColor={textHi}
            onPress={onPasteToRemote}
          />
        ) : null}
        <ToolbarButton
          label={`Qual: ${QUALITY_PRESETS[qualityPreset].label}`}
          active={qualityPreset !== 'auto'}
          chipBg={chipBg}
          activeBg={activeBg}
          textColor={textHi}
          onPress={onCycleQuality}
        />
        <ToolbarButton
          label="Keyframe"
          active={false}
          chipBg={chipBg}
          activeBg={activeBg}
          textColor={textHi}
          onPress={onRequestKeyframe}
        />
        {tier !== 'compact' ? (
          <ToolbarButton
            label="Pad Dock"
            active={dedicatedTrackpadVisible}
            chipBg={chipBg}
            activeBg={activeBg}
            textColor={textHi}
            onPress={onToggleDedicatedTrackpad}
          />
        ) : null}
        {zoomScale > 1.05 ? (
          <ToolbarButton
            label={`${zoomScale.toFixed(1)}x`}
            active={false}
            chipBg={chipBg}
            activeBg={activeBg}
            textColor={textHi}
            onPress={onResetZoom}
          />
        ) : null}
      </View>
    </View>
  );
}

function ToolbarButton({
  label,
  accessibilityLabel,
  active,
  chipBg,
  activeBg,
  textColor,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  active: boolean;
  chipBg: string;
  activeBg: string;
  textColor: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={{
        minWidth: 44,
        minHeight: 44,
        paddingHorizontal: spacing[3],
        borderRadius: radii.md,
        backgroundColor: active ? activeBg : chipBg,
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <Text
        style={[
          type.bodyMd,
          { color: active ? '#fff' : textColor, fontSize: 12 },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}
