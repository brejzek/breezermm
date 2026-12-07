import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  type AppStateStatus,
  Platform,
  Pressable,
  StatusBar,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RTCView } from 'react-native-webrtc';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useKeepAwake } from 'expo-keep-awake';

import type { Device } from '../../services/api';
import {
  type ConnectionMetrics,
  type RemoteSessionState,
  SessionEndedError,
} from '../../services/remote/types';
import { reactNativeWebRTCAdapter } from '../../services/remote/webrtcAdapter';
import {
  type RemoteDesktopSessionHandle,
  startRemoteDesktopSession,
} from '../../services/remote/webrtcSession';
import { Spinner } from '../../components/Spinner';
import { palette, radii, spacing, type } from '../../theme';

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
  const [sessionState, setSessionState] = useState<RemoteSessionState>('idle');
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<ConnectionMetrics | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isTerminalEnd, setIsTerminalEnd] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState);
  const [attempt, setAttempt] = useState(0);

  const handleRef = useRef<RemoteDesktopSessionHandle | null>(null);
  const closingRef = useRef(false);

  // Unlock portrait + landscape rotation for remote desktop viewing; restore
  // portrait on exit for iPhones while leaving iPads unlocked.
  useEffect(() => {
    void ScreenOrientation.lockAsync(
      ScreenOrientation.OrientationLock.ALL,
    ).catch(() => {});

    return () => {
      const isPad = Platform.OS === 'ios' && Platform.isPad;
      if (!isPad) {
        void ScreenOrientation.lockAsync(
          ScreenOrientation.OrientationLock.PORTRAIT_UP,
        ).catch(() => {});
      }
    };
  }, []);

  // Protect remote screen contents when backgrounded or inactive (iOS app
  // switcher snapshot protection in addition to AppLockGate).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
    });
    return () => {
      sub.remove();
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    closingRef.current = false;
    setStreamUrl(null);
    setMetrics(null);
    setErrorMessage(null);
    setIsTerminalEnd(false);
    setSessionState('creating_session');

    void startRemoteDesktopSession(
      device.id,
      {
        onStateChange(next) {
          if (!mounted) return;
          setSessionState(next);
        },
        onRemoteStream(url) {
          if (!mounted) return;
          setStreamUrl(url);
        },
        onMetricsUpdate(nextMetrics) {
          if (!mounted) return;
          setMetrics(nextMetrics);
        },
        onEnded(reason, terminal) {
          if (!mounted) return;
          setStreamUrl(null);
          setIsTerminalEnd(terminal);
          setErrorMessage(reason);
          setSessionState('ended');
        },
        onError(err) {
          if (!mounted) return;
          setStreamUrl(null);
          setIsTerminalEnd(err instanceof SessionEndedError);
          setErrorMessage(err.message);
          setSessionState('error');
        },
      },
      { adapter: reactNativeWebRTCAdapter },
    ).then((handle) => {
      if (!mounted) {
        void handle.disconnect();
        return;
      }
      handleRef.current = handle;
    });

    return () => {
      mounted = false;
      const current = handleRef.current;
      handleRef.current = null;
      if (current) {
        void current.disconnect();
      }
    };
  }, [device.id, attempt]);

  const handleDisconnect = useCallback(async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    const current = handleRef.current;
    handleRef.current = null;
    if (current) {
      await current.disconnect();
    }
    navigation.goBack();
  }, [navigation]);

  const handleRetry = useCallback(() => {
    const current = handleRef.current;
    handleRef.current = null;
    if (current) {
      void current.disconnect();
    }
    setAttempt((n) => n + 1);
  }, []);

  const isBackgroundProtected = appState !== 'active';
  const showFailureCard =
    (sessionState === 'error' || sessionState === 'ended') && errorMessage !== null;

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <StatusBar hidden={!hudVisible && !showFailureCard} barStyle="light-content" />

      {/* Live Video Surface */}
      {streamUrl && !isBackgroundProtected && !showFailureCard ? (
        <Pressable
          style={{ flex: 1 }}
          onPress={() => setHudVisible((v) => !v)}
        >
          <RTCView
            streamURL={streamUrl}
            objectFit="contain"
            style={{ flex: 1, backgroundColor: '#000' }}
          />
        </Pressable>
      ) : null}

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
      {!streamUrl && !showFailureCard && !isBackgroundProtected ? (
        <View
          style={{
            flex: 1,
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
            {statusLabel(sessionState, device.name)}
          </Text>
          <Text
            style={[
              type.meta,
              { color: palette.dark.textLo, marginTop: spacing[2], textAlign: 'center' },
            ]}
          >
            View-only POC · H.264 WebRTC
          </Text>
        </View>
      ) : null}

      {/* Error / Terminal Session Ended Card */}
      {showFailureCard && !isBackgroundProtected ? (
        <View
          style={{
            flex: 1,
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
              {isTerminalEnd ? 'Session Ended' : 'Connection Error'}
            </Text>
            <Text
              style={[
                type.body,
                { color: palette.dark.textMd, marginTop: spacing[2] },
              ]}
            >
              {errorMessage}
            </Text>
            <View
              style={{
                flexDirection: 'row',
                gap: spacing[3],
                marginTop: spacing[5],
              }}
            >
              {!isTerminalEnd ? (
                <Pressable
                  onPress={handleRetry}
                  style={{
                    flex: 1,
                    paddingVertical: spacing[3],
                    borderRadius: radii.lg,
                    backgroundColor: palette.brand.base,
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
                  paddingVertical: spacing[3],
                  borderRadius: radii.lg,
                  borderWidth: 1,
                  borderColor: palette.dark.border,
                  alignItems: 'center',
                }}
              >
                <Text style={[type.bodyMd, { color: palette.dark.textHi }]}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {/* Floating Top HUD */}
      {(hudVisible || !streamUrl) && !showFailureCard && !isBackgroundProtected ? (
        <SafeAreaView
          edges={['top', 'left', 'right']}
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
          }}
        >
          <View
            style={{
              marginHorizontal: spacing[3],
              marginTop: spacing[2],
              paddingHorizontal: spacing[3],
              paddingVertical: spacing[2],
              borderRadius: radii.lg,
              backgroundColor: 'rgba(10, 10, 11, 0.85)',
              borderWidth: 1,
              borderColor: palette.dark.border,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing[3],
            }}
          >
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
                <Text
                  numberOfLines={1}
                  style={[type.bodyMd, { color: palette.dark.textHi, flexShrink: 1 }]}
                >
                  {device.name}
                </Text>
                <View
                  style={{
                    paddingHorizontal: spacing[2],
                    paddingVertical: 2,
                    borderRadius: radii.sm,
                    backgroundColor: 'rgba(255,255,255,0.12)',
                  }}
                >
                  <Text style={[type.metaCaps, { color: palette.dark.textMd, fontSize: 10 }]}>
                    VIEW ONLY
                  </Text>
                </View>
              </View>
              {metrics ? (
                <Text
                  numberOfLines={1}
                  style={[type.meta, { color: palette.dark.textLo, marginTop: 2 }]}
                >
                  {[
                    metrics.iceCandidatePairType !== 'unknown'
                      ? metrics.iceCandidatePairType.toUpperCase()
                      : null,
                    metrics.fps !== null ? `${metrics.fps} fps` : null,
                    metrics.rttMs !== null ? `${metrics.rttMs} ms` : null,
                    metrics.kbps !== null ? `${metrics.kbps} kbps` : null,
                    metrics.connectDurationMs !== null
                      ? `init ${(metrics.connectDurationMs / 1000).toFixed(1)}s`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Stream active'}
                </Text>
              ) : null}
            </View>

            <Pressable
              onPress={() => void handleDisconnect()}
              style={{
                paddingHorizontal: spacing[3],
                paddingVertical: spacing[2],
                borderRadius: radii.md,
                backgroundColor: palette.deny.base,
              }}
            >
              <Text style={[type.bodyMd, { color: '#fff', fontSize: 13 }]}>Disconnect</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      ) : null}
    </View>
  );
}
