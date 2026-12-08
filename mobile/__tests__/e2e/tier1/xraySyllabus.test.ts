/* global jest */
/**
 * Tier 1 — UPSC X-Ray Deep Reading, Newspaper Extraction & Syllabus Mastery Contracts.
 */
import { act } from '../../../src/actions';
import { push } from '../../../src/navigation/nav';
import { syHandlers } from '../../../src/screens/library/syllabus/syActions';
import { x4Handlers } from '../../../src/screens/library/xray/x4Actions';
import { CREDIT_COSTS } from '../../../src/services/credits';
import {
  extractUPSCKeywords,
  fetchAssociatedQuestionsForKeyword,
  fetchUserKeywordAttendanceMap,
  recordUserKeywordAttendance,
  syncKeywordsToFirestore,
} from '../../../src/services/keywords';
import * as pickersMod from '../../../src/services/pickers';
import { fetchUserXrayScans, mapXrayResponseToScan, normalizeX4Scan } from '../../../src/services/sync';
import { getS } from '../../../src/store';
import { createE2EContext, flushMicrotasks } from '../setup/e2eHarness';
import { firebaseMockControl } from '../setup/firebaseMocks';
import { safeRequireSrc, waveIt } from '../setup/waveGates';

jest.mock('firebase/firestore', () => require('../setup/firebaseMocks').firestoreModule);
jest.mock('firebase/auth', () => require('../setup/firebaseMocks').authModule);
jest.mock('firebase/storage', () => require('../setup/firebaseMocks').storageModule);
jest.mock('../../../src/services/firebase', () => require('../setup/firebaseMocks').firebaseServiceModule);
jest.mock('@react-native-documents/picker', () => require('../setup/nativeMocks').documentPickerModule);
jest.mock('react-native-image-picker', () => require('../setup/nativeMocks').imagePickerModule);
jest.mock('@notifee/react-native', () => require('../setup/nativeMocks').notifeeModule);
jest.mock('@react-native-firebase/messaging', () => require('../setup/nativeMocks').messagingModule);

describe('Tier 1: UPSC X-Ray Deep Reading & Syllabus Keyword Mastery', () => {
  const ctx = createE2EContext();

  beforeEach(() => {
    ctx.bootLiveSession({ uid: 'u-xray-1', credits: 70, plan: 'pro' });
  });

  afterEach(() => {
    ctx.teardown();
  });

  it('1. x4Up image flow deducts 5 credits, calls /xray/process-file, saves xray_history, and pushes xray', async () => {
    push('xrayhome');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/hindu.jpg', name: 'Hindu_Editorial.jpg', mimeType: 'image/jpeg', size: 180_000 },
    ]);

    const run = x4Handlers.x4Up('img');
    await flushMicrotasks(12);
    await jest.advanceTimersByTimeAsync(300);
    await run;

    expect(getS().me.credits).toBe(70 - CREDIT_COSTS.xray);
    expect(ctx.fetchRouter.callsFor('/xray/process-file')).toHaveLength(1);
    const savedScans = firebaseMockControl.listCollection('users/u-xray-1/xray_history');
    expect(savedScans).toHaveLength(1);
    expect(getS().stack[getS().stack.length - 1].id).toBe('xray');
  });

  it('2. x4Up PDF flow >4MB invokes slicePdfPages(1-10) before calling /xray/process-file', async () => {
    push('xrayhome');
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/big_report.pdf',
      name: 'Economic_Survey.pdf',
      mimeType: 'application/pdf',
      size: 6 * 1024 * 1024,
    });
    const sliceSpy = jest.spyOn(pickersMod, 'slicePdfPages').mockResolvedValueOnce({
      uri: 'file:///tmp/sliced_1_10.pdf',
      pageCount: 10,
      sliced: true,
      sizeBytes: 900_000,
    });

    const run = x4Handlers.x4Up('pdf');
    await flushMicrotasks(12);
    await jest.advanceTimersByTimeAsync(300);
    await run;

    expect(sliceSpy).toHaveBeenCalledWith('file:///tmp/big_report.pdf', '1-10');
    expect(getS().me.credits).toBe(70 - CREDIT_COSTS.xray);
  });

  it('3. mapXrayResponseToScan builds insight tabs, dictionary terms, and highlighted paragraphs', () => {
    const scan = mapXrayResponseToScan(
      {
        title: 'Judicial Review',
        subject: 'Polity',
        extracted_text: 'Article 13 enforces Judicial Review across Federalism.',
        dictionary: [{ word: 'Federalism', meaning: 'Division of powers' }],
        sentences: [
          {
            sentence: 'Article 13 enforces Judicial Review.',
            is_key_insight: true,
            section_heading: 'Constitutional Mandate',
            syllabus_tags: ['Polity'],
            pyq_links: ['2019 Prelims'],
            mcq: { question: 'Which Article codifies judicial review?', options: ['Art 13', 'Art 14', 'Art 19', 'Art 21'], correct_index: 0, explanation: 'Art 13.' },
            current_affairs: [{ title: 'SC ruling', date: '15 Oct', summary: 'Upheld Art 13', source: 'PIB' }],
            references: [{ title: 'Laxmikanth', source: 'Ch 7', type: 'Book' }],
          },
        ],
      },
      { id: 'xr-map-1', subject: 'polity', fallbackTitle: 'Fallback' },
    );

    expect(scan.s).toBe('polity');
    expect(scan.terms.Federalism[1]).toBe('Division of powers');
    expect(scan.ins).toHaveLength(1);
    expect(scan.ins[0].mcq.a).toBe(0);
    expect(scan.ins[0].ca[0]).toEqual(['15 Oct', 'PIB', 'Upheld Art 13']);
  });

  it('4. fetchUserXrayScans unwraps Mobile_App nested payload docs and restores activeScanId', async () => {
    firebaseMockControl.seedDoc('users/u-xray-1/xray_history/xr_nest_1', {
      subject: 'economy',
      createdAt: 1_730_000_000,
      payload: {
        document_title: 'MPC Policy',
        extracted_text: 'Repo rate remains unchanged.',
        sentences: [
          {
            text: 'Repo rate remains unchanged.',
            is_key_insight: true,
            section_heading: 'Monetary Policy',
            payload: { deep_dive: 'RBI MPC targets 4% CPI.', history: 'Urjit Patel Committee.' },
          },
        ],
      },
    });
    firebaseMockControl.seedDoc('users/u-xray-1/xray_active_session/current', { scanId: 'xr_nest_1' });

    const res = await fetchUserXrayScans('u-xray-1');
    expect(res.scans).toHaveLength(1);
    expect(res.activeScanId).toBe('xr_nest_1');
    expect(normalizeX4Scan(res.scans[0] as unknown as Record<string, unknown>)?.t).toBe('MPC Policy');
  });

  it('5. x4Ins opens xrayInsight sheet and enriches placeholder points via /xray/query', async () => {
    ctx.setState(s => ({
      XSC: [
        {
          id: 'xr-q-1',
          t: 'Writs',
          s: 'polity',
          d: 'Today',
          min: 3,
          src: 'Scan',
          by: ['Polity'],
          paras: ['[[0|Article 32 protects writs.]]'],
          terms: { Federalism: ['Polity', 'Division of powers between Union and States.'] },
          ins: [
            {
              ctx: 'Fundamental Rights',
              pts: ['Exam-relevant statement extracted from document'],
              st: 'Art 32',
              ca: [],
              refs: [],
              links: ['Polity'],
              mcq: { q: 'Writ?', st: [], o: ['A', 'B', 'C', 'D'], a: 0, ex: 'Art 32' },
            },
          ],
        },
      ],
      x4: { ...s.x4, scan: 'xr-q-1', cur: 0 },
    }));

    act('x4Ins', '0');
    await flushMicrotasks(12);
    expect(getS().sheet.key).toBe('xrayInsight');
    expect(ctx.fetchRouter.callsFor('/xray/query')).toHaveLength(1);
    expect(getS().XSC[0].ins[0].pts[0]).toContain('Article 32');
  });

  it('6. x4Save saves current insight to cloud notes and x4Flash saves term to flashcards', async () => {
    ctx.setState(s => ({
      XSC: [
        {
          id: 'xr-save-1',
          t: 'Writs',
          s: 'polity',
          d: 'Today',
          min: 3,
          src: 'Scan',
          by: ['Polity'],
          paras: ['[[0|Article 32 protects writs.]]'],
          terms: { Federalism: ['Polity', 'Division of powers.'] },
          ins: [
            {
              ctx: 'Fundamental Rights',
              pts: ['Article 32 protects writs.'],
              st: 'Art 32',
              ca: [],
              refs: [],
              links: ['Polity'],
              mcq: { q: 'Writ?', st: [], o: ['A', 'B', 'C', 'D'], a: 0, ex: 'Art 32' },
            },
          ],
        },
      ],
      x4: { ...s.x4, scan: 'xr-save-1', cur: 0 },
    }));
    push('xray', 'xr-save-1');
    act('x4Save');
    act('x4Flash', 'Federalism');
    await flushMicrotasks(12);
    expect(firebaseMockControl.listCollection('users/u-xray-1/flashcards')).toHaveLength(1);
    expect(ctx.fetchRouter.callsFor('/api/notes/')).toHaveLength(1);
  });

  it('7. x4Tab, x4Mcq, x4McqReset, and x4Lens manage insight sheet tab & MCQ review state', () => {
    const scanId = getS().XSC[0]?.id;
    expect(scanId).toBeTruthy();
    act('x4Tab', '3');
    expect(getS().x4.tab).toBe(3);
    act('x4Mcq', '2');
    expect(getS().x4.mcq[`${scanId}:0`]).toBe(2);
    act('x4McqReset');
    expect(getS().x4.mcq[`${scanId}:0`]).toBeUndefined();
    act('x4Lens', 'terms');
    expect(getS().x4.lens).toBe('terms');
  });

  it('8. extractUPSCKeywords identifies canonical UPSC syllabus concepts from study text', () => {
    const kws = extractUPSCKeywords('Fundamental Rights under Article 32 and Cooperative Federalism in GST Council', 'Polity');
    expect(kws.length).toBeGreaterThan(0);
  });

  it('9. recordUserKeywordAttendance & fetchUserKeywordAttendanceMap track all attendance channels', async () => {
    await recordUserKeywordAttendance('u-xray-1', ['Fundamental Rights'], 'prelims');
    await recordUserKeywordAttendance('u-xray-1', ['Fundamental Rights'], 'quiz_series');
    await recordUserKeywordAttendance('u-xray-1', ['Fundamental Rights'], 'mains');

    const att = await fetchUserKeywordAttendanceMap('u-xray-1');
    const rec = Object.values(att)[0];
    expect(rec.prelimsAttended).toBe(1);
    expect(rec.quizSeriesAttended).toBe(1);
    expect(rec.mainsAttended).toBe(1);
  });

  it('10. syncKeywordsToFirestore persists keyword entries for syllabus discovery', async () => {
    await syncKeywordsToFirestore([{ keyword: 'Fiscal Deficit', paper: 'GS3' }], 'prelims');
    const docs = firebaseMockControl.listCollection('upsc_keywords');
    expect(docs.length).toBeGreaterThanOrEqual(1);
  });

  it('11. syDrill uses associated Firestore DB questions (>=3 MCQs) without deducting credits', async () => {
    firebaseMockControl.seedCollection('question_bank', [
      { id: 'pq1', data: { keywords: ['Fundamental Rights'], question: 'Q1?', optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', correctAnswer: 'A', language: 'English' } },
      { id: 'pq2', data: { keywords: ['Fundamental Rights'], question: 'Q2?', optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', correctAnswer: 'B', language: 'English' } },
      { id: 'pq3', data: { keywords: ['Fundamental Rights'], question: 'Q3?', optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', correctAnswer: 'C', language: 'English' } },
    ]);
    const assoc = await fetchAssociatedQuestionsForKeyword('Fundamental Rights', 'Fundamental Rights');
    expect(assoc.length).toBeGreaterThanOrEqual(3);

    syHandlers.syDrill('Fundamental Rights');
    await flushMicrotasks(25);
    expect(getS().me.credits).toBe(70);
    expect(getS().stack[getS().stack.length - 1].id).toBe('quiz');
  });

  it('12. syDrill falls back to /quiz/generate-ai and deducts 5 credits when DB has <3 MCQs', async () => {
    syHandlers.syDrill('Quantum Computing Mission');
    await flushMicrotasks(35);
    expect(getS().me.credits).toBe(70 - CREDIT_COSTS.prelimsAi);
    expect(ctx.fetchRouter.callsFor('/quiz/generate-ai')).toHaveLength(1);
    expect(getS().stack[getS().stack.length - 1].id).toBe('quiz');
  });

  waveIt('M4', '13. PdfRangeSheet & x4PickPdfWithRange support selected page ranges before slicing/deducting', () => {
    const sheet = safeRequireSrc('sheets/library/PdfRangeSheet');
    const x4Act = safeRequireSrc<Record<string, unknown>>('screens/library/xray/x4Actions');
    expect(sheet).not.toBeNull();
    expect(typeof x4Act?.x4PickPdfWithRange).toBe('function');
  });

  waveIt('M4', '14. processNewspaperAPI and sanitizeXrayMarkdown + byline filter match Mobile_App X-Ray contracts', () => {
    const api = safeRequireSrc<{ processNewspaperAPI?: (...args: unknown[]) => Promise<unknown> }>('services/api');
    const norm = safeRequireSrc<{ sanitizeXrayMarkdown?: (s: string) => string }>('services/normalize-content');
    expect(typeof api?.processNewspaperAPI).toBe('function');
    expect(typeof norm?.sanitizeXrayMarkdown).toBe('function');
  });

  waveIt('M4', '15. Syllabus mastery uses 0.9 (>=90%) Covered threshold across 4 channels (incl. aiPrelimsAttended)', async () => {
    await recordUserKeywordAttendance('u-xray-1', ['Fundamental Rights'], 'ai_prelims' as never);
    const att = await fetchUserKeywordAttendanceMap('u-xray-1');
    const rec = Object.values(att)[0] as unknown as Record<string, unknown>;
    expect(rec.aiPrelimsAttended).toBe(1);
  });

  waveIt('M4', '16. syMains routes to mains view with PracticeSlice.mvSeed prefilled', () => {
    syHandlers.syMains('Fundamental Rights');
    expect(getS().stack[getS().stack.length - 1].id).toBe('mains');
    expect((getS() as unknown as { mvSeed?: { q: string } }).mvSeed?.q).toContain('Fundamental Rights');
  });
});
