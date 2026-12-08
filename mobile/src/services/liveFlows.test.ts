import { act } from '../actions';
import { setClockOverride } from '../env/clock';
import { __resetNavTimers, closeAllPages, go } from '../navigation/nav';
import { getS, resetStore, setS } from '../store';
import { CREDIT_COSTS } from './credits';
import {
  setActiveEvaluation,
  setLiveCurrentAffairs,
  setLiveFlashDeck,
  setLiveReels,
  teardownUserListeners,
} from './bootstrap';
import { ARTICLES } from '../data/current';
import { REELS } from '../data/home';
import {
  clearActiveQuizQuestions,
  clearMainsPageFiles,
  getActiveQuizMeta,
  getActiveQuizQuestions,
  setEngineConfig,
} from './quizHelpers';
import { setDemoHarnessOverride, setSessionUid } from './session';
import {
  clearOfflineAppCache,
  persistPreferenceValue,
  requestUserDataExport,
} from './accountHelpers';
import {
  computeLiveWeekBars,
  computeMindmapNodes,
  createArticleFlashcards,
  generateCurrentAffairsQuiz,
  getLiveQdbOutput,
  markdownToMentorHtml,
  markArticleDoneLive,
  saveArticleToCloudNotes,
  setLiveQdbOutput,
} from './studyHelpers';
import { cacheManager } from './cacheManager';
import { hasNativeModule } from './nativeAvailability';
import { safeFs } from './safeFs';
import safeStorage from './safeStorage';
import { OVERLAYS } from '../navigation/registry';
import { search } from '../sheets/study/search/searchLogic';

jest.mock('./firebase', () => ({
  auth: { currentUser: { uid: 'u-live-1', email: 'aspirant@test.in', getIdToken: jest.fn(async () => 'tok-123') } },
  db: {},
  storage: {},
}));

const mockDoc = jest.fn((...args: any[]) => ({ path: args.join('/') }));
const mockCollection = jest.fn((...args: any[]) => ({ path: args.join('/') }));
const mockSetDoc = jest.fn(async (..._args: any[]) => undefined);
const mockAddDoc = jest.fn(async (..._args: any[]) => ({ id: 'doc-new-1' }));
const mockUpdateDoc = jest.fn(async (..._args: any[]) => undefined);
const mockDeleteDoc = jest.fn(async (..._args: any[]) => undefined);
const mockGetDoc = jest.fn(async () => ({ exists: () => true, data: () => ({ credits: 50, attemptsCount: 0, bestScore: 0 }) }));
const mockGetDocs = jest.fn(async () => ({ empty: true, docs: [] }));
const mockBatchSet = jest.fn();
const mockBatchCommit = jest.fn(async () => undefined);

jest.mock('firebase/firestore', () => ({
  doc: (...args: any[]) => mockDoc(...args),
  collection: (...args: any[]) => mockCollection(...args),
  setDoc: (...args: any[]) => mockSetDoc(...args),
  addDoc: (...args: any[]) => mockAddDoc(...args),
  updateDoc: (...args: any[]) => mockUpdateDoc(...args),
  deleteDoc: (...args: any[]) => mockDeleteDoc(...args),
  getDoc: () => mockGetDoc(),
  getDocs: () => mockGetDocs(),
  increment: (n: number) => ({ __inc: n }),
  serverTimestamp: () => ({ __ts: true }),
  query: jest.fn((x: unknown) => x),
  where: jest.fn(),
  limit: jest.fn(),
  orderBy: jest.fn(),
  startAfter: jest.fn(),
  onSnapshot: jest.fn(() => jest.fn()),
  writeBatch: () => ({ set: mockBatchSet, delete: jest.fn(), commit: mockBatchCommit }),
}));

const originalFetch = global.fetch;

const flushMicrotasks = async (rounds = 6) => {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
};

describe('live production flows (practice, querydb, mentor, mindmaps, home)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    __resetNavTimers();
    closeAllPages(true);
    resetStore();
    setClockOverride('2026-11-26T10:00:00+05:30');
    setDemoHarnessOverride(false);
    setSessionUid('u-live-1');
    setActiveEvaluation(null);
    setLiveQdbOutput(null);
    clearActiveQuizQuestions();
    clearMainsPageFiles();
    go('app');
    setS(s => ({ me: { ...s.me, credits: 50 } }));
  });

  afterEach(() => {
    teardownUserListeners();
    closeAllPages();
    __resetNavTimers();
    jest.clearAllTimers();
    jest.useRealTimers();
    setDemoHarnessOverride(null);
    setSessionUid(null);
    setClockOverride(null);
    global.fetch = originalFetch;
  });

  test('engineGo deducts credits, calls /quiz/generate-ai, and loads dynamic questions', async () => {
    setEngineConfig({ subjects: ['Polity'], difficulty: 'UPSC level', numQuestions: 5, source: 'Mixed' });
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        results: [
          {
            questionText: 'Consider Article 32 of the Indian Constitution:',
            statements: ['It is a Fundamental Right itself.'],
            options: [
              { id: 'A', text: 'Only 1' },
              { id: 'B', text: 'None' },
              { id: 'C', text: 'Both' },
              { id: 'D', text: 'Neither' },
            ],
            correctOptionId: 'A',
            explanation: 'Article 32 is the right to constitutional remedies.',
            topic: 'Fundamental Rights',
          },
        ],
      }),
    })) as unknown as typeof fetch;

    act('push:engine');
    act('engineGo');
    await flushMicrotasks(14);

    expect(getS().me.credits).toBe(50 - CREDIT_COSTS.prelimsAi);
    const qs = getActiveQuizQuestions();
    expect(qs).toHaveLength(1);
    expect(qs[0].q).toContain('Article 32');
    expect(getActiveQuizMeta()?.source).toBe('ai');
    const top = getS().stack[getS().stack.length - 1];
    expect(top.id).toBe('quiz');
  });

  test('mvRun in live typed mode deducts 3 credits, calls /api/evaluate, and populates Mains evaluation report', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        totalScore: 10.5,
        examinerRemark: 'Strong judicial precedent citations.',
        rubricScores: { structure: 8, content: 7, relevance: 9, presentation: 7.5, valueAddition: 7 },
        strengths: ['Quoted Kesavananda and Bommai cases'],
        improvementPlan: ['Add Punchhi Commission details'],
        modelAnswer: 'Cooperative federalism requires institutional balance.',
      }),
    })) as unknown as typeof fetch;

    act('jump', 'mains');
    act('mvMode:type');
    setS(s => ({
      mv: {
        ...s.mv,
        q: 'Examine the evolution of Centre-State relations.',
        typed: 'Federalism under the Indian Constitution balances union supremacy with state autonomy across Articles 245 to 263 and GST Council institutional mechanisms.',
      },
    }));
    act('mvRun');
    await flushMicrotasks(14);

    expect(getS().me.credits).toBe(50 - CREDIT_COSTS.mains);
    expect(mockSetDoc).toHaveBeenCalled();
    expect(getS().mvDone).toBe(getS().stack[getS().stack.length - 1].key);
  });

  test('qdGo queries backend notes API and stores output + RAG history', async () => {
    setS(s => ({ me: { ...s.me, plan: 'pro', vault: true } }));
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        markdownContext: '# Cooperative Federalism\n\n- **Article 263**: Inter-State Council',
        title: 'Cooperative Federalism',
      }),
    })) as unknown as typeof fetch;

    act('qdAsk', 'Cooperative Federalism');
    await flushMicrotasks(14);

    expect(getS().me.credits).toBe(50 - CREDIT_COSTS.queryDb);
    expect(mockAddDoc).toHaveBeenCalled();
    expect(getLiveQdbOutput()?.answer).toContain('Cooperative Federalism');
    expect(getS().qdb2.out?.q).toBe('Cooperative Federalism');
    expect(getS().qdb2.busy).toBe(false);
  });

  test('mentorAsk calls /api/agent in live mode and renders safe HTML blocks', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        text: '## Article 21\n\n- Protects **life and personal liberty**.\n- Expanded in *Maneka Gandhi*.',
      }),
    })) as unknown as typeof fetch;

    act('mentor');
    await jest.advanceTimersByTimeAsync(50);
    act('mentorAsk', 'Explain Article 21');
    await jest.advanceTimersByTimeAsync(400);
    await flushMicrotasks(14);

    expect(getS().me.credits).toBe(50 - CREDIT_COSTS.mentor);
    const log = getS().mlog as Array<{ q: string; html: string }>;
    expect(log[log.length - 1].html).toContain('<h5>Article 21</h5>');
    expect(log[log.length - 1].html).toContain('<b>life and personal liberty</b>');
  });

  test('mmGo calls website mindmap API, persists to Firestore, and computeMindmapNodes builds layout', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        mapData: {
          title: 'Monetary Policy',
          children: [
            { title: 'Repo Rate', children: ['Liquidity injection'] },
            { title: 'CRR', children: ['Reserve buffer'] },
          ],
        },
      }),
    })) as unknown as typeof fetch;

    act('mmTry', 'Monetary Policy');
    await flushMicrotasks(10);

    expect(getS().me.credits).toBe(50 - CREDIT_COSTS.mindmap);
    expect(getS().maps[0].t).toBe('Monetary Policy');
    const nodes = computeMindmapNodes({
      title: 'Monetary Policy',
      children: [
        { title: 'Repo Rate', children: ['Liquidity injection'] },
        { title: 'CRR', children: ['Reserve buffer'] },
      ],
    });
    expect(nodes).toHaveLength(2);
    expect(nodes[0].title).toBe('Repo Rate');
  });

  test('fcRate records SM-2 progress and reelSave persists flashcard in live mode', async () => {
    setLiveFlashDeck([
      {
        id: 'fc-live-1',
        topic: 'Polity',
        frontText: 'Which Article guarantees Constitutional Remedies?',
        backText: 'Article 32',
        language: 'English',
      },
    ]);
    setLiveReels([REELS[0]]);

    act('fcRate:got');
    await flushMicrotasks(6);
    expect(mockSetDoc).toHaveBeenCalled();

    act('reelSave');
    await flushMicrotasks(6);
    expect(mockSetDoc).toHaveBeenCalled();
  });

  test('markdownToMentorHtml converts markdown headings, lists, and action chips safely', () => {
    const html = markdownToMentorHtml('# Heading\n\n- Item **one** and *two*', [{ act: 'quiz', label: 'Quiz' }]);
    expect(html).toContain('<h5>Heading</h5>');
    expect(html).toContain('<ul><li>Item <b>one</b> and <i>two</i></li></ul>');
    expect(html).toContain('<div class="acts"><button class="chip" data-act="quiz">Quiz</button></div>');
  });

  test('prefSet, exportData, and clearCache persist preferences and clear offline cache in live mode', async () => {
    const clearSpy = jest.spyOn(cacheManager, 'clearAll').mockResolvedValue(undefined);

    persistPreferenceValue('studyGoal', '8 h');
    persistPreferenceValue('preferredPaper', 'Indian Express');
    persistPreferenceValue('privacyImprove', false);
    await requestUserDataExport();
    await clearOfflineAppCache('screen');
    await flushMicrotasks(8);

    expect(getS().me.studyGoal).toBe('8 h');
    expect(getS().me.preferredPaper).toBe('Indian Express');
    expect(getS().me.privacyImprove).toBe(false);
    expect(mockSetDoc).toHaveBeenCalled();
    expect(clearSpy).toHaveBeenCalledTimes(1);
    clearSpy.mockRestore();
  });

  test('arToNotes, arFlashcards, and arDone persist article actions in live mode', async () => {
    const articleA1 = ARTICLES.find(a => a.id === 'a1') || ARTICLES[0];
    setLiveCurrentAffairs([articleA1]);
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ id: 'cn-article-1' }),
    })) as unknown as typeof fetch;

    saveArticleToCloudNotes('a1');
    createArticleFlashcards('a1');
    markArticleDoneLive('a1');
    await flushMicrotasks(10);

    expect(global.fetch).toHaveBeenCalled();
    expect(mockSetDoc).toHaveBeenCalled();
    expect((getS().ca.read as Set<string>).has('a1')).toBe(true);
    expect(getS().me.readArticleIds).toContain('a1');
  });

  test('caQuiz deducts credits and generates Current Affairs MCQs', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        results: [
          {
            questionText: 'Regarding recent GST Council recommendations:',
            options: [
              { id: 'A', text: 'Statement 1 only' },
              { id: 'B', text: 'Statement 2 only' },
              { id: 'C', text: 'Both 1 and 2' },
              { id: 'D', text: 'Neither' },
            ],
            correctOptionId: 'C',
            explanation: 'Both statements reflect the council note.',
            topic: 'Indian Economy',
          },
        ],
      }),
    })) as unknown as typeof fetch;

    generateCurrentAffairsQuiz([{ t: 'GST Council Reforms' }], () => {});
    await flushMicrotasks(14);

    expect(getS().me.credits).toBe(50 - CREDIT_COSTS.prelimsAi);
    const qs = getActiveQuizQuestions();
    expect(qs).toHaveLength(1);
    expect(qs[0].q).toContain('GST Council');
    expect(getS().stack[getS().stack.length - 1].id).toBe('quiz');
  });

  test('search returns live Cloud Notes and Mindmaps in live mode and keeps fixture baseline in demo mode', () => {
    setS(s => ({
      NT: {
        ...s.NT,
        polity: [
          ...(s.NT.polity || []),
          {
            id: 'ntLive99',
            s: 'polity',
            p: 'Polity',
            t: 'Collegium System Live Note',
            d: 'today',
            star: true,
            ups: [],
            tags: ['SC'],
            ts: Date.now(),
            merged: null,
          },
        ],
      },
      maps: [
        { id: 'mm-live-1', t: 'Fiscal Consolidation Map', d: 'today', n: 5 },
      ],
    }));

    const liveRes = search('Collegium');
    expect(liveRes.topics.some(t => t[0] === 'Collegium System Live Note' && t[2] === 'push:ntNote:ntLive99')).toBe(true);
    const mapRes = search('Fiscal');
    expect(mapRes.topics.some(t => t[0] === 'Fiscal Consolidation Map' && t[2] === 'push:mindmap:mm-live-1')).toBe(true);

    setDemoHarnessOverride(true);
    setSessionUid(null);
    const demoRes = search('Collegium');
    expect(demoRes.topics.some(t => t[0] === 'Collegium System Live Note')).toBe(false);
  });

  test('computeLiveWeekBars computes weekly study hours and previous-week delta', () => {
    const res = computeLiveWeekBars(
      [
        { dateStr: '2026-11-23', studyMinutes: 90 },
        { dateStr: '2026-11-26', studyMinutes: 60 },
        { dateStr: '2026-11-16', studyMinutes: 30 },
      ],
      new Date('2026-11-26T10:00:00+05:30'),
    );
    expect(res.hh).toBe(2);
    expect(res.mm).toBe(30);
    expect(res.bars[3].today).toBe(1);
    expect(res.deltaLabel).toBe('2 h 0 m more than last week');
  });

  test('startup registry and lazy native adapters load cleanly without native crashes', async () => {
    expect(OVERLAYS.reel).toBeDefined();
    expect(OVERLAYS.planMagic).toBeDefined();
    expect(hasNativeModule('NonExistentNativeModule')).toBe(true); // Jest environment

    await safeStorage.setItem('smoke_k', 'smoke_v');
    expect(await safeStorage.getItem('smoke_k')).toBe('smoke_v');
    await safeStorage.removeItem('smoke_k');
    expect(typeof safeFs.isAvailable()).toBe('boolean');
  });
});
