import { act as dispatch } from '../actions';
import { QUIZ } from '../data';
import { __resetNavTimers, closeAllPages, go, push, setPlanTheme } from '../navigation/nav';
import { parseColor } from '../screens/library/mix';
import { allNotes, ntTotal, search as ntSearch, srcNames } from '../screens/library/tracker/nt';
import { qdHandlers } from '../screens/library/querydb/qdActions';
import { ntHandlers } from '../screens/library/tracker/ntActions';
import { vaultMB as vlVaultMB, vlHandlers } from '../screens/library/vault/vlActions';
import { x4Handlers } from '../screens/library/xray/x4Actions';
import { allNotes as learnAllNotes, mix as learnMix, seenN as learnSeenN, vaultMB } from '../screens/tabs/learn/learnLogic';
import { ctx as mentorCtx, reply as mentorReply } from '../sheets/study/mentor/mentorLogic';
import { getS, resetStore, setS } from '../store';
import { mapCloudNotesToStore } from './cloud_notes';
import * as creditsMod from './credits';
import * as pickersMod from './pickers';
import * as apiMod from './api';
import * as uploadWorkflowMod from './upload-workflow';
import * as cloudNotesMod from './cloud_notes';
import {
  registerBackgroundNotificationHandlers,
  registerPushNotifications,
  subscribeForegroundMessages,
} from './pushNotifications';
import { setDemoHarnessOverride, setSessionUid } from './session';
import { clearActiveQuizQuestions, getActiveQuizQuestions, setActiveQuizQuestions } from './quizHelpers';
import {
  classifyCaGsPaper,
  fetchCurrentAffairsFromFirestore,
  fetchLiveReelsFromFirestore,
  fetchMainsQuestionsFromFirestore,
  fetchMentorChatHistory,
  fetchUserXrayScans,
  mapCaDocToArticleItem,
  mapXrayResponseToScan,
  normalizeX4Scan,
  parseXrayBackendMcq,
  saveMentorChatEntry,
} from './sync';
import * as bootstrapMod from './bootstrap';
import { safeFs } from './safeFs';
const { startBootstrap, teardownBootstrap, setLiveMindmap, getLiveMindmapById } = bootstrapMod;

jest.mock('./firebase', () => ({
  auth: { currentUser: { uid: 'u-live-1', email: 'aspirant@test.in', getIdToken: jest.fn(async () => 'tok-123') } },
  db: {},
  storage: {},
}));

const mockGetDocs = jest.fn(async () => ({ docs: [] as Array<{ id: string; data: () => Record<string, unknown> }>, empty: true }));
const mockGetDoc = jest.fn(async (): Promise<{ exists: () => boolean; data: () => Record<string, unknown> }> => ({
  exists: () => false,
  data: () => ({}),
}));
const mockSetDoc = jest.fn(async () => undefined);
const mockOnSnapshot = jest.fn(
  (
    _ref?: { path?: string },
    _cb?: (snap: { exists: () => boolean; data: () => Record<string, unknown> }) => void,
  ) => jest.fn(),
);

jest.mock('firebase/firestore', () => ({
  doc: jest.fn((_db, ...segs) => ({ path: segs.join('/') })),
  collection: jest.fn((_db, ...segs) => ({ path: segs.join('/') })),
  query: jest.fn(ref => ref),
  where: jest.fn(),
  orderBy: jest.fn(),
  limit: jest.fn(),
  getDocs: (...args: unknown[]) => mockGetDocs(...(args as [])),
  getDoc: (...args: unknown[]) => mockGetDoc(...(args as [])),
  setDoc: (...args: unknown[]) => mockSetDoc(...(args as [])),
  updateDoc: jest.fn(async () => undefined),
  addDoc: jest.fn(async () => ({ id: 'doc-1' })),
  deleteDoc: jest.fn(async () => undefined),
  onSnapshot: (...args: unknown[]) => mockOnSnapshot(...(args as [])),
  arrayUnion: jest.fn((...v) => v),
  increment: jest.fn(n => ({ __inc: n })),
  serverTimestamp: jest.fn(() => Date.now()),
  writeBatch: jest.fn(() => ({ set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn(async () => undefined) })),
}));

let authStateCb: ((u: unknown) => void | Promise<void>) | null = null;
jest.mock('firebase/auth', () => ({
  onAuthStateChanged: jest.fn((_auth, cb: (u: unknown) => void | Promise<void>) => {
    authStateCb = cb;
    return jest.fn();
  }),
  signOut: jest.fn(async () => undefined),
  deleteUser: jest.fn(async () => undefined),
  updateProfile: jest.fn(async () => undefined),
}));

const flushMicrotasks = async (rounds = 8): Promise<void> => {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
};

describe('M1/M2 live-data hardening & extraction workflows', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    __resetNavTimers();
    closeAllPages(true);
    resetStore();
    setDemoHarnessOverride(false);
    setSessionUid('u-live-1');
    go('app');
    setS(s => ({ me: { ...s.me, credits: 50, plan: 'ultimate', vault: true } }));
  });

  afterEach(() => {
    teardownBootstrap();
    closeAllPages();
    __resetNavTimers();
    jest.clearAllTimers();
    jest.useRealTimers();
    setDemoHarnessOverride(null);
    setSessionUid(null);
  });

  test('normalizeX4Scan & fetchUserXrayScans sanitize malformed Firestore xray_history docs', async () => {
    mockGetDocs.mockResolvedValueOnce({
      empty: false,
      docs: [
        {
          id: 'doc-legacy-1',
          data: () => ({
            title: 'Legacy Polity Note',
            subject: 'International Relations',
            updatedAt: 2000,
            ins: [
              {
                ctx: 'Treaty Context',
                pts: ['Point A'],
                ca: [['2026-10-01', 'UnknownOutlet', 'Legacy CA'], ['OnlyTwoTitle', 'TwoSummary']],
                refs: [['Book', 'Laxmikanth', '7th Ed'], ['BareRef', 'Source']],
                mcq: { q: 'Sample?', o: ['Yes', 'No'], a: 99 },
              },
            ],
          }),
        },
        {
          id: 'doc-empty-ins',
          data: () => ({
            t: 'Missing Ins Array',
            s: 'UnknownSubject',
            updatedAt: 1000,
          }),
        },
      ],
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ scanId: 'missing-id' }),
    });

    const res = await fetchUserXrayScans('u-live-1');
    expect(res.scans).toHaveLength(2);
    expect(res.activeScanId).toBeUndefined();

    const first = res.scans[0];
    expect(first.id).toBe('doc-legacy-1');
    expect(first.s).toBe('ir');
    expect(first.ins[0].ca[0]).toEqual(['2026-10-01', 'Editorial', 'Legacy CA']);
    expect(first.ins[0].ca[1][1]).toBe('Editorial');
    expect(first.ins[0].ca[1]).toHaveLength(3);
    expect(first.ins[0].refs[1]).toEqual(['Report', 'BareRef', 'Source']);
    expect(first.ins[0].mcq.a).toBe(0);

    const second = res.scans[1];
    expect(second.s).toBe('polity');
    expect(Array.isArray(second.ins)).toBe(true);
    expect(second.terms).toEqual({});
    expect(second.src).toBe('X-Ray Scan');
    expect(normalizeX4Scan(null)).toBeNull();
  });

  test('mapXrayResponseToScan outputs 3-tuples, normalizes subject, clamps mcq.a, and tolerates malformed fields', () => {
    const scan = mapXrayResponseToScan(
      {
        title: 'Monetary Policy',
        sentences: [
          {
            sentence: 'RBI MPC meets bimonthly.',
            syllabus_tags: 'Economy' as unknown as string[],
            pyq_links: '2022 Prelims' as unknown as string[],
            mcq: {
              question: 'Test?',
              options: ['A', 'B'],
              correct_index: 99,
              explanation: 'MPC decision',
            },
            current_affairs: [{ title: 'MPC Hold', date: '10 Oct', summary: 'Repo unchanged', source: 'PIB' }],
            references: [{ title: 'RBI Report', source: 'RBI', type: 'Report' }],
          },
        ],
        terms: {
          Repo: ['Short-term rate'] as unknown as string[],
        },
      },
      { id: 'xr-1', subject: 'Economics', fallbackTitle: 'Fallback' },
    );
    expect(scan.s).toBe('eco');
    expect(scan.ins[0].ca[0]).toEqual(['10 Oct', 'PIB', 'Repo unchanged']);
    expect(scan.ins[0].refs[0]).toEqual(['Report', 'RBI Report', 'RBI']);
    expect(scan.ins[0].mcq.a).toBe(0);
    expect(scan.ins[0].links).toEqual([]);
    expect(scan.terms.Repo).toEqual(['Short-term rate', 'Definition coming soon.', '']);
  });

  test('pushNotifications uses RNFB v22 modular API & registers background handlers', async () => {
    const messagingMod = require('@react-native-firebase/messaging') as {
      getMessaging: jest.Mock;
      requestPermission: jest.Mock;
      getToken: jest.Mock;
      onMessage: jest.Mock;
      setBackgroundMessageHandler: jest.Mock;
    };
    const notifeeMod = require('@notifee/react-native') as {
      default: { onBackgroundEvent: jest.Mock };
    };

    const token = await registerPushNotifications('u-live-1');
    expect(token).toBe('mock-fcm-token');
    expect(messagingMod.getMessaging).toHaveBeenCalled();
    expect(messagingMod.requestPermission).toHaveBeenCalled();
    expect(messagingMod.getToken).toHaveBeenCalled();

    const unsub = subscribeForegroundMessages();
    expect(messagingMod.onMessage).toHaveBeenCalled();
    unsub();

    registerBackgroundNotificationHandlers();
    expect(notifeeMod.default.onBackgroundEvent).toHaveBeenCalledTimes(1);
    expect(messagingMod.setBackgroundMessageHandler).toHaveBeenCalledTimes(1);
  });

  test('bootstrap signed-out auth handler resets planTheme to free', async () => {
    setPlanTheme('ultimate');
    expect(getS().planTheme).toBe('ultimate');
    startBootstrap();
    expect(authStateCb).toBeTruthy();
    await authStateCb?.(null);
    expect(getS().planTheme).toBe('free');
  });

  test('bootstrap signed-in user doc keeps Classic Blue planTheme while syncing tier into me.plan', async () => {
    const profileCbs: Array<(snap: { exists: () => boolean; data: () => Record<string, unknown> }) => void> = [];
    mockOnSnapshot.mockImplementation((ref, cb) => {
      if (ref?.path === 'users/u-live-1' && cb) profileCbs.push(cb);
      return jest.fn();
    });
    startBootstrap();
    await authStateCb?.({
      uid: 'u-live-1',
      email: 'aspirant@test.in',
      displayName: 'XRMarketing',
      emailVerified: true,
      providerData: [],
    });
    expect(profileCbs.length).toBeGreaterThan(0);
    profileCbs[0]({
      exists: () => true,
      data: () => ({ tier: 'ultimate', credits: 811, fullName: 'XRMarketing' }),
    });
    expect(getS().me.plan).toBe('ultimate');
    expect(getS().me.credits).toBe(811);
    expect(getS().planTheme).toBe('free');
  });

  test('x4Actions.x4Up sets busy immediately after PDF selection before slicing/deducting credits', async () => {
    push('xrayhome');
    let busyDuringSlice = false;
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/big.pdf',
      name: 'BigBook.pdf',
      mimeType: 'application/pdf',
      size: 6 * 1024 * 1024,
    });
    jest.spyOn(pickersMod, 'slicePdfPages').mockImplementationOnce(async () => {
      busyDuringSlice = Boolean(getS().x4.busy);
      return { uri: 'file:///tmp/sliced.pdf', pageCount: 10, sliced: true, sizeBytes: 1024 };
    });
    jest.spyOn(creditsMod, 'deductCredit').mockResolvedValueOnce(45);
    jest.spyOn(apiMod, 'xrayProcessFileAPI').mockResolvedValueOnce({
      title: 'BigBook',
      sentences: [{ sentence: 'Sample insight.' }],
    });

    const p = x4Handlers.x4Up('pdf');
    await flushMicrotasks(10);
    expect(busyDuringSlice).toBe(true);
    await jest.advanceTimersByTimeAsync(300);
    await p;
    expect(getS().x4.busy).toBeNull();
  });

  test('vlActions.upGo drives smooth continuous progress + pushExternal', async () => {
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/notes.pdf',
      name: 'PolityNotes.pdf',
      mimeType: 'application/pdf',
      size: 500_000,
    });
    await vlHandlers.upPick('pdf');
    expect(getS().up.file?.n).toBe('PolityNotes.pdf');

    jest.spyOn(cloudNotesMod, 'uploadNoteStorage').mockResolvedValueOnce('https://cdn.example/notes.pdf');
    jest.spyOn(cloudNotesMod, 'saveCloudNote').mockResolvedValueOnce('note-1');
    jest.spyOn(uploadWorkflowMod, 'executeUploadWorkflow').mockImplementationOnce(async ({ onStateChange }) => {
      const baseState: uploadWorkflowMod.UploadWorkflowState = {
        ...uploadWorkflowMod.INITIAL_WORKFLOW_STATE,
        stage: 'running',
        documentStatus: 'processing',
        documentId: 'doc-1',
        pages: 4,
        chunks: 6,
        progressPct: 42,
      };
      onStateChange?.(baseState);
      await new Promise<void>(r => setTimeout(r, 600));
      return { ...baseState, stage: 'completed', documentStatus: 'ready', progressPct: 100 };
    });

    const run = vlHandlers.upGo(undefined);
    await flushMicrotasks(6);
    expect(getS().up.prog).toBeGreaterThanOrEqual(42);
    // upClear must be ignored while upload is in progress
    vlHandlers.upClear(undefined);
    expect(getS().up.file?.n).toBe('PolityNotes.pdf');
    await jest.advanceTimersByTimeAsync(1100);
    await run;
    expect(getS().up.prog).toBe(-1);
    expect(getS().up.file).toBeNull();
  });

  test('ntActions: ntImg rolls back img on OCR error; ntPick rolls back file on credit failure; nsSplitGo downloads matched remote PDF', async () => {
    dispatch('ntNew:Polity');
    expect(getS().nn?.img).toBe(0);
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/page.jpg', name: 'page.jpg', mimeType: 'image/jpeg', size: 20_000, base64: 'YWJjZA==' },
    ]);
    const deductSpy = jest.spyOn(creditsMod, 'deductCredit').mockResolvedValueOnce(48);
    const refundSpy = jest.spyOn(creditsMod, 'refundCredit').mockResolvedValue(undefined);
    jest.spyOn(apiMod, 'notesExtractOcrAPI').mockRejectedValueOnce(new Error('OCR down'));

    await ntHandlers.ntImg('gallery');
    expect(deductSpy).toHaveBeenCalledTimes(1);
    expect(refundSpy).toHaveBeenCalledTimes(1);
    expect(getS().nn?.busy).toBe(false);
    expect(getS().nn?.img).toBe(0);

    // ntPick rolls back file if deductCredit rejects (INSUFFICIENT_CREDITS)
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ tier: 'pro', hasCloudNotes: true, credits: 50 }),
    });
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/fail.pdf',
      name: 'FailDoc.pdf',
      mimeType: 'application/pdf',
      size: 200_000,
    });
    jest.spyOn(creditsMod, 'deductCredit').mockRejectedValueOnce(new Error('INSUFFICIENT_CREDITS'));
    await ntHandlers.ntPick(undefined);
    expect(getS().nn?.busy).toBe(false);
    expect(getS().nn?.file).toBe('');

    // ntPick stores pages and resets busy on success
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ tier: 'pro', hasCloudNotes: true, credits: 50 }),
    });
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/ch1.pdf',
      name: 'Chapter1.pdf',
      mimeType: 'application/pdf',
      size: 200_000,
    });
    jest.spyOn(creditsMod, 'deductCredit').mockResolvedValueOnce(45);
    jest.spyOn(apiMod, 'notesExtractDocumentAPI').mockResolvedValueOnce({ text: 'Extracted PDF body', pages: 7 });
    await ntHandlers.ntPick(undefined);
    expect(getS().nn?.busy).toBe(false);
    expect(getS().nn?.pages).toBe(7);

    // nsSplitGo downloads remote fileUrl for selected PDF at selIndex and ignores empty-title notes
    const targetDoc = getS().DOCS.filter(d => d.k === 'PDF')[0];
    jest.spyOn(bootstrapMod, 'getLiveCloudNotesMap').mockReturnValue({
      emptyTitle: {
        id: 'empty-title',
        userId: 'u-live-1',
        title: '',
        subject: 'Polity',
        categoryType: 'core',
        type: 'file',
        content: '',
        fileUrl: 'https://cdn.example/wrong.pdf',
      },
      matchedNote: {
        id: 'matched-note',
        userId: 'u-live-1',
        title: targetDoc.t,
        subject: 'Polity',
        categoryType: 'core',
        type: 'file',
        content: '',
        fileUrl: 'https://cdn.example/right.pdf',
        fileSizeBytes: 512_000,
      },
    });
    jest.spyOn(safeFs, 'isAvailable').mockReturnValue(true);
    const writeSpy = jest.spyOn(safeFs, 'writeFile').mockResolvedValue(undefined);
    const origFetch = global.fetch;
    global.fetch = jest.fn(async () => ({
      ok: true,
      arrayBuffer: async () => new Uint8Array([37, 80, 68, 70]).buffer,
    })) as unknown as typeof fetch;

    jest.spyOn(creditsMod, 'deductCredit').mockResolvedValueOnce(43);
    const splitApiSpy = jest.spyOn(apiMod, 'pdfSplitNotesAPI').mockResolvedValueOnce({
      chunks: { Polity: 'Split chapter' },
      splits: [{ subject: 'Polity', content: 'Split chapter' }],
    });
    jest.spyOn(cloudNotesMod, 'saveCloudNote').mockResolvedValue('split-1');
    const pickPdfSpy = jest.spyOn(pickersMod, 'pickDocumentFile');
    pickPdfSpy.mockClear();

    try {
      await ntHandlers.nsSplitGo(undefined, { selIndex: 0, ranges: '' });
      expect(global.fetch).toHaveBeenCalledWith('https://cdn.example/right.pdf');
      expect(writeSpy).toHaveBeenCalledWith(expect.stringContaining('split_'), expect.any(String), 'base64');
      expect(pickPdfSpy).not.toHaveBeenCalled();
      expect(splitApiSpy).toHaveBeenCalledWith(expect.objectContaining({ name: targetDoc.t }));
      expect(getS().ntSplitBusy).toBeNull();
    } finally {
      global.fetch = origFetch;
    }
  });

  test('Notes/Search/Mix guards tolerate missing ups, tags, src, and CSS var colors', () => {
    expect(() => parseColor('var(--polity)')).not.toThrow();
    expect(() => learnMix('var(--brand)', 0.1, '#FFFFFF')).not.toThrow();

    const brokenNt = {
      polity: [
        {
          id: 'bad-1',
          s: 'polity',
          t: 'Broken Note',
          p: 'Preview',
          d: 'Today',
          ts: 1,
          star: false,
          ups: undefined as unknown as [],
          tags: undefined as unknown as string[],
          merged: null,
        },
      ],
    };
    expect(allNotes({ NT: brokenNt })).toHaveLength(1);
    expect(ntTotal({ NT: brokenNt })).toBe(0);
    expect(ntSearch('broken', { NT: brokenNt, FOLDERS: getS().FOLDERS }).ns).toHaveLength(1);
    expect(srcNames(brokenNt.polity[0])).toEqual([]);
    expect(learnAllNotes(brokenNt)).toHaveLength(1);
    expect(learnSeenN(undefined, {})).toBe(0);
    expect(vaultMB([{ t: 'A', m: undefined as unknown as string, k: 'PDF', c: '#000' }])).toBe(1.5);
    expect(vlVaultMB([{ t: 'A', m: undefined as unknown as string, k: 'PDF', c: '#000' }])).toBe(1.5);

    const mapped = mapCloudNotesToStore([
      {
        id: 'cn-1',
        userId: 'u-1',
        title: 'Cloud Note',
        subject: 'Polity',
        categoryType: 'core',
        type: 'text',
        content: 'Body',
        tags: undefined as unknown as string[],
        updatesList: 'corrupt' as unknown as [],
      },
    ]);
    expect(mapped.NT.polity[0].tags).toEqual([]);
    expect(mapped.NT.polity[0].ups).toEqual([]);
  });

  test('mentorLogic handles out-of-bounds quiz index and missing article ID without throwing', () => {
    const outOfBoundsState = {
      stack: [{ id: 'quiz' }],
      tab: 'practice',
      quiz: { i: QUIZ.length + 5, showRes: false },
    };
    expect(mentorCtx(outOfBoundsState).k).toBe('quiz');
    expect(mentorReply('explain this question', outOfBoundsState)).toContain('Here’s the question, unpacked');

    const missingArticleState = {
      stack: [{ id: 'article', arg: 'nonexistent-id' }],
      tab: 'current',
      quiz: null,
    };
    expect(mentorCtx(missingArticleState)).toMatchObject({ k: 'article', label: 'Current Affairs' });
  });

  test('live Current Affairs, Reels, Mains Bank, and Mentor persistence mappers work cleanly', async () => {
    expect(classifyCaGsPaper('Supreme Court ruling on federalism', ['Constitution'])).toBe('GS II');
    expect(classifyCaGsPaper('Harappan town planning excavation', ['Culture'])).toBe('GS I');
    expect(classifyCaGsPaper('RBI monetary policy rate decision', ['Economy'])).toBe('GS III');

    const mappedCa = mapCaDocToArticleItem('ca-live-1', {
      title: 'Supreme Court clarifies Article 21 safeguards',
      source: 'The Hindu',
      tags: ['Polity', 'Judiciary'],
      content: 'Paragraph one explains the constitutional mandate clearly.\n\n- Key judgment point one\n- Key judgment point two',
    });
    expect(mappedCa.gs).toBe('GS II');
    expect(mappedCa.s).toBe('polity');
    expect(mappedCa.pts).toHaveLength(2);

    mockGetDocs.mockResolvedValueOnce({
      empty: false,
      docs: [
        {
          id: 'ca-live-1',
          data: () => ({
            title: 'Supreme Court clarifies Article 21 safeguards',
            source: 'The Hindu',
            tags: ['Polity'],
            content: 'Detailed constitutional discussion for UPSC aspirants.',
            createdAt: 1_700_000_000_000,
          }),
        },
      ],
    });
    const caList = await fetchCurrentAffairsFromFirestore('2026-11-27');
    expect(caList).toHaveLength(1);
    expect(caList[0].id).toBe('ca-live-1');

    mockGetDocs.mockResolvedValueOnce({
      empty: false,
      docs: [
        {
          id: 'reel-live-1',
          data: () => ({
            title: 'Monetary Policy Transmission',
            subject: 'Economy',
            description: 'Repo rate changes affect lending. Banks adjust MCLR over two quarters.',
            tag: 'RBI',
            createdAt: 1_700_000_000_000,
          }),
        },
      ],
    });
    const reels = await fetchLiveReelsFromFirestore();
    expect(reels).toHaveLength(1);
    expect(reels[0].s).toBe('eco');
    expect(reels[0].slides[0][0]).toBe('Monetary Policy Transmission');

    mockGetDocs.mockResolvedValueOnce({
      empty: false,
      docs: [
        {
          id: 'mq-live-1',
          data: () => ({
            topic: 'GS II · Federalism',
            questionText: 'Examine cooperative federalism in fiscal transfers.',
            modelAnswer: 'Cite Fifteenth Finance Commission grants and GST Council.',
            marks: 15,
            wordLimit: 250,
            language: 'English',
          }),
        },
      ],
    });
    const mainsQs = await fetchMainsQuestionsFromFirestore('English');
    expect(mainsQs).toHaveLength(1);
    expect(mainsQs[0].p).toBe('GS II');
    expect(mainsQs[0].fw?.[0][1]).toContain('Finance Commission');

    await saveMentorChatEntry('u-live-1', {
      q: 'Explain Art 32',
      using: ' · using polity',
      html: '<p>Writs</p>',
      createdAt: 1_700_000_000_000,
    });
    expect(mockSetDoc).toHaveBeenCalled();

    mockGetDocs.mockResolvedValueOnce({
      empty: false,
      docs: [
        {
          id: 'mc-1',
          data: () => ({ q: 'Explain Art 32', using: '', html: '<p>Writs</p>', createdAt: 1_700_000_000_000 }),
        },
      ],
    });
    const mentorHist = await fetchMentorChatHistory('u-live-1');
    expect(mentorHist).toHaveLength(1);
    expect(mentorHist[0].q).toBe('Explain Art 32');
  });

  test('normalizeX4Scan & fetchUserXrayScans unwrap Mobile_App xray_history payloads and filter broken entries', async () => {
    mockGetDocs.mockResolvedValueOnce({
      empty: false,
      docs: [
        {
          id: 'mobile-xray-1',
          data: () => ({
            subject: 'polity',
            sentenceExtracted: "The President of India may invoke President's Rule in a state...",
            createdAt: { seconds: 1_730_000_000 },
            payload: {
              document_title: "President's Rule Under Article 356",
              extracted_text: "The President of India may invoke President's Rule under Article 356.",
              dictionary: [
                { word: 'Federalism', meaning: 'Division of powers between Union and States.' },
              ],
              sentences: [
                {
                  text: "The President of India may invoke President's Rule under Article 356 supporting Federalism.",
                  is_key_insight: true,
                  type: 'yellow',
                  section_heading: 'Constitutional Provisions',
                  payload: {
                    deep_dive: 'Article 356 empowers constitutional breakdown intervention. S.R. Bommai established judicial review.',
                    history: 'Sarkaria Commission recommended using Article 356 as a last resort.',
                    current_affairs: 'Parliamentary debate on governor accountability.',
                    prelims_practice: JSON.stringify([
                      {
                        question: 'Which Article relates to failure of constitutional machinery?',
                        options: { a: 'Article 352', b: 'Article 356', c: 'Article 360', d: 'Article 365' },
                        answer: 'b',
                        explanation: 'Article 356 provides for President Rule.',
                      },
                    ]),
                    references: '1. Indian Polity by M. Laxmikanth\n2. D.D. Basu Commentary',
                  },
                },
                {
                  text: 'Non-insight background sentence.',
                  is_key_insight: false,
                  type: 'none',
                  payload: {},
                },
              ],
            },
          }),
        },
        {
          id: 'mobile-xray-broken',
          data: () => ({
            subject: 'polity',
            sentenceExtracted: 'Uploaded image does not contain readable text',
            createdAt: { seconds: 1_730_000_500 },
            payload: { sentences: [] },
          }),
        },
      ],
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ scanId: 'mobile-xray-1' }),
    });

    const res = await fetchUserXrayScans('u-live-1');
    expect(res.scans).toHaveLength(1);
    expect(res.activeScanId).toBe('mobile-xray-1');

    const scan = res.scans[0];
    expect(scan.t).toBe("President's Rule Under Article 356");
    expect(scan.s).toBe('polity');
    expect(scan.isNew).toBe(false);
    expect(Object.keys(scan.terms)).toEqual(['Federalism']);
    expect(scan.terms.Federalism[1]).toContain('Division of powers');
    expect(scan.ins).toHaveLength(1);
    expect(scan.ins[0].ctx).toBe('Constitutional Provisions');
    expect(scan.ins[0].pts[0]).toContain('Article 356');
    expect(scan.ins[0].st).toContain('Sarkaria Commission');
    expect(scan.ins[0].mcq.a).toBe(1);
    expect(scan.ins[0].mcq.o).toEqual(['Article 352', 'Article 356', 'Article 360', 'Article 365']);
    expect(scan.ins[0].refs).toHaveLength(2);
    expect(scan.paras[0]).toContain('[[0|');
    expect(scan.paras[0]).toContain('{{Federalism}}');
  });

  test('startBootstrap theme guard immediately resets non-free planTheme back to free', () => {
    const stop = startBootstrap();
    try {
      setPlanTheme('ultimate');
      expect(getS().planTheme).toBe('free');
      setPlanTheme('pro');
      expect(getS().planTheme).toBe('free');
    } finally {
      stop();
    }
  });

  test('setLiveMindmap correctly caches and retrieves newly generated mindmaps', () => {
    const mmRecord = {
      id: 'mm_test_123',
      topic: 'Constitutional Morality',
      mapData: {
        title: 'Constitutional Morality',
        children: [{ title: 'BR Ambedkar', children: [] }],
      },
      createdAt: 1_730_000_000,
    };
    setLiveMindmap(mmRecord);
    const retrieved = getLiveMindmapById('mm_test_123');
    expect(retrieved).toBeDefined();
    expect(retrieved?.topic).toBe('Constitutional Morality');
    expect(retrieved?.mapData?.title).toBe('Constitutional Morality');
  });

  test('qdHandlers.qdAdd and qdRm update qdb2 items properly', () => {
    qdHandlers.qdAdd(undefined, { value: 'Doctrine of Severability: Article 13 analysis.' });
    const items = getS().qdb2.items;
    expect(items[items.length - 1]).toContain('Doctrine of Severability');

    const lastIdx = items.length - 1;
    qdHandlers.qdRm(String(lastIdx));
    expect(getS().qdb2.items.includes('Doctrine of Severability: Article 13 analysis.')).toBe(false);
  });

  test('testStart("keep") preserves active AI quiz questions instead of clearing them', () => {
    setActiveQuizQuestions(
      [
        {
          topic: 'Custom AI QBank Topic',
          sub: 'Polity',
          pyq: 'AI QBank',
          q: 'Which Article guarantees Constitutional Remedies?',
          st: [],
          ask: '',
          o: ['Art 14', 'Art 19', 'Art 21', 'Art 32'],
          a: 3,
          ex: 'Article 32.',
          path: ['Polity'],
        },
      ],
      { source: 'qbank', title: 'Polity · Fundamental Rights' },
    );
    dispatch('testStart', 'keep');
    const active = getActiveQuizQuestions();
    expect(active).toHaveLength(1);
    expect(active[0].q).toContain('Constitutional Remedies');
    clearActiveQuizQuestions();
  });

  test('parseXrayBackendMcq & mapXrayResponseToScan preserve full extracted_text, yellow/blue highlights, and text MCQs', () => {
    const parsedMcq = parseXrayBackendMcq(
      'Consider the following statements:\n1. Finance Commission is constituted every five years.\n2. It is a statutory body.\nSelect the correct answer using the code given below:\n(a) 1 only\n(b) 2 only\n(c) Both 1 and 2\n(d) Neither 1 nor 2\nAnswer: (a)\nExplanation: Article 280 provides for the Finance Commission.',
      'Fallback',
      'Fallback exp',
    );
    expect(parsedMcq.st).toHaveLength(2);
    expect(parsedMcq.o).toEqual(['1 only', '2 only', 'Both 1 and 2', 'Neither 1 nor 2']);
    expect(parsedMcq.a).toBe(0);
    expect(parsedMcq.ex).toContain('Article 280');

    const scan = mapXrayResponseToScan(
      {
        document_title: 'Fiscal Devolution Note',
        extracted_text:
          '### Cooperative Federalism\nFirst background paragraph about cooperative federalism and tax sharing across states.\n\nArticle 280 mandates the Finance Commission every five years to recommend vertical and horizontal devolution.\n\nFinal concluding paragraph about state grants and fiscal prudence.',
        yellow_highlights: [
          'Article 280 mandates the Finance Commission every five years to recommend vertical and horizontal devolution.',
        ],
        blue_highlights: ['Article 280', 'Finance Commission'],
        sentences: [],
      },
      { subject: 'Economy', fallbackTitle: 'Fiscal Note' },
    );
    expect(scan.s).toBe('eco');
    expect(scan.paras[0]).toBe('### Cooperative Federalism');
    expect(scan.paras.length).toBeGreaterThanOrEqual(4);
    expect(scan.paras.join(' ')).toContain('[[0|');
    expect(scan.paras.join(' ')).toContain('{{Article 280}}');
    expect(Object.keys(scan.terms)).toEqual(expect.arrayContaining(['Article 280', 'Finance Commission']));

    // Fallback insight + acronym harvest when backend returns sparse highlights
    const sparseScan = mapXrayResponseToScan(
      {
        document_title: 'RBI Policy Update',
        extracted_text:
          'The RBI and SEBI coordinated liquidity buffers for NBFC resilience.\n\nMPC members reviewed CPI inflation trajectories across rural and urban baskets.',
        sentences: [],
      },
      { subject: 'Economy', fallbackTitle: 'RBI Note' },
    );
    expect(sparseScan.ins.length).toBeGreaterThanOrEqual(2);
    expect(Object.keys(sparseScan.terms)).toEqual(expect.arrayContaining(['RBI', 'SEBI', 'NBFC', 'MPC', 'CPI']));
  });
});
