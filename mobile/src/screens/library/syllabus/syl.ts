// Syllabus Matrix helpers: sylAll / sylStatus (PrepAssist.html L7685-L7686), ring (L7322), the grouping of
// VIEWS.syllabus (L7890-L7894) and the numbers of syTopicHTML (L8115-L8120), ported 1:1 over the store.
import { SYL } from '../../../data';
import type { SylItem } from '../../../data';
import {
  normalizeKeyword,
  UPSC_SYLLABUS_CONCEPTS,
  type UPSCKeyword,
  type UserKeywordAttendance,
} from '../../../services/keywords';
import { isDemoHarnessMode, isLiveSession } from '../../../services/session';
import type { AppState } from '../../../store';

export interface SylTopic {
  n: string;
  c: number;
  a: number;
}

export interface AttendanceBreakdown {
  bank: number;
  ai: number;
  quiz: number;
  mains: number;
  total: number;
}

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

type SyllabusConcept = (typeof UPSC_SYLLABUS_CONCEPTS)[number];

const CONCEPT_BY_SLUG = new Map<string, SyllabusConcept>();
const CONCEPT_BY_LOWER = new Map<string, SyllabusConcept>();

const BASE_LIVE_GROUPS: SylItem[] = (() => {
  const map = new Map<string, { g: string; p: string; s: string; t: Array<[string, number]> }>();
  for (const concept of UPSC_SYLLABUS_CONCEPTS) {
    const slug = normalizeKeyword(concept.keyword);
    if (slug && !CONCEPT_BY_SLUG.has(slug)) {
      CONCEPT_BY_SLUG.set(slug, concept);
    }
    const lower = concept.keyword.trim().toLowerCase();
    if (lower && !CONCEPT_BY_LOWER.has(lower)) {
      CONCEPT_BY_LOWER.set(lower, concept);
    }
    const p = concept.paper.toLowerCase();
    const s = CONCEPT_CATEGORY_TO_SUBJ[concept.category] || 'polity';
    const key = `${p}::${concept.category}`;
    let group = map.get(key);
    if (!group) {
      group = { g: concept.category, p, s, t: [] };
      map.set(key, group);
    }
    group.t.push([concept.keyword, 1]);
  }
  return Array.from(map.values());
})();

let liveKeywordTotalsBySlug: Record<string, number> = {};

/** Cache live occurrence totals from `upsc_keywords` keyed by normalized slug. */
export function setLiveKeywordTotals(items: UPSCKeyword[]): void {
  const next: Record<string, number> = {};
  for (const item of items) {
    const occ = Math.max(1, item.totalOccurrences || 1);
    const idSlug = normalizeKeyword(item.id || '');
    const kwSlug = normalizeKeyword(item.keyword || '');
    if (idSlug) next[idSlug] = occ;
    if (kwSlug) next[kwSlug] = occ;
  }
  liveKeywordTotalsBySlug = next;
}

/** Look up live database occurrence total for a topic title or slug (defaults to 1). */
export function getLiveKeywordTotal(topicName: string): number {
  const slug = normalizeKeyword(topicName);
  return liveKeywordTotalsBySlug[slug] || 1;
}

/** Look up canonical UPSC_SYLLABUS_CONCEPTS metadata by title or normalized slug. */
export function findSyllabusConcept(topicName: string): SyllabusConcept | undefined {
  if (!topicName) return undefined;
  const lower = topicName.trim().toLowerCase();
  return CONCEPT_BY_LOWER.get(lower) || CONCEPT_BY_SLUG.get(normalizeKeyword(topicName));
}

/** Authoritative syllabus groups: UPSC_SYLLABUS_CONCEPTS when live, prototype SYL in demo mode. */
export function getSyllabusSource(live?: boolean): readonly SylItem[] {
  const isLive = live ?? (isLiveSession() && !isDemoHarnessMode());
  if (!isLive) return SYL;
  if (Object.keys(liveKeywordTotalsBySlug).length === 0) return BASE_LIVE_GROUPS;
  return BASE_LIVE_GROUPS.map(grp => ({
    ...grp,
    t: grp.t.map(([name]) => [name, getLiveKeywordTotal(name)] as const),
  }));
}

function findAttendanceRecord(
  topicName: string,
  attMap?: Record<string, UserKeywordAttendance>,
): UserKeywordAttendance | undefined {
  if (!attMap || !topicName) return undefined;
  if (attMap[topicName]) return attMap[topicName];
  const slug = normalizeKeyword(topicName);
  if (slug && attMap[slug]) return attMap[slug];
  const lower = topicName.trim().toLowerCase();
  for (const [k, rec] of Object.entries(attMap)) {
    if (
      k.trim().toLowerCase() === lower ||
      (slug && (normalizeKeyword(k) === slug || rec.keywordId === slug))
    ) {
      return rec;
    }
  }
  return undefined;
}

function findSylDoneValue(topicName: string, done?: Record<string, number>): number {
  if (!done || !topicName) return 0;
  if (typeof done[topicName] === 'number') return done[topicName];
  const slug = normalizeKeyword(topicName);
  if (slug && typeof done[slug] === 'number') return done[slug];
  const lower = topicName.trim().toLowerCase();
  for (const [k, val] of Object.entries(done)) {
    if (typeof val === 'number' && (k.trim().toLowerCase() === lower || (slug && normalizeKeyword(k) === slug))) {
      return val;
    }
  }
  return 0;
}

/** Resolve 4-channel attendance breakdown by normalized slug & title. */
export function getAttendanceBreakdown(
  topicName: string,
  attMap?: Record<string, UserKeywordAttendance>,
  done?: Record<string, number>,
): AttendanceBreakdown {
  const rec = findAttendanceRecord(topicName, attMap);
  if (rec) {
    const bank = rec.prelimsUnlimitedAttended ?? rec.prelimsAttended ?? 0;
    const ai = rec.aiPrelimsAttended ?? 0;
    const quiz = rec.quizSeriesAttended ?? 0;
    const mains = rec.mainsAttended ?? 0;
    const total = bank + ai + quiz + mains;
    if (total > 0) {
      return { bank, ai, quiz, mains, total };
    }
  }
  const fallback = findSylDoneValue(topicName, done);
  if (fallback > 0) {
    return { bank: fallback, ai: 0, quiz: 0, mains: 0, total: fallback };
  }
  return { bank: 0, ai: 0, quiz: 0, mains: 0, total: 0 };
}

/** sylAll (L7685) */
export const sylAll = (
  done: Record<string, number>,
  attMap?: Record<string, UserKeywordAttendance>,
): (SylTopic & { g: SylItem })[] => {
  const live = isLiveSession() && !isDemoHarnessMode();
  const source = getSyllabusSource(live);
  return source.flatMap(g =>
    g.t.map(([n, baseC]) => {
      const a = live ? getAttendanceBreakdown(n, attMap, done).total : done[n] || 0;
      const c = live ? Math.max(a, baseC) : baseC;
      return { n, c, a, g };
    }),
  );
};

/** sylStatus (L7686) — >= 90% (0.9) required for Covered */
export const sylStatus = (x: { a: number; c: number }): 'na' | 'cov' | 'pen' =>
  !x.a ? 'na' : x.c > 0 && x.a / x.c >= 0.9 ? 'cov' : 'pen';

/** `n.toLocaleString('en-IN')` for whole numbers (Indian digit grouping: 1,00,000). */
export function fmtIN(n: number): string {
  const s = String(Math.round(Math.abs(n)));
  const sign = n < 0 ? '-' : '';
  if (s.length <= 3) return sign + s;
  const last = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return sign + rest + ',' + last;
}

/** ring (L7322): the dash of the progress circle. */
export function ringDash(r: number, frac: number): string {
  const C = 2 * Math.PI * r;
  return `${(C * Math.max(0.02, Math.min(1, frac))).toFixed(1)} ${C.toFixed(1)}`;
}

/** `p.toUpperCase().replace('GS', 'GS ')` */
export const paperLabel = (p: string): string => p.toUpperCase().replace('GS', 'GS ');

/** The groups VIEWS.syllabus lists (L7893-L7894). */
export function sylGroups(
  s: Pick<AppState, 'syl' | 'sylDone'> & { attMap?: Record<string, UserKeywordAttendance> },
): { g: SylItem; gi: number; t: SylTopic[] }[] {
  const live = isLiveSession() && !isDemoHarnessMode();
  const source = getSyllabusSource(live);
  const Y = s.syl;
  const q = Y.q.trim().toLowerCase();
  const qSlug = q ? q.replace(/\s+/g, '-') : '';
  return source
    .map((g, gi) => ({
      g,
      gi,
      t: g.t
        .map(([n, baseC]) => {
          const a = live ? getAttendanceBreakdown(n, s.attMap, s.sylDone).total : s.sylDone[n] || 0;
          const c = live ? Math.max(a, baseC) : baseC;
          return { n, c, a };
        })
        .filter(
          x =>
            (Y.st === 'All' || sylStatus(x) === Y.st) &&
            (!q ||
              x.n.toLowerCase().includes(q) ||
              g.g.toLowerCase().includes(q) ||
              (live && normalizeKeyword(x.n).includes(qSlug))),
        ),
    }))
    .filter(x => x.t.length && (Y.p === 'All' || x.g.p === Y.p));
}
