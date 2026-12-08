import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { QUIZ, PQB } from '../data';
import type { PqbItem, QuizItem } from '../data/practice';
import { computeWeakAreas, type QuizState } from '../screens/practice/logic/quiz';
import { getS, setS } from '../store';
import type { ActiveQuizResume, DirectQuestionSeed } from '../store/slices/practice';
import safeStorage from './safeStorage';
import {
  convertSeriesQuestionsToQuizItems,
  createEmptyPracticeProgress,
  recomputePracticeAggregates,
  stripQuestionPrefix,
  type PqbSolvedRecord,
  type PracticeProgressData,
  type QuestionBankItem,
  type TestSeriesItem,
} from './quiz';
import type { BackendQuizQuestion, MainsEvaluateResponse } from './api';
import type { MainsEvaluationRecord, QuizAttemptRecord } from './sync';

export { computeWeakAreas };

export const ACTIVE_QUIZ_STORAGE_KEY = 'prepAssistActiveQuiz';
export const MAX_PRACTICE_FILE_BYTES = 100 * 1024 * 1024;
export const PDF_QUIZ_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type LivePqbItem = PqbItem & {
  id?: string;
  subject?: string;
};

export interface ActiveQuizMeta {
  attemptId?: string;
  subjectKey?: string;
  topicKey?: string;
  source?: 'ai' | 'series' | 'note' | 'qbank' | 'syllabus' | string;
  testSeriesId?: string;
  title?: string;
  fromConvert?: boolean;
}

const QB_SUBJECT_ALIASES: Record<string, readonly string[]> = {
  polity: ['polity', 'constitution', 'governance', 'parliament', 'fundamental rights'],
  history: ['history', 'ancient', 'medieval', 'modern', 'art & culture', 'art and culture'],
  geo: ['geo', 'geography', 'monsoon', 'climate', 'mapping'],
  eco: ['eco', 'economy', 'economics', 'fiscal', 'monetary', 'banking'],
  env: ['env', 'environment', 'ecology', 'biodiversity', 'climate change'],
  snt: ['snt', 'science', 'science & tech', 'science and tech', 'technology', 'space', 'biotech'],
  ir: ['ir', 'current affairs', 'international', 'bilateral', 'current'],
  ethics: ['ethics', 'csat', 'aptitude', 'comprehension', 'reasoning'],
};

export function matchesQbSubject(raw: string | undefined, subjKey: string, subjName: string): boolean {
  const txt = (raw || '').trim().toLowerCase();
  if (!txt) return false;
  if (txt === subjKey.toLowerCase() || txt.includes(subjName.toLowerCase())) return true;
  const aliases = QB_SUBJECT_ALIASES[subjKey] || [];
  return aliases.some(a => txt === a || txt.includes(a));
}

const SUBJ_NAMES: Record<string, string> = {
  polity: 'Polity',
  history: 'History',
  geo: 'Geography',
  eco: 'Economy',
  env: 'Environment',
  snt: 'Science & Tech',
  ir: 'Current Affairs',
  ethics: 'CSAT',
};

export function resolveQbSubjectKey(raw?: string): string | null {
  if (!raw) return null;
  for (const [k, name] of Object.entries(SUBJ_NAMES)) {
    if (matchesQbSubject(raw, k, name)) return k;
  }
  return null;
}

export interface EngineConfig {
  subjects: string[];
  difficulty: string;
  numQuestions: number;
  source: string;
  language?: 'English' | 'Hindi';
}

export interface MainsPageAttachment {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
  base64?: string;
}

let activeQuizQuestions: QuizItem[] | null = null;
let activeQuizMeta: ActiveQuizMeta | null = null;

let engineConfig: EngineConfig = {
  subjects: ['Polity', 'Economy'],
  difficulty: 'UPSC level',
  numQuestions: 10,
  source: 'Mixed',
  language: 'English',
};

let livePqbItems: LivePqbItem[] = [];
let livePqbCursor: QueryDocumentSnapshot<DocumentData> | null = null;
let livePqbExhausted = false;
let livePqbTotalCount: number | null = null;
let livePqbSolvedByQuestionId: Record<string, PqbSolvedRecord> = {};
let livePqbSolvedTimestamps: Record<string, number> = {};
let livePracticeProgress: PracticeProgressData = createEmptyPracticeProgress();

let mainsPageFiles: MainsPageAttachment[] = [];
let tqPickedFile: { uri: string; name: string; size: number } | null = null;
let recentLiveQuizzes: QuizAttemptRecord[] = [];
let tqProgressState: { pct: number; status: string } = { pct: 0, status: '' };
const tqProgressListeners = new Set<() => void>();

export function computePdfCacheKey(fileName: string, fileSize: number, language: 'English' | 'Hindi'): string {
  return `pdf_quiz_extract_${fileName || 'doc'}_${fileSize || 0}_${language}`;
}

export function setTqProgress(pct: number, status: string): void {
  tqProgressState = { pct: Math.max(0, Math.min(100, Math.round(pct))), status };
  tqProgressListeners.forEach(fn => fn());
}

export function getTqProgress(): { pct: number; status: string } {
  return tqProgressState;
}

export function subscribeTqProgress(listener: () => void): () => void {
  tqProgressListeners.add(listener);
  return () => tqProgressListeners.delete(listener);
}

export function mapDirectQuestionToQuizItem(direct: DirectQuestionSeed): QuizItem {
  const opts =
    Array.isArray(direct.options) && direct.options.length > 0
      ? direct.options
      : [
          direct.optionA || 'Option A',
          direct.optionB || 'Option B',
          direct.optionC || 'Option C',
          direct.optionD || 'Option D',
        ];
  let correctIdx = typeof direct.correctIndex === 'number' ? direct.correctIndex : 0;
  if (typeof direct.correctAnswer === 'string') {
    const c = direct.correctAnswer.trim().toUpperCase();
    if (c === 'B') correctIdx = 1;
    else if (c === 'C') correctIdx = 2;
    else if (c === 'D') correctIdx = 3;
    else if (c === 'A') correctIdx = 0;
  }
  return {
    sub: direct.sub || direct.topic || 'UPSC Syllabus Drill',
    topic: direct.topic || 'Syllabus Quiz Drill',
    pyq: direct.pyq || 'UPSC Pattern',
    q: stripQuestionPrefix(direct.questionText || direct.question || ''),
    st: Array.isArray(direct.st) ? direct.st : [],
    ask: direct.ask || '',
    o: opts,
    a: Math.max(0, Math.min(3, correctIdx)),
    ex: direct.explanation || 'Detailed UPSC explanation.',
    path: [direct.sub || 'UPSC', direct.topic || 'Syllabus'],
  };
}

export function setActiveQuizQuestions(items: QuizItem[] | null, meta?: ActiveQuizMeta): void {
  activeQuizQuestions = items && items.length > 0 ? items : null;
  if (items && items.length > 0) {
    activeQuizMeta = {
      ...(meta || {}),
      attemptId: meta?.attemptId || `quiz_${Date.now().toString(36)}`,
    };
  } else {
    activeQuizMeta = null;
  }
}

export function getActiveQuizQuestions(): readonly QuizItem[] {
  if (activeQuizQuestions && activeQuizQuestions.length > 0) return activeQuizQuestions;
  const direct = getS().quizDirectQuestion;
  if (direct) return [mapDirectQuestionToQuizItem(direct)];
  return QUIZ;
}

export function getActiveQuizMeta(): ActiveQuizMeta | null {
  if (activeQuizMeta) return activeQuizMeta;
  const direct = getS().quizDirectQuestion;
  if (direct) return { source: 'syllabus', title: direct.topic || 'Syllabus Drill' };
  return null;
}

export function clearActiveQuizQuestions(): void {
  activeQuizQuestions = null;
  activeQuizMeta = null;
}

export async function saveActiveQuizSession(
  quizState: QuizState,
  items: readonly QuizItem[],
  meta: ActiveQuizMeta | null,
): Promise<void> {
  if (!items || items.length === 0 || quizState.done) return;
  const answers = items.map((_, idx) => (quizState.sel[idx] !== undefined ? quizState.sel[idx] : null));
  const payload: ActiveQuizResume = {
    id: meta?.testSeriesId || `active_${quizState.t0}`,
    attemptId: meta?.attemptId || `quiz_${quizState.t0}`,
    ...(meta?.subjectKey ? { subjectKey: meta.subjectKey } : {}),
    ...(meta?.topicKey ? { topicKey: meta.topicKey } : {}),
    topic: meta?.title || items[0]?.topic || 'Prelims Quiz',
    source: meta?.source || (meta?.testSeriesId ? 'series' : 'topic'),
    ...(meta?.testSeriesId ? { testSeriesId: meta.testSeriesId } : {}),
    ...(meta?.fromConvert ? { fromConvert: true } : {}),
    questions: items.map(q => ({ ...q })),
    answers,
    currentIndex: quizState.i,
    score: items.filter((q, idx) => quizState.sel[idx] !== undefined && quizState.sel[idx] === q.a).length,
    durationSec: Math.max(0, Math.round((Date.now() - quizState.t0) / 1000)),
    timestamp: Date.now(),
  };
  setS(s => ({
    activeQuizResume: payload,
    ...(payload.source === 'series' && payload.testSeriesId
      ? { seriesPaused: { ...s.seriesPaused, [payload.testSeriesId]: payload } }
      : {}),
  }));
  try {
    await safeStorage.setItem(ACTIVE_QUIZ_STORAGE_KEY, JSON.stringify(payload));
    if (payload.source === 'series' && payload.testSeriesId) {
      await safeStorage.setItem('prepAssistSeriesPaused', JSON.stringify(getS().seriesPaused));
    }
  } catch {
    // Non-fatal
  }
}

export async function loadActiveQuizSession(): Promise<ActiveQuizResume | null> {
  try {
    const pausedRaw = await safeStorage.getItem('prepAssistSeriesPaused').catch(() => null);
    let pausedMap: Record<string, ActiveQuizResume> = {};
    if (pausedRaw) {
      const parsedMap = JSON.parse(pausedRaw) as Record<string, ActiveQuizResume>;
      if (parsedMap && typeof parsedMap === 'object') pausedMap = parsedMap;
    }
    const raw = await safeStorage.getItem(ACTIVE_QUIZ_STORAGE_KEY);
    if (!raw) {
      setS({ activeQuizResume: null, seriesPaused: pausedMap });
      return null;
    }
    const parsed = JSON.parse(raw) as ActiveQuizResume;
    if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      setS({ activeQuizResume: null, seriesPaused: pausedMap });
      return null;
    }
    if (parsed.source === 'series' && parsed.testSeriesId && !pausedMap[parsed.testSeriesId]) {
      pausedMap[parsed.testSeriesId] = parsed;
    }
    setS({ activeQuizResume: parsed, seriesPaused: pausedMap });
    return parsed;
  } catch {
    return null;
  }
}

export async function dismissActiveQuizBanner(): Promise<void> {
  setS({ activeQuizResume: null });
  try {
    await safeStorage.removeItem(ACTIVE_QUIZ_STORAGE_KEY);
  } catch {
    // Non-fatal
  }
}

export async function clearSeriesPausedSession(seriesId: string): Promise<void> {
  if (!seriesId) return;
  const next = { ...getS().seriesPaused };
  delete next[seriesId];
  setS(s => ({
    seriesPaused: next,
    ...(s.activeQuizResume?.testSeriesId === seriesId ? { activeQuizResume: null } : {}),
  }));
  try {
    await safeStorage.setItem('prepAssistSeriesPaused', JSON.stringify(next));
    if (getS().activeQuizResume === null) {
      await safeStorage.removeItem(ACTIVE_QUIZ_STORAGE_KEY);
    }
  } catch {
    // Non-fatal
  }
}

export async function clearActiveQuizSession(): Promise<void> {
  setS({ activeQuizResume: null });
  try {
    await safeStorage.removeItem(ACTIVE_QUIZ_STORAGE_KEY);
  } catch {
    // Non-fatal
  }
}

export function appendRecentLiveQuiz(quiz: QuizAttemptRecord): void {
  recentLiveQuizzes = [quiz, ...recentLiveQuizzes.filter(q => q.id !== quiz.id)];
}

export function getRecentLiveQuizzes(): QuizAttemptRecord[] {
  return recentLiveQuizzes;
}

export function setEngineConfig(patch: Partial<EngineConfig>): void {
  engineConfig = { ...engineConfig, ...patch };
}

export function getEngineConfig(): EngineConfig {
  return engineConfig;
}

export function convertQuestionBankToPqb(items: QuestionBankItem[]): LivePqbItem[] {
  return items.map((q, idx) => ({
    id: q.id,
    subject: q.subject || 'General Studies',
    sub: q.subject || 'General Studies',
    q: q.question,
    o: q.options.length >= 4 ? q.options : [q.options[0] || 'A', q.options[1] || 'B', q.options[2] || 'C', q.options[3] || 'D'],
    a: q.correctIndex,
    ex: q.explanation,
    topic: q.topic || 'UPSC Prelims',
    subj: q.subject || 'General Studies',
    pyq: q.pyq || `Q${idx + 1}`,
    st: [],
    ask: '',
  }));
}

export function setActivePqbBank(items: QuestionBankItem[], cursor: QueryDocumentSnapshot<DocumentData> | null, append = false): void {
  const converted = convertQuestionBankToPqb(items);
  if (append) {
    const seen = new Set(livePqbItems.map(x => x.id).filter(Boolean));
    livePqbItems = [...livePqbItems, ...converted.filter(c => !c.id || !seen.has(c.id))];
  } else {
    livePqbItems = converted;
  }
  livePqbCursor = cursor;
  livePqbExhausted = items.length === 0 || !cursor;
}

export function prependLivePqbQuestion(item: QuestionBankItem): void {
  const converted = convertQuestionBankToPqb([item])[0];
  if (!converted) return;
  livePqbItems = [converted, ...livePqbItems.filter(x => x.id !== converted.id)];
}

export function clearActivePqbBank(): void {
  livePqbItems = [];
  livePqbCursor = null;
  livePqbExhausted = false;
}

export function getActivePqbBank(): readonly LivePqbItem[] {
  return livePqbItems.length > 0 ? livePqbItems : PQB;
}

export function getLivePqbCursor(): QueryDocumentSnapshot<DocumentData> | null {
  return livePqbCursor;
}

export function isLivePqbExhausted(): boolean {
  return livePqbExhausted;
}

export function isUsingLivePqb(): boolean {
  return livePqbItems.length > 0;
}

export function setLivePqbTotalCount(count: number | null): void {
  livePqbTotalCount = count;
}

export function getLivePqbTotalCount(): number | null {
  return livePqbTotalCount;
}

export function setLivePqbProgress(data: {
  solvedByQuestionId?: Record<string, PqbSolvedRecord>;
  solvedTimestamps?: Record<string, number>;
}): void {
  livePqbSolvedByQuestionId = { ...(data.solvedByQuestionId || {}) };
  livePqbSolvedTimestamps = { ...(data.solvedTimestamps || {}) };
}

export function recordLivePqbAttempt(questionId: string, record: PqbSolvedRecord): void {
  if (!questionId) return;
  livePqbSolvedByQuestionId = {
    ...livePqbSolvedByQuestionId,
    [questionId]: record,
  };
  livePqbSolvedTimestamps = {
    ...livePqbSolvedTimestamps,
    [questionId]: record.attemptedAt,
  };
}

export function clearLivePqbProgress(): void {
  livePqbSolvedByQuestionId = {};
  livePqbSolvedTimestamps = {};
}

export function setLivePracticeProgress(data: PracticeProgressData | null | undefined): void {
  livePracticeProgress = data ? recomputePracticeAggregates(data) : createEmptyPracticeProgress();
}

export function getLivePracticeProgress(): PracticeProgressData {
  return livePracticeProgress;
}

export function clearLivePracticeProgress(): void {
  livePracticeProgress = createEmptyPracticeProgress();
}

export function applyQuizPracticeProgress(entry: {
  attemptId: string;
  subjectKey: string;
  topicKey: string;
  attempted: number;
  correct: number;
}): PracticeProgressData {
  if (!entry.attemptId || entry.attempted <= 0 || !entry.subjectKey) return livePracticeProgress;
  const now = Date.now();
  const next = recomputePracticeAggregates({
    ...livePracticeProgress,
    quizAttempts: {
      ...livePracticeProgress.quizAttempts,
      [entry.attemptId]: {
        attempted: Math.max(0, Math.floor(entry.attempted)),
        correct: Math.max(0, Math.min(entry.attempted, Math.floor(entry.correct))),
        subjectKey: entry.subjectKey,
        topicKey: entry.topicKey || 'Mixed',
        updatedAt: now,
      },
    },
    updatedAt: now,
  });
  livePracticeProgress = next;
  return next;
}

export function applyPqbPracticeProgress(entry: {
  subjectKey: string;
  topicKey: string;
  correct: boolean;
}): PracticeProgressData {
  if (!entry.subjectKey) return livePracticeProgress;
  const now = Date.now();
  const sk = entry.subjectKey;
  const tk = entry.topicKey || 'Mixed';
  const prevS = livePracticeProgress.pqbSubjects[sk] || { attempted: 0, correct: 0, accuracy: 0, updatedAt: 0 };
  const sAtt = prevS.attempted + 1;
  const sCor = prevS.correct + (entry.correct ? 1 : 0);
  const prevT = livePracticeProgress.pqbTopics[sk]?.[tk] || { attempted: 0, correct: 0, accuracy: 0, updatedAt: 0 };
  const tAtt = prevT.attempted + 1;
  const tCor = prevT.correct + (entry.correct ? 1 : 0);

  const next = recomputePracticeAggregates({
    ...livePracticeProgress,
    pqbSubjects: {
      ...livePracticeProgress.pqbSubjects,
      [sk]: {
        attempted: sAtt,
        correct: sCor,
        accuracy: Math.round((sCor / sAtt) * 100),
        updatedAt: now,
      },
    },
    pqbTopics: {
      ...livePracticeProgress.pqbTopics,
      [sk]: {
        ...(livePracticeProgress.pqbTopics[sk] || {}),
        [tk]: {
          attempted: tAtt,
          correct: tCor,
          accuracy: Math.round((tCor / tAtt) * 100),
          updatedAt: now,
        },
      },
    },
    updatedAt: now,
  });
  livePracticeProgress = next;
  return next;
}

export function getLivePqbProgress(): {
  solvedByQuestionId: Record<string, PqbSolvedRecord>;
  solvedTimestamps: Record<string, number>;
} {
  return {
    solvedByQuestionId: livePqbSolvedByQuestionId,
    solvedTimestamps: livePqbSolvedTimestamps,
  };
}

export function getLivePqbSolvedIds(): Set<string> {
  return new Set(Object.keys(livePqbSolvedByQuestionId));
}

export function addMainsPageFile(file: MainsPageAttachment): void {
  if (mainsPageFiles.length < 4) {
    mainsPageFiles = [...mainsPageFiles, file];
  }
}

export function removeLastMainsPageFile(): void {
  mainsPageFiles = mainsPageFiles.slice(0, -1);
}

export function removeMainsPageFileAt(index?: number): void {
  if (index === undefined || Number.isNaN(index) || index < 0 || index >= mainsPageFiles.length) {
    mainsPageFiles = mainsPageFiles.slice(0, -1);
    return;
  }
  mainsPageFiles = mainsPageFiles.filter((_, i) => i !== index);
}

export function getMainsPageFiles(): MainsPageAttachment[] {
  return mainsPageFiles;
}

export function clearMainsPageFiles(): void {
  mainsPageFiles = [];
}

export function setTqPickedFile(file: { uri: string; name: string; size: number } | null): void {
  tqPickedFile = file;
}

export function getTqPickedFile(): { uri: string; name: string; size: number } | null {
  return tqPickedFile;
}

export function mapEvaluateResponseToRecord(
  res: MainsEvaluateResponse,
  options: { question: string; paper: string; maxScore: number; imageUri?: string; wordCount?: number },
): MainsEvaluationRecord {
  const numScore = Number(res.totalScore ?? res.score ?? 8.5);
  const rubric = res.rubricScores || {};
  const fbList: string[] = [];
  if (res.detailedFeedback) {
    for (const [k, v] of Object.entries(res.detailedFeedback)) {
      if (v) fbList.push(`${k}: ${v}`);
    }
  }
  const strengths = Array.isArray(res.strengths) && res.strengths.length > 0
    ? res.strengths
    : ['Clear attempt addressing the core directive of the prompt.'];
  const improvementPlan =
    Array.isArray(res.improvementPlan) && res.improvementPlan.length > 0
      ? res.improvementPlan
      : Array.isArray(res.weaknesses) && res.weaknesses.length > 0
        ? res.weaknesses
        : ['Add Constitutional articles, committee recommendations, and recent Supreme Court precedents.'];

  const modelParts = [
    res.modelAnswer || '',
    res.rewrittenIntro ? `**Rewritten Introduction:**\n${res.rewrittenIntro}` : '',
    res.rewrittenConclusion ? `**Rewritten Conclusion:**\n${res.rewrittenConclusion}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    id: `eval_${Date.now().toString(36)}`,
    question: options.question,
    paper: options.paper,
    score: Number.isFinite(numScore) ? numScore : 8.5,
    maxScore: options.maxScore,
    ...(options.imageUri ? { imageUri: options.imageUri } : {}),
    ...(typeof options.wordCount === 'number' && Number.isFinite(options.wordCount) ? { wordCount: options.wordCount } : {}),
    examinerRemark: res.examinerRemark || fbList[0] || 'Solid structure — deepen analytical examples.',
    rubricScores: {
      structure: Number(rubric.structure ?? 7),
      content: Number(rubric.content ?? 6.5),
      relevance: Number(rubric.relevance ?? 8),
      presentation: Number(rubric.presentation ?? 7),
      valueAddition: Number(rubric.valueAddition ?? 6.5),
    },
    feedback: fbList,
    strengths,
    improvementPlan,
    modelAnswerHint: modelParts,
    createdAt: Date.now(),
  };
}

export function mapBackendQuizToStore(raw: BackendQuizQuestion[], fallbackTopic: string): QuizItem[] {
  const mapped = convertSeriesQuestionsToQuizItems(raw);
  return mapped.map(item => ({
    ...item,
    topic: item.topic === 'UPSC Prelims' && fallbackTopic ? fallbackTopic : item.topic,
  }));
}

export function testSeriesToLibEntry(ts: TestSeriesItem) {
  return {
    t: ts.title,
    q: ts.totalQuestions,
    best: ts.bestScore ?? 0,
    att: ts.attemptsCount ?? 1,
    d: ts.lastAttemptedAt ? 'Synced' : 'Recent',
    lang: ts.language,
  };
}
