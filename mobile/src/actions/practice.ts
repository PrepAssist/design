// Handlers of the practice workstream: quiz, qbank, pqb, testquiz, engine, tests, history, mains, mainsResult, answerbank, answer, pastevals.
// OWNED BY THE PRACTICE WORKSTREAM. One entry per data-act verb whose owner in actions.map.json is
// "practice", named exactly like the verb and ported from the handler source the map points to.
// `refreshTop()` / `pqRedraw()` / `renderQuiz()` of the HTML rebuild the page from S; here the screens
// read the store, so a state write is the redraw. Where the HTML rebuilds the element (and so resets its
// scroll and replays its entry animation) the handler bumps a render counter the screen keys on.
import { ANSWERBANK, MAINSQ } from '../data';
import { nowMs, today } from '../env/clock';
import { back, closeSheet, openSheet, push, toast } from '../navigation/nav';
import { getS, setS } from '../store';
import { caPool } from '../screens/study/common/current';
import { generateCurrentAffairsQuiz } from '../services/studyHelpers';
import { fmtShort, mainsWithFor, mvAddPages, mvRunBlock } from '../screens/practice/logic/mains';
import { pqbNav, pqbPick } from '../screens/practice/logic/pqb';
import { newQuiz, quizResults } from '../screens/practice/logic/quiz';
import type { QuizState } from '../screens/practice/logic/quiz';
import {
  evaluateMainsAPI,
  extractQuizChunkedAPI,
  generateQuizAIAPI,
  safeReadFileBase64,
  type BackendQuizQuestion,
} from '../services/api';
import {
  getLiveMainsQuestions,
  getLiveTestSeriesList,
  notifyLiveHydration,
  setActiveEvaluation,
  setLiveTestSeriesList,
} from '../services/bootstrap';
import { cacheManager } from '../services/cacheManager';
import { CREDIT_COSTS, deductCredit, refundCredit } from '../services/credits';
import { extractUPSCKeywords, recordUserKeywordAttendance, syncKeywordsToFirestore } from '../services/keywords';
import { formatFileSizeLabel, pickDocumentFile, pickImageFile } from '../services/pickers';
import { startContinuousProgress } from '../services/progress';
import {
  deleteUserTestSeries,
  fetchQuestionBankCount,
  fetchQuestionBankPage,
  incrementTestSeriesAttempt,
  savePracticeProgressToFirestore,
  saveQuestionBankProgress,
  saveUserTestSeries,
  updateTestSeriesStats,
  type TestSeriesItem,
} from '../services/quiz';
import {
  MAX_PRACTICE_FILE_BYTES,
  PDF_QUIZ_CACHE_TTL_MS,
  addMainsPageFile,
  appendRecentLiveQuiz,
  applyPqbPracticeProgress,
  applyQuizPracticeProgress,
  clearActiveQuizQuestions,
  clearActiveQuizSession,
  clearLivePqbProgress,
  clearMainsPageFiles,
  clearSeriesPausedSession,
  computePdfCacheKey,
  dismissActiveQuizBanner,
  getActivePqbBank,
  getActiveQuizMeta,
  getActiveQuizQuestions,
  getEngineConfig,
  getLivePqbCursor,
  getLivePqbProgress,
  getLivePqbSolvedIds,
  getMainsPageFiles,
  getTqPickedFile,
  isLivePqbExhausted,
  isUsingLivePqb,
  mapBackendQuizToStore,
  mapEvaluateResponseToRecord,
  recordLivePqbAttempt,
  removeLastMainsPageFile,
  removeMainsPageFileAt,
  resolveQbSubjectKey,
  saveActiveQuizSession,
  setActivePqbBank,
  setActiveQuizQuestions,
  setLivePqbTotalCount,
  setTqPickedFile,
  setTqProgress,
  type LivePqbItem,
} from '../services/quizHelpers';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../services/session';
import { saveUserEvaluation, saveUserQuiz } from '../services/sync';
import type { CrossFns, HandlerMap, ShellHooks } from './types';

const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms)); // L5115

const syncAttemptKeywords = (texts: string[], source: 'prelims' | 'quiz_series') => {
  try {
    const kws = extractUPSCKeywords(texts.join(' '), 'General');
    if (kws.length > 0) {
      syncKeywordsToFirestore(
        kws.map(k => ({ keyword: k })),
        source,
      ).catch(() => {});
    }
  } catch {
    // Non-fatal
  }
};

// ---------------- quiz (L6703-L6709, L6996-L7003) ----------------

/** S.quiz.timer */
let quizTimer: ReturnType<typeof setInterval> | undefined;
const stopQuizTimer = (): void => {
  if (quizTimer !== undefined) clearInterval(quizTimer);
  quizTimer = undefined;
};

const setQuiz = (f: (q: QuizState) => Partial<QuizState>): void =>
  setS(s => (s.quiz ? { quiz: { ...s.quiz, ...f(s.quiz) } } : {}));

/** renderQuiz() (L6711): the page is rebuilt from S.quiz. */
const renderQuiz = (): void => setS(s => ({ quizRender: s.quizRender + 1 }));

/** startQuiz(fresh) L6703-L6709 */
function startQuiz(fresh: boolean, keepActive = false): void {
  const Q = getS().quiz;
  if (fresh || !Q || Q.done) {
    if (!keepActive) clearActiveQuizQuestions();
    setS({ quiz: newQuiz(nowMs()) });
  } else {
    setQuiz(() => ({ showRes: false }));
  }
  const st = getS().stack;
  if (st[st.length - 1]?.id !== 'quiz') push('quiz');
  renderQuiz(); // the view's mount (L6656)
  stopQuizTimer();
  quizTimer = setInterval(() => setS(s => ({ quizTick: s.quizTick + 1 })), 1000);
}

/** qSubmit's `$('.fb').scrollIntoView(...)` 80 ms later (L6999): the quiz screen subscribes. */
type Listener = () => void;
const fbListeners = new Set<Listener>();
let quizPersistTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleQuizPersist(uid: string | null): void {
  if (quizPersistTimer) clearTimeout(quizPersistTimer);
  quizPersistTimer = setTimeout(() => {
    quizPersistTimer = undefined;
    const cur = getS().quiz;
    if (!cur || cur.done) return;
    const items = getActiveQuizQuestions();
    const meta = getActiveQuizMeta();
    saveActiveQuizSession(cur, items, meta).catch(() => {});
    if (uid && meta?.source === 'series' && meta.testSeriesId && Object.keys(cur.sel).length > 0) {
      const answeredCount = Object.keys(cur.sel).length;
      const durationSec = Math.max(0, Math.round((nowMs() - cur.t0) / 1000));
      const correct = items.filter((q, idx) => cur.sel[idx] !== undefined && cur.sel[idx] === q.a).length;
      syncLiveTestSeriesProgress(uid, meta.testSeriesId, correct, items.length, false, answeredCount, durationSec);
    }
  }, 450);
}

export function onQuizFeedback(l: Listener): () => void {
  fbListeners.add(l);
  return () => fbListeners.delete(l);
}
/** pqPick's `$('.pq-ex').scrollIntoView(...)` 60 ms later (L8136). */
const pqExListeners = new Set<Listener>();
export function onPqExplanation(l: Listener): () => void {
  pqExListeners.add(l);
  return () => pqExListeners.delete(l);
}

// ---------------- pqb ----------------

/** pqRedraw (L8094): only when the top page is the pqb page. */
const pqRedraw = (): void => {
  const st = getS().stack;
  const p = st[st.length - 1];
  if (p && p.id === 'pqb') setS(s => ({ pqRender: s.pqRender + 1 }));
};

// ---------------- mains evaluation ----------------

/**
 * VIEWS.mains runs `if (!V.q) V.q = ANSWERBANK[0].t` every time the panel is built (push and every
 * refreshTop, L7865). The screen calls this when it mounts; the handlers that refresh it call it too.
 */
export function mainsRender(): void {
  const st = getS().stack;
  const t = st[st.length - 1];
  if (!t || t.id !== 'mains' || getS().mvDone === t.key) return;
  const live = isLiveSession() && !isDemoHarnessMode();
  const seed = getS().mvSeed;
  if (seed && seed.q && !getS().mv.q) {
    setS(x => ({ mv: { ...x.mv, q: seed.q }, mvSeed: null }));
    return;
  }
  if (!live && !getS().mv.q) {
    setS(x => ({ mv: { ...x.mv, q: ANSWERBANK[0].t } }));
  }
}

/** mvCount (L8106), the oninput of #mvT. */
export function mvCount(v: string): void {
  setS(s => ({ mv: { ...s.mv, typed: v } }));
}
/** `oninput="S.mv.q=this.value"` of #mvQ (L7869). */
export function mvSetQ(v: string): void {
  setS(s => ({ mv: { ...s.mv, q: v } }));
}

const MV_STEP = 560;
/** mvProcess (L8217-L8225) */
async function mvProcess(): Promise<void> {
  const st0 = getS().stack;
  const t0 = st0[st0.length - 1];
  // `const box = $('#mvRun'); if (!box) return;`: #mvRun exists only on the evaluation panel
  if (!t0 || t0.id !== 'mains' || getS().mvDone === t0.key) return;
  const steps = [
    'Reading your handwriting',
    'Mapping content to the syllabus',
    'Checking structure & word count',
    getS().mv.notes ? 'Comparing with your notes' : 'Comparing with model answers',
    'Writing examiner feedback',
  ];
  setS({ mvProcSteps: steps, mvProcRows: 0 });
  for (let i = 0; i < steps.length; i++) {
    await wait(MV_STEP);
    setS({ mvProcRows: i + 1 });
  }
  await wait(350);
  const st = getS().stack;
  const top = st[st.length - 1];
  if (!top || top.id !== 'mains') return;
  // top.id = 'mainsResult'; top.el.innerHTML = pageShell(VIEWS.mainsResult()); animateRubric(top.el)
  setS(s => ({ mvDone: top.key, mvProcRows: -1, mv: { ...s.mv, pages: 0 } }));
  toast('Evaluation ready · 20 credits used', 'check');
}

async function mvProcessLive(uid: string, charged = true): Promise<void> {
  const st0 = getS().stack;
  const t0 = st0[st0.length - 1];
  if (!t0 || t0.id !== 'mains' || getS().mvDone === t0.key) {
    if (charged) {
      await refundCredit(uid, CREDIT_COSTS.mains, 'Mains evaluation cancelled').catch(() => {});
    }
    return;
  }
  const mv = getS().mv;
  const steps = [
    'Reading your handwriting',
    'Mapping content to the syllabus',
    'Checking structure & word count',
    mv.notes ? 'Comparing with your notes' : 'Comparing with model answers',
    'Writing examiner feedback',
  ];
  setS({ mvProcSteps: steps, mvProcRows: 0 });
  const progress = startContinuousProgress(pct => {
    const row = Math.min(steps.length - 1, Math.floor((pct / 100) * steps.length));
    setS({ mvProcRows: row });
  }, 450);

  try {
    let imageBase64: string | undefined;
    let images: string[] | undefined;
    let primaryImageUri: string | undefined;
    if (mv.mode === 'hand') {
      const files = getMainsPageFiles();
      primaryImageUri = files[0]?.uri || undefined;
      const encoded: string[] = [];
      for (const f of files) {
        const raw = f.base64 || (f.uri ? await safeReadFileBase64(f.uri).catch(() => undefined) : undefined);
        if (raw) {
          const mime = f.mimeType || (/\.pdf$/i.test(f.name || '') ? 'application/pdf' : 'image/jpeg');
          encoded.push(raw.startsWith('data:') ? raw : `data:${mime};base64,${raw}`);
        }
      }
      if (encoded.length > 0) {
        imageBase64 = encoded[0];
        if (encoded.length > 1) images = encoded;
      }
    }
    const res = await evaluateMainsAPI({
      imageBase64,
      ...(images ? { images } : {}),
      answerText: mv.mode === 'type' ? mv.typed : undefined,
      questionContext: mv.q,
      wordLimit: mv.limit || 250,
      includeNotes: Boolean(mv.notes),
      includeCurrentAffairs: Boolean(mv.ca),
    });
    progress.stop();
    setS({ mvProcRows: steps.length });

    const matchQ = getLiveMainsQuestions().find(x => x.t.trim() === mv.q.trim());
    const typedWords = mv.typed.trim() ? mv.typed.trim().split(/\s+/).length : 0;
    const evRecord = mapEvaluateResponseToRecord(res, {
      question: mv.q.trim(),
      paper: matchQ?.p || (mv.limit >= 1000 ? 'Essay' : 'GS II'),
      maxScore: matchQ?.m || 15,
      imageUri: primaryImageUri,
      wordCount: mv.mode === 'type' ? typedWords : mv.limit || 250,
    });
    setActiveEvaluation(evRecord);
    saveUserEvaluation(evRecord, uid).catch(() => {});
    const kws = extractUPSCKeywords(mv.q, evRecord.paper);
    if (kws.length > 0) recordUserKeywordAttendance(uid, kws, 'mains').catch(() => {});
    clearMainsPageFiles();

    const st = getS().stack;
    const top = st[st.length - 1];
    if (!top || top.id !== 'mains') {
      setS({ mvProcRows: -1 });
      return;
    }
    setS(s => ({ mvDone: top.key, mvProcRows: -1, mv: { ...s.mv, pages: 0 } }));
    toast(`Evaluation ready · ${CREDIT_COSTS.mains} credits used`, 'check');
  } catch (err) {
    progress.stop();
    setS({ mvProcRows: -1 });
    if (charged) {
      await refundCredit(uid, CREDIT_COSTS.mains, 'AI Mains evaluation failed').catch(() => {});
    }
    toast(toFriendlyError(err, 'Could not evaluate answer.'), 'x');
  }
}

// ---------------- test series ----------------

const TQ_STEP = 650;

export const handlers: HandlerMap = {
  // quiz
  quiz: a => {
    closeSheet();
    if (a === 'ca') {
      generateCurrentAffairsQuiz(caPool(getS().ca.date), () => startQuiz(true, true));
      return;
    }
    startQuiz(false);
  },
  quizClose: () => {
    const Q = getS().quiz;
    const live = isLiveSession() && !isDemoHarnessMode();
    if (Q && !Q.done && Object.keys(Q.sel).length > 0) {
      if (live) {
        saveAndExitQuiz().catch(() => {});
        return;
      }
      toast('Progress saved — resume anytime', 'check');
    }
    back();
  },
  opt: k => {
    const Q = getS().quiz;
    if (!Q || Q.sub[Q.i]) return;
    setQuiz(q => ({ sel: { ...q.sel, [q.i]: Number(k) } }));
    renderQuiz();
  },
  qSubmit: () => {
    const Q = getS().quiz;
    setQuiz(q => ({ sub: { ...q.sub, [q.i]: true } }));
    renderQuiz();
    setTimeout(() => fbListeners.forEach(l => l()), 80);

    const uid = getCurrentUid();
    if (Q && isLiveSession() && !isDemoHarnessMode() && uid) {
      const updated = getS().quiz || Q;
      const items = getActiveQuizQuestions();
      const meta = getActiveQuizMeta();
      scheduleQuizPersist(uid);
      const current = items[updated.i];
      if (current) {
        const kws = [current.topic, ...(current.path || [])].filter(Boolean);
        const src = meta?.testSeriesId
          ? 'quiz_series'
          : meta?.source === 'ai'
            ? 'ai_prelims'
            : 'prelims';
        recordUserKeywordAttendance(uid, kws, src).catch(() => {});
      }
    }
  },
  qNext: () => {
    const Q = getS().quiz;
    const items = getActiveQuizQuestions();
    if (Q && Q.i < items.length - 1) {
      setQuiz(q => ({ i: q.i + 1 }));
      renderQuiz();
      if (isLiveSession() && !isDemoHarnessMode()) {
        scheduleQuizPersist(getCurrentUid());
      }
    }
  },
  qPrev: () => {
    const Q = getS().quiz;
    if (Q && Q.i > 0) {
      setQuiz(q => ({ i: q.i - 1 }));
      renderQuiz();
    }
  },
  qResults: () => {
    // renderResults() sets Q.done (L6746)
    const Q = getS().quiz;
    setQuiz(() => ({ showRes: true, done: true }));
    renderQuiz();

    const uid = getCurrentUid();
    if (Q && isLiveSession() && !isDemoHarnessMode() && uid) {
      clearActiveQuizSession().catch(() => {});
      const items = [...getActiveQuizQuestions()];
      const meta = getActiveQuizMeta();
      const res = quizResults(Q, items, true);
      const answers = items.map((_, idx) => (Q.sel[idx] !== undefined ? Q.sel[idx] : null));
      const durationSec = Math.max(1, Math.round((nowMs() - Q.t0) / 1000));
      const attemptSource: 'topic' | 'pdf' | 'pyq' | 'series' = meta?.testSeriesId
        ? 'series'
        : meta?.source === 'qbank'
          ? 'pyq'
          : meta?.source === 'pdf'
            ? 'pdf'
            : 'topic';
      const attemptRecord = {
        id: meta?.attemptId || `quiz_${Q.t0 || Date.now().toString(36)}`,
        topic: meta?.title || items[0]?.topic || 'Prelims Quiz',
        source: attemptSource,
        questions: items,
        answers,
        score: res.correct,
        totalQuestions: items.length,
        durationSec,
        ...(meta?.testSeriesId ? { testSeriesId: meta.testSeriesId } : {}),
        createdAt: Date.now(),
        completed: true,
      };
      appendRecentLiveQuiz(attemptRecord);
      const subjectKey =
        meta?.subjectKey ||
        resolveQbSubjectKey(`${meta?.title || ''} ${items[0]?.sub || ''} ${items[0]?.topic || ''}`) ||
        'general';
      const topicKey = meta?.topicKey || items[0]?.topic || meta?.title || 'Mixed';
      const nextPractice = applyQuizPracticeProgress({
        attemptId: attemptRecord.id,
        subjectKey,
        topicKey,
        attempted: items.length,
        correct: res.correct,
      });
      notifyLiveHydration();
      saveUserQuiz(attemptRecord, uid).catch(() => {});
      savePracticeProgressToFirestore(uid, nextPractice).catch(() => {});
      if (meta?.testSeriesId) {
        clearSeriesPausedSession(meta.testSeriesId).catch(() => {});
        const answeredCount = Object.keys(Q.sel).length;
        syncLiveTestSeriesProgress(uid, meta.testSeriesId, res.correct, items.length, false, answeredCount, durationSec);
      }
      syncAttemptKeywords(
        items.map(it => `${it.topic} ${it.path?.join(' ') || ''}`),
        meta?.testSeriesId ? 'quiz_series' : 'prelims',
      );
    }
  },
  qGo: k => {
    setQuiz(() => ({ showRes: false, i: Number(k) }));
    renderQuiz();
  },
  engineGo: async () => {
    if (getS().engBusy) return;
    const st = getS().stack;
    const t = st[st.length - 1];
    const uid = getCurrentUid();
    if (!isLiveSession() || isDemoHarnessMode() || !uid) {
      setS({ engBusy: t ? t.key : 0 });
      await wait(1300);
      setS({ engBusy: 0 });
      back();
      startQuiz(true);
      toast('10 questions generated around your weak areas', 'bolt');
      return;
    }

    const cfg = getEngineConfig();
    const topicLabel = cfg.subjects.length > 0 ? cfg.subjects.join(', ') : 'Indian Polity & Economy';
    setS({ engBusy: t ? t.key : 0 });
    let charged = false;
    try {
      await deductCredit(uid, CREDIT_COSTS.prelimsAi, `AI Prelims Engine · ${topicLabel}`);
      charged = true;
    } catch (err) {
      setS({ engBusy: 0 });
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
      else toast(toFriendlyError(err), 'x');
      return;
    }
    try {
      const lang = cfg.language || (getS().lang === 'hi' ? 'Hindi' : 'English');
      const res = await generateQuizAIAPI({
        topic: `${topicLabel} (${cfg.source})`,
        difficulty: cfg.difficulty,
        numQuestions: cfg.numQuestions,
        language: lang,
      });
      const qs = mapBackendQuizToStore(res.results, topicLabel);
      if (qs.length === 0) throw new Error('No questions generated for the selected filters.');
      setActiveQuizQuestions(qs, { source: 'ai', title: topicLabel });
      syncAttemptKeywords([topicLabel, ...qs.map(q => q.topic)], 'prelims');
      setS({ engBusy: 0 });
      back();
      startQuiz(true, true);
      toast(`${qs.length} questions generated around your weak areas`, 'bolt');
    } catch (err) {
      setS({ engBusy: 0 });
      if (charged) {
        await refundCredit(uid, CREDIT_COSTS.prelimsAi, 'AI Engine generation failed').catch(() => {});
      }
      toast(toFriendlyError(err), 'x');
    }
  },
  testStart: a => {
    startQuiz(true, a === 'keep');
    toast('Test started — timer is running', 'clock');
  },
  qbank: s => {
    closeSheet();
    push('qbank', s ?? '');
  },

  // the older Mains flow (renderMains, L6786-L6802). Its view was replaced at L7865, so no screen shows
  // S.mains any more: renderMains() finds no #mainsBody and returns. The state writes are kept.
  mPick: id => {
    const M = getS().mains;
    if (!M || id === undefined) return; // S.mains.q on undefined throws in the HTML
    setS({ mains: { ...M, q: id }, mainsQ: id });
  },
  mStep: n => {
    const M = getS().mains;
    if (!M) return;
    setS({ mains: { ...M, step: Number(n) } });
  },
  mAdd: () => {
    const M = getS().mains;
    if (M && M.pages < 3) setS({ mains: { ...M, pages: M.pages + 1 } });
  },
  // the final A.mSubmit (L7629)
  mSubmit: () => {
    const s = getS();
    const M = s.mains;
    if (!M || !M.pages) return;
    if (s.me.credits < 20) return openSheet('lowCredits');
    setS({
      me: { ...s.me, credits: s.me.credits - 20, ledger: [{ t: 'AI Mains evaluation · GS II', d: fmtShort(today()), v: -20 }, ...s.me.ledger] },
      mains: { ...M, step: 3 },
    });
  },
  // the final A.mForce (L8165)
  mForce: () => {
    closeSheet();
    mvProcess().catch(() => {});
  },
  // the final A.mainsWith (L8156)
  mainsWith: id => {
    const live = isLiveSession() && !isDemoHarnessMode();
    const bank = live ? getLiveMainsQuestions() : ANSWERBANK;
    const w = mainsWithFor(id, bank, live ? [] : MAINSQ);
    closeSheet();
    setS(s => ({ mv: { ...s.mv, q: w.q, limit: w.limit } }));
    const st = getS().stack;
    const t = st[st.length - 1];
    if (!(t && t.id === 'mains' && getS().mvDone !== t.key)) push('mains');
    mainsRender();
  },
  modelOpen: id => {
    const st = getS().stack;
    const t = st[st.length - 1];
    if (!t || !id) return;
    const k = `${t.key}:${id}`;
    setS(s => ({ modelOpen: { ...s.modelOpen, [k]: !s.modelOpen[k] } }));
  },

  // mains evaluation panel (L8158-L8165)
  mvMode: m => {
    setS(s => ({ mv: { ...s.mv, mode: m ?? '' } }));
    mainsRender();
  },
  mvLim: n => {
    setS(s => ({ mv: { ...s.mv, limit: Number(n) } }));
    mainsRender();
  },
  mvCtx: k => {
    if (k !== 'notes' && k !== 'ca') return;
    setS(s => ({ mv: { ...s.mv, [k]: !s.mv[k] } }));
    mainsRender();
  },
  mvAdd: src => {
    const n = mvAddPages(getS().mv.pages);
    if (n === null) {
      toast('Up to 4 pages per answer', 'x');
      return;
    }
    const uid = getCurrentUid();
    if (!isLiveSession() || isDemoHarnessMode() || !uid || !src) {
      setS(s => ({ mv: { ...s.mv, pages: n } }));
      mainsRender();
      return;
    }

    (async () => {
      try {
        const picked =
          src === 'camera'
            ? (await pickImageFile('camera'))[0]
            : src === 'image'
              ? (await pickImageFile('gallery'))[0]
              : await pickDocumentFile('pdf');
        if (!picked) return;
        if (!picked.uri?.trim() && !picked.base64) {
          toast('Could not read the selected file. Please try another.', 'x');
          return;
        }
        if (typeof picked.size === 'number' && picked.size > MAX_PRACTICE_FILE_BYTES) {
          toast('File exceeds the 100 MB size limit. Please choose a smaller file.', 'x');
          return;
        }
        addMainsPageFile({
          uri: picked.uri,
          name: picked.name,
          mimeType: picked.mimeType,
          size: picked.size,
          base64: picked.base64,
        });
        setS(s => ({ mv: { ...s.mv, pages: mvAddPages(s.mv.pages) ?? 4 } }));
        mainsRender();
        toast(`Added ${picked.name}`, 'check');
      } catch (err) {
        toast(toFriendlyError(err, 'Could not pick answer page.'), 'x');
      }
    })();
  },
  mvDel: idxStr => {
    const idx = idxStr !== undefined && idxStr !== '' ? Number(idxStr) : NaN;
    if (Number.isInteger(idx) && idx >= 0) removeMainsPageFileAt(idx);
    else removeLastMainsPageFile();
    setS(s => ({ mv: { ...s.mv, pages: Math.max(0, s.mv.pages - 1) } }));
    mainsRender();
  },
  mvRun: () => {
    if (getS().mvProcRows >= 0 || mvRunInFlight) return;
    mainsRender(); // the panel was built (with its default question) before anything on it can be pressed
    const s = getS();
    const b = mvRunBlock(s.mv);
    if (b) return toast(b.msg, b.icon);
    const uid = getCurrentUid();
    if (!isLiveSession() || isDemoHarnessMode() || !uid) {
      if (s.me.credits < 20) return openSheet('lowCredits');
      setS({ me: { ...s.me, credits: s.me.credits - 20, ledger: [{ t: 'AI Mains evaluation', d: fmtShort(today()), v: -20 }, ...s.me.ledger] } });
      mvProcess().catch(() => {});
      return;
    }

    const st0 = getS().stack;
    const t0 = st0[st0.length - 1];
    if (!t0 || t0.id !== 'mains' || getS().mvDone === t0.key) return;

    if (s.mv.mode === 'hand') {
      const files = getMainsPageFiles();
      if (files.length === 0) {
        toast('Add at least one valid answer page before evaluating.', 'camera');
        return;
      }
      const invalidFile = files.find(f => !f.uri?.trim() && !f.base64);
      if (invalidFile) {
        toast('Could not read one of the selected answer pages. Please re-upload.', 'x');
        return;
      }
      const oversizedFile = files.find(f => typeof f.size === 'number' && f.size > MAX_PRACTICE_FILE_BYTES);
      if (oversizedFile) {
        toast('Uploaded answer page exceeds the 100 MB size limit.', 'x');
        return;
      }
    }

    mvRunInFlight = true;
    (async () => {
      let charged = false;
      try {
        await deductCredit(uid, CREDIT_COSTS.mains, 'AI Mains evaluation');
        charged = true;
        await mvProcessLive(uid, charged);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
        else toast(toFriendlyError(err), 'x');
      } finally {
        mvRunInFlight = false;
      }
    })();
  },

  // pqb (L8136-L8141)
  pqPick: k => {
    const P = getS().pqb;
    const nextPatch = pqbPick(P, Number(k));
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      const bank = getActivePqbBank();
      const q = bank[P.i % Math.max(1, bank.length)] as LivePqbItem | undefined;
      const alreadySolved = q?.id ? Boolean(getLivePqbProgress().solvedByQuestionId?.[q.id]) : false;
      if (q?.id) {
        recordLivePqbAttempt(q.id, {
          selectedIndex: Number(k),
          correct: Number(k) === q.a,
          attemptedAt: nowMs(),
          ...(q.topic ? { topic: q.topic } : {}),
          ...(q.subj || q.subject ? { subject: q.subj || q.subject } : {}),
        });
      }
      const liveProg = getLivePqbProgress();
      const liveSolvedCount = Object.keys(liveProg.solvedByQuestionId || {}).length;
      if (q && !alreadySolved) {
        const subjectKey = resolveQbSubjectKey(q.subj || q.subject || q.topic) || 'general';
        const nextPractice = applyPqbPracticeProgress({
          subjectKey,
          topicKey: q.topic || 'Mixed',
          correct: Number(k) === q.a,
        });
        savePracticeProgressToFirestore(uid, nextPractice).catch(() => {});
      }
      setS({ pqb: { ...P, ...nextPatch, done: liveSolvedCount > 0 ? liveSolvedCount : nextPatch.done } });
      pqRedraw();
      notifyLiveHydration();
      setTimeout(() => pqExListeners.forEach(l => l()), 60);
      saveQuestionBankProgress(uid, nextPatch.sel, P.i, liveProg).catch(() => {});
      if (q) recordUserKeywordAttendance(uid, [q.topic, q.subj], 'prelims_unlimited').catch(() => {});
      return;
    }

    setS({ pqb: { ...P, ...nextPatch } });
    pqRedraw();
    setTimeout(() => pqExListeners.forEach(l => l()), 60);
  },
  pqNav: d => {
    const nextIdx = pqbNav(getS().pqb.i, Number(d));
    setS(s => ({ pqb: { ...s.pqb, i: nextIdx } }));
    pqRedraw();

    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      saveQuestionBankProgress(uid, getS().pqb.sel, nextIdx).catch(() => {});
      const bank = getActivePqbBank();
      if (isUsingLivePqb() && !isLivePqbExhausted() && nextIdx >= bank.length - 3) {
        const lang = getS().pqb.lang === 'hi' ? 'Hindi' : 'English';
        fetchQuestionBankPage({
          language: lang,
          pageSize: 15,
          cursor: getLivePqbCursor(),
          solvedIds: getLivePqbSolvedIds(),
          minUnsolved: 15,
        })
          .then(page => {
            if (page.items.length > 0) {
              setActivePqbBank(page.items, page.nextCursor, true);
              pqRedraw();
            }
          })
          .catch(() => {});
      }
    }
  },
  pqLang: l => {
    const nextLang = l ?? '';
    setS(s => ({ pqb: { ...s.pqb, lang: nextLang, i: isLiveSession() && !isDemoHarnessMode() ? 0 : s.pqb.i } }));
    pqRedraw();
    if (isLiveSession() && !isDemoHarnessMode()) {
      const apiLang = nextLang === 'hi' ? 'Hindi' : 'English';
      Promise.all([
        fetchQuestionBankPage({
          language: apiLang,
          pageSize: 15,
          solvedIds: getLivePqbSolvedIds(),
          minUnsolved: 15,
        }),
        fetchQuestionBankCount(apiLang),
      ])
        .then(([page, totalCount]) => {
          setLivePqbTotalCount(totalCount);
          setActivePqbBank(page.items, page.nextCursor, false);
          pqRedraw();
        })
        .catch(() => {});
    }
  },
  pqReset: () => {
    const nextRevision = (getS().pqb.revision || 0) + 1;
    setS(s => ({ pqb: { ...s.pqb, sel: {}, i: 0, done: 0, revision: nextRevision } }));
    clearLivePqbProgress();
    pqRedraw();
    toast(`Progress reset · Revision ${nextRevision}`, 'refresh');
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      saveQuestionBankProgress(uid, {}, 0, {
        solvedByQuestionId: {},
        solvedTimestamps: {},
        revisionCount: nextRevision,
      }).catch(() => {});
    }
  },
  pqHist: () => openSheet('pqbAttempts'),
  pqGo: i => {
    closeSheet();
    setS(s => ({ pqb: { ...s.pqb, i: Number(i) } }));
    pqRedraw();
  },

  // test series (L8143-L8151)
  tqTab: t => setS(s => ({ tq: { ...s.tq, tab: t ?? '' } })),
  tqLang: l => setS(s => ({ tq: { ...s.tq, lang: l ?? '' } })),
  tqPick: () => {
    if (!isLiveSession() || isDemoHarnessMode()) {
      setS(s => ({ tq: { ...s.tq, file: { n: 'Mock_Test_13_GS1_' + (s.tq.lang === 'hi' ? 'Hindi' : 'English') + '.pdf', pg: 48, sz: '6.2 MB' } } }));
      toast('PDF selected', 'file');
      return;
    }
    pickDocumentFile('pdf')
      .then(picked => {
        if (!picked) return;
        if (!picked.uri?.trim()) {
          toast('Could not read the selected PDF. Please choose another file.', 'x');
          return;
        }
        if (typeof picked.size === 'number' && picked.size > MAX_PRACTICE_FILE_BYTES) {
          toast('PDF exceeds the 100 MB size limit. Please choose a smaller file.', 'x');
          return;
        }
        setTqPickedFile({ uri: picked.uri, name: picked.name, size: picked.size });
        const estPages = Math.max(1, Math.min(200, Math.round((picked.size || 200_000) / 80_000)));
        setS(s => ({
          tq: {
            ...s.tq,
            file: { n: picked.name, pg: estPages, sz: formatFileSizeLabel(picked.size || 0) },
          },
        }));
        toast(`Selected ${picked.name}`, 'file');
      })
      .catch(err => toast(toFriendlyError(err, 'Could not pick PDF.'), 'x'));
  },
  tqClear: () => {
    setTqPickedFile(null);
    setS(s => ({ tq: { ...s.tq, file: null } }));
  },
  tqGo: async () => {
    const T = getS().tq;
    if (!T.file || T.busy) return;
    const uid = getCurrentUid();
    const picked = getTqPickedFile();
    if (!isLiveSession() || isDemoHarnessMode() || !uid || !picked) {
      setS({ tq: { ...T, busy: true }, tqBusyRows: 0 });
      for (let i = 0; i < 4; i++) {
        await wait(TQ_STEP);
        setS({ tqBusyRows: i + 1 });
      }
      await wait(400);
      setS(s => ({
        tq: {
          ...s.tq,
          lib: [{ t: 'Mock Test 13 · GS Paper I', q: 100, best: 0, att: 0, d: fmtShort(today()), lang: s.tq.lang === 'hi' ? 'Hindi' : 'English' }, ...s.tq.lib],
          file: null,
          busy: false,
          tab: 'lib',
        },
        tqBusyRows: -1,
      }));
      toast('100 questions ready · saved to your library', 'check');
      return;
    }

    if (!picked.uri?.trim()) {
      toast('Could not read the selected PDF. Please pick another file.', 'x');
      return;
    }
    if (typeof picked.size === 'number' && picked.size > MAX_PRACTICE_FILE_BYTES) {
      toast('PDF exceeds the 100 MB size limit. Please select a smaller file.', 'x');
      return;
    }

    setS(s => ({ tq: { ...s.tq, busy: true }, tqBusyRows: 0 }));
    const lang: 'English' | 'Hindi' = T.lang === 'hi' ? 'Hindi' : 'English';
    const fileHash = computePdfCacheKey(picked.name, picked.size || 0, lang);
    const title = picked.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() || 'Uploaded Test Series';

    setTqProgress(10, 'Checking extraction cache...');
    const cachedRaw = await cacheManager.get<BackendQuizQuestion[]>(fileHash).catch(() => null);
    if (Array.isArray(cachedRaw) && cachedRaw.length > 0) {
      setS(s => ({ tq: { ...s.tq, busy: true }, tqBusyRows: 4 }));
      setTqProgress(100, 'Loaded from instant cache!');
      try {
        const questions = cachedRaw.slice(0, 100);
        const seriesId = await saveUserTestSeries(uid, {
          title,
          fileName: picked.name,
          fileSize: picked.size || 0,
          fileHash,
          language: lang,
          totalQuestions: questions.length,
          questions,
        });
        const savedItem: TestSeriesItem = {
          id: seriesId,
          userId: uid,
          title,
          fileName: picked.name,
          fileSize: picked.size || 0,
          fileHash,
          language: lang,
          totalQuestions: questions.length,
          questions,
          attemptsCount: 1,
          bestScore: 0,
          lastAttemptedAt: Date.now(),
          createdAt: Date.now(),
        };
        setLiveTestSeriesList([savedItem, ...getLiveTestSeriesList().filter(x => x.id !== seriesId)]);
        setTqPickedFile(null);
        setS(s => ({
          tq: {
            ...s.tq,
            lib: [
              { t: savedItem.title, q: savedItem.totalQuestions, best: 0, att: 1, d: fmtShort(today()), lang: savedItem.language },
              ...s.tq.lib.filter(x => x.t !== savedItem.title),
            ],
            file: null,
            busy: false,
            tab: 'lib',
          },
          tqBusyRows: -1,
        }));
        const qs = mapBackendQuizToStore(savedItem.questions, savedItem.title);
        setActiveQuizQuestions(qs, { source: 'series', testSeriesId: savedItem.id, title: savedItem.title, fromConvert: true });
        startQuiz(true, true);
        toast(`${savedItem.totalQuestions} questions loaded from cache`, 'check');
        return;
      } catch {
        setS(s => ({ tq: { ...s.tq, busy: false }, tqBusyRows: -1 }));
        // Fall through to normal flow if cache persistence failed
      }
    }

    let charged = false;
    try {
      await deductCredit(uid, CREDIT_COSTS.pdfQuiz, `Test Series · ${picked.name}`);
      charged = true;
    } catch (err) {
      setS(s => ({ tq: { ...s.tq, busy: false }, tqBusyRows: -1 }));
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
      else toast(toFriendlyError(err), 'x');
      return;
    }

    setS(s => ({ tq: { ...s.tq, busy: true }, tqBusyRows: 0 }));
    setTqProgress(15, 'Analyzing document...');
    const jobId = `tq_${Date.now().toString(36)}`;
    try {
      const res = await extractQuizChunkedAPI(picked.uri, picked.name, lang, jobId, (pct, status) => {
        const row = pct >= 85 ? 3 : pct >= 55 ? 2 : pct >= 25 ? 1 : 0;
        setS({ tqBusyRows: row });
        setTqProgress(pct, status || 'Extracting questions...');
      });
      setS({ tqBusyRows: 4 });
      setTqProgress(100, 'Finalizing test series...');
      const questions = (res.results || []).slice(0, 100);
      if (questions.length === 0) {
        throw new Error("The AI couldn't find any MCQs in this PDF. Make sure it contains text-based questions.");
      }
      await cacheManager.set(fileHash, questions, PDF_QUIZ_CACHE_TTL_MS).catch(() => {});
      const seriesId = await saveUserTestSeries(uid, {
        title,
        fileName: picked.name,
        fileSize: picked.size || 0,
        fileHash,
        language: lang,
        totalQuestions: questions.length,
        questions,
      });
      const savedItem: TestSeriesItem = {
        id: seriesId,
        userId: uid,
        title,
        fileName: picked.name,
        fileSize: picked.size || 0,
        fileHash,
        language: lang,
        totalQuestions: questions.length,
        questions,
        attemptsCount: 1,
        bestScore: 0,
        lastAttemptedAt: Date.now(),
        createdAt: Date.now(),
      };
      setLiveTestSeriesList([savedItem, ...getLiveTestSeriesList().filter(x => x.id !== seriesId)]);
      syncAttemptKeywords([title, ...questions.slice(0, 15).map(q => q.topic || q.questionText || '')], 'quiz_series');
      setTqPickedFile(null);
      setS(s => ({
        tq: {
          ...s.tq,
          lib: [
            { t: savedItem.title, q: savedItem.totalQuestions, best: 0, att: 1, d: fmtShort(today()), lang: savedItem.language },
            ...s.tq.lib.filter(x => x.t !== savedItem.title),
          ],
          file: null,
          busy: false,
          tab: 'lib',
        },
        tqBusyRows: -1,
      }));
      const qs = mapBackendQuizToStore(savedItem.questions, savedItem.title);
      setActiveQuizQuestions(qs, { source: 'series', testSeriesId: savedItem.id, title: savedItem.title, fromConvert: true });
      startQuiz(true, true);
      toast(`${savedItem.totalQuestions} questions ready · timer started`, 'check');
    } catch (err) {
      setS(s => ({ tq: { ...s.tq, busy: false }, tqBusyRows: -1 }));
      setTqProgress(0, '');
      if (charged) {
        await refundCredit(uid, CREDIT_COSTS.pdfQuiz, 'Test Series extraction failed').catch(() => {});
      }
      toast(toFriendlyError(err, 'Could not convert PDF into quiz.'), 'x');
    }
  },
  tqStart: arg => {
    const raw = String(arg ?? '').trim();
    if (!raw) return;
    const live = isLiveSession() && !isDemoHarnessMode();
    const liveSeries = live ? getLiveTestSeriesList() : [];
    const lib = getS().tq.lib;

    const byIdIdx = liveSeries.findIndex(ts => ts.id === raw);
    let k = -1;
    let match: TestSeriesItem | undefined;
    if (byIdIdx >= 0) {
      match = liveSeries[byIdIdx];
      const libMatchIdx = lib.findIndex(item => item.t === match!.title);
      k = libMatchIdx >= 0 ? libMatchIdx : byIdIdx;
    } else if (/^\d+$/.test(raw)) {
      k = Number(raw);
      const libItem = lib[k];
      if (!libItem && !liveSeries[k]) return;
      match = (libItem ? liveSeries.find(ts => ts.title === libItem.t) : undefined) || liveSeries[k];
    } else {
      return;
    }

    const x = lib[k];
    if (!x && !match) return;
    if (x) {
      setS(s => ({ tq: { ...s.tq, lib: s.tq.lib.map((y, j) => (j === k ? { ...y, att: y.att + 1 } : y)) } }));
    }
    if (match && Array.isArray(match.questions) && match.questions.length > 0) {
      const uid = getCurrentUid();
      clearSeriesPausedSession(match.id).catch(() => {});
      if (live && uid) {
        const nextList = liveSeries.map(ts =>
          ts.id === match!.id
            ? {
                ...ts,
                attemptsCount: (ts.attemptsCount || 0) + 1,
                lastAnsweredCount: 0,
                lastDurationSec: 0,
                lastScore: 0,
                lastAccuracy: 0,
                lastAttemptedAt: Date.now(),
              }
            : ts,
        );
        setLiveTestSeriesList(nextList);
        incrementTestSeriesAttempt(uid, match.id).catch(() => {});
      }
      const qs = mapBackendQuizToStore(match.questions, match.title);
      setActiveQuizQuestions(qs, { source: 'series', testSeriesId: match.id, title: match.title });
      startQuiz(true, true);
    } else {
      if (live) {
        toast('This test series does not contain saved questions.', 'x');
        return;
      }
      startQuiz(true);
    }
    toast(`${match?.title || x?.t || 'Test Series'} · timer started`, 'clock');
  },

  // answer bank (L8153-L8155)
  abLang: l => setS(s => ({ ab: { ...s.ab, lang: l ?? '' } })),
  abP: p => setS(s => ({ ab: { ...s.ab, p: p ?? '' } })),
  abOpen: id => {
    if (id === undefined) return;
    setS(s => ({ ab: { ...s.ab, open: { ...s.ab.open, [id]: !s.ab.open[id] } } }));
  },
};

function resetMainsDraft(): void {
  clearMainsPageFiles();
  setS(s => ({
    mvDone: 0,
    mvProcRows: -1,
    mvSeed: null,
    mv: { ...s.mv, q: '', typed: '', pages: 0 },
  }));
}

/** Calls the shell functions make into this area (see ShellHooks in ./types). */
export const hooks: ShellHooks = {
  // back(): `if (top.id === 'quiz') clearInterval(S.quiz && S.quiz.timer)` (L6493)
  afterBack: top => {
    if (top.id === 'quiz') stopQuizTimer();
    if (top.id === 'mains') resetMainsDraft();
  },
  // closeAllPages(): `if (S.quiz) clearInterval(S.quiz.timer)` (L6498)
  onCloseAllPages: () => {
    if (getS().quiz) stopQuizTimer();
    resetMainsDraft();
  },
};

/** Functions of this area that base or another area calls directly (see CrossFns in ./types). */
export const fns: Partial<CrossFns> = { startQuiz };

function syncLiveTestSeriesProgress(
  uid: string,
  seriesId: string,
  correct: number,
  totalQuestions: number,
  incrementAttempt: boolean,
  answeredCount?: number,
  durationSec?: number,
): void {
  const pct = totalQuestions > 0 ? Math.round((correct / totalQuestions) * 100) : 0;
  const list = getLiveTestSeriesList();
  let updatedTitle = '';
  const nextList = list.map(ts => {
    if (ts.id !== seriesId) return ts;
    updatedTitle = ts.title;
    return {
      ...ts,
      attemptsCount: (ts.attemptsCount || 0) + (incrementAttempt ? 1 : 0),
      ...(typeof answeredCount === 'number' ? { lastAnsweredCount: answeredCount } : {}),
      ...(typeof durationSec === 'number' ? { lastDurationSec: durationSec } : {}),
      lastScore: correct,
      lastAccuracy: pct,
      bestScore: Math.max(ts.bestScore || 0, correct),
      bestAccuracy: Math.max(ts.bestAccuracy || 0, pct),
      lastAttemptedAt: Date.now(),
    };
  });
  setLiveTestSeriesList(nextList);
  if (updatedTitle) {
    setS(s => ({
      tq: {
        ...s.tq,
        lib: s.tq.lib.map(item =>
          item.t === updatedTitle
            ? {
                ...item,
                best: Math.max(item.best, correct),
                att: item.att + (incrementAttempt ? 1 : 0),
              }
            : item,
        ),
      },
    }));
  }
  updateTestSeriesStats(uid, seriesId, correct, pct, incrementAttempt, answeredCount, durationSec).catch(() => {});
}

/** Standalone exported actions for M5A UI controls (without adding new act() verb keys). */
export async function saveAndExitQuiz(): Promise<void> {
  if (quizPersistTimer) {
    clearTimeout(quizPersistTimer);
    quizPersistTimer = undefined;
  }
  stopQuizTimer();
  const Q = getS().quiz;
  if (Q && !Q.done) {
    const items = getActiveQuizQuestions();
    const meta = getActiveQuizMeta();
    await saveActiveQuizSession(Q, items, meta);
    const uid = getCurrentUid();
    if (uid && isLiveSession() && !isDemoHarnessMode()) {
      const answeredKeys = Object.keys(Q.sel);
      const answeredCount = answeredKeys.length;
      const durationSec = Math.max(0, Math.round((nowMs() - Q.t0) / 1000));
      const correct = items.filter((q, idx) => Q.sel[idx] !== undefined && Q.sel[idx] === q.a).length;
      if (meta?.source === 'series' && meta.testSeriesId && (answeredCount > 0 || durationSec > 0)) {
        syncLiveTestSeriesProgress(uid, meta.testSeriesId, correct, items.length, false, answeredCount, durationSec);
      }
      if (answeredCount > 0) {
        const answers: Array<number | null> = items.map((_, idx) => (Q.sel[idx] !== undefined ? Q.sel[idx] : null));
        const attemptSource: 'pyq' | 'series' | 'pdf' | 'topic' =
          meta?.source === 'series'
            ? 'series'
            : meta?.source === 'qbank'
              ? 'pyq'
              : meta?.source === 'pdf'
                ? 'pdf'
                : 'topic';
        const attemptRecord = {
          id: meta?.attemptId || `quiz_${Q.t0 || Date.now().toString(36)}`,
          topic: meta?.title || items[0]?.topic || 'Prelims Quiz',
          source: attemptSource,
          questions: [...items],
          answers,
          score: correct,
          totalQuestions: answeredCount,
          durationSec,
          ...(meta?.testSeriesId ? { testSeriesId: meta.testSeriesId } : {}),
          createdAt: Date.now(),
          completed: false,
        };
        appendRecentLiveQuiz(attemptRecord);
        const subjectKey =
          meta?.subjectKey ||
          resolveQbSubjectKey(`${meta?.title || ''} ${items[0]?.sub || ''} ${items[0]?.topic || ''}`) ||
          'general';
        const topicKey = meta?.topicKey || items[0]?.topic || meta?.title || 'Mixed';
        const nextPractice = applyQuizPracticeProgress({
          attemptId: attemptRecord.id,
          subjectKey,
          topicKey,
          attempted: answeredCount,
          correct,
        });
        notifyLiveHydration();
        await Promise.all([
          saveUserQuiz(attemptRecord, uid).catch(() => {}),
          savePracticeProgressToFirestore(uid, nextPractice).catch(() => {}),
        ]);
      }
    }
    toast('Progress saved — resume anytime', 'check');
  }
  while (getS().stack[getS().stack.length - 1]?.id === 'quiz') back();
}

export async function discardAndExitQuiz(): Promise<void> {
  if (quizPersistTimer) {
    clearTimeout(quizPersistTimer);
    quizPersistTimer = undefined;
  }
  stopQuizTimer();
  await clearActiveQuizSession();
  setS({ quiz: null });
  while (getS().stack[getS().stack.length - 1]?.id === 'quiz') back();
}

export function resumeSavedQuiz(seriesId?: string): void {
  const s = getS();
  const resume = (seriesId ? s.seriesPaused[seriesId] : undefined) || s.activeQuizResume;
  if (!resume || !Array.isArray(resume.questions) || resume.questions.length === 0) return;
  const sel: Record<number, number> = {};
  const sub: Record<number, true> = {};
  (resume.answers || []).forEach((ans, idx) => {
    if (typeof ans === 'number') {
      sel[idx] = ans;
      sub[idx] = true;
    }
  });
  setActiveQuizQuestions(resume.questions, {
    attemptId:
      resume.attemptId ||
      (resume.id.startsWith('active_') ? `quiz_${resume.id.slice(7)}` : undefined),
    subjectKey: resume.subjectKey,
    topicKey: resume.topicKey,
    source: resume.source,
    testSeriesId: resume.testSeriesId,
    title: resume.topic,
    fromConvert: resume.fromConvert,
  });
  const elapsedMs = Math.max(0, Number(resume.durationSec || 0) * 1000);
  setS({
    quiz: {
      i: Math.max(0, Math.min(resume.currentIndex || 0, resume.questions.length - 1)),
      sel,
      sub,
      t0: nowMs() - elapsedMs,
      done: false,
      showRes: false,
    },
  });
  const st = getS().stack;
  if (st[st.length - 1]?.id !== 'quiz') push('quiz');
  renderQuiz();
  stopQuizTimer();
  quizTimer = setInterval(() => setS(s => ({ quizTick: s.quizTick + 1 })), 1000);
}

export async function discardSavedQuiz(): Promise<void> {
  const resume = getS().activeQuizResume;
  if (resume?.source === 'series' && resume.testSeriesId) {
    const seriesId = resume.testSeriesId;
    await dismissActiveQuizBanner();
    const list = getLiveTestSeriesList();
    const exists = list.some(ts => ts.id === seriesId);
    if (!exists) {
      const uid = getCurrentUid() || '';
      const lang: 'English' | 'Hindi' = getS().tq.lang === 'hi' ? 'Hindi' : 'English';
      const fallbackItem: TestSeriesItem = {
        id: seriesId,
        userId: uid,
        title: resume.topic || 'Uploaded Test Series',
        fileName: `${resume.topic || 'Uploaded Test Series'}.pdf`,
        fileSize: 0,
        language: lang,
        totalQuestions: resume.questions.length,
        questions: resume.questions.map((q, idx) => ({
          id: q.id || `q_${idx + 1}`,
          questionText: q.q,
          options: [...q.o],
          correctAnswer: ['A', 'B', 'C', 'D'][q.a] || 'A',
          explanation: q.ex,
          topic: q.topic,
        })),
        attemptsCount: 1,
        bestScore: resume.score || 0,
        lastAttemptedAt: Date.now(),
        createdAt: Date.now(),
      };
      setLiveTestSeriesList([fallbackItem, ...list]);
    }
    setS(s => ({ tq: { ...s.tq, tab: 'lib' } }));
    toast(
      exists
        ? 'This series is already in My test series — Resume or Re-attempt anytime'
        : 'Moved to My test series — Resume or Re-attempt anytime',
      'check',
    );
    return;
  }
  await clearActiveQuizSession();
  toast('Saved quiz session discarded', 'check');
}

let mvRunInFlight = false;
let drillWeakInFlight = false;

export async function drillWeakTopic(topicLabel: string): Promise<void> {
  if (drillWeakInFlight) return;
  const cleanTopic = topicLabel.trim() || 'Indian Polity & Economy';
  const uid = getCurrentUid();
  if (!isLiveSession() || isDemoHarnessMode() || !uid) {
    startQuiz(true);
    toast(`10 questions generated on ${cleanTopic}`, 'bolt');
    return;
  }

  drillWeakInFlight = true;
  let charged = false;
  toast(`Preparing 10-MCQ drill on ${cleanTopic}…`, 'bolt');
  try {
    await deductCredit(uid, CREDIT_COSTS.prelimsAi, `Weak Area Drill · ${cleanTopic}`);
    charged = true;
    const lang = getS().lang === 'hi' ? 'Hindi' : 'English';
    const res = await generateQuizAIAPI({
      topic: cleanTopic,
      difficulty: 'UPSC level',
      numQuestions: 10,
      language: lang,
    });
    const qs = mapBackendQuizToStore(res.results, cleanTopic);
    if (qs.length === 0) throw new Error('Could not generate drill questions.');
    setActiveQuizQuestions(qs, { source: 'ai', title: `Drill · ${cleanTopic}` });
    syncAttemptKeywords([cleanTopic, ...qs.map(q => q.topic)], 'prelims');
    startQuiz(true, true);
    toast(`${qs.length} questions generated on ${cleanTopic}`, 'bolt');
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('INSUFFICIENT_CREDITS')) {
      openSheet('lowCredits');
    } else {
      if (charged) {
        await refundCredit(uid, CREDIT_COSTS.prelimsAi, 'Weak area drill failed').catch(() => {});
      }
      toast(toFriendlyError(err), 'x');
    }
  } finally {
    drillWeakInFlight = false;
  }
}

export async function deleteTestSeriesItem(seriesId: string): Promise<boolean> {
  const uid = getCurrentUid();
  if (!uid || !seriesId) return false;
  try {
    const current = getLiveTestSeriesList();
    const target = current.find(ts => ts.id === seriesId);
    await deleteUserTestSeries(uid, seriesId);
    const nextList = current.filter(ts => ts.id !== seriesId);
    setLiveTestSeriesList(nextList);
    setS(s => ({
      tq: {
        ...s.tq,
        lib: target ? s.tq.lib.filter(item => item.t !== target.title) : s.tq.lib,
      },
    }));
    toast('Test series removed from library', 'check');
    return true;
  } catch (err) {
    toast(toFriendlyError(err, 'Failed to remove test series.'), 'x');
    return false;
  }
}

/** Tests only. */
export const __practiceForTest = { quizTimerRunning: () => quizTimer !== undefined };
