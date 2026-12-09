import { Pressable, Text, View } from 'react-native';
import type { Device } from '../../services/api';
import { useSupportToolAccess } from '../../lib/useSupportToolAccess';
import { useApprovalTheme } from '../../theme';

export type SupportToolRoute = 'RemoteDesktop' | 'Terminal' | 'RemoteFiles';
export function SupportToolActions({ device, open }: { device: Device; open: (route: SupportToolRoute) => void }) {
  const access = useSupportToolAccess();
  const theme = useApprovalTheme();
  const online = device.status !== 'offline';
  const supported = /^(windows|linux|macos)$/i.test(device.os ?? '');
  const tools = [
    { route: 'RemoteDesktop' as const, label: 'Remote Desktop', icon: '▣', allowed: access.desktop },
    { route: 'Terminal' as const, label: 'Terminal', icon: '>_', allowed: access.terminal },
    { route: 'RemoteFiles' as const, label: 'File Browser', icon: '▱', allowed: access.filesRead },
  ];
  return <View style={{ marginTop: 20, gap: 8 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {tools.map(tool => {
        const enabled = online && supported && tool.allowed && !access.loading;
        const reason = !online ? 'Device offline' : !supported ? 'Unsupported device' : access.loading ? 'Checking permissions' : !tool.allowed ? 'Permission required' : 'Server policy checked on connect';
        return <Pressable key={tool.route} accessibilityRole="button" accessibilityLabel={tool.label}
          accessibilityHint={reason} accessibilityState={{ disabled: !enabled }} disabled={!enabled}
          onPress={() => open(tool.route)} style={{ flexGrow: 1, flexBasis: 95, minHeight: 88, padding: 12,
            borderRadius: 12, backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, opacity: enabled ? 1 : 0.5 }}>
          <Text style={{ color: theme.brand, fontSize: 25 }}>{tool.icon}</Text>
          <Text style={{ color: theme.textHi, fontWeight: '600', marginTop: 6 }}>{tool.label}</Text>
          {!enabled && <Text style={{ color: theme.textLo, fontSize: 11, marginTop: 4 }}>{reason}</Text>}
        </Pressable>;
      })}
    </View>
    <Text style={{ color: theme.textLo, fontSize: 12 }}>Independent sessions · device policy and authorization apply</Text>
  </View>;
}
