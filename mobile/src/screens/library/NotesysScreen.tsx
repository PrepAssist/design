// Source: PrepAssist.html L7997-L8005 (VIEWS.notesys)
// Source: PrepAssist.html L4165-L4190 (.ns-card, .ns-tp, .ns-ft)
import React, { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { act } from '../../actions';
import { Icon } from '../../components';
import { NOTESYS } from '../../data';
import { toast } from '../../navigation/nav';
import type { ViewDef } from '../../navigation/routes';
import { getLiveNotesSystem, setLiveNotesSystem, subscribeLiveHydration } from '../../services/bootstrap';
import { fetchNotesSystem, NOTE_BADGES, NOTE_SUBJECTS } from '../../services/notes-system';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import { adminNoteToReaderView } from '../../services/studyHelpers';
import { dismissKeyboard } from '../../shell/keyboard';
import { useStore, setS } from '../../store';
import { font, Txt } from '../../theme';
import { ProcBox } from '../practice/parts/Proc';
import { Spin } from '../practice/parts/Spin';
import { SySearch, TlHero } from './parts';

function NotesysScreen(): React.JSX.Element {
  const nsys = useStore(s => s.nsys);
  const [, setHydrationTick] = useState(0);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedBadge, setSelectedBadge] = useState<string>('All');
  const [openFilter, setOpenFilter] = useState<'subj' | 'badge' | null>(null);
  const live = isLiveSession() && !isDemoHarnessMode();

  useEffect(() => {
    if (!live) return;
    const unsub = subscribeLiveHydration(() => setHydrationTick(t => t + 1));
    let cancelled = false;
    if (getLiveNotesSystem().length === 0) {
      setLoading(true);
    }
    fetchNotesSystem(false)
      .then(items => {
        if (!cancelled) {
          setLiveNotesSystem(items);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [live]);

  const handleRefresh = useCallback(() => {
    if (!live) {
      toast('Compendiums refreshed', 'check');
      return;
    }
    if (refreshing) return;
    setRefreshing(true);
    fetchNotesSystem(true)
      .then(items => {
        setLiveNotesSystem(items);
        toast('Compendiums updated', 'check');
      })
      .catch(() => {
        toast('Could not refresh compendiums', 'x');
      })
      .finally(() => {
        setRefreshing(false);
      });
  }, [live, refreshing]);

  const liveRaw = live ? getLiveNotesSystem() : [];
  const sourceNotes = live ? liveRaw.map(adminNoteToReaderView) : NOTESYS;
  const subs = live
    ? [
        'All',
        ...new Set([
          ...NOTE_SUBJECTS.slice(1),
          ...sourceNotes.map(n => n.subj).filter(sub => Boolean(sub) && sub !== 'All'),
        ]),
      ]
    : ['All', ...new Set(sourceNotes.map(n => n.subj))];
  const q = (nsys.q || '').toLowerCase();
  const list = sourceNotes.filter(n => {
    const matchesSubj = nsys.subj === 'All' || n.subj === nsys.subj;
    const matchesBadge = !live || selectedBadge === 'All' || n.tag === selectedBadge;
    const matchesQuery =
      !q ||
      (n.t + ' ' + n.subj + ' ' + n.tag + ' ' + (n.glance || []).join(' ') + ' ' + ((n as unknown as { keywords?: string[] }).keywords || []).join(' ')).toLowerCase().includes(q);
    return matchesSubj && matchesBadge && matchesQuery;
  });

  return (
    <View style={s.page} testID="view.notesys">
      <TlHero
        tc="#C8622B"
        icon="doc"
        eb="Notes System"
        title="Official "
        em="compendiums"
        sub="Verified subject synopses and standard-book extracts, written by PrepAssist faculty."
        stats={[
          [sourceNotes.length, 'compendiums'],
          [Math.max(0, subs.length - 1), 'subjects'],
          ['PDF', 'download'],
        ]}
      />

      <SySearch
        placeholder="Search by topic, keyword or chapter…"
        value={nsys.q}
        onChangeText={v => setS(st => ({ nsys: { ...st.nsys, q: v } }))}
        testID="notesys.search"
      />

      <View style={s.glassBar}>
        <Pressable
          style={[s.glassPill, (nsys.subj !== 'All' || openFilter === 'subj') && s.glassPillSubjOn]}
          onPress={() => { dismissKeyboard(); setOpenFilter(cur => (cur === 'subj' ? null : 'subj')); }}
          testID="notesys.filter.subj"
        >
          <Icon name="filter" size={12} color={nsys.subj !== 'All' ? '#C8622B' : '#5B6472'} />
          <Txt style={[s.glassPillTx, nsys.subj !== 'All' && s.chipTxOn]} numberOfLines={1}>
            {nsys.subj === 'All' ? 'All subjects' : nsys.subj}
          </Txt>
          <Icon name="chevd" size={12} color={nsys.subj !== 'All' ? '#C8622B' : '#7A8494'} />
        </Pressable>

        {live ? (
          <Pressable
            style={[s.glassPill, (selectedBadge !== 'All' || openFilter === 'badge') && s.glassPillBadgeOn]}
            onPress={() => { dismissKeyboard(); setOpenFilter(cur => (cur === 'badge' ? null : 'badge')); }}
            testID="notesys.filter.badge"
          >
            <Icon name="bookmark" size={12} color={selectedBadge !== 'All' ? '#3B5BCC' : '#5B6472'} />
            <Txt style={[s.glassPillTx, selectedBadge !== 'All' && s.badgeChipTxOn]} numberOfLines={1}>
              {selectedBadge === 'All' ? 'All editions' : selectedBadge}
            </Txt>
            <Icon name="chevd" size={12} color={selectedBadge !== 'All' ? '#3B5BCC' : '#7A8494'} />
          </Pressable>
        ) : null}
      </View>

      {openFilter === 'subj' ? (
        <View style={s.glassTray}>
          <View style={s.chRow}>
            {subs.map(sub => {
              const isOn = nsys.subj === sub;
              return (
                <Pressable
                  key={sub}
                  hitSlop={4}
                  style={[s.chip, isOn && s.chipOn]}
                  onPress={() => {
                    dismissKeyboard();
                    act('nsSubj', sub);
                    setOpenFilter(null);
                  }}
                  testID={`notesys.subj.${sub}`}
                >
                  <Txt style={[s.chipTx, isOn && s.chipTxOn]}>{sub === 'All' ? 'All subjects' : sub}</Txt>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {live && openFilter === 'badge' ? (
        <View style={s.glassTray}>
          <View style={s.badgeRow}>
            {(['All', ...NOTE_BADGES] as const).map(badge => {
              const isOn = selectedBadge === badge;
              return (
                <Pressable
                  key={badge}
                  hitSlop={6}
                  style={[s.badgeChip, isOn && s.badgeChipOn]}
                  onPress={() => {
                    dismissKeyboard();
                    setSelectedBadge(badge);
                    setOpenFilter(null);
                  }}
                  testID={`notesys.badge.${badge}`}
                >
                  <Txt style={[s.badgeChipTx, isOn && s.badgeChipTxOn]}>
                    {badge === 'All' ? 'All editions' : badge}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <View style={s.countRow}>
        <View style={s.countLeft}>
          <Icon name="bookmark" size={13} color="#7A8494" />
          <Txt style={s.countTx}>
            <Txt style={s.countB}>{list.length}</Txt>
            {` article${list.length === 1 ? '' : 's'} available`}
          </Txt>
        </View>
        {live ? (
          <Pressable
            hitSlop={8}
            style={[s.refreshBtn, refreshing && s.refreshBtnBusy]}
            onPress={() => { dismissKeyboard(); handleRefresh(); }}
            disabled={refreshing}
            testID="notesys.refresh"
          >
            {refreshing ? (
              <Spin />
            ) : (
              <>
                <Icon name="refresh" size={12} color="#C8622B" />
                <Txt style={s.refreshTx}>Refresh</Txt>
              </>
            )}
          </Pressable>
        ) : null}
      </View>

      <View style={s.listWrap}>
        {live && loading && sourceNotes.length === 0 ? (
          <ProcBox
            title="Loading official compendiums…"
            steps={['Checking 12h offline cache', 'Syncing faculty compendiums']}
            done={1}
          />
        ) : list.length ? (
          list.map(n => (
            <Pressable
              key={n.id}
              style={[s.card, { borderLeftColor: n.c, borderLeftWidth: 4 }]}
              onPress={() => act('push', `note2:${n.id}`)}
              testID={`notesys.card.${n.id}`}
            >
              <View style={s.tp}>
                <View style={s.tpLeft}>
                  <Icon name="learn" size={13} color="#3B5BCC" />
                  <Txt style={s.tpSubj}>{n.subj}</Txt>
                </View>
                <View style={s.tagBadge}>
                  <Txt style={s.tagTx}>{n.tag}</Txt>
                </View>
                {((n as unknown as { contentType?: string; pdfUrl?: string }).contentType === 'pdf' ||
                  Boolean((n as unknown as { pdfUrl?: string }).pdfUrl)) ? (
                  <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderWidth: 1, backgroundColor: '#FEF3C7', borderColor: '#F59E0B' }}>
                    <Txt style={[s.tagTx, { color: '#92400E' }]}>PDF</Txt>
                  </View>
                ) : null}
              </View>
              <Txt style={s.cardTitle}>{n.t}</Txt>
              <View style={s.ft}>
                <View style={s.ftLeft}>
                  <Icon name="clock" size={12} color="#7A8494" />
                  <Txt style={s.ftTime}>{`${n.min} min read · ${n.date}`}</Txt>
                </View>
                <View style={s.ftRight}>
                  {(() => {
                    const rawPdfUrl = (live ? getLiveNotesSystem().find(x => x.id === n.id)?.pdfUrl : undefined) || (n as unknown as { pdfUrl?: string }).pdfUrl;
                    if (!rawPdfUrl) return null;
                    return (
                      <Pressable
                        onPress={e => {
                          e.stopPropagation?.();
                          const safeName = `${(n.t || 'note').replace(/[^a-z0-9]/gi, '_')}.pdf`;
                          if (Platform.OS === 'android') {
                            ReactNativeBlobUtil.config({
                              addAndroidDownloads: {
                                useDownloadManager: true,
                                notification: true,
                                title: safeName,
                                description: 'Downloading PDF note',
                                mime: 'application/pdf',
                                mediaScannable: true,
                                path: `${ReactNativeBlobUtil.fs.dirs.DownloadDir}/${safeName}`,
                              },
                            })
                              .fetch('GET', rawPdfUrl)
                              .catch(() => {});
                          } else {
                            ReactNativeBlobUtil.config({
                              fileCache: true,
                              path: `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/${safeName}`,
                            })
                              .fetch('GET', rawPdfUrl)
                              .catch(() => {});
                          }
                        }}
                        hitSlop={8}
                        style={{ padding: 4 }}
                        accessibilityLabel="Download PDF">
                        <Icon name="download" size={14} color="#5B6472" />
                      </Pressable>
                    );
                  })()}
                  <Txt style={s.ftLink}>Read note</Txt>
                  <Icon name="arrow" size={12} color="#1B8AD3" />
                </View>
              </View>
            </Pressable>
          ))
        ) : (
          <View style={s.empty} testID="notesys.empty">
            <Txt style={s.emptyB}>
              {live && sourceNotes.length === 0 ? 'No compendiums available yet' : 'No compendiums match'}
            </Txt>
            <Txt style={s.emptyP}>
              {live && sourceNotes.length === 0
                ? 'Tap Refresh to check for newly published faculty compendiums.'
                : 'Try another subject or search term.'}
            </Txt>
          </View>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 36 },
  glassBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    marginBottom: 10,
    padding: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(220, 228, 237, 0.9)',
    boxShadow: '0px 6px 16px -10px rgba(20, 40, 80, 0.16)',
  },
  glassPill: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(246, 248, 251, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(228, 234, 242, 0.9)',
  },
  glassPillSubjOn: {
    backgroundColor: 'rgba(255, 243, 223, 0.88)',
    borderColor: 'rgba(200, 98, 43, 0.45)',
  },
  glassPillBadgeOn: {
    backgroundColor: 'rgba(238, 242, 255, 0.88)',
    borderColor: 'rgba(59, 91, 204, 0.45)',
  },
  glassPillTx: { ...font('sans', 600), fontSize: 12, color: '#3A404B', flexShrink: 1 },
  glassTray: {
    marginBottom: 10,
    padding: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(220, 228, 237, 0.9)',
    boxShadow: '0px 8px 20px -10px rgba(20, 40, 80, 0.18)',
  },
  chRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 9, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E8ECF2' },
  chipOn: { backgroundColor: '#FFF3DF', borderColor: '#C8622B' },
  chipTx: { ...font('sans', 600), fontSize: 12.5, color: '#4A505B' },
  chipTxOn: { color: '#C8622B' },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  badgeChip: { paddingVertical: 4, paddingHorizontal: 9, borderRadius: 7, backgroundColor: '#F6F8FB', borderWidth: 1, borderColor: '#E8ECF2' },
  badgeChipOn: { backgroundColor: '#EEF2FF', borderColor: '#3B5BCC' },
  badgeChipTx: { ...font('sans', 600), fontSize: 11, color: '#5B6472' },
  badgeChipTxOn: { color: '#3B5BCC' },
  countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  countLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  countTx: { fontSize: 12, color: '#7A8494' },
  countB: { ...font('sans', 700), color: '#14161C' },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 5, paddingHorizontal: 10, borderRadius: 9, backgroundColor: '#FFF3DF', borderWidth: 1, borderColor: '#F3D2B3' },
  refreshBtnBusy: { backgroundColor: '#C8622B', borderColor: '#C8622B', minWidth: 34, justifyContent: 'center' },
  refreshTx: { ...font('sans', 700), fontSize: 11.5, color: '#C8622B' },
  listWrap: { gap: 10 },
  card: { padding: 14, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1' },
  tp: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tpLeft: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tpSubj: { ...font('sans', 700), fontSize: 11, color: '#3B5BCC', textTransform: 'uppercase' },
  tagBadge: { paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, backgroundColor: '#F1F4F8' },
  tagTx: { ...font('sans', 700), fontSize: 10.5, color: '#7A8494' },
  cardTitle: { ...font('book', 500), fontSize: 17, lineHeight: 21, color: '#14161C', marginVertical: 8 },
  ft: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTopWidth: 1, borderTopColor: '#F8F9FA' },
  ftLeft: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ftTime: { fontSize: 11.5, color: '#7A8494' },
  ftRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ftLink: { ...font('sans', 700), fontSize: 12, color: '#1B8AD3' },
  empty: { padding: 32, alignItems: 'center', borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E8ECF2' },
  emptyB: { ...font('sans', 700), fontSize: 16, color: '#14161C' },
  emptyP: { fontSize: 13, color: '#7A8494', marginTop: 4 },
});

const view: ViewDef = {
  useTitle: () => 'Notes System',
  Screen: NotesysScreen,
};

export default view;
