import { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';

import {
  FUNCTION_KEYS,
  SPECIAL_KEYS,
} from '../../services/remote/keyboardProtocol';
import {
  MODIFIER_KEYS,
  type ModifierKey,
  type ModifierStateMap,
} from '../../services/remote/modifierState';
import { palette, radii, spacing, type } from '../../theme';

interface Props {
  keyboardOpen: boolean;
  specialKeysOpen: boolean;
  osType: string | null;
  modifiers: ModifierStateMap;
  onToggleModifier: (key: ModifierKey) => void;
  onTextCommit: (text: string) => void;
  onBackspace: () => void;
  onEnter: () => void;
  onSpecialKey: (key: string) => void;
  onSendSas: () => void;
  onLockWorkstation: () => void;
  onReleaseStuckKeys: () => void;
  onCloseSpecialKeys: () => void;
}

const MODIFIER_LABELS: Record<ModifierKey, string> = {
  ctrl: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Win',
};

export function KeyboardAccessoryBar({
  keyboardOpen,
  specialKeysOpen,
  osType,
  modifiers,
  onToggleModifier,
  onTextCommit,
  onBackspace,
  onEnter,
  onSpecialKey,
  onSendSas,
  onLockWorkstation,
  onReleaseStuckKeys,
  onCloseSpecialKeys,
}: Props) {
  const scheme = useColorScheme();
  const isDark = scheme !== 'light';
  const inputRef = useRef<TextInput | null>(null);
  const [buffer, setBuffer] = useState(' ');

  useEffect(() => {
    if (keyboardOpen) {
      inputRef.current?.focus();
    } else {
      inputRef.current?.blur();
    }
  }, [keyboardOpen]);

  const handleChangeText = (next: string) => {
    // Sentinel space at index 0 allows detecting Backspace even on an empty field.
    if (next.length === 0) {
      onBackspace();
      setBuffer(' ');
      return;
    }
    if (next.length > 1) {
      const added = next.startsWith(' ') ? next.slice(1) : next;
      if (added.length > 0) {
        onTextCommit(added);
      }
      setBuffer(' ');
      return;
    }
    if (next !== ' ') {
      onTextCommit(next);
      setBuffer(' ');
    }
  };

  const bg = isDark ? 'rgba(18, 18, 22, 0.96)' : 'rgba(245, 245, 247, 0.96)';
  const border = isDark ? palette.dark.border : 'rgba(0, 0, 0, 0.14)';
  const chipBg = isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)';
  const textHi = isDark ? '#F5F5F7' : '#111114';
  const isWindows = !osType || osType.toLowerCase().includes('win');

  return (
    <View>
      {/* Hidden native soft-keyboard capture input with privacy/history disabled */}
      <TextInput
        ref={inputRef}
        value={buffer}
        onChangeText={handleChangeText}
        onSubmitEditing={onEnter}
        blurOnSubmit={false}
        autoCorrect={false}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        textContentType="none"
        importantForAutofill="no"
        keyboardAppearance={isDark ? 'dark' : 'light'}
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          opacity: 0,
        }}
      />

      {/* Special Keys & Windows Actions Drawer */}
      {specialKeysOpen ? (
        <View
          style={{
            backgroundColor: bg,
            borderTopWidth: 1,
            borderColor: border,
            padding: spacing[3],
            gap: spacing[2],
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <Text style={[type.metaCaps, { color: textHi }]}>Special Keys & Actions</Text>
            <Pressable
              onPress={onCloseSpecialKeys}
              style={{
                minWidth: 44,
                minHeight: 44,
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              <Text style={[type.bodyMd, { color: palette.brand.base }]}>Done</Text>
            </Pressable>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: spacing[2] }}>
              {FUNCTION_KEYS.map((fk) => (
                <KeyChip
                  key={fk}
                  label={fk.toUpperCase()}
                  bg={chipBg}
                  textColor={textHi}
                  onPress={() => onSpecialKey(fk)}
                />
              ))}
            </View>
          </ScrollView>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}>
            {isWindows ? (
              <>
                <KeyChip
                  label="Ctrl+Alt+Del"
                  bg={palette.deny.base}
                  textColor="#fff"
                  onPress={onSendSas}
                />
                <KeyChip
                  label="Lock PC"
                  bg={chipBg}
                  textColor={textHi}
                  onPress={onLockWorkstation}
                />
              </>
            ) : null}
            <KeyChip
              label="Release Stuck Keys"
              bg={chipBg}
              textColor={textHi}
              onPress={onReleaseStuckKeys}
            />
          </View>
        </View>
      ) : null}

      {/* Sticky Modifier + Navigation Strip (visible when keyboard or drawer open) */}
      {keyboardOpen || specialKeysOpen ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{
            backgroundColor: bg,
            borderTopWidth: 1,
            borderColor: border,
          }}
          contentContainerStyle={{
            paddingHorizontal: spacing[2],
            paddingVertical: spacing[1],
            gap: spacing[2],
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
            const suffix = st === 'locked' ? ' 🔒' : st === 'latched' ? ' •' : '';
            return (
              <KeyChip
                key={mod}
                label={`${MODIFIER_LABELS[mod]}${suffix}`}
                bg={modBg}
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
              textColor={textHi}
              onPress={() => onSpecialKey(sk.id)}
            />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

function KeyChip({
  label,
  bg,
  textColor,
  onPress,
}: {
  label: string;
  bg: string;
  textColor: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        minWidth: 44,
        minHeight: 44,
        paddingHorizontal: spacing[3],
        borderRadius: radii.md,
        backgroundColor: bg,
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <Text style={[type.bodyMd, { color: textColor, fontSize: 13 }]}>{label}</Text>
    </Pressable>
  );
}
