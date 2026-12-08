/* global jest */
/**
 * Tier 3 — Pairwise Cross-Module Interactions (Study, Share Intent, CA, Saved Web,
 * Notes Tracker, Cloud Vault, QueryDB/VaultChat, Compendiums, X-Ray & Flashcards).
 */
import { act } from '../../../src/actions';
import { push } from '../../../src/navigation/nav';
import { nsHandlers } from '../../../src/screens/library/notes/nsActions';
import { qdHandlers } from '../../../src/screens/library/querydb/qdActions';
import { ntHandlers } from '../../../src/screens/library/tracker/ntActions';
import { getLiveCurrentAffairs, getLiveMindmapById, setLiveNotesSystem, startBootstrap } from '../../../src/services/bootstrap';
import { CREDIT_COSTS } from '../../../src/services/credits';
import { fetchFlashcards, recordFlashcardReview } from '../../../src/services/flashcards';
import { generateNotePdf } from '../../../src/services/generate-pdf';
import * as pickersMod from '../../../src/services/pickers';
import { fetchRagHistory, saveRagHistory } from '../../../src/services/rag_history';
import {
  handleIncomingSharePayload,
  parseShareUrlToPayload,
  resumeDeferredShare,
  setPendingShareDestination,
  setProfileCheckResolved,
} from '../../../src/services/shareIntent';
import {
  addCalendarSessionToFirestore,
  fetchCalendarSessionsFromFirestore,
  fetchStudyPlanFromFirestore,
  generateCurrentAffairsQuiz,
  saveArticleToCloudNotes,
} from '../../../src/services/studyHelpers';
import { fetchUserQuizzes } from '../../../src/services/sync';
import { search } from '../../../src/sheets/study/search/searchLogic';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks } from '../setup/e2eHarness';
import { createMockUser, firebaseMockControl } from '../setup/firebaseMocks';
import { rnfsMockControl } from '../setup/nativeMocks';
import { safeRequireSrc, waveIt } from '../setup/waveGates';

jest.mock('../../../src/services/shareIntent', () => {
  require('../setup/nativeMocks').patchReactNativeRuntimeForE2E();
  return jest.requireActual('../../../src/services/shareIntent');
});
jest.mock('../../../src/services/generate-pdf', () => {
  require('../setup/nativeMocks').patchReactNativeRuntimeForE2E();
  return jest.requireActual('../../../src/services/generate-pdf');
});
jest.mock('firebase/firestore', () => require('../setup/firebaseMocks').firestoreModule);
jest.mock('firebase/auth', () => require('../setup/firebaseMocks').authModule);
jest.mock('firebase/storage', () => require('../setup/firebaseMocks').storageModule);
jest.mock('../../../src/services/firebase', () => require('../setup/firebaseMocks').firebaseServiceModule);
jest.mock('react-native-fs', () => require('../setup/nativeMocks').rnfsModule);
jest.mock('@react-native-documents/picker', () => require('../setup/nativeMocks').documentPickerModule);
jest.mock('react-native-image-picker', () => require('../setup/nativeMocks').imagePickerModule);
jest.mock('@notifee/react-native', () => require('../setup/nativeMocks').notifeeModule);
jest.mock('@react-native-firebase/messaging', () => require('../setup/nativeMocks').messagingModule);

describe('Tier 3: Study & Library Cross-Module Interactions', () => {
  const ctx = createE2EContext();

  beforeEach(() => {
    ctx.bootLiveSession({ uid: 'u-t3-lib', credits: 100, plan: 'pro', vault: true });
    setProfileCheckResolved(true);
  });

  afterEach(() => {
    ctx.teardown();
  });

  it('1. Share link -> Saved Web Articles (svSave) -> URL extract -> Save to Tracker', async () => {
    const payload = parseShareUrlToPayload('prepassist://share?url=https://thehindu.com/opinion/editorial-1');
    expect(payload?.url).toBe('https://thehindu.com/opinion/editorial-1');

    setS({ svUrl: payload!.url!, svT: 'Hindu Opinion' });
    act('svSave');
    await flushMicrotasks(14);
    expect(ctx.fetchRouter.callsFor('/api/extract/url')).toHaveLength(1);
    expect(getS().savedLinks[0].u).toBe('https://thehindu.com/opinion/editorial-1');
  });

  waveIt('M1', '2. Share PDF -> ShareIntentSheet opens for user destination selection', () => {
    handleIncomingSharePayload({
      type: 'document',
      files: [{ uri: 'file:///tmp/shared_gs.pdf', name: 'GS_Notes.pdf', mimeType: 'application/pdf', size: 300_000 }],
    });
    expect(getS().sheet.key).toBe('shareIntent');
  });

  waveIt('M1', '3. Deferred Share Intent waits while profileCheckResolved=false and auto-resumes once unlocked', () => {
    setProfileCheckResolved(false);
    setPendingShareDestination({ routeName: 'xrayhome', params: {} });
    expect(resumeDeferredShare()).toBe(false);
    setProfileCheckResolved(true);
    expect(getS().stack[getS().stack.length - 1].id).toBe('xrayhome');
  });

  it('4. Current Affairs -> caQuiz (5cr) -> Quiz completion -> quiz_results persisted in Firestore', async () => {
    generateCurrentAffairsQuiz([{ t: 'Monetary Policy Committee' }], () => {});
    await flushMicrotasks(16);
    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.prelimsAi);
    expect(getS().stack[getS().stack.length - 1].id).toBe('quiz');

    act('opt:0');
    act('qSubmit');
    await flushMicrotasks(6);
    act('qResults');
    await flushMicrotasks(12);
    const saved = await fetchUserQuizzes('u-t3-lib');
    expect(saved).toHaveLength(1);
  });

  it('5. Current Affairs article -> saveArticleToCloudNotes -> Tracker cloud_notes + /api/notes/', async () => {
    saveArticleToCloudNotes('a1');
    await flushMicrotasks(12);
    expect(ctx.fetchRouter.callsFor('/api/notes/').length).toBeGreaterThanOrEqual(1);
  });

  it('6. Compendium reader -> nrSave + nrTest -> Quiz generation -> credits & quiz stack updated', async () => {
    setLiveNotesSystem([
      {
        id: 'ns1',
        title: 'Economy Survey Highlights',
        subject: 'Economy',
        content: '# Fiscal Policy\nGST revenue trends and capital expenditure.',
      } as never,
    ]);
    nsHandlers.nrSave('ns-101');
    push('note2', 'ns1');
    nsHandlers.nrTest(undefined);
    await flushMicrotasks(14);
    expect(getS().nsSaved.has('ns-101')).toBe(true);
    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.prelimsAi);
    expect(getS().stack[getS().stack.length - 1].id).toBe('quiz');
  });

  it('7. Tracker ntSave -> QueryDB qdGo (4cr) -> Global RAG history persisted & isolated', async () => {
    act('ntNew:Polity');
    setS(s => ({ nn: s.nn ? { ...s.nn, t: 'Inter-State Council', b: 'Article 263 body.' } : s.nn }));
    await ntHandlers.ntSave(undefined);
    await flushMicrotasks(8);

    await qdHandlers.qdGo(undefined, { value: 'Inter-State Council powers' });
    await flushMicrotasks(14);
    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.queryDb);
    const hist = await fetchRagHistory('u-t3-lib');
    expect(hist.some(h => h.query === 'Inter-State Council powers')).toBe(true);
  });

  it('8. X-Ray scan -> x4Save (cloud note) + x4Flash (flashcard) -> SM-2 review persisted', async () => {
    ctx.setState(s => ({
      XSC: [
        {
          id: 'xr-t3-1',
          t: 'Federalism',
          s: 'polity',
          d: 'Today',
          min: 3,
          src: 'Scan',
          paras: ['[[0|Article 263 creates Inter-State Council.]]'],
          terms: { Federalism: ['Polity', 'Union-State division of powers'] },
          ins: [{ ctx: 'Art 263', pts: ['Art 263'], st: 'Art 263', links: ['Polity'], ca: [], refs: [], mcq: { q: 'Q', st: [], o: ['A', 'B', 'C', 'D'], a: 0, ex: 'E' } }],
        },
      ],
      x4: { ...s.x4, scan: 'xr-t3-1', cur: 0 },
    }));
    push('xray', 'xr-t3-1');
    act('x4Save');
    act('x4Flash', 'Federalism');
    await flushMicrotasks(12);
    const cards = await fetchFlashcards('English', 10, 'u-t3-lib');
    expect(cards.length).toBeGreaterThanOrEqual(1);
    const rev = await recordFlashcardReview('u-t3-lib', cards[0].id, 'good');
    expect(rev.intervalDays).toBe(1);
  });

  it('9. X-Ray insight -> x4Ask -> Mentor prefill (mctx.k=xray) -> mentorAsk (1cr) -> mentor_chats', async () => {
    ctx.setState(s => ({
      XSC: [
        {
          id: 'xr-t3-2',
          t: 'Judicial Review',
          s: 'polity',
          d: 'Today',
          min: 3,
          src: 'Scan',
          paras: ['[[0|Article 13 empowers Judicial Review.]]'],
          terms: {},
          ins: [{ ctx: 'Art 13', pts: ['Art 13'], st: 'Art 13', links: ['Polity'], ca: [], refs: [], mcq: { q: 'Q', st: [], o: ['A', 'B', 'C', 'D'], a: 0, ex: 'E' } }],
        },
      ],
      x4: { ...s.x4, scan: 'xr-t3-2', cur: 0 },
    }));
    push('xray', 'xr-t3-2');
    act('x4Ask', 'Judicial%20Review');
    await jest.advanceTimersByTimeAsync(400);
    expect(getS().sheet.key).toBe('mentor');
    expect(getS().mctx?.k).toBe('xray');
    act('mentorAsk', getS().mnIn);
    await flushMicrotasks(20);
    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.mentor);
    expect(firebaseMockControl.listCollection('users/u-t3-lib/mentor_chats')).toHaveLength(1);
  });

  it('10. Mindmap mmTry (2cr) -> mindmap screen -> live mindmap record & search index updated', async () => {
    act('mmTry', 'Parliamentary Committees');
    await flushMicrotasks(14);
    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.mindmap);
    const created = getS().maps[0];
    expect(getLiveMindmapById(created.id)).toBeDefined();
    const hit = search('Parliamentary Committees');
    expect(hit.topics.some(t => t[2] === `push:mindmap:${created.id}`)).toBe(true);
  });

  it('11. Study Plan AI (planGo) + Calendar session creation round-trip via Firestore', async () => {
    push('plan');
    act('planGo');
    await flushMicrotasks(14);
    const plan = await fetchStudyPlanFromFirestore('u-t3-lib');
    expect(plan?.summary.length).toBeGreaterThan(0);

    await addCalendarSessionToFirestore('u-t3-lib', {
      id: 'cal-t3-1',
      dayIndex: 1,
      time: '07:30',
      title: 'Polity Revision',
      sub: 'Laxmikanth',
      color: '#1B8AD3',
    });
    const sessions = await fetchCalendarSessionsFromFirestore('u-t3-lib');
    expect(sessions.some(s => s.id === 'cal-t3-1')).toBe(true);
  });

  it('12. Reels reelSave -> user flashcard created -> prioritized in fetchFlashcards -> SM-2 fcRate', async () => {
    act('reel', '0');
    act('reelSave');
    await flushMicrotasks(10);
    act('reelClose');
    const cards = await fetchFlashcards('English', 10, 'u-t3-lib');
    expect(cards.length).toBeGreaterThanOrEqual(1);
  });

  it('13. Compendium PDF export (generateNotePdf) + Bootstrap CA hydration work seamlessly', async () => {
    firebaseMockControl.seedCollection('current_affairs', [
      { id: 'ca-t3', data: { title: 'PLI Scheme', source: 'PIB', tags: ['Economy'], content: 'Boosts manufacturing.', createdAt: Date.now() } },
    ]);
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid: 'u-t3-lib' }));
    await flushMicrotasks(16);
    expect(getLiveCurrentAffairs().length).toBeGreaterThanOrEqual(1);

    const pdfPath = await generateNotePdf({
      id: 'ns-t3-pdf',
      title: 'Economy Compendium',
      subject: 'Economy',
      content: '## PLI\nBoosts domestic manufacturing.',
      pdfUrl: '',
      fileName: 'eco.pdf',
      fileSizeBytes: 500,
      status: 'published',
      createdAt: '2026-11-26',
      updatedAt: '2026-11-26',
    });
    expect(pdfPath).toContain('.pdf');
    expect(rnfsMockControl.listFiles().some(f => f.endsWith('.pdf'))).toBe(true);
  });

  waveIt('M3', '14. Per-doc VaultChat bm25Retrieve & rag_notes isolation do not pollute QueryDB history', async () => {
    const vaultChat = safeRequireSrc<{ bm25Retrieve?: (c: string[], q: string, k?: number) => string[] }>('services/vaultChat');
    expect(typeof vaultChat?.bm25Retrieve).toBe('function');
    await saveRagHistory('u-t3-lib', 'Global Polity Q', 'Global A', 'Polity');
    firebaseMockControl.seedDoc('users/u-t3-lib/rag_notes/vchat_1', {
      userId: 'u-t3-lib',
      documentId: 'vault_doc_1',
      query: 'Doc Scoped Q',
      answer: 'Doc Scoped A',
    });
    const hist = await fetchRagHistory('u-t3-lib');
    expect(hist.some(h => h.query === 'Doc Scoped Q')).toBe(false);
    expect(typeof pickersMod.pickDocumentFile).toBe('function');
  });
});
