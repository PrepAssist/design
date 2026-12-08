import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';

/**
 * Continuous progress curve from `usePipelineProgress.ts`:
 * rises responsive early (0->28% in 15s) and smoothly approaches 98.8% without freezing.
 */
export function calculateContinuousProgress(elapsedSeconds: number): number {
  if (elapsedSeconds <= 0) return 0;
  if (elapsedSeconds <= 2.5) return (elapsedSeconds / 2.5) * 12;
  if (elapsedSeconds <= 15) return 12 + ((elapsedSeconds - 2.5) / 12.5) * 16;
  if (elapsedSeconds <= 35) return 28 + ((elapsedSeconds - 15) / 20) * 24;
  if (elapsedSeconds <= 65) return 52 + ((elapsedSeconds - 35) / 30) * 22;
  if (elapsedSeconds <= 95) return 74 + ((elapsedSeconds - 65) / 30) * 14;
  if (elapsedSeconds <= 130) return 88 + ((elapsedSeconds - 95) / 35) * 6;
  if (elapsedSeconds <= 180) return 94 + ((elapsedSeconds - 130) / 50) * 3;
  const extra = elapsedSeconds - 180;
  return Math.min(98.8, 97 + (1 - Math.exp(-extra / 60)) * 1.8);
}

export interface ContinuousProgressHandle {
  pushExternal: (pct: number) => void;
  stop: () => void;
}

export function startContinuousProgress(
  onTick: (percent: number, elapsedSeconds: number) => void,
  intervalMs = 250,
): ContinuousProgressHandle {
  const startedAt = Date.now();
  let maxReached = 0;

  const timer = setInterval(() => {
    const elapsedSec = (Date.now() - startedAt) / 1000;
    const computed = calculateContinuousProgress(elapsedSec);
    maxReached = Math.max(maxReached, computed);
    onTick(Math.round(maxReached), Math.floor(elapsedSec));
  }, intervalMs);

  return {
    pushExternal: (pct: number) => {
      if (pct > maxReached && pct < 100) {
        maxReached = Math.min(99, pct);
        onTick(Math.round(maxReached), Math.floor((Date.now() - startedAt) / 1000));
      }
    },
    stop: () => {
      clearInterval(timer);
    },
  };
}

export interface ExtractionJobSnapshot {
  progress?: number;
  status?: string;
  state?: string;
  extracted_text?: string;
  extracted_title?: string;
  chunks?: Record<string, string>;
  splits?: Array<{ subject: string; content: string }>;
  error?: string;
}

export function subscribeExtractionJob(
  jobId: string,
  onUpdate: (data: ExtractionJobSnapshot) => void,
): () => void {
  if (!jobId) return () => {};
  try {
    return onSnapshot(
      doc(db, 'extraction_jobs', jobId),
      snap => {
        if (snap.exists()) {
          onUpdate(snap.data() as ExtractionJobSnapshot);
        }
      },
      () => {},
    );
  } catch {
    return () => {};
  }
}
