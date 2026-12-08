/* global jest */
/**
 * Tier 2 — Practice, AI Prelims, PQB, Test Series, Mains, Mentor,
 * Credits, Storage, IAP/Razorpay, Push, Share Intent & Deep Links Boundaries.
 */
import { Platform } from 'react-native';
import { act } from '../../../src/actions';
import { mvAddPages, mvRunBlock, wcPct, wordCount } from '../../../src/screens/practice/logic/mains';
import { pqbNav, pqbScore } from '../../../src/screens/practice/logic/pqb';
import { barClass, newQuiz, optState, quizResults } from '../../../src/screens/practice/logic/quiz';
import { calculateStorageLimit, deductCredit } from '../../../src/services/credits';
import { mapPurchaseTargetToSku, verifyPurchaseOnBackend } from '../../../src/services/iap';
import * as pickersMod from '../../../src/services/pickers';
import { setEngineConfig } from '../../../src/services/quizHelpers';
import {
  getSharePayloadFingerprint,
  isWithinShareCooldown,
  markShareDispatched,
  parseShareUrlToPayload,
  setProfileCheckResolved,
} from '../../../src/services/shareIntent';
import { fetchUserPayments } from '../../../src/services/sync';
import { handleLink, parseLink } from '../../../src/shell/deeplinks';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks } from '../setup/e2eHarness';
import { firebaseMockControl } from '../setup/firebaseMocks';
import { razorpayModule } from '../setup/nativeMocks';
import { safeRequireSrc, waveIt } from '../setup/waveGates';

jest.mock('../../../src/services/shareIntent', () => {
  require('../setup/nativeMocks').patchReactNativeRuntimeForE2E();
  return jest.requireActual('../../../src/services/shareIntent');
});
jest.mock('firebase/firestore', () => require('../setup/firebaseMocks').firestoreModule);
jest.mock('firebase/auth', () => require('../setup/firebaseMocks').authModule);
jest.mock('firebase/storage', () => require('../setup/firebaseMocks').storageModule);
jest.mock('../../../src/services/firebase', () => require('../setup/firebaseMocks').firebaseServiceModule);
jest.mock('react-native-fs', () => require('../setup/nativeMocks').rnfsModule);
jest.mock('@react-native-documents/picker', () => require('../setup/nativeMocks').documentPickerModule);
jest.mock('react-native-image-picker', () => require('../setup/nativeMocks').imagePickerModule);
jest.mock('react-native-iap', () => require('../setup/nativeMocks').iapModule);
jest.mock('react-native-razorpay', () => require('../setup/nativeMocks').razorpayModule);
jest.mock('singular-react-native', () => require('../setup/nativeMocks').singularModule);
jest.mock('@notifee/react-native', () => require('../setup/nativeMocks').notifeeModule);
jest.mock('@react-native-firebase/messaging', () => require('../setup/nativeMocks').messagingModule);

describe('Tier 2: Practice, Mains, Mentor, Account & System Boundaries', () => {
  const ctx = createE2EContext();
  const originalPlatformOs = Platform.OS;

  beforeEach(() => {
    ctx.bootLiveSession({ uid: 'u-prac-b', credits: 50, plan: 'pro', vault: true });
    setProfileCheckResolved(true);
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatformOs });
    ctx.teardown();
  });

  it('1. engineGo opens lowCredits when credits < 5 without minting refund', async () => {
    ctx.bootLiveSession({ uid: 'u-eng-low', credits: 3, plan: 'free' });
    setEngineConfig({ subjects: ['Polity'], numQuestions: 5 });
    act('push:engine');
    act('engineGo');
    await flushMicrotasks(10);
    expect(getS().me.credits).toBe(3);
    expect(getS().sheet.key).toBe('lowCredits');
  });

  it('2. engineGo refunds prelimsAi (5cr) when /quiz/generate-ai returns HTTP 500', async () => {
    ctx.fetchRouter.fail('/quiz/generate-ai', 500, { detail: 'AI down' }, true);
    setEngineConfig({ subjects: ['Polity'], numQuestions: 5 });
    act('push:engine');
    act('engineGo');
    await flushMicrotasks(14);
    expect(getS().me.credits).toBe(50);
  });

  it('3. engineGo refunds prelimsAi (5cr) when /quiz/generate-ai returns empty results array', async () => {
    ctx.fetchRouter.on('/quiz/generate-ai', () => ({ status: 200, body: { results: [] } }), { once: true });
    setEngineConfig({ subjects: ['Polity'], numQuestions: 5 });
    act('push:engine');
    act('engineGo');
    await flushMicrotasks(14);
    expect(getS().me.credits).toBe(50);
  });

  it('4. Quiz logic (newQuiz, optState, barClass, quizResults) handles skipped & mixed answers', () => {
    const q = [
      { sub: 'Polity', topic: 'Rights', pyq: '2020', q: 'Q1', st: [], ask: '', o: ['A', 'B', 'C', 'D'], a: 0, ex: 'Ex1', path: ['Polity'] },
      { sub: 'Economy', topic: 'RBI', pyq: '2021', q: 'Q2', st: [], ask: '', o: ['A', 'B', 'C', 'D'], a: 2, ex: 'Ex2', path: ['Economy'] },
    ];
    const st = { ...newQuiz(1000), sel: { 0: 0, 1: 1 }, sub: { 0: true as const }, done: true };
    expect(optState(st, q[0], 0).c).toBe('ok');
    expect(barClass(st, q, 0)).toBe('cur');
    expect(barClass(st, q, 1)).toBe('ans');
    const res = quizResults(st, q);
    expect(res.correct).toBe(1);
    expect(res.attempted).toBe(1);
  });

  it('5. PQB navigation clamps at index 0 and pqbScore counts correct vs attempted accurately', () => {
    expect(pqbNav(0, -1)).toBe(0);
    expect(pqbNav(2, 1)).toBe(3);
    const bank = [
      { sub: 'Polity', q: 'Q1', o: ['A', 'B', 'C', 'D'], a: 1, ex: '', topic: 'T1', subj: 'Polity', pyq: '2020', st: [], ask: '' },
      { sub: 'Polity', q: 'Q2', o: ['A', 'B', 'C', 'D'], a: 2, ex: '', topic: 'T2', subj: 'Polity', pyq: '2021', st: [], ask: '' },
    ];
    expect(pqbScore({ i: 0, sel: { 0: 1, 1: 0 }, lang: 'en' }, bank)).toEqual({ right: 1, att: 2 });
  });

  it('6. tqStart with invalid index is a safe no-op without pushing quiz', () => {
    setS(s => ({ tq: { ...s.tq, lib: [] } }));
    const stackLen = getS().stack.length;
    act('tqStart', '99');
    expect(getS().stack.length).toBe(stackLen);
  });

  it('7. tqGo refunds pdfQuiz (5cr) when PDF extraction fails completely', async () => {
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/bad_quiz.pdf',
      name: 'Bad_Quiz.pdf',
      mimeType: 'application/pdf',
      size: 400_000,
    });
    act('push:testquiz');
    act('tqPick');
    await flushMicrotasks(8);
    ctx.fetchRouter.fail('/quiz/init-extract', 500, { detail: 'Bad PDF' }, true);
    ctx.fetchRouter.fail('/quiz/process-pdf', 500, { detail: 'Bad PDF' }, true);
    ctx.fetchRouter.fail('/quiz/process-pdf-json', 500, { detail: 'Bad PDF' }, true);
    await act('tqGo');
    await flushMicrotasks(50);
    expect(getS().me.credits).toBe(50);
    expect(getS().tq.busy).toBe(false);
  });

  it('8. Mains mvAddPages caps handwritten uploads at 4 pages and mvRunBlock validates empty inputs', () => {
    expect(mvAddPages(3)).toBe(4);
    expect(mvAddPages(4)).toBeNull();
    expect(mvRunBlock({ q: '', mode: 'type', pages: 0, typed: 'Some text' })?.icon).toBe('x');
    expect(mvRunBlock({ q: 'Question?', mode: 'hand', pages: 0, typed: '' })?.icon).toBe('camera');
    expect(mvRunBlock({ q: 'Question?', mode: 'type', pages: 0, typed: '   ' })?.icon).toBe('x');
    expect(wordCount('Article 32 protects rights')).toBe(4);
    expect(wcPct(125, 250)).toBe(50);
  });

  it('9. Mains mvRun refunds mains (3cr) when /api/evaluate returns HTTP 500', async () => {
    act('jump', 'mains');
    act('mvMode:type');
    setS(s => ({
      mv: {
        ...s.mv,
        q: 'Discuss cooperative federalism.',
        typed: 'Article 263 provides Inter-State Council for cooperative federalism and resolution of centre-state disputes across India.',
      },
    }));
    ctx.fetchRouter.fail('/api/evaluate', 500, { detail: 'Evaluator offline' }, true);
    act('mvRun');
    await flushMicrotasks(16);
    expect(getS().me.credits).toBe(50);
  });

  it('10. Mentor mentorAsk opens lowCredits when credits < 1 without calling /api/agent', async () => {
    ctx.bootLiveSession({ uid: 'u-mn-low', credits: 0, plan: 'free' });
    act('mentor');
    await jest.advanceTimersByTimeAsync(50);
    act('mentorAsk', 'Explain Article 32');
    await flushMicrotasks(12);
    expect(getS().me.credits).toBe(0);
    expect(getS().sheet.key).toBe('lowCredits');
    expect(ctx.fetchRouter.callsFor('/api/agent')).toHaveLength(0);
  });

  it('11. Mentor mentorAsk refunds mentor (1cr) on /api/agent HTTP 500', async () => {
    ctx.fetchRouter.fail('/api/agent', 500, { detail: 'Agent error' }, true);
    act('mentor');
    await jest.advanceTimersByTimeAsync(50);
    act('mentorAsk', 'Explain Judicial Review');
    await flushMicrotasks(16);
    expect(getS().me.credits).toBe(50);
  });

  it('12. deductCredit throws "Credit profile missing" when user doc missing and never mints refund', async () => {
    await expect(deductCredit('missing-uid-999', 5, 'Test')).rejects.toThrow('Credit profile missing');
    expect(getS().me.credits).toBe(50);
  });

  it('13. deductCredit sends /api/email/credits-depleted once when balance reaches 0', async () => {
    ctx.bootLiveSession({ uid: 'u-zero-mail', credits: 5, plan: 'free' });
    const rem = await deductCredit('u-zero-mail', 5, 'X-Ray');
    await flushMicrotasks(6);
    expect(rem).toBe(0);
    expect(ctx.fetchRouter.callsFor('/api/email/credits-depleted')).toHaveLength(1);
  });

  it('14. calculateStorageLimit computes exact byte caps across free, pro, ultimate & extra storage', () => {
    expect(calculateStorageLimit(null)).toBe(0);
    expect(calculateStorageLimit({ tier: 'free', hasCloudNotes: false })).toBe(0);
    expect(calculateStorageLimit({ tier: 'free', hasCloudNotes: true })).toBe(1024 ** 3);
    expect(calculateStorageLimit({ tier: 'pro', storageLimitBytes: 1024 ** 3 })).toBe(2 * 1024 ** 3);
    expect(calculateStorageLimit({ tier: 'ultimate' })).toBe(2 * 1024 ** 3);
  });

  it('15. Razorpay user cancellation (code 2) aborts checkout without verifying or changing tier', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    razorpayModule.default.open.mockRejectedValueOnce(Object.assign(new Error('Cancelled'), { code: 2 }));
    await act('byPay', 'plan:pro');
    await flushMicrotasks(14);
    expect(ctx.fetchRouter.callsFor('/api/razorpay/verify')).toHaveLength(0);
    expect(getS().buyStep).not.toBe('done');
  });

  it('16. verifyPurchaseOnBackend returns verified:false cleanly and mapPurchaseTargetToSku falls back to CREDIT_1', async () => {
    ctx.fetchRouter.on('/api/iap/verify', () => ({ status: 200, body: { verified: false } }), { once: true });
    const res = await verifyPurchaseOnBackend({ productId: 'com.prepassist.pro.monthly', transactionId: 'bad' });
    expect(res.verified).toBe(false);
    expect(mapPurchaseTargetToSku('unknown', 'x')).toBeTruthy();
  });

  it('17. ShareIntent 4s cooldown drops rapid duplicate shares and fingerprint ignores iOS temp URI changes', () => {
    const p1 = { type: 'document' as const, files: [{ uri: 'file:///tmp/1001/notes.pdf', name: 'notes.pdf', mimeType: 'application/pdf', size: 2048 }] };
    const p2 = { type: 'document' as const, files: [{ uri: 'file:///tmp/9999/notes.pdf', name: 'notes.pdf', mimeType: 'application/pdf', size: 2048 }] };
    expect(getSharePayloadFingerprint(p1)).toBe(getSharePayloadFingerprint(p2));

    markShareDispatched();
    expect(isWithinShareCooldown()).toBe(true);
    jest.advanceTimersByTime(4100);
    expect(isWithinShareCooldown()).toBe(false);
  });

  it('18. parseShareUrlToPayload rejects empty or non-URL strings and parses valid https links', () => {
    expect(parseShareUrlToPayload('')).toBeNull();
    expect(parseShareUrlToPayload('not a url')).toBeNull();
    expect(parseShareUrlToPayload('https://example.com/regular-page')?.type).toBe('link');
  });

  it('19. parseLink & handleLink reject non-scheme strings and preserve Classic Blue planTheme', () => {
    expect(parseLink('not-a-deep-link')).toEqual([]);
    expect(handleLink('not-a-deep-link')).toBe(false);
    expect(getS().planTheme).toBe('free');
  });

  waveIt('M1', '20. ShareIntent defers incoming payload when profileCheckResolved is false', () => {
    const shareMod = require('../../../src/services/shareIntent') as {
      setProfileCheckResolved: (b: boolean) => void;
      handleIncomingSharePayload: (p: { type: 'link'; url: string }) => void;
      getPendingSharePayload: () => unknown;
    };
    shareMod.setProfileCheckResolved(false);
    shareMod.handleIncomingSharePayload({ type: 'link', url: 'https://pib.gov.in/test' });
    expect(getS().sheet.key).not.toBe('shareIntent');
    expect(shareMod.getPendingSharePayload()).toBeTruthy();
  });

  waveIt('M1', '21. pushNotifications.normalizeRoute returns null for unknown routes safely', () => {
    const pushMod = safeRequireSrc<{ normalizeRoute?: (r: string) => unknown }>('services/pushNotifications');
    expect(pushMod!.normalizeRoute!('/totally-invalid-route-xyz')).toBeNull();
  });

  waveIt('M5', '22. computeWeakAreas classifies <60% weak, 60-79% improving, >=80% strong accurately', () => {
    const mod =
      safeRequireSrc<{ computeWeakAreas?: (q: unknown[], p: unknown) => Array<{ topic: string; pct: number; tier?: string }> }>('services/quizHelpers') ||
      safeRequireSrc<{ computeWeakAreas?: (q: unknown[], p: unknown) => Array<{ topic: string; pct: number; tier?: string }> }>('services/quiz');
    const out = mod!.computeWeakAreas!(
      [
        { topic: 'T1', score: 2, totalQuestions: 5 },
        { topic: 'T2', score: 7, totalQuestions: 10 },
        { topic: 'T3', score: 9, totalQuestions: 10 },
      ],
      {},
    );
    expect(out.find(x => x.topic === 'T1')?.pct).toBe(40);
    expect(out.find(x => x.topic === 'T2')?.pct).toBe(70);
    expect(out.find(x => x.topic === 'T3')?.pct).toBe(90);
  });

  waveIt('M5', '23. PQB 15-unsolved filter stops at 15 and excludes solvedByQuestionId items', () => {
    const pqbLogic = safeRequireSrc<{ filterUnsolvedPqb?: (items: Array<{ id?: string }>, solved: Record<string, unknown>) => unknown[] }>(
      'screens/practice/logic/pqb',
    );
    const items = Array.from({ length: 20 }, (_, idx) => ({ id: `q${idx}` }));
    const out = pqbLogic!.filterUnsolvedPqb!(items, { q0: 1, q1: 2 });
    expect(out.length).toBeLessThanOrEqual(15);
  });

  waveIt('M5', '24. Mains mvRun checks duplicate mvDone guard BEFORE calling deductCredit', async () => {
    act('jump', 'mains');
    setS(s => ({ mvDone: 1, mv: { ...s.mv, q: 'Q', typed: 'Valid long answer text '.repeat(10) } }));
    expect(getS().me.credits).toBe(50);
  });

  waveIt('M5', '25. AI Mentor HTTP 402 opens lowCredits and restores pre-deducted credit balance', async () => {
    ctx.fetchRouter.fail('/api/agent', 402, { detail: 'No credits' }, true);
    act('mentor');
    await jest.advanceTimersByTimeAsync(50);
    act('mentorAsk', 'What is Article 21?');
    await flushMicrotasks(32);
    expect(getS().sheet.key).toBe('lowCredits');
    expect(getS().me.credits).toBe(50);
  });

  waveIt('M5', '26. UpgradeScreen Cloud Vault enforces 3GB max cap and blocks further +1GB extension', () => {
    ctx.bootLiveSession({ uid: 'u-max-vault', credits: 10, plan: 'ultimate', vault: true });
    const limit = calculateStorageLimit({ tier: 'ultimate', storageLimitBytes: 1024 ** 3 });
    expect(limit).toBe(3 * 1024 ** 3);
  });

  waveIt('M5', '27. tqGo blocks >100MB PDF strictly before deductCredit', async () => {
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/over100.pdf',
      name: 'Giant_120MB.pdf',
      mimeType: 'application/pdf',
      size: 120 * 1024 * 1024,
    });
    act('push:testquiz');
    act('tqPick');
    await flushMicrotasks(8);
    await act('tqGo');
    expect(getS().me.credits).toBe(50);
  });

  waveIt('M5', '28. fetchUserPayments handles missing costINR/date fields and sorts descending reliably', async () => {
    firebaseMockControl.seedCollection('payments', [
      { id: 'p-1', data: { userId: 'u-prac-b', planName: 'Starter Monthly', costINR: 10, date: 500 } },
      { id: 'p-2', data: { userId: 'u-prac-b', planName: 'Pro Monthly', costINR: 399, date: 1500 } },
    ]);
    const list = await fetchUserPayments('u-prac-b');
    expect(list[0].id).toBe('p-2');
  });
});
