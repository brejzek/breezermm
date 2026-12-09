import { Modal, Pressable, ScrollView, Text, View, useColorScheme } from 'react-native';

import { ModalSafeAreaFrame, useEffectiveSafeAreaInsets } from '../../lib/useEffectiveSafeAreaInsets';
import type { RemoteMonitorInfo } from '../../services/remote/monitorManager';
import { palette, radii, spacing, type } from '../../theme';

interface Props {
  visible: boolean;
  monitors: RemoteMonitorInfo[];
  activeIndex: number;
  onSelect: (index: number) => void;
  onClose: () => void;
}

function MonitorPickerContent({
  monitors,
  activeIndex,
  onSelect,
  onClose,
}: Omit<Props, 'visible'>) {
  const scheme = useColorScheme();
  const insets = useEffectiveSafeAreaInsets();
  const isDark = scheme !== 'light';
  const cardBg = isDark ? palette.dark.bg2 : '#FFFFFF';
  const textHi = isDark ? '#F5F5F7' : '#111114';
  const textLo = isDark ? '#9A9AA4' : '#5E5E68';
  const border = isDark ? palette.dark.border : 'rgba(0, 0, 0, 0.12)';

  return (
    <Pressable
      onPress={onClose}
      style={{
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.6)',
        justifyContent: 'center',
        alignItems: 'center',
        paddingTop: insets.top + spacing[5],
        paddingBottom: insets.bottom + spacing[5],
        paddingLeft: insets.left + spacing[5],
        paddingRight: insets.right + spacing[5],
      }}
    >
      <Pressable
        onPress={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 420,
          maxHeight: '75%',
          backgroundColor: cardBg,
          borderRadius: radii.xl,
          borderWidth: 1,
          borderColor: border,
          padding: spacing[4],
          gap: spacing[3],
        }}
      >
        <Text style={[type.title, { color: textHi }]}>Select Monitor</Text>
        <ScrollView contentContainerStyle={{ gap: spacing[2] }}>
          {monitors.map((mon) => {
            const selected = mon.index === activeIndex;
            return (
              <Pressable
                key={mon.index}
                onPress={() => {
                  onSelect(mon.index);
                  onClose();
                }}
                style={{
                  minHeight: 52,
                  padding: spacing[3],
                  borderRadius: radii.lg,
                  borderWidth: 1,
                  borderColor: selected ? palette.brand.base : border,
                  backgroundColor: selected ? 'rgba(59, 130, 246, 0.14)' : 'transparent',
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[type.bodyMd, { color: textHi }]}>
                    {mon.name}
                    {mon.isPrimary ? ' (Primary)' : ''}
                  </Text>
                  <Text style={[type.meta, { color: textLo }]}>
                    {mon.width} × {mon.height}
                  </Text>
                </View>
                {selected ? (
                  <Text style={[type.metaCaps, { color: palette.brand.base }]}>Active</Text>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close monitor picker"
          style={{
            minHeight: 44,
            borderRadius: radii.lg,
            borderWidth: 1,
            borderColor: border,
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <Text style={[type.bodyMd, { color: textHi }]}>Cancel</Text>
        </Pressable>
      </Pressable>
    </Pressable>
  );
}

export function MonitorPickerModal({
  visible,
  monitors,
  activeIndex,
  onSelect,
  onClose,
}: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <ModalSafeAreaFrame>
        <MonitorPickerContent
          monitors={monitors}
          activeIndex={activeIndex}
          onSelect={onSelect}
          onClose={onClose}
        />
      </ModalSafeAreaFrame>
    </Modal>
  );
}
