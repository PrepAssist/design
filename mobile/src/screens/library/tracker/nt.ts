// Notes Tracker v2 helpers (<script id="notes2js">, PrepAssist.html L10327-L10635), ported 1:1 over the store.
// NT / FOLDERS / OPTIONALS live in the store (S.NT …) and are replaced, never mutated.
import { doc, setDoc } from 'firebase/firestore';
import { FOLDERS as CORE_FOLDERS, OPT_C } from '../../../data/tracker';
import { toast } from '../../../navigation/nav';
import { getLiveCloudNotesMap } from '../../../services/bootstrap';
import { db } from '../../../services/firebase';
import { getMarkdownContent } from '../../../services/normalize-content';
import { getCurrentUid, isDemoHarnessMode, isLiveSession } from '../../../services/session';
import { getS, setS } from '../../../store';
import type { AppState } from '../../../store';
import type { NtNote } from '../../../store/slices/library';

export type Folder = readonly string[]; // [name, colour, key]

export type { NtNote };

const CORE_FOLDER_KEYS = new Set(CORE_FOLDERS.map(f => (f[2] || '').toLowerCase()));
const CORE_FOLDER_NAMES = new Set(CORE_FOLDERS.map(f => (f[0] || '').toLowerCase()));

/** Returns true if a folder belongs to the immutable 7 core UPSC subject folders. */
export function isCoreFolder(folderOrKey: Folder | string): boolean {
  if (typeof folderOrKey === 'string') {
    const low = folderOrKey.trim().toLowerCase();
    return CORE_FOLDER_KEYS.has(low) || CORE_FOLDER_NAMES.has(low);
  }
  const name = (folderOrKey[0] || '').trim().toLowerCase();
  const key = (folderOrKey[2] || '').trim().toLowerCase();
  return CORE_FOLDER_KEYS.has(key) || CORE_FOLDER_NAMES.has(name);
}

/** Deletes a user-created custom folder from store + Firestore (`customFolders` & `customSubjects`). Never deletes CORE_FOLDERS. */
export function deleteCustomFolder(f: Folder): boolean {
  if (!f || isCoreFolder(f)) return false;
  const targetName = (f[0] || '').trim();
  const targetKey = (f[2] || '').trim();
  const nextFolders = (getS().FOLDERS || []).filter(
    item => isCoreFolder(item) || (item[2] !== targetKey && item[0].toLowerCase() !== targetName.toLowerCase()),
  );
  const customOnlyFolders = nextFolders.filter(item => !isCoreFolder(item));
  const customSubjectNames = customOnlyFolders.map(item => item[0]);
  setS({ FOLDERS: nextFolders, folders: customOnlyFolders });
  const uid = getCurrentUid();
  if (uid && !isDemoHarnessMode() && isLiveSession()) {
    setDoc(
      doc(db, 'users', uid),
      { customFolders: customOnlyFolders, customSubjects: customSubjectNames },
      { merge: true },
    ).catch(() => {});
  }
  toast(`Folder “${targetName}” removed`, 'check');
  return true;
}

/** Infers canonical UPSC subject name from note/article text (`Mobile_App/screens/notes.tsx:301-409`). */
export function inferSubjectFromContent(text: string, fallbackSubject?: string): string {
  const resolveFallback = (): string => {
    if (!fallbackSubject) return 'Polity';
    const trimmed = fallbackSubject.trim();
    if (!trimmed) return 'Polity';
    const matched = CORE_FOLDERS.find(
      f => f[0].toLowerCase() === trimmed.toLowerCase() || f[2].toLowerCase() === trimmed.toLowerCase(),
    );
    return matched ? matched[0] : trimmed;
  };
  if (!text || !text.trim()) return resolveFallback();
  const lower = text.toLowerCase();

  if (
    lower.includes('constitution') ||
    lower.includes('parliament') ||
    lower.includes('fundamental right') ||
    lower.includes('article ') ||
    lower.includes('supreme court') ||
    lower.includes('judiciary') ||
    lower.includes('panchayat') ||
    lower.includes('governance') ||
    lower.includes('bill') ||
    lower.includes('amendment')
  ) {
    return 'Polity';
  }
  if (
    lower.includes('mughal') ||
    lower.includes('british') ||
    lower.includes('dynasty') ||
    lower.includes('revolt') ||
    lower.includes('independence') ||
    lower.includes('ancient') ||
    lower.includes('medieval') ||
    lower.includes('harappan') ||
    lower.includes('maurya') ||
    lower.includes('gandhi') ||
    lower.includes('chola') ||
    lower.includes('empire')
  ) {
    return 'History';
  }
  if (
    lower.includes('monsoon') ||
    lower.includes('climate') ||
    lower.includes('plateau') ||
    lower.includes('river') ||
    lower.includes('himalaya') ||
    lower.includes('soil') ||
    lower.includes('latitude') ||
    lower.includes('longitude') ||
    lower.includes('peninsula') ||
    lower.includes('glacier') ||
    lower.includes('cyclone')
  ) {
    return 'Geography';
  }
  if (
    lower.includes('gdp') ||
    lower.includes('inflation') ||
    lower.includes('rbi') ||
    lower.includes('fiscal') ||
    lower.includes('monetary') ||
    lower.includes('budget') ||
    lower.includes('banking') ||
    lower.includes('repo rate') ||
    lower.includes('tax') ||
    lower.includes('exports') ||
    lower.includes('deficit')
  ) {
    return 'Economy';
  }
  if (
    lower.includes('pollution') ||
    lower.includes('biodiversity') ||
    lower.includes('wetland') ||
    lower.includes('wildlife') ||
    lower.includes('national park') ||
    lower.includes('unfccc') ||
    lower.includes('cop2') ||
    lower.includes('endangered') ||
    lower.includes('ecosystem') ||
    lower.includes('forest')
  ) {
    return 'Environment';
  }
  if (
    lower.includes('temple') ||
    lower.includes('sculpture') ||
    lower.includes('architecture') ||
    lower.includes('painting') ||
    lower.includes('dance') ||
    lower.includes('music') ||
    lower.includes('buddhism') ||
    lower.includes('jainism') ||
    lower.includes('monument') ||
    lower.includes('unesco') ||
    lower.includes('craft')
  ) {
    return 'Art & Culture';
  }
  if (
    lower.includes('satellite') ||
    lower.includes('isro') ||
    /\bai\b/.test(lower) ||
    lower.includes('artificial intelligence') ||
    lower.includes('semiconductor') ||
    lower.includes('nuclear') ||
    lower.includes('biotechnology') ||
    lower.includes('space') ||
    lower.includes('defense') ||
    lower.includes('defence') ||
    lower.includes('missile') ||
    lower.includes('quantum')
  ) {
    return 'Science & Tech';
  }
  return resolveFallback();
}

/** NT as the store holds it: the generated rows with `ts` resolved to its captured value. */
export const ntOf = (s: Pick<AppState, 'NT'> = getS()): Readonly<Record<string, readonly NtNote[]>> => s.NT || {};

/** allNotes (L10440) */
export const allNotes = (s: Pick<AppState, 'NT'> = getS()): NtNote[] => {
  const seen = new Set<string>();
  const out: NtNote[] = [];
  for (const list of Object.values(ntOf(s))) {
    if (!Array.isArray(list)) continue;
    for (const n of list) {
      if (!n || (n.id && seen.has(n.id))) continue;
      if (n.id) seen.add(n.id);
      out.push(n);
    }
  }
  return out;
};
/** noteBy (L10441) */
export const noteBy = (id: string, s: Pick<AppState, 'NT'> = getS()): NtNote | undefined => allNotes(s).find(n => n.id === id);

/** fold (L10442) */
export function fold(name: string, s: Pick<AppState, 'FOLDERS' | 'optional'> = getS()): Folder {
  const nm = name || '';
  return (s.FOLDERS || []).find(f => f[0] === nm) || (nm && nm === s.optional ? [nm, OPT_C, 'opt:' + nm] : [nm || 'Notes', '#6C5DD3', 'x-' + nm]);
}
/** foldKey (L10443) */
export function foldKey(k: string, s: Pick<AppState, 'FOLDERS'> = getS()): Folder {
  const key = k || '';
  return (s.FOLDERS || []).find(f => f[2] === key) || (key.startsWith('opt:') ? [key.slice(4), OPT_C, key] : ['Notes', '#6C5DD3', key]);
}
/** notesOf (L10444) without the side effect: reading never creates a key here (see ensureKey). */
export const notesOf = (k: string, s: Pick<AppState, 'NT'> = getS()): readonly NtNote[] => (Array.isArray(ntOf(s)[k]) ? ntOf(s)[k] : []);
/** `NT[k] || (NT[k] = [])`: the write half of notesOf. */
export function ensureKey(k: string): void {
  if (!ntOf()[k]) setS(s => ({ NT: { ...s.NT, [k]: [] } }));
}
/** upsOf (L10445) */
export const upsOf = (k: string, s: Pick<AppState, 'NT'> = getS(), viewedAt?: number): number =>
  notesOf(k, s).reduce((a, n) => {
    const cnt = n?.ups?.length ?? 0;
    if (cnt === 0) return a;
    if (viewedAt && viewedAt > 0) {
      const noteTs = getNoteUpdateTimestamp(n);
      if (noteTs > 0 && noteTs <= viewedAt) return a;
    }
    return a + cnt;
  }, 0);
/** ntTotal (L10446) */
export const ntTotal = (s: Pick<AppState, 'NT'> = getS()): number => allNotes(s).reduce((a, n) => a + (n?.ups?.length ?? 0), 0);

/** Effective timestamp for unread comparison (`lastSyncedAt` or `ts`). */
export function getNoteUpdateTimestamp(n: NtNote): number {
  const raw = getLiveCloudNotesMap()?.[n.id];
  const synced = raw && typeof raw.lastSyncedAt === 'number' ? raw.lastSyncedAt : 0;
  return Math.max(typeof n.ts === 'number' ? n.ts : 0, synced);
}

/** Shared unread predicate used identically across `TrackerScreen` and `TrackerInboxSheet`. */
export function isNoteUnread(
  n: NtNote,
  s: Pick<AppState, 'FOLDERS' | 'subjectViewedAt'> = getS(),
): boolean {
  if ((n?.ups?.length ?? 0) === 0) return false;
  if (!isLiveSession() || isDemoHarnessMode()) return true;
  const F = foldKey(n.s, s);
  const viewedAt = s.subjectViewedAt?.[F[0]] || s.subjectViewedAt?.[n.s] || s.subjectViewedAt?.[F[2]] || 0;
  if (!viewedAt || viewedAt <= 0) return true;
  const noteTs = getNoteUpdateTimestamp(n);
  return noteTs <= 0 || noteTs > viewedAt;
}

/** Notes with unread updates, sorted by update count descending (shared by `TrackerScreen` and `TrackerInboxSheet`). */
export function unreadNotes(
  s: Pick<AppState, 'NT' | 'FOLDERS' | 'subjectViewedAt'> = getS(),
): NtNote[] {
  return allNotes(s)
    .filter(n => isNoteUnread(n, s))
    .sort((a, b) => (b.ups?.length ?? 0) - (a.ups?.length ?? 0));
}

/** Unread update count for a single folder key `k`. */
export function unreadUpsOf(
  k: string,
  s: Pick<AppState, 'NT' | 'FOLDERS' | 'subjectViewedAt'> = getS(),
): number {
  return notesOf(k, s).reduce((a, n) => (isNoteUnread(n, s) ? a + (n?.ups?.length ?? 0) : a), 0);
}

/** Total unread update count across all notes (`TrackerScreen` hero + `TrackerInboxSheet`). */
export function unreadNtTotal(
  s: Pick<AppState, 'NT' | 'FOLDERS' | 'subjectViewedAt'> = getS(),
): number {
  return unreadNotes(s).reduce((a, n) => a + (n?.ups?.length ?? 0), 0);
}

/** Persists `subjectViewedAt[subject]` to store and `users/{uid}` in Firestore when live. */
export function markSubjectViewed(subjectName: string, folderKey?: string): void {
  if (!isLiveSession() || isDemoHarnessMode() || !subjectName) return;
  const ts = Date.now();
  setS(s => ({
    subjectViewedAt: {
      ...s.subjectViewedAt,
      [subjectName]: ts,
      ...(folderKey ? { [folderKey]: ts } : {}),
    },
  }));
  const uid = getCurrentUid();
  if (uid) {
    setDoc(doc(db, 'users', uid), { subjectViewedAt: { [subjectName]: ts } }, { merge: true }).catch(() => {});
  }
}

/** Replace one note (n.x = … in the HTML). */
export function updateNote(id: string, f: (n: NtNote) => Partial<NtNote>): void {
  setS(s => {
    const NT = ntOf(s);
    const out: Record<string, readonly NtNote[]> = {};
    for (const [k, list] of Object.entries(NT)) {
      out[k] = (Array.isArray(list) ? list : []).map(n => (n.id === id ? { ...n, ...f(n) } : n));
    }
    return { NT: out };
  });
}

/** sorted (L10489-L10493) */
export function sorted(k: string, sort: string, s: Pick<AppState, 'NT'> = getS()): NtNote[] {
  const l = [...notesOf(k, s)];
  if (sort === 'az') l.sort((a, b) => a.t.localeCompare(b.t));
  else if (sort === 'star') return l.filter(n => n.star).sort((a, b) => b.ts - a.ts);
  else l.sort((a, b) => b.ts - a.ts);
  return l;
}

/** nnSubjects (L10537) */
export const nnSubjects = (s: Pick<AppState, 'FOLDERS' | 'optional'> = getS()): Folder[] => [
  ...s.FOLDERS,
  ...(s.optional ? [[s.optional, OPT_C, 'opt:' + s.optional]] : []),
];

/** The search of ntSearch (L10468-L10475), extended to search full `rawCloudNotesCache` content when live. */
export function search(v: string, s: Pick<AppState, 'NT' | 'FOLDERS'> = getS()): { q: string; fs: Folder[]; ns: NtNote[] } {
  const q = (v || '').trim().toLowerCase().replace(/^#/, '');
  const fs = (s.FOLDERS || []).filter(f => (f[0] || '').toLowerCase().includes(q));
  const live = isLiveSession() && !isDemoHarnessMode();
  const rawMap = live ? getLiveCloudNotesMap() || {} : {};
  const ns = allNotes(s)
    .filter(n => {
      const raw = rawMap[n.id];
      const fullContent = raw ? getMarkdownContent(raw.content || '') : '';
      const plainContent = fullContent.replace(/<[^>]*>?/gm, '').replace(/[#*_`>-]/g, ' ');
      const haystack = [
        n.t || '',
        n.p || '',
        raw?.subject || '',
        fullContent,
        plainContent,
        Array.isArray(n.tags) ? n.tags.join(' ') : '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    })
    .slice(0, 12);
  return { q, fs, ns };
}

/** `[...new Set(n.ups.map(x => x.src.s))]` */
export const srcNames = (n: NtNote): string[] => [
  ...new Set((n?.ups || []).map(x => x?.src?.s || '').filter(Boolean)),
];
