import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import type { RemoteSessionState } from '../services/remote/types';
import type { TerminalStatus } from '../services/terminal/TerminalSession';
import { palette } from '../theme/tokens';
import { fontFamily } from '../theme/typography';

/**
 * Shared native-stack navigation options and interactive swipe-back policy.
 *
 * Ensures every standard pushed stack enables native iOS interactive pop
 * gestures (`UINavigationController.interactivePopGestureRecognizer` and iOS 26+
 * `interactiveContentPopGestureRecognizer`), while remote support tools use
 * standard native stack push presentation (`card`) instead of `fullScreenModal`
 * so they:
 *   1. Stay inside the root `SafeAreaProvider` hierarchy across fold/unfold/resize.
 *   2. Enable native swipe-to-go-back whenever leaving cannot silently destroy an
 *      active session or transfer.
 *   3. Disable accidental swipe-back while an active session/transfer is in flight,
 *      keeping explicit safe-area Close / End controls with confirmation.
 */

export const STANDARD_STACK_SCREEN_OPTIONS: NativeStackNavigationOptions = {
  headerStyle: { backgroundColor: palette.dark.bg0 },
  headerShadowVisible: false,
  headerTintColor: palette.dark.textHi,
  headerTitleStyle: {
    fontFamily: fontFamily.sansSemiBold,
    fontSize: 17,
    color: palette.dark.textHi,
  },
  contentStyle: { backgroundColor: palette.dark.bg0 },
  gestureEnabled: true,
};

export const MAIN_ROOT_STACK_OPTIONS: NativeStackNavigationOptions = {
  headerShown: false,
  contentStyle: { backgroundColor: palette.dark.bg0 },
  gestureEnabled: true,
};

export const REMOTE_TOOL_PUSH_OPTIONS: NativeStackNavigationOptions = {
  presentation: 'card',
  headerShown: false,
  gestureEnabled: false,
};

export const REMOTE_FILES_PUSH_OPTIONS: NativeStackNavigationOptions = {
  presentation: 'card',
  headerShown: false,
  gestureEnabled: true,
};

/**
 * Native swipe-back is enabled on Remote Desktop ONLY when no live stream or
 * connection attempt is active (idle, ended, error, or showing the failure card).
 * While connecting, waiting for consent, connected, or reconnecting, edge swipes
 * belong to the remote session and cannot silently terminate WebRTC.
 */
export function shouldEnableRemoteDesktopSwipeBack(
  sessionState: RemoteSessionState,
  showFailureCard: boolean,
): boolean {
  if (showFailureCard) return true;
  return sessionState === 'idle' || sessionState === 'ended' || sessionState === 'error';
}

/**
 * Prompt disconnect confirmation when tapping End on an active Remote Desktop
 * session (connected or reconnecting). Connecting / ended / error states can
 * leave immediately without extra friction.
 */
export function shouldConfirmRemoteDesktopDisconnect(sessionState: RemoteSessionState): boolean {
  return sessionState === 'connected' || sessionState === 'reconnecting';
}

/**
 * Native swipe-back is enabled on Terminal whenever no live PTY connection or
 * handshake is active. While connecting or connected, accidental edge swipe
 * cannot silently kill the shell.
 */
export function shouldEnableTerminalSwipeBack(status: TerminalStatus): boolean {
  return status !== 'connected' && status !== 'connecting';
}

/**
 * Prompt disconnect confirmation when closing Terminal while connected or connecting.
 */
export function shouldConfirmTerminalDisconnect(status: TerminalStatus): boolean {
  return status === 'connected' || status === 'connecting';
}

/**
 * Native swipe-back is enabled on File Browser whenever browsing cleanly (no
 * transfer/mutation in flight and no prompt modal open).
 */
export function shouldEnableRemoteFilesSwipeBack(
  busy: boolean,
  promptOpen: boolean,
): boolean {
  return !busy && !promptOpen;
}

/**
 * Prompt confirmation before aborting and leaving File Browser while a transfer
 * or remote filesystem operation is actively in flight.
 */
export function shouldConfirmRemoteFilesClose(busy: boolean): boolean {
  return busy;
}
