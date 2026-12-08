import { collection, addDoc, getDocs, deleteDoc, doc, onSnapshot, query, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

export interface RAGHistoryEntry {
  id?: string;
  userId: string;
  query: string;
  answer: string;
  subject?: string;
  documentId?: string;
  documentName?: string;
  createdAt?: unknown;
}

export interface RAGKnowledgeEntry {
  id?: string;
  userId: string;
  text: string;
  sourceName: string;
  createdAt?: unknown;
}

function getMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  const obj = ts as { toMillis?: () => number; seconds?: number };
  if (typeof obj.toMillis === 'function') return obj.toMillis();
  if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  return 0;
}

export const saveRagHistory = async (
  userId: string,
  queryText: string,
  answer: string,
  subject?: string,
  documentId?: string,
  documentName?: string,
): Promise<string> => {
  if (!userId) throw new Error('Authentication Required.');
  const docRef = await addDoc(collection(db, 'users', userId, 'rag_notes'), {
    userId,
    query: queryText,
    answer,
    subject: subject || 'General',
    documentId: documentId || 'global-rag',
    ...(documentName ? { documentName } : {}),
    createdAt: serverTimestamp(),
  });
  return docRef.id;
};

export const fetchRagHistory = async (userId: string): Promise<RAGHistoryEntry[]> => {
  if (!userId) return [];
  try {
    const snap = await getDocs(query(collection(db, 'users', userId, 'rag_notes')));
    const items = snap.docs
      .map(d => ({ id: d.id, ...(d.data() as Omit<RAGHistoryEntry, 'id'>) }))
      .filter(item => !item.documentId || item.documentId === 'global-rag');
    return items.sort((a, b) => getMs(b.createdAt) - getMs(a.createdAt));
  } catch {
    return [];
  }
};

export const saveCustomKnowledge = async (
  userId: string,
  text: string,
  sourceName: string = 'Custom Context',
): Promise<string> => {
  if (!userId) throw new Error('Authentication Required.');
  const docRef = await addDoc(collection(db, 'users', userId, 'rag_knowledge'), {
    userId,
    text,
    sourceName,
    createdAt: serverTimestamp(),
  });
  return docRef.id;
};

export const fetchCustomKnowledge = async (userId: string): Promise<RAGKnowledgeEntry[]> => {
  if (!userId) return [];
  try {
    const snap = await getDocs(query(collection(db, 'users', userId, 'rag_knowledge')));
    const items = snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<RAGKnowledgeEntry, 'id'>) }));
    return items.sort((a, b) => getMs(b.createdAt) - getMs(a.createdAt));
  } catch {
    return [];
  }
};

export const subscribeCustomKnowledge = (
  userId: string,
  cb: (items: RAGKnowledgeEntry[]) => void,
): (() => void) => {
  if (!userId) return () => {};
  return onSnapshot(
    query(collection(db, 'users', userId, 'rag_knowledge')),
    snap => {
      const items = snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<RAGKnowledgeEntry, 'id'>) }));
      cb(items.sort((a, b) => getMs(b.createdAt) - getMs(a.createdAt)));
    },
    () => {},
  );
};

export const deleteCustomKnowledge = async (userId: string, id: string): Promise<void> => {
  if (!userId || !id) return;
  await deleteDoc(doc(db, 'users', userId, 'rag_knowledge', id));
};
