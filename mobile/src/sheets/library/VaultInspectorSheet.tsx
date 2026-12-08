// Source: PrepAssist.html L7933-L7973 (VIEWS.cloud)
// Source: PrepAssist.html L4295-L4335 (.vl-hero, .vl-row)
import Clipboard from '@react-native-clipboard/clipboard';
import React, { useEffect, useState } from 'react';
import { Linking, Pressable, Share, StyleSheet, View } from 'react-native';
import { Icon, RichText, SheetFrame } from '../../components';
import type { RichTextStyles } from '../../components';
import { closeSheet, push, toast } from '../../navigation/nav';
import type { SheetProps } from '../../navigation/routes';
import { deleteVaultCloudNote } from '../../screens/library/vault/vlActions';
import { getLiveCloudNotesMap, subscribeLiveHydration } from '../../services/bootstrap';
import { formatBytes, getCloudNoteWeight, type CloudNote } from '../../services/cloud_notes';
import { formatNoteTitle, getMarkdownContent, markdownToRichHtml } from '../../services/normalize-content';
import { subscribeExtractionJob } from '../../services/progress';
import { safeFs as FileSystem } from '../../services/safeFs';
import { formatDateShort, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../services/session';
import { openPdfNative } from '../../services/shareIntent';
import { setS, useStore } from '../../store';
import { font, Txt } from '../../theme';

const richStyles: RichTextStyles = {
  base: { fontSize: 13.5, lineHeight: 20.5, color: '#25272D' },
  b: font('sans', 700),
  p: { marginTop: 6 },
  h4: { ...font('sans', 700), fontSize: 15, lineHeight: 21, color: '#14161C', marginTop: 10 },
  h5: { ...font('sans', 700), fontSize: 14, lineHeight: 20, color: '#14161C', marginTop: 8 },
  ul: { paddingLeft: 16, marginTop: 6 },
  li: { fontSize: 13.5, lineHeight: 20.5, color: '#25272D', marginTop: 3 },
  first: { p: { marginTop: 0 }, h4: { marginTop: 0 }, h5: { marginTop: 0 }, ul: { marginTop: 0 } },
};

function VaultInspectorSheet({ arg }: SheetProps): React.JSX.Element {
  const DOCS = useStore(s => s.DOCS);
  const NOTES = useStore(s => s.NOTES);
  const live = isLiveSession() && !isDemoHarnessMode();
  const [copied, setCopied] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [jobProgress, setJobProgress] = useState(0);
  const [jobStatus, setJobStatus] = useState('');
  const [, setHydrationTick] = useState(0);

  useEffect(() => {
    if (!live) return;
    return subscribeLiveHydration(() => setHydrationTick(t => t + 1));
  }, [live]);

  const rawArg = arg || '';
  const [kindPrefix, indexOrId] = rawArg.includes(':') ? rawArg.split(':') : ['', rawArg];
  const numericIdx = indexOrId !== '' && !Number.isNaN(Number(indexOrId)) ? Number(indexOrId) : -1;
  const fallbackDoc = kindPrefix === 'doc' && numericIdx >= 0 ? DOCS[numericIdx] : undefined;
  const fallbackNote =
    kindPrefix === 'note' && numericIdx >= 0
      ? NOTES[numericIdx]
      : NOTES.find(n => n.id === rawArg);

  const rawMap = live ? getLiveCloudNotesMap() : {};
  let matchedCloud: CloudNote | undefined = rawMap[rawArg] || (indexOrId ? rawMap[indexOrId] : undefined);
  if (live && !matchedCloud) {
    const matchTitle = fallbackDoc?.t || fallbackNote?.t || '';
    if (matchTitle) {
      matchedCloud = Object.values(rawMap).find(
        cn => cn.id === fallbackNote?.id || formatNoteTitle(cn.title) === matchTitle || cn.title === matchTitle,
      );
    }
  }

  const jobId = matchedCloud?.jobId || '';
  const isExtracting = Boolean(matchedCloud?.isExtracting);

  useEffect(() => {
    if (!live || !isExtracting || !jobId) return;
    return subscribeExtractionJob(jobId, snap => {
      if (typeof snap.progress === 'number') setJobProgress(snap.progress);
      if (snap.status) setJobStatus(snap.status);
    });
  }, [live, isExtracting, jobId]);

  const resolvedId = matchedCloud?.id || fallbackNote?.id || rawArg || '';
  const title = formatNoteTitle(matchedCloud?.title || fallbackDoc?.t || fallbackNote?.t || 'Vault document');
  const subject = matchedCloud?.subject || fallbackNote?.s || 'Vault';
  const weightBytes = matchedCloud ? getCloudNoteWeight(matchedCloud) : 0;
  const sizeLabel = matchedCloud ? formatBytes(weightBytes, 1) : fallbackDoc?.m || 'Note';
  const dateLabel = matchedCloud?.createdAt ? formatDateShort(matchedCloud.createdAt) : fallbackNote?.when || 'Cloud Vault';
  const markdown = getMarkdownContent(
    matchedCloud?.content || fallbackNote?.b || fallbackDoc?.m || 'No extracted content available.',
  );
  const fileUrl = matchedCloud?.fileUrl;
  const statusLabel = isExtracting
    ? jobStatus || 'Extracting & indexing…'
    : matchedCloud?.type === 'file' || fallbackDoc
      ? 'Indexed · Cloud Vault'
      : 'Ready · Vector Indexed';

  const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  React.useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const handleCopy = (): void => {
    Clipboard.setString(markdown);
    setCopied(true);
    toast('Copied markdown to clipboard', 'check');
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = async (): Promise<void> => {
    try {
      if (fileUrl) {
        await openPdfNative(fileUrl, title).catch(async () => {
          await Linking.openURL(fileUrl);
        });
        return;
      }
      const safeTitle = title.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'vault_note';
      let fileUri: string | undefined;
      if (FileSystem.isAvailable()) {
        const filePath = `${FileSystem.DocumentDirectoryPath}/${safeTitle}.txt`;
        await FileSystem.writeFile(filePath, markdown, 'utf8');
        fileUri = filePath.startsWith('file://') ? filePath : `file://${filePath}`;
      }
      await Share.share({
        title,
        message: `# ${title}\n\n${markdown}`,
        ...(fileUri ? { url: fileUri } : {}),
      });
    } catch (err) {
      toast(toFriendlyError(err, 'Could not export document.'), 'x');
    }
  };

  const handleChatWithDocument = (): void => {
    if (!resolvedId) {
      toast('Select a synced document to chat with.', 'x');
      return;
    }
    setS({ vaultChatNoteId: resolvedId });
    closeSheet();
    push('vaultChat', resolvedId);
  };

  const handleDelete = async (): Promise<void> => {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteVaultCloudNote(matchedCloud, {
        k: kindPrefix || (fallbackDoc ? 'doc' : 'note'),
        idx: numericIdx,
        title,
      });
    } finally {
      setDeleting(false);
    }
  };

  const hasRecord = Boolean(matchedCloud || fallbackDoc || fallbackNote);

  return (
    <SheetFrame title={title} testID="sheet.vaultInspector">
      <View style={s.metaRow}>
        <View style={s.badge}>
          <Txt style={s.badgeTx}>{subject.toUpperCase()}</Txt>
        </View>
        <Txt style={s.metaTx}>{`${sizeLabel} · ${dateLabel}`}</Txt>
      </View>

      <View style={s.statusCard} testID="vaultInspector.status">
        <View style={s.statusHead}>
          <Icon name={isExtracting ? 'refresh' : 'shield'} size={14} color="#0E9A8A" />
          <Txt style={s.statusTx}>{statusLabel}</Txt>
          {isExtracting ? <Txt style={s.statusPct}>{`${jobProgress}%`}</Txt> : null}
        </View>
        {isExtracting ? (
          <View style={s.progTrack}>
            <View style={[s.progFill, { width: `${Math.max(5, Math.min(100, jobProgress))}%` }]} />
          </View>
        ) : null}
      </View>

      <View style={s.actionRow}>
        <Pressable style={s.actBtn} onPress={handleCopy} testID="vaultInspector.copy">
          <Icon name={copied ? 'check' : 'doc'} size={14} color="#0E9A8A" />
          <Txt style={s.actTx}>{copied ? 'Copied' : 'Copy'}</Txt>
        </Pressable>
        <Pressable style={s.actBtn} onPress={handleDownload} testID="vaultInspector.download">
          <Icon name="download" size={14} color="#0E9A8A" />
          <Txt style={s.actTx}>{fileUrl ? 'Download' : 'Export'}</Txt>
        </Pressable>
        <Pressable
          style={s.actBtn}
          onPress={() => {
            Share.share({ title, message: `# ${title}\n\n${markdown}` }).catch(() => {});
          }}
          testID="vaultInspector.share"
        >
          <Icon name="share" size={14} color="#0E9A8A" />
          <Txt style={s.actTx}>Share</Txt>
        </Pressable>
      </View>

      <View style={s.previewBox} testID="vaultInspector.preview">
        <RichText html={markdownToRichHtml(markdown)} styles={richStyles} />
      </View>

      <Pressable style={s.chatBtn} onPress={handleChatWithDocument} testID="vaultInspector.chat">
        <Icon name="spark" size={16} color="#FFFFFF" />
        <Txt style={s.chatBtnTx}>Chat with Document</Txt>
      </Pressable>

      <View style={s.footerRow}>
        {hasRecord ? (
          <Pressable
            style={[s.delBtn, deleting && s.btnDis]}
            disabled={deleting}
            onPress={handleDelete}
            testID="vaultInspector.delete"
          >
            <Icon name="trash" size={15} color="#B42318" />
            <Txt style={s.delBtnTx}>{deleting ? 'Deleting…' : 'Delete'}</Txt>
          </Pressable>
        ) : null}
        <Pressable style={s.closeBtn} onPress={closeSheet} testID="vaultInspector.close">
          <Txt style={s.closeBtnTx}>Close</Txt>
        </Pressable>
      </View>
    </SheetFrame>
  );
}

const s = StyleSheet.create({
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' },
  badge: { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 7, backgroundColor: '#EBF6F4' },
  badgeTx: { ...font('sans', 800), fontSize: 10, letterSpacing: 0.6, color: '#097063' },
  metaTx: { fontSize: 12, color: '#7A8494' },
  statusCard: { padding: 10, borderRadius: 12, backgroundColor: '#F7FBF9', borderWidth: 1, borderColor: '#D6EFEA', marginBottom: 12 },
  statusHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusTx: { flex: 1, ...font('sans', 600), fontSize: 12.5, color: '#097063' },
  statusPct: { ...font('sans', 700), fontSize: 12, color: '#0E9A8A' },
  progTrack: { height: 5, borderRadius: 3, backgroundColor: '#D2ECE6', marginTop: 8, overflow: 'hidden' },
  progFill: { height: '100%', borderRadius: 3, backgroundColor: '#0E9A8A' },
  actionRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  actBtn: {
    flex: 1,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#EBF6F4',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  actTx: { ...font('sans', 700), fontSize: 12.5, color: '#097063' },
  previewBox: {
    padding: 14,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6EBF1',
    marginBottom: 14,
  },
  chatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#0E9A8A',
  },
  chatBtnTx: { ...font('sans', 700), fontSize: 14.5, color: '#FFFFFF' },
  footerRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  delBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#FEF3F2',
    borderWidth: 1,
    borderColor: '#FECDCA',
  },
  delBtnTx: { ...font('sans', 700), fontSize: 14, color: '#B42318' },
  closeBtn: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#14161C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnTx: { ...font('sans', 700), fontSize: 14, color: '#FFFFFF' },
  btnDis: { opacity: 0.5 },
});

export default VaultInspectorSheet;
