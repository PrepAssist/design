/**
 * Wave readiness gates for E2E regression tracking (`__tests__/e2e/**`).
 *
 * - Wave 1 existing implementations execute immediately (`it(...)`).
 * - Parity contracts awaiting Wave 1 M1 merge or Wave 2/3 (`M2`, `M3`, `M4`, `M5`) automatically
 *   activate when their milestone sentinel lands in `src/`, OR can be forced ON across the entire
 *   suite with `PREPASSIST_E2E_WAVE=all`.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

export type MilestoneId = 'M1' | 'M2' | 'M3' | 'M4' | 'M5';

const MOBILE_ROOT = path.resolve(__dirname, '../../..');

function hasSrcFile(relPath: string): boolean {
  return fs.existsSync(path.join(MOBILE_ROOT, relPath));
}

function srcContains(relPath: string, snippet: string): boolean {
  const full = path.join(MOBILE_ROOT, relPath);
  if (!fs.existsSync(full)) return false;
  return fs.readFileSync(full, 'utf8').includes(snippet);
}

export function isMilestoneReady(milestone: MilestoneId): boolean {
  const envWave = (process.env.PREPASSIST_E2E_WAVE || '').trim().toLowerCase();
  if (envWave === 'all' || envWave.split(',').includes(milestone.toLowerCase())) {
    return true;
  }
  switch (milestone) {
    case 'M1':
      return (
        srcContains('src/navigation/routes.ts', "'vaultChat'") &&
        hasSrcFile('src/sheets/library/ShareIntentSheet.tsx') &&
        srcContains('src/services/credits.ts', 'aiNoteGen') &&
        srcContains('src/services/pushNotifications.ts', 'normalizeRoute')
      );
    case 'M2':
      return (
        srcContains('src/screens/study/maps/handlers.ts', 'validateArticleContent') &&
        srcContains('src/services/studyHelpers.ts', 'deleteCalendarSessionFromFirestore')
      );
    case 'M3':
      return (
        hasSrcFile('src/services/vaultChat.ts') &&
        srcContains('src/services/notes-system.ts', 'NOTE_SUBJECTS') &&
        srcContains('src/screens/library/tracker/nt.ts', 'inferSubjectFromContent')
      );
    case 'M4':
      return (
        srcContains('src/services/api.ts', 'processNewspaperAPI') &&
        srcContains('src/screens/library/xray/x4Actions.ts', 'x4PickPdfWithRange')
      );
    case 'M5':
      return (
        srcContains('src/services/quizHelpers.ts', 'computeWeakAreas') ||
        srcContains('src/services/quiz.ts', 'computeWeakAreas') ||
        srcContains('src/screens/practice/logic/quiz.ts', 'computeWeakAreas')
      );
    default:
      return false;
  }
}

export function waveIt(milestone: MilestoneId, title: string, fn: () => unknown): void {
  const runner = () => fn() as Promise<unknown>;
  if (isMilestoneReady(milestone)) {
    it(`[${milestone}] ${title}`, runner);
  } else {
    it.skip(`[PENDING-${milestone}] ${title}`, runner);
  }
}

export function safeRequireSrc<T = Record<string, unknown>>(relFromSrc: string): T | null {
  try {
    return require(`../../../src/${relFromSrc}`) as T;
  } catch {
    return null;
  }
}

describe('E2E setup contract: waveGates', () => {
  it('evaluates milestone sentinels deterministically without crashing', () => {
    const m1 = isMilestoneReady('M1');
    const m2 = isMilestoneReady('M2');
    const m3 = isMilestoneReady('M3');
    const m4 = isMilestoneReady('M4');
    const m5 = isMilestoneReady('M5');
    expect([typeof m1, typeof m2, typeof m3, typeof m4, typeof m5]).toEqual([
      'boolean',
      'boolean',
      'boolean',
      'boolean',
      'boolean',
    ]);
  });
});
