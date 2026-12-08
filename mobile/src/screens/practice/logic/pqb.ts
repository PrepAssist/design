// Pure logic of the Prelims Question Bank (pqbHTML L8069-L8092, A.pqHist L8140, A.pqPick/pqNav/pqReset
// L8136-L8139): which question is shown, the accuracy line, option classes, and the attempts list.
import type { PqbItem } from '../../../data/practice';
import { formatDateShort, isDemoHarnessMode, isLiveSession } from '../../../services/session';

export interface PqbSel {
  i: number;
  sel: Record<number, number>;
  lang: string;
}

/** Filters a live PQB batch down to at most `maxCount` (15) unsolved questions. */
export function filterUnsolvedPqb<T extends { id?: string }>(
  items: readonly T[],
  solved: Record<string, unknown> = {},
  maxCount = 15,
): T[] {
  const safeSolved = solved || {};
  return (items || [])
    .filter(item => !item.id || !safeSolved[item.id])
    .slice(0, Math.max(1, maxCount));
}

/** PQB[P.i % PQB.length] */
export const pqbQuestion = (P: PqbSel, bank: readonly PqbItem[]): PqbItem | undefined =>
  bank.length > 0 ? bank[Math.abs(P.i) % bank.length] : undefined;

/** `right` and `att` of pqbHTML (L8073). */
export function pqbScore(P: PqbSel, bank: readonly PqbItem[]): { right: number; att: number } {
  const E = Object.entries(P.sel || {});
  if (!bank.length) return { right: 0, att: E.length };
  return { right: E.filter(([i, v]) => Number.isFinite(+i) && bank[Math.abs(+i) % bank.length]?.a === v).length, att: E.length };
}

/** `.pq-tt small` (L8074). */
export function pqbSubtitle(P: PqbSel, bank: readonly PqbItem[]): string {
  const { right, att } = pqbScore(P, bank);
  return 'Adaptive · ' + (att ? Math.round((right / att) * 100) + '% accuracy' : 'start anywhere');
}

/** Width of `.pq-prog i` in % (L8077). */
export const pqbProgress = (i: number, totalCount?: number, liveMode?: boolean): number => {
  const live = liveMode ?? (isLiveSession() && !isDemoHarnessMode());
  if (!live) {
    return Math.max(1.2, ((i + 1) / 8790) * 100 * 40);
  }
  const denom = Math.max(1, totalCount || 1);
  return Math.min(100, Math.max(1.2, ((i + 1) / denom) * 100));
};

/** Class of one `.pq-o` (L8086). */
export function pqbOptClass(P: PqbSel, q: PqbItem, k: number): '' | 'ok' | 'bad' | 'dim' {
  const sel = P.sel[P.i];
  if (sel == null) return '';
  if (k === q.a) return 'ok';
  if (k === sel) return 'bad';
  return 'dim';
}

/** `(P.i + 1).toLocaleString('en-IN')` (L8091): Indian digit grouping. */
export function enIN(n: number): string {
  const s = String(Math.trunc(n));
  if (s.length <= 3) return s;
  const last = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return rest + ',' + last;
}

export interface PqbAttempt {
  i: number;
  ok: boolean;
  title: string;
  sub: string;
  pts: string;
  attemptedAt?: number;
  dateLabel?: string;
}

export interface PqbDailyAnalyticsBlock {
  dayStartMs: number;
  dateLabel: string;
  count: number;
  correctCount: number;
  questionIds: string[];
}

/** The rows of the "Your attempts" sheet (A.pqHist L8140), in Object.entries order (ascending index). */
export function pqbAttempts(
  sel: Record<number, number>,
  bank: readonly (PqbItem & { id?: string })[],
  solvedByQuestionId?: Record<string, { selectedIndex?: number; correct?: boolean; attemptedAt?: number }>,
  solvedTimestamps?: Record<string, number>,
): PqbAttempt[] {
  if (!bank.length) return [];
  return Object.entries(sel || {})
    .map(([i, v]) => {
      const idx = +i;
      if (!Number.isFinite(idx)) return null;
      const q = bank[Math.abs(idx) % bank.length];
      if (!q) return null;
      const ok = q.a === v;
      const qid = q.id;
      const ts = qid
        ? solvedByQuestionId?.[qid]?.attemptedAt ?? solvedTimestamps?.[qid]
        : undefined;
      return {
        i: idx,
        ok,
        title: `Q${idx + 1} · ${q.topic}`,
        sub: `${q.q.slice(0, 64)}…`,
        pts: ok ? '+2' : '−0.66',
        ...(ts ? { attemptedAt: ts, dateLabel: formatDateShort(ts) } : {}),
      };
    })
    .filter((x): x is PqbAttempt => x !== null);
}

/** Groups solved PQB question timestamps by local calendar day (newest first) for Daily Analytics. */
export function pqbDailyAnalytics(
  solvedByQuestionId: Record<string, { attemptedAt?: number; correct?: boolean }> = {},
  solvedTimestamps: Record<string, number> = {},
): PqbDailyAnalyticsBlock[] {
  const byDay = new Map<number, PqbDailyAnalyticsBlock>();
  const allIds = new Set([...Object.keys(solvedTimestamps || {}), ...Object.keys(solvedByQuestionId || {})]);

  for (const qid of allIds) {
    const rec = solvedByQuestionId[qid];
    const ts = rec?.attemptedAt ?? solvedTimestamps[qid];
    if (!ts || !Number.isFinite(ts)) continue;
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    const dayStartMs = d.getTime();
    const existing = byDay.get(dayStartMs) ?? {
      dayStartMs,
      dateLabel: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
      count: 0,
      correctCount: 0,
      questionIds: [],
    };
    existing.count += 1;
    if (rec?.correct) existing.correctCount += 1;
    existing.questionIds.push(qid);
    byDay.set(dayStartMs, existing);
  }

  return Array.from(byDay.values()).sort((a, b) => b.dayStartMs - a.dayStartMs);
}

/** A.pqPick (L8136): the new sel map and done count. */
export function pqbPick(P: PqbSel, k: number): { sel: Record<number, number>; done: number } {
  const sel = { ...P.sel, [P.i]: k };
  return { sel, done: Object.keys(sel).length };
}

/** A.pqNav (L8137) */
export const pqbNav = (i: number, d: number): number => Math.max(0, i + d);
