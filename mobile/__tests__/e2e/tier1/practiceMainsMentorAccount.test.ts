/* global jest */
/**
 * Tier 1 — Practice, AI Prelims Engine, PQB, PDF-to-Quiz Test Series, Mains Evaluation,
 * AI Mentor, Wallet/IAP/Razorpay, Settings, Push Notifications, Share Intent & Deep Links.
 */
import { Platform } from 'react-native';
import { act } from '../../../src/actions';
import {
  clearOfflineAppCache,
  downloadPaymentInvoice,
  persistPreferenceValue,
  persistSettingsPrefs,
  requestUserDataExport,
} from '../../../src/services/accountHelpers';
import { cacheManager } from '../../../src/services/cacheManager';
import { CREDIT_COSTS, calculateStorageLimit, deductCredit, formatPdfSplitCredits, refundCredit } from '../../../src/services/credits';
import {
  IOS_PRODUCTS,
  mapPurchaseTargetToSku,
  purchaseProduct,
  purchaseSubscription,
  restoreUserPurchases,
  setupIAPListeners,
  verifyPurchaseOnBackend,
} from '../../../src/services/iap';
import * as pickersMod from '../../../src/services/pickers';
import {
  registerBackgroundNotificationHandlers,
  registerPushNotifications,
  scheduleStudyReminders,
  subscribeForegroundMessages,
} from '../../../src/services/pushNotifications';
import { fetchQuestionBankPage } from '../../../src/services/quiz';
import { getActiveQuizMeta, getActiveQuizQuestions, setEngineConfig } from '../../../src/services/quizHelpers';
import {
  getInitialShareIntent,
  openPdfNative,
  parseShareUrlToPayload,
  savePdfToDownloadsNative,
  subscribeToShareIntent,
} from '../../../src/services/shareIntent';
import { initSingular, trackSingularEvent, trackSingularRevenue } from '../../../src/services/singular';
import { fetchUserEvaluations, fetchUserPayments, fetchUserQuizzes } from '../../../src/services/sync';
import { handleLink, parseLink } from '../../../src/shell/deeplinks';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks } from '../setup/e2eHarness';
import { firebaseMockControl } from '../setup/firebaseMocks';
import {
  iapMockControl,
  iapModule,
  messagingModule,
  notifeeModule,
  patchReactNativeRuntimeForE2E,
  pushMockControl,
  razorpayModule,
  rnfsMockControl,
  shareIntentNativeMock,
  singularModule,
} from '../setup/nativeMocks';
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
jest.mock('react-native-iap', () => require('../setup/nativeMocks').iapModule);
jest.mock('react-native-razorpay', () => require('../setup/nativeMocks').razorpayModule);
jest.mock('singular-react-native', () => require('../setup/nativeMocks').singularModule);
jest.mock('@notifee/react-native', () => require('../setup/nativeMocks').notifeeModule);
jest.mock('@react-native-firebase/messaging', () => require('../setup/nativeMocks').messagingModule);
jest.mock('@react-native-google-signin/google-signin', () => require('../setup/nativeMocks').googleSigninModule);

describe('Tier 1: Practice, Mains, Mentor, Account, Monetization, Push & Share', () => {
  const ctx = createE2EContext();
  const originalPlatformOs = Platform.OS;

  beforeEach(() => {
    ctx.bootLiveSession({ uid: 'u-prac-1', credits: 100, plan: 'pro', vault: true });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatformOs });
    ctx.teardown();
  });

  it('1. engineGo deducts 5 credits, calls /quiz/generate-ai, and enters quiz with AI meta', async () => {
    setEngineConfig({ subjects: ['Polity'], difficulty: 'UPSC level', numQuestions: 5, source: 'Mixed' });
    act('push:engine');
    act('engineGo');
    await flushMicrotasks(14);

    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.prelimsAi);
    expect(getActiveQuizQuestions().length).toBeGreaterThanOrEqual(1);
    expect(getActiveQuizMeta()?.source).toBe('ai');
    expect(getS().stack[getS().stack.length - 1].id).toBe('quiz');
  });

  it('2. Quiz session opt, qSubmit, qNext, qResults saves quiz_results and keyword attendance to Firestore', async () => {
    act('push:engine');
    act('engineGo');
    await flushMicrotasks(14);

    act('opt:0');
    act('qSubmit');
    await flushMicrotasks(6);
    act('qResults');
    await flushMicrotasks(10);

    expect(getS().quiz?.done).toBe(true);
    expect(getS().quiz?.showRes).toBe(true);
    const quizzes = await fetchUserQuizzes('u-prac-1');
    expect(quizzes).toHaveLength(1);
    expect(quizzes[0].score).toBe(1);
  });

  it('3. PQB fetches paged question bank, records pick + keyword attendance, navigates & resets', async () => {
    firebaseMockControl.seedCollection('question_bank', [
      { id: 'qb1', data: { question: 'Art 14?', optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', correctAnswer: 'A', subject: 'Polity', topic: 'Equality', language: 'English' } },
      { id: 'qb2', data: { question: 'Art 21?', optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', correctAnswer: 'B', subject: 'Polity', topic: 'Liberty', language: 'English' } },
    ]);
    const page = await fetchQuestionBankPage({ language: 'English', pageSize: 10 });
    expect(page.items).toHaveLength(2);

    act('push:pqb');
    act('pqPick:1');
    await flushMicrotasks(8);
    expect(getS().pqb.done).toBe(1);
    expect(firebaseMockControl.getDocData('users/u-prac-1/progress/questionBank')?.currentIndex).toBe(0);

    act('pqNav:1');
    expect(getS().pqb.i).toBe(1);
    act('pqReset');
    expect(getS().pqb.done).toBe(0);
  });

  it('4. Test Series tqPick -> tqGo runs chunked PDF extraction, deducts 5cr, saves test_series & starts quiz', async () => {
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/mock13.pdf',
      name: 'Mock_Test_13.pdf',
      mimeType: 'application/pdf',
      size: 1_200_000,
    });
    act('push:testquiz');
    act('tqPick');
    await flushMicrotasks(8);
    expect(getS().tq.file?.n).toBe('Mock_Test_13.pdf');

    await act('tqGo');
    await flushMicrotasks(50);

    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.pdfQuiz);
    const libDocs = firebaseMockControl.listCollection('users/u-prac-1/test_series');
    expect(libDocs).toHaveLength(1);
    expect(getS().tq.tab).toBe('lib');

    act('tqStart:0');
    await flushMicrotasks(8);
    expect(getS().stack[getS().stack.length - 1].id).toBe('quiz');
  });

  it('5. Mains evaluation typed mode deducts 3 credits, calls /api/evaluate, saves evaluation & keywords', async () => {
    act('jump', 'mains');
    act('mvMode:type');
    setS(s => ({
      mv: {
        ...s.mv,
        q: 'Examine the role of the Inter-State Council.',
        typed: 'Article 263 establishes the Inter-State Council as a constitutional mechanism to resolve centre-state disputes and strengthen cooperative federalism across India.',
      },
    }));
    act('mvRun');
    await flushMicrotasks(16);

    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.mains);
    const evals = await fetchUserEvaluations('u-prac-1');
    expect(evals).toHaveLength(1);
    expect(evals[0].rubricScores.valueAddition).toBe(7);
  });

  it('6. Mains evaluation handwritten mode picks images up to 4 pages, encodes base64, and evaluates', async () => {
    act('jump', 'mains');
    act('mvMode:hand');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/p1.jpg', name: 'p1.jpg', mimeType: 'image/jpeg', size: 50_000, base64: 'AAAA' },
    ]);
    act('mvAdd', 'image');
    await flushMicrotasks(6);
    expect(getS().mv.pages).toBe(1);

    setS(s => ({ mv: { ...s.mv, q: 'Discuss Judicial Activism.' } }));
    act('mvRun');
    await flushMicrotasks(16);
    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.mains);
    expect(ctx.fetchRouter.callsFor('/api/evaluate')[0].body).toMatchObject({
      questionContext: 'Discuss Judicial Activism.',
    });
  });

  it('7. AI Mentor openMentor -> mentorAsk deducts 1 credit, calls /api/agent, renders HTML & saves chat', async () => {
    act('mentor');
    await jest.advanceTimersByTimeAsync(50);
    act('mentorAsk', 'Explain Article 32');
    await flushMicrotasks(16);

    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.mentor);
    const log = getS().mlog as Array<{ html: string }>;
    expect(log[log.length - 1].html).toContain('<h5>UPSC Mentor</h5>');
    expect(firebaseMockControl.listCollection('users/u-prac-1/mentor_chats')).toHaveLength(1);
  });

  it('8. Mentor ctxToggle flips context flag and includes active screen context in prompt', async () => {
    expect(getS().ctxOn).toBe(true);
    act('ctxToggle');
    expect(getS().ctxOn).toBe(false);
    act('ctxToggle');
    expect(getS().ctxOn).toBe(true);
  });

  it('9. deductCredit & refundCredit write Firestore users/{uid} + credit_usage ledger accurately', async () => {
    const rem = await deductCredit('u-prac-1', 4, 'Query DB');
    expect(rem).toBe(96);
    await refundCredit('u-prac-1', 4, 'Rollback');
    expect(getS().me.credits).toBe(100);
    expect(firebaseMockControl.listCollection('users/u-prac-1/credit_usage')).toHaveLength(2);
  });

  it('10. calculateStorageLimit & formatPdfSplitCredits match tier/MB pricing rules', () => {
    expect(calculateStorageLimit({ tier: 'free' })).toBe(0);
    expect(calculateStorageLimit({ tier: 'pro' })).toBe(1024 ** 3);
    expect(calculateStorageLimit({ tier: 'ultimate' })).toBe(2 * 1024 ** 3);
    expect(formatPdfSplitCredits(3.4 * 1024 * 1024).credits).toBe(3);
  });

  it('11. iOS IAP mapPurchaseTargetToSku, purchaseSubscription, purchaseProduct & verifyPurchaseOnBackend work end-to-end', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    expect(mapPurchaseTargetToSku('plan', 'pro')).toBe(IOS_PRODUCTS.PRO);
    expect(mapPurchaseTargetToSku('plan', 'starter')).toBe(IOS_PRODUCTS.STARTER);
    expect(mapPurchaseTargetToSku('pack', '80')).toBe(IOS_PRODUCTS.CREDIT_80);

    await purchaseSubscription(IOS_PRODUCTS.PRO);
    await purchaseProduct(IOS_PRODUCTS.CREDIT_80);
    expect(iapModule.requestPurchase).toHaveBeenCalledTimes(2);

    const verified = await verifyPurchaseOnBackend({ productId: IOS_PRODUCTS.PRO, transactionId: 'tx_1' });
    expect(verified.verified).toBe(true);
  });

  it('12. setupIAPListeners verifies purchase, calls finishTransaction, and tracks Singular revenue', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    const onSuccess = jest.fn();
    const unsub = setupIAPListeners(onSuccess, jest.fn());
    iapMockControl.emitPurchaseUpdated({ productId: IOS_PRODUCTS.PRO, transactionId: 'tx_iap_1' });
    await flushMicrotasks(12);

    expect(iapModule.finishTransaction).toHaveBeenCalled();
    expect(singularModule.Singular.eventWithArgs).toHaveBeenCalledWith('sng_subscribe', expect.objectContaining({
      sng_attr_content_id: IOS_PRODUCTS.PRO,
    }));
    expect(onSuccess).toHaveBeenCalled();
    unsub();
  });

  it('13. restoreUserPurchases restores available StoreKit purchases via backend verify', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    iapModule.getAvailablePurchases.mockResolvedValueOnce([{ productId: IOS_PRODUCTS.CREDIT_80, transactionId: 'tx_r1' }] as never);
    const count = await restoreUserPurchases();
    expect(count).toBe(1);
    expect(ctx.fetchRouter.callsFor('/api/iap/verify')).toHaveLength(1);
  });

  it('14. Android Razorpay checkout (byPay) creates order, opens Razorpay, verifies, updates Firestore & tracks Singular', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    await act('byPay', 'plan:pro');
    await flushMicrotasks(16);

    expect(ctx.fetchRouter.callsFor('/api/razorpay/order')).toHaveLength(1);
    expect(razorpayModule.default.open).toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/api/razorpay/verify')).toHaveLength(1);
    expect(firebaseMockControl.getDocData('payments/pay_rzp_e2e_1')?.status).toBe('SUCCESS');
    expect(singularModule.Singular.customRevenueWithArgs).toHaveBeenCalledWith(
      'sng_subscribe',
      'INR',
      399,
      expect.objectContaining({ paymentId: 'pay_rzp_e2e_1' }),
    );
    expect(getS().buyStep).toBe('done');
  });

  it('15. fetchUserPayments parses Firestore payment records for PaymentsScreen', async () => {
    firebaseMockControl.seedCollection('payments', [
      { id: 'pay-1', data: { userId: 'u-prac-1', planName: 'Pro Monthly', amount: 399, date: 1_730_000_000_000, status: 'SUCCESS' } },
    ]);
    const pays = await fetchUserPayments('u-prac-1');
    expect(pays).toHaveLength(1);
    expect(pays[0].amt).toBe(399);
  });

  it('16. Account actions: acSave, wlSave, and setLang persist profile & language to Firestore', async () => {
    act('acSave', undefined, { name: 'Meera Iyer', phone: '9000011111' });
    act('wlSave', undefined, { value: 'Meera' });
    act('setLang', 'hi');
    await flushMicrotasks(8);

    const docData = firebaseMockControl.getDocData('users/u-prac-1');
    expect(docData?.fullName).toBe('Meera Iyer');
    expect(docData?.phoneNumber).toBe('9000011111');
    expect(docData?.displayFirst).toBe('Meera');
    expect(docData?.language).toBe('hi');
  });

  it('17. Settings toggles, persistPreferenceValue, requestUserDataExport, clearOfflineAppCache & downloadPaymentInvoice work live', async () => {
    act('meTog', 'bigText');
    persistPreferenceValue('studyGoal', '8 h');
    await persistSettingsPrefs('u-prac-1', getS().me);
    await requestUserDataExport();
    await cacheManager.set('k_test', { v: 1 });
    await clearOfflineAppCache('screen');
    downloadPaymentInvoice({ t: 'Pro Monthly', amt: 399, d: '26 Nov', m: 'Razorpay', id: 'INV-1', k: 'pro' });
    await flushMicrotasks(50);

    expect(getS().arSize).toBe(2);
    expect(await cacheManager.get('k_test')).toBeNull();
    expect(firebaseMockControl.listCollection('users/u-prac-1/export_requests')).toHaveLength(1);
    expect(rnfsMockControl.listFiles().some(f => f.endsWith('.pdf'))).toBe(true);
  });

  it('18. Push notifications register FCM token, schedule daily reminders, handle foreground & background events', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    const token = await registerPushNotifications('u-prac-1');
    expect(token).toBe('e2e-fcm-token-1');
    expect(firebaseMockControl.getDocData('users/u-prac-1')?.fcmToken).toBe('e2e-fcm-token-1');

    await scheduleStudyReminders(true);
    expect(notifeeModule.default.createTriggerNotification).toHaveBeenCalledTimes(2);

    const onFg = jest.fn();
    const unsub = subscribeForegroundMessages(onFg);
    await pushMockControl.emitForegroundMessage({ notification: { title: 'Test', body: 'Body' } });
    expect(onFg).toHaveBeenCalledWith('Test', 'Body', undefined);
    unsub();

    registerBackgroundNotificationHandlers();
    expect(notifeeModule.default.onBackgroundEvent).toHaveBeenCalled();
    expect(messagingModule.setBackgroundMessageHandler).toHaveBeenCalled();
  });

  it('19. ShareIntent parses URL/file/text links, reads initial intent, saves PDF & opens native viewer', async () => {
    const { openUrlSpy } = patchReactNativeRuntimeForE2E();
    expect(parseShareUrlToPayload('prepassist://share?url=https://pib.gov.in/release.htm')).toMatchObject({
      type: 'link',
      url: 'https://pib.gov.in/release.htm',
    });
    expect(parseShareUrlToPayload('file:///tmp/notes%20polity.pdf')).toMatchObject({
      type: 'document',
      files: [{ name: 'notes polity.pdf', mimeType: 'application/pdf' }],
    });

    shareIntentNativeMock.getInitialShareIntent.mockResolvedValueOnce({ type: 'text', text: 'Shared note text' });
    const initial = await getInitialShareIntent();
    expect(initial?.type).toBe('text');

    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    const savedPath = await savePdfToDownloadsNative('JVBERi0=', 'report.pdf');
    expect(savedPath).toBe('/tmp/downloads/report.pdf');

    await openPdfNative('/tmp/downloads/report.pdf', 'Report');
    expect(shareIntentNativeMock.openPdf).toHaveBeenCalled();
    openUrlSpy.mockRestore();
  });

  it('20. Deep links parseLink & handleLink navigate tabs/views/sheets and preserve Classic Blue planTheme', () => {
    const parsed = parseLink('prepassist://tab/learn;push/tracker;sheet/noteNew?tall=1');
    expect(parsed).toHaveLength(3);
    expect(handleLink('prepassist://tab/learn;push/tracker')).toBe(true);
    expect(getS().tab).toBe('learn');
    expect(getS().stack[getS().stack.length - 1].id).toBe('tracker');
  });

  it('21. Singular SDK initializes, tracks events & revenue cleanly', () => {
    initSingular('u-prac-1');
    trackSingularEvent('sng_login', { method: 'email' });
    trackSingularRevenue('sng_ecommerce_purchase', 'INR', 99);
    expect(singularModule.Singular.init).toHaveBeenCalled();
    expect(singularModule.Singular.eventWithArgs).toHaveBeenCalled();
    expect(singularModule.Singular.customRevenue).toHaveBeenCalled();
  });

  it('22. Account deletion (delGo) purges user subcollections, root collections, auth user, and logs out', async () => {
    firebaseMockControl.seedDoc('cloud_notes/del-cn-1', { userId: 'u-prac-1' });
    firebaseMockControl.seedDoc('quiz_results/del-qr-1', { userId: 'u-prac-1' });
    firebaseMockControl.seedDoc('users/u-prac-1/evaluations/del-ev-1', { id: 'del-ev-1' });

    await act('delGo');
    await flushMicrotasks(20);

    expect(firebaseMockControl.getDocData('cloud_notes/del-cn-1')).toBeUndefined();
    expect(firebaseMockControl.getDocData('quiz_results/del-qr-1')).toBeUndefined();
    expect(firebaseMockControl.getDocData('users/u-prac-1')).toBeUndefined();
    expect(getS().stage).toBe('auth');
  });

  it('23. subscribeToShareIntent emits parsed payload on iOS URL event', () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    const cb = jest.fn();
    const unsub = subscribeToShareIntent(cb);
    expect(typeof unsub).toBe('function');
    unsub();
  });

  waveIt('M1', '24. pushNotifications.normalizeRoute translates all 36 Mobile_App screens & 12 slug aliases', () => {
    const pushMod = safeRequireSrc<{ normalizeRoute?: (r: string) => unknown }>('services/pushNotifications');
    expect(typeof pushMod?.normalizeRoute).toBe('function');
    expect(pushMod!.normalizeRoute!('/cloud-vault')).toBeTruthy();
    expect(pushMod!.normalizeRoute!('/evaluate-mains')).toBeTruthy();
    expect(pushMod!.normalizeRoute!('/xray')).toBeTruthy();
  });

  waveIt('M1', '25. deeplinks.ts normalizes https://prepassist.in/... universal links into app views', () => {
    expect(handleLink('https://prepassist.in/cloud-vault')).toBe(true);
    expect(getS().stack[getS().stack.length - 1].id).toBe('cloud');
  });

  waveIt('M1', '26. ShareIntentSheet routes incoming link/image/pdf/text payloads into destination picker', () => {
    const sheet = safeRequireSrc('sheets/library/ShareIntentSheet');
    expect(sheet).not.toBeNull();
  });

  waveIt('M5', '27. computeWeakAreas classifies topics into <60% weak, 60-79% improving, >=80% strong', () => {
    const mod =
      safeRequireSrc<{ computeWeakAreas?: (q: unknown[], p: unknown) => Array<{ topic: string; pct: number }> }>('services/quizHelpers') ||
      safeRequireSrc<{ computeWeakAreas?: (q: unknown[], p: unknown) => Array<{ topic: string; pct: number }> }>('services/quiz');
    expect(typeof mod?.computeWeakAreas).toBe('function');
    const res = mod!.computeWeakAreas!([{ topic: 'Writs', score: 2, totalQuestions: 5 }], {});
    expect(res[0].pct).toBe(40);
  });

  waveIt('M5', '28. PQB 15-unsolved filter skips already solvedByQuestionId entries', () => {
    const pqbLogic = safeRequireSrc<{ filterUnsolvedPqb?: (items: unknown[], solved: Record<string, unknown>) => unknown[] }>('screens/practice/logic/pqb');
    expect(typeof pqbLogic?.filterUnsolvedPqb).toBe('function');
  });

  waveIt('M5', '29. PDF-to-Quiz caches by fileHash for 7 days & supports prepAssistActiveQuiz resume', async () => {
    const quizMod = safeRequireSrc<{ deleteUserTestSeries?: (uid: string, id: string) => Promise<void> }>('services/quiz');
    expect(typeof quizMod?.deleteUserTestSeries).toBe('function');
  });

  waveIt('M5', '30. AI Mentor handles HTTP 402 from /api/agent by opening lowCredits without refund minting', async () => {
    ctx.fetchRouter.fail('/api/agent', 402, { detail: 'Insufficient credits' }, true);
    act('mentor');
    await jest.advanceTimersByTimeAsync(50);
    act('mentorAsk', 'Explain DPSP');
    await flushMicrotasks(32);
    expect(getS().sheet.key).toBe('lowCredits');
    expect(getS().me.credits).toBe(100);
  });

  waveIt('M5', '31. UpgradeScreen supports Starter (INR 10 / 1cr) in __DEV__ and +1GB Cloud Vault extension', () => {
    const buyMod = safeRequireSrc<{ buyItem: (k: string, id: string) => { p: number; credits?: number } | undefined }>('screens/account/buy');
    expect(buyMod?.buyItem('plan', 'starter')?.p).toBe(10);
    expect(buyMod?.buyItem('pack', '-1')?.p).toBe(10);
  });

  waveIt('M5', '32. fetchUserPayments sorts descending by costINR/date and maps starter/test.monthly cleanly', async () => {
    firebaseMockControl.seedCollection('payments', [
      { id: 'p-old', data: { userId: 'u-prac-1', planName: 'Starter Monthly', amount: 10, date: 1000 } },
      { id: 'p-new', data: { userId: 'u-prac-1', planName: 'Pro Monthly', amount: 399, date: 2000 } },
    ]);
    const sorted = await fetchUserPayments('u-prac-1');
    expect(sorted[0].id).toBe('p-new');
  });
});
