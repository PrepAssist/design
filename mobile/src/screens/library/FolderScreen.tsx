// Source: PrepAssist.html L10495-L10503 (VIEWS.folder)
// Source: PrepAssist.html L10489-L10494 (sorted, folderList), L10079-L10080 + L10300 (.n2-plus), L10282-L10284 (.n2-sort), L10122-L10124 (.n2-empty, .n2-cta)
// Computed (reference/android/view-folder, -sort-az, -sort-starred):
//   .ph action  .n2-plus 38 circle #14161C, icon plus 18 white
//   .n2-sort    ch2 row margin 0 -20 14, padding 0 20 2, gap 8; buttons 34 high padding 0 16 pill, 13px 600;
//               off white + ring #E1E8F0 #3A404B, on #14161C white
//   .n2-list    gap 12
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Icon, pageHeaderActStyle } from '../../components';
import { back } from '../../navigation/nav';
import type { ViewDef, ViewProps } from '../../navigation/routes';
import { subscribeLiveHydration } from '../../services/bootstrap';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import { setS, useStore } from '../../store';
import { font, Txt } from '../../theme';
import { TlHero } from './parts';
import { NoteCard } from './tracker/NoteCard';
import {
  deleteCustomFolder,
  fold,
  isCoreFolder,
  markSubjectViewed,
  nnSubjects,
  notesOf,
  sorted,
  upsOf,
} from './tracker/nt';
import { bulkDeleteTrackerNotes, bulkMoveTrackerNotes, bulkStarTrackerNotes } from './tracker/ntActions';

const FOLDER_PAGE_SIZE = 20;

function FolderAction({ arg }: ViewProps): React.JSX.Element {
  const name = arg ?? '';
  return (
    <Pressable style={[pageHeaderActStyle, f.plus]} onPress={() => act('ntNew', name)} accessibilityLabel="New note" testID="folder.new">
      <Icon name="plus" size={18} color="#FFFFFF" />
    </Pressable>
  );
}

function FolderScreen({ arg }: ViewProps): React.JSX.Element {
  const name = arg ?? '';
  const NT = useStore(s => s.NT);
  const FOLDERS = useStore(s => s.FOLDERS);
  const optional = useStore(s => s.optional);
  const sort = useStore(s => s.ntSort);
  const bulkMode = useStore(s => s.bulkMode);
  const bulkSelectedIds = useStore(s => s.bulkSelectedIds);
  const [showMovePicker, setShowMovePicker] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [confirmFolderDelete, setConfirmFolderDelete] = useState(false);
  const [hydrationTick, setHydrationTick] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(FOLDER_PAGE_SIZE);
  const live = isLiveSession() && !isDemoHarnessMode();

  const F = useMemo(() => fold(name, { FOLDERS, optional }), [name, FOLDERS, optional]);
  const k = F[2];
  const L = useMemo(() => {
    void hydrationTick;
    return notesOf(k, { NT });
  }, [k, NT, hydrationTick]);
  const u = useMemo(() => {
    void hydrationTick;
    return upsOf(k, { NT });
  }, [k, NT, hydrationTick]);
  const wn = useMemo(() => L.filter(n => n.ups.length).length, [L]);
  const list = useMemo(() => {
    void hydrationTick;
    return sorted(k, sort, { NT });
  }, [k, sort, NT, hydrationTick]);
  const visibleList = useMemo(() => list.slice(0, visibleLimit), [list, visibleLimit]);
  const isCustom = !isCoreFolder(F) && !k.startsWith('opt:');

  useEffect(() => {
    setVisibleLimit(FOLDER_PAGE_SIZE);
  }, [k, sort]);

  const folderName = F[0] || name;
  useEffect(() => {
    markSubjectViewed(folderName, k);
  }, [folderName, k]);

  useEffect(() => {
    if (!live) return;
    return subscribeLiveHydration(() => setHydrationTick(x => x + 1));
  }, [live]);

  useEffect(() => {
    return () => {
      setS({ bulkMode: false, bulkSelectedIds: [] });
    };
  }, []);

  const toggleBulkMode = (): void => {
    setShowMovePicker(false);
    setConfirmBulkDelete(false);
    setS(s => ({ bulkMode: !s.bulkMode, bulkSelectedIds: [] }));
  };

  const toggleSelectNote = (noteId: string): void => {
    setS(s => {
      const exists = s.bulkSelectedIds.includes(noteId);
      return {
        bulkSelectedIds: exists ? s.bulkSelectedIds.filter(id => id !== noteId) : [...s.bulkSelectedIds, noteId],
      };
    });
  };

  const selectedCount = bulkSelectedIds.length;
  const moveTargets = nnSubjects({ FOLDERS, optional }).filter(item => item[2] !== k);

  return (
    <View style={f.page}>
      <TlHero
        tc={F[1]}
        icon="learn"
        eb="Subject folder"
        title={name}
        sub={
          u
            ? `${u} new update${u === 1 ? '' : 's'} waiting across ${wn} note${wn === 1 ? '' : 's'}.`
            : L.length
            ? 'Every note in this folder is up to date.'
            : 'Start your first note — we’ll keep it current.'
        }
        stats={[
          [L.length, 'notes'],
          [u, 'updates'],
          [L.filter(n => n.star).length, 'starred'],
        ]}
      />
      <ScrollView horizontal style={f.sort} contentContainerStyle={f.sortC} showsHorizontalScrollIndicator={false}>
        {(
          [
            ['new', 'Newest'],
            ['az', 'A–Z'],
            ['star', 'Starred'],
          ] as const
        ).map(([s, l]) => (
          <Pressable key={s} style={[f.sb, sort === s && f.sbOn]} onPress={() => act('ntSort', s)} testID={`folder.sort.${s}`}>
            <Txt style={[f.sbTx, sort === s && f.sbTxOn]}>{l}</Txt>
          </Pressable>
        ))}
        {list.length > 0 ? (
          <Pressable style={[f.sb, bulkMode && f.sbOn]} onPress={toggleBulkMode} testID="folder.bulk.toggle">
            <Txt style={[f.sbTx, bulkMode && f.sbTxOn]}>{bulkMode ? 'Cancel' : 'Select'}</Txt>
          </Pressable>
        ) : null}
        {isCustom ? (
          <Pressable style={f.sb} onPress={() => setConfirmFolderDelete(v => !v)} testID="folder.deleteFolder">
            <Txt style={[f.sbTx, f.delFolderTx]}>Remove folder</Txt>
          </Pressable>
        ) : null}
      </ScrollView>

      {confirmFolderDelete && isCustom ? (
        <View style={f.confirmBar} testID="folder.confirmDeleteFolder">
          <Txt style={f.confirmTx}>{`Remove custom folder “${F[0]}”?`}</Txt>
          <View style={f.confirmActs}>
            <Pressable style={f.confirmCancel} onPress={() => setConfirmFolderDelete(false)}>
              <Txt style={f.confirmCancelTx}>Cancel</Txt>
            </Pressable>
            <Pressable
              style={f.confirmDel}
              onPress={() => {
                if (deleteCustomFolder(F)) back();
              }}
              testID="folder.confirmDeleteFolderBtn">
              <Txt style={f.confirmDelTx}>Remove</Txt>
            </Pressable>
          </View>
        </View>
      ) : null}

      {bulkMode ? (
        <View style={f.bulkBar} testID="folder.bulkBar">
          <View style={f.bulkTop}>
            <Txt style={f.bulkCount}>{`${selectedCount} selected`}</Txt>
            <Pressable
              onPress={() =>
                setS({
                  bulkSelectedIds: selectedCount === list.length ? [] : list.map(item => item.id),
                })
              }
              testID="folder.bulk.selectAll">
              <Txt style={f.bulkLink}>{selectedCount === list.length ? 'Clear all' : 'Select all'}</Txt>
            </Pressable>
          </View>
          <View style={f.bulkBtns}>
            <Pressable
              style={[f.bulkBtn, selectedCount === 0 && f.bulkBtnOff]}
              disabled={selectedCount === 0}
              onPress={() => {
                setConfirmBulkDelete(false);
                setShowMovePicker(v => !v);
              }}
              testID="folder.bulk.move">
              <Icon name="folder" size={14} color="#3A404B" />
              <Txt style={f.bulkBtnTx}>Move</Txt>
            </Pressable>
            <Pressable
              style={[f.bulkBtn, selectedCount === 0 && f.bulkBtnOff]}
              disabled={selectedCount === 0}
              onPress={() => bulkStarTrackerNotes(bulkSelectedIds)}
              testID="folder.bulk.star">
              <Icon name="star" size={14} color="#F5A01F" />
              <Txt style={f.bulkBtnTx}>Star</Txt>
            </Pressable>
            <Pressable
              style={[f.bulkBtn, f.bulkBtnDanger, selectedCount === 0 && f.bulkBtnOff]}
              disabled={selectedCount === 0}
              onPress={() => {
                setShowMovePicker(false);
                setConfirmBulkDelete(v => !v);
              }}
              testID="folder.bulk.delete">
              <Icon name="trash" size={14} color="#B42318" />
              <Txt style={f.bulkBtnDangerTx}>Delete</Txt>
            </Pressable>
          </View>
          {showMovePicker && selectedCount > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={f.moveScroll} contentContainerStyle={f.moveC}>
              {moveTargets.map(tf => (
                <Pressable
                  key={tf[2]}
                  style={f.moveChip}
                  onPress={() => {
                    setShowMovePicker(false);
                    bulkMoveTrackerNotes(bulkSelectedIds, tf);
                  }}
                  testID={`folder.bulk.moveTo.${tf[2]}`}>
                  <View style={[f.moveDot, { backgroundColor: tf[1] }]} />
                  <Txt style={f.moveChipTx}>{tf[0]}</Txt>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          {confirmBulkDelete && selectedCount > 0 ? (
            <View style={f.confirmBar} testID="folder.bulk.confirmDelete">
              <Txt style={f.confirmTx}>{`Delete ${selectedCount} selected note${selectedCount === 1 ? '' : 's'}?`}</Txt>
              <View style={f.confirmActs}>
                <Pressable style={f.confirmCancel} onPress={() => setConfirmBulkDelete(false)}>
                  <Txt style={f.confirmCancelTx}>Cancel</Txt>
                </Pressable>
                <Pressable
                  style={f.confirmDel}
                  onPress={() => {
                    setConfirmBulkDelete(false);
                    bulkDeleteTrackerNotes(bulkSelectedIds);
                  }}
                  testID="folder.bulk.confirmDeleteBtn">
                  <Txt style={f.confirmDelTx}>Delete</Txt>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={f.list}>
        {list.length ? (
          <>
            {visibleList.map(n =>
              bulkMode ? (
                <Pressable
                  key={n.id}
                  onPress={() => toggleSelectNote(n.id)}
                  style={[f.bulkCardWrap, bulkSelectedIds.includes(n.id) && f.bulkCardSelected]}
                  testID={`folder.bulk.item.${n.id}`}>
                  <View style={f.bulkCheckRow}>
                    <View style={[f.bulkCheck, bulkSelectedIds.includes(n.id) && f.bulkCheckOn]}>
                      {bulkSelectedIds.includes(n.id) ? <Icon name="check" size={11} color="#FFFFFF" /> : null}
                    </View>
                    <Txt style={f.bulkCheckTx}>{bulkSelectedIds.includes(n.id) ? 'Selected' : 'Tap to select'}</Txt>
                  </View>
                  <View pointerEvents="none">
                    <NoteCard n={n} />
                  </View>
                </Pressable>
              ) : (
                <NoteCard key={n.id} n={n} />
              ),
            )}
            {list.length > visibleList.length ? (
              <Pressable
                style={f.moreBtn}
                onPress={() => setVisibleLimit(v => v + FOLDER_PAGE_SIZE)}
                testID="folder.loadMore">
                <Txt style={f.moreTx}>{`Show more (${list.length - visibleList.length} remaining)`}</Txt>
              </Pressable>
            ) : null}
          </>
        ) : (
          <View style={f.empty}>
            {sort === 'star' ? (
              <>
                <Txt style={f.emptyB}>No starred notes</Txt>
                <Txt style={f.emptyP}>Tap the star on a note to keep it here.</Txt>
              </>
            ) : (
              <>
                <Txt style={f.emptyB}>No notes yet</Txt>
                <Txt style={f.emptyP}>Type, scan or upload your first note.</Txt>
                <View style={f.ctaRow}>
                  <Pressable style={[f.cta, { backgroundColor: F[1] }]} onPress={() => act('ntNew', F[0])} testID="folder.empty.new">
                    <Icon name="plus" size={15} color="#FFFFFF" />
                    <Txt style={f.ctaTx}>New note</Txt>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

const f = StyleSheet.create({
  page: { paddingTop: 4, paddingHorizontal: 20, paddingBottom: 40 },
  plus: { backgroundColor: '#14161C', borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  sort: { flexGrow: 0, marginHorizontal: -20, marginBottom: 14 },
  sortC: { gap: 8, paddingHorizontal: 20, paddingBottom: 2 },
  sb: { height: 34, paddingHorizontal: 16, borderRadius: 999, backgroundColor: '#FFFFFF', boxShadow: '0px 0px 0px 1px #E1E8F0', justifyContent: 'center' },
  sbOn: { backgroundColor: '#14161C', boxShadow: 'none' },
  sbTx: { ...font('sans', 600), fontSize: 13, lineHeight: 18.85, color: '#3A404B', textAlign: 'center' },
  sbTxOn: { color: '#FFFFFF' },
  delFolderTx: { color: '#B42318' },
  bulkBar: {
    marginBottom: 14,
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    boxShadow: '0px 0px 0px 1px #E1E8F0',
    gap: 10,
  },
  bulkTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bulkCount: { ...font('sans', 700), fontSize: 13, color: '#14161C' },
  bulkLink: { ...font('sans', 700), fontSize: 12.5, color: '#2F8A4A' },
  bulkBtns: { flexDirection: 'row', gap: 8 },
  bulkBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#F6F8FB',
    boxShadow: '0px 0px 0px 1px #E1E8F0',
  },
  bulkBtnDanger: { backgroundColor: '#FEF3F2', boxShadow: '0px 0px 0px 1px #FECDCA' },
  bulkBtnOff: { opacity: 0.45 },
  bulkBtnTx: { ...font('sans', 700), fontSize: 12.5, color: '#3A404B' },
  bulkBtnDangerTx: { ...font('sans', 700), fontSize: 12.5, color: '#B42318' },
  moveScroll: { flexGrow: 0 },
  moveC: { gap: 8, paddingVertical: 2 },
  moveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    boxShadow: 'inset 0px 0px 0px 1px #E1E8F0',
  },
  moveDot: { width: 8, height: 8, borderRadius: 4 },
  moveChipTx: { ...font('sans', 600), fontSize: 12, color: '#3A404B' },
  confirmBar: {
    marginBottom: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#FEF3F2',
    boxShadow: 'inset 0px 0px 0px 1px #FECDCA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  confirmTx: { flex: 1, ...font('sans', 600), fontSize: 12.5, color: '#912018' },
  confirmActs: { flexDirection: 'row', gap: 6 },
  confirmCancel: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#FFFFFF' },
  confirmCancelTx: { ...font('sans', 600), fontSize: 12, color: '#3A404B' },
  confirmDel: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#D92D20' },
  confirmDelTx: { ...font('sans', 700), fontSize: 12, color: '#FFFFFF' },
  bulkCardWrap: { borderRadius: 22, padding: 2, backgroundColor: 'transparent' },
  bulkCardSelected: { backgroundColor: '#D4EEDD' },
  bulkCheckRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6 },
  bulkCheck: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: '#9AA3AF',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bulkCheckOn: { borderColor: '#1FA463', backgroundColor: '#1FA463' },
  bulkCheckTx: { ...font('sans', 600), fontSize: 11.5, color: '#3A404B' },
  list: { gap: 12 },
  empty: { paddingVertical: 28, paddingHorizontal: 18, borderRadius: 16, backgroundColor: '#FFFFFF', boxShadow: '0px 0px 0px 1px #E8ECF2' },
  emptyB: { ...font('sans', 700), fontSize: 15, lineHeight: 21.75, color: '#14161C', textAlign: 'center' },
  emptyP: { fontSize: 13, lineHeight: 18.85, color: '#7A8494', marginTop: 4, textAlign: 'center' },
  ctaRow: { flexDirection: 'row', justifyContent: 'center' },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, height: 38, paddingHorizontal: 16, borderRadius: 12 },
  ctaTx: { ...font('sans', 700), fontSize: 13, lineHeight: 18.85, color: '#FFFFFF' },
  moreBtn: { alignItems: 'center', justifyContent: 'center', height: 42, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E8F0' },
  moreTx: { ...font('sans', 700), fontSize: 13, color: '#1F6B3A' },
});

const view: ViewDef = {
  useTitle: arg => arg ?? '',
  Action: FolderAction,
  Screen: FolderScreen,
};

export default view;
