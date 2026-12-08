import { doc, getDoc, updateDoc, collection, addDoc } from 'firebase/firestore';
import { db } from './firebase';
import { WEBSITE_BASE_URL } from './api';
import { getS, setS } from '../store';
import { formatDateShort } from './session';

export const CREDIT_COSTS = {
  mains: 3,
  xray: 5,
  pdfQuiz: 5,
  prelimsAi: 5,
  queryDb: 4,
  ocr: 2,
  urlExtract: 1,
  mentor: 1,
  noteMerge: 0.5,
  pdfNote: 3,
  aiNoteGen: 2,
  mindmap: 2,
} as const;

export function calculateStorageLimit(
  profile: { tier?: string; hasCloudNotes?: boolean; storageLimitBytes?: number } | null,
): number {
  if (!profile) return 0;
  const userTier = (profile.tier || 'free').toLowerCase();
  const baseLimit =
    userTier === 'ultimate' ? 2 * 1024 * 1024 * 1024 : userTier === 'pro' ? 1024 * 1024 * 1024 : 0;
  const extraStorage = profile.storageLimitBytes || (profile.hasCloudNotes ? 1024 * 1024 * 1024 : 0);
  return baseLimit + extraStorage;
}

export function formatPdfSplitCredits(fileSizeBytes: number): {
  sizeText: string;
  credits: number;
  badgeText: string;
  buttonText: string;
} {
  const safeBytes = Math.max(0, fileSizeBytes);
  const mb = safeBytes / (1024 * 1024);
  if (mb >= 1.0) {
    const formattedMB = mb.toFixed(1);
    const credits = Math.max(1, Math.round(mb));
    return {
      sizeText: `${formattedMB} MB`,
      credits,
      badgeText: `${formattedMB} MB · ${credits} Credit${credits > 1 ? 's' : ''} Required`,
      buttonText: `${credits} Credit${credits > 1 ? 's' : ''} for ${formattedMB} MB`,
    };
  }
  const formattedKB = Math.max(1, Math.round(safeBytes / 1024));
  return {
    sizeText: `${formattedKB} KB`,
    credits: 1,
    badgeText: `${formattedKB} KB · 1 Credit Required`,
    buttonText: '1 Credit for < 1 MB',
  };
}

/**
 * Deducts AI credits from Firestore `users/{uid}`, sends depleted-credit alert email when hitting 0,
 * logs receipt in `users/{uid}/credit_usage`, and updates Zustand `me.credits` + `me.ledger`.
 */
export async function deductCredit(
  userId: string,
  cost: number,
  featureName: string = 'Core API Generation',
): Promise<number> {
  if (!userId) throw new Error('User ID is missing');
  if (cost <= 0) return getS().me.credits;

  const userRef = doc(db, 'users', userId);
  const snap = await getDoc(userRef);

  if (!snap.exists()) {
    throw new Error('Credit profile missing. Please reload the dashboard.');
  }

  const userData = snap.data() as { credits?: number; email?: string; displayName?: string; zeroCreditsEmailSent?: boolean };
  const currentCredits = Number(userData.credits ?? 0);
  if (currentCredits < cost) {
    throw new Error('INSUFFICIENT_CREDITS');
  }

  const remainingBalance = Math.max(0, currentCredits - cost);

  await updateDoc(userRef, {
    credits: remainingBalance,
  });

  if (remainingBalance <= 0 && userData.email && !userData.zeroCreditsEmailSent) {
    fetch(`${WEBSITE_BASE_URL}/api/email/credits-depleted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: userData.email,
        userName: userData.displayName || '',
        userId,
        lastFeatureUsed: featureName,
      }),
    }).catch(() => {});
  }

  try {
    await addDoc(collection(db, 'users', userId, 'credit_usage'), {
      userId,
      cost,
      featureName,
      createdAt: Date.now(),
    });
  } catch {
    // Non-fatal telemetry write
  }

  setS(s => ({
    me: {
      ...s.me,
      credits: remainingBalance,
      ledger: [{ t: featureName, d: formatDateShort(), v: -cost }, ...s.me.ledger],
    },
  }));

  return remainingBalance;
}

export async function refundCredit(userId: string, amount: number, reason: string = 'Operation failed refund'): Promise<void> {
  if (!userId || amount <= 0) return;
  try {
    const userRef = doc(db, 'users', userId);
    const snap = await getDoc(userRef);
    const currentCredits = snap.exists()
      ? Number((snap.data() as { credits?: number }).credits ?? getS().me.credits)
      : getS().me.credits;
    const nextCredits = Math.max(0, currentCredits + amount);
    await updateDoc(userRef, {
      credits: nextCredits,
    });
    await addDoc(collection(db, 'users', userId, 'credit_usage'), {
      userId,
      cost: -amount,
      featureName: `Refund: ${reason}`,
      createdAt: Date.now(),
    }).catch(() => {});
    setS(s => ({
      me: {
        ...s.me,
        credits: s.me.credits + amount,
        ledger: [{ t: `Refund · ${reason}`, d: formatDateShort(), v: amount }, ...s.me.ledger],
      },
    }));
  } catch {
    // Best-effort refund
  }
}
