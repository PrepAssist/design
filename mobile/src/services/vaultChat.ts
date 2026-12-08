import { addDoc, collection, getDocs, query, serverTimestamp } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import type { VaultChatMessage } from '../store/slices/library';
import { API_BASE_URL } from './api';
import { auth, db } from './firebase';

export type RagHistoryItem = { role: 'user' | 'assistant'; content: string };

export type RagParams = {
  question: string;
  documentTitle: string;
  documentNotes?: string;
  retrievedChunks?: string[];
  documentText?: string;
  history?: RagHistoryItem[];
};

const K1 = 1.5;
const B = 0.75;

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length > 1);
}

function getMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  const obj = ts as { toMillis?: () => number; seconds?: number };
  if (typeof obj.toMillis === 'function') return obj.toMillis();
  if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  return 0;
}

/**
 * Splits raw document text into paragraph/sentence chunks suitable for BM25 retrieval.
 */
export function splitTextIntoChunks(text: string, maxChunkChars = 900): string[] {
  const clean = (text || '').trim();
  if (!clean) return [];
  const paragraphs = clean.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let buf = '';
  for (const para of paragraphs) {
    if (para.length > maxChunkChars) {
      if (buf) {
        chunks.push(buf);
        buf = '';
      }
      for (let i = 0; i < para.length; i += maxChunkChars) {
        chunks.push(para.slice(i, i + maxChunkChars));
      }
      continue;
    }
    if (buf && buf.length + 2 + para.length > maxChunkChars) {
      chunks.push(buf);
      buf = para;
    } else {
      buf = buf ? `${buf}\n\n${para}` : para;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

/**
 * Ranks document chunks against a query using Okapi BM25 (K1 = 1.5, B = 0.75).
 */
export function bm25Retrieve(chunks: string[], queryText: string, k = 5): string[] {
  if (!chunks.length) return [];

  const tokenizedChunks = chunks.map(tokenize);
  const avgdl = tokenizedChunks.reduce((sum, t) => sum + t.length, 0) / tokenizedChunks.length;
  if (avgdl <= 0) return [];

  const queryTerms = [...new Set(tokenize(queryText))];
  if (!queryTerms.length) return [];

  const N = chunks.length;
  const idf: Record<string, number> = {};
  for (const term of queryTerms) {
    const df = tokenizedChunks.filter(c => c.includes(term)).length;
    idf[term] = Math.log((N - df + 0.5) / (df + 0.5) + 1);
  }

  const scored = chunks.map((chunk, i) => {
    const tokens = tokenizedChunks[i];
    const dl = tokens.length;
    const tf: Record<string, number> = {};
    for (const t of tokens) {
      tf[t] = (tf[t] ?? 0) + 1;
    }

    let score = 0;
    for (const term of queryTerms) {
      const f = tf[term] ?? 0;
      if (f === 0) continue;
      score += (idf[term] ?? 0) * ((f * (K1 + 1)) / (f + K1 * (1 - B + B * (dl / avgdl))));
    }
    return { chunk, score };
  });

  const validScored = scored.filter(s => s.score > 0);
  validScored.sort((a, b) => b.score - a.score);
  return validScored.slice(0, k).map(s => s.chunk);
}

/**
 * Extracts text chunks from a base64-encoded PDF via the Extractor API (`/ai/extract-pdf`).
 */
export async function extractPdfChunks(pdfBase64: string): Promise<{
  pages: number;
  chunks: string[];
  truncated: boolean;
  chunkCount: number;
}> {
  const user = auth.currentUser;
  const token = user ? await user.getIdToken() : '';

  const res = await fetch(`${API_BASE_URL}/ai/extract-pdf`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ pdfBase64 }),
  });

  if (!res.ok) {
    try {
      await res.text();
    } catch {
      // Ignore response read failure
    }
    throw new Error('We encountered a server error. Please try again later.');
  }

  const data = (await res.json()) as {
    pages?: number;
    chunks?: unknown;
    truncated?: boolean;
    chunkCount?: number;
  };

  return {
    pages: data.pages ?? 0,
    chunks: Array.isArray(data.chunks) ? data.chunks.map(c => String(c)) : [],
    truncated: Boolean(data.truncated),
    chunkCount: data.chunkCount ?? 0,
  };
}

/**
 * Calls the Firebase `ragAnswer` HTTPS callable function with retrieved chunks & history.
 */
export async function ragAnswer(params: RagParams): Promise<string> {
  const functions = getFunctions();
  const ragCall = httpsCallable<RagParams, { answer?: string }>(functions, 'ragAnswer');
  try {
    const result = await ragCall(params);
    return result.data?.answer || "I couldn't generate a response. Please try again.";
  } catch {
    throw new Error("We couldn't process your request at the moment. Please try again.");
  }
}

/**
 * Streams/returns the answer from `ragAnswer` and delivers it via `onChunk`.
 */
export async function ragAnswerStream(
  params: RagParams,
  onChunk: (chunk: string) => void,
): Promise<void> {
  try {
    const answer = await ragAnswer(params);
    onChunk(answer);
  } catch {
    throw new Error("We couldn't reach the AI service. Please try again.");
  }
}

/**
 * Persists a per-document Vault Chat Q&A turn in `users/{uid}/rag_notes` scoped by `documentId`.
 */
export async function saveVaultChatMessage(
  userId: string,
  documentId: string,
  queryText: string,
  answer: string,
  documentName?: string,
): Promise<string> {
  if (!userId || !documentId) throw new Error('Authentication and document ID are required.');
  const docRef = await addDoc(collection(db, 'users', userId, 'rag_notes'), {
    userId,
    documentId,
    ...(documentName ? { documentName } : {}),
    query: queryText,
    answer,
    createdAt: serverTimestamp(),
  });
  return docRef.id;
}

/**
 * Loads per-document Vault Chat history from `users/{uid}/rag_notes` matching `documentId`.
 */
export async function fetchVaultChatHistory(
  userId: string,
  documentId: string,
): Promise<VaultChatMessage[]> {
  if (!userId || !documentId) return [];
  try {
    const snap = await getDocs(query(collection(db, 'users', userId, 'rag_notes')));
    const rows = snap.docs
      .map((d): Record<string, unknown> & { id: string } => ({
        ...(d.data() as Record<string, unknown>),
        id: d.id,
      }))
      .filter(row => row.documentId === documentId)
      .sort((a, b) => getMs(a.createdAt) - getMs(b.createdAt));

    const messages: VaultChatMessage[] = [];
    for (const row of rows) {
      const ts = getMs(row.createdAt) || Date.now();
      const q = typeof row.query === 'string' ? row.query : '';
      const a = typeof row.answer === 'string' ? row.answer : '';
      if (q) {
        messages.push({
          id: `${row.id}_q`,
          documentId,
          role: 'user',
          text: q,
          createdAt: ts - 1,
        });
      }
      if (a) {
        messages.push({
          id: `${row.id}_a`,
          documentId,
          role: 'assistant',
          text: a,
          createdAt: ts,
        });
      }
    }
    return messages;
  } catch {
    return [];
  }
}
