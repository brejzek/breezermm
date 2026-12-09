import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import type { SafeAreaInsetsLike, Size2D } from '../../lib/adaptiveLayout';
import {
  normalizeMousePosition, placeMouse, type MousePreferences, type MouseRect, type VirtualMouseInput,
} from '../../services/remote/virtualMouse';

interface Props {
  prefs: MousePreferences;
  onPreferences: (next: MousePreferences) => void;
  viewport: Size2D;
  insets: SafeAreaInsetsLike;
  toolbar: MouseRect | null;
  input: VirtualMouseInput;
  enabled: boolean;
  dragLocked: boolean;
  onToggleDrag: () => void;
  onRelease: () => void;
}
const expandedSize = { width: 192, height: 284 };
const collapsedSize = { width: 144, height: 48 };
const buttonStyle = { minWidth: 44, minHeight: 44, paddingHorizontal: 8, alignItems: 'center' as const, justifyContent: 'center' as const, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)' };
export function VirtualMouseOverlay(props: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [settings, setSettings] = useState(false);
  const [measured, setMeasured] = useState<Size2D>(expandedSize);
  const fullPosition = placeMouse(props.prefs.position, measured, props.viewport, props.insets, props.toolbar);
  const compact = collapsed || !fullPosition;
  const size = compact ? collapsedSize : measured;
  const position = compact ? placeMouse(props.prefs.position, size, props.viewport, props.insets, props.toolbar) : fullPosition;
  const latest = useRef({ props, position, size });
  latest.current = { props, position, size };
  const origin = useRef({ x: 0, y: 0 });
  const lastWheel = useRef({ x: 0, y: 0 });
  const wheelMoved = useRef(false);
  const feedback = () => { if (latest.current.props.prefs.haptics) void Haptics.selectionAsync().catch(() => {}); };
  const move = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { origin.current = latest.current.position ?? { x: 0, y: 0 }; latest.current.props.onRelease(); },
    onPanResponderMove: (_, g) => {
      const c = latest.current;
      c.props.onPreferences({ ...c.props.prefs, position: normalizeMousePosition({ x: origin.current.x + g.dx, y: origin.current.y + g.dy }, c.size, c.props.viewport, c.props.insets) });
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderTerminate: () => latest.current.props.onRelease(),
  }), []);
  const wheel = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { lastWheel.current = { x: 0, y: 0 }; wheelMoved.current = false; latest.current.props.input.resetWheel(); },
    onPanResponderMove: (_, g) => {
      if (!latest.current.props.enabled) return;
      if (!wheelMoved.current && Math.hypot(g.dx, g.dy) < 6) return;
      wheelMoved.current = true;
      const c = latest.current.props;
      c.input.scroll(g.dx - lastWheel.current.x, g.dy - lastWheel.current.y, c.prefs.sensitivity);
      lastWheel.current = { x: g.dx, y: g.dy };
    },
    onPanResponderRelease: () => {
      const c = latest.current.props;
      if (!wheelMoved.current && c.enabled && c.input.click('middle')) feedback();
      c.input.resetWheel();
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderTerminate: () => latest.current.props.onRelease(),
  }), []);
  // Moving/resizing controls cannot leave a remote button held; preserve saved expansion preference.
  useEffect(() => { props.onRelease(); }, [compact, props.viewport.width, props.viewport.height, props.insets.bottom, props.insets.top, props.insets.left, props.insets.right, position?.x, position?.y, size.width, size.height, props.enabled, props.onRelease]);
  useEffect(() => () => latest.current.props.onRelease(), []);
  if (!position) return null;
  const update = (patch: Partial<MousePreferences>) => props.onPreferences({ ...props.prefs, ...patch });
  const action = (label: string, onPress: () => void, active = false, disabled = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active, disabled }} disabled={disabled} onPress={onPress} style={[buttonStyle, active && { backgroundColor: '#126c7b' }, disabled && { opacity: 0.45 }]}>
      <Text style={{ color: '#fff', fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
  const click = (button: 'left' | 'right', count = 1) => { if (props.enabled && props.input.click(button, count)) feedback(); };
  return (
    <View testID="virtual-mouse-overlay" onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
      onLayout={e => { if (!compact) { const n = e.nativeEvent.layout; if (n.height !== measured.height || n.width !== measured.width) setMeasured(n); } }}
      style={{ position: 'absolute', left: position.x, top: position.y, width: size.width, padding: compact ? 2 : 8, gap: 4, backgroundColor: 'rgba(25,34,40,0.88)', borderWidth: 1, borderColor: '#7c9299', borderRadius: compact ? 24 : 50, zIndex: 20 }}>
      <View style={{ flexDirection: 'row', gap: 2, justifyContent: 'space-between' }}>
        <View {...move.panHandlers} accessible accessibilityLabel="Move virtual mouse" accessibilityHint="Drag this handle to reposition the mouse" style={buttonStyle}><Text style={{ color: '#fff' }}>⠿</Text></View>
        {action(compact ? 'Open' : 'Fold', () => { props.onRelease(); if (compact) { setSettings(false); setMeasured(expandedSize); setCollapsed(false); } else setCollapsed(true); })}
        {action('Hide', () => { props.onRelease(); update({ visible: false }); })}
      </View>
      {!compact ? <>
        {!settings ? <>
        <View style={{ flexDirection: props.prefs.handedness === 'left' ? 'row-reverse' : 'row', gap: 4, justifyContent: 'center' }}>
          {action('Left', () => click('left'), false, !props.enabled)}
          <View {...wheel.panHandlers} accessible accessibilityRole="adjustable" accessibilityState={{ disabled: !props.enabled }} accessibilityLabel="Scroll wheel; tap for middle click" accessibilityHint="Slide vertically or horizontally to scroll" accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
            onAccessibilityAction={e => { if (!props.enabled) return; if (e.nativeEvent.actionName === 'activate') props.input.click('middle'); else props.input.scroll(0, e.nativeEvent.actionName === 'increment' ? -24 : 24, props.prefs.sensitivity); }}
            style={[buttonStyle, { width: 64, height: 100, backgroundColor: 'rgba(151,180,190,0.24)' }]}><Text style={{ color: '#fff', textAlign: 'center' }}>↕
Wheel
↔</Text></View>
          {action('Right', () => click('right'), false, !props.enabled)}
        </View>
        <View style={{ flexDirection: 'row', gap: 4, justifyContent: 'center' }}>
          {action('Double', () => click('left', 2), false, !props.enabled)}
          {action(props.dragLocked ? 'Drag On' : 'Drag', props.onToggleDrag, props.dragLocked, !props.enabled)}
        </View>
        </> : <>
          <Text style={{ color: '#fff', textAlign: 'center', fontSize: 12 }}>Scroll {props.prefs.sensitivity.toFixed(2)}×</Text>
          <View style={{ flexDirection: 'row', gap: 4, justifyContent: 'center' }}>
            {action('Slower', () => update({ sensitivity: Math.max(0.25, props.prefs.sensitivity - 0.25) }))}
            {action('Faster', () => update({ sensitivity: Math.min(3, props.prefs.sensitivity + 0.25) }))}
          </View>
          {action(`${props.prefs.handedness === 'left' ? 'Left' : 'Right'} handed`, () => { const left = props.prefs.handedness !== 'left'; update({ handedness: left ? 'left' : 'right', position: { ...props.prefs.position, x: left ? 0 : 1 } }); })}
          {action(`Haptics ${props.prefs.haptics ? 'On' : 'Off'}`, () => update({ haptics: !props.prefs.haptics }), props.prefs.haptics)}
        </>}
        {action(settings ? 'Close settings' : 'Mouse settings', () => { props.onRelease(); setSettings(!settings); })}
      </> : null}
    </View>
  );
}
