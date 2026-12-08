// Source: PrepAssist.html L7974-L7984 (VIEWS.querydb)
// Source: PrepAssist.html L4340-L4375 (.qd-kb, .qd-kh, .qd-add, .qd-items, .qd-dock, .qd-ideas)
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { act } from '../../actions';
import { Icon, pageHeaderActStyle } from '../../components';
import { push, toast } from '../../navigation/nav';
import type { ViewDef } from '../../navigation/routes';
import { CREDIT_COSTS } from '../../services/credits';
import { fetchRagHistory, type RAGHistoryEntry } from '../../services/rag_history';
import { formatDateShort, getCurrentUid, isDemoHarnessMode, isLiveSession } from '../../services/session';
import { setLiveQdbOutput } from '../../services/studyHelpers';
import { getS, setS, useStore } from '../../store';
import { font, fontPx, Txt } from '../../theme';
import { Spin } from '../practice/parts/Spin';
import { TlHero } from './parts';
import { hasQueryDbAccess, registerQdInput } from './querydb/qdActions';
import { QuerydbResultCard } from './querydb/QuerydbResultCard';

const SUBJECTS = ['Polity', 'History', 'Geography', 'Economy', 'Environment', 'Science & Tech', 'Ethics'];

const DEFAULT_IDEAS = [
  'Federalism — features and challenges',
  'Basic structure doctrine in one page',
  'Inflation targeting: pros and cons',
];

const LIVE_SUGGESTED_TOPICS: Record<string, string[]> = {
  Polity: [
    'Evolution of Federalism in India',
    'Basic Structure Doctrine & Judicial Review',
    'Governor Discretionary Powers under Article 163',
    'Constitutional Status of Finance Commission',
  ],
  History: [
    'Socio-Religious Reform Movements Impact',
    'Tribal and Peasant Uprisings in 19th Century',
    'Economic Critique of British Colonialism',
    'Cabinet Mission Plan & Partition Debates',
  ],
  Economy: [
    'Monetary Policy Transmission in India',
    'Fiscal Deficit vs Primary Deficit Dynamics',
    'Direct Benefit Transfer & Subsidy Reforms',
    'Insolvency and Bankruptcy Code (IBC) Outcomes',
  ],
  Geography: [
    'El Niño & Indian Monsoon Teleconnections',
    'Western Ghats Ecologically Sensitive Zones',
    'Urban Flooding Causes & Sponge City Concept',
    'Plate Tectonics & Himalayan Seismicity',
  ],
  Environment: [
    'Kunming-Montreal Biodiversity Framework',
    'Carbon Markets & Article 6 of Paris Agreement',
    'Groundwater Depletion & CGWA Norms',
    'Wetland Conservation Rules 2017 & Ramsar',
  ],
  'Science & Tech': [
    'CRISPR-Cas9 Gene Editing in India',
    'Generative AI Ethics & DPDP Act 2023',
    'Small Modular Reactors for Clean Energy',
    'NavIC Satellite Constellation Status',
  ],
  Ethics: [
    'Emotional Intelligence in Civil Services',
    'Conflict of Interest & Probity in Governance',
    'Ethical Dilemmas in Public Administration',
    'Citizen Charters & Accountability',
  ],
};

function formatHistoryDate(ts: unknown): string {
  if (!ts) return 'Saved Extraction';
  if (typeof ts === 'number') return formatDateShort(ts);
  const obj = ts as { toMillis?: () => number; seconds?: number };
  if (typeof obj.toMillis === 'function') return formatDateShort(obj.toMillis());
  if (typeof obj.seconds === 'number') return formatDateShort(obj.seconds * 1000);
  return 'Saved Extraction';
}

function QuerydbHistoryAction(): React.JSX.Element | null {
  const liveMode = isLiveSession() && !isDemoHarnessMode();
  const drawerOpen = useStore(s => s.ragHistoryDrawerOpen);
  if (!liveMode) return null;
  return (
    <Pressable
      style={[pageHeaderActStyle, drawerOpen && s.actOn]}
      onPress={() => setS(st => ({ ragHistoryDrawerOpen: !st.ragHistoryDrawerOpen }))}
      accessibilityRole="button"
      accessibilityLabel="Query History"
      testID="querydb.historyBtn"
    >
      <Icon name="history" size={18} color={drawerOpen ? '#6C5DD3' : '#14161C'} />
    </Pressable>
  );
}

function QuerydbScreen(): React.JSX.Element {
  const qdb2 = useStore(s => s.qdb2);
  const DOCS = useStore(s => s.DOCS);
  const NOTES = useStore(s => s.NOTES);
  const me = useStore(s => s.me);
  const ragHistoryDrawerOpen = useStore(s => s.ragHistoryDrawerOpen);
  const [kbText, setKbText] = useState('');
  const [queryText, setQueryText] = useState('');
  const [historyEntries, setHistoryEntries] = useState<RAGHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const queryRef = useRef(queryText);
  queryRef.current = queryText;

  const liveMode = isLiveSession() && !isDemoHarnessMode();
  const hasAccess = !liveMode || hasQueryDbAccess(me);
  const totalSources = DOCS.length + NOTES.length + qdb2.items.length;
  const ideas = liveMode ? LIVE_SUGGESTED_TOPICS[qdb2.subj] || DEFAULT_IDEAS : DEFAULT_IDEAS;

  useEffect(() => {
    registerQdInput({
      get: () => queryRef.current,
      set: v => setQueryText(v),
    });
    return () => registerQdInput(null);
  }, []);

  useEffect(() => {
    if (!ragHistoryDrawerOpen) return;
    const uid = getCurrentUid();
    if (!liveMode || !uid) {
      setHistoryEntries([]);
      return;
    }
    let alive = true;
    setHistoryLoading(true);
    fetchRagHistory(uid)
      .then(entries => {
        if (alive) setHistoryEntries(entries);
      })
      .catch(() => {
        if (alive) setHistoryEntries([]);
      })
      .finally(() => {
        if (alive) setHistoryLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [ragHistoryDrawerOpen, liveMode, qdb2.out]);

  const handleAddKb = (): void => {
    if (!kbText.trim()) return;
    act('qdAdd', undefined, { value: kbText.trim() });
    if (hasAccess) setKbText('');
  };

  const handleSend = (): void => {
    if (qdb2.busy || !queryText.trim()) return;
    act('qdAsk', queryText.trim());
    if (hasAccess) setQueryText('');
  };

  const handleLoadHistory = (entry: RAGHistoryEntry): void => {
    const subj = entry.subject || getS().qdb2.subj || 'General Studies';
    setLiveQdbOutput({
      q: entry.query,
      subj,
      answer: entry.answer,
      ts: Date.now(),
    });
    setS(st => ({
      qdb2: {
        ...st.qdb2,
        subj,
        out: { q: entry.query, subj },
      },
      ragHistoryDrawerOpen: false,
    }));
    toast('Loaded from RAG history', 'history');
  };

  return (
    <View style={s.page} testID="view.querydb">
      <TlHero
        tc="#6C5DD3"
        icon="bolt"
        eb="Query your Database"
        title="Query your "
        em="database"
        sub="Ask any question across your uploaded PDFs, notes and verified references to write UPSC-ready study notes."
        stats={[
          [totalSources, 'sources'],
          [String(CREDIT_COSTS.queryDb), 'credits / answer'],
          [me.credits, 'you have'],
        ]}
      />

      {ragHistoryDrawerOpen ? (
        <View style={s.histDrawer} testID="querydb.historyDrawer">
          <View style={s.histHead}>
            <View style={s.histTitleRow}>
              <Icon name="history" size={16} color="#6C5DD3" />
              <Txt style={s.histTitle}>Recent Extractions</Txt>
            </View>
            <Pressable
              style={s.histClose}
              onPress={() => setS({ ragHistoryDrawerOpen: false })}
              testID="querydb.historyClose"
            >
              <Icon name="close" size={14} color="#4A505B" />
            </Pressable>
          </View>
          {historyLoading ? (
            <View style={s.histBusy}>
              <View style={s.histSpinPill}>
                <Spin />
              </View>
              <Txt style={s.histBusyTx}>Loading saved extractions…</Txt>
            </View>
          ) : historyEntries.length === 0 ? (
            <Txt style={s.histEmpty} testID="querydb.historyEmpty">
              No saved global extractions yet. Your per-document Vault chats stay scoped to each document.
            </Txt>
          ) : (
            <View style={s.histList}>
              {historyEntries.slice(0, 12).map((entry, idx) => (
                <Pressable
                  key={entry.id || idx}
                  style={s.histRow}
                  onPress={() => handleLoadHistory(entry)}
                  testID={`querydb.historyItem.${idx}`}
                >
                  <View style={s.flex1}>
                    <Txt style={s.histQuery} numberOfLines={2}>
                      {entry.query}
                    </Txt>
                    <Txt style={s.histMeta}>
                      {`${entry.subject || 'General'} · ${formatHistoryDate(entry.createdAt)}`}
                    </Txt>
                  </View>
                  <Icon name="chev" size={16} color="#6C5DD3" />
                </Pressable>
              ))}
            </View>
          )}
        </View>
      ) : null}

      {liveMode && !hasAccess ? (
        <View style={s.lockCard} testID="querydb.locked">
          <View style={s.lockIcon}>
            <Icon name="lock" size={18} color="#B86E00" />
          </View>
          <View style={s.flex1}>
            <Txt style={s.lockTitle}>Database Query Engine Locked</Txt>
            <Txt style={s.lockDesc}>
              Free and Starter accounts do not include Query Database access. Upgrade to Pro or Ultimate to synthesise notes across your vault.
            </Txt>
            <Pressable
              style={s.lockBtn}
              onPress={() => push('upgrade', 'topup')}
              testID="querydb.unlock"
            >
              <Icon name="bolt" size={14} color="#FFFFFF" />
              <Txt style={s.lockBtnTx}>Unlock with Pro or Ultimate</Txt>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={s.subjHeadRow}>
        <Txt style={s.kLbl}>SUBJECT CONTEXT</Txt>
        {liveMode ? (
          <Pressable
            style={[s.histChip, ragHistoryDrawerOpen && s.histChipOn]}
            onPress={() => setS(st => ({ ragHistoryDrawerOpen: !st.ragHistoryDrawerOpen }))}
            testID="querydb.historyToggle"
          >
            <Icon name="history" size={12} color="#6C5DD3" />
            <Txt style={s.histChipTx}>History</Txt>
          </Pressable>
        ) : null}
      </View>

      <View style={s.chRow}>
        {SUBJECTS.map(sub => {
          const isOn = qdb2.subj === sub;
          return (
            <Pressable
              key={sub}
              style={[s.chip, isOn && s.chipOn]}
              onPress={() => setS(st => ({ qdb2: { ...st.qdb2, subj: sub } }))}
              testID={`querydb.subj.${sub}`}
            >
              <Txt style={[s.chipTx, isOn && s.chipTxOn]}>{sub}</Txt>
            </Pressable>
          );
        })}
      </View>

      <View style={s.kbCard}>
        <View style={s.kbHead}>
          <Icon name="plus" size={16} color="#6C5DD3" />
          <Txt style={s.kbB}>Add custom knowledge</Txt>
          <View style={[s.kbEm, qdb2.items.length > 0 && s.kbEmOn]}>
            <Txt style={[s.kbEmTx, qdb2.items.length > 0 && s.kbEmTxOn]}>
              {qdb2.items.length ? 'Knowledge base active' : 'Optional'}
            </Txt>
          </View>
        </View>

        <TextInput
          style={s.kbArea}
          allowFontScaling={false}
          placeholder="Paste an article, your notes or research text to include it…"
          placeholderTextColor="#98A1AD"
          multiline
          numberOfLines={3}
          value={kbText}
          onChangeText={setKbText}
          testID="querydb.kbInput"
        />

        <Pressable style={s.addBtn} onPress={handleAddKb} testID="querydb.kbAdd">
          <Icon name="plus" size={14} color="#6C5DD3" />
          <Txt style={s.addBtnTx}>Add to knowledge base</Txt>
        </Pressable>

        {qdb2.items.length ? (
          <View style={s.itemsList}>
            {qdb2.items.map((t, i) => (
              <View key={i} style={s.kbItemRow}>
                <Icon name="doc" size={14} color="#6C5DD3" />
                <Txt style={s.kbItemTx} numberOfLines={2}>{t}</Txt>
                <Pressable
                  onPress={() => act('qdRm', String(i))}
                  testID={`querydb.kbRm.${i}`}
                >
                  <Icon name="close" size={14} color="#7A8494" />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {liveMode && totalSources === 0 && !qdb2.out && !qdb2.busy ? (
        <View style={s.emptyCard} testID="querydb.empty">
          <Icon name="db" size={18} color="#6C5DD3" />
          <View style={s.flex1}>
            <Txt style={s.emptyTitle}>No vault sources indexed yet</Txt>
            <Txt style={s.emptySub}>
              Paste custom knowledge above or upload PDFs to Cloud Vault — or query Core UPSC AI directly below.
            </Txt>
          </View>
        </View>
      ) : null}

      <QuerydbResultCard />

      <View style={s.ideasBox}>
        <Txt style={s.ideasH}>TRY ASKING</Txt>
        {ideas.map((item, idx) => (
          <Pressable
            key={idx}
            style={s.ideaBtn}
            onPress={() => act('qdAsk', item)}
            testID={`querydb.idea.${idx}`}
          >
            <Icon name="spark" size={16} color="#6C5DD3" />
            <Txt style={s.ideaTx}>{item}</Txt>
          </Pressable>
        ))}
      </View>

      <View style={s.dock}>
        <View style={s.inputRow}>
          <TextInput
            style={s.dockInput}
            allowFontScaling={false}
            placeholder="Ask AI to write notes, e.g. Federalism…"
            placeholderTextColor="#98A1AD"
            value={queryText}
            onChangeText={setQueryText}
            onSubmitEditing={handleSend}
            testID="querydb.dockInput"
          />
          <Pressable
            style={[s.sendBtn, qdb2.busy && s.sendBtnBusy]}
            disabled={qdb2.busy}
            onPress={handleSend}
            testID="querydb.send"
          >
            {qdb2.busy ? <Spin /> : <Icon name="send" size={16} color="#FFFFFF" />}
          </Pressable>
        </View>
        <Txt style={s.dockSm}>
          {'Uses '}
          <Txt style={s.bold}>{`${CREDIT_COSTS.queryDb} AI credits`}</Txt>
          {' per generation'}
        </Txt>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 48 },
  flex1: { flex: 1 },
  actOn: { backgroundColor: '#EEEAFF' },
  subjHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 8 },
  kLbl: { ...font('sans', 800), fontSize: 10.5, letterSpacing: 1.4, color: '#8A93A0', textTransform: 'uppercase' },
  histChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#E5E1FA',
  },
  histChipOn: { backgroundColor: '#EEEAFF', borderColor: '#6C5DD3' },
  histChipTx: { ...font('sans', 700), fontSize: 11.5, color: '#6C5DD3' },
  histDrawer: {
    padding: 14,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E1FA',
    marginBottom: 4,
  },
  histHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  histTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  histTitle: { ...font('sans', 700), fontSize: 14, color: '#14161C' },
  histClose: { width: 28, height: 28, borderRadius: 8, backgroundColor: '#F4F6F9', alignItems: 'center', justifyContent: 'center' },
  histBusy: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  histSpinPill: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#6C5DD3', alignItems: 'center', justifyContent: 'center' },
  histBusyTx: { fontSize: 12.5, color: '#5A6270' },
  histEmpty: { fontSize: 12.5, lineHeight: 18, color: '#7A8494', paddingVertical: 4 },
  histList: { gap: 8 },
  histRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E8ECF2',
  },
  histQuery: { ...font('sans', 600), fontSize: 13, lineHeight: 18, color: '#14161C' },
  histMeta: { fontSize: 11, color: '#7A8494', marginTop: 2 },
  lockCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: 18,
    backgroundColor: '#FFF8EB',
    borderWidth: 1,
    borderColor: '#F5E4C4',
    marginBottom: 4,
  },
  lockIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#FEF0D4', alignItems: 'center', justifyContent: 'center' },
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
    backgroundColor: '#6C5DD3',
    alignSelf: 'flex-start',
  },
  lockBtnTx: { ...font('sans', 700), fontSize: 12.5, color: '#FFFFFF' },
  chRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 9, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E8ECF2' },
  chipOn: { backgroundColor: '#EEEAFF', borderColor: '#6C5DD3' },
  chipTx: { ...font('sans', 600), fontSize: 12.5, color: '#4A505B' },
  chipTxOn: { color: '#6C5DD3' },
  kbCard: { padding: 14, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1', marginTop: 14 },
  kbHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  kbB: { ...font('sans', 700), fontSize: 13.5, color: '#14161C', flex: 1 },
  kbEm: { paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, backgroundColor: '#F1F4F8' },
  kbEmOn: { backgroundColor: '#EEEAFF' },
  kbEmTx: { ...font('sans', 700), fontSize: 11, color: '#7A8494' },
  kbEmTxOn: { color: '#6C5DD3' },
  kbArea: { height: 72, borderRadius: 12, borderWidth: 1, borderColor: '#E3E7ED', padding: 10, marginTop: 10, fontSize: fontPx(13), textAlignVertical: 'top', color: '#14161C' },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 38, borderRadius: 10, backgroundColor: '#F5F3FF', marginTop: 8 },
  addBtnTx: { ...font('sans', 700), fontSize: 12.5, color: '#6C5DD3' },
  itemsList: { gap: 6, marginTop: 10 },
  kbItemRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, borderRadius: 8, backgroundColor: '#F8FAFC' },
  kbItemTx: { flex: 1, fontSize: 12, color: '#3A404B' },
  emptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E6EBF1',
  },
  emptyTitle: { ...font('sans', 700), fontSize: 13, color: '#14161C' },
  emptySub: { fontSize: 12, lineHeight: 17, color: '#7A8494', marginTop: 2 },
  ideasBox: { marginTop: 18 },
  ideasH: { ...font('sans', 800), fontSize: 10.5, letterSpacing: 1.4, color: '#8A93A0', marginBottom: 8 },
  ideaBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1', marginBottom: 8 },
  ideaTx: { fontSize: 13.5, color: '#25272D', flex: 1 },
  dock: { marginTop: 14, padding: 12, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBF1' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dockInput: { flex: 1, height: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: '#F4F6F9', fontSize: fontPx(13.5), color: '#14161C' },
  sendBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#6C5DD3', alignItems: 'center', justifyContent: 'center' },
  sendBtnBusy: { opacity: 0.8 },
  dockSm: { fontSize: 11.5, color: '#7A8494', marginTop: 8, textAlign: 'center' },
  bold: { ...font('sans', 700), color: '#14161C' },
});

const view: ViewDef = {
  useTitle: () => 'Query your Database',
  Action: QuerydbHistoryAction,
  Screen: QuerydbScreen,
};

export default view;
