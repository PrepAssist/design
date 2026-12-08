import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { sanitizeXrayMarkdown, trimIncompleteTrailingSentence } from './normalize-content';
import { formatDateShort } from './session';
import type { ArticlesItem } from '../data/current';
import type { ReelsItem } from '../data/home';
import type { AnswerbankItem, QuizItem } from '../data/practice';
import type { StateMapsItem, StateMeLedgerItem } from '../data/initialState';
import type { Payment } from '../store/slices/account';
import type { SavedLink } from '../screens/study/maps/mapsLogic';
import { NCOL, RIC } from '../data/xray';
import { SUBJ } from '../data/subjects';
import type { X4Scan } from '../store/slices/library';
import type { XrayProcessResponse } from './api';

export interface MainsEvaluationRecord {
  id: string;
  userId?: string;
  question: string;
  paper: string;
  score: number;
  maxScore: number;
  imageUri?: string;
  wordCount?: number;
  examinerRemark?: string;
  rubricScores: {
    structure: number;
    content: number;
    relevance: number;
    presentation: number;
    valueAddition: number;
  };
  feedback: string[];
  strengths: string[];
  improvementPlan: string[];
  modelAnswerHint: string;
  createdAt: number;
}

export interface QuizAttemptRecord {
  id: string;
  topic: string;
  source: 'topic' | 'pdf' | 'pyq' | 'series';
  questions: QuizItem[];
  answers: Array<number | null>;
  score: number;
  totalQuestions?: number;
  durationSec: number;
  testSeriesId?: string;
  createdAt: number;
  completed: boolean;
}

export interface UserMindmapRecord {
  id: string;
  topic: string;
  mapData: { title: string; children?: Array<{ title: string; children?: unknown[] }> };
  createdAt: number;
}

export interface SavedArticleRecord {
  id: string;
  title: string;
  url: string;
  savedAt: number;
  content?: string;
  extractedAt?: number;
}

function toMs(ts: unknown): number {
  if (!ts) return Date.now();
  if (typeof ts === 'number') return ts > 1e11 ? ts : ts * 1000;
  const obj = ts as { toMillis?: () => number; seconds?: number };
  if (typeof obj.toMillis === 'function') return obj.toMillis();
  if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  const parsed = new Date(String(ts)).getTime();
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

export async function fetchUserQuizzes(userId: string): Promise<QuizAttemptRecord[]> {
  try {
    const q = query(collection(db, 'quiz_results'), where('userId', '==', userId));
    const snap = await getDocs(q);
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }) as Record<string, unknown>);
    return rows
      .sort((a, b) => toMs(b.timestamp ?? b.createdAt) - toMs(a.timestamp ?? a.createdAt))
      .map(r => ({
        id: String(r.id),
        topic: String(r.topic || 'Quiz'),
        source: (r.source as QuizAttemptRecord['source']) || 'topic',
        questions: Array.isArray(r.questions) ? (r.questions as QuizItem[]) : [],
        answers: Array.isArray(r.answers) ? (r.answers as Array<number | null>) : [],
        score: Number(r.correctAnswers ?? r.score ?? 0),
        totalQuestions: Number(r.totalQuestions ?? (Array.isArray(r.questions) ? r.questions.length : 0)),
        durationSec: Number(r.durationSec ?? 0),
        testSeriesId: r.testSeriesId ? String(r.testSeriesId) : undefined,
        createdAt: toMs(r.timestamp ?? r.createdAt),
        completed: r.completed === false ? false : true,
      }));
  } catch {
    return [];
  }
}

export async function saveUserQuiz(quiz: QuizAttemptRecord, userId: string): Promise<void> {
  const totalQ = Math.max(
    1,
    (quiz.completed === false ? quiz.totalQuestions : quiz.questions.length) || quiz.totalQuestions || 1,
  );
  const accuracy = Math.round((quiz.score / totalQ) * 100);
  const { testSeriesId, ...rest } = quiz;
  await setDoc(doc(db, 'quiz_results', quiz.id), {
    ...rest,
    ...(testSeriesId ? { testSeriesId } : {}),
    userId,
    correctAnswers: quiz.score,
    wrongAnswers: Math.max(0, totalQ - quiz.score),
    totalQuestions: totalQ,
    accuracy,
    timestamp: { seconds: Math.floor(quiz.createdAt / 1000) },
  });
}

export async function deleteUserQuiz(quizId: string): Promise<void> {
  await deleteDoc(doc(db, 'quiz_results', quizId));
}

export function mapMindmapToStoreItem(m: UserMindmapRecord): StateMapsItem {
  return {
    id: m.id,
    t: m.topic || m.mapData?.title || 'Mindmap',
    d: formatDateShort(m.createdAt),
    n: Array.isArray(m.mapData?.children) ? m.mapData.children.length : 3,
  };
}

export async function fetchUserMindmaps(userId: string): Promise<UserMindmapRecord[]> {
  try {
    const q = query(collection(db, 'users', userId, 'mindmaps'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        topic: String(data.topic || 'Mindmap'),
        mapData: (data.mapData || data.data || { title: data.topic || 'Mindmap' }) as UserMindmapRecord['mapData'],
        createdAt: toMs(data.createdAt),
      };
    });
  } catch {
    return [];
  }
}

export async function saveMindmapDb(mindmap: UserMindmapRecord, userId: string): Promise<void> {
  await setDoc(
    doc(db, 'users', userId, 'mindmaps', mindmap.id),
    {
      userId,
      topic: mindmap.topic,
      mapData: mindmap.mapData,
      createdAt: mindmap.createdAt || Date.now(),
    },
    { merge: true },
  );
}

export async function deleteMindmapDb(userId: string, mindmapId: string): Promise<void> {
  await deleteDoc(doc(db, 'users', userId, 'mindmaps', mindmapId));
}

export async function fetchUserEvaluations(userId: string): Promise<MainsEvaluationRecord[]> {
  try {
    const q = query(collection(db, 'users', userId, 'evaluations'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => {
      const data = d.data();
      const rawScore = Number(data.score ?? data.totalScore ?? 0);
      const rawMax = Number(data.maxScore ?? 100);
      const safeMax = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 100;
      const safeScore = Number.isFinite(rawScore) ? rawScore : 0;
      const rawImageUri =
        typeof data.imageUri === 'string' && data.imageUri
          ? data.imageUri
          : typeof data.imageUrl === 'string' && data.imageUrl
            ? data.imageUrl
            : undefined;
      const rawWordCount =
        data.wordCount !== undefined && data.wordCount !== null ? Number(data.wordCount) : NaN;
      return {
        id: d.id,
        userId,
        question: String(data.question || ''),
        paper: String(data.paper || 'GS II'),
        score: safeScore,
        maxScore: safeMax,
        ...(rawImageUri ? { imageUri: rawImageUri } : {}),
        ...(Number.isFinite(rawWordCount) && rawWordCount >= 0 ? { wordCount: rawWordCount } : {}),
        examinerRemark: data.examinerRemark ? String(data.examinerRemark) : undefined,
        rubricScores: (data.rubricScores as MainsEvaluationRecord['rubricScores']) || {
          structure: 0,
          content: 0,
          relevance: 0,
          presentation: 0,
          valueAddition: 0,
        },
        feedback: Array.isArray(data.feedback) ? (data.feedback as string[]) : [],
        strengths: Array.isArray(data.strengths) ? (data.strengths as string[]) : [],
        improvementPlan: Array.isArray(data.improvementPlan) ? (data.improvementPlan as string[]) : [],
        modelAnswerHint: String(data.modelAnswerHint || ''),
        createdAt: toMs(data.createdAt),
      };
    });
  } catch {
    return [];
  }
}

export async function saveUserEvaluation(evaluation: MainsEvaluationRecord, userId: string): Promise<void> {
  await setDoc(doc(db, 'users', userId, 'evaluations', evaluation.id), {
    ...evaluation,
    userId,
  });
}

export async function deleteUserEvaluation(evaluationId: string, userId: string): Promise<void> {
  await deleteDoc(doc(db, 'users', userId, 'evaluations', evaluationId));
}

export function subscribeUserArticles(
  userId: string,
  callback: (links: SavedLink[], raw: SavedArticleRecord[]) => void,
): () => void {
  const q = query(collection(db, 'saved_websites'), where('userId', '==', userId));
  return onSnapshot(
    q,
    snap => {
      const raw: SavedArticleRecord[] = snap.docs
        .map(d => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || data.domain || 'Saved Link'),
            url: String(data.url || ''),
            savedAt: toMs(data.dateAdded ?? data.savedAt),
            content: typeof data.content === 'string' ? data.content.slice(0, 50_000) : undefined,
            extractedAt: typeof data.extractedAt === 'number' ? data.extractedAt : undefined,
          };
        })
        .sort((a, b) => b.savedAt - a.savedAt);

      const links: SavedLink[] = raw.map(a => {
        const dom = a.url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] || 'web';
        return {
          t: a.title,
          u: a.url,
          dom,
          d: formatDateShort(a.savedAt),
        };
      });
      callback(links, raw);
    },
    () => { },
  );
}

export async function saveArticleDb(article: SavedArticleRecord, userId: string): Promise<void> {
  await setDoc(
    doc(db, 'saved_websites', article.id),
    {
      userId,
      title: article.title,
      url: article.url,
      dateAdded: article.savedAt,
      content: article.content || null,
      extractedAt: article.extractedAt || null,
    },
    { merge: true },
  );
}

export async function deleteSavedArticleDb(articleId: string): Promise<void> {
  await deleteDoc(doc(db, 'saved_websites', articleId));
}

function localDateStr(d: Date = new Date()): string {
  return (
    d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  );
}

export function computeStreakFromDailyStats(
  rows: Array<{ dateStr: string; studyMinutes: number }>,
  now: Date = new Date(),
): { streakDays: number; lastActiveDate: string | null } {
  const activeDates = new Set<string>();
  for (const r of rows) {
    if (r && r.dateStr && Number(r.studyMinutes || 0) > 0) {
      activeDates.add(r.dateStr);
    }
  }
  if (activeDates.size === 0) return { streakDays: 0, lastActiveDate: null };

  const cursor = new Date(now);
  cursor.setHours(0, 0, 0, 0);
  if (!activeDates.has(localDateStr(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!activeDates.has(localDateStr(cursor))) {
      return { streakDays: 0, lastActiveDate: null };
    }
  }

  const lastActiveDate = localDateStr(cursor);
  let streakDays = 0;
  while (activeDates.has(localDateStr(cursor))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { streakDays, lastActiveDate };
}

export async function saveUserStreak(
  userId: string,
  streakDays: number,
  lastActiveDate: string | null,
): Promise<void> {
  if (!userId) return;
  await setDoc(
    doc(db, 'users', userId),
    {
      streakDays: Math.max(0, Math.floor(streakDays)),
      streakLastDate: lastActiveDate,
      streakUpdatedAt: Date.now(),
    },
    { merge: true },
  ).catch(() => { });
}

export async function incrementStudyMinute(userId: string, knownMinutes?: number): Promise<void> {
  if (!userId) return;
  const dateStr = localDateStr();
  const ref = doc(db, 'users', userId, 'daily_stats', dateStr);
  try {
    let current = typeof knownMinutes === 'number' && Number.isFinite(knownMinutes) ? knownMinutes : 0;
    const snap = await getDoc(ref).catch(() => null);
    if (snap && snap.exists()) {
      const data = snap.data();
      const remote = Number(data?.studyMinutes || 0);
      if (Number.isFinite(remote) && remote > current) current = remote;
    }
    await setDoc(ref, { studyMinutes: current + 1, updatedAt: Date.now(), dateStr }, { merge: true });
  } catch {
    // Non-fatal
  }
}

export async function fetchWeeklyStudyData(
  userId: string,
): Promise<Array<{ dateStr: string; studyMinutes: number }>> {
  try {
    const q = query(collection(db, 'users', userId, 'daily_stats'), orderBy('dateStr', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.slice(0, 14).map(d => {
      const data = d.data();
      return {
        dateStr: String(data.dateStr || d.id),
        studyMinutes: Number(data.studyMinutes || 0),
      };
    });
  } catch {
    return [];
  }
}

export async function fetchCreditUsageLedger(userId: string): Promise<StateMeLedgerItem[]> {
  try {
    const q = query(collection(db, 'users', userId, 'credit_usage'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.slice(0, 40).map(d => {
      const data = d.data();
      const cost = Number(data.cost ?? 0);
      return {
        t: String(data.featureName || 'AI Execution'),
        d: formatDateShort(toMs(data.createdAt)),
        v: cost > 0 ? -cost : Math.abs(cost),
      };
    });
  } catch {
    return [];
  }
}

export async function fetchUserPayments(userId: string): Promise<Payment[]> {
  const out: Array<{ payment: Payment; tsMs: number }> = [];
  const seen = new Set<string>();
  try {
    const [topSnap, subSnap] = await Promise.all([
      getDocs(query(collection(db, 'payments'), where('userId', '==', userId))).catch(() => null),
      getDocs(collection(db, 'users', userId, 'transactions')).catch(() => null),
    ]);
    for (const snap of [topSnap, subSnap]) {
      if (!snap) continue;
      for (const d of snap.docs) {
        if (seen.has(d.id)) continue;
        seen.add(d.id);
        const data = d.data();
        const productId = String(data.productId || data.k || data.planName || 'pro').toLowerCase();
        const k = productId.includes('ultimate')
          ? 'ultimate'
          : productId.includes('vault')
            ? 'vault'
            : productId.includes('starter') || productId.includes('test.monthly')
              ? 'starter'
              : productId.includes('credit') ||
                productId.includes('pack') ||
                productId.includes('top up') ||
                productId.includes('topup')
                ? 'pack'
                : 'pro';
        const humanTitle =
          data.planName ||
          data.description ||
          (productId.includes('ultimate')
            ? 'UPSC Ultimate'
            : productId.includes('pro')
              ? 'UPSC Pro'
              : productId.includes('vault')
                ? 'Cloud Data Vault'
                : productId.includes('starter') || productId.includes('test.monthly')
                  ? 'Starter Monthly'
                  : productId.includes('credit') && Number(data.credits) > 0
                    ? `${Number(data.credits)} AI Credits`
                    : productId.includes('399')
                      ? '399 AI Credits'
                      : productId.includes('280')
                        ? '280 AI Credits'
                        : productId.includes('170')
                          ? '170 AI Credits'
                          : productId.includes('80')
                            ? '80 AI Credits'
                            : productId.includes('credit')
                              ? '1 AI Credit'
                              : data.productId || 'Subscription');
        const rawTs = data.createdAt ?? data.purchaseDate ?? data.date;
        const tsMs = rawTs !== undefined && rawTs !== null ? toMs(rawTs) : 0;
        out.push({
          tsMs,
          payment: {
            t: String(humanTitle),
            amt: Number(data.costINR ?? data.amount ?? data.priceInr ?? 0),
            d: formatDateShort(tsMs || Date.now()),
            m: String(data.provider === 'apple' ? 'Apple In-App Purchase' : data.method || 'Razorpay / UPI'),
            id: String(data.transactionId || data.paymentId || d.id),
            k,
          },
        });
      }
    }
  } catch {
    // Non-fatal
  }
  return out.sort((a, b) => b.tsMs - a.tsMs).map(x => x.payment);
}

const XRAY_SUBJECT_ALIASES: Record<string, string> = {
  polity: 'polity',
  history: 'history',
  geo: 'geo',
  geography: 'geo',
  eco: 'eco',
  economy: 'eco',
  economics: 'eco',
  env: 'env',
  environment: 'env',
  ecology: 'env',
  ir: 'ir',
  'international relations': 'ir',
  'intl. relations': 'ir',
  'intl relations': 'ir',
  snt: 'snt',
  's&t': 'snt',
  'science & tech': 'snt',
  'science and tech': 'snt',
  'science and technology': 'snt',
  ethics: 'ethics',
};

export function normalizeXraySubject(raw: unknown): string {
  const key = String(raw ?? '').trim().toLowerCase();
  if (key in SUBJ) return key;
  if (key in XRAY_SUBJECT_ALIASES) return XRAY_SUBJECT_ALIASES[key];
  return 'polity';
}

export function getXraySessionSlug(subject?: string): string {
  const raw = String(subject ?? '').trim().toLowerCase();
  if (!raw || raw === 'current') return 'current';
  return normalizeXraySubject(raw);
}

/** Reject corporate / spokesperson attribution sentences from yellow highlights (Mobile_App parity). */
export function isSpokesPerson(t: string): boolean {
  if (/,\s*(?:CTO|CEO|MD|GM|COO|CFO|Director|VP|President|Founder|Chief Executive|Managing Director)\b/i.test(t)) {
    return true;
  }
  if (/,\s*(?:he|she)\s+says[.]/i.test(t)) return true;
  if (/["']\s*,?\s*(?:he|she)\s+says[.,]/i.test(t)) return true;
  return false;
}

export function isTermBlockedAsByline(term: string): boolean {
  const t = term.trim();
  if (!t) return true;
  if (
    /^(By|Written by|Reported by|Published by|Author:|Source:|Staff Reporter|Special Correspondent|PTI|ANI|Reuters|IANS|AFP|Bloomberg)\b/i.test(
      t,
    )
  ) {
    return true;
  }
  return /Express News Service|Press Trust of India/i.test(t);
}
export function isBylineBlock(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (
    /^(By|Written by|Reported by|Published by|Author:|Source:|Staff Reporter|Special Correspondent|PTI|ANI|Reuters|IANS|AFP|Bloomberg)\b/i.test(
      t,
    )
  ) {
    return true;
  }
  if (/^[A-Z][a-z]+ [A-Z][a-z]+$/.test(t) && t.split(' ').length <= 3) return true;
  if (/Express News Service|Press Trust of India/i.test(t)) return true;
  return false;
}

function stripRawHighlightMarkers(text: string): string {
  return text
    .replace(/<<<YELLOW_START_\d+>>>/g, '')
    .replace(/<<<YELLOW_END>>>/g, '')
    .replace(/<<<BLUE_START_[^>]+>>>/g, '')
    .replace(/<<<BLUE_END>>>/g, '');
}

function toTimestampMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e11 ? raw : raw * 1000;
  }
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? 0 : raw.getTime();
  if (raw && typeof raw === 'object') {
    const obj = raw as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    const secs = obj.seconds ?? obj._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs)) return secs * 1000;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function normalizeXrayCa(raw: unknown): (readonly string[])[] {
  if (typeof raw === 'string') {
    const cleaned = sanitizeXrayMarkdown(stripRawHighlightMarkers(raw));
    if (!cleaned) return [];
    const lines = cleaned
      .split(/\n+/)
      .map(line => line.replace(/^[-*•]\s*/, '').replace(/^\d+[.)]\s*/, '').trim())
      .filter(Boolean);
    if (lines.length > 1) {
      return lines.slice(0, 6).map(line => {
        const lower = line.toLowerCase();
        const src = lower.includes('pib') ? 'PIB' : lower.includes('daily news') ? 'Daily News' : 'Editorial';
        return [formatDateShort(), src, line];
      });
    }
    return [[formatDateShort(), 'Editorial', cleaned]];
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .map(entry => {
      if (typeof entry === 'string') {
        const text = entry.trim();
        return text ? [formatDateShort(), 'Editorial', text] : null;
      }
      if (Array.isArray(entry)) {
        if (entry.length >= 3) {
          const d = String(entry[0] || formatDateShort());
          const rawSrc = String(entry[1] || '').trim();
          const src = NCOL[rawSrc] ? rawSrc : 'Editorial';
          const text = String(entry[2] || '').trim();
          return [d, src, text || 'Current affairs linkage'];
        }
        if (entry.length === 2) {
          const first = String(entry[0] || '').trim();
          const second = String(entry[1] || '').trim();
          const src = NCOL[first] ? first : 'Editorial';
          return [formatDateShort(), src, second || first || 'Current affairs linkage'];
        }
        return [formatDateShort(), 'Editorial', String(entry[0] || 'Current affairs linkage')];
      }
      if (entry && typeof entry === 'object') {
        const c = entry as { date?: unknown; source?: unknown; title?: unknown; summary?: unknown };
        const rawSrc = String(c.source || '').trim();
        const src = NCOL[rawSrc] ? rawSrc : 'Editorial';
        const text = String(c.summary || c.title || 'Current affairs linkage').trim();
        return [String(c.date || formatDateShort()), src, text];
      }
      return null;
    })
    .filter((x): x is string[] => Array.isArray(x) && x.length >= 3);
}

export function normalizeXrayRefs(raw: unknown): (readonly string[])[] {
  if (typeof raw === 'string') {
    return raw
      .split(/\n+/)
      .map(line => line.replace(/^\d+[\.)]\s*/, '').trim())
      .filter(Boolean)
      .slice(0, 6)
      .map(line => ['Report', line, 'Recommended Reference'] as const);
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .map(entry => {
      if (typeof entry === 'string') {
        const line = entry.replace(/^\d+[\.)]\s*/, '').trim();
        return line ? ['Report', line, 'Recommended Reference'] : null;
      }
      if (Array.isArray(entry)) {
        if (entry.length >= 3) {
          const rawTy = String(entry[0] || '').trim();
          const ty = rawTy in RIC ? rawTy : 'Report';
          return [ty, String(entry[1] || 'Reference'), String(entry[2] || 'Standard Reference')];
        }
        if (entry.length === 2) {
          return ['Report', String(entry[0] || 'Reference'), String(entry[1] || 'Standard Reference')];
        }
        return ['Report', String(entry[0] || 'Reference'), 'Standard Reference'];
      }
      if (entry && typeof entry === 'object') {
        const r = entry as { type?: unknown; title?: unknown; source?: unknown };
        const rawTy = String(r.type || '').trim();
        const ty = rawTy in RIC ? rawTy : 'Report';
        return [ty, String(r.title || 'Reference'), String(r.source || 'Standard Reference')];
      }
      return null;
    })
    .filter((x): x is string[] => Array.isArray(x) && x.length >= 3);
}

function normalizeXrayTerms(
  rawTerms: unknown,
  rawDictionary?: unknown,
  rawBlueHighlights?: unknown,
): Record<string, readonly string[]> {
  const normalizedTerms: Record<string, readonly string[]> = {};
  if (rawTerms && typeof rawTerms === 'object' && !Array.isArray(rawTerms)) {
    for (const [k, v] of Object.entries(rawTerms as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        const arr = v.map(x => String(x ?? ''));
        normalizedTerms[k] = [arr[0] ?? '', arr[1] ?? 'Definition coming soon.', arr[2] ?? ''];
      } else if (v !== undefined && v !== null) {
        normalizedTerms[k] = ['', String(v), ''];
      }
    }
  }
  if (Array.isArray(rawDictionary)) {
    for (const item of rawDictionary) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as { word?: unknown; meaning?: unknown; note?: unknown };
      const word = String(entry.word || '').trim();
      const meaning = String(entry.meaning || '').trim();
      if (word && meaning && !normalizedTerms[word]) {
        normalizedTerms[word] = ['Key Term', meaning, String(entry.note || '')];
      }
    }
  }
  if (Array.isArray(rawBlueHighlights)) {
    const existingLower = new Set(Object.keys(normalizedTerms).map(k => k.trim().toLowerCase()));
    for (const rawWord of rawBlueHighlights) {
      const word = String(rawWord || '').trim();
      const lower = word.toLowerCase();
      if (
        word.length >= 3 &&
        word.length < 50 &&
        !isTermBlockedAsByline(word) &&
        !existingLower.has(lower)
      ) {
        existingLower.add(lower);
        normalizedTerms[word] = [
          'Key Term',
          `UPSC Concept: ${word} is a key institutional or statutory entity highlighted in this document.`,
          '',
        ];
      }
    }
  }
  return normalizedTerms;
}

/** Parse markdown/text UPSC MCQ blocks (Mobile_App InteractiveMCQCard parity). */
function parseTextMcqFallback(raw: string): Record<string, unknown> | undefined {
  const text = raw.replace(/\r\n/g, '\n').trim();
  if (!text) return undefined;

  let beforeAns = text;
  let ansPart = '';
  let expPart = '';

  const answerMatchRegex = /(?:^|\n)\s*(\*{0,2}(?:Answer|Correct(?:\s+(?:Answer|Option))?|Key)\*{0,2}[\s\S]*)$/i;
  const ansMatch = text.match(answerMatchRegex);
  if (ansMatch && ansMatch.index !== undefined) {
    const fullAnsSection = ansMatch[1];
    beforeAns = text.slice(0, ansMatch.index);

    const expMatch = fullAnsSection.match(/(?:^|\n)\s*(\*{0,2}Explanation\*{0,2}[\s\S]*)$/i);
    if (expMatch && expMatch.index !== undefined) {
      ansPart = fullAnsSection
        .slice(0, expMatch.index)
        .replace(/^\s*\*{0,2}(?:Answer|Correct(?:\s+(?:Answer|Option))?|Key)\*{0,2}\s*[:-]?\s*\*{0,2}\s*[:-]?\s*/i, '')
        .trim();
      expPart = expMatch[1]
        .replace(/^\s*\*{0,2}Explanation\*{0,2}\s*[:-]?\s*\*{0,2}\s*[:-]?\s*/i, '')
        .trim();
    } else {
      ansPart = fullAnsSection
        .replace(/^\s*\*{0,2}(?:Answer|Correct(?:\s+(?:Answer|Option))?|Key)\*{0,2}\s*[:-]?\s*\*{0,2}\s*[:-]?\s*/i, '')
        .trim();
    }
  }

  const optionSplitter = /(?=(?:\([a-dA-D]\)|[a-dA-D][).]\s|^\s*[a-dA-D]\.\s))/gm;
  const optionParts = beforeAns.split(optionSplitter).map(s => s.trim()).filter(Boolean);
  if (optionParts.length < 3) return undefined;

  let qRaw = optionParts[0]
    .replace(/^(?:\*{0,2}Q(?:uestion)?[\s.]?\d+[.:)]\*{0,2}|\d{1,2}[.):]\s*)/i, '')
    .replace(/^\*+\s*/, '')
    .replace(/^[:-]\s*/, '')
    .trim();

  const statements: string[] = [];
  const stmtLines = qRaw.split('\n');
  const promptLines: string[] = [];
  let collectingStmts = false;
  for (const line of stmtLines) {
    const tLine = line.trim();
    const stmtMatch = tLine.match(/^\d+[.)]\s+(.+)$/);
    if (stmtMatch) {
      collectingStmts = true;
      statements.push(stmtMatch[1].trim());
    } else if (collectingStmts && /^select\s+the\s+correct/i.test(tLine)) {
      continue;
    } else {
      promptLines.push(tLine);
    }
  }
  if (statements.length > 0 && promptLines.length > 0) {
    qRaw = promptLines.join(' ').trim();
  }

  const opts: Array<{ letter: string; text: string }> = [];
  for (const optStr of optionParts.slice(1)) {
    const match = optStr.trim().match(/^(?:\*\*|\*|`)*[[(]?([a-dA-D])[)\].\s:]+(?:\*\*|\*|`)*(.*)$/i);
    if (match) {
      const textContent = match[2].trim().replace(/^[:-]/, '').replace(/[*_]/g, '').trim();
      if (textContent) {
        opts.push({ letter: match[1].toUpperCase(), text: textContent });
      }
    }
  }
  if (opts.length < 2) return undefined;
  opts.sort((a, b) => a.letter.localeCompare(b.letter));

  const ansMatchLetter = ansPart.match(/\b([A-D])\b/i) || ansPart.match(/[([]?([A-D])[)\].]/i);
  const ansLetter = ansMatchLetter ? ansMatchLetter[1].toUpperCase() : 'A';
  const ansIdx = Math.max(0, opts.findIndex(o => o.letter === ansLetter));

  return {
    question: qRaw,
    statements,
    options: opts.map(o => o.text),
    correct_index: ansIdx,
    explanation: expPart,
  };
}

export function parseXrayBackendMcq(
  rawSource: unknown,
  fallbackPrompt: string,
  fallbackExplanation: string,
): { q: string; st: readonly string[]; o: readonly string[]; a: number; ex: string } {
  let candidate: Record<string, unknown> | undefined;
  const resolveObj = (val: unknown): Record<string, unknown> | undefined => {
    if (!val) return undefined;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return undefined;
      try {
        return resolveObj(JSON.parse(trimmed));
      } catch {
        return parseTextMcqFallback(trimmed);
      }
    }
    if (Array.isArray(val)) {
      const firstObj = val.find(x => x && typeof x === 'object');
      if (firstObj) return firstObj as Record<string, unknown>;
      const firstStr = val.find(x => typeof x === 'string' && x.trim().length > 0);
      return typeof firstStr === 'string' ? parseTextMcqFallback(firstStr) : undefined;
    }
    if (typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      if (Array.isArray(obj.questions)) return resolveObj(obj.questions);
      return obj;
    }
    return undefined;
  };
  candidate = resolveObj(rawSource);

  let optsRaw: string[] = [];
  const rawOptions = candidate?.o ?? candidate?.options;
  if (Array.isArray(rawOptions)) {
    optsRaw = rawOptions
      .map(x => {
        if (x && typeof x === 'object') {
          const obj = x as { text?: unknown };
          return String(obj.text ?? '').trim();
        }
        return String(x ?? '').replace(/^\(?[a-dA-D][\).]\s*/, '').trim();
      })
      .filter(Boolean);
  } else if (rawOptions && typeof rawOptions === 'object') {
    const optMap = rawOptions as Record<string, unknown>;
    optsRaw = ['a', 'b', 'c', 'd']
      .map(key => String(optMap[key] ?? optMap[key.toUpperCase()] ?? '').trim())
      .filter(Boolean);
    if (optsRaw.length === 0) {
      optsRaw = Object.values(optMap).map(x => String(x ?? '').trim()).filter(Boolean);
    }
  }
  const o = optsRaw.length >= 2 ? optsRaw : ['Statement is correct', 'Statement is incorrect', 'Both A and B', 'Neither'];

  let a = 0;
  const rawAns = candidate?.a ?? candidate?.correct_index ?? candidate?.answer ?? candidate?.correct_answer ?? candidate?.key;
  if (typeof rawAns === 'string') {
    const letterMatch = rawAns.match(/([a-dA-D])/);
    const cleanAns = rawAns.trim().toLowerCase();
    const letterIdx = ['a', 'b', 'c', 'd'].indexOf(letterMatch ? letterMatch[1].toLowerCase() : cleanAns);
    if (letterIdx >= 0 && letterIdx < o.length) {
      a = letterIdx;
    } else {
      const parsedNum = Number(cleanAns);
      if (Number.isFinite(parsedNum) && parsedNum >= 0 && parsedNum < o.length) {
        a = Math.floor(parsedNum);
      }
    }
  } else if (typeof rawAns === 'number' && Number.isFinite(rawAns) && rawAns >= 0 && rawAns < o.length) {
    a = Math.floor(rawAns);
  }

  return {
    q: String(candidate?.q || candidate?.question || candidate?.questionText || candidate?.title || fallbackPrompt),
    st: Array.isArray(candidate?.st)
      ? candidate.st.map(x => String(x ?? '')).filter(Boolean)
      : Array.isArray(candidate?.statements)
        ? candidate.statements.map(x => String(x ?? '')).filter(Boolean)
        : [],
    o,
    a,
    ex: String(candidate?.ex || candidate?.explanation || candidate?.exp || fallbackExplanation),
  };
}

function wrapTermsInSentence(sentence: string, termKeys: string[]): string {
  const ordered = [...termKeys].filter(Boolean).sort((a, b) => b.length - a.length);
  let out = sentence;
  for (const term of ordered) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b(${escaped})\\b`, 'i');
    const parts = out.split(/(\{\{[^}]+\}\})/g);
    let replaced = false;
    out = parts
      .map(part => {
        if (replaced || (part.startsWith('{{') && part.endsWith('}}'))) return part;
        if (re.test(part)) {
          replaced = true;
          return part.replace(re, '{{$1}}');
        }
        return part;
      })
      .join('');
  }
  return out;
}

const INVALID_HISTORY_PATTERNS = ['does not contain', 'failed', 'fallback', 'error'];

export function normalizeX4Scan(raw: unknown, docId?: string): X4Scan | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = String(obj.id || docId || '').trim();
  const docTs = toTimestampMs(obj.updatedAt ?? obj.createdAt);

  // Mobile_App format: { subject, sentenceExtracted, documentTitle, payload: { sentences, dictionary, document_title, ... }, createdAt }
  if (obj.payload && typeof obj.payload === 'object' && !Array.isArray(obj.payload)) {
    const payload = obj.payload as Record<string, unknown>;
    const sentenceLabel = String(obj.sentenceExtracted || '');
    const lowerLabel = sentenceLabel.toLowerCase();
    const hasFailedLabel = INVALID_HISTORY_PATTERNS.some(pat => lowerLabel.includes(pat));
    const payloadSentences = Array.isArray(payload.sentences) ? payload.sentences : [];
    if (hasFailedLabel || payloadSentences.length === 0) {
      return null;
    }
    const cleanSentenceTitle = sentenceLabel.replace(/^#+\s*/, '').trim().slice(0, 90);
    const title = String(
      payload.document_title ||
      payload.title ||
      obj.documentTitle ||
      obj.t ||
      obj.title ||
      cleanSentenceTitle ||
      'X-Ray Scan',
    ).trim();
    const mapped = mapXrayResponseToScan(payload as unknown as XrayProcessResponse, {
      id: id || undefined,
      subject: String(obj.s || obj.subject || payload.subject || 'polity'),
      fallbackTitle: title || 'X-Ray Scan',
      dateMs: docTs || undefined,
      isNew: Boolean(obj.isNew),
    });
    return {
      ...mapped,
      d: obj.d ? String(obj.d) : docTs ? formatDateShort(docTs) : mapped.d,
      isNew: Boolean(obj.isNew),
    };
  }

  if (Array.isArray(obj.sentences) && !Array.isArray(obj.ins)) {
    const mapped = mapXrayResponseToScan(obj as unknown as XrayProcessResponse, {
      id: id || undefined,
      subject: String(obj.s || obj.subject || 'polity'),
      fallbackTitle: String(obj.t || obj.title || obj.document_title || 'X-Ray Scan'),
      dateMs: docTs || undefined,
      isNew: Boolean(obj.isNew),
    });
    return {
      ...mapped,
      d: obj.d ? String(obj.d) : docTs ? formatDateShort(docTs) : mapped.d,
      isNew: Boolean(obj.isNew),
    };
  }

  const subject = normalizeXraySubject(obj.s ?? obj.subject);
  if (!id) return null;

  const rawParas = Array.isArray(obj.paras)
    ? obj.paras.map(p => String(p ?? '')).filter(Boolean)
    : typeof obj.extracted_text === 'string' && obj.extracted_text.trim()
      ? obj.extracted_text
        .split(/\n{2,}/)
        .map(p => p.trim())
        .filter(Boolean)
      : [];

  const normalizedTerms = normalizeXrayTerms(obj.terms, obj.dictionary);

  const rawIns = Array.isArray(obj.ins) ? obj.ins : [];
  const ins: X4Scan['ins'] = rawIns
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const rawMcq = (item.mcq && typeof item.mcq === 'object' ? item.mcq : {}) as Record<string, unknown>;
      const optsRaw = Array.isArray(rawMcq.o)
        ? rawMcq.o.map(x => String(x ?? '')).filter(Boolean)
        : Array.isArray(rawMcq.options)
          ? rawMcq.options.map(x => String(x ?? '')).filter(Boolean)
          : [];
      const o = optsRaw.length >= 2 ? optsRaw : ['Statement is correct', 'Statement is incorrect', 'Both A and B', 'Neither'];
      const rawAns = Number(rawMcq.a ?? rawMcq.correct_index ?? 0);
      const a = Number.isFinite(rawAns) && rawAns >= 0 && rawAns < o.length ? Math.floor(rawAns) : 0;

      const ptsRaw = Array.isArray(item.pts) ? item.pts.map(x => String(x ?? '')).filter(Boolean) : [];
      const pts = ptsRaw.length > 0 ? ptsRaw : ['Exam-relevant statement highlighted by X-Ray Reader.'];

      return {
        ctx: String(item.ctx || item.section_heading || `Insight ${idx + 1}`),
        pts,
        st: String(item.st || subject),
        links: Array.isArray(item.links) ? item.links.map(x => String(x ?? '')).filter(Boolean) : [],
        mcq: {
          q: String(rawMcq.q || rawMcq.question || 'Consider the following statement from this passage:'),
          st: Array.isArray(rawMcq.st)
            ? rawMcq.st.map(x => String(x ?? '')).filter(Boolean)
            : Array.isArray(rawMcq.statements)
              ? rawMcq.statements.map(x => String(x ?? '')).filter(Boolean)
              : [],
          o,
          a,
          ex: String(rawMcq.ex || rawMcq.explanation || pts[0] || 'Analyze directly from the source passage.'),
        },
        ca: normalizeXrayCa(item.ca),
        refs: normalizeXrayRefs(item.refs),
      };
    });

  const rawBy = Array.isArray(obj.by) ? obj.by.map(x => String(x ?? '').trim()).filter(Boolean) : [];
  const minVal = Number(obj.min);

  return {
    id,
    s: subject,
    t: String(obj.t || obj.title || obj.document_title || 'X-Ray Scan'),
    src: String(obj.src || obj.source || 'X-Ray Scan'),
    d: String(obj.d || formatDateShort(docTs || undefined)),
    min: Number.isFinite(minVal) && minVal > 0 ? minVal : Math.max(2, Math.ceil(rawParas.join(' ').split(/\s+/).length / 180)),
    ...(rawBy.length > 0 ? { by: [rawBy[0], rawBy[1] ?? ''] } : {}),
    paras: rawParas.length > 0 ? rawParas : ['No readable text available for this scan.'],
    terms: normalizedTerms,
    ins,
    ...(obj.isNew ? { isNew: true } : {}),
  };
}

const ACRONYM_NOISE = new Set([
  'THE', 'AND', 'FOR', 'NOT', 'BUT', 'ARE', 'WAS', 'HAS', 'HAD', 'ALL', 'CAN', 'MAY', 'ONE', 'TWO',
  'NEW', 'OLD', 'ACT', 'LAW', 'SEC', 'ART', 'PART', 'CHAPTER', 'PAGE', 'NO', 'OK', 'VS', 'AM', 'PM',
  'IN', 'ON', 'AT', 'TO', 'OF', 'BY', 'AS', 'IS', 'OR', 'IT', 'IF', 'AN', 'SO', 'UP', 'DO', 'GO',
  'BE', 'WE', 'HE', 'MY', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII', 'PTI', 'ANI',
]);

export function mapXrayResponseToScan(
  res: XrayProcessResponse,
  options: { id?: string; subject: string; fallbackTitle: string; dateMs?: number; isNew?: boolean },
): X4Scan {
  const normalizedSubject = normalizeXraySubject(options.subject);
  const rawSentences = Array.isArray(res.sentences) ? res.sentences : [];
  const rawTerms = normalizeXrayTerms(res.terms, res.dictionary, res.blue_highlights);
  const normalizedTerms: Record<string, readonly string[]> = Object.fromEntries(
    Object.entries(rawTerms).filter(([k]) => k.trim().length > 0 && !isTermBlockedAsByline(k)),
  );
  const extractedTextStr = typeof res.extracted_text === 'string' ? res.extracted_text.trim() : '';
  // Harvest uppercase acronyms as fallback statutory terms if fewer than 5 terms matched (Mobile_App parity)
  if (Object.keys(normalizedTerms).length < 5 && extractedTextStr) {
    const existingLower = new Set(Object.keys(normalizedTerms).map(k => k.trim().toLowerCase()));
    const acronymMatches = extractedTextStr.match(/\b[A-Z]{2,6}\b/g) ?? [];
    for (const acr of acronymMatches) {
      if (Object.keys(normalizedTerms).length >= 15) break;
      const lower = acr.toLowerCase();
      if (!ACRONYM_NOISE.has(acr) && !existingLower.has(lower) && !isTermBlockedAsByline(acr)) {
        existingLower.add(lower);
        normalizedTerms[acr] = [
          'Key Term',
          `UPSC Concept: ${acr} is a key institutional or statutory entity relevant to this document.`,
          '',
        ];
      }
    }
  }
  const termKeys = Object.keys(normalizedTerms);

  const isEligibleYellowSentence = (rawText: string): boolean => {
    const t = rawText.trim();
    if (!t) return false;
    if (/transcribed into markdown|text from (?:the )?image/i.test(t)) return false;
    if (isSpokesPerson(t) || isBylineBlock(t)) return false;
    return true;
  };

  const cleanedSentenceTexts = rawSentences.map(s =>
    sanitizeXrayMarkdown(stripRawHighlightMarkers(String(s?.sentence ?? s?.text ?? ''))).trim(),
  );

  const hasExplicitFlags = rawSentences.some(
    s => typeof s?.is_key_insight === 'boolean' || typeof s?.type === 'string',
  );
  const insightEntries: Array<{ rawIdx: number; text: string; s: (typeof rawSentences)[number] }> = [];
  rawSentences.forEach((s, rawIdx) => {
    if (!s || typeof s !== 'object') return;
    const text = cleanedSentenceTexts[rawIdx] ?? '';
    if (!isEligibleYellowSentence(text)) return;
    if (hasExplicitFlags) {
      if (s.is_key_insight === true || s.type === 'yellow') {
        insightEntries.push({ rawIdx, text, s });
      }
    } else {
      insightEntries.push({ rawIdx, text, s });
    }
  });

  // Merge yellow_highlights array when provided by backend and not already represented
  const seenInsightLower = new Set(insightEntries.map(e => e.text.toLowerCase()));
  if (Array.isArray(res.yellow_highlights)) {
    for (const yh of res.yellow_highlights) {
      const cleanedYh = sanitizeXrayMarkdown(stripRawHighlightMarkers(String(yh ?? ''))).trim();
      if (
        cleanedYh.length >= 20 &&
        isEligibleYellowSentence(cleanedYh) &&
        !seenInsightLower.has(cleanedYh.toLowerCase())
      ) {
        seenInsightLower.add(cleanedYh.toLowerCase());
        insightEntries.push({
          rawIdx: -1,
          text: cleanedYh,
          s: { sentence: cleanedYh, is_key_insight: true, type: 'yellow' },
        });
      }
    }
  }

  const eligibleFallbacks = rawSentences
    .map((s, rawIdx) => ({ rawIdx, text: cleanedSentenceTexts[rawIdx] ?? '', s }))
    .filter(({ text, s }) => Boolean(s && typeof s === 'object' && isEligibleYellowSentence(text)));

  const baseEntries =
    insightEntries.length > 0
      ? insightEntries
      : eligibleFallbacks.length > 0
        ? eligibleFallbacks
        : rawSentences.map((s, rawIdx) => ({
          rawIdx,
          text: cleanedSentenceTexts[rawIdx] ?? String(s?.sentence ?? s?.text ?? '').trim(),
          s,
        }));

  // If backend didn't mark any key insights and extracted_text is present, harvest high-yield prose candidates
  const selectedPool = [...baseEntries];
  if (insightEntries.length === 0 && extractedTextStr) {
    const existingInsightLower = new Set(selectedPool.map(e => e.text.toLowerCase()));
    const candidates = sanitizeXrayMarkdown(stripRawHighlightMarkers(trimIncompleteTrailingSentence(extractedTextStr)))
      .split(/(?<=[.!?])\s+|\n{2,}/)
      .map(s => s.replace(/^[\s*\-•\d+.)]+/, '').trim())
      .filter(
        s =>
          s.length >= 20 &&
          s.length <= 400 &&
          !s.startsWith('#') &&
          !s.startsWith('|') &&
          !(s === s.toUpperCase() && s.length < 120) &&
          !(s.length < 90 && !/[.!?]["'”’)]*$/.test(s)) &&
          /[a-z]/.test(s) &&
          isEligibleYellowSentence(s),
      );
    for (const cand of candidates) {
      if (selectedPool.length >= 5) break;
      if (existingInsightLower.has(cand.toLowerCase())) continue;
      existingInsightLower.add(cand.toLowerCase());
      selectedPool.push({
        rawIdx: -1,
        text: cand,
        s: { sentence: cand, is_key_insight: true, type: 'yellow' },
      });
    }
  }

  const selectedEntries = selectedPool.slice(0, 20);
  const insIdxByRawIdx = new Map<number, number>();
  selectedEntries.forEach(({ rawIdx }, insIdx) => {
    if (rawIdx >= 0) insIdxByRawIdx.set(rawIdx, insIdx);
  });

  const ins: X4Scan['ins'] = selectedEntries.map(({ rawIdx, text, s }, idx) => {
    const p = s.payload && typeof s.payload === 'object' ? s.payload : undefined;
    const rawTags = s.syllabus_tags ?? p?.syllabus_tags;
    const rawLinks = s.pyq_links ?? p?.pyq_links;
    const tags = Array.isArray(rawTags) ? rawTags.map(x => String(x ?? '')).filter(Boolean) : [];
    const links = Array.isArray(rawLinks) ? rawLinks.map(x => String(x ?? '')).filter(Boolean) : [];

    const sentenceText = (rawIdx >= 0 ? cleanedSentenceTexts[rawIdx] : text) || String(s.sentence ?? s.text ?? '').trim();
    const deepDive =
      typeof p?.deep_dive === 'string'
        ? sanitizeXrayMarkdown(stripRawHighlightMarkers(p.deep_dive))
        : typeof p?.context_depth === 'string'
          ? sanitizeXrayMarkdown(stripRawHighlightMarkers(p.context_depth))
          : '';
    const micro = sanitizeXrayMarkdown(stripRawHighlightMarkers(String(s.micro_insight || p?.micro_insight || ''))).trim();
    const pts = deepDive
      ? deepDive
        .split(/(?<=[.!?])\s+|\n+/)
        .map(x => x.replace(/^[-*•]\s*/, '').trim())
        .filter(Boolean)
        .slice(0, 6)
      : micro
        ? [micro]
        : tags.length > 0
          ? [`Linked UPSC syllabus tags: ${tags.join(', ')}`]
          : ['Exam-relevant statement highlighted by X-Ray Reader.'];

    const rawHistory = typeof p?.history === 'string' ? p.history : typeof p?.static === 'string' ? p.static : '';
    const historyNote = rawHistory ? sanitizeXrayMarkdown(stripRawHighlightMarkers(rawHistory)).trim() : '';
    const st = historyNote || tags[0] || normalizedSubject;
    const rawMcq = parseXrayBackendMcq(
      s.mcq ?? p?.prelims_mcq ?? p?.prelims_practice ?? p?.mcq,
      `Consider the following about ${sentenceText.slice(0, 60)}:`,
      micro || deepDive || 'Analyze directly from the source passage.',
    );
    const mcq = {
      ...rawMcq,
      q: sanitizeXrayMarkdown(stripRawHighlightMarkers(rawMcq.q)) || rawMcq.q,
      ex: sanitizeXrayMarkdown(stripRawHighlightMarkers(rawMcq.ex)) || rawMcq.ex,
    };

    return {
      ctx: sanitizeXrayMarkdown(String(s.section_heading || '')) || `Insight ${idx + 1}`,
      pts: pts.length > 0 ? pts : ['Exam-relevant statement highlighted by X-Ray Reader.'],
      st,
      links,
      mcq,
      ca: normalizeXrayCa(s.current_affairs ?? p?.current_affairs),
      refs: normalizeXrayRefs(s.references ?? p?.references),
    };
  });

  const paras: string[] = [];
  const joinedSentencesLen = cleanedSentenceTexts.join(' ').trim().length;
  // Use full extracted_text when backend returns key insight sentences as a compact subset of a larger document
  const preferExtractedBody =
    Boolean(extractedTextStr) && (rawSentences.length === 0 || extractedTextStr.length > joinedSentencesLen + 120);

  if (!preferExtractedBody && rawSentences.length > 0) {
    let buffer: string[] = [];
    rawSentences.forEach((s, i) => {
      const rawText = cleanedSentenceTexts[i] || String(s?.sentence ?? s?.text ?? '').trim();
      if (!rawText) return;
      const withTerms = isBylineBlock(rawText) ? rawText : wrapTermsInSentence(rawText, termKeys);
      const insIdx = insIdxByRawIdx.get(i);
      const formatted = insIdx !== undefined ? `[[${insIdx}|${withTerms}]]` : withTerms;
      if (rawText.startsWith('#')) {
        if (buffer.length > 0) {
          paras.push(buffer.join(' '));
          buffer = [];
        }
        paras.push(formatted);
      } else {
        buffer.push(formatted);
        if (buffer.length >= 3) {
          paras.push(buffer.join(' '));
          buffer = [];
        }
      }
    });
    if (buffer.length > 0) {
      paras.push(buffer.join(' '));
    }
  } else if (extractedTextStr) {
    let cleanBody = sanitizeXrayMarkdown(stripRawHighlightMarkers(trimIncompleteTrailingSentence(extractedTextStr)))
      .replace(/([^\n])\n(#{1,6}\s+)/g, '$1\n\n$2')
      .replace(/(^|\n)(#{1,6}\s+[^\n]+)\n(?!\n)/g, '$1$2\n\n');
    const injectedIndices = new Set<number>();
    selectedEntries.forEach(({ text }, idx) => {
      const target = (text || '').trim();
      if (target.length < 12) return;
      try {
        const escaped = target
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          .replace(/["“”]/g, '["“”]')
          .replace(/['’‘]/g, "['’‘]")
          .replace(/[-–—]/g, '[-–—]')
          .replace(/\s+/g, '\\s+');
        const re = new RegExp(`(${escaped})`, 'i');
        const parts = cleanBody.split(/(\[\[\d+\|[\s\S]*?\]\])/g);
        let matched = false;
        cleanBody = parts
          .map(part => {
            if (matched || /^\[\[\d+\|/.test(part)) return part;
            if (re.test(part)) {
              matched = true;
              injectedIndices.add(idx);
              return part.replace(re, (_m, g1) => `[[${idx}|${g1}]]`);
            }
            return part;
          })
          .join('');
      } catch {
        // Ignore regex errors on malformed OCR strings
      }
    });

    cleanBody
      .split(/\n{2,}/)
      .map(p => p.trim())
      .filter(Boolean)
      .forEach(p => {
        const segments = p.split(/(\[\[\d+\|[\s\S]*?\]\])/g);
        let wrapped = segments
          .map(seg => {
            const insMatch = seg.match(/^\[\[(\d+)\|([\s\S]*?)\]\]$/);
            if (insMatch) {
              const inner = isBylineBlock(insMatch[2]) ? insMatch[2] : wrapTermsInSentence(insMatch[2], termKeys);
              return `[[${insMatch[1]}|${inner}]]`;
            }
            return isBylineBlock(seg) ? seg : wrapTermsInSentence(seg, termKeys);
          })
          .join('');
        if (injectedIndices.size === 0 && !isBylineBlock(wrapped) && !isSpokesPerson(wrapped) && ins.length > 0) {
          injectedIndices.add(0);
          wrapped = `[[0|${wrapped}]]`;
        }
        paras.push(wrapped);
      });
  }

  return {
    id: options.id || `scan_${Date.now().toString(36)}`,
    s: normalizedSubject,
    t: String(res.title || res.document_title || options.fallbackTitle || 'X-Ray Scan').trim(),
    src: res.source || 'X-Ray Scan',
    d: formatDateShort(options.dateMs || undefined),
    min: Math.max(2, Math.ceil(paras.join(' ').split(/\s+/).length / 180)),
    paras: paras.length > 0 ? paras : ['[[0|No readable text could be extracted from this upload.]]'],
    terms: normalizedTerms,
    ins:
      ins.length > 0
        ? ins
        : [
          {
            ctx: 'Summary',
            pts: ['Extracted text analyzed.'],
            st: normalizedSubject,
            links: [],
            mcq: {
              q: 'Which theme best matches this scanned excerpt?',
              st: [],
              o: [normalizedSubject, 'Miscellaneous', 'Unclassified', 'None'],
              a: 0,
              ex: 'Derived from scanned passage.',
            },
            ca: [],
            refs: [],
          },
        ],
    ...(options.isNew !== undefined ? (options.isNew ? { isNew: true } : {}) : { isNew: true }),
  };
}

function serializeXrayScanForFirestore(scan: X4Scan): Record<string, unknown> {
  return {
    ...scan,
    ins: scan.ins.map(item => ({
      ...item,
      ca: item.ca.map(entry => ({
        date: entry[0] ?? '',
        source: entry[1] ?? 'Editorial',
        summary: entry[2] ?? '',
      })),
      refs: item.refs.map(entry => ({
        type: entry[0] ?? 'Report',
        title: entry[1] ?? 'Reference',
        source: entry[2] ?? 'Standard Reference',
      })),
    })),
  };
}

const xrayNormalizedCache = new Map<string, { ts: number; scan: X4Scan | null }>();

function getNormalizedXrayDoc(
  userId: string,
  docId: string,
  data: Record<string, unknown>,
): { scan: X4Scan | null; updatedAt: number } {
  const updatedAt = toTimestampMs(data.updatedAt ?? data.createdAt);
  const cacheKey = `${userId}:${docId}`;
  if (updatedAt > 0) {
    const cached = xrayNormalizedCache.get(cacheKey);
    if (cached && cached.ts === updatedAt) {
      return { scan: cached.scan, updatedAt };
    }
  }
  const scan = normalizeX4Scan(data, docId);
  if (updatedAt > 0) {
    xrayNormalizedCache.set(cacheKey, { ts: updatedAt, scan });
  }
  return { scan, updatedAt };
}

export async function saveXrayScanToFirestore(
  userId: string,
  scan: X4Scan,
  subjectSlug?: string,
): Promise<void> {
  try {
    const serialized = serializeXrayScanForFirestore(scan);
    const slug = getXraySessionSlug(subjectSlug || scan.s);
    const now = Date.now();
    xrayNormalizedCache.set(`${userId}:${scan.id}`, { ts: now, scan });
    const writes: Array<Promise<unknown>> = [
      setDoc(
        doc(db, 'users', userId, 'xray_history', scan.id),
        { ...serialized, userId, updatedAt: now },
        { merge: true },
      ),
      setDoc(
        doc(db, 'users', userId, 'xray_active_session', slug),
        {
          scanId: scan.id,
          subject: scan.s,
          documentTitle: scan.t,
          scan: serialized,
          updatedAt: now,
        },
        { merge: true },
      ),
    ];
    if (slug !== 'current') {
      writes.push(
        setDoc(
          doc(db, 'users', userId, 'xray_active_session', 'current'),
          { scanId: scan.id, subject: scan.s, scan: serialized, updatedAt: now },
          { merge: true },
        ),
      );
    }
    await Promise.all(writes);
  } catch (err) {
    console.warn('[XRay] saveXrayScanToFirestore failed:', err);
  }
}

export async function deleteXrayScanFromFirestore(userId: string, scanId: string): Promise<void> {
  if (!userId || !scanId) return;
  xrayNormalizedCache.delete(`${userId}:${scanId}`);
  try {
    await deleteDoc(doc(db, 'users', userId, 'xray_history', scanId));
  } catch (err) {
    console.warn('[XRay] deleteXrayScanFromFirestore failed:', err);
  }
}

export async function syncXrayActiveSession(
  userId: string,
  subjectSlug: string,
  data: {
    scan?: X4Scan | null;
    scanId?: string | null;
    activeInsightIdx?: number;
    activeTab?: number;
    activeTerm?: string | null;
    seenKeys?: Record<string, number>;
    mcqAnswers?: Record<string, number | 'r'>;
  },
): Promise<void> {
  try {
    const slug = getXraySessionSlug(subjectSlug);
    const serialized = data.scan ? serializeXrayScanForFirestore(data.scan) : data.scan === null ? null : undefined;
    await setDoc(
      doc(db, 'users', userId, 'xray_active_session', slug),
      {
        ...(data.scanId !== undefined ? { scanId: data.scanId } : {}),
        ...(serialized !== undefined ? { scan: serialized } : {}),
        ...(data.scan ? { subject: data.scan.s, documentTitle: data.scan.t } : {}),
        ...(data.activeInsightIdx !== undefined ? { activeInsightIdx: data.activeInsightIdx } : {}),
        ...(data.activeTab !== undefined ? { activeTab: data.activeTab } : {}),
        ...(data.activeTerm !== undefined ? { activeTerm: data.activeTerm } : {}),
        ...(data.seenKeys !== undefined ? { seenKeys: data.seenKeys } : {}),
        ...(data.mcqAnswers !== undefined ? { mcqAnswers: data.mcqAnswers } : {}),
        updatedAt: Date.now(),
      },
      { merge: true },
    );
  } catch (err) {
    console.warn('[XRay] syncXrayActiveSession failed:', err);
  }
}

export function subscribeXrayActiveSession(
  userId: string,
  subjectSlug: string,
  onUpdate: (session: {
    scan: X4Scan | null;
    scanId?: string;
    activeInsightIdx?: number;
    activeTab?: number;
    activeTerm?: string | null;
    seenKeys?: Record<string, number>;
    mcqAnswers?: Record<string, number | 'r'>;
  } | null) => void,
): () => void {
  const slug = getXraySessionSlug(subjectSlug);
  const activeRef = doc(db, 'users', userId, 'xray_active_session', slug);
  return onSnapshot(
    activeRef,
    snap => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      if (data.scan === null || data.payload === null) {
        onUpdate({ scan: null });
        return;
      }
      let scan: X4Scan | null = null;
      const scanId = typeof data.scanId === 'string' && data.scanId.trim() ? data.scanId.trim() : undefined;
      if (data.scan && typeof data.scan === 'object') {
        scan = normalizeX4Scan(data.scan, scanId || `session_${slug}`);
      } else if (data.payload && typeof data.payload === 'object') {
        scan = normalizeX4Scan(
          {
            id: scanId || `session_${slug}`,
            subject: data.subject || slug,
            documentTitle: data.documentTitle,
            payload: data.payload,
            updatedAt: data.updatedAt,
          },
          scanId || `session_${slug}`,
        );
      }
      onUpdate({
        scan,
        scanId: scan?.id ?? scanId,
        activeInsightIdx: typeof data.activeInsightIdx === 'number' ? data.activeInsightIdx : undefined,
        activeTab: typeof data.activeTab === 'number' ? data.activeTab : undefined,
        activeTerm: typeof data.activeTerm === 'string' ? data.activeTerm : null,
        seenKeys:
          data.seenKeys && typeof data.seenKeys === 'object' && !Array.isArray(data.seenKeys)
            ? (data.seenKeys as Record<string, number>)
            : undefined,
        mcqAnswers:
          data.mcqAnswers && typeof data.mcqAnswers === 'object' && !Array.isArray(data.mcqAnswers)
            ? (data.mcqAnswers as Record<string, number | 'r'>)
            : undefined,
      });
    },
    () => { },
  );
}

export function subscribeUserXrayHistory(
  userId: string,
  onScans: (scans: X4Scan[]) => void,
): () => void {
  return onSnapshot(
    collection(db, 'users', userId, 'xray_history'),
    snap => {
      const scans = snap.docs
        .map(d => getNormalizedXrayDoc(userId, d.id, d.data() as Record<string, unknown>))
        .filter((x): x is { scan: X4Scan; updatedAt: number } => x.scan !== null)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(x => x.scan);
      onScans(scans);
    },
    () => { },
  );
}

export async function fetchUserXrayScans(
  userId: string,
  subjectSlug: string = 'current',
): Promise<{ scans: X4Scan[]; activeScanId?: string }> {
  try {
    const slug = getXraySessionSlug(subjectSlug);
    const [histSnap, activeSnap] = await Promise.all([
      getDocs(collection(db, 'users', userId, 'xray_history')),
      getDoc(doc(db, 'users', userId, 'xray_active_session', slug)).catch(() => null),
    ]);
    const scans: X4Scan[] = histSnap.docs
      .map(d => getNormalizedXrayDoc(userId, d.id, d.data() as Record<string, unknown>))
      .filter((x): x is { scan: X4Scan; updatedAt: number } => x.scan !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(x => x.scan);
    const rawActive = activeSnap?.exists() ? String((activeSnap.data() as { scanId?: string }).scanId || '') : '';
    const activeScanId = rawActive && scans.some(sc => sc.id === rawActive) ? rawActive : undefined;
    return { scans, activeScanId };
  } catch {
    return { scans: [] };
  }
}

export function classifyCaGsPaper(title: string, tags: readonly string[] = []): 'GS I' | 'GS II' | 'GS III' | 'GS IV' {
  const text = `${title} ${tags.join(' ')}`.toLowerCase();
  if (/polity|court|constitution|bill|treaty|foreign|judiciary|amendment|governance|parliament|bilateral|diplomacy/.test(text)) {
    return 'GS II';
  }
  if (/history|culture|heritage|geography|earthquake|monsoon|society|art|architecture/.test(text)) {
    return 'GS I';
  }
  if (/ethics|integrity|aptitude|moral|probity/.test(text)) {
    return 'GS IV';
  }
  return 'GS III';
}

function caSubjFromText(title: string, tags: readonly string[] = [], gs = 'GS II'): { s: string; art: string } {
  const text = `${title} ${tags.join(' ')}`.toLowerCase();
  if (/supreme court|judiciary|writ|constitution|parliament|polity|election|bill/.test(text)) return { s: 'polity', art: 'court' };
  if (/foreign|treaty|bilateral|summit|un|indo-pacific|trade corridor|china|us|japan|eu/.test(text)) return { s: 'ir', art: 'trade' };
  if (/rbi|inflation|gdp|budget|tax|bank|fiscal|economy|trade|mineral/.test(text)) return { s: 'eco', art: 'econ' };
  if (/climate|forest|wetland|wildlife|emission|carbon|environment|biodiversity/.test(text)) return { s: 'env', art: 'leaf' };
  if (/isro|space|ai|quantum|satellite|biotech|science|technology|digital/.test(text)) return { s: 'snt', art: 'orbit' };
  if (/history|heritage|culture|monument|freedom/.test(text)) return { s: 'history', art: 'mineral' };
  if (/monsoon|cyclone|river|mountain|geography/.test(text)) return { s: 'geo', art: 'leaf' };
  if (/ethics|probity|integrity/.test(text)) return { s: 'ethics', art: 'court' };
  if (gs === 'GS I') return { s: 'history', art: 'mineral' };
  if (gs === 'GS II') return { s: 'polity', art: 'court' };
  if (gs === 'GS IV') return { s: 'ethics', art: 'court' };
  return { s: 'eco', art: 'econ' };
}

function normalizeCaSource(rawSrc: unknown): string {
  const s = String(rawSrc || '').trim();
  const lower = s.toLowerCase();
  if (lower.includes('hindu')) return 'The Hindu';
  if (lower.includes('times')) return 'Times of India';
  if (lower.includes('pib')) return 'PIB';
  return s || 'The Hindu';
}

export function mapCaDocToArticleItem(id: string, data: Record<string, unknown>): ArticlesItem {
  const title = String(data.title || 'Current Affairs Brief').trim();
  const tagsRaw = Array.isArray(data.tags) ? data.tags.map(t => String(t ?? '').trim()).filter(Boolean) : [];
  const gs = classifyCaGsPaper(title, tagsRaw);
  const { s, art } = caSubjFromText(title, tagsRaw, gs);
  const rawContent = String(data.content || '');
  const cleanText = rawContent
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();

  const rawParas = cleanText
    .split(/\n{2,}/)
    .map(p => p.replace(/\n+/g, ' ').trim())
    .filter(
      p =>
        p.length > 20 &&
        !/^[-*•]\s/.test(p) &&
        !/^(context\s*&?\s*deep\s*background|deep\s*background|background|introduction|overview|summary|key\s*points|prelims\s*pointers|mains\s*angle):?$/i.test(
          p,
        ),
    );
  const body = rawParas.length > 0 ? rawParas.slice(0, 8) : [cleanText || title];

  const bullets = rawContent
    .split('\n')
    .filter(line => /^[-*•]\s+/.test(line.trim()))
    .map(line => line.trim().replace(/^[-*•]\s+/, '').replace(/\*\*(.*?)\*\*/g, '$1').trim())
    .filter(Boolean);
  const pts = bullets.length > 0 ? bullets.slice(0, 5) : body.slice(0, 3).map(p => (p.length > 140 ? `${p.slice(0, 137)}...` : p));

  const words = cleanText ? cleanText.split(/\s+/).length : 120;
  const min = Math.max(3, Math.round(words / 180));
  const topic = tagsRaw[0] || SUBJ[s as keyof typeof SUBJ]?.n || gs;
  const ctx = body[0] ? (body[0].length > 180 ? `${body[0].slice(0, 177)}...` : body[0]) : title;
  const gsTag = gs.toLowerCase().replace(/\s+/g, '').replace('iii', '3').replace('ii', '2').replace('iv', '4').replace('i', '1');

  return {
    id,
    src: normalizeCaSource(data.source),
    s,
    gs,
    topic,
    min,
    art,
    tags: [gsTag, ...tagsRaw.slice(0, 3).map(t => t.toLowerCase())],
    t: title,
    ctx,
    dek: body[0]?.slice(0, 140) || title,
    body,
    why: `${gs}: ${topic}. Relevant for UPSC Prelims factual recall and Mains analysis.`,
    pts,
    mq: `Critically examine the significance and policy implications of "${title}" in the context of ${gs}. (250 words, 15 marks)`,
  };
}

export interface LiveReelMeta {
  playbackId?: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  courseLink?: string;
  ctaLabel?: string;
  ctaIcon?: string;
}

export type LiveReelRecord = ReelsItem & LiveReelMeta;

export async function fetchCurrentAffairsFromFirestore(
  dateIso?: string,
  limitCount: number = 60,
): Promise<ArticlesItem[]> {
  try {
    let snap;
    const effectiveLimit = Math.max(1, limitCount);
    if (dateIso) {
      snap = await getDocs(
        query(collection(db, 'current_affairs'), where('publishDate', '==', dateIso), limit(Math.max(100, effectiveLimit))),
      );
      if (snap.empty && dateIso.includes('-')) {
        const [y, m, d] = dateIso.split('-');
        snap = await getDocs(
          query(collection(db, 'current_affairs'), where('publishDate', '==', `${d}/${m}/${y}`), limit(Math.max(100, effectiveLimit))),
        );
      }
    }
    if (!snap || snap.empty) {
      if (dateIso) return [];
      snap = await getDocs(
        query(collection(db, 'current_affairs'), orderBy('createdAt', 'desc'), limit(effectiveLimit)),
      );
    }
    const items = snap.docs.map(d => ({
      item: mapCaDocToArticleItem(d.id, d.data() as Record<string, unknown>),
      ts: toMs((d.data() as { createdAt?: unknown }).createdAt),
    }));
    items.sort((a, b) => b.ts - a.ts);
    return items.map(x => x.item);
  } catch {
    return [];
  }
}

export async function fetchLiveReelsFromFirestore(): Promise<LiveReelRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'reels'));
    const rows: Array<Record<string, unknown> & { id: string }> = snap.docs.map(d => ({
      ...(d.data() as Record<string, unknown>),
      id: d.id,
    }));
    rows.sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
    return rows.map(r => {
      const title = String(r.title || 'Quick Concept').trim();
      const desc = String(r.description || '').trim();
      const s = normalizeXraySubject(r.subject || r.category || title);
      const chunks = desc
        .split(/(?<=[.!?])\s+|\n+/)
        .map(x => x.trim())
        .filter(Boolean);
      const slides: Array<[string, string]> = [];
      if (chunks.length >= 2) {
        slides.push([title, chunks.slice(0, 2).join(' ')]);
        for (let i = 2; i < Math.min(chunks.length, 6); i += 2) {
          slides.push([`Key Point ${slides.length}`, chunks.slice(i, i + 2).join(' ')]);
        }
      } else {
        slides.push([title, desc || 'High-yield UPSC concept capsule from PrepAssist.']);
      }
      const playbackId = typeof r.playbackId === 'string' && r.playbackId.trim() ? r.playbackId.trim() : undefined;
      const videoUrl = typeof r.videoUrl === 'string' && r.videoUrl.trim() ? r.videoUrl.trim() : undefined;
      const thumbnailUrl =
        typeof r.thumbnailUrl === 'string' && r.thumbnailUrl.trim()
          ? r.thumbnailUrl.trim()
          : playbackId
            ? `https://image.mux.com/${playbackId}/thumbnail.png`
            : undefined;
      const courseLink = typeof r.courseLink === 'string' && r.courseLink.trim() ? r.courseLink.trim() : undefined;
      const ctaLabel = typeof r.ctaLabel === 'string' && r.ctaLabel.trim() ? r.ctaLabel.trim() : undefined;
      const ctaIcon = typeof r.ctaIcon === 'string' && r.ctaIcon.trim() ? r.ctaIcon.trim() : undefined;
      return {
        id: String(r.id),
        s,
        k: String(r.tag || r.badge || SUBJ[s as keyof typeof SUBJ]?.n || 'UPSC'),
        t: title,
        d: String(r.duration || '0:58'),
        slides,
        ...(playbackId ? { playbackId } : {}),
        ...(videoUrl ? { videoUrl } : {}),
        ...(thumbnailUrl ? { thumbnailUrl } : {}),
        ...(courseLink ? { courseLink } : {}),
        ...(ctaLabel ? { ctaLabel } : {}),
        ...(ctaIcon ? { ctaIcon } : {}),
      };
    });
  } catch {
    return [];
  }
}

export async function fetchMainsQuestionsFromFirestore(language: 'English' | 'Hindi' = 'English'): Promise<AnswerbankItem[]> {
  try {
    const snap = await getDocs(query(collection(db, 'mains_questions'), where('language', '==', language)));
    const rows: Array<Record<string, unknown> & { id: string }> = snap.docs.map(d => ({
      ...(d.data() as Record<string, unknown>),
      id: d.id,
    }));
    rows.sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
    return rows.map(r => {
      const topic = String(r.topic || 'GS II').trim();
      const gsMatch = topic.match(/GS\s*(?:I{1,3}|IV|[1-4])/i);
      const p = gsMatch ? gsMatch[0].toUpperCase().replace('1', 'I').replace('2', 'II').replace('3', 'III').replace('4', 'IV') : 'GS II';
      const model = String(r.modelAnswer || '').trim();
      const fw: Array<[string, string]> = model
        ? [
          ['Topic · ' + topic, model],
        ]
        : [];
      return {
        id: String(r.id),
        code: String(r.id).slice(0, 6).toUpperCase(),
        p,
        m: Number(r.marks ?? 15),
        w: Number(r.wordLimit ?? 250),
        t: String(r.questionText || ''),
        ...(language === 'Hindi' ? { hi: String(r.questionText || '') } : {}),
        ...(fw.length > 0 ? { fw } : {}),
      };
    });
  } catch {
    return [];
  }
}

export interface PersistedMentorEntry {
  q: string;
  using: string;
  html: string;
  createdAt: number;
}

export async function saveMentorChatEntry(userId: string, entry: PersistedMentorEntry): Promise<void> {
  const id = `mc_${entry.createdAt}_${Math.random().toString(36).slice(2, 6)}`;
  await setDoc(doc(db, 'users', userId, 'mentor_chats', id), {
    ...entry,
    userId,
    serverTimestamp: serverTimestamp(),
  }).catch(() => { });
}

export async function fetchMentorChatHistory(userId: string): Promise<PersistedMentorEntry[]> {
  try {
    const q = query(collection(db, 'users', userId, 'mentor_chats'), orderBy('createdAt', 'desc'), limit(30));
    const snap = await getDocs(q);
    return snap.docs.reverse().map(d => {
      const data = d.data();
      return {
        q: String(data.q || ''),
        using: String(data.using || ''),
        html: String(data.html || ''),
        createdAt: toMs(data.createdAt),
      };
    }).filter(x => x.q && x.html);
  } catch {
    return [];
  }
}
