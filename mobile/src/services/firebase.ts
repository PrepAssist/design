import { Platform } from 'react-native';
import { initializeApp, getApps, getApp } from 'firebase/app';
import type { FirebaseApp } from 'firebase/app';
import { initializeFirestore, getFirestore, memoryLocalCache } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import type { FirebaseStorage } from 'firebase/storage';
import * as authModule from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import safeStorage from './safeStorage';

const { getAuth, initializeAuth } = authModule;

interface GlobalWithNav {
  navigator?: { userAgent?: string };
  location?: { href: string; origin: string; protocol: string };
}

function ensureReactNativeAuthPolyfills(): void {
  if (Platform.OS === 'web') return;
  const targets: GlobalWithNav[] = [];
  if (typeof globalThis !== 'undefined') targets.push(globalThis as unknown as GlobalWithNav);
  if (typeof global !== 'undefined' && (global as unknown) !== (globalThis as unknown)) {
    targets.push(global as unknown as GlobalWithNav);
  }
  for (const target of targets) {
    if (!target.navigator) target.navigator = {};
    if (!target.navigator.userAgent) target.navigator.userAgent = 'ReactNative';
    if (!target.location) {
      target.location = { href: 'http://localhost', origin: 'http://localhost', protocol: 'http:' };
    }
  }
}

ensureReactNativeAuthPolyfills();

export const firebaseConfig = {
  apiKey: 'AIzaSyCi5nA-ZtNLgVDM0UIJj7cWrPQhulEPy70',
  authDomain: 'prepassist-v2.firebaseapp.com',
  databaseURL: 'https://prepassist-v2-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'prepassist-v2',
  storageBucket: 'prepassist-v2.firebasestorage.app',
  messagingSenderId: '848376794933',
  appId: '1:848376794933:web:6f10da60d65ccdc470067c',
};

if (Platform.OS !== 'web') {
  try {
    const rnMod = require('@react-native-firebase/app') as typeof import('@react-native-firebase/app');
    if (typeof rnMod.getApps === 'function' && rnMod.getApps().length === 0) {
      if (typeof rnMod.initializeApp === 'function') {
        Promise.resolve(rnMod.initializeApp(firebaseConfig)).catch(() => {});
      }
    }
  } catch {
    // Auto-initialized via google-services.json / GoogleService-Info.plist when present
  }
}

let app: FirebaseApp;
let isNewApp = false;
if (getApps().length === 0) {
  app = initializeApp(firebaseConfig);
  isNewApp = true;
} else {
  app = getApp();
}

const db: Firestore = isNewApp
  ? initializeFirestore(app, {
      localCache: memoryLocalCache(),
      ignoreUndefinedProperties: true,
      ...(Platform.OS !== 'web' ? { experimentalForceLongPolling: true } : {}),
    })
  : getFirestore(app);

const storage: FirebaseStorage = getStorage(app);

let auth: Auth;
if (isNewApp && Platform.OS !== 'web') {
  const getPersistence = (
    authModule as unknown as {
      getReactNativePersistence?: (storage: typeof safeStorage) => authModule.Persistence;
    }
  ).getReactNativePersistence;
  if (typeof getPersistence === 'function') {
    auth = initializeAuth(app, {
      persistence: getPersistence(safeStorage),
    });
  } else {
    auth = getAuth(app);
  }
} else {
  auth = getAuth(app);
}

export { app, auth, db, storage };
