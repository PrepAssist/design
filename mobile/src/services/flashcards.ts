import { collection, doc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import type { FlashItem } from '../data/home';

export interface FirestoreFlashcard {
  id: string;
  topic: string;
  frontText: string;
  backText: string;
  language: 'English' | 'Hindi';
  userId?: string;
  createdAt?: unknown;
}

export type FlashcardRating = 'again' | 'hard' | 'good' | 'easy';

export interface FlashcardProgressRecord {
  cardId: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  dueAt: number;
  lastRated: FlashcardRating;
}

export interface LiveFlashItem extends FlashItem {
  readonly id?: string;
  readonly topic?: string;
  readonly language?: 'English' | 'Hindi';
}

function toTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  const obj = ts as { toMillis?: () => number; seconds?: number };
  if (typeof obj.toMillis === 'function') return obj.toMillis();
  if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  return 0;
}

export async function fetchFlashcards(
  language: 'English' | 'Hindi' = 'English',
  limitCount: number = 30,
  userId?: string,
): Promise<FirestoreFlashcard[]> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const q = query(collection(db, 'flashcards'), where('language', '==', language), limit(limitCount));
    const globalSnap = await Promise.race([
      getDocs(q),
      new Promise<null>(res => {
        timeoutId = setTimeout(() => res(null), 2000);
      }),
    ]).finally(() => {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    });

    const cards: FirestoreFlashcard[] = [];
    if (globalSnap && 'docs' in globalSnap) {
      const globalCards: FirestoreFlashcard[] = [];
      for (const d of globalSnap.docs) {
        const data = d.data();
        globalCards.push({
          id: d.id,
          topic: String(data.topic || 'Polity'),
          frontText: String(data.frontText ?? data.question ?? data.front ?? ''),
          backText: String(data.backText ?? data.answer ?? data.back ?? ''),
          language: data.language === 'Hindi' ? 'Hindi' : 'English',
          createdAt: data.createdAt,
        });
      }
      globalCards.sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
      cards.push(...globalCards.slice(0, limitCount));
    }

    if (userId) {
      const userSnap = await getDocs(collection(db, 'users', userId, 'flashcards')).catch(() => null);
      if (userSnap) {
        const userCards: FirestoreFlashcard[] = [];
        for (const d of userSnap.docs) {
          const data = d.data();
          userCards.push({
            id: d.id,
            userId,
            topic: String(data.topic || 'X-Ray Card'),
            frontText: String(data.frontText ?? data.question ?? data.front ?? ''),
            backText: String(data.backText ?? data.answer ?? data.back ?? ''),
            language: data.language === 'Hindi' ? 'Hindi' : 'English',
            createdAt: data.createdAt,
          });
        }
        userCards.sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
        cards.unshift(...userCards);
      }
    }
    return cards;
  } catch {
    return [];
  }
}

export async function saveUserFlashcard(
  userId: string,
  card: { topic: string; frontText: string; backText: string; language?: 'English' | 'Hindi' },
): Promise<string> {
  const id = 'fc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  await setDoc(doc(db, 'users', userId, 'flashcards', id), {
    ...card,
    language: card.language || 'English',
    userId,
    createdAt: serverTimestamp(),
  });
  return id;
}

export async function recordFlashcardReview(
  userId: string,
  cardId: string,
  rating: FlashcardRating,
  prev?: FlashcardProgressRecord,
): Promise<FlashcardProgressRecord> {
  const prevReps = prev?.repetitions ?? 0;
  const prevEase = prev?.easeFactor ?? 2.5;
  const prevDays = prev?.intervalDays ?? 3;

  let reps: number;
  let ease: number;
  let intervalDays: number;

  if (rating === 'again') {
    reps = 0;
    ease = Math.max(1.3, prevEase - 0.3);
    intervalDays = 1;
  } else if (rating === 'hard') {
    reps = prevReps + 1;
    ease = Math.max(1.3, prevEase - 0.15);
    intervalDays = reps === 1 ? 1 : Math.max(2, Math.round(prevDays * 1.2));
  } else if (rating === 'easy') {
    reps = prevReps + 1;
    ease = Math.max(1.3, prevEase + 0.25);
    intervalDays = reps === 1 ? 4 : Math.round(prevDays * ease * 1.3);
  } else {
    reps = prevReps + 1;
    ease = Math.max(1.3, prevEase + 0.1);
    intervalDays = reps === 1 ? 1 : reps === 2 ? 3 : Math.round(prevDays * ease);
  }

  const next: FlashcardProgressRecord = {
    cardId,
    repetitions: reps,
    intervalDays,
    easeFactor: ease,
    dueAt: Date.now() + intervalDays * 24 * 60 * 60 * 1000,
    lastRated: rating,
  };
  await setDoc(
    doc(db, 'users', userId, 'flashcard_progress', cardId),
    { ...next, updatedAt: serverTimestamp() },
    { merge: true },
  ).catch(() => {});
  return next;
}

export function mapFlashcardsToDeck(cards: FirestoreFlashcard[], fallbackDeck: readonly FlashItem[]): LiveFlashItem[] {
  if (!cards || cards.length === 0) return [...fallbackDeck];
  return cards.map(c => {
    const topicLower = c.topic.toLowerCase();
    const s = topicLower.includes('eco')
      ? 'eco'
      : topicLower.includes('hist')
        ? 'history'
        : topicLower.includes('geo')
          ? 'geo'
          : topicLower.includes('env')
            ? 'env'
            : topicLower.includes('ir') || topicLower.includes('internat')
              ? 'ir'
              : topicLower.includes('eth')
                ? 'ethics'
                : topicLower.includes('sci') || topicLower.includes('tech') || topicLower.includes('s&t')
                  ? 'snt'
                  : 'polity';
    return {
      id: c.id,
      topic: c.topic,
      language: c.language,
      s,
      en: [c.frontText, c.backText],
      hi: [c.frontText, c.backText],
    };
  });
}
