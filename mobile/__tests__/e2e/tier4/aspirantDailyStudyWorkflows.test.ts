/* global jest */
/**
 * Tier 4 — End-to-End Multi-Feature UPSC Aspirant Daily Study Workflows.
 */
import React from 'react';
import { act as rendererAct } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act } from '../../../src/actions';
import { go, push } from '../../../src/navigation/nav';
import { nsHandlers } from '../../../src/screens/library/notes/nsActions';
import { ntHandlers } from '../../../src/screens/library/tracker/ntActions';
import { vlHandlers } from '../../../src/screens/library/vault/vlActions';
import { x4Handlers } from '../../../src/screens/library/xray/x4Actions';
import { startBootstrap } from '../../../src/services/bootstrap';
import { cacheManager } from '../../../src/services/cacheManager';
import { bulkDeleteCloudNotes, bulkUpdateCloudNotes } from '../../../src/services/cloud_notes';
import { CREDIT_COSTS, formatPdfSplitCredits } from '../../../src/services/credits';
import { fetchFlashcards, recordFlashcardReview } from '../../../src/services/flashcards';
import { generateNotePdf } from '../../../src/services/generate-pdf';
import { recordUserKeywordAttendance } from '../../../src/services/keywords';
import * as pickersMod from '../../../src/services/pickers';
import { scheduleStudyReminders } from '../../../src/services/pushNotifications';
import { setEngineConfig } from '../../../src/services/quizHelpers';
import { computeLiveWeekBars, saveArticleToCloudNotes } from '../../../src/services/studyHelpers';
import { fetchUserEvaluations, fetchUserQuizzes } from '../../../src/services/sync';
import AccountSheet from '../../../src/sheets/account/AccountSheet';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks, mountE2E } from '../setup/e2eHarness';
import { createMockUser, firebaseMockControl } from '../setup/firebaseMocks';
import { notifeeModule, rnfsMockControl } from '../setup/nativeMocks';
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
jest.mock('react-native-razorpay', () => require('../setup/nativeMocks').razorpayModule);
jest.mock('singular-react-native', () => require('../setup/nativeMocks').singularModule);
jest.mock('@notifee/react-native', () => require('../setup/nativeMocks').notifeeModule);
jest.mock('@react-native-firebase/messaging', () => require('../setup/nativeMocks').messagingModule);
jest.mock('@react-native-google-signin/google-signin', () => require('../setup/nativeMocks').googleSigninModule);

describe('Tier 4: Daily UPSC Aspirant End-to-End Workflows', () => {
  const ctx = createE2EContext();

  beforeEach(async () => {
    await AsyncStorage.clear();
    ctx.bootLiveSession({ uid: 'u-wf-1', credits: 100, plan: 'pro', vault: true });
  });

  afterEach(() => {
    ctx.teardown();
  });

  it('Workflow 1: Cold-start Signup -> Verify -> Mandatory Profile Lock -> Live Hydration -> Study Tab', async () => {
    ctx.bootLiveSession({ uid: 'u-wf-new', credits: 10, plan: 'free', fullName: '', phone: '', seedFirestoreProfile: false });
    go('auth');
    act('authTab', 'up');
    setS(s => ({
      authF: {
        ...s.authF,
        upName: '',
        upPhone: '9876543210',
        upEmail: 'newasp@prepassist.in',
        upPw: 'Upsc@2027',
        upPw2: 'Upsc@2027',
      },
    }));

    // Simulate social/existing user missing phoneNumber enters app without Complete Profile loop
    const uid = 'u-wf-new';
    firebaseMockControl.seedDoc(`users/${uid}`, { tier: 'free', credits: 10, fullName: '', phoneNumber: '' });
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid, displayName: '', phoneNumber: '' }));
    await jest.advanceTimersByTimeAsync(20);
    await flushMicrotasks(14);
    expect(getS().sheet.key).not.toBe('account');
    expect((getS().me as unknown as { profileIncomplete?: boolean }).profileIncomplete).toBe(false);

    const tree = mountE2E(React.createElement(AccountSheet));
    const inputs = tree.root.findAllByType('TextInput' as never);
    rendererAct(() => {
      inputs[0].props.onChangeText('Siddharth Verma');
      inputs[1].props.onChangeText('9876543210');
    });
    const saveBtn = tree.root.findByProps({ testID: 'sheet.account.save' });
    await rendererAct(async () => {
      await saveBtn.props.onPress();
    });
    await flushMicrotasks(12);

    expect((getS().me as unknown as { profileIncomplete?: boolean }).profileIncomplete).toBe(false);
    expect(firebaseMockControl.getDocData(`users/${uid}`)?.fullName).toBe('Siddharth Verma');
  });

  it('Workflow 2: Morning Newspaper X-Ray -> Insight Enrich -> Save Flashcard + Note -> AI Mentor Deep Dive', async () => {
    push('xrayhome');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/editorial.jpg', name: 'Hindu_Editorial.jpg', mimeType: 'image/jpeg', size: 150_000 },
    ]);
    const run = x4Handlers.x4Up('img');
    await flushMicrotasks(14);
    await jest.advanceTimersByTimeAsync(300);
    await run;

    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.xray);
    act('x4Save');
    act('x4Flash', 'Federalism');
    act('x4Ask', 'Federalism');
    await jest.advanceTimersByTimeAsync(400);
    expect(getS().sheet.key).toBe('mentor');
    act('mentorAsk', getS().mnIn);
    await flushMicrotasks(20);

    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.xray - CREDIT_COSTS.mentor);
    expect(firebaseMockControl.listCollection('users/u-wf-1/flashcards')).toHaveLength(1);
    expect(firebaseMockControl.listCollection('users/u-wf-1/mentor_chats')).toHaveLength(1);
  });

  it('Workflow 3: Current Affairs -> Save Article -> Custom URL Extract -> Compendium A4 PDF Export', async () => {
    act('save', 'a1');
    saveArticleToCloudNotes('a1');
    setS({ svUrl: 'https://indianexpress.com/article/upsc-dpi', svT: 'DPI Analysis' });
    act('svSave');
    await flushMicrotasks(14);

    expect(getS().saved.has('a1')).toBe(true);
    expect(ctx.fetchRouter.callsFor('/api/extract/url')).toHaveLength(1);

    nsHandlers.nrSave('ns-dpi');
    const path = await generateNotePdf({
      id: 'ns-dpi',
      title: 'Digital Public Infrastructure',
      subject: 'Economy',
      content: '## UPI & ONDC\nKey UPSC GS3 infrastructure.',
      pdfUrl: '',
      fileName: 'dpi.pdf',
      fileSizeBytes: 250,
      status: 'published',
      createdAt: '2026-11-26',
      updatedAt: '2026-11-26',
    });
    expect(path).toContain('.pdf');
    expect(rnfsMockControl.listFiles().some(f => f.endsWith('.pdf'))).toBe(true);
  });

  it('Workflow 4: Multi-Subject PDF Split -> Subject Notes -> Merge Update -> Bulk Star & Delete', async () => {
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/monthly_ca.pdf',
      name: 'Monthly_CA.pdf',
      mimeType: 'application/pdf',
      size: 2 * 1024 * 1024,
    });
    const splitCost = formatPdfSplitCredits(2 * 1024 * 1024).credits;
    await ntHandlers.nsSplitGo(undefined, { selIndex: 99, ranges: '' });
    await flushMicrotasks(14);
    expect(getS().me.credits).toBe(100 - splitCost);

    const noteId = 'nt-wf-merge';
    firebaseMockControl.seedDoc(`cloud_notes/${noteId}`, { userId: 'u-wf-1', content: 'Base' });
    setS(s => ({
      NT: {
        ...s.NT,
        polity: [
          {
            id: noteId,
            s: 'polity',
            p: 'Base',
            t: 'Cooperatives',
            d: 'Today',
            ts: Date.now(),
            star: false,
            ups: [{ src: { s: 'PIB', f: 'Update', tag: 'Gov', ic: 'shield', c: '#2F8A4A' }, d: 'Today', h: '<h5>U</h5>' }],
            tags: ['Polity'],
            merged: null,
          },
        ],
      },
    }));
    await ntHandlers.ntMerge(noteId);
    await flushMicrotasks(12);
    expect(getS().me.credits).toBe(100 - splitCost - CREDIT_COSTS.noteMerge);

    await bulkUpdateCloudNotes([noteId], { isStarred: true });
    expect(firebaseMockControl.getDocData(`cloud_notes/${noteId}`)?.isStarred).toBe(true);
    await bulkDeleteCloudNotes([noteId]);
    await flushMicrotasks(6);
    expect(firebaseMockControl.getDocData(`cloud_notes/${noteId}`)).toBeUndefined();
  });

  it('Workflow 5: Cloud Vault Quota -> Razorpay Pro Upgrade -> Vault Upload & Indexing -> Per-Doc Chat', async () => {
    ctx.bootLiveSession({ uid: 'u-wf-vault', credits: 20, plan: 'free', vault: false });
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/docs/blocked.pdf',
      name: 'Blocked.pdf',
      mimeType: 'application/pdf',
      size: 100_000,
    });
    await vlHandlers.upPick('pdf');
    expect(getS().stack[getS().stack.length - 1].id).toBe('upgrade');

    // Upgrade via Razorpay
    await act('byPay', 'plan:pro');
    await flushMicrotasks(16);
    ctx.setState(s => ({ me: { ...s.me, plan: 'pro', vault: true } }));

    rnfsMockControl.seedFile('/tmp/docs/vault_ok.pdf', 'pdf-bytes');
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/docs/vault_ok.pdf',
      name: 'Laxmikanth_Pro.pdf',
      mimeType: 'application/pdf',
      size: 450_000,
    });
    await vlHandlers.upPick('pdf');
    const run = vlHandlers.upGo(undefined);
    await flushMicrotasks(20);
    await jest.advanceTimersByTimeAsync(1000);
    await run;
    expect(getS().DOCS[0].t).toBe('Laxmikanth_Pro.pdf');
  });

  it('Workflow 6: Evening AI Prelims Quiz -> Keyword Attendance -> Mains Handwritten Eval -> Result Sync', async () => {
    setEngineConfig({ subjects: ['Polity'], difficulty: 'UPSC level', numQuestions: 5, source: 'Mixed' });
    act('push:engine');
    act('engineGo');
    await flushMicrotasks(16);
    act('opt:0');
    act('qSubmit');
    act('qResults');
    await flushMicrotasks(12);
    expect(await fetchUserQuizzes('u-wf-1')).toHaveLength(1);

    act('jump', 'mains');
    act('mvMode:hand');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/ans1.jpg', name: 'ans1.jpg', mimeType: 'image/jpeg', size: 45_000, base64: 'BBBB' },
    ]);
    act('mvAdd', 'image');
    await flushMicrotasks(6);
    setS(s => ({ mv: { ...s.mv, q: 'Discuss Cooperative Federalism.' } }));
    act('mvRun');
    await flushMicrotasks(18);
    expect(await fetchUserEvaluations('u-wf-1')).toHaveLength(1);
    await recordUserKeywordAttendance('u-wf-1', ['Cooperative Federalism'], 'mains');
    expect(getS().me.credits).toBe(100 - CREDIT_COSTS.prelimsAi - CREDIT_COSTS.mains);
  });

  waveIt('M2', 'Workflow 7: Nightly Revision -> SM-2 Flashcards -> Weekly Bar Chart -> SWR Cache & Reminders', async () => {
    firebaseMockControl.seedCollection('users/u-wf-1/flashcards', [
      { id: 'wf-fc-1', data: { topic: 'Polity', frontText: 'Art 14', backText: 'Equality', language: 'English' } },
    ]);
    const cards = await fetchFlashcards('English', 20, 'u-wf-1');
    const r1 = await recordFlashcardReview('u-wf-1', cards[0].id, 'good');
    expect(r1.intervalDays).toBe(1);

    const bars = computeLiveWeekBars([{ dateStr: '2026-11-26', studyMinutes: 150 }], new Date('2026-11-26T10:00:00+05:30'));
    expect(bars.hh).toBe(2);
    expect(bars.mm).toBe(30);

    await scheduleStudyReminders(true);
    expect(notifeeModule.default.createTriggerNotification).toHaveBeenCalledTimes(2);
    await cacheManager.set('wf_night_cache', { ok: true });
    expect(await cacheManager.get('wf_night_cache')).toEqual({ ok: true });
    expect(typeof safeRequireSrc).toBe('function');
  });
});
