/* global jest */
/**
 * Tier 5 — White-Box Adversarial, Boundary, Guard-Order & Race-Condition Hardening (M1–M5).
 * Tests pre-deduction validation, cache/idempotency invariants, zero-state isolation,
 * listener teardown, and HTTP 402/500 credit atomicity without modifying `src/`.
 */
import React from 'react';
import { act as rendererAct } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act } from '../../../src/actions';
import { FOLDERS as CORE_FOLDERS } from '../../../src/data/tracker';
import { closeSheet, go, push } from '../../../src/navigation/nav';
import UpgradeView from '../../../src/screens/account/UpgradeScreen';
import { nsHandlers } from '../../../src/screens/library/notes/nsActions';
import { syExam, sySprint } from '../../../src/screens/library/syllabus/syActions';
import { getAttendanceBreakdown } from '../../../src/screens/library/syllabus/syl';
import { deleteCustomFolder } from '../../../src/screens/library/tracker/nt';
import { clearStagedSplitShareFile, ntHandlers } from '../../../src/screens/library/tracker/ntActions';
import { x4Handlers } from '../../../src/screens/library/xray/x4Actions';
import { filterUnsolvedPqb } from '../../../src/screens/practice/logic/pqb';
import PqbView from '../../../src/screens/practice/PqbScreen';
import CalendarView from '../../../src/screens/study/CalendarScreen';
import { extractSavedLinks, validateArticleContent } from '../../../src/screens/study/maps/handlers';
import NoteView from '../../../src/screens/study/NoteScreen';
import { Progress } from '../../../src/screens/tabs/home/HomeParts';
import {
  getLiveFlashDeck,
  getLiveMindmapById,
  getLiveNotesSystem,
  setLiveFlashDeck,
  setLiveMindmap,
  setLiveNotesSystem,
  startBootstrap,
  teardownUserListeners,
} from '../../../src/services/bootstrap';
import { cacheManager } from '../../../src/services/cacheManager';
import * as creditsMod from '../../../src/services/credits';
import { CREDIT_COSTS, calculateStorageLimit, formatPdfSplitCredits } from '../../../src/services/credits';
import * as pickersMod from '../../../src/services/pickers';
import * as quizMod from '../../../src/services/quiz';
import { addMainsPageFile, clearMainsPageFiles, isUsingLivePqb, setTqPickedFile } from '../../../src/services/quizHelpers';
import { fetchRagHistory, saveRagHistory } from '../../../src/services/rag_history';
import { getCurrentUid, setDemoHarnessOverride, setSessionUid } from '../../../src/services/session';
import {
  checkForegroundShareIntent,
  getPendingSharePayload,
  handleIncomingSharePayload,
  isWithinShareCooldown,
  markShareDispatched,
  resetShareIntentState,
  setProfileCheckResolved,
} from '../../../src/services/shareIntent';
import { computeLiveStreak, computeLiveWeekBars } from '../../../src/services/studyHelpers';
import { getS, setS } from '../../../src/store';
import { createE2EContext, E2E_DEFAULT_CLOCK, flatTexts, flushMicrotasks, mountE2E } from '../setup/e2eHarness';
import { createMockUser, firebaseMockControl } from '../setup/firebaseMocks';
import { singularModule } from '../setup/nativeMocks';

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

const MAX_100MB_PLUS_1 = 100 * 1024 * 1024 + 1;

describe('Tier 5: White-Box Adversarial & Race-Condition Hardening (M1–M5)', () => {
  const ctx = createE2EContext();

  beforeEach(async () => {
    await AsyncStorage.clear();
    resetShareIntentState();
    clearStagedSplitShareFile();
    ctx.bootLiveSession({ uid: 'u-t5', credits: 100, plan: 'pro', vault: true });
    setProfileCheckResolved(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    clearStagedSplitShareFile();
    resetShareIntentState();
    ctx.teardown();
  });

  // ===========================================================================
  // M1: Auth, Deferred Share, Logout Teardown, Folder Preservation
  // ===========================================================================

  it('1. [M1] Pre-login deferred share payload survives !snap.exists() -> AccountSheet completion -> resumeDeferredShare()', async () => {
    ctx.bootLiveSession({
      uid: 'u-t5-nosnap',
      credits: 10,
      plan: 'free',
      fullName: '',
      phone: '',
      seedFirestoreProfile: false,
    });
    setSessionUid(null);
    go('auth');
    setProfileCheckResolved(false);

    handleIncomingSharePayload({
      type: 'document',
      files: [{ uri: 'file:///tmp/prelogin_notes.pdf', name: 'PreLogin_Notes.pdf', mimeType: 'application/pdf', size: 120_000 }],
    });
    expect(getPendingSharePayload()?.files?.[0]?.name).toBe('PreLogin_Notes.pdf');
    expect(getS().sheet.on).toBe(false);

    // Log in with missing Firestore user doc (!snap.exists())
    const uid = 'u-t5-nosnap';
    setSessionUid(uid);
    go('app');
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid, displayName: '', phoneNumber: '' }));
    await jest.advanceTimersByTimeAsync(30);
    await flushMicrotasks(16);

    // !snap.exists() resolves share profile check and opens shareIntent without trapping user in AccountSheet
    await jest.advanceTimersByTimeAsync(25);
    expect(getS().me.profileIncomplete).toBe(false);
    expect(getS().sheet.key).toBe('shareIntent');
    expect(getS().sheet.on).toBe(true);
  });

  it('2. [M1] Duplicate share payload fingerprint suppressed across iOS temp URIs and within 4s cooldown', async () => {
    const firstPayload = {
      type: 'document' as const,
      files: [{ uri: 'file:///tmp/inbox-1001/GS_Notes.pdf', name: 'GS_Notes.pdf', mimeType: 'application/pdf', size: 4096 }],
    };
    handleIncomingSharePayload(firstPayload);
    expect(getS().sheet.key).toBe('shareIntent');

    markShareDispatched();
    closeSheet();
    expect(isWithinShareCooldown()).toBe(true);

    // Within 4s cooldown: checkForegroundShareIntent must no-op and duplicate fingerprint (new iOS temp URI) is suppressed
    await jest.advanceTimersByTimeAsync(1500);
    expect(isWithinShareCooldown()).toBe(true);
    await checkForegroundShareIntent();
    expect(getS().sheet.on).toBe(false);

    handleIncomingSharePayload({
      type: 'document',
      files: [{ uri: 'file:///tmp/inbox-9999/GS_Notes.pdf', name: 'GS_Notes.pdf', mimeType: 'application/pdf', size: 4096 }],
    });
    expect(getS().sheet.on).toBe(false);
    expect(getPendingSharePayload()).toBeNull();

    // After >4s cooldown, distinct payload can dispatch
    await jest.advanceTimersByTimeAsync(3000);
    expect(isWithinShareCooldown()).toBe(false);
    handleIncomingSharePayload({
      type: 'link',
      url: 'https://indianexpress.com/article/upsc-new',
    });
    expect(getS().sheet.key).toBe('shareIntent');
  });

  it('3. [M1] Logout clears Singular user details, runtime caches (teardownUserListeners), and store state', async () => {
    setLiveMindmap({ id: 'mm-adv-1', topic: 'Federalism', mapData: { title: 'Federalism' }, createdAt: 1000 });
    setLiveFlashDeck([{ id: 'fc-adv-1', topic: 'Polity', frontText: 'Q', backText: 'A', language: 'English' }]);
    setLiveNotesSystem([
      {
        id: 'ns-adv-1',
        title: 'Polity Compendium',
        subject: 'Polity',
        content: 'Body',
        pdfUrl: '',
        fileName: 'p.pdf',
        fileSizeBytes: 100,
        status: 'published',
        createdAt: '2026-11-26',
        updatedAt: '2026-11-26',
      },
    ]);
    setS(s => ({
      NT: { polity: [{ id: 'adv-logout-n1', s: 'polity', t: 'AdvLogoutNote', p: 'P', d: 'Today', ts: 1, star: false, ups: [], tags: [], merged: null }] },
      authF: { ...s.authF, inEmail: 'secret@prepassist.in', inPw: 'Secret123!' },
    }));

    await act('logout');
    await flushMicrotasks(14);

    expect(singularModule.Singular.unsetCustomUserId).toHaveBeenCalledTimes(1);
    expect(singularModule.Singular.clearUserDetails).toHaveBeenCalledTimes(1);
    expect(getCurrentUid()).toBeNull();
    expect(getLiveMindmapById('mm-adv-1')).toBeUndefined();
    expect(getLiveNotesSystem()).toEqual([]);
    expect(getS().stage).toBe('auth');
    expect((getS().NT.polity || []).some(n => n.id === 'adv-logout-n1')).toBe(false);
    expect(getS().authF.inEmail).toBe('');
    expect(getS().authF.inPw).toBe('');

    // Verify teardownUserListeners directly clears flashcard cache in live mode
    setDemoHarnessOverride(false);
    setSessionUid('u-t5');
    setLiveFlashDeck([{ id: 'fc-adv-2', topic: 'Economy', frontText: 'Q2', backText: 'A2', language: 'English' }]);
    expect(getLiveFlashDeck()).toHaveLength(1);
    teardownUserListeners();
    expect(getLiveFlashDeck()).toEqual([]);
  });

  it('4. [M1] CORE_FOLDERS preserved on empty/malformed Firestore customFolders & customSubjects and protected from delete', async () => {
    const uid = 'u-t5-folders';
    ctx.bootLiveSession({ uid, credits: 20, plan: 'pro', seedFirestoreProfile: false });
    firebaseMockControl.seedDoc(`users/${uid}`, {
      userId: uid,
      fullName: 'Ananya Sharma',
      phoneNumber: '9876543210',
      tier: 'pro',
      credits: 20,
      customFolders: [
        null,
        42,
        '',
        { invalid: true },
        ['   ', '#000', ''],
        ['Polity', '#111111', 'polity'], // duplicate of core folder
        ['Ethics Case Studies', '#0EA5E9', 'x-ethics-cases'],
      ],
      customSubjects: [null, 99, '   ', 'Economy', 'Ethics Case Studies', 'Public Administration'],
    });

    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid }));
    await jest.advanceTimersByTimeAsync(20);
    await flushMicrotasks(16);

    const folders = getS().FOLDERS;
    // All CORE_FOLDERS must exist intact in order
    for (const core of CORE_FOLDERS) {
      expect(folders.some(f => f[2] === core[2] && f[0] === core[0])).toBe(true);
    }
    // No duplicate Polity/Economy, malformed rows ignored, valid custom folders appended once
    expect(folders.filter(f => f[0].toLowerCase() === 'polity')).toHaveLength(1);
    expect(folders.filter(f => f[0] === 'Ethics Case Studies')).toHaveLength(1);
    expect(folders.some(f => f[0] === 'Public Administration')).toBe(true);
    expect(folders.every(f => f[0].trim().length > 0 && f[2].trim().length > 0)).toBe(true);

    // Core folder deletion must be blocked
    const countBefore = getS().FOLDERS.length;
    expect(deleteCustomFolder(CORE_FOLDERS[0])).toBe(false);
    expect(getS().FOLDERS.length).toBe(countBefore);
  });

  it('5. [M1/M3] Stale user listener / SWR cache hydration aborted after UID switch or teardown', async () => {
    await cacheManager.set('cloud_notes_u-stale', [
      { id: 'cn-stale', userId: 'u-stale', title: 'Stale Note', subject: 'Polity', categoryType: 'core', type: 'text', content: 'Leak' },
    ]);
    // Simulate switching away before SWR async read resolves
    setSessionUid('u-fresh');
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid: 'u-fresh' }));
    await flushMicrotasks(16);

    expect(getS().NOTES.some(n => n.id === 'cn-stale')).toBe(false);
  });

  // ===========================================================================
  // M2: Empty Deck Guard, NoteScreen Pre-Deduction, SavedScreen Firewall, Calendar, HomeParts
  // ===========================================================================

  it('6. [M2] Empty live flashcard deck zero-crash on fcRate, setFc, and flip without FLASH leakage', () => {
    setLiveFlashDeck([]);
    expect(getLiveFlashDeck()).toEqual([]);

    setS({ fc: 0, fcFlip: true });
    expect(() => act('flip')).not.toThrow();
    expect(getS().fcFlip).toBe(false);

    expect(() => act('fcRate:got')).not.toThrow();
    expect(() => act('fcRate:again')).not.toThrow();
    expect(() => act('setFc:5')).not.toThrow();
    expect(getS().fc).toBe(0);
    expect(firebaseMockControl.listCollection('users/u-t5/flashcard_progress')).toHaveLength(0);
  });

  it('7. [M2] NoteScreen blocks empty title/body strictly BEFORE deductCredit and Firestore writes', async () => {
    const deductSpy = jest.spyOn(creditsMod, 'deductCredit');
    const tree = mountE2E(React.createElement(NoteView.Screen, { arg: 'new', entryKey: 1 }));
    const titleInput = tree.root.findByProps({ testID: 'note.title' });
    const bodyInput = tree.root.findByProps({ testID: 'note.body' });

    rendererAct(() => {
      titleInput.props.onChangeText('   ');
      bodyInput.props.onChangeText('   \n  ');
    });

    const summariseChip = tree.root.findAll(
      n => typeof n.props?.onPress === 'function' && n.props?.label === 'Summarise',
    )[0];
    expect(summariseChip).toBeDefined();

    await rendererAct(async () => {
      summariseChip.props.onPress();
    });
    await flushMicrotasks(10);

    expect(deductSpy).not.toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/api/notes/generate')).toHaveLength(0);
    expect(getS().me.credits).toBe(100);

    const flashChip = tree.root.findAll(
      n => typeof n.props?.onPress === 'function' && n.props?.label === 'Make flashcards',
    )[0];
    await rendererAct(async () => {
      flashChip.props.onPress();
    });
    await flushMicrotasks(8);
    expect(firebaseMockControl.listCollection('users/u-t5/flashcards')).toHaveLength(0);
  });

  it('8. [M2] SavedScreen rejects Cloudflare firewall & <500 char pages before saving and refunds merge on rejection', async () => {
    expect(validateArticleContent('Just a moment... Enable JavaScript and cookies to continue').reason).toBe('FIREWALL');
    expect(validateArticleContent('Short editorial snippet under 500 chars.').reason).toBe('TOO_SHORT');

    ctx.fetchRouter.on(
      '/api/extract/url',
      () => ({
        status: 200,
        ok: true,
        body: { text: 'Verify you are human · Cloudflare ray id 12345', pageTitle: 'Blocked' },
      }),
      { once: true },
    );

    const fwRes = await extractSavedLinks([{ t: 'Blocked Link', u: 'https://example.com/fw', dom: 'example.com', d: 'Today' }]);
    expect(fwRes.ok).toBe(false);
    expect(fwRes.errorTitle).toBe('Firewall Security Detected');

    // Multi-link merge: 1st link valid (>=500 chars), 2nd link <500 chars -> deductCredit refunded & cloud_notes untouched
    const validText = 'Article 32 guarantees the right to constitutional remedies in India. '.repeat(12);
    let callIdx = 0;
    ctx.fetchRouter.on('/api/extract/url', () => {
      callIdx += 1;
      return {
        status: 200,
        ok: true,
        body: {
          text: callIdx === 1 ? validText : 'Too short paywall snippet.',
          pageTitle: `Link ${callIdx}`,
        },
      };
    });

    const mergeRes = await extractSavedLinks([
      { t: 'Valid Link', u: 'https://example.com/ok', dom: 'example.com', d: 'Today' },
      { t: 'Short Link', u: 'https://example.com/short', dom: 'example.com', d: 'Today' },
    ]);
    await flushMicrotasks(12);
    await jest.advanceTimersByTimeAsync(25);

    expect(mergeRes.ok).toBe(false);
    expect(mergeRes.errorTitle).toBe('Content Restricted');
    expect(getS().me.credits).toBe(100);
    expect(firebaseMockControl.listCollection('cloud_notes')).toHaveLength(0);
  });

  it('9. [M2] CalendarScreen month navigation (prev/next/today) and custom session deletion syncs Firestore', async () => {
    const uid = 'u-t5';
    const monthsLong = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ];
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const curLabel = `${monthsLong[now.getMonth()]} ${now.getFullYear()}`;
    const nextDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const nextLabel = `${monthsLong[nextDate.getMonth()]} ${nextDate.getFullYear()}`;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevLabel = `${monthsLong[prevDate.getMonth()]} ${prevDate.getFullYear()}`;

    firebaseMockControl.seedDoc(`users/${uid}/calendar_sessions/sess-adv-1`, {
      id: 'sess-adv-1',
      dayIndex: (now.getDay() + 6) % 7,
      dateStr: todayStr,
      time: '19:30',
      title: 'Adv Polity Session',
      sub: 'Polity · Study block',
      color: '#1B8AD3',
      done: false,
    });

    const tree = mountE2E(React.createElement(CalendarView.Screen, { arg: undefined, entryKey: 1 }));
    await rendererAct(async () => {
      await flushMicrotasks(20);
    });
    expect(flatTexts(tree)).toContain(curLabel);
    expect(flatTexts(tree)).toContain('Adv Polity Session');

    const nextBtn = tree.root.findByProps({ testID: 'calendar.nextMonth' });
    const prevBtn = tree.root.findByProps({ testID: 'calendar.prevMonth' });
    const todayBtn = tree.root.findByProps({ testID: 'calendar.today' });

    rendererAct(() => {
      nextBtn.props.onPress();
    });
    expect(flatTexts(tree)).toContain(nextLabel);

    rendererAct(() => {
      prevBtn.props.onPress();
    });
    rendererAct(() => {
      prevBtn.props.onPress();
    });
    expect(flatTexts(tree)).toContain(prevLabel);

    rendererAct(() => {
      todayBtn.props.onPress();
    });
    expect(flatTexts(tree)).toContain(curLabel);

    const delBtn = tree.root.findByProps({ testID: 'calendar.del.sess-adv-1' });
    await rendererAct(async () => {
      delBtn.props.onPress();
      await flushMicrotasks(16);
    });

    expect(firebaseMockControl.getDocData(`users/${uid}/calendar_sessions/sess-adv-1`)).toBeUndefined();
    expect(flatTexts(tree)).not.toContain('Adv Polity Session');
  });

  it('10. [M2] HomeParts zero-state syllabus coverage (0%) & streak (0) with zero demo leakage', async () => {
    setS({ sylDone: {} });
    expect(computeLiveStreak([], new Date(E2E_DEFAULT_CLOCK))).toBe(0);
    const bars = computeLiveWeekBars([], new Date(E2E_DEFAULT_CLOCK));
    expect(bars.hh).toBe(0);
    expect(bars.mm).toBe(0);
    expect(bars.deltaLabel).toBe('Start a quiz or lesson to log time');

    const tree = mountE2E(React.createElement(Progress, { title: 'Study progress' }));
    await rendererAct(async () => {
      await flushMicrotasks(16);
    });
    const rendered = flatTexts(tree);
    expect(rendered).toContain('0h 0m');
    expect(rendered).toContain('Start a quiz or lesson to log time');
    expect(rendered).not.toContain('43%');
    expect(rendered).not.toContain('1 h 10 m more than last week');
    const covLabel = tree.root.findByProps({ accessibilityLabel: 'Syllabus coverage 0%' });
    expect(covLabel).toBeDefined();
  });

  // ===========================================================================
  // M3: ntPick/nsSplitGo Pre-Deduction Guards, 7d Cache Hit, RAG Isolation, nrTest Guard
  // ===========================================================================

  it('11. [M3] ntPick rejects >100MB and over-quota uploads strictly BEFORE deductCredit', async () => {
    const deductSpy = jest.spyOn(creditsMod, 'deductCredit');
    setS({ nn: { mode: 'pdf', k: 'polity', t: '', b: '', g: '', img: 0, file: '', busy: false } });

    // Case A: >100MB PDF
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/giant.pdf',
      name: 'Giant_GS.pdf',
      mimeType: 'application/pdf',
      size: MAX_100MB_PLUS_1,
    });
    await ntHandlers.ntPick(undefined);
    expect(deductSpy).not.toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/api/extract/advanced/pdf')).toHaveLength(0);
    expect(getS().me.credits).toBe(100);

    // Case B: Free user without Cloud Vault (0B quota)
    ctx.bootLiveSession({ uid: 'u-t5-free', credits: 25, plan: 'free', vault: false });
    setS({ nn: { mode: 'pdf', k: 'polity', t: '', b: '', g: '', img: 0, file: '', busy: false } });
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/small.pdf',
      name: 'Small_GS.pdf',
      mimeType: 'application/pdf',
      size: 50_000,
    });
    await ntHandlers.ntPick(undefined);
    expect(deductSpy).not.toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/api/extract/advanced/pdf')).toHaveLength(0);
    expect(getS().me.credits).toBe(25);
  });

  it('12. [M3] nsSplitGo allows Free/Starter multi-subject PDF split <=100MB (no quota block) and 7d cache skips deductCredit', async () => {
    ctx.bootLiveSession({ uid: 'u-t5-split-free', credits: 10, plan: 'free', vault: false });
    const fileSize = 2 * 1024 * 1024;
    const expectedCost = formatPdfSplitCredits(fileSize).credits;
    const deductSpy = jest.spyOn(creditsMod, 'deductCredit');

    // Run 1: Free user <=100MB succeeds despite vault:false (0B storage quota)
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/ca_split.pdf',
      name: 'CA_Split.pdf',
      mimeType: 'application/pdf',
      size: fileSize,
    });
    await ntHandlers.nsSplitGo(undefined, { selIndex: 99, ranges: '' });
    await flushMicrotasks(14);

    expect(deductSpy).toHaveBeenCalledTimes(1);
    expect(getS().me.credits).toBe(10 - expectedCost);
    expect(ctx.fetchRouter.callsFor('/api/extract/advanced/pdf-split')).toHaveLength(1);
    expect(getS().splitResult?.notes.length).toBe(2);

    // Run 2: Same file hits 7d cache -> skips deductCredit & backend HTTP call
    deductSpy.mockClear();
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/ca_split.pdf',
      name: 'CA_Split.pdf',
      mimeType: 'application/pdf',
      size: fileSize,
    });
    await ntHandlers.nsSplitGo(undefined, { selIndex: 99, ranges: '' });
    await flushMicrotasks(14);

    expect(deductSpy).not.toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/api/extract/advanced/pdf-split')).toHaveLength(1);
    expect(getS().me.credits).toBe(10 - expectedCost);

    // Run 3: >100MB rejected strictly BEFORE cache/slice/deductCredit
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/ca_huge.pdf',
      name: 'CA_Huge.pdf',
      mimeType: 'application/pdf',
      size: MAX_100MB_PLUS_1,
    });
    await ntHandlers.nsSplitGo(undefined, { selIndex: 99, ranges: '' });
    expect(deductSpy).not.toHaveBeenCalled();
    expect(getS().ntSplitBusy).toBeNull();
  });

  it('13. [M3] nsSplitGo concurrent double-submit blocked by ntSplitBusy without double-charging', async () => {
    const deductSpy = jest.spyOn(creditsMod, 'deductCredit');
    setS({ ntSplitBusy: { prog: 40, label: 'Splitting…' } });
    await ntHandlers.nsSplitGo(undefined, { selIndex: 99, ranges: '' });
    expect(deductSpy).not.toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/api/extract/advanced/pdf-split')).toHaveLength(0);
  });

  it('14. [M3] fetchRagHistory filters out per-doc documentId Vault chats while keeping global-rag & legacy', async () => {
    const uid = 'u-t5';
    await saveRagHistory(uid, 'Global Query A', 'Global Answer A', 'Polity', 'global-rag');
    await saveRagHistory(uid, 'Vault Doc Query', 'Doc Answer', 'Economy', 'doc_vault_99', 'Budget.pdf');
    firebaseMockControl.seedDoc(`users/${uid}/rag_notes/legacy-global`, {
      userId: uid,
      query: 'Legacy Global Query',
      answer: 'Legacy Answer',
      createdAt: 500,
    });

    const history = await fetchRagHistory(uid);
    const queries = history.map(h => h.query);
    expect(queries).toContain('Global Query A');
    expect(queries).toContain('Legacy Global Query');
    expect(queries).not.toContain('Vault Doc Query');
    expect(history.every(h => !h.documentId || h.documentId === 'global-rag')).toBe(true);
  });

  it('15. [M3] nrTest guards against empty live compendium (no NOTESYS[0] fallback or 5cr charge)', async () => {
    const deductSpy = jest.spyOn(creditsMod, 'deductCredit');
    setLiveNotesSystem([]);
    push('note2', 'ns1'); // 'ns1' is static NOTESYS[0] id, absent in live cache
    const stackBefore = getS().stack.length;

    nsHandlers.nrTest(undefined);
    await flushMicrotasks(10);

    expect(deductSpy).not.toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/quiz/generate-ai')).toHaveLength(0);
    expect(getS().me.credits).toBe(100);
    expect(getS().stack.length).toBe(stackBefore);
  });

  // ===========================================================================
  // M4: X-Ray Idempotency & Pre-Deduction Guards, Syllabus Drill & ?? 0
  // ===========================================================================

  it('16. [M4] x4OpenSheet is idempotent on already-enriched yellow highlight (pts present, ca:[], refs:[]) without redundant /xray/query', async () => {
    const scanId = 'xr-adv-enriched';
    setS({
      XSC: [
        {
          id: scanId,
          s: 'polity',
          t: 'Article 32 Scan',
          d: 'Today',
          src: 'The Hindu',
          min: 2,
          paras: ['{0}Article 32 protects fundamental rights.{/0}'],
          terms: {},
          ins: [
            {
              ctx: 'Basic Structure doctrine',
              pts: ['Article 32 cannot be suspended except under Art 359.'],
              st: 'Kesavananda Bharati (1973)',
              links: ['2020 Prelims'],
              ca: [],
              refs: [],
              mcq: { q: 'Writ article?', st: [], o: ['14', '21', '32', '226'], a: 2, ex: 'Art 32' },
            },
          ],
        },
      ],
      x4: { ...getS().x4, scan: scanId, cur: 0 },
    });

    x4Handlers.x4Ins('0');
    await flushMicrotasks(10);
    x4Handlers.x4Step('0');
    await flushMicrotasks(10);

    expect(getS().sheet.key).toBe('xrayInsight');
    expect(ctx.fetchRouter.callsFor('/xray/query')).toHaveLength(0);
  });

  it('17. [M4] x4Up rejects invalid URI & >100MB before deductCredit, and refunds 100% on API failure', async () => {
    const deductSpy = jest.spyOn(creditsMod, 'deductCredit');
    const refundSpy = jest.spyOn(creditsMod, 'refundCredit');
    push('xrayhome');

    // Case A: Invalid empty URI
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: '   ', name: 'empty.jpg', mimeType: 'image/jpeg', size: 5000 },
    ]);
    await x4Handlers.x4Up('img');
    expect(deductSpy).not.toHaveBeenCalled();

    // Case B: >100MB PDF
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/huge_xray.pdf',
      name: 'Huge_Xray.pdf',
      mimeType: 'application/pdf',
      size: MAX_100MB_PLUS_1,
    });
    await x4Handlers.x4Up('pdf');
    expect(deductSpy).not.toHaveBeenCalled();

    // Case C: Valid file + API 500 -> deduct then refundCredit 100%
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/valid_xray.jpg', name: 'Valid.jpg', mimeType: 'image/jpeg', size: 40_000 },
    ]);
    ctx.fetchRouter.fail('/xray/process-file', 500, { detail: 'Upstream failure' }, true);
    const run = x4Handlers.x4Up('img');
    await flushMicrotasks(12);
    await jest.advanceTimersByTimeAsync(25);
    await jest.advanceTimersByTimeAsync(300);
    await run;

    expect(deductSpy).toHaveBeenCalledTimes(1);
    expect(refundSpy).toHaveBeenCalledTimes(1);
    expect(getS().me.credits).toBe(100);
    expect(getS().x4.busy).toBeNull();
  });

  it('18. [M4] x4Up drops concurrent invocation while x4.busy is active', async () => {
    const pickerSpy = jest.spyOn(pickersMod, 'pickImageFile');
    const deductSpy = jest.spyOn(creditsMod, 'deductCredit');
    setS(s => ({ x4: { ...s.x4, busy: { kind: 'img', run: 1, done: 1, pc: 30 } } }));

    await x4Handlers.x4Up('img');
    expect(pickerSpy).not.toHaveBeenCalled();
    expect(deductSpy).not.toHaveBeenCalled();
  });

  it('19. [M4] sySprint (5) vs syExam (10) dispatch exact numQuestions and never mint refund when deductCredit fails', async () => {
    await sySprint('Federalism');
    await flushMicrotasks(12);
    await jest.advanceTimersByTimeAsync(25);
    const callsAfterSprint = ctx.fetchRouter.callsFor('/quiz/generate-ai');
    expect(callsAfterSprint).toHaveLength(1);
    expect((callsAfterSprint[0].body as { numQuestions: number }).numQuestions).toBe(5);
    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.prelimsAi);

    await syExam('Federalism');
    await flushMicrotasks(12);
    await jest.advanceTimersByTimeAsync(25);
    const callsAfterExam = ctx.fetchRouter.callsFor('/quiz/generate-ai');
    expect(callsAfterExam).toHaveLength(2);
    expect((callsAfterExam[1].body as { numQuestions: number }).numQuestions).toBe(10);
    expect(getS().me.credits).toBe(100 - 2 * CREDIT_COSTS.prelimsAi);

    // Insufficient credits: deductCredit throws INSUFFICIENT_CREDITS -> refundCredit MUST NOT run
    ctx.bootLiveSession({ uid: 'u-t5-sylow', credits: 2, plan: 'free' });
    const refundSpy = jest.spyOn(creditsMod, 'refundCredit');
    await sySprint('Fundamental Rights');
    await flushMicrotasks(12);
    await jest.advanceTimersByTimeAsync(25);

    expect(refundSpy).not.toHaveBeenCalled();
    expect(getS().sheet.key).toBe('lowCredits');
    expect(getS().me.credits).toBe(2);
    expect(ctx.fetchRouter.callsFor('/quiz/generate-ai')).toHaveLength(0);
  });

  it('20. [M4] prelimsUnlimitedAttended: 0 uses nullish coalescing (??) without falling back to legacy prelimsAttended', () => {
    const breakdown = getAttendanceBreakdown(
      'Federalism',
      {
        federalism: {
          keywordId: 'federalism',
          prelimsUnlimitedAttended: 0,
          prelimsAttended: 42,
          aiPrelimsAttended: 3,
          quizSeriesAttended: 1,
          mainsAttended: 2,
        },
      },
      {},
    );
    expect(breakdown.bank).toBe(0);
    expect(breakdown.ai).toBe(3);
    expect(breakdown.quiz).toBe(1);
    expect(breakdown.mains).toBe(2);
    expect(breakdown.total).toBe(6);
  });

  // ===========================================================================
  // M5: mvDone/mvRun, tqGo Guards, Pqb 15-Unsolved & Empty Guard, Mentor 402, Upgrade Caps
  // ===========================================================================

  it('21. [M5] mvRun blocks >100MB handwritten page & duplicate mvDone strictly BEFORE deductCredit', async () => {
    const deductSpy = jest.spyOn(creditsMod, 'deductCredit');
    push('mains');
    const topKey = getS().stack[getS().stack.length - 1].key;

    // Case A: >100MB handwritten page
    act('mvMode:hand');
    addMainsPageFile({
      uri: 'file:///tmp/huge_ans.jpg',
      name: 'huge_ans.jpg',
      mimeType: 'image/jpeg',
      size: MAX_100MB_PLUS_1,
    });
    setS(s => ({ mv: { ...s.mv, pages: 1, q: 'Discuss Federalism' } }));
    act('mvRun');
    await flushMicrotasks(10);
    expect(deductSpy).not.toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/api/evaluate')).toHaveLength(0);

    // Case B: Duplicate mvDone === top.key on typed mode
    clearMainsPageFiles();
    act('mvMode:type');
    setS(s => ({
      mvDone: topKey,
      mv: { ...s.mv, q: 'Discuss Federalism', typed: 'Cooperative federalism answer '.repeat(10) },
    }));
    act('mvRun');
    await flushMicrotasks(10);
    expect(deductSpy).not.toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/api/evaluate')).toHaveLength(0);
    expect(getS().me.credits).toBe(100);
  });

  it('22. [M5] tqGo rejects empty URI & >100MB PDF strictly BEFORE deductCredit', async () => {
    const deductSpy = jest.spyOn(creditsMod, 'deductCredit');

    // Empty URI
    setS(s => ({ tq: { ...s.tq, file: { n: 'bad.pdf', pg: 10, sz: '1.0 MB' }, busy: false } }));
    setTqPickedFile({ uri: '   ', name: 'bad.pdf', size: 1024 });
    await act('tqGo');
    await flushMicrotasks(10);
    expect(deductSpy).not.toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/quiz/init-extract')).toHaveLength(0);

    // >100MB PDF
    setS(s => ({ tq: { ...s.tq, file: { n: 'huge.pdf', pg: 100, sz: '101.0 MB' }, busy: false } }));
    setTqPickedFile({ uri: 'file:///tmp/huge.pdf', name: 'huge.pdf', size: MAX_100MB_PLUS_1 });
    await act('tqGo');
    await flushMicrotasks(10);
    expect(deductSpy).not.toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/quiz/init-extract')).toHaveLength(0);
    expect(getS().me.credits).toBe(100);
  });

  it('23. [M5] Pqb enforces 15-unsolved cap and renders empty live QBank guard without static PQB fallback', async () => {
    const rawItems = Array.from({ length: 25 }, (_, i) => ({ id: `q_${i}`, q: `Question ${i}` }));
    const solved = { q_0: true, q_2: true, q_4: true, q_6: true, q_8: true };
    const filtered = filterUnsolvedPqb(rawItems, solved, 15);
    expect(filtered).toHaveLength(15);
    expect(filtered.some(x => x.id in solved)).toBe(false);

    // Empty live QBank in live mode -> must show empty guard, never static PQB fallback
    jest.spyOn(quizMod, 'fetchQuestionBankProgress').mockRejectedValueOnce(new Error('empty_qbank_probe'));
    const tree = mountE2E(React.createElement(PqbView.Screen, { arg: undefined, entryKey: 1 }));
    await rendererAct(async () => {
      await flushMicrotasks(20);
    });

    expect(isUsingLivePqb()).toBe(false);
    expect(flatTexts(tree)).toContain('No unsolved questions available');
  });

  it('24. [M5] Mentor HTTP 402 opens lowCredits without losing or minting credits and clears typing bubble', async () => {
    // User has 10 credits -> client deducts 1 -> backend rejects with 402 -> refunds 1 -> net 10, no typing bubble
    ctx.bootLiveSession({ uid: 'u-t5-m402', credits: 10, plan: 'free' });
    act('mentor');
    setS({ mnIn: 'Explain Article 21 due process' });
    ctx.fetchRouter.fail('/api/agent', 402, { detail: 'Insufficient credits' }, true);

    act('mentorSend');
    await flushMicrotasks(18);

    expect(getS().me.credits).toBe(10);
    expect(getS().sheet.key).toBe('lowCredits');
    const items402 = (getS().mnView as { items: Array<{ k: string }> } | null)?.items || [];
    expect(items402.some(it => it.k === 'typing')).toBe(false);

    // Client-side INSUFFICIENT_CREDITS (credits: 0) -> no refund minted (stays 0), opens lowCredits, no typing bubble
    ctx.bootLiveSession({ uid: 'u-t5-m0', credits: 0, plan: 'free' });
    const refundSpy = jest.spyOn(creditsMod, 'refundCredit');
    act('mentor');
    setS({ mnIn: 'Explain Basic Structure' });
    act('mentorSend');
    await flushMicrotasks(14);

    expect(refundSpy).not.toHaveBeenCalled();
    expect(getS().me.credits).toBe(0);
    expect(getS().sheet.key).toBe('lowCredits');
    const items0 = (getS().mnView as { items: Array<{ k: string }> } | null)?.items || [];
    expect(items0.some(it => it.k === 'typing')).toBe(false);
  });

  it('25. [M5] UpgradeScreen enforces legacy hasCloudNotes 2GB init, Ultimate 3GB hard cap, and live planFree block', () => {
    const GB = 1024 * 1024 * 1024;
    expect(calculateStorageLimit({ tier: 'pro', hasCloudNotes: true })).toBe(2 * GB);
    expect(calculateStorageLimit({ tier: 'free', hasCloudNotes: true })).toBe(GB);
    expect(calculateStorageLimit({ tier: 'ultimate', storageLimitBytes: GB })).toBe(3 * GB);

    // Ultimate at 3GB cap -> Vault card disabled with "Limit Reached" & "3 GB"
    ctx.bootLiveSession({ uid: 'u-t5-ult', credits: 100, plan: 'ultimate', vault: true });
    setS(s => ({ me: { ...s.me, storageLimitBytes: GB } }));
    const ultTree = mountE2E(React.createElement(UpgradeView.Screen, { arg: undefined, entryKey: 1 }));
    const ultText = flatTexts(ultTree);
    expect(ultText).toContain('3 GB');
    expect(ultText).toContain('Limit Reached');
    expect(ultTree.root.findByProps({ testID: 'upgrade.buy.vault' }).props.disabled).toBe(true);
    expect(ultTree.root.findAllByProps({ testID: 'upgrade.planFree' })).toHaveLength(0);

    // Calling act('planFree') directly in live mode is blocked
    act('planFree');
    expect(getS().me.plan).toBe('ultimate');
  });
});
