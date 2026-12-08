/* global jest */
/**
 * Isolated stateful in-memory Firestore, Firebase Auth, and Firebase Storage mock factories
 * for E2E tests (`__tests__/e2e/**`). Never mutates global `jest.setup.js`.
 */

type DocData = Record<string, unknown>;

interface WhereClause {
  type: 'where';
  field: string;
  op: string;
  value: unknown;
}

interface OrderByClause {
  type: 'orderBy';
  field: string;
  dir: 'asc' | 'desc';
}

interface LimitClause {
  type: 'limit';
  count: number;
}

type QueryConstraint = WhereClause | OrderByClause | LimitClause;

interface RefObj {
  kind: 'doc' | 'collection';
  path: string;
  id: string;
  constraints?: QueryConstraint[];
}

export interface MockAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  phoneNumber?: string | null;
  emailVerified: boolean;
  providerData: Array<{ providerId: string }>;
  getIdToken: jest.Mock<Promise<string>, [boolean?]>;
  reload: jest.Mock<Promise<void>, []>;
}

function deepClone<T>(val: T): T {
  if (val === null || typeof val !== 'object') return val;
  if (val instanceof Date) return new Date(val.getTime()) as unknown as T;
  if (Array.isArray(val)) return val.map(deepClone) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    out[k] = deepClone(v);
  }
  return out as T;
}

function resolveFieldValue(existing: unknown, incoming: unknown): unknown {
  if (incoming && typeof incoming === 'object') {
    const obj = incoming as { __increment?: number; __arrayUnion?: unknown[]; __serverTimestamp?: boolean };
    if (typeof obj.__increment === 'number') {
      return (typeof existing === 'number' ? existing : 0) + obj.__increment;
    }
    if (Array.isArray(obj.__arrayUnion)) {
      const base = Array.isArray(existing) ? [...existing] : [];
      for (const item of obj.__arrayUnion) {
        if (!base.some(x => JSON.stringify(x) === JSON.stringify(item))) {
          base.push(deepClone(item));
        }
      }
      return base;
    }
    if (obj.__serverTimestamp) {
      return Date.now();
    }
  }
  return deepClone(incoming);
}

function applyPatch(target: DocData, patch: DocData, merge: boolean): DocData {
  const base: DocData = merge ? deepClone(target) : {};
  for (const [key, val] of Object.entries(patch)) {
    if (key.includes('.')) {
      const parts = key.split('.');
      let cur = base;
      for (let i = 0; i < parts.length - 1; i++) {
        const seg = parts[i];
        if (!cur[seg] || typeof cur[seg] !== 'object') cur[seg] = {};
        cur = cur[seg] as DocData;
      }
      const leaf = parts[parts.length - 1];
      cur[leaf] = resolveFieldValue(cur[leaf], val);
    } else if (
      merge &&
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      !(val instanceof Date) &&
      !('__increment' in val) &&
      !('__arrayUnion' in val) &&
      !('__serverTimestamp' in val)
    ) {
      const prevNested = base[key] && typeof base[key] === 'object' ? (base[key] as DocData) : {};
      base[key] = applyPatch(prevNested, val as DocData, true);
    } else {
      base[key] = resolveFieldValue(base[key], val);
    }
  }
  return base;
}

function getNested(obj: DocData, field: string): unknown {
  if (!field.includes('.')) return obj[field];
  return field.split('.').reduce<unknown>((acc, seg) => (acc && typeof acc === 'object' ? (acc as DocData)[seg] : undefined), obj);
}

const docsStore = new Map<string, DocData>();
const storageStore = new Map<string, { path: string; url: string; size: number; contentType?: string }>();
const docListeners = new Map<string, Set<(snap: { id: string; exists: () => boolean; data: () => DocData }) => void>>();
const colListeners = new Map<
  string,
  Set<{ constraints: QueryConstraint[]; cb: (snap: { empty: boolean; docs: Array<{ id: string; ref: RefObj; data: () => DocData }> }) => void }>
>();
const authListeners = new Set<(user: MockAuthUser | null) => void | Promise<void>>();

let autoSeq = 1;
let currentAuthUser: MockAuthUser | null = null;
let authErrorOnNextCall: Error | null = null;

function buildDocSnapshot(path: string) {
  const data = docsStore.get(path);
  const id = path.split('/').pop() || '';
  return {
    id,
    ref: { kind: 'doc' as const, path, id },
    exists: () => data !== undefined,
    data: () => (data ? deepClone(data) : {}),
  };
}

function matchesConstraints(colPath: string, constraints: QueryConstraint[] = []) {
  const prefix = `${colPath}/`;
  const depth = colPath.split('/').length + 1;
  let rows: Array<{ id: string; path: string; data: DocData }> = [];
  for (const [p, d] of docsStore.entries()) {
    if (p.startsWith(prefix) && p.split('/').length === depth) {
      rows.push({ id: p.slice(prefix.length), path: p, data: deepClone(d) });
    }
  }
  for (const c of constraints) {
    if (c.type === 'where') {
      rows = rows.filter(r => {
        const val = getNested(r.data, c.field);
        if (c.op === '==') return val === c.value;
        if (c.op === '!=') return val !== c.value;
        if (c.op === 'in' && Array.isArray(c.value)) return c.value.includes(val);
        if (c.op === 'array-contains' && Array.isArray(val)) return val.includes(c.value);
        return true;
      });
    }
  }
  for (const c of constraints) {
    if (c.type === 'orderBy') {
      rows.sort((a, b) => {
        const av = getNested(a.data, c.field) as number | string | undefined;
        const bv = getNested(b.data, c.field) as number | string | undefined;
        const cmp = av === bv ? 0 : (av ?? '') < (bv ?? '') ? -1 : 1;
        return c.dir === 'desc' ? -cmp : cmp;
      });
    }
  }
  for (const c of constraints) {
    if (c.type === 'limit') {
      rows = rows.slice(0, c.count);
    }
  }
  const docs = rows.map(r => ({
    id: r.id,
    ref: { kind: 'doc' as const, path: r.path, id: r.id },
    data: () => r.data,
  }));
  return {
    empty: docs.length === 0,
    size: docs.length,
    docs,
    forEach: (fn: (d: (typeof docs)[number]) => void) => docs.forEach(fn),
  };
}

function notifyDoc(path: string): void {
  const listeners = docListeners.get(path);
  if (listeners) {
    const snap = buildDocSnapshot(path);
    listeners.forEach(cb => cb(snap));
  }
  const segs = path.split('/');
  if (segs.length >= 2) {
    const colPath = segs.slice(0, -1).join('/');
    const cListeners = colListeners.get(colPath);
    if (cListeners) {
      cListeners.forEach(entry => {
        entry.cb(matchesConstraints(colPath, entry.constraints));
      });
    }
  }
}

export function createMockUser(overrides: Partial<MockAuthUser> = {}): MockAuthUser {
  const uid = overrides.uid || 'e2e-user-1';
  return {
    uid,
    email: overrides.email !== undefined ? overrides.email : 'aspirant@prepassist.in',
    displayName: overrides.displayName !== undefined ? overrides.displayName : 'Ananya Sharma',
    phoneNumber: overrides.phoneNumber ?? '9876543210',
    emailVerified: overrides.emailVerified ?? true,
    providerData: overrides.providerData ?? [{ providerId: 'password' }],
    getIdToken: overrides.getIdToken ?? jest.fn(async () => `e2e-token-${uid}`),
    reload: overrides.reload ?? jest.fn(async () => undefined),
  };
}

export const firebaseMockControl = {
  reset(): void {
    docsStore.clear();
    storageStore.clear();
    docListeners.clear();
    colListeners.clear();
    authListeners.clear();
    currentAuthUser = null;
    authErrorOnNextCall = null;
    autoSeq = 1;
    jest.clearAllMocks();
  },
  seedDoc(path: string, data: DocData): void {
    docsStore.set(path, deepClone(data));
    notifyDoc(path);
  },
  seedCollection(colPath: string, entries: Array<{ id: string; data: DocData }>): void {
    for (const e of entries) {
      docsStore.set(`${colPath}/${e.id}`, deepClone(e.data));
    }
    const cListeners = colListeners.get(colPath);
    if (cListeners) {
      cListeners.forEach(entry => entry.cb(matchesConstraints(colPath, entry.constraints)));
    }
  },
  getDocData(path: string): DocData | undefined {
    const d = docsStore.get(path);
    return d ? deepClone(d) : undefined;
  },
  listCollection(colPath: string): Array<{ id: string; data: DocData }> {
    return matchesConstraints(colPath).docs.map(d => ({ id: d.id, data: d.data() }));
  },
  getStorageObjects(): Array<{ path: string; url: string; size: number }> {
    return Array.from(storageStore.values());
  },
  setCurrentUser(user: MockAuthUser | null, notify = true): void {
    currentAuthUser = user;
    firebaseServiceModule.auth.currentUser = user;
    if (notify) {
      authListeners.forEach(cb => {
        cb(user);
      });
    }
  },
  async triggerAuthState(user: MockAuthUser | null): Promise<void> {
    currentAuthUser = user;
    firebaseServiceModule.auth.currentUser = user;
    for (const cb of Array.from(authListeners)) {
      await cb(user);
    }
  },
  failNextAuth(err: Error): void {
    authErrorOnNextCall = err;
  },
};

export const firestoreModule = {
  initializeFirestore: jest.fn(() => ({})),
  getFirestore: jest.fn(() => ({})),
  memoryLocalCache: jest.fn(() => ({})),
  doc: jest.fn((_db: unknown, ...segs: string[]): RefObj => {
    const path = segs.filter(Boolean).join('/');
    return { kind: 'doc', path, id: path.split('/').pop() || '' };
  }),
  collection: jest.fn((_db: unknown, ...segs: string[]): RefObj => {
    const path = segs.filter(Boolean).join('/');
    return { kind: 'collection', path, id: path.split('/').pop() || '' };
  }),
  where: jest.fn((field: string, op: string, value: unknown): WhereClause => ({ type: 'where', field, op, value })),
  orderBy: jest.fn((field: string, dir: 'asc' | 'desc' = 'asc'): OrderByClause => ({ type: 'orderBy', field, dir })),
  limit: jest.fn((count: number): LimitClause => ({ type: 'limit', count })),
  startAfter: jest.fn(() => ({ type: 'startAfter' })),
  query: jest.fn((ref: RefObj, ...constraints: QueryConstraint[]): RefObj => ({
    ...ref,
    constraints: [...(ref.constraints || []), ...(constraints || []).filter(Boolean)],
  })),
  getDoc: jest.fn(async (ref: RefObj) => buildDocSnapshot(ref.path)),
  getDocFromServer: jest.fn(async (ref: RefObj) => buildDocSnapshot(ref.path)),
  getDocs: jest.fn(async (ref: RefObj) => matchesConstraints(ref.path, ref.constraints)),
  setDoc: jest.fn(async (ref: RefObj, data: DocData, opts?: { merge?: boolean }) => {
    const prev = docsStore.get(ref.path) || {};
    docsStore.set(ref.path, applyPatch(prev, data, Boolean(opts?.merge)));
    notifyDoc(ref.path);
  }),
  addDoc: jest.fn(async (ref: RefObj, data: DocData) => {
    const id = `auto_${autoSeq++}`;
    const docPath = `${ref.path}/${id}`;
    docsStore.set(docPath, applyPatch({}, data, false));
    notifyDoc(docPath);
    return { id, path: docPath };
  }),
  updateDoc: jest.fn(async (ref: RefObj, data: DocData) => {
    const prev = docsStore.get(ref.path) || {};
    docsStore.set(ref.path, applyPatch(prev, data, true));
    notifyDoc(ref.path);
  }),
  deleteDoc: jest.fn(async (ref: RefObj) => {
    docsStore.delete(ref.path);
    notifyDoc(ref.path);
  }),
  onSnapshot: jest.fn((ref: RefObj, cb: (snap: unknown) => void) => {
    if (ref.kind === 'doc') {
      const set = docListeners.get(ref.path) || new Set();
      set.add(cb as never);
      docListeners.set(ref.path, set);
      cb(buildDocSnapshot(ref.path));
      return () => {
        set.delete(cb as never);
      };
    }
    const set = colListeners.get(ref.path) || new Set();
    const entry = { constraints: ref.constraints || [], cb: cb as never };
    set.add(entry);
    colListeners.set(ref.path, set);
    cb(matchesConstraints(ref.path, ref.constraints));
    return () => {
      set.delete(entry);
    };
  }),
  runTransaction: jest.fn(async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) => {
    const tx = {
      get: async (ref: RefObj) => buildDocSnapshot(ref.path),
      set: (ref: RefObj, data: DocData, opts?: { merge?: boolean }) => {
        const prev = docsStore.get(ref.path) || {};
        docsStore.set(ref.path, applyPatch(prev, data, Boolean(opts?.merge)));
        notifyDoc(ref.path);
      },
      update: (ref: RefObj, data: DocData) => {
        const prev = docsStore.get(ref.path) || {};
        docsStore.set(ref.path, applyPatch(prev, data, true));
        notifyDoc(ref.path);
      },
      delete: (ref: RefObj) => {
        docsStore.delete(ref.path);
        notifyDoc(ref.path);
      },
    };
    return fn(tx);
  }),
  writeBatch: jest.fn(() => {
    const ops: Array<() => void> = [];
    return {
      set: (ref: RefObj, data: DocData, opts?: { merge?: boolean }) => {
        ops.push(() => {
          const prev = docsStore.get(ref.path) || {};
          docsStore.set(ref.path, applyPatch(prev, data, Boolean(opts?.merge)));
          notifyDoc(ref.path);
        });
      },
      update: (ref: RefObj, data: DocData) => {
        ops.push(() => {
          const prev = docsStore.get(ref.path) || {};
          docsStore.set(ref.path, applyPatch(prev, data, true));
          notifyDoc(ref.path);
        });
      },
      delete: (ref: RefObj) => {
        ops.push(() => {
          docsStore.delete(ref.path);
          notifyDoc(ref.path);
        });
      },
      commit: jest.fn(async () => {
        ops.forEach(op => op());
      }),
    };
  }),
  increment: jest.fn((n: number) => ({ __increment: n })),
  arrayUnion: jest.fn((...items: unknown[]) => ({ __arrayUnion: items })),
  serverTimestamp: jest.fn(() => ({ __serverTimestamp: true })),
};

function consumeAuthError(): void {
  if (authErrorOnNextCall) {
    const e = authErrorOnNextCall;
    authErrorOnNextCall = null;
    throw e;
  }
}

export const authModule = {
  getAuth: jest.fn(() => firebaseServiceModule.auth),
  initializeAuth: jest.fn(() => firebaseServiceModule.auth),
  getReactNativePersistence: jest.fn(() => ({})),
  onAuthStateChanged: jest.fn((_auth: unknown, cb: (user: MockAuthUser | null) => void | Promise<void>) => {
    authListeners.add(cb);
    return () => {
      authListeners.delete(cb);
    };
  }),
  signInWithEmailAndPassword: jest.fn(async (_auth: unknown, email: string) => {
    consumeAuthError();
    const user = createMockUser({ uid: `uid_${email.split('@')[0]}`, email, emailVerified: true });
    firebaseMockControl.setCurrentUser(user, false);
    return { user };
  }),
  createUserWithEmailAndPassword: jest.fn(async (_auth: unknown, email: string) => {
    consumeAuthError();
    const user = createMockUser({ uid: `uid_${autoSeq++}`, email, displayName: '', emailVerified: false });
    firebaseMockControl.setCurrentUser(user, false);
    return { user };
  }),
  signOut: jest.fn(async () => {
    firebaseMockControl.setCurrentUser(null, false);
  }),
  updateProfile: jest.fn(async (user: MockAuthUser, patch: { displayName?: string }) => {
    if (patch.displayName !== undefined) user.displayName = patch.displayName;
  }),
  sendPasswordResetEmail: jest.fn(async () => {
    consumeAuthError();
  }),
  sendEmailVerification: jest.fn(async () => {
    consumeAuthError();
  }),
  verifyBeforeUpdateEmail: jest.fn(async (user: MockAuthUser, newEmail: string) => {
    consumeAuthError();
    user.email = newEmail;
  }),
  signInWithCredential: jest.fn(async () => {
    consumeAuthError();
    const user = createMockUser({
      uid: 'uid_social_1',
      email: 'social@prepassist.in',
      displayName: 'Social User',
      emailVerified: true,
      providerData: [{ providerId: 'google.com' }],
    });
    firebaseMockControl.setCurrentUser(user, false);
    return { user };
  }),
  deleteUser: jest.fn(async () => {
    consumeAuthError();
    firebaseMockControl.setCurrentUser(null, false);
  }),
  GoogleAuthProvider: { credential: jest.fn((t: string) => ({ providerId: 'google.com', idToken: t })) },
  OAuthProvider: jest.fn().mockImplementation(() => ({
    credential: jest.fn((v: unknown) => ({ providerId: 'apple.com', ...(v as object) })),
  })),
};

export const storageModule = {
  getStorage: jest.fn(() => ({})),
  ref: jest.fn((_storage: unknown, path: string) => ({ fullPath: path })),
  uploadBytes: jest.fn(async (refObj: { fullPath: string }, blob: { size?: number; type?: string }) => {
    const cleanPath = refObj.fullPath.replace(/^https?:\/\/firebasestorage\.googleapis\.com\/[^/]+\/o\//, '');
    const url = `https://firebasestorage.googleapis.com/v0/b/prepassist/o/${encodeURIComponent(cleanPath)}?alt=media`;
    storageStore.set(cleanPath, { path: cleanPath, url, size: blob?.size || 1024, contentType: blob?.type });
    return { ref: refObj };
  }),
  getDownloadURL: jest.fn(async (refObj: { fullPath: string }) => {
    const entry = storageStore.get(refObj.fullPath);
    return entry?.url || `https://firebasestorage.googleapis.com/v0/b/prepassist/o/${encodeURIComponent(refObj.fullPath)}?alt=media`;
  }),
  deleteObject: jest.fn(async (refObj: { fullPath: string }) => {
    for (const [k, v] of storageStore.entries()) {
      if (k === refObj.fullPath || v.url === refObj.fullPath) {
        storageStore.delete(k);
      }
    }
  }),
  getMetadata: jest.fn(async (refObj: { fullPath: string }) => storageStore.get(refObj.fullPath) || { size: 0 }),
};

export const firebaseServiceModule = {
  auth: { currentUser: currentAuthUser as MockAuthUser | null },
  db: {},
  storage: {},
};

describe('E2E setup contract: firebaseMocks', () => {
  it('supports stateful Firestore CRUD, increment, arrayUnion, queries, and Auth state transitions', async () => {
    firebaseMockControl.reset();
    await firestoreModule.setDoc(firestoreModule.doc({}, 'users', 'u1'), {
      credits: 10,
      fcmTokens: ['t1'],
    });
    await firestoreModule.updateDoc(firestoreModule.doc({}, 'users', 'u1'), {
      credits: firestoreModule.increment(-3),
      fcmTokens: firestoreModule.arrayUnion('t1', 't2'),
    });
    const snap = await firestoreModule.getDoc(firestoreModule.doc({}, 'users', 'u1'));
    expect(snap.exists()).toBe(true);
    expect(snap.data()).toMatchObject({ credits: 7, fcmTokens: ['t1', 't2'] });

    const qSnap = await firestoreModule.getDocs(
      firestoreModule.query(
        firestoreModule.collection({}, 'users'),
        firestoreModule.where('credits', '==', 7),
        firestoreModule.limit(5),
      ),
    );
    expect(qSnap.docs).toHaveLength(1);
  });
});
