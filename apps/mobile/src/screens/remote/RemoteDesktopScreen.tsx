import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  type AppStateStatus,
  Keyboard,
  Platform,
  Pressable,
  StatusBar,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RTCView } from 'react-native-webrtc';
import NetInfo from '@react-native-community/netinfo';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import * as ScreenOrientation from 'expo-screen-orientation';

import { Spinner } from '../../components/Spinner';
import { useToast } from '../../components/toast/ToastHost';
import {
  clampToolbarPosition,
  classifyLayoutTier,
  defaultInputModeForTier,
} from '../../lib/adaptiveLayout';
import type { Device } from '../../services/api';
import { GestureArbiter, type GestureContext } from '../../services/remote/gestureArbiter';
import {
  sendSpecialKey,
  sendSoftwareText,
} from '../../services/remote/keyboardProtocol';
import {
  type ModifierKey,
  createInitialModifiers,
  toggleModifier,
} from '../../services/remote/modifierState';
import type { QualityPreset } from '../../services/remote/qualityManager';
import {
  type RemoteControllerSnapshot,
  remoteSessionController,
} from '../../services/remote/remoteSessionController';
import type { RemoteSessionState } from '../../services/remote/types';
import {
  type Dimensions2D,
  IDENTITY_TRANSFORM,
  type ViewportTransform,
  computeEdgeAutoPan,
  computeKeyboardPanOffset,
  preserveViewportCenterOnResize,
  remoteToScreen,
} from '../../services/remote/viewportMath';
import { reactNativeWebRTCAdapter } from '../../services/remote/webrtcAdapter';
import { palette, radii, spacing, type } from '../../theme';
import { FloatingToolbar } from './FloatingToolbar';
import { KeyboardAccessoryBar } from './KeyboardAccessoryBar';
import { MonitorPickerModal } from './MonitorPickerModal';
import { useRemoteDesktopGestures } from './useRemoteDesktopGestures';

interface Props {
  route: { params: { device: Device } };
  navigation: { goBack: () => void };
}

function statusLabel(state: RemoteSessionState, deviceName: string): string {
  switch (state) {
    case 'creating_session':
      return 'Creating remote session…';
    case 'exchanging_token':
      return 'Authorizing viewer session…';
    case 'fetching_ice':
      return 'Fetching ICE & TURN configuration…';
    case 'gathering_offer':
      return 'Gathering network candidates…';
    case 'awaiting_answer':
      return `Connecting to ${deviceName}…`;
    case 'awaiting_consent':
      return `Waiting for user approval on ${deviceName}…`;
    case 'connecting_media':
      return 'Negotiating H.264 video stream…';
    case 'connected':
      return 'Connected';
    case 'reconnecting':
      return 'Reconnecting…';
    case 'ended':
      return 'Session ended';
    case 'error':
      return 'Connection failed';
    default:
      return 'Initializing…';
  }
}

export function RemoteDesktopScreen({ route, navigation }: Props) {
  useKeepAwake();

  const { device } = route.params;
  const toast = useToast();
  const windowDims = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tier = classifyLayoutTier(windowDims.width, windowDims.height);

  const [snap, setSnap] = useState<RemoteControllerSnapshot>(() =>
    remoteSessionController.getSnapshot(),
  );
  const [viewportSize, setViewportSize] = useState<Dimensions2D>({
    width: windowDims.width,
    height: windowDims.height,
  });
  const [transform, setTransform] = useState<ViewportTransform>(IDENTITY_TRANSFORM);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [specialKeysOpen, setSpecialKeysOpen] = useState(false);
  const [monitorPickerOpen, setMonitorPickerOpen] = useState(false);
  const [modifiers, setModifiers] = useState(createInitialModifiers);
  const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState);
  const [toolbarPos, setToolbarPos] = useState(() =>
    clampToolbarPosition(
      { x: insets.left + 12, y: insets.top + 8 },
      { width: 280, height: 96 },
      windowDims,
      insets,
    ),
  );

  const transformRef = useRef<ViewportTransform>(IDENTITY_TRANSFORM);
  const displayedTransformRef = useRef<ViewportTransform>(IDENTITY_TRANSFORM);
  const keyboardShiftYRef = useRef(0);
  const prevViewportRef = useRef<Dimensions2D>(viewportSize);
  const scaleSv = useSharedValue(1);
  const txSv = useSharedValue(0);
  const tySv = useSharedValue(0);
  const keyboardShiftYSv = useSharedValue(0);
  const cursorXSv = useSharedValue(0);
  const cursorYSv = useSharedValue(0);
  const viewportWidthSv = useSharedValue(viewportSize.width);
  const viewportHeightSv = useSharedValue(viewportSize.height);
  const remoteWidthSv = useSharedValue(1920);
  const remoteHeightSv = useSharedValue(1080);

  const applyTransform = useCallback(
    (next: ViewportTransform) => {
      transformRef.current = next;
      displayedTransformRef.current = {
        ...next,
        translateY: next.translateY + keyboardShiftYRef.current,
      };
      scaleSv.value = next.scale;
      txSv.value = next.translateX;
      tySv.value = next.translateY;
      setTransform(next);
    },
    [scaleSv, txSv, tySv],
  );

  // Subscribe to independent session controller (survives layout/fold/resize).
  // Capture initial tier mode via ref so layout/orientation changes never re-run ensureSession.
  const initialInputModeRef = useRef(defaultInputModeForTier(tier));
  useEffect(() => {
    const off = remoteSessionController.subscribe(setSnap);
    void remoteSessionController.ensureSession(
      device.id,
      device.name,
      initialInputModeRef.current,
      { adapter: reactNativeWebRTCAdapter },
    );
    return off;
  }, [device.id, device.name]);

  // Update default input mode on layout tier transitions if user hasn't picked one
  useEffect(() => {
    remoteSessionController.applyDefaultInputModeIfUnset(defaultInputModeForTier(tier));
  }, [tier]);

  // Unlock portrait + landscape rotation during remote session
  useEffect(() => {
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.ALL).catch(() => {});
    return () => {
      const isPad = Platform.OS === 'ios' && Platform.isPad;
      if (!isPad) {
        void ScreenOrientation.lockAsync(
          ScreenOrientation.OrientationLock.PORTRAIT_UP,
        ).catch(() => {});
      }
    };
  }, []);

  // Protect screen contents & release held input on background/inactive
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
      if (nextState !== 'active') {
        remoteSessionController.onBackgrounded();
        setModifiers(createInitialModifiers());
      }
    });
    return () => sub.remove();
  }, []);

  // Track software keyboard height for cursor auto-panning
  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboardHeight(e.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Trigger clean reconnection on network interface transitions (Wi-Fi <-> cellular)
  const prevNetTypeRef = useRef<string | null>(null);
  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const nextType = state.type;
      const connected = state.isConnected !== false;
      if (
        prevNetTypeRef.current !== null &&
        prevNetTypeRef.current !== nextType &&
        connected
      ) {
        remoteSessionController.onNetworkChanged(true);
      }
      prevNetTypeRef.current = nextType;
    });
    return () => unsub();
  }, []);

  // Clamp toolbar inside safe areas on window/insets changes
  useEffect(() => {
    setToolbarPos((cur) =>
      clampToolbarPosition(cur, { width: 280, height: 96 }, windowDims, insets),
    );
  }, [windowDims, insets]);

  const remoteDims: Dimensions2D = useMemo(() => {
    if (snap.monitors.remoteWidth > 0 && snap.monitors.remoteHeight > 0) {
      return { width: snap.monitors.remoteWidth, height: snap.monitors.remoteHeight };
    }
    return { width: 1920, height: 1080 };
  }, [snap.monitors.remoteWidth, snap.monitors.remoteHeight]);

  // Mutable RN geometry avoids the initial-render closures in the long-lived arbiter.
  const geometryRef = useRef({ viewportSize, remoteDims, snap });
  geometryRef.current = { viewportSize, remoteDims, snap };
  const arbiterRef = useRef<GestureArbiter | null>(null);
  if (!arbiterRef.current) {
    arbiterRef.current = new GestureArbiter({
      sendPointerMove: (x, y) => remoteSessionController.getHandle()?.sendPointerMove(x, y),
      sendMouseDown: (x, y, b) => remoteSessionController.getHandle()?.sendMouseDown(x, y, b),
      sendMouseUp: (x, y, b) => remoteSessionController.getHandle()?.sendMouseUp(x, y, b),
      sendMouseClick: (x, y, b) => remoteSessionController.getHandle()?.sendMouseClick(x, y, b),
      sendMouseScroll: (x, y, d, dx) => remoteSessionController.getHandle()?.sendMouseScroll(x, y, d, dx),
      onCursorUpdate: (c) => {
        setCursorPos(c);
        const current = geometryRef.current;
        const base = transformRef.current;
        if (current.snap.inputMode !== 'trackpad') return;
        const panned = computeEdgeAutoPan(c, current.viewportSize, current.remoteDims, base);
        if (panned.translateX !== base.translateX || panned.translateY !== base.translateY) {
          applyTransform(panned);
        }
      },
      onTransformChange: applyTransform,
      onHaptic: (kind) => {
        void Haptics.impactAsync(
          kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light,
        ).catch(() => {});
      },
    });
  }

  const buildGestureContext = useCallback((): GestureContext => {
    const current = geometryRef.current;
    return {
      mode: current.snap.inputMode,
      dragLocked: current.snap.dragLocked,
      sensitivity: current.snap.pointerSensitivity,
      viewport: current.viewportSize,
      remote: current.remoteDims,
      transform: displayedTransformRef.current,
      suppressed: remoteSessionController.getHandle()?.isPointerSuppressed() ?? true,
    };
  }, []);

  // UI owns intermediate frames. RN mirrors numeric transforms for input mapping;
  // React only commits the completed gesture (HUD/resize state), not every frame.
  const acceptUITransform = useCallback((scale: number, x: number, y: number, finished: boolean) => {
    const next = { scale, translateX: x, translateY: y };
    transformRef.current = next;
    displayedTransformRef.current = {
      ...next,
      translateY: y + keyboardShiftYRef.current,
    };
    if (finished) setTransform(next);
  }, []);

  useEffect(() => {
    const arbiter = arbiterRef.current;
    if (!arbiter) return;
    const cursor = snap.remoteCursor?.visible ? snap.remoteCursor : arbiter.getCursor();
    if (arbiter.getState() === 'idle') arbiter.setCursor(cursor.x, cursor.y, remoteDims);
  }, [snap.remoteCursor, remoteDims]);

  // Handle viewport resize (fold/unfold, orientation, iPad Split View):
  // suppress pointer input briefly and preserve visible remote center.
  const handleViewportLayout = useCallback(
    (nextWidth: number, nextHeight: number) => {
      if (nextWidth <= 0 || nextHeight <= 0) return;
      const prev = prevViewportRef.current;
      if (prev.width === nextWidth && prev.height === nextHeight) return;

      prevViewportRef.current = { width: nextWidth, height: nextHeight };
      const nextDims = { width: nextWidth, height: nextHeight };
      setViewportSize(nextDims);

      remoteSessionController.onGeometryTransition();
      arbiterRef.current?.suppressAndRelease(buildGestureContext());

      const preserved = preserveViewportCenterOnResize(
        transformRef.current,
        prev,
        nextDims,
        remoteDims,
      );
      applyTransform(preserved);
    },
    [applyTransform, buildGestureContext, remoteDims],
  );

  const keyboardShiftY = useMemo(() => {
    if (!keyboardOpen || keyboardHeight <= 0) return 0;
    const shifted = computeKeyboardPanOffset(
      cursorPos,
      viewportSize,
      remoteDims,
      transform,
      keyboardHeight,
    );
    return shifted.translateY - transform.translateY;
  }, [keyboardOpen, keyboardHeight, cursorPos, viewportSize, remoteDims, transform]);

  keyboardShiftYRef.current = keyboardShiftY;

  useEffect(() => {
    keyboardShiftYSv.value = keyboardShiftY;
    displayedTransformRef.current = {
      ...transformRef.current,
      translateY: transformRef.current.translateY + keyboardShiftY,
    };
  }, [keyboardShiftY, keyboardShiftYSv]);

  const activeCursor = snap.remoteCursor?.visible ? snap.remoteCursor : cursorPos;

  useEffect(() => {
    cursorXSv.value = activeCursor.x;
    cursorYSv.value = activeCursor.y;
  }, [activeCursor.x, activeCursor.y, cursorXSv, cursorYSv]);

  useEffect(() => {
    viewportWidthSv.value = viewportSize.width;
    viewportHeightSv.value = viewportSize.height;
    remoteWidthSv.value = remoteDims.width;
    remoteHeightSv.value = remoteDims.height;
  }, [
    viewportSize.width,
    viewportSize.height,
    remoteDims.width,
    remoteDims.height,
    viewportWidthSv,
    viewportHeightSv,
    remoteWidthSv,
    remoteHeightSv,
  ]);

  const animatedVideoStyle = useAnimatedStyle(() => ({
    flex: 1,
    transform: [
      { translateX: txSv.value },
      { translateY: tySv.value + keyboardShiftYSv.value },
      { scale: scaleSv.value },
    ],
  }));

  const handleDisconnect = useCallback(async () => {
    await remoteSessionController.disconnect();
    navigation.goBack();
  }, [navigation]);

  const handleRetry = useCallback(() => {
    void remoteSessionController.startNewSession(
      device.id,
      device.name,
      defaultInputModeForTier(tier),
      { adapter: reactNativeWebRTCAdapter },
    );
  }, [device.id, device.name, tier]);

  const { composedGestures, dockGesture } = useRemoteDesktopGestures({
    arbiter: arbiterRef.current,
    getContext: buildGestureContext,
    onTransform: acceptUITransform,
    scale: scaleSv,
    x: txSv,
    y: tySv,
    keyboardShiftY: keyboardShiftYSv,
    width: viewportSize.width,
    height: viewportSize.height,
    direct: snap.inputMode === 'direct',
    dragLocked: snap.dragLocked,
  });

  const isBackgroundProtected = appState !== 'active';
  const showFailureCard =
    (snap.sessionState === 'error' || snap.sessionState === 'ended') &&
    snap.errorMessage !== null;

  const animatedCursorStyle = useAnimatedStyle(() => {
    const point = remoteToScreen(
      cursorXSv.value,
      cursorYSv.value,
      { width: viewportWidthSv.value, height: viewportHeightSv.value },
      { width: remoteWidthSv.value, height: remoteHeightSv.value },
      {
        scale: scaleSv.value,
        translateX: txSv.value,
        translateY: tySv.value + keyboardShiftYSv.value,
      },
    );
    return { left: (point?.x ?? 0) - 8, top: (point?.y ?? 0) - 8 };
  });

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <StatusBar hidden={!showFailureCard} barStyle="light-content" />

      {/* Main Video + Gesture Canvas */}
      <View
        style={{ flex: 1, overflow: 'hidden' }}
      >
        {snap.streamUrl && !isBackgroundProtected && !showFailureCard ? (
          <GestureDetector gesture={composedGestures}>
            <View
              style={{ flex: 1 }}
              onLayout={(e) => handleViewportLayout(e.nativeEvent.layout.width, e.nativeEvent.layout.height)}
            >
              <Animated.View style={animatedVideoStyle}>
                <RTCView
                  streamURL={snap.streamUrl}
                  objectFit="contain"
                  style={{ flex: 1, backgroundColor: '#000' }}
                />
              </Animated.View>

              {/* Remote / Trackpad Cursor Indicator */}
              {(snap.inputMode === 'trackpad' || snap.remoteCursor?.visible) ? (
                <Animated.View
                  pointerEvents="none"
                  style={[animatedCursorStyle, {
                    position: 'absolute',
                    width: 16,
                    height: 16,
                    borderRadius: 8,
                    borderWidth: 2,
                    borderColor: '#FFFFFF',
                    backgroundColor: 'rgba(59, 130, 246, 0.75)',
                  }]}
                />
              ) : null}
            </View>
          </GestureDetector>
        ) : null}

        {/* Optional Dedicated Virtual Trackpad Dock (Expanded & Tablet layouts) */}
        {snap.streamUrl &&
        tier !== 'compact' &&
        snap.dedicatedTrackpadVisible &&
        !isBackgroundProtected &&
        !showFailureCard ? (
          <View
            style={{
              height: 140,
              backgroundColor: 'rgba(20, 20, 26, 0.94)',
              borderTopWidth: 1,
              borderColor: palette.dark.border,
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <GestureDetector gesture={dockGesture}>
              <View
                style={{
                  width: '100%',
                  height: '100%',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Text style={[type.metaCaps, { color: palette.dark.textLo }]}>
                  Dedicated Trackpad Area
                </Text>
              </View>
            </GestureDetector>
          </View>
        ) : null}
      </View>

      {/* Background / App Switcher Privacy Cover */}
      {isBackgroundProtected ? (
        <View
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: palette.dark.bg0,
            justifyContent: 'center',
            alignItems: 'center',
            padding: spacing[6],
          }}
        >
          <Text style={[type.bodyMd, { color: palette.dark.textHi, textAlign: 'center' }]}>
            Remote session protected while in background
          </Text>
        </View>
      ) : null}

      {/* Connecting / Consent Wait Overlay */}
      {!snap.streamUrl && !showFailureCard && !isBackgroundProtected ? (
        <View
          style={{
            position: 'absolute',
            inset: 0,
            justifyContent: 'center',
            alignItems: 'center',
            padding: spacing[6],
            backgroundColor: palette.dark.bg0,
          }}
        >
          <Spinner size={32} color={palette.brand.base} />
          <Text
            style={[
              type.title,
              { color: palette.dark.textHi, marginTop: spacing[4], textAlign: 'center' },
            ]}
          >
            {statusLabel(snap.sessionState, device.name)}
          </Text>
          <Text
            style={[
              type.meta,
              { color: palette.dark.textLo, marginTop: spacing[2], textAlign: 'center' },
            ]}
          >
            H.264 WebRTC · {snap.inputMode === 'trackpad' ? 'Virtual Trackpad' : 'Direct Touch'}
          </Text>
        </View>
      ) : null}

      {/* Error / Terminal Session Ended Card */}
      {showFailureCard && !isBackgroundProtected ? (
        <View
          style={{
            position: 'absolute',
            inset: 0,
            justifyContent: 'center',
            alignItems: 'center',
            padding: spacing[6],
            backgroundColor: palette.dark.bg0,
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 420,
              backgroundColor: palette.dark.bg2,
              borderRadius: radii.xl,
              borderWidth: 1,
              borderColor: palette.dark.border,
              padding: spacing[5],
            }}
          >
            <Text style={[type.title, { color: palette.dark.textHi }]}>
              {snap.isTerminalEnd ? 'Session Ended' : 'Connection Error'}
            </Text>
            <Text style={[type.body, { color: palette.dark.textMd, marginTop: spacing[2] }]}>
              {snap.errorMessage}
            </Text>
            <View style={{ flexDirection: 'row', gap: spacing[3], marginTop: spacing[5] }}>
              {!snap.isTerminalEnd ? (
                <Pressable
                  onPress={handleRetry}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    borderRadius: radii.lg,
                    backgroundColor: palette.brand.base,
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Text style={[type.bodyMd, { color: '#fff' }]}>Retry</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => void handleDisconnect()}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: radii.lg,
                  borderWidth: 1,
                  borderColor: palette.dark.border,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Text style={[type.bodyMd, { color: palette.dark.textHi }]}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {/* Reconnecting Non-Blocking Banner */}
      {snap.sessionState === 'reconnecting' && !isBackgroundProtected ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: insets.bottom + 24,
            alignSelf: 'center',
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing[2],
            paddingHorizontal: spacing[4],
            paddingVertical: spacing[2],
            borderRadius: radii.full,
            backgroundColor: 'rgba(18, 18, 22, 0.9)',
            borderWidth: 1,
            borderColor: palette.warning.base,
          }}
        >
          <Spinner size={14} color={palette.warning.base} />
          <Text style={[type.bodyMd, { color: '#fff', fontSize: 13 }]}>
            Reconnecting… Input paused
          </Text>
        </View>
      ) : null}

      {/* Floating Repositionable HUD */}
      {!showFailureCard && !isBackgroundProtected ? (
        <FloatingToolbar
          tier={tier}
          position={toolbarPos}
          viewport={windowDims}
          insets={insets}
          onPositionChange={setToolbarPos}
          deviceName={device.name}
          inputMode={snap.inputMode}
          dragLocked={snap.dragLocked}
          keyboardOpen={keyboardOpen}
          dedicatedTrackpadVisible={snap.dedicatedTrackpadVisible}
          monitorCount={snap.monitors.monitors.length}
          activeMonitorIndex={snap.monitors.activeIndex}
          clipboard={snap.clipboard}
          qualityPreset={snap.qualityPreset}
          metrics={snap.metrics}
          zoomScale={transform.scale}
          onToggleInputMode={() =>
            remoteSessionController.setInputMode(
              snap.inputMode === 'trackpad' ? 'direct' : 'trackpad',
            )
          }
          onToggleDragLock={() => remoteSessionController.setDragLocked(!snap.dragLocked)}
          onToggleKeyboard={() => setKeyboardOpen((v) => !v)}
          onToggleSpecialKeys={() => setSpecialKeysOpen((v) => !v)}
          onOpenMonitorPicker={() => setMonitorPickerOpen(true)}
          onCopyFromRemote={() => {
            const handle = remoteSessionController.getHandle();
            if (!handle) return;
            try {
              const text = handle.takeRemoteClipboardText();
              void Clipboard.setStringAsync(text).then(() => {
                toast.show({ kind: 'success', text: 'Copied remote clipboard to device.' });
              });
            } catch (err) {
              toast.show({
                kind: 'error',
                text: err instanceof Error ? err.message : 'Unable to copy remote clipboard.',
              });
            }
          }}
          onPasteToRemote={() => {
            const handle = remoteSessionController.getHandle();
            if (!handle) return;
            void Clipboard.getStringAsync()
              .then((text) => handle.pasteClipboardText(text))
              .then(() => {
                toast.show({ kind: 'success', text: 'Pasted device clipboard to remote.' });
              })
              .catch((err: unknown) => {
                toast.show({
                  kind: 'error',
                  text: err instanceof Error ? err.message : 'Unable to paste to remote.',
                });
              });
          }}
          onCycleQuality={() => {
            const order: QualityPreset[] = ['auto', 'cellular', 'balanced', 'high'];
            const idx = order.indexOf(snap.qualityPreset);
            const next = order[(idx + 1) % order.length];
            remoteSessionController.setQualityPreset(next);
          }}
          onRequestKeyframe={() => {
            remoteSessionController.getHandle()?.requestKeyframe();
          }}
          onToggleDedicatedTrackpad={() =>
            remoteSessionController.setDedicatedTrackpadVisible(
              !snap.dedicatedTrackpadVisible,
            )
          }
          onResetZoom={() => applyTransform(IDENTITY_TRANSFORM)}
          onDisconnect={() => void handleDisconnect()}
        />
      ) : null}

      {/* Keyboard & Sticky Modifier Accessory Bar */}
      {!showFailureCard && !isBackgroundProtected ? (
        <KeyboardAccessoryBar
          keyboardOpen={keyboardOpen}
          specialKeysOpen={specialKeysOpen}
          osType={remoteSessionController.getHandle()?.getOsType() ?? null}
          modifiers={modifiers}
          onToggleModifier={(key: ModifierKey) =>
            setModifiers((cur) => toggleModifier(cur, key))
          }
          onTextCommit={(text) => {
            const handle = remoteSessionController.getHandle();
            if (!handle) return;
            setModifiers((cur) => sendSoftwareText(text, cur, handle));
          }}
          onBackspace={() => {
            const handle = remoteSessionController.getHandle();
            if (!handle) return;
            setModifiers((cur) => sendSpecialKey('backspace', cur, handle));
          }}
          onEnter={() => {
            const handle = remoteSessionController.getHandle();
            if (!handle) return;
            setModifiers((cur) => sendSpecialKey('return', cur, handle));
          }}
          onSpecialKey={(key) => {
            const handle = remoteSessionController.getHandle();
            if (!handle) return;
            setModifiers((cur) => sendSpecialKey(key, cur, handle));
          }}
          onSendSas={() => remoteSessionController.getHandle()?.sendSas()}
          onLockWorkstation={() =>
            remoteSessionController.getHandle()?.lockWorkstation()
          }
          onReleaseStuckKeys={() => {
            remoteSessionController.getHandle()?.releaseHeldInput();
            setModifiers(createInitialModifiers());
          }}
          onCloseSpecialKeys={() => setSpecialKeysOpen(false)}
        />
      ) : null}

      {/* Multi-Monitor Picker Modal */}
      <MonitorPickerModal
        visible={monitorPickerOpen}
        monitors={snap.monitors.monitors}
        activeIndex={snap.monitors.activeIndex}
        onSelect={(idx) => {
          arbiterRef.current?.suppressAndRelease(buildGestureContext());
          remoteSessionController.getHandle()?.releaseHeldInput();
          applyTransform(IDENTITY_TRANSFORM);
          remoteSessionController.getHandle()?.switchMonitor(idx);
        }}
        onClose={() => setMonitorPickerOpen(false)}
      />
    </View>
  );
}
