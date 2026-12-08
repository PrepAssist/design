// Source: PrepAssist.html L7684 (mAct), L7687 (vaultMB), L8248 (lxStat), L9726 (subN), L9856 (seenN), L10438-L10444 (allNotes, foldKey, notesOf, upsOf, ntTotal), L10573-L10576 (ntPeek data)
// Pure logic the Learn tab reads. PRIVATE COPIES of library-area helpers (vaultMB, ntTotal, allNotes, foldKey,
// notesOf, upsOf, subN, seenN) and of the Menu's mAct: they read the store fields the library area owns
// (DOCS, NT, FOLDERS, optional, xr, x4, XSC) and are to be merged with the library's copies later.
import { MT, NOTESYS, OPT_C, X4SUB } from '../../../data';
import type { DocsItem, NtValueItem, XscItem } from '../../../data';
import { getLiveCloudNotesMap, getLiveNotesSystem } from '../../../services/bootstrap';
import { getCloudNoteWeight } from '../../../services/cloud_notes';
import { isDemoHarnessMode, isLiveSession } from '../../../services/session';
import type { NtNote } from '../../../store/slices/library';

/** vaultMB() L7687 */
export function vaultMB(docs: readonly DocsItem[]): number {
  return (docs || []).reduce((s, d) => {
    const m = (d?.m || '').match(/([\d.]+) MB/);
    return s + (parseFloat(m ? m[1] : '1.5') || 1.5);
  }, 0);
}

/** Live Cloud Vault size in MB computed from exact CloudNote byte weights. */
export function liveVaultMB(): number {
  const rawMap = getLiveCloudNotesMap();
  const totalBytes = Object.values(rawMap || {}).reduce((sum, n) => sum + getCloudNoteWeight(n), 0);
  return totalBytes / (1024 * 1024);
}

type NT = Readonly<Record<string, readonly (NtValueItem | NtNote)[]>>;

/** allNotes() L10438 */
export const allNotes = (nt: NT): (NtValueItem | NtNote)[] =>
  Object.values(nt || {}).flatMap(list => (Array.isArray(list) ? list : []));
/** ntTotal() L10444 */
export const ntTotal = (nt: NT): number => allNotes(nt).reduce((a, n) => a + (n?.ups?.length ?? 0), 0);
/** foldKey(k) L10441 */
export function foldKey(folders: readonly (readonly string[])[], k: string): readonly string[] {
  const key = k || '';
  return (folders || []).find(f => f[2] === key) || (key.startsWith('opt:') ? [key.slice(4), OPT_C, key] : ['Notes', '#6C5DD3', key]);
}
/** notesOf(k) L10442 (the HTML also creates the empty folder; reading it is enough here) */
export const notesOf = (nt: NT, k: string): readonly (NtValueItem | NtNote)[] => (Array.isArray(nt?.[k]) ? nt[k] : []);
/** upsOf(k) L10443 */
export const upsOf = (nt: NT, k: string, viewedAt?: number): number =>
  notesOf(nt, k).reduce((a, n) => {
    const cnt = n?.ups?.length ?? 0;
    if (cnt === 0) return a;
    if (viewedAt && viewedAt > 0) {
      const noteTs = 'ts' in n && typeof n.ts === 'number' ? n.ts : 0;
      if (noteTs > 0 && noteTs <= viewedAt) return a;
    }
    return a + cnt;
  }, 0);

/** subN(k) L9726 */
export const subN = (k: string): string => (X4SUB.find(s => s[0] === k) || [k, k])[1];
/** seenN(sc) L9856 */
export const seenN = (sc: XscItem | undefined, seen: Readonly<Record<string, number>>): number =>
  (sc?.ins ?? []).filter((_, i) => seen[(sc?.id || '') + ':' + i]).length;

/** mAct(id) L7684 */
export const mAct = (id: string): string => MT[id]?.act || 'push:' + id;

export interface LxStatInput {
  nt: NT;
  xrDone: Readonly<Record<string, number>>;
  docs: readonly DocsItem[];
  xsc?: readonly XscItem[];
}
/** lxStat(k) L8248 */
export function lxStat(k: string, s: LxStatInput): string {
  const live = isLiveSession() && !isDemoHarnessMode();
  switch (k) {
    case 'notes':
      return `${live ? getLiveNotesSystem().length : NOTESYS.length} compendiums`;
    case 'tracker':
      return `${ntTotal(s.nt)} updates waiting`;
    case 'xray': {
      const doneSum = Object.values(s.xrDone || {}).reduce((a, b) => a + b, 0);
      const count = live
        ? doneSum || (s.xsc || []).reduce((sum, sc) => sum + (Array.isArray(sc?.ins) ? sc.ins.length : 0), 0)
        : doneSum;
      return `${count} PYQ lines`;
    }
    case 'cloud': {
      const mb = live ? liveVaultMB() : vaultMB(s.docs);
      return `${mb > 0 && mb < 1 && live ? mb.toFixed(1) : mb.toFixed(0)} MB stored`;
    }
    default:
      return '';
  }
}

export interface PeekRow {
  id: string;
  folder: readonly string[];
  t: string;
  line: string;
}
export interface Peek {
  total: number;
  withUps: number;
  notes: number;
  sources: [string, number][];
  rows: PeekRow[];
}
/** The data of ntPeek() L10573-L10589 */
export function ntPeek(nt: NT, folders: readonly (readonly string[])[]): Peek {
  const L = allNotes(nt);
  // Array.prototype.sort is stable: ties keep their order, as in the HTML
  const W = L.filter(n => (n?.ups?.length ?? 0) > 0).sort((a, b) => (b.ups?.length ?? 0) - (a.ups?.length ?? 0));
  const src: Record<string, number> = {};
  W.forEach(n =>
    (n.ups || []).forEach(u => {
      const sName = u?.src?.s || 'Update';
      src[sName] = (src[sName] || 0) + 1;
    }),
  );
  return {
    total: ntTotal(nt),
    withUps: W.length,
    notes: L.length,
    sources: Object.entries(src).sort((a, b) => b[1] - a[1]),
    rows: W.slice(0, 3).map(n => {
      const ups = n.ups || [];
      const ss = [...new Set(ups.map(u => u?.src?.s || 'Update').filter(Boolean))];
      return {
        id: n.id,
        folder: foldKey(folders, n.s),
        t: n.t || 'Untitled Note',
        line: `${ups.length} new · ${ss.slice(0, 2).join(', ')}${ss.length > 2 ? ' +' + (ss.length - 2) : ''}`,
      };
    }),
  };
}

/** color-mix(in srgb, a p%, b) for #RRGGBB inputs; b may be 'transparent'. */
export function mix(a: string, p: number, b: string): string {
  const pa = hex(a);
  if (b === 'transparent') return `rgba(${pa[0]}, ${pa[1]}, ${pa[2]}, ${p})`;
  const pb = hex(b);
  const c = pa.map((v, i) => Math.round(v * p + pb[i] * (1 - p)));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}
function hex(h: string): [number, number, number] {
  const s = (h || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(s)) {
    return [parseInt(s[0] + s[0], 16), parseInt(s[1] + s[1], 16), parseInt(s[2] + s[2], 16)];
  }
  if (/^[0-9a-f]{6}$/i.test(s)) {
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }
  return [108, 93, 211];
}
