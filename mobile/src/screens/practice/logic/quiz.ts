// Pure logic of the quiz (PrepAssist.html L6703-L6778): the state shape of S.quiz, the timer text, the
// option / progress-bar classes and the results arithmetic of renderResults().
import type { QuizItem } from '../../../data/practice';
import { isDemoHarnessMode, isLiveSession } from '../../../services/session';

/** S.quiz (L6704). `timer` (the interval id) is not state: it lives in actions/practice.ts. */
export interface QuizState {
  i: number;
  sel: Record<number, number>;
  sub: Record<number, true>;
  t0: number;
  done: boolean;
  showRes: boolean;
}

export const newQuiz = (t0: number): QuizState => ({ i: 0, sel: {}, sub: {}, t0, done: false, showRes: false });

/** fmtT (L6710): mm:ss of an elapsed time in ms. */
export const fmtT = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
};

/** Class of one `.qz-bar i` (L6719). */
export function barClass(Q: QuizState, quiz: readonly QuizItem[], k: number): '' | 'cur' | 'ok' | 'bad' | 'ans' {
  if (k === Q.i) return 'cur';
  if (Q.sub[k]) return Q.sel[k] === quiz[k]?.a ? 'ok' : 'bad';
  return Q.sel[k] != null ? 'ans' : '';
}

/** Class and mark of one option (L6726-L6728). */
export function optState(Q: QuizState, q: QuizItem, k: number): { c: '' | 'sel' | 'ok' | 'bad'; mk: '' | 'check' | 'x' } {
  const sel = Q.sel[Q.i];
  if (Q.sub[Q.i]) {
    if (k === q?.a) return { c: 'ok', mk: 'check' };
    if (k === sel) return { c: 'bad', mk: 'x' };
    return { c: '', mk: '' };
  }
  return { c: sel === k ? 'sel' : '', mk: '' };
}

export interface QuizResults {
  correct: number;
  attempted: number;
  /** `${…}%` of the Accuracy cell */
  accuracy: number;
  /** the UPSC marks cell, with U+2212 for a negative value */
  marks: string;
  verdict: string;
}

/** renderResults() arithmetic (L6747-L6753). */
export function quizResults(Q: QuizState, quiz: readonly QuizItem[], liveMode?: boolean): QuizResults {
  const live = liveMode ?? (isLiveSession() && !isDemoHarnessMode());
  const correct = quiz.filter((q, k) => Q.sub[k] && Q.sel[k] === q.a).length;
  const attempted = Object.keys(Q.sub).length;
  const m = correct * 2 - (attempted - correct) * 0.66;
  const total = Math.max(1, quiz.length);
  const ratio = correct / total;
  return {
    correct,
    attempted,
    accuracy: attempted ? Math.round((correct / attempted) * 100) : 0,
    marks: (m >= 0 ? '+' : '−') + Math.abs(m).toFixed(1),
    verdict: live
      ? ratio >= 0.8
        ? 'Excellent — strong command across these topics.'
        : ratio >= 0.5
          ? 'Solid. Review the missed explanations to sharpen accuracy.'
          : 'A useful baseline. Revise the missed concepts and try again tomorrow.'
      : correct >= 8
        ? 'Excellent — Writs are no longer a weak area.'
        : correct >= 5
          ? 'Solid. The traps were mostly in statement-type questions.'
          : 'A useful baseline. Revise writs and try again tomorrow.',
  };
}

/** Class of one `.res-dots i` (L6755). */
export const dotClass = (Q: QuizState, quiz: readonly QuizItem[], k: number): 'sk' | 'ok' | 'bad' =>
  !Q.sub[k] ? 'sk' : Q.sel[k] === quiz[k]?.a ? 'ok' : 'bad';

export type WeakAreaTier = 'weak' | 'developing' | 'strong';

export interface WeakAreaStat {
  topic: string;
  label: string;
  correct: number;
  total: number;
  pct: number;
  accuracy: number;
  attempts: number;
  tier: WeakAreaTier;
  isSubtopic: boolean;
}

interface WeakQuizInput {
  id?: string;
  topic?: string;
  score?: number;
  totalQuestions?: number;
  completed?: boolean;
  questions?: Array<{
    topic?: string;
    sub?: string;
    subtopic?: string;
    a?: number;
    correctIndex?: number;
  }>;
  answers?: Array<number | null>;
}

interface WeakPqbProgressInput {
  solvedByQuestionId?: Record<string, { correct?: boolean; isCorrect?: boolean; topic?: string; subject?: string }>;
  answered?: Record<string, number>;
}

/**
 * Aggregates completed quiz attempts and PQB solved progress into weak (<60%),
 * developing (60-79%), and strong (>=80%) topic accuracy rows sorted weakest-first.
 */
export function computeWeakAreas(
  quizzes: readonly WeakQuizInput[] = [],
  pqbProgress?: WeakPqbProgressInput | Record<string, unknown> | null,
): WeakAreaStat[] {
  const completed = (quizzes || []).filter(q => q && q.completed !== false);
  const bySubtopic = new Map<string, { correct: number; total: number; attempts: Set<string> }>();
  const byTopic = new Map<string, { correct: number; total: number; attempts: Set<string> }>();

  const bump = (
    map: Map<string, { correct: number; total: number; attempts: Set<string> }>,
    keyRaw: string,
    correctInc: number,
    totalInc: number,
    attemptId: string,
  ) => {
    const key = keyRaw.trim();
    if (!key || totalInc <= 0) return;
    const entry = map.get(key) ?? { correct: 0, total: 0, attempts: new Set<string>() };
    entry.correct += correctInc;
    entry.total += totalInc;
    entry.attempts.add(attemptId);
    map.set(key, entry);
  };

  completed.forEach((quiz, qIdx) => {
    const attemptId = quiz.id || `quiz-${qIdx}`;
    const questions = Array.isArray(quiz.questions) ? quiz.questions : [];
    const totalQ = Math.max(questions.length, Number(quiz.totalQuestions || 0));
    const score = Math.max(0, Number(quiz.score || 0));
    if (quiz.topic && totalQ > 0) {
      bump(byTopic, quiz.topic, Math.min(totalQ, score), totalQ, attemptId);
    }

    for (let i = 0; i < questions.length; i++) {
      const item = questions[i];
      if (!item) continue;
      const subLabel = (item.subtopic || item.sub || item.topic || '').trim();
      if (!subLabel) continue;
      const ans = Array.isArray(quiz.answers) ? quiz.answers[i] : undefined;
      const expected = typeof item.a === 'number' ? item.a : item.correctIndex;
      const isRight = ans !== null && ans !== undefined && expected !== undefined && ans === expected ? 1 : 0;
      bump(bySubtopic, subLabel, isRight, 1, attemptId);
    }
  });

  if (pqbProgress && typeof pqbProgress === 'object') {
    const solvedMap =
      'solvedByQuestionId' in pqbProgress && pqbProgress.solvedByQuestionId && typeof pqbProgress.solvedByQuestionId === 'object'
        ? (pqbProgress.solvedByQuestionId as Record<string, { correct?: boolean; isCorrect?: boolean; topic?: string; subject?: string }>)
        : null;
    if (solvedMap) {
      for (const [qid, rec] of Object.entries(solvedMap)) {
        if (!rec || typeof rec !== 'object') continue;
        const label = (rec.topic || rec.subject || '').trim();
        if (!label) continue;
        const ok = Boolean(rec.correct ?? rec.isCorrect);
        bump(byTopic, label, ok ? 1 : 0, 1, `pqb-${qid}`);
        bump(bySubtopic, label, ok ? 1 : 0, 1, `pqb-${qid}`);
      }
    }
  }

  const subtopicRows: WeakAreaStat[] = Array.from(bySubtopic.entries())
    .filter(([, v]) => v.total >= 3)
    .map(([label, v]) => {
      const pct = Math.round((v.correct / Math.max(1, v.total)) * 100);
      const tier: WeakAreaTier = pct < 60 ? 'weak' : pct < 80 ? 'developing' : 'strong';
      return {
        topic: label,
        label,
        correct: v.correct,
        total: v.total,
        pct,
        accuracy: pct,
        attempts: v.attempts.size,
        tier,
        isSubtopic: true,
      };
    });

  const topicRows: WeakAreaStat[] = Array.from(byTopic.entries()).map(([label, v]) => {
    const pct = Math.round((v.correct / Math.max(1, v.total)) * 100);
    const tier: WeakAreaTier = pct < 60 ? 'weak' : pct < 80 ? 'developing' : 'strong';
    return {
      topic: label,
      label,
      correct: v.correct,
      total: v.total,
      pct,
      accuracy: pct,
      attempts: v.attempts.size,
      tier,
      isSubtopic: false,
    };
  });

  const combined = subtopicRows.length >= 3 ? subtopicRows : topicRows;
  return combined.sort((a, b) => a.pct - b.pct);
}
