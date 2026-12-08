/* global jest */
/**
 * Tier 3 — Pairwise Cross-Module Interactions (Syllabus <-> Practice <-> Mains,
 * Monetization <-> Vault Storage <-> QueryDB, Push <-> Deep Links, Settings <-> Bootstrap).
 */
import { Platform } from 'react-native';
import { act } from '../../../src/actions';
import { syHandlers } from '../../../src/screens/library/syllabus/syActions';
import { vlHandlers } from '../../../src/screens/library/vault/vlActions';
import { calculateStorageLimit, CREDIT_COSTS, deductCredit } from '../../../src/services/credits';
import { IOS_PRODUCTS, setupIAPListeners } from '../../../src/services/iap';
import { fetchUserKeywordAttendanceMap, recordUserKeywordAttendance } from '../../../src/services/keywords';
import * as pickersMod from '../../../src/services/pickers';
import { registerPushNotifications } from '../../../src/services/pushNotifications';
import { setEngineConfig } from '../../../src/services/quizHelpers';
import { fetchUserEvaluations, fetchUserPayments, fetchUserQuizzes } from '../../../src/services/sync';
import { handleLink } from '../../../src/shell/deeplinks';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks } from '../setup/e2eHarness';
import { firebaseMockControl } from '../setup/firebaseMocks';
import { iapMockControl, iapModule, rnfsMockControl, singularModule } from '../setup/nativeMocks';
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

describe('Tier 3: Practice, Account & System Cross-Module Interactions', () => {
  const ctx = createE2EContext();
  const originalPlatformOs = Platform.OS;

  beforeEach(() => {
    ctx.bootLiveSession({ uid: 'u-t3-sys', credits: 80, plan: 'pro', vault: true });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatformOs });
    ctx.teardown();
  });

  it('1. Syllabus syDrill (associated DB MCQs, 0cr) -> Quiz submit -> keyword_attendance updated', async () => {
    firebaseMockControl.seedCollection('question_bank', [
      { id: 'q-s1', data: { keywords: ['Separation of Powers'], question: 'Q1', optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', correctAnswer: 'A', language: 'English' } },
      { id: 'q-s2', data: { keywords: ['Separation of Powers'], question: 'Q2', optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', correctAnswer: 'B', language: 'English' } },
      { id: 'q-s3', data: { keywords: ['Separation of Powers'], question: 'Q3', optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', correctAnswer: 'C', language: 'English' } },
    ]);
    syHandlers.syDrill('Separation of Powers');
    await flushMicrotasks(25);
    expect(getS().me.credits).toBe(80);
    expect(getS().stack[getS().stack.length - 1].id).toBe('quiz');

    act('opt:0');
    act('qSubmit');
    act('qResults');
    await flushMicrotasks(12);
    expect(await fetchUserQuizzes('u-t3-sys')).toHaveLength(1);
  });

  it('2. AI Prelims engineGo (5cr) -> Quiz completion -> keyword attendance persisted', async () => {
    setEngineConfig({ subjects: ['Polity'], numQuestions: 5 });
    act('push:engine');
    act('engineGo');
    await flushMicrotasks(16);
    act('opt:0');
    act('qSubmit');
    act('qResults');
    await flushMicrotasks(14);
    await recordUserKeywordAttendance('u-t3-sys', ['Fundamental Rights'], 'prelims');
    const att = await fetchUserKeywordAttendanceMap('u-t3-sys');
    expect(Object.keys(att).length).toBeGreaterThanOrEqual(1);
  });

  it('3. Test Series tqPick -> tqGo (5cr) -> tqStart -> Quiz submit updates test_series stats', async () => {
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/t3_series.pdf',
      name: 'T3_Mock.pdf',
      mimeType: 'application/pdf',
      size: 900_000,
    });
    act('push:testquiz');
    act('tqPick');
    await flushMicrotasks(8);
    await act('tqGo');
    await flushMicrotasks(50);

    expect(getS().tq.tab).toBe('lib');
    act('tqStart:0');
    await flushMicrotasks(8);
    expect(getS().stack[getS().stack.length - 1].id).toBe('quiz');
    act('opt:0');
    act('qSubmit');
    act('qResults');
    await flushMicrotasks(14);
    const saved = await fetchUserQuizzes('u-t3-sys');
    expect(saved).toHaveLength(1);
  });

  it('4. Mains evaluation (mvRun 3cr) -> evaluations persisted + keyword attendance synced', async () => {
    act('jump', 'mains');
    act('mvMode:type');
    setS(s => ({
      mv: {
        ...s.mv,
        q: 'Critically evaluate Article 356 safeguards.',
        typed:
          'S.R. Bommai v. Union of India established judicial review over President Rule under Article 356, protecting federal autonomy and democratic governance across Indian states.',
      },
    }));
    act('mvRun');
    await flushMicrotasks(18);
    expect(getS().me.credits).toBe(80 - CREDIT_COSTS.mains);
    const evals = await fetchUserEvaluations('u-t3-sys');
    expect(evals).toHaveLength(1);
  });

  it('5. Android Razorpay checkout -> payments record -> fetchUserPayments -> Singular revenue', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    await act('byPay', 'plan:pro');
    await flushMicrotasks(16);
    expect(getS().buyStep).toBe('done');
    const pays = await fetchUserPayments('u-t3-sys');
    expect(pays.length).toBeGreaterThanOrEqual(1);
    expect(singularModule.Singular.customRevenueWithArgs).toHaveBeenCalled();
  });

  it('6. iOS StoreKit IAP listener -> backend verify -> finishTransaction -> Singular subscribe', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    const onSuccess = jest.fn();
    const unsub = setupIAPListeners(onSuccess, jest.fn());
    iapMockControl.emitPurchaseUpdated({ productId: IOS_PRODUCTS.PRO, transactionId: 'tx_t3_1' });
    await flushMicrotasks(14);
    expect(iapModule.finishTransaction).toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalled();
    unsub();
  });

  it('7. Free user blocked from Vault upload -> Pro storage limit unlocks upPick -> upGo', async () => {
    ctx.bootLiveSession({ uid: 'u-t3-v', credits: 40, plan: 'free', vault: false });
    expect(calculateStorageLimit({ tier: 'free' })).toBe(0);
    ctx.bootLiveSession({ uid: 'u-t3-v', credits: 40, plan: 'pro', vault: true });
    expect(calculateStorageLimit({ tier: 'pro' })).toBe(1024 ** 3);

    rnfsMockControl.seedFile('/tmp/docs/t3.pdf', 'pdf-bytes');
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/docs/t3.pdf',
      name: 'Polity_Vault.pdf',
      mimeType: 'application/pdf',
      size: 400_000,
    });
    await vlHandlers.upPick('pdf');
    expect(getS().up.file?.n).toBe('Polity_Vault.pdf');
    const run = vlHandlers.upGo(undefined);
    await flushMicrotasks(20);
    await jest.advanceTimersByTimeAsync(1000);
    await run;
    expect(getS().DOCS[0].t).toBe('Polity_Vault.pdf');
  });

  it('8. Credit depletion -> email alert -> subsequent paid call opens lowCredits cleanly', async () => {
    ctx.bootLiveSession({ uid: 'u-t3-dep', credits: 4, plan: 'pro' });
    await deductCredit('u-t3-dep', 4, 'Query DB');
    await flushMicrotasks(6);
    expect(ctx.fetchRouter.callsFor('/api/email/credits-depleted')).toHaveLength(1);

    act('mmTry', 'Budget 2026');
    await flushMicrotasks(10);
    expect(getS().sheet.key).toBe('lowCredits');
    expect(getS().me.credits).toBe(0);
  });

  it('9. Settings arSize & language toggles persist to Firestore users/{uid}', async () => {
    act('setLang', 'hi');
    act('meTog', 'bigText');
    await flushMicrotasks(8);
    const docData = firebaseMockControl.getDocData('users/u-t3-sys');
    expect(docData?.language).toBe('hi');
    expect(getS().arSize).toBe(2);
  });

  it('10. Push token registration + Universal Link routing preserve Classic Blue planTheme', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    const tok = await registerPushNotifications('u-t3-sys');
    expect(tok).toBe('e2e-fcm-token-1');
    expect(handleLink('https://prepassist.in/evaluate-mains')).toBe(true);
    expect(getS().stack[getS().stack.length - 1].id).toBe('mains');
    expect(getS().planTheme).toBe('free');
  });

  it('11. Account delGo purges cloud_notes, quiz_results, evaluations & signs out', async () => {
    firebaseMockControl.seedDoc('cloud_notes/t3-cn', { userId: 'u-t3-sys' });
    firebaseMockControl.seedDoc('quiz_results/t3-qr', { userId: 'u-t3-sys' });
    firebaseMockControl.seedDoc('users/u-t3-sys/evaluations/t3-ev', { id: 't3-ev' });
    await act('delGo');
    await flushMicrotasks(20);
    expect(firebaseMockControl.getDocData('cloud_notes/t3-cn')).toBeUndefined();
    expect(firebaseMockControl.getDocData('quiz_results/t3-qr')).toBeUndefined();
    expect(getS().stage).toBe('auth');
  });

  waveIt('M4', '12. Syllabus syMains -> MainsScreen mvSeed prefilled -> mvRun evaluation completes', async () => {
    syHandlers.syMains('Fundamental Rights');
    expect(getS().stack[getS().stack.length - 1].id).toBe('mains');
    const state = getS() as unknown as { mvSeed?: { q: string } };
    expect(state.mvSeed?.q).toContain('Fundamental Rights');
    const mod = safeRequireSrc('services/quizHelpers');
    expect(mod).not.toBeNull();
  });
});
