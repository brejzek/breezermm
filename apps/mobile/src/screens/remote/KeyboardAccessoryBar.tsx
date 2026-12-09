import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import {
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  type TextInputKeyPressEventData,
  View,
  useColorScheme,
} from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import {
  diffTextInput,
  mapHardwareKeyPressToSpecialKey,
} from '../../services/remote/keyboardLayout';
import {
  FUNCTION_KEYS,
  SPECIAL_KEYS,
} from '../../services/remote/keyboardProtocol';
import {
  MODIFIER_KEYS,
  type ModifierKey,
  type ModifierStateMap,
  activeModifiersList,
} from '../../services/remote/modifierState';
import { palette, radii, spacing, type } from '../../theme';

export interface KeyboardAccessoryBarHandle {
  focus: () => void;
  blur: () => void;
  clear: () => void;
}

interface Props {
  keyboardOpen: boolean;
  specialKeysOpen: boolean;
  osType: string | null;
  modifiers: ModifierStateMap;
  keyboardOffsetSv: SharedValue<number>;
  safeAreaPaddingBottom: number;
  safeAreaPaddingLeft: number;
  safeAreaPaddingRight: number;
  onInputFocus: () => void;
  onInputBlur: () => void;
  onAccessoryHeightChange: (height: number) => void;
  onToggleModifier: (key: ModifierKey) => void;
  onToggleSpecialKeys: () => void;
  onTextCommit: (text: string) => void;
  onBackspace: () => void;
  onEnter: () => void;
  onSpecialKey: (key: string) => void;
  onSendSas: () => void;
  onLockWorkstation: () => void;
  onReleaseStuckKeys: () => void;
  onDismissKeyboard: () => void;
  onCloseSpecialKeys: () => void;
}

const MODIFIER_LABELS: Record<ModifierKey, string> = {
  ctrl: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Win',
};

export const KeyboardAccessoryBar = forwardRef<KeyboardAccessoryBarHandle, Props>(
  function KeyboardAccessoryBar(
    {
      keyboardOpen,
      specialKeysOpen,
      osType,
      modifiers,
      keyboardOffsetSv,
      safeAreaPaddingBottom,
      safeAreaPaddingLeft,
      safeAreaPaddingRight,
      onInputFocus,
      onInputBlur,
      onAccessoryHeightChange,
      onToggleModifier,
      onToggleSpecialKeys,
      onTextCommit,
      onBackspace,
      onEnter,
      onSpecialKey,
      onSendSas,
      onLockWorkstation,
      onReleaseStuckKeys,
      onDismissKeyboard,
      onCloseSpecialKeys,
    },
    ref,
  ) {
    const scheme = useColorScheme();
    const isDark = scheme !== 'light';
    const inputRef = useRef<TextInput | null>(null);
    const prevTextRef = useRef('');

    const clearBuffer = useCallback(() => {
      // Reset tracking ref BEFORE calling native clear() so any synthetic
      // onChangeText('') callback from clear() diffs as a no-op.
      prevTextRef.current = '';
      inputRef.current?.clear();
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          inputRef.current?.focus();
        },
        blur: () => {
          clearBuffer();
          inputRef.current?.blur();
        },
        clear: () => {
          clearBuffer();
        },
      }),
      [clearBuffer],
    );

    const visible = keyboardOpen || specialKeysOpen;

    useEffect(() => {
      if (!visible) {
        onAccessoryHeightChange(0);
      }
    }, [visible, onAccessoryHeightChange]);

    // Wipe hidden capture buffer on unmount so entered text never lingers.
    useEffect(() => {
      return () => {
        prevTextRef.current = '';
      };
    }, []);

    const handleChangeText = useCallback(
      (next: string) => {
        const prev = prevTextRef.current;
        const diff = diffTextInput(prev, next);
        prevTextRef.current = next;

        for (let i = 0; i < diff.backspaces; i += 1) {
          onBackspace();
        }
        if (diff.inserted.length > 0) {
          onTextCommit(diff.inserted);
        }
      },
      [onBackspace, onTextCommit],
    );

    const handleKeyPress = useCallback(
      (e: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
        const key = e.nativeEvent.key;
        if (key === 'Backspace') {
          // When buffer is non-empty, onChangeText emits the backspace diff;
          // only fire directly here when the capture field is already empty.
          if (prevTextRef.current.length === 0) {
            onBackspace();
          }
          return;
        }
        const mapped = mapHardwareKeyPressToSpecialKey(key);
        if (mapped) {
          onSpecialKey(mapped);
        }
      },
      [onBackspace, onSpecialKey],
    );

    const handleBlur = useCallback(() => {
      clearBuffer();
      onInputBlur();
    }, [clearBuffer, onInputBlur]);

    const animatedContainerStyle = useAnimatedStyle(() => ({
      bottom: keyboardOffsetSv.value,
    }));

    const bg = isDark ? 'rgba(18, 18, 22, 0.96)' : 'rgba(245, 245, 247, 0.96)';
    const border = isDark ? palette.dark.border : 'rgba(0, 0, 0, 0.14)';
    const chipBg = isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(0, 0, 0, 0.08)';
    const chipBorder = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.12)';
    const textHi = isDark ? '#F5F5F7' : '#111114';
    const isWindows = !osType || osType.toLowerCase().includes('win');
    const hasActiveModifiers = activeModifiersList(modifiers).length > 0;

    return (
      <>
        {/*
          Reliably mounted capture TextInput for RN Fabric first-responder activation.
          Positioned inside window bounds behind the opaque video canvas (zIndex: -1)
          with non-zero frame and alpha (opacity: 0.01) so iOS UIKit accepts
          becomeFirstResponder on a single tap without intercepting canvas touches.
          Privacy/autofill/prediction disabled; buffer wiped on blur/dismiss/background.
        */}
        <TextInput
          ref={inputRef}
          defaultValue=""
          editable
          multiline={false}
          caretHidden
          contextMenuHidden
          showSoftInputOnFocus
          submitBehavior="submit"
          returnKeyType="default"
          autoCorrect={false}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          textContentType="none"
          importantForAutofill="no"
          keyboardAppearance={isDark ? 'dark' : 'light'}
          accessibilityLabel="Remote keyboard input"
          onFocus={onInputFocus}
          onBlur={handleBlur}
          onChangeText={handleChangeText}
          onKeyPress={handleKeyPress}
          onSubmitEditing={onEnter}
          style={{
            position: 'absolute',
            top: 8,
            left: 8,
            width: 32,
            height: 24,
            opacity: 0.01,
            zIndex: -1,
          }}
        />

        {visible ? (
          <Animated.View
            onLayout={(e) => onAccessoryHeightChange(e.nativeEvent.layout.height)}
            style={[
              animatedContainerStyle,
              {
                position: 'absolute',
                left: 0,
                right: 0,
                zIndex: 20,
                backgroundColor: bg,
                borderTopWidth: 1,
                borderColor: border,
                paddingBottom: safeAreaPaddingBottom,
                paddingLeft: safeAreaPaddingLeft,
                paddingRight: safeAreaPaddingRight,
              },
            ]}
          >
            {/* F1-F12 & Remote System Actions Drawer */}
            {specialKeysOpen ? (
              <View
                style={{
                  borderBottomWidth: 1,
                  borderColor: border,
                  paddingHorizontal: spacing[2],
                  paddingVertical: spacing[2],
                  gap: spacing[2],
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingHorizontal: spacing[1],
                  }}
                >
                  <Text style={[type.metaCaps, { color: textHi }]}>Function & System Keys</Text>
                  <Pressable
                    accessibilityLabel="Close function keys drawer"
                    hitSlop={6}
                    onPress={onCloseSpecialKeys}
                    style={{
                      minWidth: 44,
                      minHeight: 32,
                      justifyContent: 'center',
                      alignItems: 'center',
                      paddingHorizontal: spacing[2],
                    }}
                  >
                    <Text style={[type.bodyMd, { color: palette.brand.base, fontSize: 13 }]}>
                      Done
                    </Text>
                  </Pressable>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="always"
                  contentContainerStyle={{ gap: spacing[2], paddingHorizontal: spacing[1] }}
                >
                  {FUNCTION_KEYS.map((fk) => (
                    <KeyChip
                      key={fk}
                      label={fk.toUpperCase()}
                      bg={chipBg}
                      borderColor={chipBorder}
                      textColor={textHi}
                      onPress={() => onSpecialKey(fk)}
                    />
                  ))}
                </ScrollView>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="always"
                  contentContainerStyle={{ gap: spacing[2], paddingHorizontal: spacing[1] }}
                >
                  {isWindows ? (
                    <>
                      <KeyChip
                        label="Ctrl+Alt+Del"
                        bg={palette.deny.base}
                        borderColor={palette.deny.base}
                        textColor="#fff"
                        onPress={onSendSas}
                      />
                      <KeyChip
                        label="Lock PC"
                        bg={chipBg}
                        borderColor={chipBorder}
                        textColor={textHi}
                        onPress={onLockWorkstation}
                      />
                    </>
                  ) : null}
                  <KeyChip
                    label="Release Stuck Keys"
                    bg={hasActiveModifiers ? palette.warning.base : chipBg}
                    borderColor={hasActiveModifiers ? palette.warning.base : chipBorder}
                    textColor={hasActiveModifiers ? '#111114' : textHi}
                    onPress={onReleaseStuckKeys}
                  />
                </ScrollView>
              </View>
            ) : null}

            {/* Compact Horizontally-Scrollable Modifier & Navigation Strip + Pinned Hide */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingVertical: spacing[1],
              }}
            >
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="always"
                style={{ flex: 1 }}
                contentContainerStyle={{
                  paddingHorizontal: spacing[2],
                  gap: spacing[1] + 2,
                  flexDirection: 'row',
                  alignItems: 'center',
                }}
              >
                {MODIFIER_KEYS.map((mod) => {
                  const st = modifiers[mod];
                  const modBg =
                    st === 'locked'
                      ? palette.approve.base
                      : st === 'latched'
                        ? palette.brand.base
                        : chipBg;
                  const modBorder =
                    st === 'locked'
                      ? '#FFFFFF'
                      : st === 'latched'
                        ? palette.brand.base
                        : chipBorder;
                  const suffix = st === 'locked' ? ' 🔒' : st === 'latched' ? ' •' : '';
                  const stateHint =
                    st === 'locked'
                      ? 'locked on'
                      : st === 'latched'
                        ? 'latched for next key'
                        : 'off';
                  return (
                    <KeyChip
                      key={mod}
                      label={`${MODIFIER_LABELS[mod]}${suffix}`}
                      accessibilityLabel={`${MODIFIER_LABELS[mod]} modifier, ${stateHint}`}
                      bg={modBg}
                      borderColor={modBorder}
                      borderWidth={st === 'locked' ? 1.5 : 1}
                      textColor={st === 'off' ? textHi : '#fff'}
                      onPress={() => onToggleModifier(mod)}
                    />
                  );
                })}

                {SPECIAL_KEYS.map((sk) => (
                  <KeyChip
                    key={sk.id}
                    label={sk.label}
                    bg={chipBg}
                    borderColor={chipBorder}
                    textColor={textHi}
                    onPress={() => onSpecialKey(sk.id)}
                  />
                ))}

                <KeyChip
                  label="Fn"
                  accessibilityLabel={
                    specialKeysOpen ? 'Hide function keys' : 'Show F1 to F12 and system keys'
                  }
                  bg={specialKeysOpen ? palette.brand.base : chipBg}
                  borderColor={specialKeysOpen ? palette.brand.base : chipBorder}
                  textColor={specialKeysOpen ? '#fff' : textHi}
                  onPress={onToggleSpecialKeys}
                />

                {isWindows ? (
                  <KeyChip
                    label="CAD"
                    accessibilityLabel="Send Ctrl+Alt+Del"
                    bg={chipBg}
                    borderColor={palette.deny.base}
                    textColor={textHi}
                    onPress={onSendSas}
                  />
                ) : null}

                <KeyChip
                  label="Release"
                  accessibilityLabel="Release stuck keys"
                  bg={hasActiveModifiers ? palette.warning.base : chipBg}
                  borderColor={hasActiveModifiers ? palette.warning.base : chipBorder}
                  textColor={hasActiveModifiers ? '#111114' : textHi}
                  onPress={onReleaseStuckKeys}
                />
              </ScrollView>

              {/* Pinned Hide-Keyboard / Close Action */}
              <View
                style={{
                  borderLeftWidth: 1,
                  borderColor: border,
                  paddingHorizontal: spacing[2],
                  justifyContent: 'center',
                }}
              >
                <KeyChip
                  label={keyboardOpen ? 'Hide' : 'Close'}
                  accessibilityLabel={keyboardOpen ? 'Hide keyboard' : 'Close key toolbar'}
                  bg={chipBg}
                  borderColor={chipBorder}
                  textColor={textHi}
                  onPress={keyboardOpen ? onDismissKeyboard : onCloseSpecialKeys}
                />
              </View>
            </View>
          </Animated.View>
        ) : null}
      </>
    );
  },
);

function KeyChip({
  label,
  accessibilityLabel,
  bg,
  borderColor,
  borderWidth = 1,
  textColor,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  bg: string;
  borderColor: string;
  borderWidth?: number;
  textColor: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      hitSlop={4}
      onPress={onPress}
      style={{
        minWidth: 40,
        minHeight: 38,
        paddingHorizontal: spacing[2] + 2,
        borderRadius: radii.md,
        borderWidth,
        borderColor,
        backgroundColor: bg,
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <Text style={[type.bodyMd, { color: textColor, fontSize: 13 }]}>{label}</Text>
    </Pressable>
  );
}
