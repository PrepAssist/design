// The X-Ray v4 handlers: Object.assign(A, {...}) of <script id="xray4js"> (PrepAssist.html L10023-L10055),
// x4OpenSheet (L9998-L10004), x4ScrollTo (L9956-L9961) and the back() wrapper (L10058-L10060).
// DOM writes of the HTML (classes, innerHTML) are state changes here; the screens re-render from S.x4.
import { fns } from '../../../actions';
import type { HandlerMap, ShellHooks } from '../../../actions/types';
import { MONS } from '../../../data';
import { today } from '../../../env/clock';
import { closeSheet, openSheet, push, toast } from '../../../navigation/nav';
import { xrayProcessFileAPI, xrayQueryAPI } from '../../../services/api';
import { saveCloudNote } from '../../../services/cloud_notes';
import { CREDIT_COSTS, deductCredit, refundCredit } from '../../../services/credits';
import { saveUserFlashcard } from '../../../services/flashcards';
import { sanitizeXrayMarkdown } from '../../../services/normalize-content';
import { pickDocumentFile, pickImageFile, slicePdfPages } from '../../../services/pickers';
import { startContinuousProgress } from '../../../services/progress';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../../services/session';
import { clearPendingSharePayload, getPendingSharePayload } from '../../../services/shareIntent';
import {
  deleteXrayScanFromFirestore,
  mapXrayResponseToScan,
  normalizeXrayCa,
  normalizeXrayRefs,
  normalizeXraySubject,
  parseXrayBackendMcq,
  saveXrayScanToFirestore,
  subscribeUserXrayHistory,
  subscribeXrayActiveSession,
  syncXrayActiveSession,
} from '../../../services/sync';
import { getS, setS } from '../../../store';
import type { X4Scan, X4State } from '../../../store/slices/library';
import { reader } from './readerBridge';
import { insText, lookupTermDef, plain, scanBy, subN } from './x4';

const MAX_XRAY_FILE_BYTES = 100 * 1024 * 1024;
const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const fmtShort = (d: Date): string => d.getDate() + ' ' + MONS[d.getMonth()];

const enrichedInsightKeys = new Set<string>();
const inFlightInsightKeys = new Set<string>();
const insightLoadingListeners = new Set<() => void>();
let currentLoadingInsightKey: string | null = null;

function notifyInsightLoading(): void {
  insightLoadingListeners.forEach(fn => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function subscribeInsightLoading(listener: () => void): () => void {
  insightLoadingListeners.add(listener);
  return () => {
    insightLoadingListeners.delete(listener);
  };
}

export function isInsightLoading(scanId: string, idx: number): boolean {
  const key = `${scanId}:${idx}`;
  return currentLoadingInsightKey === key || inFlightInsightKeys.has(key);
}

export function setX4(p: Partial<X4State> | ((x: X4State) => Partial<X4State>)): void {
  setS(s => ({ x4: { ...s.x4, ...(typeof p === 'function' ? p(s.x4) : p) } }));
}

let lockTimer: ReturnType<typeof setTimeout> | undefined;

/** x4ScrollTo (L9956-L9961) */
function x4ScrollTo(i: number): void {
  const r = reader();
  if (!r) return;
  setX4({ lock: true });
  clearTimeout(lockTimer);
  lockTimer = setTimeout(() => setX4({ lock: false }), 700);
  r.scrollToInsight(i);
  r.pulse(i);
}

function stripXrayTags(raw: string): string {
  return plain(raw.replace(/\[\[\d+\|([\s\S]*?)\]\]/g, '$1'));
}

function extractContextAndHeading(
  sc: X4Scan,
  idx: number,
  sentence: string,
  fallbackCtx: string,
): { localContext: string; sectionHeading: string | null } {
  const rawParas = sc.paras ?? [];
  const plainParas = rawParas.map(stripXrayTags);
  const marker = `[[${idx}|`;
  let pIdx = rawParas.findIndex(p => p.includes(marker));
  if (pIdx < 0 && sentence) {
    pIdx = plainParas.findIndex(p => p.includes(sentence));
  }

  let sectionHeading: string | null = null;
  if (pIdx >= 0) {
    for (let k = pIdx; k >= 0; k--) {
      const candidate = plainParas[k].trim();
      if (candidate.startsWith('#')) {
        sectionHeading = candidate.replace(/^#+\s*/, '').trim() || null;
        break;
      }
    }
  }
  if (!sectionHeading && fallbackCtx && !/^(Insight \d+|Summary)$/i.test(fallbackCtx.trim())) {
    sectionHeading = fallbackCtx.trim();
  }

  const fullText = plainParas.join('\n\n');
  let localContext = sentence;
  if (fullText) {
    const pos = sentence ? fullText.indexOf(sentence) : -1;
    if (pos !== -1) {
      const start = Math.max(0, pos - 400);
      const end = Math.min(fullText.length, pos + sentence.length + 400);
      localContext = fullText.slice(start, end);
    } else if (pIdx >= 0) {
      const anchor = plainParas[pIdx];
      const pPos = fullText.indexOf(anchor);
      if (pPos !== -1) {
        const start = Math.max(0, pPos - 400);
        const end = Math.min(fullText.length, pPos + anchor.length + 400);
        localContext = fullText.slice(start, end);
      } else {
        localContext = plainParas.slice(Math.max(0, pIdx - 1), pIdx + 2).join(' ').slice(0, 800);
      }
    } else {
      localContext = fullText.slice(0, 800);
    }
  }

  return { localContext, sectionHeading };
}

function validatePickedFile(uri: string, size: number): boolean {
  if (!uri || !uri.trim()) {
    toast('Could not read the selected file. Please pick another file.', 'x');
    return false;
  }
  if (Number.isFinite(size) && size > MAX_XRAY_FILE_BYTES) {
    toast('File exceeds the 100 MB size limit. Please select a smaller file.', 'x');
    return false;
  }
  return true;
}

async function runLiveXrayExtraction(
  file: { uri: string; name: string; mimeType: string; size: number },
  kind: string,
  uid: string,
  subjectKey: string,
  pageRange?: string,
): Promise<void> {
  if (!validatePickedFile(file.uri, file.size)) return;

  let charged = false;
  let progressHandle: ReturnType<typeof startContinuousProgress> | undefined;
  try {
    let pickedUri = file.uri.trim();
    const pickedName = file.name || (kind === 'pdf' ? 'document.pdf' : 'scan.jpg');
    const pickedMime = file.mimeType || (kind === 'pdf' ? 'application/pdf' : 'image/jpeg');
    const pickedSize = file.size || 0;

    setX4({ staged: null, busy: { kind, run: 0, done: 0, pc: 2 } });

    const trimmedRange = (pageRange || '').trim();
    let pagesForApi: string | undefined = trimmedRange || undefined;
    if (kind === 'pdf') {
      if (trimmedRange) {
        try {
          const sliced = await slicePdfPages(pickedUri, trimmedRange);
          if (sliced.sliced && sliced.uri) {
            pickedUri = sliced.uri;
            pagesForApi = undefined;
            toast(`Selected ${sliced.pageCount} page${sliced.pageCount === 1 ? '' : 's'} for X-Ray`, 'scissors');
          }
        } catch {
          // Fall back to server-side `pages` param if local slicing is unavailable
        }
      } else if (pickedSize > 4 * 1024 * 1024) {
        const sliced = await slicePdfPages(pickedUri, '1-10');
        pickedUri = sliced.uri;
        toast(`Large PDF sliced to first ${sliced.pageCount} pages for X-Ray`, 'scissors');
      }
    }

    await deductCredit(uid, CREDIT_COSTS.xray, `X-Ray Reader · ${pickedName}`);
    charged = true;

    setX4(x => ({ busy: { kind, run: 0, done: 0, pc: Math.max(x.busy?.pc ?? 0, 4) } }));
    progressHandle = startContinuousProgress(pc => {
      const runIdx = Math.min(4, Math.floor(pc / 20));
      setX4(x =>
        x.busy
          ? {
            busy: {
              ...x.busy,
              pc: Math.max(x.busy.pc, pc),
              run: runIdx,
              done: runIdx,
            },
          }
          : {},
      );
    });

    const res = await xrayProcessFileAPI(pickedUri, pickedName, pickedMime, subN(subjectKey), pagesForApi);
    progressHandle.stop();
    setX4(x => (x.busy ? { busy: { ...x.busy, run: -1, done: 5, pc: 100 } } : {}));
    await wait(200);

    const scan = mapXrayResponseToScan(res, {
      id: 'xr_' + Date.now().toString(36),
      subject: subjectKey,
      fallbackTitle: pickedName.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' '),
    });

    await saveXrayScanToFirestore(uid, scan, scan.s);
    setS(s => ({ XSC: [scan, ...s.XSC.filter(existing => existing.id !== scan.id)] }));
    setX4({ sub: scan.s, busy: null, cur: 0, scan: scan.id });
    toast(`Scan ready · ${scan.ins.length} insights found`, 'xray');
    push('xray', scan.id);
  } catch (err) {
    console.warn('[XRay] extraction failed:', err);
    progressHandle?.stop();
    if (charged) await refundCredit(uid, CREDIT_COSTS.xray, 'X-Ray scan failed').catch(() => {});
    setX4({ busy: null });
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
    else toast(toFriendlyError(err, 'X-Ray processing failed. Try a clearer image or PDF.'), 'x');
  }
}

/** Pick an image (camera/gallery) and stage it for preview before spending credits (Mobile_App parity). */
export async function x4PickAndStageImage(kind: 'cam' | 'img'): Promise<void> {
  if (getS().x4.busy) return;
  const uid = getCurrentUid();
  if (isDemoHarnessMode() || !isLiveSession() || !uid) {
    await x4Handlers.x4Up(kind);
    return;
  }
  if (getS().me.credits < CREDIT_COSTS.xray) {
    openSheet('lowCredits');
    return;
  }
  try {
    const imgs = await pickImageFile(kind === 'cam' ? 'camera' : 'gallery', { includeBase64: false });
    if (imgs.length === 0) return;
    const f = imgs[0];
    if (!validatePickedFile(f.uri, f.size)) return;
    setX4({
      staged: {
        uri: f.uri,
        name: f.name,
        mimeType: f.mimeType,
        size: f.size,
        kind,
      },
    });
  } catch (err) {
    toast(toFriendlyError(err, 'Could not select image.'), 'x');
  }
}

/** Clear staged image selection on XrayhomeScreen. */
export function x4ClearStagedFile(): void {
  setX4({ staged: null });
}

/** Run X-Ray semantic extraction on the currently staged image. */
export async function x4RunStagedFile(): Promise<void> {
  if (getS().x4.busy) return;
  const staged = getS().x4.staged;
  if (!staged) return;
  const uid = getCurrentUid();
  if (isDemoHarnessMode() || !isLiveSession() || !uid) {
    setX4({ staged: null });
    await x4Handlers.x4Up(staged.kind);
    return;
  }
  if (getS().me.credits < CREDIT_COSTS.xray) {
    openSheet('lowCredits');
    return;
  }
  const curSub = getS().x4.sub;
  const targetSub = !curSub || curSub === 'all' ? 'polity' : normalizeXraySubject(curSub);
  setX4({ staged: null });
  await runLiveXrayExtraction(
    {
      uri: staged.uri,
      name: staged.name,
      mimeType: staged.mimeType,
      size: staged.size,
    },
    staged.kind,
    uid,
    targetSub,
  );
}

/** Interactive PDF picker that opens `PdfRangeSheet` before slicing/deducting credits. */
export async function x4PickPdfWithRange(): Promise<void> {
  if (getS().x4.busy) return;
  const uid = getCurrentUid();
  if (isLiveSession() && !isDemoHarnessMode() && uid && getS().me.credits < CREDIT_COSTS.xray) {
    openSheet('lowCredits');
    return;
  }
  if (isDemoHarnessMode() || !isLiveSession() || !uid) {
    await x4Handlers.x4Up('pdf');
    return;
  }
  try {
    const docFile = await pickDocumentFile('pdf');
    if (!docFile) return;
    if (!validatePickedFile(docFile.uri, docFile.size)) return;
    const curSub = getS().x4.sub;
    setS({
      pdfRangeDraft: {
        uri: docFile.uri,
        name: docFile.name,
        size: docFile.size,
        mimeType: docFile.mimeType,
        subject: curSub === 'all' || !curSub ? 'polity' : curSub,
        pageRange: '',
      },
    });
    openSheet('pdfRange');
  } catch (err) {
    toast(toFriendlyError(err, 'Could not pick PDF document.'), 'x');
  }
}

/** Runs X-Ray extraction for the staged `pdfRangeDraft` (from picker or share intent). */
export async function x4RunPdfWithRange(pageRangeOverride?: string): Promise<void> {
  if (getS().x4.busy) return;
  const draft = getS().pdfRangeDraft;
  if (!draft) {
    closeSheet();
    return;
  }
  if (!validatePickedFile(draft.uri, draft.size)) {
    setS({ pdfRangeDraft: null });
    closeSheet();
    return;
  }
  const uid = getCurrentUid();
  if (isDemoHarnessMode() || !isLiveSession() || !uid) {
    setS({ pdfRangeDraft: null });
    closeSheet();
    await x4Handlers.x4Up('pdf');
    return;
  }

  const rawSubject = draft.subject && draft.subject !== 'all' ? draft.subject : getS().x4.sub && getS().x4.sub !== 'all' ? getS().x4.sub : 'polity';
  const targetSubject = normalizeXraySubject(rawSubject);
  const range = pageRangeOverride !== undefined ? pageRangeOverride : draft.pageRange;
  setS({ pdfRangeDraft: null });
  closeSheet();
  await runLiveXrayExtraction(
    {
      uri: draft.uri,
      name: draft.name || 'document.pdf',
      mimeType: draft.mimeType || 'application/pdf',
      size: draft.size || 0,
    },
    'pdf',
    uid,
    targetSubject,
    range,
  );
}

/** Consumes staged `pdfRangeDraft` or pending `shareIntent` X-Ray payloads on `XrayhomeScreen`. */
export function consumeXrayShareIntent(): boolean {
  if (isDemoHarnessMode() || !isLiveSession()) return false;
  const s = getS();
  if (s.x4.busy) return false;

  if (s.pdfRangeDraft) {
    if (!validatePickedFile(s.pdfRangeDraft.uri, s.pdfRangeDraft.size)) {
      setS({ pdfRangeDraft: null });
      return false;
    }
    if (!s.sheet.on || s.sheet.key !== 'pdfRange') {
      openSheet('pdfRange');
    }
    return true;
  }

  const pending = getPendingSharePayload();
  const uid = getCurrentUid();
  if (!pending || !uid) return false;

  const firstFile = pending.files?.[0];
  if (!firstFile?.uri) return false;

  if (pending.type === 'document' || firstFile.mimeType === 'application/pdf' || /\.pdf$/i.test(firstFile.name || '')) {
    clearPendingSharePayload();
    if (!validatePickedFile(firstFile.uri, firstFile.size || 0)) return false;
    setS({
      pdfRangeDraft: {
        uri: firstFile.uri,
        name: firstFile.name || 'shared_document.pdf',
        size: firstFile.size || 0,
        mimeType: firstFile.mimeType || 'application/pdf',
        subject: normalizeXraySubject(pending.subject && pending.subject !== 'all' ? pending.subject : s.x4.sub && s.x4.sub !== 'all' ? s.x4.sub : 'polity'),
        pageRange: '',
      },
    });
    openSheet('pdfRange');
    return true;
  }

  if (pending.type === 'image' || firstFile.mimeType?.startsWith('image/')) {
    clearPendingSharePayload();
    if (!validatePickedFile(firstFile.uri, firstFile.size || 0)) return false;
    setX4({ staged: null });
    runLiveXrayExtraction(
      {
        uri: firstFile.uri,
        name: firstFile.name || 'shared_image.jpg',
        mimeType: firstFile.mimeType || 'image/jpeg',
        size: firstFile.size || 0,
      },
      'img',
      uid,
      pending.subject || s.x4.sub || 'polity',
    ).catch(() => { });
    return true;
  }

  return false;
}

let sharedHistoryUid: string | null = null;
let sharedHistoryRefCount = 0;
let sharedHistoryUnsub: (() => void) | null = null;
let sharedHistoryTimer: ReturnType<typeof setTimeout> | null = null;

function acquireSharedHistorySync(uid: string): () => void {
  if (sharedHistoryUid !== uid) {
    if (sharedHistoryTimer) {
      clearTimeout(sharedHistoryTimer);
      sharedHistoryTimer = null;
    }
    sharedHistoryUnsub?.();
    sharedHistoryUnsub = null;
    sharedHistoryRefCount = 0;
    sharedHistoryUid = uid;
  }
  sharedHistoryRefCount += 1;
  if (!sharedHistoryUnsub && !sharedHistoryTimer) {
    // Defer initial 87+ doc snapshot attachment past the 420ms page slide-in animation
    sharedHistoryTimer = setTimeout(() => {
      sharedHistoryTimer = null;
      if (sharedHistoryRefCount <= 0 || sharedHistoryUid !== uid || sharedHistoryUnsub) return;
      sharedHistoryUnsub = subscribeUserXrayHistory(uid, scans => {
        setS(s => {
          const incomingIds = new Set(scans.map(sc => sc.id));
          const localNew = s.XSC.filter(sc => sc.isNew && !incomingIds.has(sc.id));
          return { XSC: [...localNew, ...scans] };
        });
      });
    }, 450);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    sharedHistoryRefCount = Math.max(0, sharedHistoryRefCount - 1);
    if (sharedHistoryRefCount === 0) {
      if (sharedHistoryTimer) {
        clearTimeout(sharedHistoryTimer);
        sharedHistoryTimer = null;
      }
      if (sharedHistoryUnsub) {
        sharedHistoryUnsub();
        sharedHistoryUnsub = null;
      }
      sharedHistoryUid = null;
    }
  };
}

/** Real-time Firestore listener for subject-scoped `xray_active_session/{subjectSlug}` + shared `xray_history`. */
export function startXrayRealtimeSync(uid: string, subjectSlug: string): () => void {
  if (!uid || isDemoHarnessMode() || !isLiveSession()) return () => {};

  const releaseHistory = acquireSharedHistorySync(uid);

  const unsubActive = subscribeXrayActiveSession(uid, subjectSlug, session => {
    if (getS().x4.busy) return;
    if (!session) return;
    const remoteScan = session.scan;
    if (!remoteScan && !session.seenKeys && !session.mcqAnswers) return;
    setS(s => {
      const nextList = remoteScan
        ? s.XSC.some(sc => sc.id === remoteScan.id)
          ? s.XSC.map(sc => (sc.id === remoteScan.id ? remoteScan : sc))
          : [remoteScan, ...s.XSC]
        : s.XSC;
      const top = s.stack[s.stack.length - 1];
      const shouldSelectScan = Boolean(remoteScan) && (!s.x4.scan || top?.id === 'xrayhome');
      return {
        XSC: nextList,
        x4: {
          ...s.x4,
          ...(shouldSelectScan && remoteScan ? { scan: remoteScan.id } : {}),
          ...(session.seenKeys ? { seen: { ...s.x4.seen, ...session.seenKeys } } : {}),
          ...(session.mcqAnswers ? { mcq: { ...s.x4.mcq, ...session.mcqAnswers } } : {}),
        },
      };
    });
  });

  return () => {
    releaseHistory();
    unsubActive();
  };
}

/** x4OpenSheet (L9998-L10004) */
function x4OpenSheet(i: number): void {
  const sc = scanBy(getS().x4.scan);
  if (!sc || !sc.ins?.length) return;
  const idx = Math.max(0, Math.min(sc.ins.length - 1, i));
  const nextSeen = { ...getS().x4.seen, [sc.id + ':' + idx]: 1 };
  setX4({ cur: idx, seen: nextSeen });
  const sh = getS().sheet;
  // already open with the insight sheet: the content is replaced in place, no new slide
  if (!(sh.on && sh.key === 'xrayInsight')) openSheet('xrayInsight', { tall: true });

  const live = isLiveSession() && !isDemoHarnessMode();
  const liveUid = getCurrentUid();
  if (live && liveUid) {
    syncXrayActiveSession(liveUid, sc.s, {
      scanId: sc.id,
      activeInsightIdx: idx,
      activeTab: getS().x4.tab,
      seenKeys: nextSeen,
    }).catch(() => { });
  }

  // On-demand enrichment on any unanalyzed yellow highlight sentence
  if (live) {
    const curIns = sc.ins[idx];
    const sentence = insText(sc, idx);
    const key = `${sc.id}:${idx}`;
    const isFallbackPts =
      !curIns?.pts?.length ||
      curIns.pts.some(
        p =>
          p.startsWith('Exam-relevant statement') ||
          p.startsWith('Linked UPSC syllabus tags:') ||
          p === 'Extracted text analyzed.',
      );
    const hasFallbackMcq = !curIns?.mcq?.o?.length || curIns.mcq.o[0] === 'Statement is correct';
    const shouldEnrich = Boolean(
      curIns && sentence && !enrichedInsightKeys.has(key) && !inFlightInsightKeys.has(key) && (isFallbackPts || hasFallbackMcq),
    );

    if (shouldEnrich && curIns) {
      const { localContext, sectionHeading } = extractContextAndHeading(sc, idx, sentence, curIns.ctx);
      inFlightInsightKeys.add(key);
      currentLoadingInsightKey = key;
      notifyInsightLoading();

      xrayQueryAPI({
        sentence,
        subject: subN(sc.s),
        local_context: localContext,
        section_heading: sectionHeading,
      })
        .then(res => {
          const rawDeep =
            typeof res.deep_dive === 'string'
              ? res.deep_dive
              : typeof res.context_depth === 'string'
                ? res.context_depth
                : typeof res.content === 'string'
                  ? res.content
                  : '';
          const cleanDeep = rawDeep ? sanitizeXrayMarkdown(rawDeep) : '';
          const cleanMicro = res.micro_insight ? sanitizeXrayMarkdown(String(res.micro_insight)) : '';

          const pts = Array.isArray(res.points) && res.points.length > 0
            ? res.points.map(p => sanitizeXrayMarkdown(String(p ?? ''))).filter(Boolean)
            : cleanDeep
              ? cleanDeep
                .split(/(?<=[.!?])\s+|\n+/)
                .map(x => x.replace(/^[-*•]\s*/, '').trim())
                .filter(Boolean)
                .slice(0, 6)
              : cleanMicro
                ? [cleanMicro]
                : curIns.pts;

          const nextCtx =
            cleanMicro ||
            (typeof res.section_heading === 'string' && res.section_heading.trim()
              ? sanitizeXrayMarkdown(res.section_heading)
              : '') ||
            sectionHeading ||
            curIns.ctx;

          const rawHistory =
            typeof res.history === 'string' ? res.history : typeof res.static === 'string' ? res.static : '';
          const nextSt = (rawHistory ? sanitizeXrayMarkdown(rawHistory) : '') || curIns.st;

          const nextLinks = Array.isArray(res.pyq_links) && res.pyq_links.length > 0
            ? res.pyq_links.map(x => String(x ?? '')).filter(Boolean)
            : Array.isArray(res.syllabus_tags) && res.syllabus_tags.length > 0
              ? res.syllabus_tags.map(x => String(x ?? '')).filter(Boolean)
              : curIns.links;

          const mcqSource = res.mcq ?? res.prelims_mcq ?? res.prelims_practice;
          const nextMcq = mcqSource
            ? parseXrayBackendMcq(mcqSource, curIns.mcq.q, curIns.mcq.ex)
            : curIns.mcq;

          const nextCa = res.current_affairs !== undefined ? normalizeXrayCa(res.current_affairs) : [];
          const nextRefs = res.references !== undefined ? normalizeXrayRefs(res.references) : [];

          const enrichedIns = {
            ...curIns,
            ctx: nextCtx || curIns.ctx,
            pts: pts.length > 0 ? pts : curIns.pts,
            st: nextSt,
            links: nextLinks,
            mcq: {
              ...nextMcq,
              q: sanitizeXrayMarkdown(nextMcq.q) || nextMcq.q,
              ex: sanitizeXrayMarkdown(nextMcq.ex) || nextMcq.ex,
            },
            ca: nextCa.length > 0 ? nextCa : curIns.ca,
            refs: nextRefs.length > 0 ? nextRefs : curIns.refs,
          };

          enrichedInsightKeys.add(key);

          let updatedScan: X4Scan | undefined;
          setS(s => ({
            XSC: s.XSC.map(item => {
              if (item.id !== sc.id) return item;
              updatedScan = {
                ...item,
                ins: item.ins.map((insItem, insIdx) => (insIdx === idx ? enrichedIns : insItem)),
              };
              return updatedScan;
            }),
          }));

          const uid = getCurrentUid();
          if (uid && updatedScan) {
            saveXrayScanToFirestore(uid, updatedScan, updatedScan.s).catch(() => { });
          }
        })
        .catch(() => { })
        .finally(() => {
          inFlightInsightKeys.delete(key);
          if (currentLoadingInsightKey === key) {
            currentLoadingInsightKey = null;
          }
          notifyInsightLoading();
        });
    }
  }
}

export function x4DeleteScan(scanId: string): void {
  const targetId = (scanId || '').trim();
  if (!targetId) return;
  const remaining = getS().XSC.filter(item => item.id !== targetId);
  const activeRemoved = getS().x4.scan === targetId;
  setS(s => ({
    XSC: s.XSC.filter(item => item.id !== targetId),
    ...(activeRemoved ? { x4: { ...s.x4, scan: remaining[0]?.id ?? '', cur: 0 } } : {}),
  }));
  const uid = getCurrentUid();
  if (uid && isLiveSession() && !isDemoHarnessMode()) {
    deleteXrayScanFromFirestore(uid, targetId).catch(() => { });
  }
  toast('Scan removed from library', 'trash');
}

export const x4Handlers: HandlerMap = {
  x4Sub: k => setX4({ sub: k ?? '' }),
  x4Up: async kind => {
    if (getS().x4.busy) return;
    const k = getS().x4.sub;
    const top = getS().stack[getS().stack.length - 1];
    // `$('#x4Proc')` exists only while the library is the page on top
    if (!top || top.id !== 'xrayhome') return;
    const kd = kind ?? '';
    const uid = getCurrentUid();

    if (isLiveSession() && !isDemoHarnessMode() && uid && getS().me.credits < CREDIT_COSTS.xray) {
      openSheet('lowCredits');
      return;
    }

    if (isDemoHarnessMode() || !isLiveSession() || !uid) {
      setX4({ busy: { kind: kd, run: -1, done: 0, pc: 0 } });
      const rows = 5;
      for (let i = 0; i < rows; i++) {
        setX4(x => (x.busy ? { busy: { ...x.busy, run: i } } : {}));
        await wait(650);
        const p = Math.round(((i + 1) / rows) * 100);
        setX4(x => (x.busy ? { busy: { ...x.busy, run: -1, done: i + 1, pc: p } } : {}));
      }
      await wait(300);
      const list = getS().XSC;
      const base = list.find(x => x.s === k) ?? (k === 'all' ? list[0] : undefined);
      if (!base) {
        setX4({ busy: null });
        return;
      }
      const id = 'n' + Date.now();
      const d = today();
      const scan = { ...base, id, d: fmtShort(d) + ' ' + d.getFullYear(), isNew: true, src: (kd === 'pdf' ? 'Your PDF' : 'Your scan') + ' · ' + base.src };
      setS({ XSC: [scan, ...getS().XSC] });
      setX4({ busy: null });
      toast('Scan ready · ' + base.ins.length + ' insights found', 'xray');
      setX4({ cur: 0 });
      push('xray', id);
      return;
    }

    try {
      let pickedUri = '';
      let pickedName = '';
      let pickedMime = 'image/jpeg';
      let pickedSize = 0;

      if (kd === 'pdf') {
        const docFile = await pickDocumentFile('pdf');
        if (!docFile) return;
        pickedUri = docFile.uri;
        pickedName = docFile.name;
        pickedMime = docFile.mimeType;
        pickedSize = docFile.size;
      } else {
        const imgs = await pickImageFile(kd === 'cam' ? 'camera' : 'gallery', { includeBase64: false });
        if (imgs.length === 0) return;
        pickedUri = imgs[0].uri;
        pickedName = imgs[0].name;
        pickedMime = imgs[0].mimeType;
        pickedSize = imgs[0].size;
      }

      if (!validatePickedFile(pickedUri, pickedSize)) return;

      const targetSub = k === 'all' || !k ? 'polity' : k;
      await runLiveXrayExtraction(
        { uri: pickedUri, name: pickedName, mimeType: pickedMime, size: pickedSize },
        kd,
        uid,
        targetSub,
      );
    } catch (err) {
      console.warn('[XRay] x4Up failed:', err);
      setX4({ busy: null });
      toast(toFriendlyError(err, 'X-Ray processing failed. Try a clearer image or PDF.'), 'x');
    }
  },
  x4Lens: v => setX4({ lens: v ?? 'all' }),
  x4Ins: i => x4OpenSheet(Number(i)),
  x4Open: () => x4OpenSheet(getS().x4.cur),
  x4Nav: d => {
    const n = scanBy(getS().x4.scan)?.ins?.length ?? 0;
    if (n <= 0) return;
    setX4(x => ({ cur: Math.max(0, Math.min(n - 1, x.cur + Number(d))) }));
    x4ScrollTo(getS().x4.cur);
  },
  x4Step: d => {
    const n = scanBy(getS().x4.scan)?.ins?.length ?? 0;
    if (n <= 0) return;
    const i = Math.max(0, Math.min(n - 1, getS().x4.cur + Number(d)));
    setX4({ tab: 0 });
    x4OpenSheet(i);
    x4ScrollTo(i);
  },
  x4Tab: t => {
    const nt = Number(t);
    const old = getS().x4.tab;
    // `if (!b) return` happens after S.x4.tab is set (L10041)
    setX4({ tab: nt, dx: nt >= old ? 14 : -14 });
    const sc = scanBy(getS().x4.scan);
    const uid = getCurrentUid();
    if (sc && uid && isLiveSession() && !isDemoHarnessMode()) {
      syncXrayActiveSession(uid, sc.s, { scanId: sc.id, activeInsightIdx: getS().x4.cur, activeTab: nt }).catch(() => { });
    }
  },
  x4Mcq: k => {
    const sc = scanBy(getS().x4.scan);
    if (!sc) return;
    const key = sc.id + ':' + getS().x4.cur;
    // navigator.vibrate (L10045) is not ported: no haptics (CONTRACT.md section 10)
    const nextMcq = { ...getS().x4.mcq, [key]: k === 'r' ? ('r' as const) : Number(k) };
    setX4({ mcq: nextMcq });
    const uid = getCurrentUid();
    if (uid && isLiveSession() && !isDemoHarnessMode()) {
      syncXrayActiveSession(uid, sc.s, { scanId: sc.id, mcqAnswers: nextMcq }).catch(() => { });
    }
  },
  x4McqReset: () => {
    const sc = scanBy(getS().x4.scan);
    if (!sc) return;
    const key = sc.id + ':' + getS().x4.cur;
    const nextMcq = { ...getS().x4.mcq };
    delete nextMcq[key];
    setX4({ mcq: nextMcq });
    const uid = getCurrentUid();
    if (uid && isLiveSession() && !isDemoHarnessMode()) {
      syncXrayActiveSession(uid, sc.s, { scanId: sc.id, mcqAnswers: nextMcq }).catch(() => { });
    }
  },
  x4Save: async () => {
    const sc = scanBy(getS().x4.scan);
    if (!sc) return;
    const i = getS().x4.cur;
    const subj = subN(sc.s);
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      const sentence = insText(sc, i);
      const curIns = sc.ins?.[i];
      const content = `### ${curIns?.ctx || 'X-Ray Insight'}\n\n> ${sentence}\n\n${(curIns?.pts || []).map(p => `- ${p}`).join('\n')}`;
      saveCloudNote({
        userId: uid,
        title: `${sc.t} — Insight ${i + 1}`,
        subject: subj,
        categoryType: 'core',
        type: 'text',
        content,
        tags: curIns?.links?.slice(0, 3) || [sc.s],
        isStaged: false,
      }).catch(() => { });
    }
    toast('Insight saved to Notes › ' + subj, 'bookmark');
  },
  x4Ask: termArg => {
    const sc = scanBy(getS().x4.scan);
    if (!sc) return;
    let term = '';
    if (termArg) {
      try {
        term = decodeURIComponent(termArg).trim();
      } catch {
        term = termArg.trim();
      }
    }
    const i = getS().x4.cur;
    const excerpt = insText(sc, i);
    const prompt = term
      ? `Explain this UPSC statutory term: "${term}"`
      : excerpt
        ? `Unpack this UPSC concept: "${excerpt}"`
        : '';
    if (prompt) {
      setS({
        ctxOn: true,
        mnIn: prompt,
        mctx: {
          k: 'xray',
          label: `X-Ray · ${(sc.t || 'Scan').slice(0, 26)}`,
          p: ['Why does this matter for UPSC?', 'Give me a PYQ-style MCQ on this', 'How can I quote this in Mains?'],
        },
      });
    }
    closeSheet();
    setTimeout(() => fns.openMentor?.(), 300);
  },
  x4Quiz: () => {
    setX4({ tab: 2 });
    x4OpenSheet(0);
  },
  x4Term: k => {
    let term = k ?? '';
    try {
      term = decodeURIComponent(k ?? '');
    } catch {
      term = k ?? '';
    }
    openSheet('xrayTerm', { arg: term });
    const sc = scanBy(getS().x4.scan);
    const uid = getCurrentUid();
    if (sc && uid && isLiveSession() && !isDemoHarnessMode()) {
      syncXrayActiveSession(uid, sc.s, { scanId: sc.id, activeTerm: term }).catch(() => {});
    }
  },
  x4Flash: k => {
    let term = k ?? '';
    try {
      term = decodeURIComponent(k ?? '');
    } catch {
      term = k ?? '';
    }
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid && term) {
      const sc = scanBy(getS().x4.scan);
      const def = lookupTermDef(sc, term)[1] || `Key UPSC concept from ${sc?.t || 'X-Ray'}`;
      saveUserFlashcard(uid, {
        topic: subN(sc?.s || 'polity'),
        frontText: `What is ${term}?`,
        backText: def,
        language: getS().fcLang === 'hi' ? 'Hindi' : 'English',
      }).catch(() => { });
    }
    closeSheet();
    toast('“' + term + '” added to your flashcards', 'layers');
  },
  x4Coach: () => setX4({ coach: false }),
  x4Aa: () => {
    const fs = (getS().x4.fs + 1) % 3;
    setX4({ fs });
    toast(['Standard text', 'Larger text', 'Largest text'][fs], 'type');
  },
};

/** back() wrapper L10058-L10060: closing the reader closes its sheet. The library and the Learn card re-render from the store. */
export const x4Hooks: ShellHooks = {
  afterBack: t => {
    if (t.id === 'xray') closeSheet();
  },
};
