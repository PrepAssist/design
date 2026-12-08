import { doc, getDoc, collection, getDocs, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { ARTICLES, SUBJ } from '../data';
import { openSheet, push, toast } from '../navigation/nav';
import { getS, setS } from '../store';
import type { NtNote } from '../store/slices/library';
import { generateQuizAIAPI } from './api';
import { findLiveArticleById, getLiveCourseProgress, getLiveCourses, getLiveStreakMeta } from './bootstrap';
import { saveCloudNote } from './cloud_notes';
import { CREDIT_COSTS, deductCredit, refundCredit } from './credits';
import { db } from './firebase';
import { saveUserFlashcard } from './flashcards';
import { normalizeNoteContent, type AdminNoteItem } from './notes-system';
import { mapBackendQuizToStore, setActiveQuizQuestions } from './quizHelpers';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from './session';
import { incrementStudyMinute, type UserMindmapRecord } from './sync';

/**
 * Convert raw Markdown / mixed AI mentor text into clean HTML blocks compatible with MentorAnswer.tsx's parseAnswer().
 * Allowed tags in parseAnswer: <h5>, <p>, <ul>, <ol>, <li>, <b>, <i>, <table>, <tr>, <th>, <td>, <div class="acts"><button class="chip" data-act="...">label</button></div>.
 */
export function markdownToMentorHtml(
  raw: string,
  suggestedActs?: Array<{ act: string; label: string }>,
): string {
  const esc = (s: string): string =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const inline = (s: string): string => {
    let out = esc(s);
    out = out.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    out = out.replace(/__(.+?)__/g, '<b>$1</b>');
    out = out.replace(/(?<!\*)\*([^*\n]+?)\*(?!\*)/g, '<i>$1</i>');
    out = out.replace(/`([^`\n]+)`/g, '<b>$1</b>');
    return out;
  };

  const lines = (raw || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];
  let paraBuf: string[] = [];

  const flushPara = () => {
    if (paraBuf.length > 0) {
      blocks.push(`<p>${inline(paraBuf.join(' ').trim())}</p>`);
      paraBuf = [];
    }
  };

  const flushList = () => {
    if (listType && listItems.length > 0) {
      blocks.push(`<${listType}>${listItems.map(li => `<li>${inline(li)}</li>`).join('')}</${listType}>`);
    }
    listType = null;
    listItems = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }

    const heading = line.match(/^#{1,6}\s+(.+)$/);
    if (heading) {
      flushPara();
      flushList();
      blocks.push(`<h5>${inline(heading[1])}</h5>`);
      continue;
    }

    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      flushPara();
      if (listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(ulMatch[1]);
      continue;
    }

    const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      flushPara();
      if (listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(olMatch[1]);
      continue;
    }

    flushList();
    paraBuf.push(line);
  }

  flushPara();
  flushList();

  if (blocks.length === 0) {
    blocks.push('<p>Here is a structured UPSC explanation for your query.</p>');
  }

  if (suggestedActs && suggestedActs.length > 0) {
    blocks.push(
      `<div class="acts">${suggestedActs
        .map(a => `<button class="chip" data-act="${esc(a.act)}">${esc(a.label)}</button>`)
        .join('')}</div>`,
    );
  }

  return blocks.join('');
}

export interface MindmapNodeLayout {
  title: string;
  sub: string;
  x: number;
  y: number;
  color: string;
  children: string[];
}

const MM_COLORS = ['#1B8AD3', '#6C5DD3', '#2F8A4A', '#C8622B', '#B86E00', '#0A97B8'];

export function computeMindmapNodes(mapData: UserMindmapRecord['mapData'] | undefined): MindmapNodeLayout[] {
  const children = Array.isArray(mapData?.children) ? mapData.children : [];
  if (children.length === 0) return [];
  const count = Math.min(8, children.length);
  const cx = 180;
  const cy = 200;
  const rx = 104;
  const ry = 132;
  return children.slice(0, count).map((node, i) => {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    const rawSubNodes = Array.isArray(node.children)
      ? node.children
          .map(ch => (typeof ch === 'object' && ch !== null && 'title' in ch ? String((ch as { title?: unknown }).title || '') : String(ch)))
          .filter(Boolean)
      : [];
    const subLabel = rawSubNodes[0] || `${rawSubNodes.length || 1} subtopics`;
    return {
      title: node.title || `Branch ${i + 1}`,
      sub: subLabel.length > 18 ? `${subLabel.slice(0, 17)}…` : subLabel,
      x: Math.round(cx + rx * Math.cos(angle)),
      y: Math.round(cy + ry * Math.sin(angle)),
      color: MM_COLORS[i % MM_COLORS.length],
      children: rawSubNodes,
    };
  });
}

export interface StudySessionItem {
  id: string;
  dayIndex: number;
  time: string;
  title: string;
  sub: string;
  color: string;
  done?: boolean;
  dateStr?: string;
}

let liveCalendarSessionsCache: StudySessionItem[] = [];
const calendarListeners = new Set<() => void>();

function notifyCalendarListeners(): void {
  calendarListeners.forEach(fn => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getLiveCalendarSessions(): StudySessionItem[] {
  return liveCalendarSessionsCache;
}

export function subscribeLiveCalendarSessions(fn: () => void): () => void {
  calendarListeners.add(fn);
  return () => {
    calendarListeners.delete(fn);
  };
}

export async function saveStudyPlanToFirestore(
  userId: string,
  plan: { hoursPerDay: string; summary: string; createdAt: number },
): Promise<void> {
  await setDoc(doc(db, 'users', userId, 'study_plan', 'current'), {
    ...plan,
    updatedAt: serverTimestamp(),
  });
}

export async function fetchStudyPlanFromFirestore(
  userId: string,
): Promise<{ hoursPerDay: string; summary: string } | null> {
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'study_plan', 'current'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      hoursPerDay: String(data.hoursPerDay || '6 h'),
      summary: String(data.summary || ''),
    };
  } catch {
    return null;
  }
}

export async function addCalendarSessionToFirestore(
  userId: string,
  session: StudySessionItem,
): Promise<void> {
  await setDoc(doc(db, 'users', userId, 'calendar_sessions', session.id), {
    ...session,
    createdAt: serverTimestamp(),
  });
  liveCalendarSessionsCache = [session, ...liveCalendarSessionsCache.filter(s => s.id !== session.id)];
  notifyCalendarListeners();
}

export async function deleteCalendarSessionFromFirestore(
  userId: string,
  sessionId: string,
): Promise<void> {
  if (!userId || !sessionId) return;
  await deleteDoc(doc(db, 'users', userId, 'calendar_sessions', sessionId));
  liveCalendarSessionsCache = liveCalendarSessionsCache.filter(s => s.id !== sessionId);
  notifyCalendarListeners();
}

export async function fetchCalendarSessionsFromFirestore(userId: string): Promise<StudySessionItem[]> {
  try {
    const snap = await getDocs(collection(db, 'users', userId, 'calendar_sessions'));
    const items = snap.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        dayIndex: Number(data.dayIndex ?? 3),
        time: String(data.time || '19:00'),
        title: String(data.title || 'Study Session'),
        sub: String(data.sub || 'Custom scheduled block'),
        color: String(data.color || '#1B8AD3'),
        done: Boolean(data.done),
        ...(typeof data.dateStr === 'string' ? { dateStr: data.dateStr } : {}),
      };
    });
    liveCalendarSessionsCache = items;
    notifyCalendarListeners();
    return items;
  } catch {
    return [];
  }
}

export interface LiveQdbOutput {
  q: string;
  subj: string;
  answer: string;
  ts: number;
}

let liveQdbOutput: LiveQdbOutput | null = null;

export function setLiveQdbOutput(out: LiveQdbOutput | null): void {
  liveQdbOutput = out;
}

export function getLiveQdbOutput(): LiveQdbOutput | null {
  return liveQdbOutput;
}

export function adminNoteToReaderView(note: AdminNoteItem) {
  const cleanMd = normalizeNoteContent(note.content || note.description || '');
  const parts = cleanMd.split(/\n(?=##\s)/).filter(Boolean);
  const sec: Array<[string, string | Array<[string, string]>, string?]> =
    parts.length > 0
      ? parts.slice(0, 8).map((chunk, idx) => {
          const lines = chunk.trim().split('\n');
          const first = lines[0] || '';
          const isH = first.startsWith('#');
          const heading = isH ? first.replace(/^#+\s*/, '').trim() : note.tableOfContents?.[idx]?.title || `Section ${idx + 1}`;
          const bodyMd = (isH ? lines.slice(1).join('\n') : chunk).trim();
          const html = markdownToMentorHtml(bodyMd).replace(/<h5>/g, '<p><b>').replace(/<\/h5>/g, '</b></p>');
          return [heading, html];
        })
      : [['Overview', `<p>${(note.description || note.title).replace(/</g, '&lt;')}</p>`]];

  return {
    id: note.id,
    subj: note.subject || 'General Studies',
    c: '#3B5BCC',
    ic: 'notes',
    t: note.title,
    min: note.readTimeMinutes || Math.max(4, Math.ceil(cleanMd.split(/\s+/).length / 180)),
    tag: note.badge || note.category || 'Compendium',
    date: note.createdAt ? new Date(note.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Updated',
    pyq: 0,
    glance:
      note.keyTakeaways && note.keyTakeaways.length > 0
        ? note.keyTakeaways
        : [note.description || `${note.subject} synopsis compiled by PrepAssist faculty.`],
    sec,
  };
}

export interface CourseProgressRecord {
  completedLectures: number[];
  currentLecture: number;
  positionSec: number;
  durationSec: number;
}

export async function fetchCourseProgress(
  userId: string,
  courseId: string,
): Promise<CourseProgressRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'course_progress', courseId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      completedLectures: Array.isArray(d.completedLectures) ? d.completedLectures.map(Number) : [],
      currentLecture: Number(d.currentLecture || 1),
      positionSec: Number(d.positionSec || 0),
      durationSec: Number(d.durationSec || 2950),
    };
  } catch {
    return null;
  }
}

export async function saveCourseProgress(
  userId: string,
  courseId: string,
  data: CourseProgressRecord,
): Promise<void> {
  await setDoc(
    doc(db, 'users', userId, 'course_progress', courseId),
    {
      ...data,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export interface LiveWeekBarItem {
  d: string;
  h: number;
  today?: number;
}

const WEEK_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

function localDateKey(d: Date): string {
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

export function computeLiveWeekBars(
  rows: Array<{ dateStr: string; studyMinutes: number }>,
  now: Date = new Date(),
): {
  bars: LiveWeekBarItem[];
  hh: number;
  mm: number;
  max: number;
  deltaLabel: string;
} {
  const byDate = new Map<string, number>();
  rows.forEach(r => byDate.set(r.dateStr, Number(r.studyMinutes || 0)));

  const dayOfWeekMon0 = (now.getDay() + 6) % 7;
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - dayOfWeekMon0);

  let totalMinutes = 0;
  let prevWeekMinutes = 0;
  const bars: LiveWeekBarItem[] = [];

  for (let i = 0; i < 7; i++) {
    const dt = new Date(monday);
    dt.setDate(monday.getDate() + i);
    const mins = byDate.get(localDateKey(dt)) || 0;
    totalMinutes += mins;
    const h = mins / 60;
    bars.push({
      d: WEEK_INITIALS[i],
      h,
      ...(i === dayOfWeekMon0 ? { today: 1 } : {}),
    });

    const prevDt = new Date(dt);
    prevDt.setDate(dt.getDate() - 7);
    prevWeekMinutes += byDate.get(localDateKey(prevDt)) || 0;
  }

  const hh = Math.floor(totalMinutes / 60);
  const mm = Math.round(totalMinutes % 60);
  const max = Math.max(1, ...bars.map(b => b.h));
  const diffMin = totalMinutes - prevWeekMinutes;
  let deltaLabel = 'Keep logging study sessions';
  if (totalMinutes === 0 && prevWeekMinutes === 0) {
    deltaLabel = 'Start a quiz or lesson to log time';
  } else if (diffMin > 0) {
    const dh = Math.floor(diffMin / 60);
    const dm = Math.round(diffMin % 60);
    deltaLabel = dh > 0 ? `${dh} h ${dm} m more than last week` : `${dm} m more than last week`;
  } else if (diffMin === 0) {
    deltaLabel = 'Matching last week’s pace';
  } else {
    const dh = Math.floor(Math.abs(diffMin) / 60);
    const dm = Math.round(Math.abs(diffMin) % 60);
    deltaLabel = dh > 0 ? `${dh} h ${dm} m behind last week` : `${dm} m behind last week`;
  }

  return { bars, hh, mm, max, deltaLabel };
}

export function computeConsecutiveStreak(
  rows: Array<{ dateStr: string; studyMinutes: number }>,
  now: Date = new Date(),
): number {
  const activeDates = new Set<string>();
  for (const r of rows) {
    if (r && r.dateStr && Number(r.studyMinutes || 0) > 0) {
      activeDates.add(r.dateStr);
    }
  }
  if (activeDates.size === 0) return 0;

  const cursor = new Date(now);
  cursor.setHours(0, 0, 0, 0);
  if (!activeDates.has(localDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!activeDates.has(localDateKey(cursor))) {
      return 0;
    }
  }

  let streak = 0;
  while (activeDates.has(localDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function computeLiveStreak(
  rows: Array<{ dateStr: string; studyMinutes: number }>,
  now: Date = new Date(),
): number {
  const computed = computeConsecutiveStreak(rows, now);
  const { streakDays, streakLastDate } = getLiveStreakMeta();
  if (streakDays === null || streakDays <= 0 || !streakLastDate) return computed;

  const todayD = new Date(now);
  todayD.setHours(0, 0, 0, 0);
  const todayKey = localDateKey(todayD);
  const yestD = new Date(todayD);
  yestD.setDate(yestD.getDate() - 1);
  const yestKey = localDateKey(yestD);

  if (rows.length === 0 && (streakLastDate === todayKey || streakLastDate === yestKey)) {
    return streakDays;
  }
  if (computed >= 14 && streakDays > computed && (streakLastDate === todayKey || streakLastDate === yestKey)) {
    return streakDays;
  }
  return computed;
}

export interface LiveActiveCourseInfo {
  id: string;
  title: string;
  subjectKey: keyof typeof SUBJ;
  subtitle: string;
  url?: string;
  progress?: CourseProgressRecord;
  pct: number;
  currentLecture: number;
  remainingMinutes: number;
}

export function pickLiveActiveCourse(): LiveActiveCourseInfo | null {
  const courses = getLiveCourses();
  const progressMap = getLiveCourseProgress();

  const resolveSubjectKey = (raw?: string): keyof typeof SUBJ => {
    const k = (raw || 'polity').trim().toLowerCase();
    return k in SUBJ ? (k as keyof typeof SUBJ) : 'polity';
  };

  let chosen = courses.find(c => Boolean(progressMap[c.id])) || courses[0];
  if (!chosen) {
    const firstEntry = Object.entries(progressMap)[0];
    if (!firstEntry) return null;
    const [cid, rec] = firstEntry;
    const pct =
      rec.completedLectures.length > 0
        ? Math.min(100, Math.round((rec.completedLectures.length / 8) * 100))
        : rec.durationSec > 0
          ? Math.min(100, Math.round((rec.positionSec / rec.durationSec) * 100))
          : 0;
    const remMin = Math.max(1, Math.round(Math.max(0, rec.durationSec - rec.positionSec) / 60));
    return {
      id: cid,
      title: 'Current Course',
      subjectKey: 'polity',
      subtitle: `Lecture ${rec.currentLecture || 1} · In progress`,
      progress: rec,
      pct,
      currentLecture: rec.currentLecture || 1,
      remainingMinutes: remMin,
    };
  }

  const rec = progressMap[chosen.id];
  const pct = rec
    ? rec.completedLectures.length > 0
      ? Math.min(100, Math.round((rec.completedLectures.length / 8) * 100))
      : rec.durationSec > 0 && rec.positionSec > 0
        ? Math.min(100, Math.round((rec.positionSec / rec.durationSec) * 100))
        : chosen.progress ?? 0
    : chosen.progress ?? 0;
  const currentLecture = rec?.currentLecture || 1;
  const remainingMinutes = rec
    ? Math.max(1, Math.round(Math.max(0, rec.durationSec - rec.positionSec) / 60))
    : 45;

  return {
    id: chosen.id,
    title: chosen.title,
    subjectKey: resolveSubjectKey(chosen.subject),
    subtitle: rec
      ? `Lecture ${currentLecture} · ${chosen.subtitle || 'In progress'}`
      : chosen.subtitle || 'Ready to start',
    url: chosen.url,
    progress: rec,
    pct,
    currentLecture,
    remainingMinutes,
  };
}

export interface LiveRevisionItem {
  id: string;
  s: string;
  t: string;
  d: string;
}

export function getLiveRevisions(nt: Readonly<Record<string, readonly NtNote[]>>): LiveRevisionItem[] {
  const list = Object.values(nt || {}).flatMap(items => (Array.isArray(items) ? items : []));
  return list
    .filter(n => (n?.ups?.length ?? 0) > 0)
    .slice(0, 6)
    .map(n => ({
      id: n.id,
      s: n.s in SUBJ ? n.s : 'polity',
      t: n.t || 'Untitled Note',
      d: `${n.ups.length} update${n.ups.length === 1 ? '' : 's'} · ${n.d || 'Recent'}`,
    }));
}

let aiQuizLoading = false;
const aiQuizListeners = new Set<(loading: boolean) => void>();

export function isLiveAiQuizLoading(): boolean {
  return aiQuizLoading;
}

export function subscribeLiveAiQuizLoading(listener: (loading: boolean) => void): () => void {
  aiQuizListeners.add(listener);
  return () => {
    aiQuizListeners.delete(listener);
  };
}

function setAiQuizLoading(next: boolean): void {
  aiQuizLoading = next;
  aiQuizListeners.forEach(fn => {
    try {
      fn(next);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export async function launchLiveAiQuiz(opts: {
  uid: string;
  topic: string;
  title: string;
  fallbackSubject: string;
  creditReason: string;
  failReason: string;
  numQuestions: number;
  loadingMsg: string;
}): Promise<boolean> {
  if (aiQuizLoading) return false;
  toast(opts.loadingMsg, 'test');
  setAiQuizLoading(true);
  let charged = false;
  try {
    await deductCredit(opts.uid, CREDIT_COSTS.prelimsAi, opts.creditReason);
    charged = true;
    const res = await generateQuizAIAPI({ topic: opts.topic, numQuestions: opts.numQuestions });
    const qs = mapBackendQuizToStore(res.results, opts.fallbackSubject);
    if (qs.length === 0) throw new Error('Could not generate questions.');
    setActiveQuizQuestions(qs, { source: 'ai', title: opts.title });
    setS({ quiz: { i: 0, sel: {}, sub: {}, t0: Date.now(), done: false, showRes: false } });
    push('quiz');
    return true;
  } catch (err) {
    if (charged) {
      await refundCredit(opts.uid, CREDIT_COSTS.prelimsAi, opts.failReason).catch(() => {});
    }
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
    else toast(toFriendlyError(err), 'x');
    return false;
  } finally {
    setAiQuizLoading(false);
  }
}

export function generateCurrentAffairsQuiz(
  stories: Array<{ t: string }>,
  onDemoFallback: () => void,
): void {
  const uid = getCurrentUid();
  if (!isLiveSession() || isDemoHarnessMode() || !uid) {
    onDemoFallback();
    return;
  }
  const topicsSummary =
    stories
      .slice(0, 6)
      .map(a => a.t)
      .join('; ') || 'Daily UPSC Current Affairs';
  launchLiveAiQuiz({
    uid,
    topic: `Current Affairs MCQs based on: ${topicsSummary}`,
    title: 'Current Affairs · 10 MCQs',
    fallbackSubject: 'Current Affairs',
    creditReason: 'Current Affairs 10 MCQs',
    failReason: 'Current Affairs quiz failed',
    numQuestions: 10,
    loadingMsg: 'Generating 10 Current Affairs MCQs…',
  }).catch(() => {});
}

export function saveArticleToCloudNotes(id: string): void {
  const a = findLiveArticleById(id) ?? ARTICLES.find(x => x.id === id);
  if (!a) return;
  const uid = getCurrentUid();
  if (!isLiveSession() || isDemoHarnessMode() || !uid) {
    toast(`Added to Notes › ${a.topic}`, 'notes');
    return;
  }
  toast('Saving story to Cloud Notes…', 'notes');
  const md = [
    `# ${a.t}`,
    `> ${a.src} · ${a.topic}${a.ctx ? ` · ${a.ctx}` : ''}`,
    '',
    a.dek,
    '',
    ...(a.body || []),
    '',
    a.why ? `## UPSC Relevance\n${a.why}` : '',
    a.pts?.length ? `## Key Points\n${a.pts.map(p => `- ${p}`).join('\n')}` : '',
    a.mq ? `## Mains Practice Question\n${a.mq}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  saveCloudNote({
    userId: uid,
    title: a.t,
    content: md,
    subject: a.topic || a.gs,
    categoryType: 'other',
    type: 'text',
    tags: a.tags ? [...a.tags] : undefined,
    createdAt: Date.now(),
    isStarred: false,
  })
    .then(() => toast(`Saved to Notes › ${a.topic}`, 'check'))
    .catch(err => toast(toFriendlyError(err, 'Could not save note.'), 'x'));
}

export function createArticleFlashcards(id: string): void {
  const a = findLiveArticleById(id) ?? ARTICLES.find(x => x.id === id);
  if (!a) return;
  const uid = getCurrentUid();
  if (!isLiveSession() || isDemoHarnessMode() || !uid) {
    toast('5 flashcards made from this story', 'layers');
    return;
  }
  const pts = (a.pts || []).filter(Boolean);
  const cards = pts.slice(0, 5).map((pt, idx) => ({
    topic: a.topic || a.gs,
    frontText: `${a.t} — Key Point ${idx + 1}`,
    backText: pt,
  }));
  if (cards.length === 0) {
    cards.push({
      topic: a.topic || a.gs,
      frontText: a.t,
      backText: a.why || a.dek,
    });
  }
  toast(`Creating ${cards.length} flashcards…`, 'layers');
  Promise.all(cards.map(c => saveUserFlashcard(uid, c)))
    .then(() => toast(`${cards.length} flashcards saved to your deck`, 'layers'))
    .catch(err => toast(toFriendlyError(err, 'Could not create flashcards.'), 'x'));
}

export function markArticleDoneLive(id: string): void {
  if (id) {
    const ca = getS().ca;
    const readSet = new Set([...(ca.read as Set<string>), id]);
    setS({ ca: { ...ca, read: readSet as Set<never> } });
    const uid = getCurrentUid();
    if (isLiveSession() && !isDemoHarnessMode() && uid) {
      const readArticleIds = [...readSet];
      setS(s => ({ me: { ...s.me, readArticleIds } }));
      setDoc(doc(db, 'users', uid), { preferences: { readArticleIds } }, { merge: true }).catch(() => {});
      incrementStudyMinute(uid).catch(() => {});
    }
  }
  toast('Marked as read', 'check');
}
