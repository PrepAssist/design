// Source: PrepAssist.html L7933-L7973 (VIEWS.cloud)
// Source: PrepAssist.html L4295-L4335 (.vl-hero, .vl-top, .vl-chip, .vl-bar, .vl-stats, .vl-up, .vl-row, .vl-fi, .vl-del)
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Icon } from '../../components';
import { SUBJ } from '../../data';
import { openSheet, push } from '../../navigation/nav';
import type { ViewDef } from '../../navigation/routes';
import { getLiveCloudNotesMap, subscribeLiveHydration } from '../../services/bootstrap';
import { formatBytes, getCloudNoteWeight } from '../../services/cloud_notes';
import { formatNoteTitle } from '../../services/normalize-content';
import { subscribeExtractionJob } from '../../services/progress';
import { formatDateShort, isDemoHarnessMode, isLiveSession } from '../../services/session';
import { getLiveVaultStorageLimitBytes, getLiveVaultUsedBytes, vaultMB } from './vault/vlActions';
import { useStore, setS } from '../../store';
import { font, Txt } from '../../theme';
import { SySearch } from './parts';

const CLOUD_PAGE_SIZE = 20;

const SORT_LABELS: Record<string, string> = {
  new: 'newest first',
  big: 'largest first',
  az: 'name, A–Z',
};

function ExtractionInlineBar({ jobId }: { jobId: string }): React.JSX.Element {
  const [pct, setPct] = useState(12);

  useEffect(() => {
    return subscribeExtractionJob(jobId, snap => {
      if (typeof snap.progress === 'number') {
        setPct(Math.max(4, Math.min(100, snap.progress)));
      }
    });
  }, [jobId]);

  return (
    <View style={s.rowProgTrack}>
      <View style={[s.rowProgFill, { width: `${pct}%` }]} />
    </View>
  );
}

interface CloudRowItem {
  k: 'doc' | 'note';
  i: number;
  id: string;
  t: string;
  m: string;
  subj: string;
  kind: string;
  weight: number;
  createdAt: number;
  delArg: string;
  inspectArg: string;
  isExtracting?: boolean;
  jobId?: string;
}

function CloudScreen(): React.JSX.Element {
  const vlt = useStore(s => s.vlt);
  const me = useStore(s => s.me);
  const DOCS = useStore(s => s.DOCS);
  const NOTES = useStore(s => s.NOTES);
  const live = isLiveSession() && !isDemoHarnessMode();
  const [hydrationTick, setHydrationTick] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(CLOUD_PAGE_SIZE);

  useEffect(() => {
    setVisibleLimit(CLOUD_PAGE_SIZE);
  }, [vlt.tab, vlt.q, vlt.sort]);

  useEffect(() => {
    if (!live) return;
    return subscribeLiveHydration(() => setHydrationTick(t => t + 1));
  }, [live]);

  const demoCapMb = me.vault ? 1536 : 512;
  const demoUsedMb = useMemo(() => vaultMB(DOCS), [DOCS]);
  const liveUsedBytes = useMemo(() => {
    void hydrationTick;
    return live ? getLiveVaultUsedBytes() : 0;
  }, [live, hydrationTick]);
  const liveCapBytes = live ? getLiveVaultStorageLimitBytes(me) : 0;
  const isUnlimited = live && Boolean(me.isUnlimitedStorage);
  const vaultLocked = live && !isUnlimited && liveCapBytes <= 0;

  const storageLabel = live
    ? `${formatBytes(liveUsedBytes, 1)} / ${isUnlimited ? 'Unlimited' : liveCapBytes > 0 ? formatBytes(liveCapBytes, 1) : '0 B'}`
    : `${demoUsedMb.toFixed(1)} MB / ${demoCapMb >= 1024 ? (demoCapMb / 1024).toFixed(1) + ' GB' : demoCapMb + ' MB'}`;

  const barPercent = live
    ? isUnlimited
      ? liveUsedBytes > 0
        ? 15
        : 0
      : liveCapBytes > 0
        ? Math.min(100, (liveUsedBytes / liveCapBytes) * 100)
        : liveUsedBytes > 0
          ? 100
          : 0
    : Math.min(100, (demoUsedMb / Math.max(1, demoCapMb)) * 100);

  const liveRawNotes = useMemo(() => {
    void hydrationTick;
    return live
      ? Object.values(getLiveCloudNotesMap() || {}).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      : [];
  }, [live, hydrationTick]);

  const totalCount = live ? liveRawNotes.length : DOCS.length + NOTES.length;
  const pdfCount = useMemo(
    () =>
      live
        ? liveRawNotes.filter(n => n.type === 'file').length
        : DOCS.filter(d => d.k === 'PDF').length,
    [live, liveRawNotes, DOCS],
  );
  const notesCount = useMemo(
    () =>
      live
        ? liveRawNotes.filter(n => !n.isStaged && n.type !== 'file').length
        : NOTES.length,
    [live, liveRawNotes, NOTES],
  );

  const allItems: CloudRowItem[] = useMemo(
    () =>
      live
        ? liveRawNotes.map((n, idx) => {
            const isFile = Boolean(n.isStaged || n.type === 'file');
            const k: 'doc' | 'note' = isFile ? 'doc' : 'note';
            const lowerTitle = (n.title || '').toLowerCase();
            const lowerUrl = (n.fileUrl || '').toLowerCase();
            const isImg = /\.(jpg|jpeg|png|webp|heic)$/.test(lowerTitle) || /\.(jpg|jpeg|png|webp|heic)$/.test(lowerUrl);
            const isDocx = lowerTitle.endsWith('.docx') || lowerTitle.endsWith('.doc') || lowerUrl.includes('.docx');
            const kind = isFile ? (isImg ? 'JPG' : isDocx ? 'DOC' : 'PDF') : 'NOTE';
            const title = formatNoteTitle(n.title || 'Untitled Document');
            const weight = getCloudNoteWeight(n);
            const subj = n.subject || 'General';
            const meta =
              kind === 'NOTE'
                ? `${subj} · note · ${formatDateShort(n.createdAt)}`
                : `${kind} · ${formatBytes(weight, 1)} · ${subj}${n.isExtracting ? ' · Extracting…' : ''}`;

            const docStoreIdx = isFile ? DOCS.findIndex(d => d.t === title) : -1;
            const noteStoreIdx = !isFile ? NOTES.findIndex(item => item.id === n.id || item.t === title) : -1;
            const matchedIdx = isFile ? docStoreIdx : noteStoreIdx;
            const delArg = matchedIdx >= 0 ? `${k}:${matchedIdx}` : `${k}:${n.id || idx}`;

            return {
              k,
              i: matchedIdx >= 0 ? matchedIdx : idx,
              id: n.id || String(idx),
              t: title,
              m: meta,
              subj,
              kind,
              weight,
              createdAt: typeof n.createdAt === 'number' ? n.createdAt : 0,
              delArg,
              inspectArg: n.id || `${k}:${idx}`,
              isExtracting: Boolean(n.isExtracting),
              jobId: n.jobId,
            };
          })
        : [
            ...DOCS.map((d, i) => ({
              k: 'doc' as const,
              i,
              id: `doc_${i}`,
              t: d.t,
              m: d.m,
              subj: '',
              kind: d.k,
              weight: (parseFloat((d.m.match(/([\d.]+) MB/) || [0, 1.5])[1] as string) || 1.5) * 1024 * 1024,
              createdAt: DOCS.length - i,
              delArg: `doc:${i}`,
              inspectArg: `doc:${i}`,
            })),
            ...NOTES.map((n, i) => ({
              k: 'note' as const,
              i,
              id: n.id,
              t: n.t,
              m: `${SUBJ[n.s as keyof typeof SUBJ] ? SUBJ[n.s as keyof typeof SUBJ].n : 'General'} · note · ${n.when}`,
              subj: SUBJ[n.s as keyof typeof SUBJ] ? SUBJ[n.s as keyof typeof SUBJ].n : n.s,
              kind: 'NOTE',
              weight: 20 * 1024,
              createdAt: NOTES.length - i,
              delArg: `note:${i}`,
              inspectArg: `note:${i}`,
            })),
          ],
    [live, liveRawNotes, DOCS, NOTES],
  );

  const items = useMemo(() => {
    const q = vlt.q.trim().toLowerCase();
    const filtered = allItems.filter(
      x =>
        (vlt.tab === 'all' || (vlt.tab === 'up' ? x.k === 'doc' : x.k === 'note')) &&
        (!q || x.t.toLowerCase().includes(q) || x.subj.toLowerCase().includes(q)),
    );
    if (vlt.sort === 'big') filtered.sort((a, b) => b.weight - a.weight);
    else if (vlt.sort === 'az') filtered.sort((a, b) => a.t.localeCompare(b.t));
    return filtered;
  }, [allItems, vlt.q, vlt.tab, vlt.sort]);

  const visibleItems = useMemo(() => items.slice(0, visibleLimit), [items, visibleLimit]);

  return (
    <View style={s.page} testID="view.cloud">
      <View style={s.hero}>
        <View style={s.heroTop}>
          <View style={s.chip}>
            <Icon name="shield" size={14} color="#0E9A8A" />
            <Txt style={s.chipTx}>Encrypted · private to you</Txt>
          </View>
          <View style={[s.chip, s.chipG]}>
            <Txt style={[s.chipTx, s.chipGTx]}>{storageLabel}</Txt>
          </View>
        </View>

        <Txt style={s.h1}>
          {'Your secure '}
          <Txt style={s.em}>data vault</Txt>
        </Txt>
        <Txt style={s.p}>
          Every PDF, scan and note you’ve stored — searchable, and readable by X-Ray, Query and Mains evaluation.
        </Txt>

        <View style={s.barTrack}>
          <View style={[s.barFill, { width: `${barPercent}%` }]} />
        </View>

        <View style={s.statsRow}>
          <View style={s.stat}>
            <Txt style={s.statB}>{totalCount}</Txt>
            <Txt style={s.statL}>items</Txt>
          </View>
          <View style={s.stat}>
            <Txt style={s.statB}>{pdfCount}</Txt>
            <Txt style={s.statL}>PDFs</Txt>
          </View>
          <View style={s.stat}>
            <Txt style={s.statB}>{notesCount}</Txt>
            <Txt style={s.statL}>notes</Txt>
          </View>
        </View>

        {vaultLocked ? (
          <View style={s.lockCard} testID="cloud.locked">
            <View style={s.lockIcon}>
              <Icon name="lock" size={18} color="#B86E00" />
            </View>
            <View style={s.lockBody}>
              <Txt style={s.lockTitle}>Cloud Vault Locked</Txt>
              <Txt style={s.lockDesc}>
                Free and Starter accounts have 0 B Cloud Vault storage. Unlock Cloud Vault (+1 GB) or upgrade to Pro / Ultimate to upload PDFs and notes.
              </Txt>
              <Pressable style={s.lockBtn} onPress={() => push('upgrade', 'topup')} testID="cloud.unlock">
                <Icon name="bolt" size={14} color="#FFFFFF" />
                <Txt style={s.lockBtnTx}>Unlock Cloud Vault</Txt>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable style={s.upBtn} onPress={() => act('push', 'upload')} testID="cloud.upload">
            <Icon name="upload" size={17} color="#FFFFFF" />
            <Txt style={s.upBtnTx}>Upload new document</Txt>
          </Pressable>
        )}
      </View>

      <View style={s.fbar}>
        <View style={s.seg}>
          {[
            ['all', 'All'],
            ['up', 'Uploads'],
            ['notes', 'Notes'],
          ].map(([k, l]) => (
            <Pressable
              key={k}
              style={[s.segBtn, vlt.tab === k && s.segBtnOn]}
              onPress={() => act('vlTab', k)}
              testID={`cloud.tab.${k}`}
            >
              <Txt style={[s.segTx, vlt.tab === k && s.segTxOn]}>{l}</Txt>
            </Pressable>
          ))}
        </View>
        <Pressable style={s.sortBtn} onPress={() => act('vlSort')} testID="cloud.sort">
          <Icon name="sort" size={18} color="#4A505B" />
        </Pressable>
      </View>

      <SySearch
        placeholder="Search by title or subject…"
        value={vlt.q}
        onChangeText={v => setS(st => ({ vlt: { ...st.vlt, q: v } }))}
        testID="cloud.search"
      />

      <View style={s.sortedRow}>
        <Icon name="sort" size={13} color="#7A8494" />
        <Txt style={s.sortedTx}>
          {'Sorted by '}
          <Txt style={s.sortedB}>{SORT_LABELS[vlt.sort] || 'newest first'}</Txt>
        </Txt>
      </View>

      {vlt.warn ? (
        <View style={s.warnBox}>
          <Icon name="warn" size={18} color="#B86E00" />
          <Txt style={s.warnTx}>
            Deleting a file removes it from your vault permanently. Notes and answers already generated from it stay where they are.
          </Txt>
          <Pressable onPress={() => act('vlWarn')} testID="cloud.warn.dismiss">
            <Icon name="close" size={14} color="#7A8494" />
          </Pressable>
        </View>
      ) : null}

      <View style={s.itemsWrap}>
        {items.length ? (
          <>
            <View style={s.cardList}>
              {visibleItems.map((x, idx) => (
              <View key={x.id || idx} style={s.row}>
                <Pressable
                  style={s.rowMain}
                  onPress={() => openSheet('vaultInspector', { arg: x.inspectArg, tall: true })}
                  testID={`cloud.row.${idx}`}
                >
                  <View style={[s.kindBadge, x.kind === 'NOTE' && s.kindNote]}>
                    <Txt style={s.kindTx}>{x.kind === 'NOTE' ? 'NOTE' : x.kind}</Txt>
                  </View>
                  <View style={s.rowInfo}>
                    <Txt style={s.rowTitle} numberOfLines={1}>{x.t}</Txt>
                    <Txt style={s.rowMeta}>{x.m}</Txt>
                    {x.isExtracting && x.jobId ? <ExtractionInlineBar jobId={x.jobId} /> : null}
                  </View>
                </Pressable>
                <Pressable
                  style={s.delBtn}
                  onPress={() => act('vlDel', x.delArg)}
                  testID={`cloud.del.${x.k}.${x.i}`}
                >
                  <Icon name="trash" size={16} color="#B42318" />
                </Pressable>
              </View>
            ))}
            </View>
            {items.length > visibleItems.length ? (
              <Pressable
                style={s.moreBtn}
                onPress={() => setVisibleLimit(v => v + CLOUD_PAGE_SIZE)}
                testID="cloud.loadMore"
              >
                <Txt style={s.moreTx}>{`Show more (${items.length - visibleItems.length} remaining)`}</Txt>
              </Pressable>
            ) : null}
          </>
        ) : (
          <View style={s.empty}>
            <Txt style={s.emptyB}>Nothing here yet</Txt>
            <Txt style={s.emptyP}>
              {vlt.q ? 'No files match your search.' : 'Upload a PDF or create a note to fill your vault.'}
            </Txt>
            <Pressable
              style={s.emptyCta}
              onPress={() => (vaultLocked ? push('upgrade', 'topup') : act('push', 'upload'))}
              testID="cloud.emptyUpload">
              <Icon name={vaultLocked ? 'lock' : 'upload'} size={16} color="#FFFFFF" />
              <Txt style={s.emptyCtaTx}>{vaultLocked ? 'Unlock Cloud Vault' : 'Upload a file'}</Txt>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 36 },
  hero: { padding: 18, borderRadius: 24, backgroundColor: '#EBF6F4', marginTop: 4, marginBottom: 12 },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 8, backgroundColor: '#FFFFFF' },
  chipTx: { ...font('sans', 700), fontSize: 11, color: '#0E9A8A' },
  chipG: { backgroundColor: '#D6EFEA' },
  chipGTx: { color: '#097063' },
  h1: { ...font('book', 500), fontSize: 24, lineHeight: 28, color: '#14161C', marginTop: 12 },
  em: { ...font('book', 400, true), color: '#0E9A8A' },
  p: { fontSize: 13, lineHeight: 18, color: '#4A505B', marginTop: 6 },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: '#D2ECE6', marginTop: 14, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3, backgroundColor: '#0E9A8A' },
  statsRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  stat: { flex: 1, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12, backgroundColor: '#FFFFFF', alignItems: 'center' },
  statB: { ...font('serif', 800), fontSize: 16, color: '#14161C' },
  statL: { fontSize: 10.5, color: '#7A8494', marginTop: 2 },
  upBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 46, borderRadius: 14, backgroundColor: '#0E9A8A', marginTop: 14 },
  upBtnTx: { ...font('sans', 700), fontSize: 14, color: '#FFFFFF' },
  lockCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 16,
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
    backgroundColor: '#0E9A8A',
    alignSelf: 'flex-start',
  },
  lockBtnTx: { ...font('sans', 700), fontSize: 12.5, color: '#FFFFFF' },
  fbar: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 8 },
  seg: { flex: 1, flexDirection: 'row', padding: 3, borderRadius: 12, backgroundColor: '#EEF2F7' },
  segBtn: { flex: 1, paddingVertical: 7, alignItems: 'center', borderRadius: 9 },
  segBtnOn: { backgroundColor: '#FFFFFF' },
  segTx: { ...font('sans', 600), fontSize: 12.5, color: '#7A8494' },
  segTxOn: { color: '#14161C' },
  sortBtn: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E8F0', alignItems: 'center', justifyContent: 'center' },
  sortedRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8, marginBottom: 8 },
  sortedTx: { fontSize: 12, color: '#7A8494' },
  sortedB: { ...font('sans', 700), color: '#4A505B' },
  warnBox: { flexDirection: 'row', gap: 8, padding: 12, borderRadius: 14, backgroundColor: '#FFF8EB', borderWidth: 1, borderColor: '#F5E4C4', alignItems: 'flex-start', marginBottom: 12 },
  warnTx: { flex: 1, fontSize: 12, lineHeight: 17, color: '#8A5800' },
  itemsWrap: { gap: 10 },
  cardList: { borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderBottomWidth: 1, borderBottomColor: '#F4F6F9' },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  kindBadge: { paddingVertical: 4, paddingHorizontal: 7, borderRadius: 6, backgroundColor: '#EBF6F4' },
  kindNote: { backgroundColor: '#EEF2F7' },
  kindTx: { ...font('sans', 800), fontSize: 10, color: '#0E9A8A' },
  rowInfo: { flex: 1, minWidth: 0 },
  rowTitle: { ...font('sans', 600), fontSize: 13.5, color: '#14161C' },
  rowMeta: { fontSize: 11.5, color: '#7A8494', marginTop: 2 },
  rowProgTrack: { height: 4, borderRadius: 2, backgroundColor: '#D2ECE6', marginTop: 6, overflow: 'hidden' },
  rowProgFill: { height: '100%', borderRadius: 2, backgroundColor: '#0E9A8A' },
  delBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  empty: { padding: 32, alignItems: 'center', borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1' },
  emptyB: { ...font('sans', 700), fontSize: 16, color: '#14161C' },
  emptyP: { fontSize: 13, color: '#7A8494', marginTop: 4, textAlign: 'center' },
  emptyCta: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 42, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#0E9A8A', marginTop: 14 },
  emptyCtaTx: { ...font('sans', 700), fontSize: 13.5, color: '#FFFFFF' },
  moreBtn: { alignItems: 'center', justifyContent: 'center', height: 42, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E8F0' },
  moreTx: { ...font('sans', 700), fontSize: 13, color: '#0E9A8A' },
});

const view: ViewDef = {
  useTitle: () => 'Cloud Data Vault',
  Screen: CloudScreen,
};

export default view;
