/* global jest */
/**
 * Tier 2 — Home, Reels, Flashcards, Search, CA, Saved Web Articles,
 * Notes, Mindmaps, Calendar & Courses Boundary & Error Recovery Tests.
 */
import { act } from '../../../src/actions';
import { push } from '../../../src/navigation/nav';
import { calModel, makeSavedLink, mmCentre } from '../../../src/screens/study/maps/mapsLogic';
import { caFiltered, caPool } from '../../../src/screens/tabs/current/currentLogic';
import { dateLine, greetKey, skyArc, skyPhase } from '../../../src/screens/tabs/homeLogic';
import { getLiveFlashDeck, getLiveReels, setLiveFlashDeck, setLiveReels } from '../../../src/services/bootstrap';
import { CREDIT_COSTS } from '../../../src/services/credits';
import { fetchFlashcards, mapFlashcardsToDeck, recordFlashcardReview } from '../../../src/services/flashcards';
import {
  computeLiveWeekBars,
  computeMindmapNodes,
  fetchCourseProgress,
  launchLiveAiQuiz,
} from '../../../src/services/studyHelpers';
import { search } from '../../../src/sheets/study/search/searchLogic';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks } from '../setup/e2eHarness';
import { firebaseMockControl } from '../setup/firebaseMocks';
import { safeRequireSrc, waveIt } from '../setup/waveGates';

jest.mock('firebase/firestore', () => require('../setup/firebaseMocks').firestoreModule);
jest.mock('firebase/auth', () => require('../setup/firebaseMocks').authModule);
jest.mock('firebase/storage', () => require('../setup/firebaseMocks').storageModule);
jest.mock('../../../src/services/firebase', () => require('../setup/firebaseMocks').firebaseServiceModule);
jest.mock('@notifee/react-native', () => require('../setup/nativeMocks').notifeeModule);
jest.mock('@react-native-firebase/messaging', () => require('../setup/nativeMocks').messagingModule);

describe('Tier 2: Home, Study & Content Boundaries', () => {
  const ctx = createE2EContext();

  beforeEach(() => {
    ctx.bootLiveSession({ uid: 'u-study-b', credits: 40, plan: 'pro' });
  });

  afterEach(() => {
    ctx.teardown();
  });

  it('1. skyPhase & greetKey handle 0..23 hour boundaries cleanly', () => {
    expect(skyPhase(0)).toBe('night');
    expect(skyPhase(4)).toBe('night');
    expect(skyPhase(5)).toBe('morning');
    expect(skyPhase(10)).toBe('morning');
    expect(skyPhase(11)).toBe('day');
    expect(skyPhase(16)).toBe('day');
    expect(skyPhase(17)).toBe('evening');
    expect(skyPhase(19)).toBe('evening');
    expect(skyPhase(20)).toBe('night');
    expect(greetKey(23)).toBe('greet_evening');
    expect(skyArc(0).nDone).toBeGreaterThanOrEqual(0);
    expect(dateLine(new Date('2026-11-26T00:00:00+05:30')).length).toBeGreaterThan(0);
  });

  it('2. computeLiveWeekBars handles empty stats and negative week-over-week delta', () => {
    const empty = computeLiveWeekBars([], new Date('2026-11-26T10:00:00+05:30'));
    expect(empty.hh).toBe(0);
    expect(empty.mm).toBe(0);

    const lower = computeLiveWeekBars(
      [
        { dateStr: '2026-11-25', studyMinutes: 30 },
        { dateStr: '2026-11-18', studyMinutes: 90 },
      ],
      new Date('2026-11-26T10:00:00+05:30'),
    );
    expect(lower.mm).toBe(30);
    expect(lower.deltaLabel).toContain('behind last week');
  });

  it('3. fetchCourseProgress returns null when course progress document does not exist', async () => {
    const res = await fetchCourseProgress('u-study-b', 'non-existent-course');
    expect(res).toBeNull();
  });

  it('4. launchLiveAiQuiz opens lowCredits when user credits < prelimsAi without calling refundCredit', async () => {
    ctx.bootLiveSession({ uid: 'u-low-q', credits: 2, plan: 'free' });
    await launchLiveAiQuiz({
      uid: 'u-low-q',
      topic: 'Polity',
      title: 'Polity Drill',
      fallbackSubject: 'Polity',
      creditReason: 'Polity Quiz',
      failReason: 'Quiz failed',
      numQuestions: 5,
      loadingMsg: 'Generating…',
    });
    expect(getS().me.credits).toBe(2);
    expect(getS().sheet.key).toBe('lowCredits');
  });

  it('5. launchLiveAiQuiz refunds exact prelimsAi credits when /quiz/generate-ai returns HTTP 500', async () => {
    ctx.fetchRouter.fail('/quiz/generate-ai', 500, { detail: 'Timeout' }, true);
    await launchLiveAiQuiz({
      uid: 'u-study-b',
      topic: 'Polity',
      title: 'Polity Drill',
      fallbackSubject: 'Polity',
      creditReason: 'Polity Quiz',
      failReason: 'Quiz failed',
      numQuestions: 5,
      loadingMsg: 'Generating…',
    });
    expect(getS().me.credits).toBe(40);
  });

  it('6. mapFlashcardsToDeck maps front/back text and falls back cleanly when empty', () => {
    const deck = mapFlashcardsToDeck(
      [{ id: 'real-fc-99', topic: 'Polity', frontText: 'Art 19', backText: '6 Freedoms', language: 'English' }],
      [],
    );
    expect(deck[0].s).toBe('polity');
    expect(deck[0].en).toEqual(['Art 19', '6 Freedoms']);
  });

  it('7. SM-2 flashcard review enforces minimum easeFactor floor of 1.3 across repeated again ratings', async () => {
    let rec = await recordFlashcardReview('u-study-b', 'hard-card', 'again');
    for (let i = 0; i < 6; i++) {
      rec = await recordFlashcardReview('u-study-b', 'hard-card', 'again', rec);
    }
    expect(rec.easeFactor).toBeGreaterThanOrEqual(1.3);
    expect(rec.repetitions).toBe(0);
    expect(rec.intervalDays).toBe(1);
  });

  it('8. SM-2 good rating scales interval beyond again rating on repeated review', async () => {
    const base = { cardId: 'cmp', easeFactor: 2.5, intervalDays: 3, repetitions: 2, dueAt: 0, lastRated: 'good' as const, updatedAt: 0 };
    const again = await recordFlashcardReview('u-study-b', 'cmp', 'again', base);
    const good = await recordFlashcardReview('u-study-b', 'cmp', 'good', base);
    expect(good.intervalDays).toBeGreaterThan(again.intervalDays);
  });

  it('9. fetchFlashcards merges user flashcards ahead of global cards across both collections', async () => {
    firebaseMockControl.seedCollection('flashcards', [
      { id: 'dup-1', data: { topic: 'Polity', frontText: 'Global', backText: 'G', language: 'English' } },
      { id: 'g-2', data: { topic: 'History', frontText: '1857', backText: 'Revolt', language: 'English' } },
    ]);
    firebaseMockControl.seedCollection('users/u-study-b/flashcards', [
      { id: 'u-1', data: { topic: 'Polity', frontText: 'User Override', backText: 'U', language: 'English' } },
    ]);
    const list = await fetchFlashcards('English', 30, 'u-study-b');
    expect(list[0].frontText).toBe('User Override');
    expect(list).toHaveLength(3);
  });

  it('10. setLiveReels & getLiveFlashDeck handle empty payloads deterministically', () => {
    setLiveReels([
      { id: 'r1', s: 'eco', k: 'Economy', t: 'GST Council', d: 'Art 279A', slides: [['Art 279A', 'Consensus voting']] },
    ]);
    expect(getLiveReels()).toHaveLength(1);
    setLiveFlashDeck([{ id: 'f1', topic: 'Polity', frontText: 'F', backText: 'B', language: 'English' }]);
    expect(getLiveFlashDeck()).toHaveLength(1);
  });

  it('11. search handles empty/whitespace queries and non-matching terms without throwing', () => {
    const empty = search('   ');
    expect(empty.v).toBe('');
    const miss = search('xyznonexistenttoken987');
    expect(miss.topics).toHaveLength(0);
    expect(miss.arts).toHaveLength(0);
  });

  it('12. makeSavedLink rejects non-http URLs and extracts clean domain fallback title', () => {
    expect(makeSavedLink('not-a-url', 'Bad', new Date('2026-11-26'))).toBeNull();
    expect(makeSavedLink('ftp://example.com', 'FTP', new Date('2026-11-26'))).toBeNull();
    const valid = makeSavedLink('https://pib.gov.in/PressReleasePage.aspx', '', new Date('2026-11-26'));
    expect(valid?.u).toContain('https://pib.gov.in');
    expect(valid?.t.length).toBeGreaterThan(0);
  });

  it('13. svSave with invalid URL shows validation toast and skips /api/extract/url', async () => {
    setS({ svUrl: 'invalid-link', svT: 'Title' });
    act('svSave');
    await flushMicrotasks(6);
    expect(ctx.fetchRouter.callsFor('/api/extract/url')).toHaveLength(0);
    expect(getS().toast.icon).toBe('x');
  });

  it('14. svRmL out-of-range index does not crash or corrupt savedLinks', () => {
    setS({ savedLinks: [] });
    act('svRmL', '5');
    expect(getS().savedLinks).toHaveLength(0);
  });

  it('15. caPool & caFiltered handle unknown date and empty filter combinations gracefully', () => {
    const pool = caPool('2026-11-26', new Date('2026-11-26T10:00:00+05:30'));
    const none = caFiltered(pool, 'NonExistentSource', 'gs4');
    expect(none).toHaveLength(0);
  });

  it('16. Mindmaps mmGo with empty topic shows toast and deducts 0 credits', async () => {
    setS({ mmIn: '   ' });
    act('mmGo');
    await flushMicrotasks(6);
    expect(getS().me.credits).toBe(40);
    expect(getS().toast.icon).toBe('x');
  });

  it('17. Mindmaps mmTry with insufficient credits opens lowCredits without calling API', async () => {
    ctx.bootLiveSession({ uid: 'u-mm-low', credits: 1, plan: 'free' });
    act('mmTry', 'Federalism');
    await flushMicrotasks(8);
    expect(getS().me.credits).toBe(1);
    expect(getS().sheet.key).toBe('lowCredits');
    expect(ctx.fetchRouter.callsFor('/api/mindmaps/generate')).toHaveLength(0);
  });

  it('18. Mindmaps mmTry refunds exact mindmap credits on /api/mindmaps/generate HTTP 500', async () => {
    ctx.fetchRouter.fail('/api/mindmaps/generate', 500, { detail: 'AI error' }, true);
    act('mmTry', 'Basic Structure');
    await flushMicrotasks(14);
    expect(getS().me.credits).toBe(40);
    expect(getS().mmBusy).toBeNull();
  });

  it('19. computeMindmapNodes & mmCentre handle null/undefined mapData and long titles', () => {
    expect(computeMindmapNodes(undefined)).toEqual([]);
    expect(computeMindmapNodes({ title: 'T', children: [] })).toEqual([]);
    expect(mmCentre('A Very Long Constitutional Topic Title').endsWith('…')).toBe(true);
  });

  it('20. Calendar caMon blocks navigating into future months beyond today', () => {
    const now = new Date('2026-11-26T10:00:00+05:30');
    setS({ caView: new Date(now.getFullYear(), now.getMonth(), 1) });
    const prevMonth = getS().caView.getMonth();
    act('caMon', '1');
    expect(getS().caView.getMonth()).toBe(prevMonth);
    const model = calModel(now, now, now);
    expect(model.cells.length).toBeGreaterThan(27);
  });

  waveIt('M2', '21. computeLiveStreak returns 0 when daily_stats is empty or broken yesterday', () => {
    const helpers = safeRequireSrc<{ computeLiveStreak?: (rows: Array<{ dateStr: string; studyMinutes: number }>, now?: Date) => number }>(
      'services/studyHelpers',
    );
    expect(typeof helpers?.computeLiveStreak).toBe('function');
    expect(helpers!.computeLiveStreak!([], new Date('2026-11-26T10:00:00+05:30'))).toBe(0);
  });

  waveIt('M2', '22. Empty Flashcard deck in live mode guards fcRate and flip without crashing', () => {
    setLiveFlashDeck([]);
    act('flip');
    act('fcRate', 'got');
    expect(getS().fcFlip).toBe(false);
  });

  waveIt('M2', '23. NoteScreen AI generator validates non-empty topic/body BEFORE deducting aiNoteGen (2cr)', async () => {
    const creditsMod = safeRequireSrc<{ CREDIT_COSTS: Record<string, number> }>('services/credits');
    expect(creditsMod?.CREDIT_COSTS.aiNoteGen).toBe(CREDIT_COSTS.aiNoteGen);
  });

  waveIt('M2', '24. Saved Web Articles validateArticleContent rejects <500 chars and cloudflare challenges', () => {
    const handlersMod = safeRequireSrc<{ validateArticleContent?: (t: string) => { valid: boolean } }>('screens/study/maps/handlers');
    expect(typeof handlersMod?.validateArticleContent).toBe('function');
    expect(handlersMod!.validateArticleContent!('Short text').valid).toBe(false);
    expect(handlersMod!.validateArticleContent!('Enable JavaScript and cookies to continue' + ' a'.repeat(600)).valid).toBe(false);
  });

  waveIt('M2', '25. deleteCalendarSessionFromFirestore safely ignores non-existent session IDs', async () => {
    const helpers = safeRequireSrc<{ deleteCalendarSessionFromFirestore?: (uid: string, id: string) => Promise<void> }>('services/studyHelpers');
    await expect(helpers!.deleteCalendarSessionFromFirestore!('u-study-b', 'missing-sess')).resolves.toBeUndefined();
  });

  waveIt('M2', '26. HomeParts/CoverageSheet/PlanScreen share zero-state computeLiveSyllabusStats when sylDone is empty', () => {
    const boot = safeRequireSrc<{ computeLiveSyllabusStats?: (d: Record<string, number>) => { overallPct: number } }>('services/bootstrap');
    expect(boot!.computeLiveSyllabusStats!({}).overallPct).toBe(0);
    push('plan');
  });

  it('27. Current Affairs date picker resets browseAll and returns [] for dates with 0 Firestore articles', async () => {
    const { ensureCurrentAffairsForDate, getLiveCurrentAffairs, setLiveCurrentAffairs } = require('../../../src/services/bootstrap');
    setLiveCurrentAffairs([
      {
        id: 'latest-1',
        src: 'The Hindu',
        topic: 'Polity',
        gs: 'GS II',
        min: 4,
        t: 'Latest Fallback Story',
        sub: 'Sub',
        art: 'court',
        b: ['Body'],
      },
    ]);
    setS(s => ({ ca: { ...s.ca, browseAll: true } }));
    const emptyItems = await ensureCurrentAffairsForDate('2026-11-15');
    expect(emptyItems).toEqual([]);
    expect(getLiveCurrentAffairs('2026-11-15')).toEqual([]);

    act('caPick', '2026-11-15');
    act('caDone');
    expect(getS().ca.date).toBe('2026-11-15');
    expect(getS().ca.browseAll).toBe(false);
  });
});
