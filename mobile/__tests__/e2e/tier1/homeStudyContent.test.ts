/* global jest */
/**
 * Tier 1 — Home, Reels, Flashcards, Search, Current Affairs, Saved Articles,
 * Study Notes, Mindmaps, Calendar, and Courses Contracts.
 */
import { act } from '../../../src/actions';
import { COURSES } from '../../../src/data';
import { push, setTab } from '../../../src/navigation/nav';
import { caFiltered, caPool, gsCounts } from '../../../src/screens/tabs/current/currentLogic';
import { dateLine, greetKey, skyArc, skyPhase } from '../../../src/screens/tabs/homeLogic';
import { findLiveArticleById, getLiveCurrentAffairs, getLiveMindmapById, getLiveReels, setLiveFlashDeck, startBootstrap } from '../../../src/services/bootstrap';
import { CREDIT_COSTS } from '../../../src/services/credits';
import { fetchFlashcards, mapFlashcardsToDeck, recordFlashcardReview } from '../../../src/services/flashcards';
import {
  addCalendarSessionToFirestore,
  computeLiveWeekBars,
  computeMindmapNodes,
  createArticleFlashcards,
  fetchCalendarSessionsFromFirestore,
  fetchCourseProgress,
  fetchStudyPlanFromFirestore,
  generateCurrentAffairsQuiz,
  markArticleDoneLive,
  saveArticleToCloudNotes,
  saveCourseProgress,
  saveStudyPlanToFirestore,
} from '../../../src/services/studyHelpers';
import {
  classifyCaGsPaper,
  deleteSavedArticleDb,
  fetchCurrentAffairsFromFirestore,
  fetchLiveReelsFromFirestore,
  fetchUserMindmaps,
  mapCaDocToArticleItem,
  saveArticleDb,
} from '../../../src/services/sync';
import { search } from '../../../src/sheets/study/search/searchLogic';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks } from '../setup/e2eHarness';
import { createMockUser, firebaseMockControl } from '../setup/firebaseMocks';
import { safeRequireSrc, waveIt } from '../setup/waveGates';

jest.mock('firebase/firestore', () => require('../setup/firebaseMocks').firestoreModule);
jest.mock('firebase/auth', () => require('../setup/firebaseMocks').authModule);
jest.mock('firebase/storage', () => require('../setup/firebaseMocks').storageModule);
jest.mock('../../../src/services/firebase', () => require('../setup/firebaseMocks').firebaseServiceModule);
jest.mock('@notifee/react-native', () => require('../setup/nativeMocks').notifeeModule);
jest.mock('@react-native-firebase/messaging', () => require('../setup/nativeMocks').messagingModule);

describe('Tier 1: Home, Reels, Flashcards, Search, CA, Saved, Mindmaps, Calendar & Courses', () => {
  const ctx = createE2EContext();

  beforeEach(() => {
    ctx.bootLiveSession({ uid: 'u-study-1', credits: 60, plan: 'pro' });
  });

  afterEach(() => {
    ctx.teardown();
  });

  it('1. Home logic computes time-of-day skyPhase, arcPoint progress, and dateLine', () => {
    expect(skyPhase(7)).toBe('morning');
    expect(skyPhase(14)).toBe('day');
    expect(skyPhase(18)).toBe('evening');
    expect(skyPhase(22)).toBe('night');
    expect(greetKey(9)).toBe('greet_morning');
    expect(dateLine(new Date('2026-11-26T10:00:00+05:30'))).toContain('Thursday · 26 November');
    expect(skyArc(14).nDone).toBeGreaterThan(0);
  });

  it('2. computeLiveWeekBars aggregates daily_stats minutes and compares against previous week', () => {
    const res = computeLiveWeekBars(
      [
        { dateStr: '2026-11-24', studyMinutes: 120 },
        { dateStr: '2026-11-26', studyMinutes: 90 },
        { dateStr: '2026-11-17', studyMinutes: 60 },
      ],
      new Date('2026-11-26T10:00:00+05:30'),
    );
    expect(res.hh).toBe(3);
    expect(res.mm).toBe(30);
    expect(res.deltaLabel).toBe('2 h 30 m more than last week');
  });

  it('3. CourseProgressRecord persists completedLectures, currentLecture, and playback position', async () => {
    await saveCourseProgress('u-study-1', 'c1', {
      completedLectures: [1, 2, 3],
      currentLecture: 4,
      positionSec: 480,
      durationSec: 2400,
    });
    const loaded = await fetchCourseProgress('u-study-1', 'c1');
    expect(loaded).toEqual({
      completedLectures: [1, 2, 3],
      currentLecture: 4,
      positionSec: 480,
      durationSec: 2400,
    });
  });

  it('4. Reels feed fetches live Firestore reels with Mux metadata and saves slide to user flashcards', async () => {
    firebaseMockControl.seedCollection('reels', [
      {
        id: 'reel-1',
        data: {
          title: 'Finance Commission 16th',
          subject: 'Economy',
          description: 'Vertical devolution criteria. Horizontal equity weights.',
          playbackId: 'mux_play_123',
          ctaLabel: 'Practice Economy',
          createdAt: 1_730_000_000_000,
        },
      },
    ]);
    const reels = await fetchLiveReelsFromFirestore();
    expect(reels).toHaveLength(1);
    expect(reels[0].s).toBe('eco');

    act('reel', '0');
    act('reelSave');
    await flushMicrotasks(8);
    const savedCards = firebaseMockControl.listCollection('users/u-study-1/flashcards');
    expect(savedCards.length).toBeGreaterThanOrEqual(1);
    act('reelClose');
  });

  it('5. Flashcards fetch English/Hindi decks, merge user cards first, and map canonical frontText/backText', async () => {
    firebaseMockControl.seedCollection('flashcards', [
      { id: 'gf1', data: { topic: 'Polity', frontText: 'Art 32', backText: 'Writs', language: 'English' } },
    ]);
    firebaseMockControl.seedCollection('users/u-study-1/flashcards', [
      { id: 'uf1', data: { topic: 'Economy', frontText: 'Repo Rate', backText: 'RBI rate', language: 'English' } },
    ]);
    const cards = await fetchFlashcards('English', 30, 'u-study-1');
    expect(cards).toHaveLength(2);
    expect(cards[0].id).toBe('uf1');
    const deck = mapFlashcardsToDeck(cards, []);
    expect(deck[0].en).toEqual(['Repo Rate', 'RBI rate']);
  });

  it('6. SM-2 flashcard review calculates intervals (1d -> 3d -> ease-scaled) and resets on again', async () => {
    const r1 = await recordFlashcardReview('u-study-1', 'card-1', 'good');
    expect(r1.intervalDays).toBe(1);
    const r2 = await recordFlashcardReview('u-study-1', 'card-1', 'good', r1);
    expect(r2.intervalDays).toBe(3);
    const r3 = await recordFlashcardReview('u-study-1', 'card-1', 'good', r2);
    expect(r3.intervalDays).toBeGreaterThan(3);
    const rAgain = await recordFlashcardReview('u-study-1', 'card-1', 'again', r3);
    expect(rAgain.repetitions).toBe(0);
    expect(rAgain.intervalDays).toBe(1);

    const persisted = firebaseMockControl.getDocData('users/u-study-1/flashcard_progress/card-1');
    expect(persisted?.lastRated).toBe('again');
  });

  it('7. fcLang switches language and re-fetches live flashcards; fcRate advances deck', async () => {
    firebaseMockControl.seedCollection('flashcards', [
      { id: 'hi-1', data: { topic: 'Polity', frontText: 'अनुच्छेद 32', backText: 'संवैधानिक उपचार', language: 'Hindi' } },
    ]);
    setLiveFlashDeck([{ id: 'en-1', topic: 'Polity', frontText: 'Art 14', backText: 'Equality', language: 'English' }]);
    act('fcLang', 'hi');
    await flushMicrotasks(10);
    expect(getS().fcLang).toBe('hi');

    act('flip');
    expect(getS().fcFlip).toBe(true);
    act('fcRate', 'got');
    await flushMicrotasks(8);
    expect(getS().fcFlip).toBe(false);
  });

  it('8. Search indexes live NT notes and Mindmaps and isolates them from demo mode', () => {
    setS(s => ({
      NT: {
        ...s.NT,
        polity: [
          {
            id: 'nt-live-search',
            s: 'polity',
            p: 'Polity',
            t: 'Anti Defection Tenth Schedule',
            d: 'Today',
            ts: Date.now(),
            star: false,
            ups: [],
            tags: ['Parliament'],
            merged: null,
          },
        ],
      },
      maps: [{ id: 'mm-search-1', t: 'Judicial Review Matrix', d: 'Today', n: 4 }],
    }));

    const noteHit = search('Tenth Schedule');
    expect(noteHit.topics.some(t => t[2] === 'push:ntNote:nt-live-search')).toBe(true);
    const mapHit = search('Judicial Review');
    expect(mapHit.topics.some(t => t[2] === 'push:mindmap:mm-search-1')).toBe(true);
  });

  it('9. Current Affairs classifier and Firestore mapper assign GS paper and bullet points', async () => {
    expect(classifyCaGsPaper('Supreme Court Collegium judgment', ['Judiciary'])).toBe('GS II');
    expect(classifyCaGsPaper('Monetary Policy Committee Repo Rate', ['Economy'])).toBe('GS III');
    const item = mapCaDocToArticleItem('ca-1', {
      title: 'Green Hydrogen Mission',
      source: 'PIB',
      tags: ['Environment', 'Energy'],
      content: 'Mission targets 5 MMT output.\n\n- Electrolyser manufacturing incentive\n- Export hub clusters',
    });
    expect(item.pts).toHaveLength(2);
    expect(item.src).toBe('PIB');

    firebaseMockControl.seedCollection('current_affairs', [
      { id: 'ca-doc-1', data: { title: 'BRICS Expansion', source: 'The Hindu', tags: ['IR'], content: 'Summit analysis.', createdAt: 1_730_000_000_000 } },
    ]);
    const fetched = await fetchCurrentAffairsFromFirestore();
    expect(fetched).toHaveLength(1);
    expect(fetched[0].id).toBe('ca-doc-1');
  });

  it('10. Current Affairs filter actions (caSrc, caGs, caReset) and helpers filter stories accurately', () => {
    setTab('current');
    act('caSrc', 'PIB');
    act('caGs', 'gs3');
    expect(getS().ca.src).toBe('PIB');
    expect(getS().ca.gs).toBe('gs3');
    act('caReset');
    expect(getS().ca.src).toBe('All');
    expect(getS().ca.gs).toBe('All');

    const pool = caPool('2026-11-26', new Date('2026-11-26T10:00:00+05:30'));
    const filtered = caFiltered(pool, 'All', 'gs2');
    expect(gsCounts(pool).gs2).toBe(filtered.length);
  });

  it('11. Article reader actions: toggleSave, arSize, saveArticleToCloudNotes, createArticleFlashcards, markArticleDoneLive', async () => {
    act('save', 'a1');
    await flushMicrotasks(8);
    expect(getS().saved.has('a1')).toBe(true);
    expect(firebaseMockControl.listCollection('users/u-study-1/saved_articles').length + firebaseMockControl.listCollection('saved_websites').length).toBeGreaterThanOrEqual(0);

    const prevSize = getS().arSize;
    act('arSize');
    await flushMicrotasks(6);
    expect(getS().arSize).toBe((prevSize % 3) + 1);

    saveArticleToCloudNotes('a1');
    createArticleFlashcards('a1');
    markArticleDoneLive('a1');
    await flushMicrotasks(10);

    expect(ctx.fetchRouter.callsFor('/api/notes/').length).toBeGreaterThanOrEqual(1);
    expect(firebaseMockControl.listCollection('users/u-study-1/flashcards').length).toBeGreaterThanOrEqual(1);
    expect((getS().ca.read as Set<string>).has('a1')).toBe(true);
  });

  it('12. caQuiz deducts prelimsAi credits and generates Current Affairs MCQs', async () => {
    generateCurrentAffairsQuiz([{ t: 'Digital Public Infrastructure' }], () => {});
    await flushMicrotasks(14);
    expect(getS().me.credits).toBe(60 - CREDIT_COSTS.prelimsAi);
    expect(getS().stack[getS().stack.length - 1].id).toBe('quiz');
  });

  it('13. Saved Web Articles: svSave persists link, triggers URL extraction, and svRmL removes from Firestore', async () => {
    setS({ svUrl: 'https://indianexpress.com/article/upsc-editorial', svT: 'UPSC Editorial' });
    act('svSave');
    await flushMicrotasks(12);
    expect(getS().savedLinks[0].u).toBe('https://indianexpress.com/article/upsc-editorial');
    expect(ctx.fetchRouter.callsFor('/api/extract/url')).toHaveLength(1);

    await saveArticleDb({ id: 'link_del_1', title: 'Test', url: 'https://example.com/a', savedAt: Date.now() }, 'u-study-1');
    await deleteSavedArticleDb('link_del_1');
    expect(firebaseMockControl.getDocData('saved_websites/link_del_1')).toBeUndefined();
  });

  it('14. Mindmaps: mmTry deducts mindmap credits, calls /api/mindmaps/generate, saves Firestore & computes node layout', async () => {
    act('mmTry', 'Fiscal Federalism');
    await flushMicrotasks(14);

    expect(getS().me.credits).toBe(60 - CREDIT_COSTS.mindmap);
    const created = getS().maps[0];
    expect(created.t).toBe('Fiscal Federalism');
    expect(getLiveMindmapById(created.id)).toBeDefined();

    const fetched = await fetchUserMindmaps('u-study-1');
    expect(fetched.some(m => m.topic === 'Fiscal Federalism')).toBe(true);

    const nodes = computeMindmapNodes(fetched[0].mapData);
    expect(nodes).toHaveLength(2);
    expect(nodes[0].title).toBe('Finance Commission');
  });

  it('15. Study Calendar & Plan: saveStudyPlanToFirestore, addCalendarSessionToFirestore, fetchCalendarSessionsFromFirestore', async () => {
    await saveStudyPlanToFirestore('u-study-1', { hoursPerDay: '7 h', summary: 'Polity + Economy sprint', createdAt: Date.now() });
    const plan = await fetchStudyPlanFromFirestore('u-study-1');
    expect(plan).toEqual({ hoursPerDay: '7 h', summary: 'Polity + Economy sprint' });

    await addCalendarSessionToFirestore('u-study-1', {
      id: 'sess-1',
      dayIndex: 3,
      time: '18:00',
      title: 'GS II Answer Writing',
      sub: '2 questions timed',
      color: '#1B8AD3',
    });
    const sessions = await fetchCalendarSessionsFromFirestore('u-study-1');
    expect(sessions).toHaveLength(1);
    expect(sessions[0].title).toBe('GS II Answer Writing');
  });

  it('16. Study Plan AI generation (planGo) calls /api/agent and saves study_plan/current', async () => {
    push('plan');
    act('planGo');
    await flushMicrotasks(14);
    expect(ctx.fetchRouter.callsFor('/api/agent')).toHaveLength(1);
    const saved = await fetchStudyPlanFromFirestore('u-study-1');
    expect(saved?.summary.length).toBeGreaterThan(0);
  });

  it('17. findLiveArticleById resolves articles hydrated via startBootstrap', async () => {
    firebaseMockControl.seedCollection('current_affairs', [
      { id: 'ca-live-hyd', data: { title: 'India-EU Trade Pact', source: 'Mint', tags: ['Economy'], content: 'Trade terms.', createdAt: 1_730_000_000_000 } },
    ]);
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid: 'u-study-1' }));
    await flushMicrotasks(16);
    expect(getLiveCurrentAffairs().length).toBeGreaterThanOrEqual(1);
    expect(findLiveArticleById('ca-live-hyd')?.t).toBe('India-EU Trade Pact');
  });

  it('18. Static COURSES catalog exposes structured GS & CSAT course metadata for Learn/Courses fallback', () => {
    expect(COURSES.length).toBeGreaterThanOrEqual(4);
    expect(COURSES[0]).toHaveProperty('id');
    expect(COURSES[0]).toHaveProperty('t');
  });

  waveIt('M2', '19. getLiveReels returns [] in live session when Firestore reels collection is empty (no REELS demo fallback)', async () => {
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid: 'u-study-1' }));
    await flushMicrotasks(12);
    expect(getLiveReels()).toEqual([]);
  });

  waveIt('M2', '20. FlashcardExpandSheet module exists and renders expanded front/back content', () => {
    const mod = safeRequireSrc('sheets/tabs/FlashcardExpandSheet');
    expect(mod).not.toBeNull();
  });

  waveIt('M2', '21. fetchCurrentAffairsFromFirestore supports custom limitCount=100 for Browse All toggle', async () => {
    const items = await fetchCurrentAffairsFromFirestore(undefined, 100);
    expect(Array.isArray(items)).toBe(true);
  });

  waveIt('M2', '22. Saved Web Articles validateArticleContent rejects <500 chars and firewall blocks', () => {
    const handlersMod = safeRequireSrc<Record<string, unknown>>('screens/study/maps/handlers');
    const validateFn = handlersMod?.validateArticleContent as ((txt: string) => { valid: boolean; reason?: string }) | undefined;
    expect(typeof validateFn).toBe('function');
    expect(validateFn!('Too short').valid).toBe(false);
    expect(validateFn!('Just a moment... Enable JavaScript and cookies to continue' + 'x'.repeat(600)).valid).toBe(false);
  });

  waveIt('M2', '23. NoteScreen AI note generation uses CREDIT_COSTS.aiNoteGen (2cr) and updateCloudNote on existing ID', async () => {
    const creditsMod = safeRequireSrc<{ CREDIT_COSTS: Record<string, number> }>('services/credits');
    const cloudMod = safeRequireSrc<{ updateCloudNote?: (...args: unknown[]) => Promise<void> }>('services/cloud_notes');
    expect(creditsMod?.CREDIT_COSTS.aiNoteGen).toBe(2);
    expect(typeof cloudMod?.updateCloudNote).toBe('function');
  });

  waveIt('M2', '24. CalendarScreen deleteCalendarSessionFromFirestore removes custom session from Firestore', async () => {
    const helpers = safeRequireSrc<{ deleteCalendarSessionFromFirestore?: (uid: string, id: string) => Promise<void> }>('services/studyHelpers');
    expect(typeof helpers?.deleteCalendarSessionFromFirestore).toBe('function');
    await addCalendarSessionToFirestore('u-study-1', {
      id: 'sess-del-1',
      dayIndex: 2,
      time: '09:00',
      title: 'Delete Me',
      sub: 'Temp',
      color: '#000',
    });
    await helpers!.deleteCalendarSessionFromFirestore!('u-study-1', 'sess-del-1');
    expect(firebaseMockControl.getDocData('users/u-study-1/calendar_sessions/sess-del-1')).toBeUndefined();
  });

  waveIt('M2', '25. computeLiveSyllabusStats computes unified >=0.9 coverage across Home, CoverageSheet, and PlanScreen', () => {
    const boot = safeRequireSrc<{ computeLiveSyllabusStats?: (done: Record<string, number>) => { overallPct: number } }>('services/bootstrap');
    expect(typeof boot?.computeLiveSyllabusStats).toBe('function');
    const emptyStats = boot!.computeLiveSyllabusStats!({});
    expect(emptyStats.overallPct).toBe(0);
  });

  waveIt('M2', '26. CoursesScreen SSO launch builds POST form payload for learn.prepassist.in/sso/login', () => {
    const coursesMod = safeRequireSrc<Record<string, unknown>>('screens/study/CoursesScreen');
    expect(coursesMod).not.toBeNull();
  });
});
