import { useRemoteToolPrivacy } from '../../lib/useRemoteToolPrivacy';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { WebView, type DomWebViewRef } from '@expo/dom-webview';
import * as Clipboard from 'expo-clipboard';
import { useEffectiveSafeAreaInsets } from '../../lib/useEffectiveSafeAreaInsets';
import { shouldConfirmTerminalDisconnect, shouldEnableTerminalSwipeBack } from '../../navigation/navigationGesturePolicy';
import type { Device } from '../../services/api';
import { useSupportToolAccess } from '../../lib/useSupportToolAccess';
import { TerminalSession, type TerminalStatus } from '../../services/terminal/TerminalSession';
import { MAX_INPUT_CHARACTERS, MAX_OUTPUT_CHARACTERS, requiresPasteConfirmation, TERMINAL_KEYS } from '../../services/terminal/protocol';
import { rendererMessage, terminalHtml } from './terminalHtml';

interface Props { route: { params: { device: Device } }; navigation: { goBack: () => void; setOptions?: (options: { gestureEnabled?: boolean }) => void } }
const TERMINAL_SOURCE = { uri: `data:text/html;charset=utf-8,${encodeURIComponent(terminalHtml())}` };

export function TerminalScreen({ route, navigation }: Props) {
    useRemoteToolPrivacy();
  const { device } = route.params;
  const access = useSupportToolAccess();
  const insets = useEffectiveSafeAreaInsets();
  const web = useRef<DomWebViewRef | null>(null);
  const [status, setStatus] = useState<TerminalStatus>('disconnected');
  const [notice, setNotice] = useState('Connect to start a new shell.');
  const [fontSize, setFontSize] = useState(14);
  const rendererReady = useRef(false);
  const [rendererAvailable, setRendererAvailable] = useState(false);
  const mounted = useRef(true);
  const awaitingWrite = useRef(false);
  const output = useRef('');
  const copyRequested = useRef(false);
  const session = useRef<TerminalSession | null>(null);
  const inject = useCallback((message: object) => web.current?.injectJavaScript(rendererMessage(message)), []);
  const flush = useCallback(() => {
    if (!rendererReady.current || awaitingWrite.current || !output.current) return;
    const data = output.current.slice(0, 16384);
    output.current = output.current.slice(data.length);
    awaitingWrite.current = true;
    inject({ type: 'write', data });
  }, [inject]);

  useEffect(() => {
    mounted.current = true;
    const connection = new TerminalSession({
      status: (next, message) => {
        if (!mounted.current) return;
        setStatus(next);
        setNotice(message || (next === 'connected' ? 'Connected · agent service context' : next === 'connecting' ? 'Authorizing terminal…' : 'Disconnected · reconnect starts a new shell'));
      },
      reset: () => { output.current = ''; awaitingWrite.current = false; inject({ type: 'reset' }); },
      output: (data) => {
        if (output.current.length + data.length > MAX_OUTPUT_CHARACTERS) {
          void connection.disconnect();
          if (mounted.current) setNotice('Output exceeded the display buffer. Session closed safely.');
          return;
        }
        output.current += data;
        flush();
      },
    });
    session.current = connection;
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        copyRequested.current = false;
        output.current = '';
        inject({ type: 'reset' });
        void connection.disconnect();
      }
    });
    return () => {
      mounted.current = false;
      listener.remove();
      output.current = '';
      copyRequested.current = false;
      void connection.disconnect();
      session.current = null;
    };
  }, [flush, inject]);

  useEffect(() => {
    if (!access.loading && !access.terminal) {
      void session.current?.disconnect();
      inject({ type: 'reset' });
    }
  }, [access.loading, access.terminal, inject]);

  useEffect(() => {
    navigation.setOptions?.({ gestureEnabled: shouldEnableTerminalSwipeBack(status) });
  }, [navigation, status]);

  const handleClose = useCallback(() => {
    const leave = () => {
      void session.current?.disconnect();
      navigation.goBack();
    };
    if (shouldConfirmTerminalDisconnect(status)) {
      Alert.alert(
        'Disconnect terminal?',
        'Closing will disconnect the active remote shell session.',
        [
          { text: 'Stay', style: 'cancel' },
          { text: 'Disconnect', style: 'destructive', onPress: leave },
        ],
      );
      return;
    }
    leave();
  }, [navigation, status]);

  const send = (data: string) => {
    if (!session.current?.input(data)) Alert.alert('Input unavailable', 'Connect first, or reduce the amount of pasted text.');
  };
  const paste = (data: string) => {
    if (!data) return;
    if (data.length > MAX_INPUT_CHARACTERS) { Alert.alert('Paste too large', 'Use File Browser to transfer this content.'); return; }
    const capturedInput = session.current?.captureInput();
    const sendPaste = () => {
      if (!capturedInput?.(data)) Alert.alert('Paste cancelled', 'The original shell is no longer available.');
    };
    if (requiresPasteConfirmation(data)) {
      Alert.alert('Paste commands?', 'This paste contains line breaks or control characters and may execute multiple commands in the remote shell.', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Paste', style: 'destructive', onPress: sendPaste },
      ]);
    } else sendPaste();
  };
  const onMessage = (raw: string) => {
    if (raw.length > MAX_OUTPUT_CHARACTERS) return;
    try {
      const message = JSON.parse(raw);
      switch (message?.type) {
        case 'ready': rendererReady.current = true; setRendererAvailable(true); inject({ type: 'font', size: fontSize }); flush(); break;
        case 'written': awaitingWrite.current = false; flush(); break;
        case 'input': if (typeof message.data === 'string') send(message.data); break;
        case 'paste': if (typeof message.data === 'string') paste(message.data); break;
        case 'resize': if (typeof message.cols === 'number' && typeof message.rows === 'number') session.current?.resize(message.cols, message.rows); break;
        case 'selection':
          if (copyRequested.current && typeof message.data === 'string') {
            copyRequested.current = false;
            if (message.data) void Clipboard.setStringAsync(message.data);
            else Alert.alert('Select text first', 'Touch and hold terminal text to select it, then tap Copy.');
          }
          break;
      }
    } catch { /* Unrecognized renderer messages never reach terminal input. */ }
  };
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={action} style={[styles.button, disabled && styles.disabled]}>
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
  const connected = status === 'connected';
  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={0}>
      <View style={[styles.header, { paddingTop: insets.top + 8, paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }]}>
        <View style={styles.titleRow}>
        <Text style={[styles.device, { flex: 1 }]} numberOfLines={1}>{device.hostname || device.name}</Text>
        {button('Close', handleClose)}
        </View>
        <Text style={styles.context}>{/windows/i.test(device.os || '') ? 'PowerShell' : 'Default Unix shell'} · Agent service account</Text>
        <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>
      </View>
      <ScrollView horizontal style={styles.actions} contentContainerStyle={[styles.actionContent, { paddingLeft: insets.left + 8, paddingRight: insets.right + 8 }]} keyboardShouldPersistTaps="always">
        {button(status === 'connecting' ? 'Cancel' : connected ? 'Disconnect' : 'Connect', () => {
          if (connected || status === 'connecting') void session.current?.disconnect();
          else if (access.terminal && device.status !== 'offline') void session.current?.connect(device.id);
        }, !rendererAvailable || (!connected && status !== 'connecting' && (access.loading || !access.terminal || device.status === 'offline')))}
        {button('Keyboard', () => inject({ type: 'focus' }), !connected)}
        {button('Copy', () => { copyRequested.current = true; inject({ type: 'copy' }); })}
        {button('Paste', () => {
          const target = session.current;
          const capturedInput = target?.captureInput();
          void Clipboard.getStringAsync().then(data => {
            if (!data || !capturedInput) return;
            if (data.length > MAX_INPUT_CHARACTERS) { Alert.alert('Paste too large', 'Use File Browser to transfer this content.'); return; }
            const perform = () => { if (!capturedInput(data)) Alert.alert('Paste cancelled', 'The original shell is no longer available.'); };
            if (requiresPasteConfirmation(data)) Alert.alert('Paste commands?', 'Line breaks or control characters can execute multiple commands.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Paste', style: 'destructive', onPress: perform }]);
            else perform();
          });
        }, !connected)}
        {button('Clear', () => inject({ type: 'clear' }))}
        {button('A−', () => { const size = Math.max(10, fontSize - 1); setFontSize(size); inject({ type: 'font', size }); })}
        {button('A+', () => { const size = Math.min(28, fontSize + 1); setFontSize(size); inject({ type: 'font', size }); })}
      </ScrollView>
      <View style={[styles.terminalWrap, { paddingLeft: insets.left, paddingRight: insets.right }]}><WebView ref={web} style={styles.terminal} source={TERMINAL_SOURCE} useExpoModulesBridge={false} webviewDebuggingEnabled={false}
        hideKeyboardAccessoryView onMessage={(event) => onMessage(event.nativeEvent.data)}
        onContentProcessDidTerminate={() => { rendererReady.current = false; setRendererAvailable(false); void session.current?.disconnect(); setNotice('Terminal renderer stopped. Leave and reopen Terminal.'); }}
      /></View>
      <ScrollView horizontal style={styles.shortcuts} contentContainerStyle={[styles.actionContent, { paddingLeft: insets.left + 8, paddingRight: insets.right + 8, paddingBottom: Math.max(insets.bottom, 6) }]} keyboardShouldPersistTaps="always">
        {Object.entries(TERMINAL_KEYS).map(([label, data]) => button(label, () => send(data), !connected))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#071217' },
  header: { paddingVertical: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  device: { color: '#e4edef', fontSize: 18, fontWeight: '600' },
  context: { color: '#aec0c8', fontSize: 12, marginTop: 3 },
  notice: { color: '#aec0c8', fontSize: 12, marginTop: 4 },
  actions: { flexGrow: 0, maxHeight: 56 }, shortcuts: { flexGrow: 0, maxHeight: 100 },
  actionContent: { paddingHorizontal: 8, paddingVertical: 4, gap: 6, alignItems: 'flex-start' },
  button: { minWidth: 44, minHeight: 44, borderRadius: 8, backgroundColor: '#17313b', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  buttonText: { color: '#e4edef', fontSize: 14 }, disabled: { opacity: 0.4 },
  terminalWrap: { flex: 1, backgroundColor: '#071217' },
  terminal: { flex: 1, backgroundColor: '#071217' },
});
