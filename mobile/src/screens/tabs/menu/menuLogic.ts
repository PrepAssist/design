// Source: PrepAssist.html L7684-L7697 (mAct, sylAll, vaultMB, mStat), L7179-L7184 (caPool for today), L7715-L7720 (menuBody search)
// Pure logic of the Menu tab.
import { ANSWERBANK, MT, NOTES, NOTESYS, SYL } from '../../../data';
import type { DocsItem } from '../../../data';
import { isoD, today } from '../../../env/clock';
import {
  computeLiveSyllabusStats,
  getLiveCloudNotesMap,
  getLiveCurrentAffairs,
  getLiveMainsQuestions,
  getLiveNotesSystem,
} from '../../../services/bootstrap';
import { getCloudNoteWeight } from '../../../services/cloud_notes';
import { CREDIT_COSTS } from '../../../services/credits';
import { isDemoHarnessMode, isLiveSession } from '../../../services/session';

/** mAct(id) L7684 */
export const mAct = (id: string): string => MT[id].act || 'push:' + id;

/** vaultMB() L7687 */
export function vaultMB(docs: readonly DocsItem[]): number {
  return docs.reduce((s, d) => s + (parseFloat((d.m.match(/([\d.]+) MB/) || ['', '1.5'])[1]) || 1.5), 0);
}

/** caPool(isoD(TODAY)) is always the fixed list of today's eight stories (L7180). */
const TODAY_POOL = ['c1', 'c2', 'c3', 'c4', 'a2', 'a4', 'a7', 'a6'];

export interface MStatInput {
  pqbDone: number;
  tqLib: number;
  sylDone: Record<string, number>;
  saved: number;
  savedLinks: number;
  docs: readonly DocsItem[];
  maps: number;
  xsc?: number;
  nt?: Readonly<Record<string, readonly unknown[]>>;
  liveMode?: boolean;
}

/** mStat(id) L7688-L7696 */
export function mStat(id: string, x: MStatInput): string {
  const live = x.liveMode ?? (isLiveSession() && !isDemoHarnessMode());
  const all = SYL.flatMap(g => g.t.map(([n]) => x.sylDone[n] || 0));
  const liveCloudMB = live
    ? Object.values(getLiveCloudNotesMap() || {}).reduce(
        (sum, n) => sum + getCloudNoteWeight(n),
        0,
      ) /
      (1024 * 1024)
    : vaultMB(x.docs);
  const trackerCount = live
    ? Object.values(x.nt || {}).reduce(
        (sum, list) => sum + (Array.isArray(list) ? list.length : 0),
        0,
      )
    : NOTES.length;
  const sylPct = live
    ? computeLiveSyllabusStats(x.sylDone).overallPct
    : Math.round((all.filter(a => a).length / all.length) * 100);

  const map: Record<string, string> = {
    pqb: `${x.pqbDone} solved`,
    testquiz: `${x.tqLib} in library`,
    answerbank: `${live ? getLiveMainsQuestions().length : ANSWERBANK.length} questions`,
    mains: live ? `${CREDIT_COSTS.mains} credits` : '20 credits',
    current: `${live ? getLiveCurrentAffairs(isoD(today())).length : TODAY_POOL.length} today`,
    notesys: `${live ? getLiveNotesSystem().length : NOTESYS.length} compendiums`,
    syllabus: `${sylPct}% started`,
    saved: `${x.saved + x.savedLinks} saved`,
    upload: 'PDF · DOCX · JPG',
    cloud: `${liveCloudMB.toFixed(1)} MB used`,
    tracker: `${trackerCount} notes`,
    querydb: `${CREDIT_COSTS.queryDb} credits`,
    mindmaps: `${x.maps} saved`,
    xrayhome: `${x.xsc ?? 0} ${(x.xsc ?? 0) === 1 ? 'scan' : 'scans'}`,
  };
  return map[id];
}

/** The search of menuBody L7717-L7718: ids whose name + description contain the query (ignoring hyphens). */
export function menuHits(q: string): string[] {
  const s = q.trim().toLowerCase();
  const sNorm = s.replace(/-/g, '');
  return Object.keys(MT).filter(id => {
    const hay = (MT[id].n + ' ' + MT[id].d).toLowerCase();
    return hay.includes(s) || hay.replace(/-/g, '').includes(sNorm);
  });
}
