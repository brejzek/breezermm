import { useRemoteToolPrivacy } from '../../lib/useRemoteToolPrivacy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, FlatList, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { ModalSafeAreaFrame, useEffectiveSafeAreaInsets } from '../../lib/useEffectiveSafeAreaInsets';
import { shouldConfirmRemoteFilesClose, shouldEnableRemoteFilesSwipeBack } from '../../navigation/navigationGesturePolicy';
import { ApiError, API_CORE_PREFIX, FALLBACK_API_BASE_URL, getAuthImageHeaders, type Device } from '../../services/api';
import { getServerUrl } from '../../services/serverConfig';
import { currentSessionGeneration } from '../../services/sessionGeneration';
import { listDrives, listFiles, mutateFiles } from '../../services/files/fileApi';
import { assertTransferSize, childPath, isTextPreview, MAX_DOWNLOAD_BYTES, MAX_PREVIEW_BYTES, MAX_UPLOAD_BYTES, parentPath, transferProgress, visibleFiles, type FileSort, type RemoteDrive, type RemoteFile } from '../../services/files/fileModel';
import { useSupportToolAccess } from '../../lib/useSupportToolAccess';
import { useApprovalTheme } from '../../theme';

interface Props { route: { params: { device: Device } }; navigation: { goBack: () => void; setOptions?: (options: { gestureEnabled?: boolean }) => void } }
type Prompt = { title: string; initial: string; submit: (value: string) => Promise<void> };
/** Independent command-backed file access. No desktop session or retained filesystem transcript. */
export function RemoteFilesScreen({ route, navigation }: Props) {
    useRemoteToolPrivacy();
    const { device } = route.params;
    const theme = useApprovalTheme();
    const insets = useEffectiveSafeAreaInsets();
    const { width } = useWindowDimensions();
    const [path, setPath] = useState('');
    const [drives, setDrives] = useState<RemoteDrive[]>([]);
    const [entries, setEntries] = useState<RemoteFile[]>([]);
    const [selected, setSelected] = useState<string[]>([]);
    const [filter, setFilter] = useState('');
    const [sort, setSort] = useState<FileSort>('name');
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState('Connecting…');
    const [preview, setPreview] = useState<{ name: string; text: string } | null>(null);
    const [prompt, setPrompt] = useState<Prompt | null>(null);
    const [input, setInput] = useState('');
    const access = useSupportToolAccess();
    const [denied, setDenied] = useState(false);
    const canWrite = access.filesWrite && !access.loading && !denied;
    const canDelete = access.filesDelete && !access.loading && !denied;
    const pickedFiles = useRef<Set<File>>(new Set());
    const generation = useRef(currentSessionGeneration());
    const active = useRef(true);
    const controller = useRef<AbortController | null>(null);
    const directory = useRef<Directory | null>(null);
    const transferDispatched = useRef(false);
    const sharing = useRef(false);
    const alive = () => active.current && generation.current === currentSessionGeneration();
    const cleanup = useCallback(() => {
        controller.current?.abort();
        for (const file of pickedFiles.current) { try { file.delete(); } catch { /* already removed */ } }
        pickedFiles.current.clear();
        try { directory.current?.delete(); } catch { /* already removed */ }
        directory.current = null;
    }, []);
    const fail = useCallback((error: unknown) => {
        if (!alive()) return;
        const authorization = error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403 || error.code === 'device_blocked');
        if (authorization || /(?:status|code|response|HTTP)[^0-9]*(401|403)/i.test(error instanceof Error ? error.message : '')) {
            cleanup(); setEntries([]); setPreview(null); setDenied(true);
            Alert.alert('Access unavailable', 'Your access could not be authorized. Return to the device and check permissions.', [{ text: 'Close', onPress: navigation.goBack }]);
        } else setStatus(transferDispatched.current ? 'Outcome unknown. Refresh and verify before retrying.' : 'Operation unavailable. Check connection, permissions and supported file size.');
    }, [cleanup, navigation]);
    const run = async (work: (signal: AbortSignal) => Promise<void>) => {
        if (controller.current || !alive()) return;
        const task = new AbortController(); controller.current = task; setBusy(true); transferDispatched.current = false;
        try { await work(task.signal); } catch (error) { fail(error); }
        finally { if (controller.current === task) controller.current = null; if (alive()) setBusy(false); transferDispatched.current = false; }
    };
    const load = async (target: string, signal?: AbortSignal) => {
        const response = await listFiles(device.id, target, signal);
        if (!alive() || signal?.aborted) return;
        setPath(response.path); setEntries(response.data); setSelected([]); setFilter(''); setPreview(null); setStatus('Connected · directory listing may be limited to 1,000 entries');
    };
    useEffect(() => {
        active.current = true;
        void run(async signal => {
            const found = await listDrives(device.id, signal);
            if (!alive() || signal.aborted) return;
            setDrives(found);
            const initial = found[0]?.mountPoint ?? (/windows/i.test(device.os ?? '') ? 'C:\\' : '/');
            await load(initial, signal);
        });
        const timer = setInterval(() => {
            if (generation.current !== currentSessionGeneration()) { active.current = false; cleanup(); setEntries([]); setPreview(null); setDenied(true); }
        }, 250);
        const listener = AppState.addEventListener('change', state => { if (state !== 'active' && !sharing.current) { cleanup(); setPreview(null); setStatus('Paused. Refresh to verify any interrupted operation.'); } });
        return () => { active.current = false; clearInterval(timer); listener.remove(); cleanup(); };
    }, [device.id, cleanup]);
    useEffect(() => {
        if (!access.loading && !access.filesRead) { cleanup(); setEntries([]); setPreview(null); setDenied(true); setStatus('File access unavailable.'); }
    }, [access.loading, access.filesRead, cleanup]);
    const temporaryDirectory = () => {
        if (!directory.current) { directory.current = new Directory(Paths.cache, `breeze-files-${Date.now()}-${Math.random().toString(36).slice(2)}`); directory.current.create(); }
        return directory.current;
    };
    const download = async (entry: RemoteFile, signal: AbortSignal, forPreview: boolean) => {
        assertTransferSize(entry.isAlias ? undefined : entry.size, forPreview ? MAX_PREVIEW_BYTES : MAX_DOWNLOAD_BYTES);
        const base = (await getServerUrl()) || FALLBACK_API_BASE_URL;
        const headers = await getAuthImageHeaders();
        if (!alive() || signal.aborted) return;
        if (!headers.Authorization) throw new ApiError({ message: 'Authorization unavailable', statusCode: 401 });
        const output = new File(temporaryDirectory(), `download-${Date.now()}-${entry.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
        try {
            await File.downloadFileAsync(`${base}${API_CORE_PREFIX}/system-tools/devices/${encodeURIComponent(device.id)}/files/download?${new URLSearchParams({ path: entry.path })}`, output, { headers, signal, onProgress: progress => {
                if (alive() && !signal.aborted) { const percent = transferProgress(progress.bytesWritten, progress.totalBytes); setStatus(percent === null ? 'Downloading…' : `Downloading ${percent}%`); }
            } });
            if (!alive() || signal.aborted) return;
            assertTransferSize(output.size, forPreview ? MAX_PREVIEW_BYTES : MAX_DOWNLOAD_BYTES);
            if (forPreview) { const text = await output.text(); if (alive() && !signal.aborted) setPreview({ name: entry.name, text }); }
            else { setStatus('Exporting…'); sharing.current = true; try { await Sharing.shareAsync(output.uri, { dialogTitle: 'Export remote file · Save to Files' }); } finally { sharing.current = false; } }
            if (alive() && !signal.aborted) setStatus('Completed');
        } finally { try { if (output.exists) output.delete(); } catch { /* cleanup also runs on exit */ } }
    };
    const confirm = (title: string, message: string, action: () => void) => Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Continue', style: 'destructive', onPress: action }]);
    const execute = (operation: 'mkdir' | 'copy' | 'move' | 'delete' | 'upload', body: object, expected = 1) => {
        if (expected > 100) { setStatus('Select no more than 100 items per operation.'); return; }
        if ((operation === 'delete' && !canDelete) || (operation !== 'delete' && !canWrite)) { setStatus('Permission required.'); return; }
        void run(async signal => { transferDispatched.current = true; setStatus('Processing on device…'); await mutateFiles(device.id, operation, body, expected, signal); if (alive() && !signal.aborted) { transferDispatched.current = false; await load(path, signal); setStatus('Completed · refreshed'); } });
    };
    const ask = (title: string, initial: string, submit: (value: string) => Promise<void>) => { setInput(initial); setPrompt({ title, initial, submit }); };
    const targets = entries.filter(entry => selected.includes(entry.path));
    const copyOrMove = (operation: 'copy' | 'move') => ask(`${operation === 'copy' ? 'Copy' : 'Move'} to absolute directory`, path, async destination => {
        // A fresh list checks existing destinations; the protocol has no atomic overwrite guard.
        const listing = await listFiles(device.id, destination);
        const items = targets.map(entry => ({ sourcePath: entry.path, destPath: childPath(listing.path, entry.name) }));
        const overwrites = items.some(item => listing.data.some(entry => entry.path === item.destPath));
        confirm(`${operation === 'copy' ? 'Copy' : 'Move'} ${items.length} item(s)?`, `${overwrites ? 'Existing destination items may be overwritten. ' : ''}Destination checking is not atomic. Verify the destination before continuing.`, () => execute(operation, { items }, items.length));
    });
    const upload = async () => {
        if (!canWrite || !alive()) return;
        let picked: Awaited<ReturnType<typeof DocumentPicker.getDocumentAsync>>;
        try { picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false }); } catch (error) { fail(error); return; }
        if (picked.canceled) return;
        const asset = picked.assets[0];
        if (!asset) return;
        const source = new File(asset.uri);
        pickedFiles.current.add(source);
        try {
            assertTransferSize(source.size, MAX_UPLOAD_BYTES);
            if (!alive()) { source.delete(); pickedFiles.current.delete(source); return; }
            const destination = childPath(path, asset.name);
            const refreshed = await listFiles(device.id, path);
            if (!alive()) { source.delete(); pickedFiles.current.delete(source); return; }
            const existing = refreshed.data.some(entry => entry.path === destination);
            Alert.alert('Upload file?', `${existing ? 'An existing destination was found. ' : ''}This writes to the connected device and may overwrite an existing file. The destination check is not atomic. The protocol cannot cancel a write already dispatched.`, [{ text: 'Cancel', style: 'cancel', onPress: () => { pickedFiles.current.delete(source); try { source.delete(); } catch { /* already removed */ } } }, { text: 'Upload', style: 'destructive', onPress: () => {
                if (!canWrite || !alive()) return;
                void run(async signal => {
                    try {
                        assertTransferSize(source.size, MAX_UPLOAD_BYTES);
                        const content = await source.base64();
                        if (!alive() || signal.aborted) return;
                        if (content.length > Math.ceil(MAX_UPLOAD_BYTES / 3) * 4) throw new Error('File exceeds upload limit');
                        transferDispatched.current = true; setStatus('Uploading · processing on device…');
                        await mutateFiles(device.id, 'upload', { path: destination, content, encoding: 'base64' }, 1, signal);
                        if (alive() && !signal.aborted) { transferDispatched.current = false; await load(path, signal); setStatus('Upload completed'); }
                    } finally { pickedFiles.current.delete(source); try { source.delete(); } catch { /* already removed */ } }
                });
            } }]);
        } catch (error) { try { source.delete(); } catch { /* already removed */ } fail(error); }
    };
    const button = (label: string, action: () => void, disabled = false, key?: string) => <Pressable key={key ?? label} accessibilityRole="button" accessibilityLabel={label} disabled={disabled || busy || denied || (!access.loading && !access.filesRead)} onPress={action} style={[styles.button, { borderColor: theme.border, opacity: disabled || busy ? 0.4 : 1 }]}><Text style={{ color: theme.brand }}>{label}</Text></Pressable>;
    const crumbs: string[] = [];
    if (path) { let value = path; for (let count = 0; count < 20; count++) { crumbs.unshift(value); const parent = parentPath(value); if (parent === value) break; value = parent; } }
    useEffect(() => {
        navigation.setOptions?.({ gestureEnabled: shouldEnableRemoteFilesSwipeBack(busy, prompt !== null) });
    }, [navigation, busy, prompt]);

    const handleClose = useCallback(() => {
        const leave = () => { active.current = false; cleanup(); navigation.goBack(); };
        if (shouldConfirmRemoteFilesClose(busy)) {
            Alert.alert(
                'Cancel active operation?',
                'Closing File Browser will cancel the active transfer or request.',
                [
                    { text: 'Stay', style: 'cancel' },
                    { text: 'Close', style: 'destructive', onPress: leave },
                ],
            );
            return;
        }
        leave();
    }, [busy, cleanup, navigation]);

    return <KeyboardAvoidingView behavior="padding" style={[styles.root, { backgroundColor: theme.bg0, paddingTop: insets.top + 12, paddingBottom: Math.max(16, insets.bottom), paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }]}>
        <View style={styles.header}><Text style={[styles.title, { color: theme.textHi }]}>Files · {device.name}</Text><Pressable accessibilityRole="button" accessibilityLabel="Close File Browser" style={styles.button} onPress={handleClose}><Text style={{ color: theme.brand }}>Close</Text></Pressable></View>
        <Text style={{ color: theme.textMd }}>Independent file access · agent execution context</Text>
        {(device.organizationName || device.siteName) && <Text style={{ color: theme.textLo }}>{[device.organizationName, device.siteName].filter(Boolean).join(' · ')}</Text>}
        <Text selectable numberOfLines={2} style={{ color: theme.textMd }}>{path || 'Loading filesystem roots…'}</Text>
        <ScrollView horizontal style={styles.drives} contentContainerStyle={styles.row}>{drives.map((drive, index) => button(drive.label || drive.mountPoint, () => void run(signal => load(drive.mountPoint, signal)), false, `drive-${drive.mountPoint}-${index}`))}</ScrollView>
        <ScrollView horizontal style={styles.crumbs} contentContainerStyle={styles.row}>{crumbs.map((crumb, index) => button(index === 0 ? crumb : crumb.split(/[\\/]/).filter(Boolean).pop() || crumb, () => void run(signal => load(crumb, signal)), false, `crumb-${crumb}-${index}`))}</ScrollView>
        <View style={styles.row}>{button('↑ Parent', () => void run(signal => load(parentPath(path), signal)), !path)}{button('Refresh', () => void run(signal => load(path, signal)), !path)}{button('New folder', () => ask('New folder name', '', async name => { const target = childPath(path, name); confirm('Create folder?', target, () => execute('mkdir', { path: target })); }), !canWrite || !path)}{button('Upload', () => void upload(), !canWrite || !path)}</View>
        <TextInput accessibilityLabel="Filter current directory" placeholder="Filter current directory" placeholderTextColor={theme.textLo} value={filter} onChangeText={setFilter} style={[styles.input, { color: theme.textHi, borderColor: theme.border }]} />
        <View style={styles.row}>{(['name', 'size', 'type', 'modified'] as FileSort[]).map(value => button(`${sort === value ? '✓ ' : ''}${value}`, () => setSort(value)))}</View>
        <Text accessibilityLiveRegion="polite" style={{ color: theme.textMd }}>{status}</Text>
        {busy && <View style={styles.row}><ActivityIndicator color={theme.brand} /><Pressable accessibilityRole="button" onPress={() => { const unknown = transferDispatched.current; cleanup(); setStatus(unknown ? 'Cancelled locally. Device write may complete; refresh before retrying.' : 'Cancelled'); }} style={styles.button}><Text style={{ color: theme.deny }}>Cancel</Text></Pressable></View>}
        <View style={[styles.content, width >= 900 && styles.split]}>
            <FlatList style={styles.list} data={visibleFiles(entries, filter, sort)} keyExtractor={entry => entry.path} extraData={selected} ListEmptyComponent={!busy ? <Text style={{ color: theme.textLo }}>No matching entries.</Text> : null} renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={`${item.type}, ${item.name}`} onLongPress={() => setSelected(previous => previous.includes(item.path) ? previous.filter(value => value !== item.path) : [...previous, item.path])} onPress={() => {
                if (selected.length) setSelected(previous => previous.includes(item.path) ? previous.filter(value => value !== item.path) : [...previous, item.path]);
                else if (item.type === 'directory') void run(signal => load(item.path, signal));
                else Alert.alert(item.name, `${item.size ?? '?'} bytes · ${item.modified ?? 'Unknown modification'}\n${item.permissions ?? ''}`, [{ text: 'Close', style: 'cancel' }, { text: 'Download / export', onPress: () => void run(signal => download(item, signal, false)) }, ...(isTextPreview(item.name) && (item.size ?? Infinity) <= MAX_PREVIEW_BYTES ? [{ text: 'Preview text', onPress: () => void run(signal => download(item, signal, true)) }] : [])]);
            }} style={[styles.entry, { borderColor: theme.border, backgroundColor: selected.includes(item.path) ? theme.bg3 : theme.bg0 }]}>
                <Text style={{ color: theme.textHi }}>{selected.includes(item.path) ? '☑' : item.type === 'directory' ? '▣' : '▤'}  {item.name}</Text><Text style={{ color: theme.textLo }}>{item.type === 'directory' ? 'Folder' : `${item.size ?? '?'} bytes`} · {item.modified ? new Date(item.modified).toLocaleString() : 'Unknown date'}</Text>
            </Pressable>} />
            {preview && <ScrollView style={[styles.preview, { backgroundColor: theme.bg1 }]}><Text style={{ color: theme.textHi }}>{preview.name}</Text>{button('Close preview', () => setPreview(null))}<Text selectable style={{ color: theme.textHi, fontFamily: 'Menlo', fontSize: 13 }}>{preview.text}</Text></ScrollView>}
        </View>
        {selected.length > 0 && <View style={styles.row}><Text style={{ color: theme.textHi }}>{selected.length} selected</Text>{button('Clear', () => setSelected([]))}{button('Copy', () => copyOrMove('copy'), !canWrite)}{button('Move', () => copyOrMove('move'), !canWrite)}{button('Rename', () => ask('Rename item', targets[0]?.name ?? '', async name => { const target = targets[0]; if (!target) return; const destPath = childPath(parentPath(target.path), name); await listFiles(device.id, parentPath(target.path)); if (!alive()) return; confirm('Rename item?', 'The destination may be overwritten; verify it before continuing.', () => execute('move', { items: [{ sourcePath: target.path, destPath }] })); }), !canWrite || selected.length !== 1)}{button('Delete', () => confirm('Move selected items to agent trash?', `${selected.length} item(s) on ${device.name}. Verify these are the intended files.`, () => execute('delete', { paths: selected, permanent: false }, selected.length)), !canDelete)}</View>}
        <Text style={{ color: theme.textLo }}>Downloads ≤1 MiB · uploads ≤4 MiB · hold an item to select. Writes require scripts:execute. No device-side transfer cancellation.</Text>
        <Modal visible={prompt !== null} transparent animationType="fade" onRequestClose={() => setPrompt(null)}><ModalSafeAreaFrame><RemoteFilesPromptDialog title={prompt?.title ?? ''} value={input} onChangeText={setInput} theme={theme} onCancel={() => setPrompt(null)} onSubmit={() => { const current = prompt; setPrompt(null); if (current) void current.submit(input).catch(fail); }} /></ModalSafeAreaFrame></Modal>
    </KeyboardAvoidingView>;
}
const styles = StyleSheet.create({ root: { flex: 1, gap: 8 }, header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }, title: { fontSize: 20, fontWeight: '600' }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }, button: { minWidth: 44, minHeight: 44, paddingHorizontal: 10, paddingVertical: 12, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, input: { minHeight: 44, borderWidth: 1, borderRadius: 10, padding: 10 }, drives: { flexGrow: 0, maxHeight: 56 }, crumbs: { flexGrow: 0, maxHeight: 56 }, content: { flex: 1 }, split: { flexDirection: 'row', gap: 16 }, list: { flex: 1 }, entry: { minHeight: 60, padding: 12, gap: 5, borderBottomWidth: 1 }, preview: { flex: 1, padding: 12 }, scrim: { flex: 1, backgroundColor: '#0009', justifyContent: 'center' }, dialog: { padding: 20, borderRadius: 16, gap: 12 } });

function RemoteFilesPromptDialog({
  title,
  value,
  onChangeText,
  theme,
  onCancel,
  onSubmit,
}: {
  title: string;
  value: string;
  onChangeText: (text: string) => void;
  theme: ReturnType<typeof useApprovalTheme>;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const modalInsets = useEffectiveSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[
        styles.scrim,
        {
          paddingTop: modalInsets.top + 24,
          paddingBottom: modalInsets.bottom + 24,
          paddingLeft: modalInsets.left + 24,
          paddingRight: modalInsets.right + 24,
        },
      ]}
    >
      <View style={[styles.dialog, { backgroundColor: theme.bg1 }]}>
        <Text style={[styles.title, { color: theme.textHi }]}>{title}</Text>
        <TextInput
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={title}
          value={value}
          onChangeText={onChangeText}
          style={[styles.input, { color: theme.textHi, borderColor: theme.border }]}
        />
        <View style={styles.row}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel" style={[styles.button, { borderColor: theme.border }]} onPress={onCancel}>
            <Text style={{ color: theme.textHi }}>Cancel</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Next" style={[styles.button, { borderColor: theme.border }]} onPress={onSubmit}>
            <Text style={{ color: theme.textHi }}>Next</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
