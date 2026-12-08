// Source: PrepAssist.html L7918-L7930 (VIEWS.upload)
// Source: PrepAssist.html L4280-L4320 (.up2-stage, .up2-src, .up2-tags, .up2-prog, .tl-drop)
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { act } from '../../actions';
import { Icon } from '../../components';
import { openSheet, push } from '../../navigation/nav';
import type { ViewDef } from '../../navigation/routes';
import { getLiveCloudNotesMap, subscribeLiveHydration } from '../../services/bootstrap';
import { formatBytes, getCloudNoteWeight } from '../../services/cloud_notes';
import { formatNoteTitle } from '../../services/normalize-content';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import {
  cancelUploadWorkflow,
  consumeVaultShareIntent,
  getLiveVaultStorageLimitBytes,
  getLiveVaultUsedBytes,
  getVaultUploadStatus,
  resetUploadWorkflow,
  retryUploadWorkflow,
  subscribeVaultUploadStatus,
  upTagAdd,
  vaultMB,
} from './vault/vlActions';
import { useStore } from '../../store';
import { font, Txt } from '../../theme';
import { TlHero } from './parts';

function UploadScreen(): React.JSX.Element {
  const up = useStore(s => s.up);
  const me = useStore(s => s.me);
  const DOCS = useStore(s => s.DOCS);
  const FOLDERS = useStore(s => s.FOLDERS);
  const live = isLiveSession() && !isDemoHarnessMode();
  const vaultLocked = live && !me.isUnlimitedStorage && getLiveVaultStorageLimitBytes(me) <= 0;
  const [tagInput, setTagInput] = useState('');
  const [showDiag, setShowDiag] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!live) return;
    consumeVaultShareIntent();
    const unsubHydration = subscribeLiveHydration(() => setTick(t => t + 1));
    const unsubUpload = subscribeVaultUploadStatus(() => setTick(t => t + 1));
    return () => {
      unsubHydration();
      unsubUpload();
    };
  }, [live]);

  const uploadStatus = getVaultUploadStatus();

  const liveUsedBytes = useMemo(() => {
    void tick;
    return live ? getLiveVaultUsedBytes() : 0;
  }, [live, tick]);
  const liveUsedMb = liveUsedBytes / (1024 * 1024);
  const usedLabel = live
    ? liveUsedMb >= 1024
      ? `${(liveUsedMb / 1024).toFixed(1)} GB`
      : liveUsedMb > 0 && liveUsedMb < 1
        ? `${liveUsedMb.toFixed(1)} MB`
        : `${liveUsedMb.toFixed(0)} MB`
    : `${vaultMB(DOCS).toFixed(0)} MB`;

  const liveRawFiles = useMemo(() => {
    void tick;
    return live
      ? Object.values(getLiveCloudNotesMap() || {})
          .filter(n => Boolean(n.isStaged || n.type === 'file'))
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
          .slice(0, 3)
          .map(n => {
            const lowerTitle = (n.title || '').toLowerCase();
            const lowerUrl = (n.fileUrl || '').toLowerCase();
            const isImg = /\.(jpg|jpeg|png|webp|heic)$/.test(lowerTitle) || /\.(jpg|jpeg|png|webp|heic)$/.test(lowerUrl);
            const kind = isImg ? 'JPG' : 'PDF';
            return {
              t: formatNoteTitle(n.title || 'Uploaded Document'),
              m: `${kind === 'JPG' ? 'Image' : 'PDF'} · ${formatBytes(getCloudNoteWeight(n), 1)} · ${n.subject || 'Vault'}`,
              k: kind,
              inspectArg: n.id || '',
            };
          })
      : [];
  }, [live, tick]);

  const recentDocs = useMemo(
    () =>
      live
        ? liveRawFiles
        : DOCS.slice(0, 3).map((d, i) => ({ ...d, inspectArg: `doc:${i}` })),
    [live, liveRawFiles, DOCS],
  );

  const handleAddTag = (): void => {
    if (!tagInput.trim()) return;
    upTagAdd(tagInput);
    setTagInput('');
  };

  const progLabel = live
    ? `${uploadStatus.stageLabel}… ${up.prog}%${
        uploadStatus.pages > 0 || uploadStatus.chunks > 0
          ? ` · ${uploadStatus.pages} pages · ${uploadStatus.chunks} chunks`
          : ''
      }`
    : up.prog < 100
      ? `Uploading… ${up.prog}%`
      : 'Uploaded · indexing for AI';

  return (
    <View style={s.page} testID="view.upload">
      <TlHero
        tc="#F5A01F"
        icon="cloud"
        eb="Upload to Cloud"
        title="Feed your "
        em="vault"
        sub="Drop PDFs, docs or images — tag them once and every AI tool can read them."
        stats={[
          ['32 MB', 'max file'],
          ['8', 'formats'],
          [usedLabel, 'used'],
        ]}
      />

      {vaultLocked ? (
        <View style={s.lockCard} testID="upload.locked">
          <View style={s.lockIcon}>
            <Icon name="lock" size={18} color="#B86E00" />
          </View>
          <View style={s.lockBody}>
            <Txt style={s.lockTitle}>Cloud Vault Locked</Txt>
            <Txt style={s.lockDesc}>
              Free and Starter accounts have 0 B Cloud Vault storage. Unlock Cloud Vault (+1 GB) or upgrade to Pro / Ultimate to upload PDFs, scans, and notes.
            </Txt>
            <Pressable style={s.lockBtn} onPress={() => push('upgrade', 'topup')} testID="upload.unlock">
              <Icon name="bolt" size={14} color="#FFFFFF" />
              <Txt style={s.lockBtnTx}>Unlock Cloud Vault</Txt>
            </Pressable>
          </View>
        </View>
      ) : up.file ? (
        <View style={s.stage}>
          <View style={s.fileCard}>
            <View style={[s.fileBadge, { backgroundColor: up.file.k === 'JPG' ? '#0E9A8A' : '#E5484D' }]}>
              <Txt style={s.fileBadgeTx}>{up.file.k}</Txt>
            </View>
            <View style={s.fileInfo}>
              <Txt style={s.fileName} numberOfLines={1}>{up.file.n}</Txt>
              <Txt style={s.fileSub}>{`${up.file.sz} · ready to upload`}</Txt>
            </View>
            <Pressable style={s.closeBtn} disabled={up.prog >= 0} onPress={() => act('upClear')} testID="upload.clear">
              <Icon name="close" size={16} color="#7A8494" />
            </Pressable>
          </View>

          <Txt style={s.kLbl}>FOLDER</Txt>
          <View style={s.chRow}>
            {FOLDERS.map(([f, c]) => {
              const isOn = up.folder === f;
              return (
                <Pressable
                  key={f}
                  style={[s.folderChip, isOn && s.folderChipOn]}
                  onPress={() => act('upFolder', f)}
                  testID={`upload.folder.${f}`}
                >
                  <Txt style={[s.folderChipTx, isOn && { color: c }]}>{f}</Txt>
                </Pressable>
              );
            })}
          </View>

          <Txt style={s.kLbl}>HASHTAGS</Txt>
          <View style={s.tagsBox}>
            {up.tags.map((t, i) => (
              <View key={i} style={s.tagPill}>
                <Txt style={s.tagPillTx}>{t}</Txt>
                <Pressable onPress={() => act('upTagRm', String(i))} testID={`upload.tagRm.${i}`}>
                  <Icon name="close" size={12} color="#B86E00" />
                </Pressable>
              </View>
            ))}
            <TextInput
              style={s.tagIn}
              placeholder="#add-tag"
              placeholderTextColor="#98A1AD"
              value={tagInput}
              onChangeText={setTagInput}
              onSubmitEditing={handleAddTag}
              autoCapitalize="none"
              autoCorrect={false}
              testID="upload.tagInput"
            />
          </View>

          {up.prog >= 0 ? (
            <View style={s.progBox}>
              <View style={s.progTrack}>
                <View style={[s.progFill, { width: `${Math.max(2, up.prog)}%` }]} />
              </View>
              <View style={s.progRow}>
                <Txt style={s.progTx}>{progLabel}</Txt>
                {live ? (
                  <Pressable onPress={cancelUploadWorkflow} style={s.cancelInlineBtn} testID="upload.cancel">
                    <Txt style={s.cancelInlineTx}>Cancel</Txt>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}

          {live && up.prog < 0 && (uploadStatus.stage === 'failed' || uploadStatus.stage === 'cancelled') ? (
            <View style={s.diagBox} testID="upload.errorBox">
              <View style={s.diagHead}>
                <Icon name="warn" size={14} color="#B42318" />
                <Txt style={s.diagTitle}>
                  {uploadStatus.stage === 'cancelled'
                    ? 'Upload cancelled'
                    : uploadStatus.retryCount > 0
                      ? `Upload failed (retry #${uploadStatus.retryCount})`
                      : 'Upload failed'}
                </Txt>
              </View>
              <Txt style={s.diagMsg}>{uploadStatus.error || uploadStatus.progressMessage}</Txt>
              <View style={s.diagActions}>
                <Pressable style={s.retryBtn} onPress={() => { retryUploadWorkflow(); }} testID="upload.retry">
                  <Icon name="refresh" size={13} color="#FFFFFF" />
                  <Txt style={s.retryBtnTx}>Retry</Txt>
                </Pressable>
                {uploadStatus.diagnostic || uploadStatus.jobId ? (
                  <Pressable
                    style={s.diagToggleBtn}
                    onPress={() => setShowDiag(v => !v)}
                    testID="upload.diagnostics"
                  >
                    <Txt style={s.diagToggleTx}>{showDiag ? 'Hide diagnostics' : 'Diagnostics'}</Txt>
                  </Pressable>
                ) : null}
              </View>
              {showDiag ? (
                <Txt style={s.diagCode} testID="upload.diagnosticsText">
                  {[
                    uploadStatus.jobId ? `job: ${uploadStatus.jobId}` : '',
                    uploadStatus.documentId ? `doc: ${uploadStatus.documentId}` : '',
                    uploadStatus.diagnostic ? `detail: ${uploadStatus.diagnostic}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'No backend diagnostic payload.'}
                </Txt>
              ) : null}
            </View>
          ) : null}

          <Pressable
            style={[s.uploadCta, up.prog >= 0 && s.uploadCtaDis]}
            disabled={up.prog >= 0}
            onPress={() => act('upGo')}
            testID="upload.go"
          >
            <Icon name="upload" size={18} color="#FFFFFF" />
            <Txt style={s.uploadCtaTx}>Upload to vault</Txt>
          </Pressable>
        </View>
      ) : (
        <View style={s.pickArea}>
          <Pressable style={s.dropBox} onPress={() => act('upPick', 'pdf')} testID="upload.pick.pdf">
            <View style={s.dropIcon}>
              <Icon name="upload" size={24} color="#F5A01F" />
            </View>
            <Txt style={s.dropB}>Stage a resource</Txt>
            <Txt style={s.dropSm}>PDF, DOCX, TXT, MD, PNG, JPG, WEBP · up to 32 MB</Txt>
          </Pressable>

          <View style={s.srcRow}>
            <Pressable style={s.srcBtn} onPress={() => act('upPick', 'pdf')} testID="upload.src.files">
              <Icon name="file" size={22} color="#E8890C" />
              <Txt style={s.srcB}>Browse files</Txt>
              <Txt style={s.srcSm}>From your phone</Txt>
            </Pressable>
            <Pressable style={s.srcBtn} onPress={() => act('upPick', 'img')} testID="upload.src.gallery">
              <Icon name="image" size={22} color="#E8890C" />
              <Txt style={s.srcB}>Gallery</Txt>
              <Txt style={s.srcSm}>Photos & scans</Txt>
            </Pressable>
          </View>
        </View>
      )}

      {live && !up.file && uploadStatus.stage === 'completed' ? (
        <View style={s.doneBox} testID="upload.metrics">
          <Icon name="check" size={16} color="#0E9A8A" />
          <View style={s.doneInfo}>
            <Txt style={s.doneTitle}>Indexed in Cloud Vault</Txt>
            <Txt style={s.doneMeta}>
              {`${uploadStatus.pages} page${uploadStatus.pages === 1 ? '' : 's'} · ${uploadStatus.chunks} chunk${uploadStatus.chunks === 1 ? '' : 's'} ready for AI`}
            </Txt>
          </View>
          <Pressable onPress={resetUploadWorkflow} testID="upload.doneDismiss">
            <Icon name="close" size={14} color="#7A8494" />
          </Pressable>
        </View>
      ) : null}

      <Txt style={s.kLbl}>RECENTLY UPLOADED</Txt>
      <View style={s.cardList}>
        {recentDocs.length > 0 ? (
          recentDocs.map((d, i) => (
            <Pressable
              key={i}
              style={s.cardRow}
              onPress={() => {
                if (d.inspectArg) openSheet('vaultInspector', { arg: d.inspectArg, tall: true });
              }}
              testID={`upload.recent.${i}`}
            >
              <View style={[s.cardIcon, { backgroundColor: d.k === 'JPG' ? '#E2F5F1' : '#FDECEC' }]}>
                <Icon name={d.k === 'JPG' ? 'image' : 'file'} size={18} color={d.k === 'JPG' ? '#0E9A8A' : '#E5484D'} />
              </View>
              <View style={s.cardInfo}>
                <Txt style={s.cardTitle} numberOfLines={1}>{d.t}</Txt>
                <Txt style={s.cardMeta}>{d.m}</Txt>
              </View>
            </Pressable>
          ))
        ) : (
          <View style={s.cardRow} testID="upload.emptyRecent">
            <View style={[s.cardIcon, { backgroundColor: '#FFF4E2' }]}>
              <Icon name="cloud" size={18} color="#E8890C" />
            </View>
            <View style={s.cardInfo}>
              <Txt style={s.cardTitle}>No documents uploaded yet</Txt>
              <Txt style={s.cardMeta}>Stage a PDF, doc or image above to populate your vault.</Txt>
            </View>
          </View>
        )}
      </View>

      <Pressable style={s.ghostBtn} onPress={() => act('push', 'cloud')} testID="upload.openVault">
        <Icon name="db" size={18} color="#1B8AD3" />
        <Txt style={s.ghostTx}>Open Cloud Data Vault</Txt>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 36 },
  kLbl: { ...font('sans', 800), fontSize: 10.5, letterSpacing: 1.4, color: '#8A93A0', marginTop: 18, marginBottom: 8, textTransform: 'uppercase' },
  stage: { padding: 14, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1' },
  fileCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 14, backgroundColor: '#F7F9FB' },
  fileBadge: { paddingVertical: 4, paddingHorizontal: 7, borderRadius: 6 },
  fileBadgeTx: { ...font('sans', 800), fontSize: 10, color: '#FFFFFF' },
  fileInfo: { flex: 1 },
  fileName: { ...font('sans', 700), fontSize: 13.5, color: '#14161C' },
  fileSub: { fontSize: 11.5, color: '#7A8494', marginTop: 1 },
  closeBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  chRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  folderChip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 9, backgroundColor: '#F1F4F8' },
  folderChipOn: { backgroundColor: '#E8F3FC' },
  folderChipTx: { ...font('sans', 600), fontSize: 12.5, color: '#4A505B' },
  tagsBox: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', padding: 8, borderRadius: 13, borderWidth: 1.5, borderColor: '#E3E7ED', marginTop: 4 },
  tagPill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingLeft: 10, paddingRight: 6, borderRadius: 8, backgroundColor: '#FFF3DF' },
  tagPillTx: { ...font('sans', 700), fontSize: 12.5, color: '#B86E00' },
  tagIn: { flex: 1, minWidth: 90, height: 28, fontSize: 13.5, padding: 0 },
  progBox: { marginTop: 14 },
  progTrack: { height: 7, borderRadius: 4, backgroundColor: '#EEF2F7', overflow: 'hidden' },
  progFill: { height: '100%', borderRadius: 4, backgroundColor: '#F5A01F' },
  progRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 6 },
  progTx: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#5B6472' },
  cancelInlineBtn: { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 7, backgroundColor: '#F1F4F8' },
  cancelInlineTx: { ...font('sans', 700), fontSize: 11.5, color: '#5B6472' },
  diagBox: { marginTop: 12, padding: 10, borderRadius: 12, backgroundColor: '#FEF3F2', borderWidth: 1, borderColor: '#FECDCA' },
  diagHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  diagTitle: { ...font('sans', 700), fontSize: 12.5, color: '#B42318' },
  diagMsg: { fontSize: 12, lineHeight: 17, color: '#7A271A', marginTop: 4 },
  diagActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  retryBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#F5A01F' },
  retryBtnTx: { ...font('sans', 700), fontSize: 12, color: '#FFFFFF' },
  diagToggleBtn: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1' },
  diagToggleTx: { ...font('sans', 600), fontSize: 12, color: '#4A505B' },
  diagCode: { fontSize: 11, lineHeight: 16, color: '#5B6472', marginTop: 6 },
  doneBox: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, padding: 12, borderRadius: 14, backgroundColor: '#EBF6F4', borderWidth: 1, borderColor: '#CBEAE4' },
  doneInfo: { flex: 1 },
  doneTitle: { ...font('sans', 700), fontSize: 13, color: '#097063' },
  doneMeta: { fontSize: 11.5, color: '#0E9A8A', marginTop: 1 },
  uploadCta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', height: 48, borderRadius: 14, backgroundColor: '#F5A01F', marginTop: 14 },
  uploadCtaDis: { opacity: 0.5 },
  uploadCtaTx: { ...font('sans', 700), fontSize: 14.5, color: '#FFFFFF' },
  pickArea: { gap: 10 },
  dropBox: { alignItems: 'center', padding: 24, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#E8ECF2', borderStyle: 'dashed' },
  dropIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#FFF4E2', alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  dropB: { ...font('sans', 700), fontSize: 15, color: '#14161C' },
  dropSm: { fontSize: 12, color: '#7A8494', marginTop: 3, textAlign: 'center' },
  srcRow: { flexDirection: 'row', gap: 8 },
  srcBtn: { flex: 1, alignItems: 'center', paddingVertical: 14, paddingHorizontal: 6, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1' },
  srcB: { ...font('sans', 700), fontSize: 12.5, color: '#14161C', marginTop: 4 },
  srcSm: { fontSize: 10.5, color: '#7A8494', marginTop: 1 },
  cardList: { borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1', overflow: 'hidden' },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderBottomWidth: 1, borderBottomColor: '#F4F6F9' },
  cardIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  cardInfo: { flex: 1 },
  cardTitle: { ...font('sans', 600), fontSize: 13.5, color: '#14161C' },
  cardMeta: { fontSize: 11.5, color: '#7A8494', marginTop: 2 },
  ghostBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', height: 48, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D7E5F2', marginTop: 14 },
  ghostTx: { ...font('sans', 700), fontSize: 13.5, color: '#1B8AD3' },
  lockCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 18,
    backgroundColor: '#FFF8EB',
    borderWidth: 1,
    borderColor: '#F5E4C4',
    marginTop: 14,
  },
  lockIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#FEF0D4', alignItems: 'center', justifyContent: 'center' },
  lockBody: { flex: 1 },
  lockTitle: { ...font('sans', 700), fontSize: 14, color: '#8A5800' },
  lockDesc: { fontSize: 12.5, lineHeight: 17.5, color: '#8A5800', marginTop: 3 },
  lockBtn: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#F5A01F',
    alignSelf: 'flex-start',
  },
  lockBtnTx: { ...font('sans', 700), fontSize: 12.5, color: '#FFFFFF' },
});

const view: ViewDef = {
  useTitle: () => 'Upload to Cloud',
  Screen: UploadScreen,
};

export default view;
