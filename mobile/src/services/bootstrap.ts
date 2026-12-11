import { AppState } from 'react-native';

type InteractionManagerLike = {
  runAfterInteractions?: (task: () => void) => { cancel?: () => void };
};

function getInteractionManager(): InteractionManagerLike | undefined {
  try {
    return (require('react-native') as { InteractionManager?: InteractionManagerLike }).InteractionManager;
  } catch {
    return undefined;
  }
}
import AsyncStorage from '@react-native-async-storage/async-storage';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, onSnapshot, query, setDoc, where } from 'firebase/firestore';
import { auth, db } from './firebase';
import { hasNativeModule } from './nativeAvailability';
import safeStorage from './safeStorage';
import { cacheManager } from './cacheManager';
import { getS, setS, useStore } from '../store';
import { closeSheet, go, setPlanTheme, toast } from '../navigation/nav';
import type { Me, Payment } from '../store/slices/account';
import { FOLDERS as CORE_FOLDERS } from '../data/tracker';
import {
  subscribeCloudNotes,
  mapCloudNotesToStore,
  type CloudNote,
} from './cloud_notes';
import {
  computeStreakFromDailyStats,
  fetchCreditUsageLedger,
  fetchCurrentAffairsFromFirestore,
  fetchLiveReelsFromFirestore,
  fetchMainsQuestionsFromFirestore,
  fetchMentorChatHistory,
  fetchUserEvaluations,
  fetchUserMindmaps,
  fetchUserPayments,
  fetchUserQuizzes,
  fetchUserXrayScans,
  fetchWeeklyStudyData,
  incrementStudyMinute,
  mapMindmapToStoreItem,
  saveUserStreak,
  subscribeUserArticles,
  type LiveReelMeta,
  type LiveReelRecord,
  type MainsEvaluationRecord,
  type QuizAttemptRecord,
  type SavedArticleRecord,
  type UserMindmapRecord,
} from './sync';
import {
  fetchPracticeProgress,
  fetchQuestionBankProgress,
  formatTestSeriesDate,
  mapTestSeriesDocs,
  saveTestSeriesSummaryStats,
  type TestSeriesItem,
} from './quiz';
import {
  clearActiveQuizQuestions,
  clearLivePqbProgress,
  clearLivePracticeProgress,
  clearMainsPageFiles,
  setLivePqbProgress,
  setLivePracticeProgress,
  setTqPickedFile,
} from './quizHelpers';
import { fetchNotesSystem, type AdminNoteItem } from './notes-system';
import { fetchFlashcards, mapFlashcardsToDeck } from './flashcards';
import {
  normalizeKeyword,
  subscribeUserKeywordAttendance,
  UPSC_SYLLABUS_CONCEPTS,
  type UserKeywordAttendance,
} from './keywords';
import { fetchCustomKnowledge } from './rag_history';
import {
  registerPushNotifications,
  scheduleStudyReminders,
  subscribeForegroundMessages,
} from './pushNotifications';
import * as shareIntentMod from './shareIntent';
import {
  checkForegroundShareIntent,
  getInitialShareIntent,
  handleIncomingSharePayload as handleShareIntentPayload,
  resumeDeferredShare,
  subscribeToShareIntent,
  type SharePayload,
} from './shareIntent';
import * as singularMod from './singular';
import { initSingular, setSingularCustomUserId, setSingularUserDetails, unsetSingularCustomUserId } from './singular';
import { initializeStoreKit, setupIAPListeners } from './iap';
import { sendPaymentReceiptEmailAPI } from './api';
import { getMarkdownContent } from './normalize-content';
import type { CourseProgressRecord } from './studyHelpers';
import type { ArticlesItem } from '../data/current';
import { FLASH, REELS, type FlashItem, type ReelsItem } from '../data/home';
import type { AnswerbankItem } from '../data/practice';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, setSessionUid } from './session';
import type { Plan } from '../theme/tokens';

// In-memory runtime caches accessed by live action handlers (keeps store slice types clean & fast)
let rawCloudNotesCache: Record<string, CloudNote> = {};
let mindmapsCache: Record<string, UserMindmapRecord> = {};
let testSeriesCache: TestSeriesItem[] = [];
let evaluationsCache: MainsEvaluationRecord[] = [];
let activeEvaluation: MainsEvaluationRecord | null = null;
let notesSystemCache: AdminNoteItem[] = [];
let liveFlashDeckCache: FlashItem[] = [];
let savedArticlesRawCache: SavedArticleRecord[] = [];
let customCoursesCache: Array<{ id: string; title: string; subtitle?: string; url?: string; subject?: string; paper?: string; category?: string; progress?: number }> = [];
let liveCourseProgressCache: Record<string, CourseProgressRecord> = {};
let liveReelsCache: ReelsItem[] = [];
let liveReelMetaCache: Record<string, LiveReelMeta> = {};
let liveCurrentAffairsByDate: Record<string, ArticlesItem[]> = {};
let liveLatestArticlesCache: ArticlesItem[] = [];
let liveWeeklyStudyCache: Array<{ dateStr: string; studyMinutes: number }> = [];
let liveStreakDaysCache: number | null = null;
let liveStreakLastDateCache: string | null = null;
let liveQuizzesCache: QuizAttemptRecord[] = [];
let liveMainsQuestionsCache: AnswerbankItem[] = [];
let lastSavedProfileJson = '';
const liveHydrationListeners = new Set<() => void>();
const caFetchInFlight = new Set<string>();

const EXTRA_FOLDER_COLORS = ['#6C5DD3', '#0A97B8', '#0E9A8A', '#E8890C', '#3E9A55', '#D6408B'] as const;

const CONCEPT_CATEGORY_TO_SUBJ: Record<string, string> = {
  Polity: 'polity',
  History: 'history',
  'Art & Culture': 'history',
  Society: 'history',
  Geography: 'geo',
  Economy: 'eco',
  Environment: 'env',
  IR: 'ir',
  Science: 'snt',
  Security: 'snt',
  Ethics: 'ethics',
};

const SYLLABUS_SUBJECT_KEYS = ['polity', 'history', 'geo', 'eco', 'env', 'ir', 'snt', 'ethics'] as const;

export type { LiveReelMeta };

interface IndexedConcept {
  keyword: string;
  slug: string;
  subjKey: string;
}

let cachedConceptBySlug: Map<string, string> | null = null;
let cachedIndexedSyllabusConcepts: readonly IndexedConcept[] | null = null;

function ensureSyllabusIndexes(): {
  conceptBySlug: Map<string, string>;
  indexedConcepts: readonly IndexedConcept[];
} {
  if (cachedConceptBySlug && cachedIndexedSyllabusConcepts) {
    return {
      conceptBySlug: cachedConceptBySlug,
      indexedConcepts: cachedIndexedSyllabusConcepts,
    };
  }
  const bySlug = new Map<string, string>();
  const indexed: IndexedConcept[] = [];
  for (let i = 0; i < UPSC_SYLLABUS_CONCEPTS.length; i++) {
    const c = UPSC_SYLLABUS_CONCEPTS[i];
    const slug = normalizeKeyword(c.keyword);
    bySlug.set(slug, c.keyword);
    indexed.push({
      keyword: c.keyword,
      slug,
      subjKey: CONCEPT_CATEGORY_TO_SUBJ[c.category] || 'polity',
    });
  }
  cachedConceptBySlug = bySlug;
  cachedIndexedSyllabusConcepts = indexed;
  return { conceptBySlug: bySlug, indexedConcepts: indexed };
}

const EMPTY_TOTALS_SENTINEL: Record<string, number> = {};
type SylStatsResult = { overallPct: number; bySubject: Record<string, number> };
const sylStatsCache = new WeakMap<Record<string, number>, WeakMap<object, SylStatsResult>>();

export function computeLiveSyllabusStats(
  sylDone: Record<string, number>,
  totalsBySlug?: Record<string, number>,
): SylStatsResult {
  const totalsKey = totalsBySlug ?? EMPTY_TOTALS_SENTINEL;
  let byTotals = sylStatsCache.get(sylDone);
  const hit = byTotals?.get(totalsKey);
  if (hit) return hit;

  const counts: Record<string, { covered: number; total: number }> = {};
  for (const key of SYLLABUS_SUBJECT_KEYS) {
    counts[key] = { covered: 0, total: 0 };
  }

  let totalCovered = 0;
  let totalConcepts = 0;

  const { indexedConcepts } = ensureSyllabusIndexes();
  for (let i = 0; i < indexedConcepts.length; i++) {
    const concept = indexedConcepts[i];
    const subjKey = concept.subjKey;
    if (!counts[subjKey]) counts[subjKey] = { covered: 0, total: 0 };
    const solved = sylDone[concept.keyword] || sylDone[concept.slug] || 0;
    const avail = Math.max(1, totalsBySlug?.[concept.slug] || 1);
    const isCovered = solved / avail >= 0.9;
    counts[subjKey].total += 1;
    totalConcepts += 1;
    if (isCovered) {
      counts[subjKey].covered += 1;
      totalCovered += 1;
    }
  }

  const bySubject: Record<string, number> = {};
  for (const key of SYLLABUS_SUBJECT_KEYS) {
    const entry = counts[key];
    bySubject[key] = entry && entry.total > 0 ? Math.round((entry.covered / entry.total) * 100) : 0;
  }

  const res: SylStatsResult = {
    overallPct: totalConcepts > 0 ? Math.round((totalCovered / totalConcepts) * 100) : 0,
    bySubject,
  };
  if (!byTotals) {
    byTotals = new WeakMap<object, SylStatsResult>();
    sylStatsCache.set(sylDone, byTotals);
  }
  byTotals.set(totalsKey, res);
  return res;
}

function mergeCustomFoldersOntoCore(
  customFolders: unknown,
  customSubjects: unknown,
): readonly (readonly string[])[] {
  const merged: Array<readonly string[]> = CORE_FOLDERS.map(f => [...f]);
  const seenNames = new Set(merged.map(f => (f[0] || '').trim().toLowerCase()));
  const seenKeys = new Set(merged.map(f => (f[2] || '').trim().toLowerCase()));

  const addEntry = (nameRaw: string, colorRaw?: string, keyRaw?: string) => {
    const name = nameRaw.trim();
    if (!name) return;
    const key = (
      keyRaw ||
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') ||
      'custom'
    ).trim();
    const nameLower = name.toLowerCase();
    const keyLower = key.toLowerCase();
    if (seenNames.has(nameLower) || seenKeys.has(keyLower)) return;
    seenNames.add(nameLower);
    seenKeys.add(keyLower);
    const color =
      colorRaw && colorRaw.trim()
        ? colorRaw.trim()
        : EXTRA_FOLDER_COLORS[merged.length % EXTRA_FOLDER_COLORS.length];
    merged.push([name, color, key]);
  };

  if (Array.isArray(customFolders)) {
    for (const item of customFolders) {
      if (Array.isArray(item)) {
        addEntry(
          String(item[0] ?? ''),
          item[1] ? String(item[1]) : undefined,
          item[2] ? String(item[2]) : undefined,
        );
      } else if (typeof item === 'string') {
        addEntry(item);
      } else if (item && typeof item === 'object') {
        const obj = item as { n?: unknown; name?: unknown; c?: unknown; color?: unknown; k?: unknown; key?: unknown };
        addEntry(
          String(obj.n ?? obj.name ?? ''),
          obj.c || obj.color ? String(obj.c ?? obj.color) : undefined,
          obj.k || obj.key ? String(obj.k ?? obj.key) : undefined,
        );
      }
    }
  }

  if (Array.isArray(customSubjects)) {
    for (const subj of customSubjects) {
      if (typeof subj === 'string') {
        addEntry(subj);
      }
    }
  }

  return merged;
}

function setShareProfileResolved(resolved: boolean): void {
  (shareIntentMod as { setProfileCheckResolved?: (v: boolean) => void }).setProfileCheckResolved?.(resolved);
  if (resolved) {
    resumeDeferredShare();
  }
}

const HYDRATION_DEBOUNCE_MS = 135;
let hydrationNotifyScheduled = false;
let hydrationDebounceTimer: ReturnType<typeof setTimeout> | undefined;

function flushLiveHydration(): void {
  hydrationNotifyScheduled = false;
  hydrationDebounceTimer = undefined;
  liveHydrationListeners.forEach(fn => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function notifyLiveHydration(): void {
  const isDeterministicEnv =
    (typeof process !== 'undefined' &&
      (Boolean(process.env?.JEST_WORKER_ID) || process.env?.NODE_ENV === 'test')) ||
    isDemoHarnessMode();
  if (isDeterministicEnv) {
    if (hydrationDebounceTimer) {
      clearTimeout(hydrationDebounceTimer);
      hydrationDebounceTimer = undefined;
    }
    flushLiveHydration();
    return;
  }
  if (hydrationNotifyScheduled) return;
  hydrationNotifyScheduled = true;
  hydrationDebounceTimer = setTimeout(flushLiveHydration, HYDRATION_DEBOUNCE_MS);
}

export function subscribeLiveHydration(listener: () => void): () => void {
  liveHydrationListeners.add(listener);
  return () => {
    liveHydrationListeners.delete(listener);
  };
}

export const getLiveCloudNotesMap = (): Record<string, CloudNote> => rawCloudNotesCache;
export const getLiveMindmapById = (id: string): UserMindmapRecord | undefined => mindmapsCache[id];
export const setLiveMindmap = (record: UserMindmapRecord): void => {
  mindmapsCache[record.id] = record;
};
export const getLiveTestSeriesList = (): TestSeriesItem[] => testSeriesCache;
export const setLiveTestSeriesList = (list: TestSeriesItem[]): void => {
  testSeriesCache = list;
};
export const getLiveEvaluations = (): MainsEvaluationRecord[] => evaluationsCache;
export const getActiveEvaluation = (): MainsEvaluationRecord | null => activeEvaluation;
export const setActiveEvaluation = (ev: MainsEvaluationRecord | null): void => {
  activeEvaluation = ev;
  if (ev && !evaluationsCache.some(x => x.id === ev.id)) {
    evaluationsCache = [ev, ...evaluationsCache];
  }
};
export const getLiveNotesSystem = (): AdminNoteItem[] => notesSystemCache;
export const setLiveNotesSystem = (items: AdminNoteItem[]): void => {
  notesSystemCache = items;
  notifyLiveHydration();
};
export const getLiveFlashDeck = (): FlashItem[] => {
  if (liveFlashDeckCache.length > 0) return liveFlashDeckCache;
  return !isLiveSession() || isDemoHarnessMode() ? [...FLASH] : [];
};
export const setLiveFlashDeck = (cards: Parameters<typeof mapFlashcardsToDeck>[0]): void => {
  const fallback = !isLiveSession() || isDemoHarnessMode() ? FLASH : [];
  liveFlashDeckCache = mapFlashcardsToDeck(cards, fallback);
  notifyLiveHydration();
};
export const getLiveSavedArticles = (): SavedArticleRecord[] => savedArticlesRawCache;
export const getLiveCourses = () => customCoursesCache;
export function getLiveCourseProgress(): Record<string, CourseProgressRecord>;
export function getLiveCourseProgress(courseId: string): CourseProgressRecord | undefined;
export function getLiveCourseProgress(
  courseId?: string,
): Record<string, CourseProgressRecord> | CourseProgressRecord | undefined {
  if (courseId !== undefined) return liveCourseProgressCache[courseId];
  return liveCourseProgressCache;
}
export function updateLiveCourseProgressCache(courseId: string, progress: CourseProgressRecord): void {
  if (!courseId) return;
  liveCourseProgressCache = {
    ...liveCourseProgressCache,
    [courseId]: progress,
  };
  notifyLiveHydration();
}
export const getLiveReels = (): readonly ReelsItem[] => {
  if (liveReelsCache.length > 0) return liveReelsCache;
  return !isLiveSession() || isDemoHarnessMode() ? REELS : [];
};
export const setLiveReels = (reels: LiveReelRecord[]): void => {
  liveReelsCache = reels;
  const nextMeta: Record<string, LiveReelMeta> = {};
  for (const r of reels) {
    if (r.playbackId || r.videoUrl || r.thumbnailUrl || r.courseLink || r.ctaLabel || r.ctaIcon) {
      nextMeta[r.id] = {
        ...(r.playbackId ? { playbackId: r.playbackId } : {}),
        ...(r.videoUrl ? { videoUrl: r.videoUrl } : {}),
        ...(r.thumbnailUrl ? { thumbnailUrl: r.thumbnailUrl } : {}),
        ...(r.courseLink ? { courseLink: r.courseLink } : {}),
        ...(r.ctaLabel ? { ctaLabel: r.ctaLabel } : {}),
        ...(r.ctaIcon ? { ctaIcon: r.ctaIcon } : {}),
      };
    }
  }
  liveReelMetaCache = nextMeta;
  notifyLiveHydration();
};
export const getLiveReelMeta = (id: string): LiveReelMeta | undefined => liveReelMetaCache[id];
export const getLiveWeeklyStudyData = (): Array<{ dateStr: string; studyMinutes: number }> => liveWeeklyStudyCache;
export const getLiveStreakMeta = (): { streakDays: number | null; streakLastDate: string | null } => ({
  streakDays: liveStreakDaysCache,
  streakLastDate: liveStreakLastDateCache,
});

function syncLiveStreakToFirebase(
  uid: string,
  rows: Array<{ dateStr: string; studyMinutes: number }>,
): void {
  if (!uid) return;
  const { streakDays, lastActiveDate } = computeStreakFromDailyStats(rows);
  let effectiveDays = streakDays;
  if (
    streakDays >= 14 &&
    liveStreakDaysCache !== null &&
    liveStreakDaysCache > streakDays &&
    lastActiveDate &&
    liveStreakLastDateCache
  ) {
    if (liveStreakLastDateCache === lastActiveDate) {
      effectiveDays = liveStreakDaysCache;
    } else {
      const prev = new Date(`${lastActiveDate}T00:00:00`);
      prev.setDate(prev.getDate() - 1);
      const yest =
        prev.getFullYear() +
        '-' +
        String(prev.getMonth() + 1).padStart(2, '0') +
        '-' +
        String(prev.getDate()).padStart(2, '0');
      if (liveStreakLastDateCache === yest) {
        effectiveDays = liveStreakDaysCache + 1;
      }
    }
  }
  if (liveStreakDaysCache !== effectiveDays || liveStreakLastDateCache !== lastActiveDate) {
    liveStreakDaysCache = effectiveDays;
    liveStreakLastDateCache = lastActiveDate;
    saveUserStreak(uid, effectiveDays, lastActiveDate).catch(() => {});
  }
}
export const getLiveQuizzesList = (): QuizAttemptRecord[] => liveQuizzesCache;
export const getLiveMainsQuestions = (): AnswerbankItem[] => liveMainsQuestionsCache;
export const setLiveMainsQuestions = (items: AnswerbankItem[]): void => {
  liveMainsQuestionsCache = items;
};

export function getLiveCurrentAffairs(dateIso?: string): ArticlesItem[] {
  if (dateIso) {
    return Object.prototype.hasOwnProperty.call(liveCurrentAffairsByDate, dateIso)
      ? liveCurrentAffairsByDate[dateIso]
      : [];
  }
  return liveLatestArticlesCache;
}

export function setLiveCurrentAffairs(items: ArticlesItem[], dateIso?: string): void {
  if (dateIso) {
    liveCurrentAffairsByDate = { ...liveCurrentAffairsByDate, [dateIso]: items };
  } else {
    liveLatestArticlesCache = items;
  }
  notifyLiveHydration();
}

export function findLiveArticleById(id: string): ArticlesItem | undefined {
  for (const list of Object.values(liveCurrentAffairsByDate)) {
    const found = list.find(a => a.id === id);
    if (found) return found;
  }
  return liveLatestArticlesCache.find(a => a.id === id);
}

export async function ensureCurrentAffairsForDate(dateIso: string): Promise<ArticlesItem[]> {
  if (!dateIso || Object.prototype.hasOwnProperty.call(liveCurrentAffairsByDate, dateIso) || caFetchInFlight.has(dateIso)) {
    return liveCurrentAffairsByDate[dateIso] || [];
  }
  caFetchInFlight.add(dateIso);
  try {
    const items = await fetchCurrentAffairsFromFirestore(dateIso);
    liveCurrentAffairsByDate[dateIso] = items;
    notifyLiveHydration();
    return items;
  } finally {
    caFetchInFlight.delete(dateIso);
  }
}

let userUnsubs: Array<() => void> = [];
let globalUnsubs: Array<() => void> = [];
let studyInterval: ReturnType<typeof setInterval> | undefined;
let safetyTimer: ReturnType<typeof setTimeout> | undefined;
let started = false;
let lastBootstrappedUid: string | null = null;
const hydrateInFlight = new Map<string, Promise<void>>();
const activeHydrateCancelers = new Set<() => void>();

function clearHydrateTimers(): void {
  if (hydrationDebounceTimer) {
    clearTimeout(hydrationDebounceTimer);
    hydrationDebounceTimer = undefined;
  }
  hydrationNotifyScheduled = false;
  for (const cancel of Array.from(activeHydrateCancelers)) {
    cancel();
  }
  activeHydrateCancelers.clear();
}

export function teardownUserListeners(): void {
  clearHydrateTimers();
  hydrateInFlight.clear();
  caFetchInFlight.clear();
  userUnsubs.forEach(fn => {
    try {
      fn();
    } catch {
      // Ignore cleanup failures
    }
  });
  userUnsubs = [];
  if (studyInterval) {
    clearInterval(studyInterval);
    studyInterval = undefined;
  }
  setShareProfileResolved(false);
  rawCloudNotesCache = {};
  mindmapsCache = {};
  testSeriesCache = [];
  evaluationsCache = [];
  activeEvaluation = null;
  notesSystemCache = [];
  liveFlashDeckCache = !isLiveSession() || isDemoHarnessMode() ? [...FLASH] : [];
  savedArticlesRawCache = [];
  customCoursesCache = [];
  liveCourseProgressCache = {};
  liveReelsCache = [];
  liveReelMetaCache = {};
  liveCurrentAffairsByDate = {};
  liveLatestArticlesCache = [];
  liveWeeklyStudyCache = [];
  liveStreakDaysCache = null;
  liveStreakLastDateCache = null;
  liveQuizzesCache = [];
  liveMainsQuestionsCache = [];
  lastSavedProfileJson = '';
  (globalThis as { __paPhoneRegKey?: string }).__paPhoneRegKey = undefined;
  clearLivePracticeProgress();
  clearLivePqbProgress();
  clearActiveQuizQuestions();
  clearMainsPageFiles();
  setTqPickedFile(null);
  notifyLiveHydration();
}

function resetLiveSessionSeeds(
  displayName: string,
  email: string,
  preservePendingUser = false,
  isAccountSwitch = false,
): void {
  liveFlashDeckCache = [];
  setS(s => ({
    user: preservePendingUser
      ? {
          name: displayName || s.user.name,
          first: (displayName ? displayName.split(' ')[0] : '') || s.user.first,
          email: email || s.user.email,
        }
      : {
          name: displayName,
          first: displayName ? displayName.split(' ')[0] : '',
          email,
        },
    me: {
      ...s.me,
      ...(isAccountSwitch
        ? {
            plan: 'free' as Plan,
            credits: 0,
            vault: false,
            city: '',
            readArticleIds: undefined,
          }
        : {}),
      ledger: [],
      payments: [],
      phone: '',
      profileIncomplete: false,
      storageLimitBytes: undefined,
      isUnlimitedStorage: false,
      rawTier: undefined,
    },
    NT: {},
    DOCS: [],
    NOTES: [],
    maps: [],
    tq: { ...s.tq, lib: [] },
    pqb: { ...s.pqb, done: 0, revision: 0 },
    sylDone: {},
    attMap: {},
    subjectViewedAt: {},
    XSC: [],
    saved: new Set<string>(),
    nsSaved: new Set<string>(),
    savedLinks: [],
    nsRead: {} as unknown as typeof s.nsRead,
    xr: { done: {}, busy: -1 },
    qdb2: { ...s.qdb2, items: [] },
    ca: { ...s.ca, read: new Set() as Set<never> },
    mlog: [],
    folders: [],
    FOLDERS: CORE_FOLDERS.map(f => [...f]),
    x4: { ...s.x4, scan: '', seen: {} },
    vaultChatNoteId: null,
    activeQuizResume: null,
    seriesPaused: {},
  }));
}

async function hasLegacyFirebaseAuthKey(): Promise<boolean> {
  try {
    const fn = (AsyncStorage as { getAllKeys?: () => Promise<readonly string[]> }).getAllKeys;
    if (typeof fn === 'function') {
      const keys = await fn();
      return Array.isArray(keys) && keys.some(k => k.includes('firebase:authUser'));
    }
    const ssFn = (safeStorage as { getAllKeys?: () => Promise<readonly string[]> }).getAllKeys;
    const keys = typeof ssFn === 'function' ? await ssFn() : [];
    return Array.isArray(keys) && keys.some(k => k.includes('firebase:authUser'));
  } catch {
    return false;
  }
}

export function handleIncomingSharePayload(payload: SharePayload | null): void {
  handleShareIntentPayload(payload);
}

function hydrateSwrCaches(uid: string): void {
  cacheManager
    .get<CloudNote[]>(`cloud_notes_${uid}`)
    .then(cached => {
      if (!cached || !Array.isArray(cached) || getCurrentUid() !== uid) return;
      if (Object.keys(rawCloudNotesCache).length > 0) return;
      const mapped = mapCloudNotesToStore(cached);
      rawCloudNotesCache = mapped.rawMap;
      setS({
        NT: mapped.NT,
        DOCS: mapped.DOCS,
        NOTES: mapped.NOTES,
      });
      notifyLiveHydration();
    })
    .catch(() => { });

  cacheManager
    .get<AdminNoteItem[]>('notes_system')
    .then(cached => {
      if (!cached || !Array.isArray(cached) || getCurrentUid() !== uid) return;
      if (notesSystemCache.length === 0) {
        notesSystemCache = cached;
        notifyLiveHydration();
      }
    })
    .catch(() => { });

  cacheManager
    .get<Array<{ dateStr: string; studyMinutes: number }>>(`weekly_study_${uid}`)
    .then(cached => {
      if (!cached || !Array.isArray(cached) || getCurrentUid() !== uid) return;
      if (liveWeeklyStudyCache.length === 0) {
        liveWeeklyStudyCache = cached;
        notifyLiveHydration();
      }
    })
    .catch(() => { });

  cacheManager
    .get<LiveReelRecord[]>('live_reels_v1')
    .then(cached => {
      if (getCurrentUid() !== uid) return;
      if (cached && Array.isArray(cached) && cached.length > 0) {
        if (liveReelsCache.length === 0) {
          setLiveReels(cached);
        }
      } else {
        // Only fetch reels eagerly if SWR cache missed; warm cache refreshes in Wave 2.
        fetchLiveReelsFromFirestore()
          .then(fresh => {
            if (getCurrentUid() !== uid || fresh.length === 0) return;
            setLiveReels(fresh);
            cacheManager.set('live_reels_v1', fresh, 6 * 60 * 60 * 1000).catch(() => { });
          })
          .catch(() => { });
      }
    })
    .catch(() => { });

  cacheManager
    .get<AnswerbankItem[]>('mains_questions_English')
    .then(cached => {
      if (!cached || !Array.isArray(cached) || cached.length === 0 || getCurrentUid() !== uid) return;
      if (liveMainsQuestionsCache.length === 0) {
        liveMainsQuestionsCache = cached;
        notifyLiveHydration();
      }
    })
    .catch(() => { });

  const todayIso = new Date().toISOString().split('T')[0];
  const flashLang = getS().fcLang === 'hi' ? 'Hindi' : 'English';
  cacheManager
    .get<ArticlesItem[]>(`today_ca_${todayIso}`)
    .then(cached => {
      if (!cached || !Array.isArray(cached) || cached.length === 0 || getCurrentUid() !== uid) return;
      if (!liveCurrentAffairsByDate[todayIso]?.length) {
        liveCurrentAffairsByDate = { ...liveCurrentAffairsByDate, [todayIso]: cached };
        notifyLiveHydration();
      }
    })
    .catch(() => { });

  cacheManager
    .get<FlashItem[]>(`flashcards_${flashLang}_${uid}`)
    .then(cached => {
      if (!cached || !Array.isArray(cached) || getCurrentUid() !== uid) return;
      if (liveFlashDeckCache.length === 0 && cached.length > 0) {
        liveFlashDeckCache = cached;
        notifyLiveHydration();
      }
    })
    .catch(() => { });

  cacheManager
    .get<UserMindmapRecord[]>(`mindmaps_${uid}`)
    .then(cached => {
      if (!cached || !Array.isArray(cached) || getCurrentUid() !== uid) return;
      if (Object.keys(mindmapsCache).length === 0 && cached.length > 0) {
        mindmapsCache = Object.fromEntries(cached.map(m => [m.id, m]));
        setS({ maps: cached.map(mapMindmapToStoreItem) });
        notifyLiveHydration();
      }
    })
    .catch(() => { });

  cacheManager
    .get<TestSeriesItem[]>(`test_series_${uid}`)
    .then(cached => {
      if (!cached || !Array.isArray(cached) || getCurrentUid() !== uid) return;
      if (testSeriesCache.length === 0) {
        testSeriesCache = cached;
        setS(s => ({
          tq: {
            ...s.tq,
            lib: cached.map(ts => ({
              t: ts.title,
              q: ts.totalQuestions,
              best: ts.bestScore ?? 0,
              att: ts.attemptsCount ?? 1,
              d: formatTestSeriesDate(ts.lastAttemptedAt || ts.createdAt),
              lang: ts.language,
            })),
          },
        }));
        notifyLiveHydration();
      }
    })
    .catch(() => { });
}

function hydrateUserOnce(uid: string): Promise<void> {
  const existing = hydrateInFlight.get(uid);
  if (existing) return existing;

  const isJestEnv = typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);
  const run = (async () => {
    const todayIso = new Date().toISOString().split('T')[0];
    const flashLang = getS().fcLang === 'hi' ? 'Hindi' : 'English';
    const flashFallback = !isLiveSession() || isDemoHarnessMode() ? FLASH : [];

    // Wave 1: prioritize critical Home & Account data so first user interactions are never starved.
    const homeCaGroup = fetchCurrentAffairsFromFirestore(todayIso).then(todayCa => {
      if (getCurrentUid() !== uid) return;
      liveCurrentAffairsByDate = { ...liveCurrentAffairsByDate, [todayIso]: todayCa };
      if (todayCa.length > 0) {
        cacheManager.set(`today_ca_${todayIso}`, todayCa, 6 * 60 * 60 * 1000).catch(() => { });
      }
      notifyLiveHydration();
    });

    const homeStudyGroup = fetchWeeklyStudyData(uid).then(weeklyStudy => {
      if (getCurrentUid() !== uid) return;
      liveWeeklyStudyCache = weeklyStudy;
      syncLiveStreakToFirebase(uid, weeklyStudy);
      cacheManager.set(`weekly_study_${uid}`, weeklyStudy).catch(() => { });
      notifyLiveHydration();
    });

    const homeFlashGroup = fetchFlashcards(flashLang, 30, uid).then(flashCards => {
      if (getCurrentUid() !== uid) return;
      const mappedDeck = mapFlashcardsToDeck(flashCards, flashFallback);
      liveFlashDeckCache = mappedDeck;
      if (mappedDeck.length > 0) {
        cacheManager.set(`flashcards_${flashLang}_${uid}`, mappedDeck, 6 * 60 * 60 * 1000).catch(() => { });
      }
      notifyLiveHydration();
    });

    const accountGroup = Promise.all([
      fetchCreditUsageLedger(uid),
      fetchUserPayments(uid),
    ]).then(([ledger, payments]) => {
      if (getCurrentUid() !== uid) return;
      cacheManager.set(`credit_ledger_${uid}`, ledger).catch(() => { });
      cacheManager.set(`payments_${uid}`, payments).catch(() => { });
      setS(s => ({
        me: {
          ...s.me,
          ledger,
          payments: payments as Payment[],
        },
      }));
      notifyLiveHydration();
    });

    const runWave2 = () => {
      if (getCurrentUid() !== uid) return Promise.resolve();

      const studyGroup = Promise.all([
        fetchUserMindmaps(uid),
        fetchUserXrayScans(uid),
        fetchMentorChatHistory(uid),
        fetchCustomKnowledge(uid),
        fetchCurrentAffairsFromFirestore(),
        fetchLiveReelsFromFirestore().catch(() => [] as LiveReelRecord[]),
      ]).then(([maps, xrayData, mentorChats, customKb, latestCa, freshReels]) => {
        if (getCurrentUid() !== uid) return;
        mindmapsCache = Object.fromEntries(maps.map(m => [m.id, m]));
        liveLatestArticlesCache = latestCa;
        if (freshReels.length > 0) {
          setLiveReels(freshReels);
          cacheManager.set('live_reels_v1', freshReels, 6 * 60 * 60 * 1000).catch(() => { });
        }
        cacheManager.set(`mindmaps_${uid}`, maps).catch(() => { });
        setS(s => {
          const existingScanIds = new Set(xrayData.scans.map(sc => sc.id));
          const localNewScans = s.XSC.filter(sc => sc.isNew && !existingScanIds.has(sc.id));
          const mergedScans = [...xrayData.scans, ...localNewScans];
          return {
            maps: maps.map(mapMindmapToStoreItem),
            qdb2: {
              ...s.qdb2,
              items: customKb.map(k => k.text),
            },
            XSC: mergedScans,
            x4: xrayData.activeScanId ? { ...s.x4, scan: xrayData.activeScanId } : s.x4,
            mlog: s.mlog.length === 0 ? mentorChats.map(mc => ({ q: mc.q, using: mc.using, html: mc.html })) : s.mlog,
          };
        });
        notifyLiveHydration();
      });

      const shouldFetchMains = liveMainsQuestionsCache.length === 0;
      const practiceGroup = Promise.all([
        fetchUserEvaluations(uid),
        fetchUserQuizzes(uid),
        shouldFetchMains ? fetchMainsQuestionsFromFirestore('English') : Promise.resolve(liveMainsQuestionsCache),
        fetchQuestionBankProgress(uid),
        fetchPracticeProgress(uid),
      ]).then(([evals, quizzes, mainsBank, pqbProg, practiceProg]) => {
        if (getCurrentUid() !== uid) return;
        evaluationsCache = evals;
        activeEvaluation = evals[0] ?? null;
        liveQuizzesCache = quizzes;
        if (shouldFetchMains && mainsBank.length > 0) {
          liveMainsQuestionsCache = mainsBank;
          cacheManager.set('mains_questions_English', mainsBank, 12 * 60 * 60 * 1000).catch(() => { });
        }
        setLivePqbProgress(pqbProg);
        setLivePracticeProgress(practiceProg);
        const livePqbSolvedCount = Object.keys(pqbProg.solvedByQuestionId || {}).length;
        setS(s => ({
          pqb: {
            ...s.pqb,
            done: livePqbSolvedCount,
            revision: pqbProg.revisionCount || 0,
          },
        }));
        notifyLiveHydration();
      });

      const shouldFetchNotesSys = notesSystemCache.length === 0;
      const coursesAndNotesGroup = Promise.all([
        shouldFetchNotesSys ? fetchNotesSystem(false) : Promise.resolve(notesSystemCache),
        getDocs(query(collection(db, 'courses'), where('published', '==', true), limit(50))).catch(() => null),
        getDocs(query(collection(db, 'users', uid, 'course_progress'), limit(50))).catch(() => null),
      ]).then(([nsys, coursesSnap, courseProgressSnap]) => {
        if (getCurrentUid() !== uid) return;
        if (shouldFetchNotesSys && nsys.length > 0) {
          notesSystemCache = nsys;
          cacheManager.set('notes_system', nsys, 12 * 60 * 60 * 1000).catch(() => { });
        }
        if (coursesSnap && !coursesSnap.empty) {
          customCoursesCache = coursesSnap.docs.map(d => {
            const data = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              title: String(data.title || 'Course'),
              subtitle: data.subtitle ? String(data.subtitle) : undefined,
              url: data.url ? String(data.url) : undefined,
              subject: data.subject ? String(data.subject) : undefined,
              paper: data.paper ? String(data.paper) : undefined,
              category: data.category ? String(data.category) : undefined,
              progress: typeof data.progress === 'number' ? data.progress : undefined,
            };
          });
        } else {
          customCoursesCache = [];
        }

        const nextCourseProgress: Record<string, CourseProgressRecord> = {};
        if (courseProgressSnap && !courseProgressSnap.empty) {
          courseProgressSnap.docs.forEach(d => {
            const data = d.data() as Record<string, unknown>;
            nextCourseProgress[d.id] = {
              completedLectures: Array.isArray(data.completedLectures) ? data.completedLectures.map(Number) : [],
              currentLecture: Number(data.currentLecture || 1),
              positionSec: Number(data.positionSec || 0),
              durationSec: Number(data.durationSec || 2950),
            };
          });
        }
        liveCourseProgressCache = nextCourseProgress;
        notifyLiveHydration();
      });

      return Promise.allSettled([studyGroup, practiceGroup, coursesAndNotesGroup]);
    };

    const wave1Promise = Promise.allSettled([homeCaGroup, homeStudyGroup, homeFlashGroup, accountGroup]);
    if (isJestEnv) {
      await Promise.all([wave1Promise, runWave2()]);
    } else {
      await wave1Promise;
      await new Promise<void>(resolve => {
        let settled = false;
        let handle: { cancel?: () => void } | undefined;
        let tm: ReturnType<typeof setTimeout> | undefined;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (tm !== undefined) clearTimeout(tm);
          handle?.cancel?.();
          activeHydrateCancelers.delete(finish);
          resolve();
        };
        tm = setTimeout(finish, 420);
        activeHydrateCancelers.add(finish);
        const interactionMgr = getInteractionManager();
        if (typeof interactionMgr?.runAfterInteractions === 'function') {
          handle = interactionMgr.runAfterInteractions(() => {
            if (settled) return;
            if (tm !== undefined) clearTimeout(tm);
            tm = setTimeout(finish, 120);
          });
        }
      });
      if (getCurrentUid() !== uid) return;
      await runWave2();
    }
  })().finally(() => {
    hydrateInFlight.delete(uid);
  });

  hydrateInFlight.set(uid, run);
  return run;
}

function attachUserListeners(uid: string): void {
  teardownUserListeners();
  hydrateSwrCaches(uid);

  // 1. User profile doc listener (credits, tier, vault storage, preferences)
  const unsubProfile = onSnapshot(
    doc(db, 'users', uid),
    snap => {
      if (!snap.exists()) {
        setS(s => ({
          me: {
            ...s.me,
            profileIncomplete: false,
          },
        }));
        setShareProfileResolved(true);
        notifyLiveHydration();
        return;
      }

      const data = snap.data() as Record<string, unknown>;
      const rawTier = String(data.tier || 'free').toLowerCase();
      const plan: Plan = rawTier === 'ultimate' ? 'ultimate' : rawTier === 'pro' ? 'pro' : 'free';
      const prefs = (data.preferences as (Partial<Me> & { arSize?: unknown }) | undefined) || {};
      const fullName = String(data.fullName || data.displayName || auth.currentUser?.displayName || '').trim();
      const displayFirst = String(data.displayFirst || (fullName ? fullName.split(' ')[0] : '')).trim();
      const rawPhone = String(data.phoneNumber ?? data.phone ?? auth.currentUser?.phoneNumber ?? '').trim();
      const phoneDigits = rawPhone.replace(/\D/g, '');
      const clean10 =
        phoneDigits.length === 12 && phoneDigits.startsWith('91')
          ? phoneDigits.slice(2)
          : phoneDigits.length === 11 && phoneDigits.startsWith('0')
            ? phoneDigits.slice(1)
            : phoneDigits;
      if (clean10.length === 10) {
        const regKey = `${uid}:${clean10}`;
        if ((globalThis as { __paPhoneRegKey?: string }).__paPhoneRegKey !== regKey) {
          (globalThis as { __paPhoneRegKey?: string }).__paPhoneRegKey = regKey;
          setDoc(
            doc(db, 'phone_registry', clean10),
            { uid, phone: `+91${clean10}`, updatedAt: Date.now() },
            { merge: true },
          ).catch(() => {});
        }
      }
      const isGoogleProvider = Boolean(
        auth.currentUser?.providerData?.some(p => p.providerId === 'google.com'),
      );
      const isUnverifiedPassword = Boolean(
        auth.currentUser?.providerData?.some(p => p.providerId === 'password') &&
          !auth.currentUser?.emailVerified,
      );
      const profileIncomplete = isGoogleProvider && phoneDigits.length < 10;
      const vault = Boolean(data.hasCloudNotes || data.cloudVault || plan !== 'free');
      const storageLimitBytes =
        typeof data.storageLimitBytes === 'number' && Number.isFinite(data.storageLimitBytes)
          ? data.storageLimitBytes
          : undefined;
      const isUnlimitedStorage = Boolean(data.isUnlimitedStorage);

      const subjectViewedAt: Record<string, number> = {};
      if (data.subjectViewedAt && typeof data.subjectViewedAt === 'object' && !Array.isArray(data.subjectViewedAt)) {
        for (const [k, v] of Object.entries(data.subjectViewedAt as Record<string, unknown>)) {
          const num = Number(v);
          if (Number.isFinite(num) && num > 0) subjectViewedAt[k] = num;
        }
      }

      const mergedFolders = mergeCustomFoldersOntoCore(data.customFolders, data.customSubjects);
      if (typeof data.streakDays === 'number' && Number.isFinite(data.streakDays) && data.streakDays >= 0) {
        liveStreakDaysCache = Math.floor(data.streakDays);
      }
      if (typeof data.streakLastDate === 'string' && data.streakLastDate.trim()) {
        liveStreakLastDateCache = data.streakLastDate.trim();
      } else if (data.streakLastDate === null) {
        liveStreakLastDateCache = null;
      }

      // Keep the Classic Blue reference design (planTheme = 'free') while syncing live plan entitlements.
      setS(s => ({
        user: {
          ...s.user,
          name: fullName,
          first: displayFirst,
          email: String(data.email || auth.currentUser?.email || s.user.email || ''),
        },
        me: {
          ...s.me,
          ...prefs,
          plan,
          rawTier,
          credits: typeof data.credits === 'number' ? data.credits : s.me.credits,
          vault,
          phone: rawPhone,
          city: typeof data.city === 'string' ? data.city.trim() : s.me.city,
          profileIncomplete,
          storageLimitBytes,
          isUnlimitedStorage,
        },
        optional: typeof data.optionalSubject === 'string' ? data.optionalSubject : s.optional,
        folders: Array.isArray(data.customFolders)
          ? data.customFolders
          : Array.isArray(data.customSubjects)
            ? data.customSubjects
            : [],
        FOLDERS: mergedFolders,
        subjectViewedAt,
        saved: Array.isArray(data.savedArticleIds) ? new Set(data.savedArticleIds as string[]) : new Set<string>(),
        nsSaved: Array.isArray(data.nsSavedIds) ? new Set(data.nsSavedIds as string[]) : new Set<string>(),
        ca: Array.isArray(prefs.readArticleIds)
          ? {
            ...s.ca,
            read: new Set(prefs.readArticleIds.map(String)) as Set<never>,
          }
          : {
            ...s.ca,
            read: new Set() as Set<never>,
          },
        lang: data.language === 'hi' || data.language === 'en' ? data.language : s.lang,
        arSize: typeof prefs.arSize === 'number' ? prefs.arSize : prefs.bigText ? 2 : s.arSize,
      }));

      const sAfterSnap = getS();
      const customFoldersList = Array.isArray(data.customFolders)
        ? data.customFolders
        : Array.isArray(data.customSubjects)
          ? data.customSubjects
          : [];
      const profileJson = JSON.stringify({
        name: fullName,
        first: displayFirst,
        email: String(data.email || auth.currentUser?.email || sAfterSnap.user.email || ''),
        plan,
        rawTier,
        credits: typeof data.credits === 'number' ? data.credits : sAfterSnap.me.credits,
        vault,
        phone: rawPhone,
        city: typeof data.city === 'string' ? data.city.trim() : sAfterSnap.me.city,
        profileIncomplete,
        storageLimitBytes,
        isUnlimitedStorage,
        optional: typeof data.optionalSubject === 'string' ? data.optionalSubject : sAfterSnap.optional,
        folders: customFoldersList,
        lang: data.language === 'hi' || data.language === 'en' ? data.language : sAfterSnap.lang,
        arSize: typeof prefs.arSize === 'number' ? prefs.arSize : prefs.bigText ? 2 : sAfterSnap.arSize,
        streakDays: liveStreakDaysCache,
        streakLastDate: liveStreakLastDateCache,
      });
      if (profileJson !== lastSavedProfileJson) {
        lastSavedProfileJson = profileJson;
        safeStorage.setItem(`prepassist_profile_${uid}`, profileJson).catch(() => { });
      }
      if (isUnverifiedPassword && rawPhone && !sAfterSnap.signupPhone) {
        setS({
          signupPhone: rawPhone,
          signupPhoneVerified: Boolean(auth.currentUser?.phoneNumber),
        });
      }
      setShareProfileResolved(true);
      notifyLiveHydration();
    },
    () => {
      setShareProfileResolved(true);
    },
  );
  userUnsubs.push(unsubProfile);

  // 2. Cloud notes realtime listener -> Notes Tracker (NT), Vault (DOCS), Home Notes (NOTES)
  const unsubNotes = subscribeCloudNotes(uid, cloudNotes => {
    const mapped = mapCloudNotesToStore(cloudNotes);
    rawCloudNotesCache = mapped.rawMap;
    cacheManager.set(`cloud_notes_${uid}`, cloudNotes).catch(() => { });
    setS({
      NT: mapped.NT,
      DOCS: mapped.DOCS,
      NOTES: mapped.NOTES,
    });
    notifyLiveHydration();
  });
  userUnsubs.push(unsubNotes);

  // 3. Saved links / articles realtime listener
  const unsubArticles = subscribeUserArticles(uid, (links, raw) => {
    savedArticlesRawCache = raw;
    setS({ savedLinks: links });
    notifyLiveHydration();
  });
  userUnsubs.push(unsubArticles);

  // 4. UPSC keyword syllabus mastery attendance realtime listener (4 channels)
  const unsubKeywords = subscribeUserKeywordAttendance(uid, attMap => {
    const { conceptBySlug } = ensureSyllabusIndexes();
    const donePatch: Record<string, number> = {};
    const normalizedAttMap: Record<string, UserKeywordAttendance> = {};
    for (const [rawKey, rec] of Object.entries(attMap)) {
      const slug = normalizeKeyword(rawKey) || rawKey;
      const total =
        (rec.prelimsUnlimitedAttended || rec.prelimsAttended || 0) +
        (rec.aiPrelimsAttended || 0) +
        (rec.quizSeriesAttended || 0) +
        (rec.mainsAttended || 0);
      normalizedAttMap[rawKey] = rec;
      normalizedAttMap[slug] = rec;
      const displayTitle = conceptBySlug.get(slug);
      if (displayTitle) {
        normalizedAttMap[displayTitle] = rec;
      }
      if (total > 0) {
        donePatch[rawKey] = total;
        donePatch[slug] = total;
        if (displayTitle) {
          donePatch[displayTitle] = total;
        }
      }
    }
    setS({
      attMap: normalizedAttMap,
      sylDone: donePatch,
    });
    notifyLiveHydration();
  });
  userUnsubs.push(unsubKeywords);

  // 4b. Test series real-time sync (attempts, score, time spent, answered count across devices)
  const unsubTestSeries = onSnapshot(query(collection(db, 'users', uid, 'test_series'), limit(50)), snap => {
    const mapped = mapTestSeriesDocs(uid, snap.docs);
    testSeriesCache = mapped;
    const totalAttempts = mapped.reduce((a, b) => a + (b.attemptsCount || 0), 0);
    saveTestSeriesSummaryStats(uid, mapped.length, totalAttempts).catch(() => {});
    setS(s => ({
      tq: {
        ...s.tq,
        lib: mapped.map(ts => ({
          t: ts.title,
          q: ts.totalQuestions,
          best: ts.bestScore ?? 0,
          att: ts.attemptsCount ?? 1,
          d: formatTestSeriesDate(ts.lastAttemptedAt || ts.createdAt),
          lang: ts.language,
        })),
      },
    }));
    notifyLiveHydration();
  });
  userUnsubs.push(unsubTestSeries);

  // 5. Study timer: increment daily study minute while foregrounded
  studyInterval = setInterval(() => {
    if (AppState.currentState === 'active') {
      incrementStudyMinute(uid).catch(() => { });
      const now = new Date();
      const dateStr =
        now.getFullYear() +
        '-' +
        String(now.getMonth() + 1).padStart(2, '0') +
        '-' +
        String(now.getDate()).padStart(2, '0');
      const existing = liveWeeklyStudyCache.find(d => d.dateStr === dateStr);
      if (existing) {
        liveWeeklyStudyCache = liveWeeklyStudyCache.map(d =>
          d.dateStr === dateStr ? { ...d, studyMinutes: d.studyMinutes + 1 } : d,
        );
      } else {
        liveWeeklyStudyCache = [{ dateStr, studyMinutes: 1 }, ...liveWeeklyStudyCache];
      }
      cacheManager.set(`weekly_study_${uid}`, liveWeeklyStudyCache).catch(() => { });
      syncLiveStreakToFirebase(uid, liveWeeklyStudyCache);
      notifyLiveHydration();
    }
  }, 60_000);

  // 6. Stagger heavy one-shot collection hydrations by 60ms so users/{uid} (credits/plan/phone)
  // gets priority on Firestore's WebChannel on initial launch (immediate in Jest tests).
  const isJestEnv = typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);
  if (isJestEnv) {
    if (getCurrentUid() === uid) {
      hydrateUserOnce(uid).catch(() => { });
    }
  } else {
    let cancelled = false;
    let hydrateTimer: ReturnType<typeof setTimeout> | undefined;
    const cancelHydrateTimer = () => {
      if (cancelled) return;
      cancelled = true;
      if (hydrateTimer !== undefined) {
        clearTimeout(hydrateTimer);
        hydrateTimer = undefined;
      }
      activeHydrateCancelers.delete(cancelHydrateTimer);
    };
    hydrateTimer = setTimeout(() => {
      cancelHydrateTimer();
      if (getCurrentUid() === uid) {
        hydrateUserOnce(uid).catch(() => { });
      }
    }, 60);
    activeHydrateCancelers.add(cancelHydrateTimer);
    userUnsubs.push(cancelHydrateTimer);
  }
}

export function startBootstrap(): () => void {
  if (started || isDemoHarnessMode()) return () => { };
  started = true;
  liveFlashDeckCache = [];

  // CONTRACT: planTheme MUST always be 'free' (Classic Blue design). Lock it here so that
  // deeplinks (prepassist://plan/ultimate), planMagic animation (account.ts L77), or any other
  // caller can never permanently change the visual theme. We subscribe to store changes and
  // immediately reset planTheme to 'free' if anything else bumped it.
  const unsubThemeGuard = useStore.subscribe((state, prev) => {
    if (state.planTheme !== 'free' && state.planTheme !== prev.planTheme) {
      setS({ planTheme: 'free' });
    }
  });
  globalUnsubs.push(unsubThemeGuard);

  try {
    if (hasNativeModule('RNGoogleSignin')) {
      const { GoogleSignin } = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
      GoogleSignin.configure({
        webClientId:
          process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ||
          '848376794933-kufnkpjn5orb5p3sinl4l1s8snflkr0v.apps.googleusercontent.com',
        iosClientId:
          process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ||
          '848376794933-mi9qaheeafnn35c1rcb8dbl91fatcha1.apps.googleusercontent.com',
        offlineAccess: true,
      });
    }
  } catch {
    // Non-fatal in unit tests / web
  }

  initSingular();
  initializeStoreKit().catch(() => { });

  const unsubIap = setupIAPListeners(
    async ({ purchase, result }) => {
      const prevPlan = getS().me.plan;
      const creditsAdded = Number(result?.creditsAdded || 0);
      if (creditsAdded > 0 && String(result?.message || '') !== 'Transaction already verified.') {
        setS(s => ({ me: { ...s.me, credits: (Number(s.me.credits) || 0) + creditsAdded } }));
      }
      toast(`Purchase verified (${purchase.productId})`, 'check');

      const txMsg = String(result?.message || '');
      if (txMsg !== 'Transaction already verified.') {
        const sNow = getS();
        const recipientEmail = sNow.user.email || auth.currentUser?.email || '';
        const recipientName = sNow.user.name || auth.currentUser?.displayName || '';
        if (recipientEmail) {
          const prodId = String(result?.productId || purchase.productId || '').toLowerCase();
          const itemType: 'plan' | 'credits' | 'storage' = prodId.includes('vault')
            ? 'storage'
            : prodId.includes('credit') || prodId.includes('pack')
              ? 'credits'
              : 'plan';
          const planName = prodId.includes('ultimate')
            ? 'UPSC Ultimate'
            : prodId.includes('pro')
              ? 'UPSC Pro'
              : prodId.includes('starter') || prodId.includes('test.monthly')
                ? 'Starter Monthly'
                : prodId.includes('vault')
                  ? 'Cloud Data Vault'
                  : creditsAdded > 0
                    ? `${creditsAdded} AI Credits Top-up`
                    : prodId.includes('399')
                      ? '399 AI Credits Top-up'
                      : prodId.includes('280')
                        ? '280 AI Credits Top-up'
                        : prodId.includes('170')
                          ? '170 AI Credits Top-up'
                          : prodId.includes('80')
                            ? '80 AI Credits Top-up'
                            : '1 AI Credit Top-up';
          const amount = Number(result?.amount ?? 0) || (
            prodId.includes('ultimate') ? 699
              : prodId.includes('pro') ? 399
                : prodId.includes('vault') ? 149
                  : prodId.includes('starter') || prodId.includes('test.monthly') ? 10
                    : prodId.includes('399') ? 399
                      : prodId.includes('280') || prodId.includes('260') ? 299
                        : prodId.includes('170') || prodId.includes('100') ? 199
                          : prodId.includes('80') || prodId.includes('40') ? 99
                            : 10
          );
          sendPaymentReceiptEmailAPI({
            to: recipientEmail,
            userName: recipientName,
            planName,
            amount,
            paymentId: String(result?.transactionId || purchase.transactionId || ''),
            itemType,
          }).catch(() => {});
        }
      }

      const uid = auth.currentUser?.uid;
      if (uid) {
        await Promise.all([
          fetchUserPayments(uid).then(payments => {
            setS(s => ({ me: { ...s.me, payments: payments as Payment[] } }));
          }),
          hydrateUserOnce(uid),
        ])
          .then(() => {
            const nextPlan = getS().me.plan;
            const prodLower = String(purchase.productId || '').toLowerCase();
            const upgradedPlan: Plan | null = prodLower.includes('ultimate')
              ? 'ultimate'
              : prodLower.includes('pro')
                ? 'pro'
                : nextPlan !== prevPlan && nextPlan !== 'free'
                  ? nextPlan
                  : null;
            if (upgradedPlan && upgradedPlan !== prevPlan) {
              try {
                const { planMagic } = require('../actions/account') as { planMagic?: (p: Plan) => void };
                planMagic?.(upgradedPlan);
              } catch {
                // Non-fatal
              }
            }
          })
          .catch(() => { });
      }
      setS({ buyStep: 'done' });
    },
    err => {
      const msg = err instanceof Error ? err.message : 'Purchase cancelled or failed.';
      if (!auth.currentUser && msg.includes('User token not available')) {
        return;
      }
      if (!msg.toLowerCase().includes('cancel')) {
        toast(msg, 'x');
      }
      setS({ buyStep: 'confirm' });
    },
  );
  globalUnsubs.push(unsubIap);

  globalUnsubs.push(subscribeForegroundMessages());
  globalUnsubs.push(subscribeToShareIntent(handleShareIntentPayload));
  const shareAppStateSub = AppState.addEventListener('change', state => {
    if (state === 'active') {
      checkForegroundShareIntent().catch(() => { });
    }
  });
  globalUnsubs.push(() => shareAppStateSub.remove());
  getInitialShareIntent().then(payload => {
    if (payload) handleShareIntentPayload(payload);
  });

  if (auth.currentUser && getS().stage === null) {
    setSessionUid(auth.currentUser.uid);
    go('app');
  } else if (getS().stage === null) {
    safeStorage
      .getJson<{
        uid?: string;
        name?: string;
        first?: string;
        email?: string;
        plan?: Plan;
        credits?: number;
        vault?: boolean;
        phone?: string;
      }>('pa:lastSession')
      .then(last => {
        if (last?.uid && getS().stage === null) {
          setSessionUid(last.uid);
          setS(s => ({
            me: {
              ...s.me,
              ...(last.name ? { name: last.name } : {}),
              ...(last.first ? { first: last.first } : {}),
              ...(last.email ? { email: last.email } : {}),
              ...(last.plan ? { plan: last.plan } : {}),
              ...(typeof last.credits === 'number' ? { credits: last.credits } : {}),
              ...(typeof last.vault === 'boolean' ? { vault: last.vault } : {}),
              ...(last.phone ? { phone: last.phone } : {}),
            },
          }));
          go('app');
        }
      })
      .catch(() => {});
  }

  safetyTimer = setTimeout(() => {
    safetyTimer = undefined;
    if (auth.currentUser) {
      if (getS().stage === null) {
        setSessionUid(auth.currentUser.uid);
        go('app');
        toast('Offline mode — showing cached data', 'wifi');
      }
      return;
    }
    Promise.allSettled([safeStorage.getItem('hasCompletedOnboarding'), hasLegacyFirebaseAuthKey()]).then(
      ([doneRes, hasLegacyRes]) => {
        if (auth.currentUser) return;
        const done = doneRes.status === 'fulfilled' ? doneRes.value : null;
        const hasLegacyAuth = hasLegacyRes.status === 'fulfilled' ? hasLegacyRes.value : false;
        if (done === 'true' || hasLegacyAuth) {
          if (getS().stage === null || getS().stage === 'book') {
            setS(s => ({ authSigning: 0, authF: { ...s.authF, inEmail: '', inPw: '' } }));
            go('auth');
          }
        } else if (getS().stage === null) {
          go('book');
        }
      },
    );
  }, 5_000);

  const unsubAuth = onAuthStateChanged(auth, async currentUser => {
    if (safetyTimer) {
      clearTimeout(safetyTimer);
      safetyTimer = undefined;
    }

    if (currentUser) {
      const usesPassword = currentUser.providerData?.some(p => p.providerId === 'password');
      const isPhoneOnlyNoEmail =
        !currentUser.email &&
        !usesPassword &&
        !currentUser.providerData?.some(p => p.providerId === 'google.com' || p.providerId === 'apple.com');
      const curStage = getS().stage;
      const isPendingVerifyPhoneFirst = curStage === 'verify' && isPhoneOnlyNoEmail;
      const isAccountSwitch = Boolean(lastBootstrappedUid && lastBootstrappedUid !== currentUser.uid);
      lastBootstrappedUid = currentUser.uid;

      setSessionUid(currentUser.uid);
      safeStorage
        .setJson('pa:lastSession', {
          uid: currentUser.uid,
          name: String(currentUser.displayName || '').trim(),
          first: String(currentUser.displayName || '').trim().split(/\s+/)[0] || '',
          email: currentUser.email || '',
          plan: getS().me.plan,
          credits: getS().me.credits,
          vault: getS().me.vault,
          phone: getS().me.phone,
        })
        .catch(() => {});
      setSingularCustomUserId(currentUser.uid);
      setSingularUserDetails(currentUser.email || undefined, currentUser.phoneNumber || undefined);
      if (!isPendingVerifyPhoneFirst) {
        safeStorage.setItem('hasCompletedOnboarding', 'true').catch(() => { });
      }

      const fullName = String(currentUser.displayName || '').trim();
      if (!isDemoHarnessMode()) {
        resetLiveSessionSeeds(fullName, currentUser.email || '', isPendingVerifyPhoneFirst, isAccountSwitch);
      }

      const [localPrefsRes, cachedProfileRes, cachedLedgerRes, cachedPaymentsRes] = await Promise.allSettled([
        safeStorage.getJson<Partial<Me & { arSize?: unknown }>>(`prepassist_settings_${currentUser.uid}`),
        safeStorage.getJson<{
          name?: string;
          first?: string;
          email?: string;
          plan?: Plan;
          rawTier?: string;
          credits?: number;
          vault?: boolean;
          phone?: string;
          city?: string;
          profileIncomplete?: boolean;
          storageLimitBytes?: number;
          isUnlimitedStorage?: boolean;
          optional?: string;
          folders?: string[];
          lang?: 'en' | 'hi';
          arSize?: number;
          streakDays?: number | null;
          streakLastDate?: string | null;
        }>(`prepassist_profile_${currentUser.uid}`),
        cacheManager.get<Me['ledger']>(`credit_ledger_${currentUser.uid}`).catch(() => null),
        cacheManager.get<Payment[]>(`payments_${currentUser.uid}`).catch(() => null),
      ]);
      const localPrefs = localPrefsRes.status === 'fulfilled' ? localPrefsRes.value : null;
      const cachedProfile = cachedProfileRes.status === 'fulfilled' ? cachedProfileRes.value : null;
      const cachedLedger = cachedLedgerRes.status === 'fulfilled' ? cachedLedgerRes.value : null;
      const cachedPayments = cachedPaymentsRes.status === 'fulfilled' ? cachedPaymentsRes.value : null;
      if (cachedProfile) {
        if (typeof cachedProfile.streakDays === 'number' && cachedProfile.streakDays >= 0) {
          liveStreakDaysCache = cachedProfile.streakDays;
        }
        if (cachedProfile.streakLastDate) {
          liveStreakLastDateCache = cachedProfile.streakLastDate;
        }
      }
      if (localPrefs || cachedProfile || cachedLedger || cachedPayments) {
        const arPref = localPrefs?.arSize ?? cachedProfile?.arSize;
        setS(s => ({
          user: cachedProfile
            ? {
              ...s.user,
              name: cachedProfile.name ?? s.user.name,
              first: cachedProfile.first ?? s.user.first,
              email: cachedProfile.email ?? s.user.email,
            }
            : s.user,
          me: {
            ...s.me,
            ...(cachedProfile
              ? {
                plan: cachedProfile.plan ?? s.me.plan,
                rawTier: cachedProfile.rawTier ?? s.me.rawTier,
                credits: typeof cachedProfile.credits === 'number' ? cachedProfile.credits : s.me.credits,
                vault: typeof cachedProfile.vault === 'boolean' ? cachedProfile.vault : s.me.vault,
                phone: cachedProfile.phone ?? s.me.phone,
                city: cachedProfile.city ?? s.me.city,
                profileIncomplete: Boolean(cachedProfile.profileIncomplete),
                storageLimitBytes: cachedProfile.storageLimitBytes,
                isUnlimitedStorage: Boolean(cachedProfile.isUnlimitedStorage),
              }
              : {}),
            ...(localPrefs || {}),
            ...(Array.isArray(cachedLedger) ? { ledger: cachedLedger } : {}),
            ...(Array.isArray(cachedPayments) ? { payments: cachedPayments } : {}),
          },
          ...(cachedProfile?.optional !== undefined ? { optional: cachedProfile.optional } : {}),
          ...(Array.isArray(cachedProfile?.folders)
            ? {
              folders: cachedProfile.folders,
              FOLDERS: mergeCustomFoldersOntoCore(cachedProfile.folders, []),
            }
            : {}),
          ...(cachedProfile?.lang ? { lang: cachedProfile.lang } : {}),
          SFX: { ...s.SFX, on: localPrefs?.sound ?? s.SFX.on },
          arSize: typeof arPref === 'number' ? arPref : localPrefs?.bigText ? 2 : s.arSize,
        }));
      }

      setShareProfileResolved(false);
      attachUserListeners(currentUser.uid);
      registerPushNotifications(currentUser.uid).catch(() => { });
      const me = getS().me;
      const reminderOpts = {
        morning: Boolean(me.push && me.plan7),
        evening: Boolean(me.push && me.nudges),
      };
      const isJestScheduleEnv = typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);
      if (isJestScheduleEnv) {
        scheduleStudyReminders(reminderOpts).catch(() => { });
      } else {
        let schedCancelled = false;
        let schedTimer: ReturnType<typeof setTimeout> | undefined;
        let schedHandle: { cancel?: () => void } | undefined;
        const cancelSched = () => {
          if (schedCancelled) return;
          schedCancelled = true;
          if (schedTimer !== undefined) clearTimeout(schedTimer);
          schedHandle?.cancel?.();
          activeHydrateCancelers.delete(cancelSched);
        };
        const runSched = () => {
          if (schedCancelled) return;
          cancelSched();
          if (getCurrentUid() === currentUser.uid) {
            scheduleStudyReminders(reminderOpts).catch(() => { });
          }
        };
        schedTimer = setTimeout(runSched, 900);
        activeHydrateCancelers.add(cancelSched);
        userUnsubs.push(cancelSched);
        const interactionMgr = getInteractionManager();
        if (typeof interactionMgr?.runAfterInteractions === 'function') {
          schedHandle = interactionMgr.runAfterInteractions(() => {
            if (schedCancelled) return;
            if (schedTimer !== undefined) clearTimeout(schedTimer);
            schedTimer = setTimeout(runSched, 350);
          });
        }
      }

      const curStageAfter = getS().stage;
      if (curStageAfter === null || curStageAfter === 'book' || curStageAfter === 'intro' || curStageAfter === 'auth') {
        if (isPhoneOnlyNoEmail) {
          const userSnap = await getDoc(doc(db, 'users', currentUser.uid)).catch(() => null);
          if (userSnap && !userSnap.exists()) {
            let methodLabel = 'Email, Google, or Apple';
            const digits = (currentUser.phoneNumber || '').replace(/\D/g, '').slice(-10);
            if (digits.length === 10) {
              const regSnap = await getDoc(doc(db, 'phone_registry', digits)).catch(() => null);
              const ownerUid = regSnap?.exists() ? (regSnap.data()?.uid as string | undefined) : undefined;
              const ownerSnap = ownerUid ? await getDoc(doc(db, 'users', ownerUid)).catch(() => null) : null;
              const prov = String(ownerSnap?.data()?.authProvider || ownerSnap?.data()?.provider || '').toLowerCase();
              if (prov.includes('google')) methodLabel = 'Google';
              else if (prov.includes('apple')) methodLabel = 'Apple';
              else if (prov.includes('password') || prov.includes('email')) methodLabel = 'Email';
            }
            await signOut(auth).catch(() => {});
            setS(s => ({ authSigning: 0, authF: { ...s.authF, inEmail: '', inPw: '' } }));
            go('auth');
            toast(`This phone number is saved on your ${methodLabel} account, but hasn't been OTP-verified yet. Sign in with ${methodLabel} and verify it in Account Details first.`, 'x');
            return;
          }
        }
        if (usesPassword && !currentUser.emailVerified) {
          go('verify');
        } else {
          // Close any stale pre-app sheet BEFORE transitioning to 'app' so sheets opened by
          // cold-start notification routes (flushPendingBackgroundNotificationRoute) are preserved.
          const sBeforeGo = getS();
          if (
            sBeforeGo.sheet.on &&
            !sBeforeGo.me.profileIncomplete &&
            sBeforeGo.sheet.key !== 'account' &&
            sBeforeGo.sheet.key !== 'shareIntent'
          ) {
            closeSheet();
          }
          go('app');
        }
      }
      const sAfter = getS();
      if (
        !sAfter.me.profileIncomplete &&
        !sAfter.sheet.on &&
        sAfter.sheet.key !== 'account' &&
        sAfter.sheet.key !== 'shareIntent'
      ) {
        resumeDeferredShare();
      }
    } else {
      lastBootstrappedUid = null;
      setSessionUid(null);
      setPlanTheme('free');
      unsetSingularCustomUserId();
      (singularMod as { clearSingularUserDetails?: () => void }).clearSingularUserDetails?.();
      teardownUserListeners();
      setS(s => ({ me: { ...s.me, profileIncomplete: false } }));
      const [done, hasLegacyAuth] = await Promise.all([
        safeStorage.getItem('hasCompletedOnboarding'),
        hasLegacyFirebaseAuthKey(),
      ]);
      const curStage = getS().stage;
      if (done === 'true' || hasLegacyAuth) {
        if (curStage === null || curStage === 'book' || curStage === 'app') {
          setS(s => ({ authF: { ...s.authF, inEmail: '', inPw: '' } }));
          go('auth');
        }
      } else if (curStage === null) {
        // First install / first open: show onboarding book
        go('book');
      }
    }
  });
  globalUnsubs.push(unsubAuth);

  return teardownBootstrap;
}

export function teardownBootstrap(): void {
  started = false;
  lastBootstrappedUid = null;
  if (safetyTimer) {
    clearTimeout(safetyTimer);
    safetyTimer = undefined;
  }
  teardownUserListeners();
  clearHydrateTimers();
  globalUnsubs.forEach(fn => {
    try {
      fn();
    } catch {
      // Ignore
    }
  });
  globalUnsubs = [];
}

/** Utility exposed for Study/Notes actions when reading full raw CloudNote markdown content. */
export function getRawCloudNoteContent(id: string): string {
  const note = rawCloudNotesCache[id];
  if (!note) return '';
  return getMarkdownContent(note.content || '');
}
