// Query your Database handlers: A.qdSubj … A.qdGo (PrepAssist.html L8200-L8206).
// `qdb` / `qdbAsk` (L7029) belong to the first querydb view (L6563-L6564), which VIEWS.querydb (L7974) replaces: dead, not ported.
// The HTML reads #qdKb / #qdIn from the DOM; here the screen hands the value over as `el` ({ value }), and
// A.qdAsk writes the dock input through the registered input (the HTML sets `$('#qdIn').value`).
import type { HandlerMap } from '../../../actions/types';
import { MONS } from '../../../data';
import { today } from '../../../env/clock';
import { openSheet, push, toast } from '../../../navigation/nav';
import { langchainRAGAPI, notesGenerateAPI, notesSeedAPI } from '../../../services/api';
import { getLiveCloudNotesMap } from '../../../services/bootstrap';
import { CREDIT_COSTS, deductCredit, refundCredit } from '../../../services/credits';
import { getMarkdownContent } from '../../../services/normalize-content';
import { deleteCustomKnowledge, fetchCustomKnowledge, saveCustomKnowledge, saveRagHistory } from '../../../services/rag_history';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../../services/session';
import { setLiveQdbOutput } from '../../../services/studyHelpers';
import { bm25Retrieve } from '../../../services/vaultChat';
import { getS, setS } from '../../../store';
import type { Me } from '../../../store/slices/account';

const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const fmtShort = (d: Date): string => d.getDate() + ' ' + MONS[d.getMonth()];

interface QdInput {
  get(): string;
  set(v: string): void;
}
let input: QdInput | null = null;
/** The dock's input (#qdIn) registers itself while mounted. */
export function registerQdInput(i: QdInput | null): void {
  input = i;
}

const setQ = (p: Partial<ReturnType<typeof getS>['qdb2']>): void => setS(s => ({ qdb2: { ...s.qdb2, ...p } }));

const kbIdCache = new Map<string, string>();
let lastSourcesQuery = '';
let lastSourcesList: string[] = [];

/** Returns matched Cloud Vault source titles for the active QueryDB result. */
export function getLastQdbSources(queryTitle?: string): string[] {
  if (!queryTitle || queryTitle !== lastSourcesQuery) return [];
  return lastSourcesList;
}

/**
 * Tier entitlement check matching Mobile_App/screens/rag-notes.tsx:154-159:
 * allows Pro, Ultimate, rawTier === 'premium', Cloud Vault, or unlimited storage; blocks Free & Starter.
 */
export function hasQueryDbAccess(me: Pick<Me, 'plan' | 'rawTier' | 'vault' | 'isUnlimitedStorage'>): boolean {
  const raw = (me.rawTier || '').toLowerCase();
  return (
    me.plan === 'pro' ||
    me.plan === 'ultimate' ||
    raw === 'premium' ||
    Boolean(me.vault) ||
    Boolean(me.isUnlimitedStorage)
  );
}

export const qdHandlers: HandlerMap = {
  qdSubj: s => setQ({ subj: s ?? '' }),
  qdAdd: (_a, el) => {
    const v = (((el as { value?: string } | undefined)?.value) ?? '').trim();
    if (v.length < 12) {
      toast('Paste a little more text first', 'x');
      return;
    }
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid && !hasQueryDbAccess(getS().me)) {
      toast('Query Database is locked for Free/Starter accounts. Upgrade to Pro or Ultimate.', 'lock');
      push('upgrade', 'topup');
      return;
    }
    setQ({ items: [...getS().qdb2.items, v.length > 120 ? v.slice(0, 118) + '…' : v] });
    toast('Added to your knowledge base', 'check');
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      saveCustomKnowledge(uid, v, 'Custom Context')
        .then(docId => {
          if (docId) kbIdCache.set(v, docId);
        })
        .catch(() => {});
      notesSeedAPI(v, 'Query Database Custom Context').catch(() => {});
    }
  },
  qdRm: i => {
    const idx = Number(i);
    const itemText = getS().qdb2.items[idx];
    setQ({ items: getS().qdb2.items.filter((_, k) => k !== idx) });
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid && itemText) {
      const cachedId = kbIdCache.get(itemText);
      if (cachedId) {
        deleteCustomKnowledge(uid, cachedId).catch(() => {});
      } else {
        fetchCustomKnowledge(uid)
          .then(list => {
            const match = list.find(it => it.text === itemText || it.text.startsWith(itemText.slice(0, 50)));
            if (match?.id) deleteCustomKnowledge(uid, match.id).catch(() => {});
          })
          .catch(() => {});
      }
    }
  },
  qdAsk: q => {
    input?.set(q ?? '');
    qdHandlers.qdGo(undefined, { value: q ?? '' });
  },
  qdGo: async (_a, el) => {
    const q = ((el as { value?: string } | undefined)?.value ?? input?.get() ?? '').trim();
    if (!q) {
      toast('Type a topic to generate notes on', 'x');
      return;
    }
    if (getS().qdb2.busy) return;
    const uid = getCurrentUid();
    if (!isLiveSession() || isDemoHarnessMode() || !uid) {
      const me = getS().me;
      if (me.credits < 4) {
        openSheet('lowCredits');
        return;
      }
      setS(s => ({ me: { ...s.me, credits: s.me.credits - 4, ledger: [{ t: 'Query your Database · ' + q.slice(0, 24), d: fmtShort(today()), v: -4 }, ...s.me.ledger] } }));
      // `$('#qdOut').innerHTML = <div class="qd-wait">…`: kept in S.qdb2.busy (seeded, unused by the HTML) until refreshTop
      setQ({ busy: true });
      await wait(1300);
      setQ({ out: { q, subj: getS().qdb2.subj }, busy: false });
      return;
    }

    if (!hasQueryDbAccess(getS().me)) {
      toast('Query Database is locked for Free/Starter accounts. Upgrade to Pro or Ultimate.', 'lock');
      push('upgrade', 'topup');
      return;
    }

    let charged = false;
    setQ({ busy: true });
    const subj = getS().qdb2.subj || 'General Studies';
    try {
      await deductCredit(uid, CREDIT_COSTS.queryDb, `Query DB · ${q.slice(0, 24)}`);
      charged = true;

      const vaultNotes = Object.values(getLiveCloudNotesMap()).filter(
        n => !n.content?.includes('AI Extraction Offline'),
      );
      const chunks = vaultNotes.map(n => `${n.title}\n${n.content || ''}`);
      const bestChunks = bm25Retrieve(chunks, q, 4);
      const matchedSources = vaultNotes
        .filter(n => bestChunks.includes(`${n.title}\n${n.content || ''}`))
        .map(n => n.title)
        .filter(Boolean);

      let answer = '';
      try {
        const gen = await notesGenerateAPI(q, subj, 5);
        answer = gen.text;
      } catch {
        const rag = await langchainRAGAPI(q, subj, 5);
        answer = getMarkdownContent(rag.answer || rag.result || '');
      }
      answer = answer.replace(/^```[a-z]*\n/i, '').replace(/\n```$/, '').trim();
      if (!answer) throw new Error('No relevant notes generated from your database.');

      await saveRagHistory(uid, q, answer, subj, 'global-rag').catch(() => {});
      lastSourcesQuery = q;
      lastSourcesList = matchedSources;
      setLiveQdbOutput({ q, subj, answer, ts: Date.now() });
      setQ({ out: { q, subj }, busy: false });
      toast('Notes synthesised from your vault', 'spark');
    } catch (err) {
      setQ({ busy: false });
      if (charged) {
        await refundCredit(uid, CREDIT_COSTS.queryDb, 'Query DB generation failed').catch(() => {});
      }
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
      else toast(toFriendlyError(err, 'Could not query your database.'), 'x');
    }
  },
};
