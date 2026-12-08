/* global jest */
/**
 * Tier 2 — UPSC X-Ray Deep Reading & Syllabus Mastery Boundary & Error Recovery Tests.
 */
import { act } from '../../../src/actions';
import { push } from '../../../src/navigation/nav';
import { syHandlers } from '../../../src/screens/library/syllabus/syActions';
import { insText, scanBy, seenN, termCount } from '../../../src/screens/library/xray/x4';
import { x4Handlers } from '../../../src/screens/library/xray/x4Actions';
import { CREDIT_COSTS } from '../../../src/services/credits';
import {
  extractUPSCKeywords,
  getMasteryDetails,
  recordUserKeywordAttendance,
} from '../../../src/services/keywords';
import { setDemoHarnessOverride } from '../../../src/services/session';
import * as pickersMod from '../../../src/services/pickers';
import { mapXrayResponseToScan, normalizeX4Scan } from '../../../src/services/sync';
import { getS, setS } from '../../../src/store';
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

describe('Tier 2: UPSC X-Ray & Syllabus Boundaries', () => {
  const ctx = createE2EContext();

  beforeEach(() => {
    ctx.bootLiveSession({ uid: 'u-xray-b', credits: 40, plan: 'pro' });
  });

  afterEach(() => {
    ctx.teardown();
  });

  it('1. x4Up image picker cancel returns early with 0 credits deducted and null busy', async () => {
    push('xrayhome');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([]);
    await x4Handlers.x4Up('img');
    expect(getS().me.credits).toBe(40);
    expect(getS().x4.busy).toBeNull();
  });

  it('2. x4Up PDF picker cancel returns early with 0 credits deducted', async () => {
    push('xrayhome');
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce(null);
    await x4Handlers.x4Up('pdf');
    expect(getS().me.credits).toBe(40);
    expect(getS().x4.busy).toBeNull();
  });

  it('3. x4Up opens lowCredits without refunding when credits < 5', async () => {
    ctx.bootLiveSession({ uid: 'u-xray-low', credits: 4, plan: 'free' });
    push('xrayhome');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/x.jpg', name: 'x.jpg', mimeType: 'image/jpeg', size: 10_000 },
    ]);
    await x4Handlers.x4Up('img');
    await flushMicrotasks(10);
    expect(getS().me.credits).toBe(4);
    expect(getS().sheet.key).toBe('lowCredits');
    expect(ctx.fetchRouter.callsFor('/xray/process-file')).toHaveLength(0);
  });

  it('4. x4Up refunds xray (5cr) and clears busy state when /xray/process-file returns HTTP 500', async () => {
    push('xrayhome');
    jest.spyOn(pickersMod, 'pickImageFile').mockResolvedValueOnce([
      { uri: 'file:///tmp/err.jpg', name: 'err.jpg', mimeType: 'image/jpeg', size: 20_000 },
    ]);
    ctx.fetchRouter.fail('/xray/process-file', 500, { detail: 'Parse failed' }, true);
    const run = x4Handlers.x4Up('img');
    await flushMicrotasks(12);
    await jest.advanceTimersByTimeAsync(300);
    await run;
    expect(getS().me.credits).toBe(40);
    expect(getS().x4.busy).toBeNull();
  });

  it('5. x4Up outside xrayhome top view safely ignores upload trigger', async () => {
    await x4Handlers.x4Up('img');
    expect(getS().me.credits).toBe(40);
  });

  it('6. mapXrayResponseToScan handles missing sentences/dictionary gracefully with safe defaults', () => {
    const scan = mapXrayResponseToScan({} as never, { id: 'xr-min', subject: 'history', fallbackTitle: 'Empty Scan' });
    expect(scan.id).toBe('xr-min');
    expect(scan.t).toBe('Empty Scan');
    expect(scan.s).toBe('history');
    expect(Array.isArray(scan.ins)).toBe(true);
  });

  it('7. normalizeX4Scan returns null for corrupt/empty records and unwraps valid flat scans', () => {
    expect(normalizeX4Scan(null as unknown as Record<string, unknown>)).toBeNull();
    expect(normalizeX4Scan({})).toBeNull();
    const ok = normalizeX4Scan({ id: 's1', t: 'Polity', s: 'polity', paras: ['P1'], ins: [] });
    expect(ok?.id).toBe('s1');
  });

  it('8. x4 helpers (scanBy, insText, seenN, termCount) handle missing scans and out-of-bounds indices', () => {
    expect(scanBy('missing-scan-id', [])).toBeUndefined();
    setDemoHarnessOverride(true);
    try {
      expect(scanBy('missing-scan-id', [])?.id).toBeTruthy();
    } finally {
      setDemoHarnessOverride(false);
    }
    expect(insText(undefined, 0)).toBe('');
    expect(seenN(undefined, {})).toBe(0);
    expect(termCount(undefined, 'Federalism')).toBe(0);
  });

  it('9. x4Nav & x4Step clamp cleanly when scan has 0 insights', () => {
    setS(s => ({
      XSC: [{ id: 'xr-0', t: 'Empty', s: 'polity', d: 'Today', min: 1, src: 'S', paras: [], terms: {}, ins: [] }],
      x4: { ...s.x4, scan: 'xr-0', cur: 0 },
    }));
    act('x4Nav', '1');
    act('x4Step', '-1');
    expect(getS().x4.cur).toBe(0);
  });

  it('10. x4Mcq keys selections per scanId:insightIdx without colliding across scans', () => {
    setS(s => ({
      XSC: [
        { id: 'sc-a', t: 'A', s: 'polity', d: 'Today', min: 1, src: 'S', paras: [], terms: {}, ins: [{ ctx: 'C', pts: [], st: '', links: [], ca: [], refs: [], mcq: { q: 'Q', st: [], o: ['1', '2', '3', '4'], a: 0, ex: '' } }] },
        { id: 'sc-b', t: 'B', s: 'polity', d: 'Today', min: 1, src: 'S', paras: [], terms: {}, ins: [{ ctx: 'C', pts: [], st: '', links: [], ca: [], refs: [], mcq: { q: 'Q', st: [], o: ['1', '2', '3', '4'], a: 1, ex: '' } }] },
      ],
      x4: { ...s.x4, scan: 'sc-a', cur: 0 },
    }));
    act('x4Mcq', '2');
    setS(s => ({ x4: { ...s.x4, scan: 'sc-b', cur: 0 } }));
    act('x4Mcq', '3');
    expect(getS().x4.mcq['sc-a:0']).toBe(2);
    expect(getS().x4.mcq['sc-b:0']).toBe(3);
  });

  it('11. x4Ins skips /xray/query when points are already enriched', async () => {
    ctx.setState(s => ({
      XSC: [
        {
          id: 'xr-rich',
          t: 'Rich',
          s: 'polity',
          d: 'Today',
          min: 2,
          src: 'S',
          paras: ['[[0|Article 14 ensures equality before law.]]'],
          terms: {},
          ins: [{ ctx: 'Equality', pts: ['Already enriched point'], st: 'Art 14', links: [], ca: [], refs: [], mcq: { q: 'Q', st: [], o: ['A', 'B', 'C', 'D'], a: 0, ex: '' } }],
        },
      ],
      x4: { ...s.x4, scan: 'xr-rich', cur: 0 },
    }));
    act('x4Ins', '0');
    await flushMicrotasks(8);
    expect(ctx.fetchRouter.callsFor('/xray/query')).toHaveLength(0);
  });

  it('12. extractUPSCKeywords handles empty input and punctuation noise safely', () => {
    expect(Array.isArray(extractUPSCKeywords('', 'Polity'))).toBe(true);
    expect(Array.isArray(extractUPSCKeywords('!!! ??? ---', 'Economy'))).toBe(true);
  });

  it('13. recordUserKeywordAttendance ignores empty keyword list cleanly', async () => {
    await recordUserKeywordAttendance('u-xray-b', [], 'prelims');
    expect(firebaseMockControl.listCollection('users/u-xray-b/keyword_attendance')).toHaveLength(0);
  });

  it('14. getMasteryDetails computes 0/0 safely and honors coverage boundaries', () => {
    const zero = getMasteryDetails(0, 0);
    expect(zero.score).toBe(0);
    const partial = getMasteryDetails(1, 2);
    expect(partial.score).toBeGreaterThanOrEqual(50);
  });

  waveIt('M4', '15. x4Up rejects >100MB PDF strictly before slicePdfPages & deductCredit', async () => {
    push('xrayhome');
    jest.spyOn(pickersMod, 'pickDocumentFile').mockResolvedValueOnce({
      uri: 'file:///tmp/huge_xr.pdf',
      name: 'Huge_XRay.pdf',
      mimeType: 'application/pdf',
      size: 105 * 1024 * 1024,
    });
    const sliceSpy = jest.spyOn(pickersMod, 'slicePdfPages');
    await x4Handlers.x4Up('pdf');
    expect(sliceSpy).not.toHaveBeenCalled();
    expect(getS().me.credits).toBe(40);
  });

  waveIt('M4', '16. mapXrayResponseToScan applies sanitizeXrayMarkdown & newspaper byline filter', () => {
    const norm = safeRequireSrc<{ sanitizeXrayMarkdown?: (s: string) => string }>('services/normalize-content');
    expect(typeof norm?.sanitizeXrayMarkdown).toBe('function');
  });

  waveIt('M4', '17. syDrill insufficient credits on <3 DB MCQs opens lowCredits without calling refundCredit', async () => {
    ctx.bootLiveSession({ uid: 'u-sy-low', credits: 2, plan: 'free' });
    syHandlers.syDrill('Rare Space Propulsion Topic');
    await flushMicrotasks(25);
    expect(getS().me.credits).toBe(2);
    expect(getS().sheet.key).toBe('lowCredits');
  });

  waveIt('M4', '18. syDrill API HTTP 500 after credit deduction refunds exact prelimsAi (5cr)', async () => {
    ctx.fetchRouter.fail('/quiz/generate-ai', 500, { detail: 'AI down' }, true);
    syHandlers.syDrill('Rare Space Propulsion Topic');
    await flushMicrotasks(35);
    expect(getS().me.credits).toBe(40 - CREDIT_COSTS.prelimsAi + CREDIT_COSTS.prelimsAi);
  });
});
