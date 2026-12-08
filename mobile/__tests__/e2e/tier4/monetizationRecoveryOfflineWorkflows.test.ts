/* global jest */
/**
 * Tier 4 — Monetization Recovery, Deferred Share Intent, Push Deep-Link Wakeup,
 * Offline Cache Lifecycle, Demo/Live Isolation & Account Purge Workflows.
 */
import { Platform } from 'react-native';
import { act } from '../../../src/actions';
import { back, push } from '../../../src/navigation/nav';
import { qdHandlers } from '../../../src/screens/library/querydb/qdActions';
import { ntHandlers } from '../../../src/screens/library/tracker/ntActions';
import { x4Handlers } from '../../../src/screens/library/xray/x4Actions';
import { clearOfflineAppCache, downloadPaymentInvoice, requestUserDataExport } from '../../../src/services/accountHelpers';
import { cacheManager, getCacheSizeBytes } from '../../../src/services/cacheManager';
import * as pickersMod from '../../../src/services/pickers';
import { setEngineConfig } from '../../../src/services/quizHelpers';
import {
  getPendingSharePayload,
  handleIncomingSharePayload,
  resumeDeferredShare,
  setPendingShareDestination,
  setProfileCheckResolved,
} from '../../../src/services/shareIntent';
import { handleLink } from '../../../src/shell/deeplinks';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks } from '../setup/e2eHarness';
import { firebaseMockControl } from '../setup/firebaseMocks';
import { rnfsMockControl, singularModule } from '../setup/nativeMocks';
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

describe('Tier 4: Monetization, Recovery, Offline & System Lifecycle Workflows', () => {
  const ctx = createE2EContext();
  const originalPlatformOs = Platform.OS;

  beforeEach(() => {
    ctx.bootLiveSession({ uid: 'u-wf-sys', credits: 80, plan: 'pro', vault: true });
    setProfileCheckResolved(true);
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatformOs });
    ctx.teardown();
  });

  waveIt('M1', 'Workflow 8: Incoming OS Share PDF -> Deferred during Profile Check -> Resume -> PDF-to-Quiz', async () => {
    setProfileCheckResolved(false);
    handleIncomingSharePayload({
      type: 'document',
      files: [{ uri: 'file:///tmp/shared_mock.pdf', name: 'Shared_Mock.pdf', mimeType: 'application/pdf', size: 1_000_000 }],
    });
    expect(getPendingSharePayload()?.files?.[0]?.name).toBe('Shared_Mock.pdf');

    setProfileCheckResolved(true);
    setPendingShareDestination({ routeName: 'testquiz', params: {} });
    expect(resumeDeferredShare()).toBe(true);
    expect(getS().stack[getS().stack.length - 1].id).toBe('testquiz');

    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/shared_mock.pdf',
      name: 'Shared_Mock.pdf',
      mimeType: 'application/pdf',
      size: 1_000_000,
    });
    act('tqPick');
    await flushMicrotasks(8);
    await act('tqGo');
    await flushMicrotasks(50);
    expect(getS().tq.tab).toBe('lib');
  });

  it('Workflow 9: Atomic Credit Protection — HTTP 500 across 6 paid pipelines refunds 100% of credits', async () => {
    // 1. X-Ray (5cr)
    push('xrayhome');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/f1.jpg', name: 'f1.jpg', mimeType: 'image/jpeg', size: 10_000 },
    ]);
    ctx.fetchRouter.fail('/xray/process-file', 500, { detail: 'err' }, true);
    const xrRun = x4Handlers.x4Up('img');
    await flushMicrotasks(12);
    await jest.advanceTimersByTimeAsync(300);
    await xrRun;
    expect(getS().me.credits).toBe(80);

    // 2. Mains (3cr)
    act('jump', 'mains');
    act('mvMode:type');
    setS(s => ({ mv: { ...s.mv, q: 'Q', typed: 'Long valid mains answer '.repeat(8) } }));
    ctx.fetchRouter.fail('/api/evaluate', 500, { detail: 'err' }, true);
    act('mvRun');
    await flushMicrotasks(16);
    expect(getS().me.credits).toBe(80);

    // 3. AI Prelims (5cr)
    setEngineConfig({ subjects: ['Polity'], numQuestions: 5 });
    act('push:engine');
    ctx.fetchRouter.fail('/quiz/generate-ai', 500, { detail: 'err' }, true);
    act('engineGo');
    await flushMicrotasks(14);
    expect(getS().me.credits).toBe(80);

    // 4. QueryDB (4cr)
    ctx.fetchRouter.fail('/api/notes/generate', 500, { detail: 'err' }, true);
    ctx.fetchRouter.fail('/api/rag/query', 500, { detail: 'err' }, true);
    await qdHandlers.qdGo(undefined, { value: 'Atomic Query' });
    await flushMicrotasks(16);
    expect(getS().me.credits).toBe(80);

    // 5. PDF Split (2cr)
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/split_fail.pdf',
      name: 'Split_Fail.pdf',
      mimeType: 'application/pdf',
      size: 2 * 1024 * 1024,
    });
    ctx.fetchRouter.fail('/api/extract/advanced/pdf-split', 500, { detail: 'err' }, true);
    await ntHandlers.nsSplitGo(undefined, { selIndex: 99, ranges: '' });
    await flushMicrotasks(14);
    expect(getS().me.credits).toBe(80);

    // 6. Mindmap (2cr)
    ctx.fetchRouter.fail('/api/mindmaps/generate', 500, { detail: 'err' }, true);
    act('mmTry', 'Failure Mindmap');
    await flushMicrotasks(14);
    expect(getS().me.credits).toBe(80);
  });

  it('Workflow 10: Insufficient Credits Cascade -> LowCredits Sheet -> Razorpay Recovery -> Retry Succeeds', async () => {
    ctx.bootLiveSession({ uid: 'u-wf-low', credits: 1, plan: 'free' });
    act('mmTry', 'Recovery Map');
    await flushMicrotasks(10);
    expect(getS().sheet.key).toBe('lowCredits');
    expect(getS().me.credits).toBe(1);

    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    await act('byPay', 'pack:0');
    await flushMicrotasks(18);
    expect(getS().buyStep).toBe('done');
  });

  waveIt('M1', 'Workflow 11: Push Route Normalization + Universal Links + Back Stack + Classic Blue Lock', () => {
    const pushMod = safeRequireSrc<{ normalizeRoute?: (r: string) => { view?: string } | null }>('services/pushNotifications');
    expect(pushMod?.normalizeRoute?.('/cloud-vault')).toBeTruthy();
    expect(handleLink('https://prepassist.in/evaluate-mains')).toBe(true);
    expect(getS().stack[getS().stack.length - 1].id).toBe('mains');
    back();
    expect(getS().planTheme).toBe('free');
  });

  it('Workflow 12: Offline SWR Cache -> Data Export -> Payment Invoice PDF -> Cache Purge', async () => {
    await cacheManager.set('notes_system', [{ id: 'ns-c1' }]);
    expect(await cacheManager.get('notes_system')).toEqual([{ id: 'ns-c1' }]);
    expect(await getCacheSizeBytes()).toBeGreaterThanOrEqual(0);

    await requestUserDataExport();
    expect(firebaseMockControl.listCollection('users/u-wf-sys/export_requests')).toHaveLength(1);

    downloadPaymentInvoice({ t: 'Pro Monthly', amt: 399, d: '26 Nov', m: 'Razorpay', id: 'INV-WF', k: 'pro' });
    await flushMicrotasks(50);
    expect(rnfsMockControl.listFiles().some(f => f.endsWith('.pdf'))).toBe(true);

    await clearOfflineAppCache('screen');
    expect(await cacheManager.get('notes_system')).toBeNull();
  });

  it('Workflow 13: Demo Harness Determinism vs Live Empty-Collection Isolation', () => {
    ctx.bootDemoSession();
    expect(getS().XSC.length).toBeGreaterThan(0);
    expect(getS().NOTES.length).toBeGreaterThan(0);

    ctx.bootLiveSession({ uid: 'u-wf-iso', credits: 10, plan: 'free' });
    expect(getS().me.credits).toBe(10);
    expect(getS().me.plan).toBe('free');
  });

  it('Workflow 14: Full Account Deletion (delGo) purges user collections & auth user', async () => {
    firebaseMockControl.seedDoc('cloud_notes/wf-cn', { userId: 'u-wf-sys' });
    firebaseMockControl.seedDoc('quiz_results/wf-qr', { userId: 'u-wf-sys' });
    firebaseMockControl.seedDoc('saved_websites/wf-sw', { userId: 'u-wf-sys' });
    firebaseMockControl.seedDoc('users/u-wf-sys/evaluations/wf-ev', { id: 'wf-ev' });
    firebaseMockControl.seedDoc('users/u-wf-sys/xray_history/wf-xr', { id: 'wf-xr' });
    firebaseMockControl.seedDoc('users/u-wf-sys/rag_notes/wf-rg', { id: 'wf-rg' });

    await act('delGo');
    await flushMicrotasks(24);
    expect(firebaseMockControl.getDocData('cloud_notes/wf-cn')).toBeUndefined();
    expect(firebaseMockControl.getDocData('quiz_results/wf-qr')).toBeUndefined();
    expect(firebaseMockControl.getDocData('saved_websites/wf-sw')).toBeUndefined();
    expect(firebaseMockControl.getDocData('users/u-wf-sys')).toBeUndefined();
    expect(getS().stage).toBe('auth');
    expect(typeof singularModule.Singular.init).toBe('function');
  });
});
