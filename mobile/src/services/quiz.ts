import {
  collection,
  addDoc,
  getDocs,
  doc,
  getDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  startAfter,
  setDoc,
  serverTimestamp,
  getCountFromServer,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import { db } from './firebase';
import type { BackendQuizQuestion } from './api';
import type { QuizItem } from '../data/practice';

export interface TestSeriesItem {
  id: string;
  userId: string;
  title: string;
  fileName: string;
  fileSize: number;
  fileHash?: string;
  language: 'English' | 'Hindi';
  totalQuestions: number;
  questions: BackendQuizQuestion[];
  attemptsCount: number;
  bestScore?: number;
  bestAccuracy?: number;
  lastScore?: number;
  lastAccuracy?: number;
  lastAnsweredCount?: number;
  lastDurationSec?: number;
  lastAttemptedAt: unknown;
  createdAt: unknown;
}

export interface QuestionBankItem {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  subject: string;
  topic: string;
  language: string;
  pyq?: string;
}

export interface PqbSolvedRecord {
  selectedIndex: number;
  correct: boolean;
  attemptedAt: number;
  topic?: string;
  subject?: string;
}

export interface QuestionBankProgressData {
  answered: Record<string, number>;
  index: number;
  solvedByQuestionId: Record<string, PqbSolvedRecord>;
  solvedTimestamps: Record<string, number>;
  revisionCount?: number;
}

export function stripQuestionPrefix(text: string): string {
  if (!text) return '';
  return text
    .trim()
    .replace(/^(?:Question\s*(?:#|\d+|no\.?)*[:.\s-]*|Q\.?\s*\d+[:.\s-]*|\d+[:.)-]\s*)+/i, '')
    .trim();
}

export function normalizeCorrectOptionId(rawCorrect: unknown, options?: unknown[]): string {
  if (!rawCorrect && rawCorrect !== 0) return 'A';
  const str = String(rawCorrect).trim();
  if (/^[A-Za-z]$/.test(str)) return str.toUpperCase();

  const letterMatch = str.match(/(?:^|\b|\(|\[|Option\s*|Ans(?:\.|wer)?[:\s]*)([A-Da-d])(?:\)|\.|\b|\]|$)/i);
  if (letterMatch?.[1]) return letterMatch[1].toUpperCase();

  if (options && options.length > 0) {
    const trimmedLower = str.toLowerCase();
    for (let idx = 0; idx < options.length; idx++) {
      const o = options[idx];
      if (typeof o === 'object' && o !== null) {
        const obj = o as { id?: string; text?: string };
        if (
          (obj.id && String(obj.id).trim().toLowerCase() === trimmedLower) ||
          (obj.text && String(obj.text).trim().toLowerCase() === trimmedLower)
        ) {
          return obj.id ? String(obj.id).toUpperCase().trim() : String.fromCharCode(65 + Math.min(3, idx));
        }
      } else if (typeof o === 'string' && o.trim().toLowerCase() === trimmedLower) {
        return String.fromCharCode(65 + Math.min(3, idx));
      }
    }
  }

  const cleaned = str.replace(/[^A-Za-z]/g, '').toUpperCase();
  if (cleaned.length > 0 && ['A', 'B', 'C', 'D'].includes(cleaned[0])) return cleaned[0];
  return (str || 'A').toUpperCase().trim();
}

export function formatTestSeriesDate(timestamp: unknown): string {
  if (!timestamp) return 'Recently';
  const ts = timestamp as { toDate?: () => Date; seconds?: number };
  const date = ts?.toDate
    ? ts.toDate()
    : typeof ts?.seconds === 'number'
      ? new Date(ts.seconds * 1000)
      : typeof timestamp === 'number'
        ? new Date(timestamp > 1e11 ? timestamp : timestamp * 1000)
        : new Date(String(timestamp));
  if (Number.isNaN(date.getTime())) return 'Recently';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function convertSeriesQuestionsToQuizItems(rawQuestions: BackendQuizQuestion[]): QuizItem[] {
  return (rawQuestions || []).slice(0, 100).map(q => {
    const rawPrompt = q.prompt || q.questionText || q.question || 'UPSC Question';
    const cleanPrompt = stripQuestionPrefix(rawPrompt);
    let mappedOptions: string[] = [];
    let correctIndex = 0;

    if (Array.isArray(q.options)) {
      if (q.options.length > 0 && typeof q.options[0] === 'object' && q.options[0] !== null) {
        const sorted = [...(q.options as Array<{ id?: string; text?: string }>)].sort((a, b) =>
          String(a.id || '').localeCompare(String(b.id || '')),
        );
        mappedOptions = sorted.map(o => o.text || String(o.id || ''));
        const targetId = normalizeCorrectOptionId(q.correctOptionId || q.correctAnswer || 'A', sorted);
        const foundIdx = sorted.findIndex(o => String(o.id || '').toUpperCase().trim() === targetId);
        correctIndex = foundIdx !== -1 ? foundIdx : 0;
      } else {
        mappedOptions = q.options.map(o => String(o));
        if (typeof q.correctIndex === 'number') {
          correctIndex = q.correctIndex;
        } else if (q.correctOptionId || q.correctAnswer) {
          const char = normalizeCorrectOptionId(q.correctOptionId || q.correctAnswer, mappedOptions)[0];
          if (char >= 'A' && char <= 'D') correctIndex = char.charCodeAt(0) - 65;
        }
      }
    }

    while (mappedOptions.length < 4) {
      mappedOptions.push(`Option ${String.fromCharCode(65 + mappedOptions.length)}`);
    }
    mappedOptions = mappedOptions.slice(0, 4);

    return {
      topic: q.topic || 'UPSC Prelims',
      sub: q.subject || 'General Studies',
      pyq: 'UPSC Pattern',
      q: cleanPrompt,
      st: Array.isArray(q.statements) ? q.statements : [],
      ask: '',
      o: mappedOptions,
      a: Math.max(0, Math.min(3, correctIndex)),
      ex: q.explanation || 'Detailed UPSC syllabus analysis.',
      path: ['GS', q.subject || 'General Studies', q.topic || 'Concept'],
    };
  });
}

export const saveUserTestSeries = async (
  userId: string,
  seriesData: {
    title?: string;
    fileName: string;
    fileSize: number;
    fileHash?: string;
    language: 'English' | 'Hindi';
    totalQuestions: number;
    questions: BackendQuizQuestion[];
  },
): Promise<string> => {
  const userSeriesCol = collection(db, 'users', userId, 'test_series');
  let existingDocId: string | null = null;
  if (seriesData.fileHash) {
    const snap = await getDocs(query(userSeriesCol, where('fileHash', '==', seriesData.fileHash)));
    if (!snap.empty) existingDocId = snap.docs[0].id;
  }
  const cleanTitle = (seriesData.title || seriesData.fileName.replace(/\.pdf$/i, '').replace(/[-_]/g, ' ')).trim();
  if (!existingDocId) {
    const allSnap = await getDocs(userSeriesCol);
    const targetFile = seriesData.fileName.trim().toLowerCase();
    const targetTitle = cleanTitle.toLowerCase();
    const matched = allSnap.docs.find(d => {
      const data = d.data();
      const langOk = (data.language === 'Hindi' ? 'Hindi' : 'English') === seriesData.language;
      if (!langOk) return false;
      const fn = String(data.fileName || '').trim().toLowerCase();
      const tt = String(data.title || '').trim().toLowerCase();
      return (targetFile && fn === targetFile) || (targetTitle && tt === targetTitle);
    });
    if (matched) existingDocId = matched.id;
  }

  if (existingDocId) {
    await updateDoc(doc(db, 'users', userId, 'test_series', existingDocId), {
      ...(seriesData.fileHash ? { fileHash: seriesData.fileHash } : {}),
      questions: seriesData.questions,
      totalQuestions: seriesData.totalQuestions,
      language: seriesData.language,
      lastAttemptedAt: serverTimestamp(),
    });
    return existingDocId;
  }

  const docRef = await addDoc(userSeriesCol, {
    userId,
    title: seriesData.title || seriesData.fileName.replace(/\.pdf$/i, '').replace(/[-_]/g, ' '),
    fileName: seriesData.fileName,
    fileSize: seriesData.fileSize,
    fileHash: seriesData.fileHash || '',
    language: seriesData.language,
    totalQuestions: seriesData.totalQuestions,
    questions: seriesData.questions,
    attemptsCount: 1,
    bestScore: 0,
    bestAccuracy: 0,
    lastScore: 0,
    lastAccuracy: 0,
    lastAnsweredCount: 0,
    lastDurationSec: 0,
    createdAt: serverTimestamp(),
    lastAttemptedAt: serverTimestamp(),
  });
  return docRef.id;
};

export function mapTestSeriesDocs(
  userId: string,
  docs: Array<{ id: string; data: () => Record<string, unknown> }>,
): TestSeriesItem[] {
  const list: TestSeriesItem[] = docs.map(d => {
    const data = d.data();
    return {
      id: d.id,
      userId: String(data.userId || userId),
      title: String(data.title || data.fileName || 'UPSC Test Series'),
      fileName: String(data.fileName || 'Exam_Paper.pdf'),
      fileSize: Number(data.fileSize || 0),
      fileHash: String(data.fileHash || ''),
      language: data.language === 'Hindi' ? 'Hindi' : 'English',
      totalQuestions: Number(data.totalQuestions || (Array.isArray(data.questions) ? data.questions.length : 0)),
      questions: Array.isArray(data.questions) ? (data.questions as BackendQuizQuestion[]) : [],
      attemptsCount: Number(data.attemptsCount ?? 0),
      bestScore: Number(data.bestScore || 0),
      bestAccuracy: Number(data.bestAccuracy || 0),
      lastScore: Number(data.lastScore || 0),
      lastAccuracy: Number(data.lastAccuracy || 0),
      lastAnsweredCount: Number(data.lastAnsweredCount || 0),
      lastDurationSec: Number(data.lastDurationSec || 0),
      lastAttemptedAt: data.lastAttemptedAt || data.createdAt,
      createdAt: data.createdAt,
    };
  });

  const getMs = (ts: unknown): number => {
    if (!ts) return 0;
    if (typeof ts === 'number') return ts > 1e11 ? ts : ts * 1000;
    const obj = ts as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') return obj.toDate().getTime();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
    const parsed = new Date(String(ts)).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  const sorted = list.sort((a, b) => getMs(b.lastAttemptedAt) - getMs(a.lastAttemptedAt));
  const deduped = new Map<string, TestSeriesItem>();
  for (const item of sorted) {
    const key = `${(item.fileName || item.title).trim().toLowerCase()}::${item.language}`;
    const prev = deduped.get(key);
    const itemBest = item.bestScore ?? 0;
    const prevBest = prev?.bestScore ?? 0;
    if (!prev) {
      deduped.set(key, item);
    } else if (itemBest > prevBest || (itemBest === prevBest && item.attemptsCount > prev.attemptsCount)) {
      deduped.set(key, item);
    }
  }
  return Array.from(deduped.values());
}

export const fetchUserTestSeries = async (userId: string): Promise<TestSeriesItem[]> => {
  try {
    const snap = await getDocs(collection(db, 'users', userId, 'test_series'));
    return mapTestSeriesDocs(userId, snap.docs);
  } catch {
    return [];
  }
};

export const incrementTestSeriesAttempt = async (userId: string, seriesId: string): Promise<void> => {
  try {
    const seriesRef = doc(db, 'users', userId, 'test_series', seriesId);
    const snap = await getDoc(seriesRef);
    if (!snap.exists()) return;
    const data = snap.data();
    await updateDoc(seriesRef, {
      attemptsCount: Number(data.attemptsCount || 0) + 1,
      lastAnsweredCount: 0,
      lastDurationSec: 0,
      lastScore: 0,
      lastAccuracy: 0,
      lastAttemptedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
};

export const updateTestSeriesStats = async (
  userId: string,
  seriesId: string,
  score: number,
  accuracy: number,
  incrementAttempt = true,
  answeredCount?: number,
  durationSec?: number,
): Promise<void> => {
  try {
    const seriesRef = doc(db, 'users', userId, 'test_series', seriesId);
    const snap = await getDoc(seriesRef);
    if (!snap.exists()) return;
    const data = snap.data();
    await updateDoc(seriesRef, {
      ...(incrementAttempt ? { attemptsCount: Number(data.attemptsCount || 0) + 1 } : {}),
      ...(typeof answeredCount === 'number' ? { lastAnsweredCount: answeredCount } : {}),
      ...(typeof durationSec === 'number' ? { lastDurationSec: durationSec } : {}),
      lastScore: score,
      lastAccuracy: accuracy,
      bestScore: Math.max(Number(data.bestScore || 0), score),
      bestAccuracy: Math.max(Number(data.bestAccuracy || 0), accuracy),
      lastAttemptedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
};

export const deleteUserTestSeries = async (userId: string, seriesId: string): Promise<void> => {
  await deleteDoc(doc(db, 'users', userId, 'test_series', seriesId));
};

export async function saveTestSeriesSummaryStats(
  userId: string,
  libraryCount: number,
  totalAttempts: number,
): Promise<void> {
  try {
    await setDoc(
      doc(db, 'users', userId, 'progress', 'testSeries'),
      {
        libraryCount,
        totalAttempts,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch {
    // Non-fatal
  }
}

function mapQuestionBankDoc(d: { id: string; data: () => Record<string, unknown> }, fallbackLang: string): QuestionBankItem {
  const data = d.data();
  const opts = [data.optionA, data.optionB, data.optionC, data.optionD].map(v => String(v || ''));
  const letter = normalizeCorrectOptionId(data.correctAnswer || 'A');
  const correctIndex = Math.max(0, Math.min(3, letter.charCodeAt(0) - 65));
  return {
    id: d.id,
    question: String(data.question || ''),
    options: opts,
    correctIndex,
    explanation: String(data.explanation || ''),
    subject: String(data.subject || 'General Studies'),
    topic: String(data.topic || 'UPSC Question Bank'),
    language: String(data.language || fallbackLang),
    pyq: data.year ? `PYQ ${String(data.year)}` : 'UPSC Pattern',
  };
}

export async function fetchQuestionBankCount(language: 'English' | 'Hindi' = 'English'): Promise<number | null> {
  try {
    if (typeof getCountFromServer !== 'function') return null;
    const countQuery = query(collection(db, 'question_bank'), where('language', '==', language));
    const snap = await getCountFromServer(countQuery);
    const count = snap?.data?.()?.count;
    return typeof count === 'number' && Number.isFinite(count) ? count : null;
  } catch {
    return null;
  }
}

export async function fetchQuestionBankItemById(questionId: string): Promise<QuestionBankItem | null> {
  if (!questionId) return null;
  try {
    const snap = await getDoc(doc(db, 'question_bank', questionId));
    if (!snap.exists()) return null;
    return mapQuestionBankDoc({ id: snap.id, data: () => snap.data() as Record<string, unknown> }, 'English');
  } catch {
    return null;
  }
}

export async function fetchQuestionBankPage(options: {
  language?: 'English' | 'Hindi';
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  solvedIds?: Record<string, unknown> | Set<string>;
  minUnsolved?: number;
}): Promise<{ items: QuestionBankItem[]; nextCursor: QueryDocumentSnapshot<DocumentData> | null; hasMore: boolean }> {
  try {
    const lang = options.language ?? 'English';
    const colRef = collection(db, 'question_bank');
    const solvedSet = options.solvedIds instanceof Set
      ? options.solvedIds
      : options.solvedIds
        ? new Set(Object.keys(options.solvedIds).filter(k => Boolean((options.solvedIds as Record<string, unknown>)[k])))
        : null;

    if (solvedSet && (options.minUnsolved ?? 15) > 0) {
      const target = options.minUnsolved ?? 15;
      const batchSize = Math.max(options.pageSize ?? 25, 50);
      let loaded: QuestionBankItem[] = [];
      let cur = options.cursor ?? null;
      let hasMore = true;

      while (loaded.length < target && hasMore) {
        const q = cur
          ? query(colRef, where('language', '==', lang), startAfter(cur), limit(batchSize))
          : query(colRef, where('language', '==', lang), limit(batchSize));
        const snap = await getDocs(q);
        if (snap.docs.length > 0) {
          cur = snap.docs[snap.docs.length - 1];
        } else {
          cur = null;
        }
        hasMore = snap.docs.length === batchSize;
        const fetched = snap.docs.map(d => mapQuestionBankDoc({ id: d.id, data: () => d.data() as Record<string, unknown> }, lang));
        const unsolved = fetched.filter(item => !solvedSet.has(item.id));
        loaded = [...loaded, ...unsolved];
        if (!hasMore || !cur) break;
      }

      return { items: loaded.slice(0, target), nextCursor: cur, hasMore };
    }

    const size = options.pageSize ?? 25;
    const q = options.cursor
      ? query(colRef, where('language', '==', lang), startAfter(options.cursor), limit(size))
      : query(colRef, where('language', '==', lang), limit(size));

    const snap = await getDocs(q);
    const items = snap.docs.map(d => mapQuestionBankDoc({ id: d.id, data: () => d.data() as Record<string, unknown> }, lang));
    const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    const hasMore = snap.docs.length === size;
    return { items, nextCursor, hasMore };
  } catch {
    return { items: [], nextCursor: null, hasMore: false };
  }
}

export async function fetchQuestionBankProgress(
  userId: string,
): Promise<QuestionBankProgressData> {
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'progress', 'questionBank'));
    if (!snap.exists()) return { answered: {}, index: 0, solvedByQuestionId: {}, solvedTimestamps: {} };
    const data = snap.data() as Record<string, unknown>;
    const answered = (data.answered as Record<string, number>) || {};
    const solvedByQuestionId = (data.solvedByQuestionId as Record<string, PqbSolvedRecord>) || {};
    const solvedTimestamps = (data.solvedTimestamps as Record<string, number>) || {};

    // Support legacy Mobile_App revealedAnswers/selectedOptions fields if solvedByQuestionId is empty
    const revealed = (data.revealedAnswers as Record<string, boolean>) || {};
    const selectedOptions = (data.selectedOptions as Record<string, string>) || {};
    for (const qid of Object.keys(revealed)) {
      if (revealed[qid] && !solvedByQuestionId[qid]) {
        const letter = String(selectedOptions[qid] || 'A').toUpperCase();
        const selIdx = Math.max(0, Math.min(3, letter.charCodeAt(0) - 65));
        solvedByQuestionId[qid] = {
          selectedIndex: selIdx,
          correct: false,
          attemptedAt: Number(solvedTimestamps[qid] || Date.now()),
        };
      }
    }

    return {
      answered,
      index: Number(data.currentIndex || 0),
      solvedByQuestionId,
      solvedTimestamps,
      revisionCount: Number(data.revisionCount || 0),
    };
  } catch {
    return { answered: {}, index: 0, solvedByQuestionId: {}, solvedTimestamps: {}, revisionCount: 0 };
  }
}

export async function saveQuestionBankProgress(
  userId: string,
  answered: Record<string, number>,
  currentIndex: number,
  extra?: {
    solvedByQuestionId?: Record<string, PqbSolvedRecord>;
    solvedTimestamps?: Record<string, number>;
    revisionCount?: number;
  },
): Promise<void> {
  try {
    await setDoc(
      doc(db, 'users', userId, 'progress', 'questionBank'),
      {
        answered,
        currentIndex,
        ...(extra?.solvedByQuestionId !== undefined ? { solvedByQuestionId: extra.solvedByQuestionId } : {}),
        ...(extra?.solvedTimestamps !== undefined ? { solvedTimestamps: extra.solvedTimestamps } : {}),
        ...(extra?.revisionCount !== undefined ? { revisionCount: extra.revisionCount } : {}),
        updatedAt: Date.now(),
      },
      { merge: true },
    );
  } catch {
    // Non-fatal
  }
}

export interface PracticeStatBucket {
  attempted: number;
  correct: number;
  accuracy: number;
  updatedAt: number;
}

export interface PracticeAttemptEntry {
  attempted: number;
  correct: number;
  subjectKey: string;
  topicKey: string;
  updatedAt: number;
}

export interface PracticeProgressData {
  subjects: Record<string, PracticeStatBucket>;
  topics: Record<string, Record<string, PracticeStatBucket>>;
  quizAttempts: Record<string, PracticeAttemptEntry>;
  pqbSubjects: Record<string, PracticeStatBucket>;
  pqbTopics: Record<string, Record<string, PracticeStatBucket>>;
  updatedAt: number;
}

export function createEmptyPracticeProgress(): PracticeProgressData {
  return {
    subjects: {},
    topics: {},
    quizAttempts: {},
    pqbSubjects: {},
    pqbTopics: {},
    updatedAt: 0,
  };
}

function normalizeBucket(raw: unknown): PracticeStatBucket | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const attempted = Math.max(0, Math.floor(Number(r.attempted || 0)));
  const correct = Math.max(0, Math.min(attempted, Math.floor(Number(r.correct || 0))));
  return {
    attempted,
    correct,
    accuracy: attempted > 0 ? Math.round((correct / attempted) * 100) : 0,
    updatedAt: Number(r.updatedAt || 0),
  };
}

export function recomputePracticeAggregates(data: PracticeProgressData): PracticeProgressData {
  const subjects: Record<string, PracticeStatBucket> = {};
  const topics: Record<string, Record<string, PracticeStatBucket>> = {};

  for (const [sk, b] of Object.entries(data.pqbSubjects || {})) {
    const nb = normalizeBucket(b);
    if (nb && nb.attempted > 0) subjects[sk] = { ...nb };
  }
  for (const [sk, tMap] of Object.entries(data.pqbTopics || {})) {
    for (const [tk, b] of Object.entries(tMap || {})) {
      const nb = normalizeBucket(b);
      if (!nb || nb.attempted <= 0) continue;
      if (!topics[sk]) topics[sk] = {};
      topics[sk][tk] = { ...nb };
    }
  }

  for (const entry of Object.values(data.quizAttempts || {})) {
    if (!entry || !entry.subjectKey || entry.attempted <= 0) continue;
    const sk = entry.subjectKey;
    const tk = entry.topicKey || 'Mixed';
    const att = Math.max(0, Math.floor(entry.attempted));
    const cor = Math.max(0, Math.min(att, Math.floor(entry.correct)));
    const prevS = subjects[sk] || { attempted: 0, correct: 0, accuracy: 0, updatedAt: 0 };
    const nextSAtt = prevS.attempted + att;
    const nextSCor = prevS.correct + cor;
    subjects[sk] = {
      attempted: nextSAtt,
      correct: nextSCor,
      accuracy: nextSAtt > 0 ? Math.round((nextSCor / nextSAtt) * 100) : 0,
      updatedAt: Math.max(prevS.updatedAt, entry.updatedAt || 0),
    };

    if (!topics[sk]) topics[sk] = {};
    const prevT = topics[sk][tk] || { attempted: 0, correct: 0, accuracy: 0, updatedAt: 0 };
    const nextTAtt = prevT.attempted + att;
    const nextTCor = prevT.correct + cor;
    topics[sk][tk] = {
      attempted: nextTAtt,
      correct: nextTCor,
      accuracy: nextTAtt > 0 ? Math.round((nextTCor / nextTAtt) * 100) : 0,
      updatedAt: Math.max(prevT.updatedAt, entry.updatedAt || 0),
    };
  }

  return {
    subjects,
    topics,
    quizAttempts: { ...(data.quizAttempts || {}) },
    pqbSubjects: { ...(data.pqbSubjects || {}) },
    pqbTopics: { ...(data.pqbTopics || {}) },
    updatedAt: data.updatedAt || Date.now(),
  };
}

export async function fetchPracticeProgress(userId: string): Promise<PracticeProgressData> {
  if (!userId) return createEmptyPracticeProgress();
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'progress', 'practice'));
    if (!snap.exists()) return createEmptyPracticeProgress();
    const raw = snap.data() as Record<string, unknown>;
    const quizAttempts: Record<string, PracticeAttemptEntry> = {};
    if (raw.quizAttempts && typeof raw.quizAttempts === 'object') {
      for (const [id, v] of Object.entries(raw.quizAttempts as Record<string, unknown>)) {
        if (!v || typeof v !== 'object') continue;
        const r = v as Record<string, unknown>;
        const attempted = Math.max(0, Math.floor(Number(r.attempted || 0)));
        const correct = Math.max(0, Math.min(attempted, Math.floor(Number(r.correct || 0))));
        if (attempted <= 0 || !r.subjectKey) continue;
        quizAttempts[id] = {
          attempted,
          correct,
          subjectKey: String(r.subjectKey),
          topicKey: String(r.topicKey || 'Mixed'),
          updatedAt: Number(r.updatedAt || 0),
        };
      }
    }
    const pqbSubjects: Record<string, PracticeStatBucket> = {};
    if (raw.pqbSubjects && typeof raw.pqbSubjects === 'object') {
      for (const [sk, v] of Object.entries(raw.pqbSubjects as Record<string, unknown>)) {
        const nb = normalizeBucket(v);
        if (nb && nb.attempted > 0) pqbSubjects[sk] = nb;
      }
    }
    const pqbTopics: Record<string, Record<string, PracticeStatBucket>> = {};
    if (raw.pqbTopics && typeof raw.pqbTopics === 'object') {
      for (const [sk, tMap] of Object.entries(raw.pqbTopics as Record<string, unknown>)) {
        if (!tMap || typeof tMap !== 'object') continue;
        for (const [tk, v] of Object.entries(tMap as Record<string, unknown>)) {
          const nb = normalizeBucket(v);
          if (!nb || nb.attempted <= 0) continue;
          if (!pqbTopics[sk]) pqbTopics[sk] = {};
          pqbTopics[sk][tk] = nb;
        }
      }
    }
    return recomputePracticeAggregates({
      subjects: {},
      topics: {},
      quizAttempts,
      pqbSubjects,
      pqbTopics,
      updatedAt: Number(raw.updatedAt || 0),
    });
  } catch {
    return createEmptyPracticeProgress();
  }
}

export async function savePracticeProgressToFirestore(
  userId: string,
  data: PracticeProgressData,
): Promise<void> {
  if (!userId) return;
  try {
    const clean = recomputePracticeAggregates({
      ...data,
      updatedAt: Date.now(),
    });
    await setDoc(doc(db, 'users', userId, 'progress', 'practice'), clean);
  } catch {
    // Non-fatal
  }
}
