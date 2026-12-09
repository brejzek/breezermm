import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  MAIN_ROOT_STACK_OPTIONS,
  REMOTE_FILES_PUSH_OPTIONS,
  REMOTE_TOOL_PUSH_OPTIONS,
  STANDARD_STACK_SCREEN_OPTIONS,
  shouldConfirmRemoteDesktopDisconnect,
  shouldConfirmRemoteFilesClose,
  shouldConfirmTerminalDisconnect,
  shouldEnableRemoteDesktopSwipeBack,
  shouldEnableRemoteFilesSwipeBack,
  shouldEnableTerminalSwipeBack,
} from './navigationGesturePolicy';
import type { RemoteSessionState } from '../services/remote/types';

const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(resolve(here, rel), 'utf8');

describe('navigationGesturePolicy (native iOS swipe-back & active session safety)', () => {
  it('enables native interactive swipe-back on standard stacks and uses card push for remote tools', () => {
    expect(STANDARD_STACK_SCREEN_OPTIONS.gestureEnabled).toBe(true);
    expect(MAIN_ROOT_STACK_OPTIONS.gestureEnabled).toBe(true);

    // Remote tools stay in the native stack hierarchy (not fullScreenModal)
    // so SafeAreaProvider stays live across fold/unfold/rotation and native
    // swipe-back works whenever no active session is endangered.
    expect(REMOTE_TOOL_PUSH_OPTIONS.presentation).toBe('card');
    expect(REMOTE_TOOL_PUSH_OPTIONS.headerShown).toBe(false);
    expect(REMOTE_TOOL_PUSH_OPTIONS.gestureEnabled).toBe(false);

    expect(REMOTE_FILES_PUSH_OPTIONS.presentation).toBe('card');
    expect(REMOTE_FILES_PUSH_OPTIONS.headerShown).toBe(false);
    expect(REMOTE_FILES_PUSH_OPTIONS.gestureEnabled).toBe(true);
  });

  it('disables swipe-back during active Remote Desktop sessions and enables it when idle/ended/error', () => {
    const activeStates: RemoteSessionState[] = [
      'creating_session',
      'exchanging_token',
      'fetching_ice',
      'gathering_offer',
      'awaiting_answer',
      'awaiting_consent',
      'connecting_media',
      'connected',
      'reconnecting',
    ];
    for (const state of activeStates) {
      expect(shouldEnableRemoteDesktopSwipeBack(state, false), state).toBe(false);
    }

    const inactiveStates: RemoteSessionState[] = ['idle', 'ended', 'error'];
    for (const state of inactiveStates) {
      expect(shouldEnableRemoteDesktopSwipeBack(state, false), state).toBe(true);
    }
    expect(shouldEnableRemoteDesktopSwipeBack('connected', true)).toBe(true);

    expect(shouldConfirmRemoteDesktopDisconnect('connected')).toBe(true);
    expect(shouldConfirmRemoteDesktopDisconnect('reconnecting')).toBe(true);
    expect(shouldConfirmRemoteDesktopDisconnect('ended')).toBe(false);
    expect(shouldConfirmRemoteDesktopDisconnect('error')).toBe(false);
    expect(shouldConfirmRemoteDesktopDisconnect('idle')).toBe(false);
  });

  it('gates Terminal swipe-back and close confirmation on connection status', () => {
    expect(shouldEnableTerminalSwipeBack('disconnected')).toBe(true);
    expect(shouldEnableTerminalSwipeBack('connecting')).toBe(false);
    expect(shouldEnableTerminalSwipeBack('connected')).toBe(false);

    expect(shouldConfirmTerminalDisconnect('disconnected')).toBe(false);
    expect(shouldConfirmTerminalDisconnect('connecting')).toBe(true);
    expect(shouldConfirmTerminalDisconnect('connected')).toBe(true);
  });

  it('gates Remote Files swipe-back and close confirmation on transfer busy and prompt state', () => {
    expect(shouldEnableRemoteFilesSwipeBack(false, false)).toBe(true);
    expect(shouldEnableRemoteFilesSwipeBack(true, false)).toBe(false);
    expect(shouldEnableRemoteFilesSwipeBack(false, true)).toBe(false);
    expect(shouldEnableRemoteFilesSwipeBack(true, true)).toBe(false);

    expect(shouldConfirmRemoteFilesClose(false)).toBe(false);
    expect(shouldConfirmRemoteFilesClose(true)).toBe(true);
  });
});

describe('navigator, safe-area, and overlay regression contracts', () => {
  it('removes fullScreenModal from MainNavigator and enables native header on SystemsDevices', () => {
    const navSrc = readSrc('./MainNavigator.tsx');
    expect(navSrc).not.toContain("presentation: 'fullScreenModal'");
    expect(navSrc).toContain('STANDARD_STACK_SCREEN_OPTIONS');
    expect(navSrc).toContain('MAIN_ROOT_STACK_OPTIONS');
    expect(navSrc).toContain('REMOTE_TOOL_PUSH_OPTIONS');
    expect(navSrc).toContain('REMOTE_FILES_PUSH_OPTIONS');
    expect(navSrc).toMatch(/name="SystemsDevices"[\s\S]*?headerShown:\s*true/);
  });

  it('wires safe-area-aware asymmetric insets across Close buttons and audited screens', () => {
    const terminal = readSrc('../screens/terminal/TerminalScreen.tsx');
    expect(terminal).toContain('useEffectiveSafeAreaInsets');
    expect(terminal).toContain('paddingLeft: insets.left');
    expect(terminal).toContain('paddingRight: insets.right');
    expect(terminal).toContain('shouldEnableTerminalSwipeBack');
    expect(terminal).toContain('shouldConfirmTerminalDisconnect');

    const files = readSrc('../screens/files/RemoteFilesScreen.tsx');
    expect(files).toContain('useEffectiveSafeAreaInsets');
    expect(files).toContain('ModalSafeAreaFrame');
    expect(files).toContain('paddingLeft: insets.left');
    expect(files).toContain('paddingRight: insets.right');
    expect(files).toContain('shouldEnableRemoteFilesSwipeBack');
    expect(files).toContain('shouldConfirmRemoteFilesClose');

    const settings = readSrc('../screens/chat/components/SettingsSheet.tsx');
    expect(settings).toContain('ModalSafeAreaFrame');
    expect(settings).toContain('useEffectiveSafeAreaInsets');
    expect(settings).toContain('paddingRight: insetRight');
    expect(settings).toContain('accessibilityLabel="Close Settings"');

    const devicesList = readSrc('../screens/devices/DevicesListScreen.tsx');
    expect(devicesList).toContain('useEffectiveSafeAreaInsets');
    expect(devicesList).toContain('navigation.setOptions');
    expect(devicesList).not.toContain('paddingTop: insets.top');

    const deviceDetail = readSrc('../screens/devices/DeviceDetailScreen.tsx');
    expect(deviceDetail).toContain('useEffectiveSafeAreaInsets');
    expect(deviceDetail).toContain('paddingLeft: insets.left');
    expect(deviceDetail).toContain('paddingRight: insets.right');

    const monitorModal = readSrc('../screens/remote/MonitorPickerModal.tsx');
    expect(monitorModal).toContain('ModalSafeAreaFrame');
    expect(monitorModal).toContain('useEffectiveSafeAreaInsets');
  });

  it('cleans up held mouse/modifiers and session only on committed route removal, never on layout resize', () => {
    const rd = readSrc('../screens/remote/RemoteDesktopScreen.tsx');
    expect(rd).toContain('useEffectiveSafeAreaInsets');
    expect(rd).toContain('clampFloatingControlPosition');
    expect(rd).toContain('shouldEnableRemoteDesktopSwipeBack');
    expect(rd).toContain('shouldConfirmRemoteDesktopDisconnect');
    expect(rd).toContain("navigation.addListener('beforeRemove'");
    expect(rd).toContain('releaseMouse()');
    expect(rd).toContain('releaseRemoteModifiers()');
    expect(rd).toContain('arbiterRef.current?.suppressAndRelease');

    // Session lifecycle effect must depend only on device identity, never layout/insets
    const ensureEffect = rd.match(/remoteSessionController\.ensureSession\([\s\S]*?\},\s*\[([^\]]+)\]\);/);
    expect(ensureEffect).not.toBeNull();
    expect(ensureEffect?.[1].trim()).toBe('device.id, device.name');
  });

  it('prevents non-interactive overlays from intercepting edge navigation touches', () => {
    const toast = readSrc('../components/Toast.tsx');
    expect(toast).toContain('pointerEvents="none"');
    expect(toast).toContain('left: insets.left');
    expect(toast).toContain('right: insets.right');

    const settings = readSrc('../screens/chat/components/SettingsSheet.tsx');
    expect(settings).toContain('pointerEvents="none"');
  });
});
