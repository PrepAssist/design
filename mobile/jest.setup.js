/* global jest */
// Native-backed libraries are replaced by the mocks their own packages provide.
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'));
jest.mock('react-native-audio-api', () => require('react-native-audio-api/mock'));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map();
  return {
    getItem: jest.fn(async k => (store.has(k) ? store.get(k) : null)),
    setItem: jest.fn(async (k, v) => { store.set(k, v); }),
    removeItem: jest.fn(async k => { store.delete(k); }),
    multiGet: jest.fn(async keys => keys.map(k => [k, store.has(k) ? store.get(k) : null])),
    multiSet: jest.fn(async pairs => { for (const [k, v] of pairs) store.set(k, v); }),
    multiRemove: jest.fn(async keys => { for (const k of keys) store.delete(k); }),
    getAllKeys: jest.fn(async () => Array.from(store.keys())),
    clear: jest.fn(async () => { store.clear(); }),
  };
});

jest.mock('@react-native-firebase/app', () => ({
  __esModule: true,
  default: { apps: [{}], initializeApp: jest.fn(async () => ({})) },
  getApps: jest.fn(() => [{}]),
  getApp: jest.fn(() => ({})),
  initializeApp: jest.fn(async () => ({})),
}));
jest.mock('@react-native-firebase/messaging', () => {
  const instance = {
    requestPermission: jest.fn(async () => 1),
    registerDeviceForRemoteMessages: jest.fn(async () => undefined),
    getToken: jest.fn(async () => 'mock-fcm-token'),
    deleteToken: jest.fn(async () => undefined),
    onMessage: jest.fn(() => jest.fn()),
    onTokenRefresh: jest.fn(() => jest.fn()),
    onNotificationOpenedApp: jest.fn(() => jest.fn()),
    getInitialNotification: jest.fn(async () => null),
    setBackgroundMessageHandler: jest.fn(),
  };
  const fn = () => instance;
  fn.AuthorizationStatus = { AUTHORIZED: 1, PROVISIONAL: 2 };
  return {
    __esModule: true,
    default: fn,
    AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2 },
    getMessaging: jest.fn(() => instance),
    requestPermission: jest.fn(async () => 1),
    registerDeviceForRemoteMessages: jest.fn(async () => undefined),
    getToken: jest.fn(async () => 'mock-fcm-token'),
    onMessage: jest.fn(() => jest.fn()),
    onTokenRefresh: jest.fn(() => jest.fn()),
    onNotificationOpenedApp: jest.fn(() => jest.fn()),
    getInitialNotification: jest.fn(async () => null),
    setBackgroundMessageHandler: jest.fn(),
  };
});

jest.mock('firebase/app', () => ({
  initializeApp: jest.fn(() => ({ name: '[DEFAULT]' })),
  getApps: jest.fn(() => []),
  getApp: jest.fn(() => ({ name: '[DEFAULT]' })),
}));

jest.mock('firebase/auth', () => ({
  getAuth: jest.fn(() => ({ currentUser: null })),
  initializeAuth: jest.fn(() => ({ currentUser: null })),
  getReactNativePersistence: jest.fn(() => ({})),
  onAuthStateChanged: jest.fn(() => jest.fn()),
  signInWithEmailAndPassword: jest.fn(),
  createUserWithEmailAndPassword: jest.fn(),
  signOut: jest.fn(async () => undefined),
  updateProfile: jest.fn(async () => undefined),
  sendPasswordResetEmail: jest.fn(async () => undefined),
  sendEmailVerification: jest.fn(async () => undefined),
  verifyBeforeUpdateEmail: jest.fn(async () => undefined),
  signInWithCredential: jest.fn(),
  GoogleAuthProvider: { credential: jest.fn(t => ({ idToken: t })) },
  OAuthProvider: jest.fn().mockImplementation(() => ({ credential: jest.fn(v => v) })),
}));

jest.mock('firebase/firestore', () => ({
  initializeFirestore: jest.fn(() => ({})),
  getFirestore: jest.fn(() => ({})),
  memoryLocalCache: jest.fn(() => ({})),
  collection: jest.fn((_db, ...segs) => ({ path: segs.join('/') })),
  doc: jest.fn((_db, ...segs) => ({ path: segs.join('/') })),
  query: jest.fn((ref, ...rest) => ({ ref, rest })),
  where: jest.fn(),
  orderBy: jest.fn(),
  limit: jest.fn(),
  startAfter: jest.fn(),
  getDoc: jest.fn(async () => ({ exists: () => false, data: () => ({}) })),
  getDocFromServer: jest.fn(async () => ({ exists: () => false, data: () => ({}) })),
  getDocs: jest.fn(async () => ({ docs: [], empty: true, forEach: jest.fn() })),
  setDoc: jest.fn(async () => undefined),
  addDoc: jest.fn(async () => ({ id: 'mock-doc-id' })),
  updateDoc: jest.fn(async () => undefined),
  deleteDoc: jest.fn(async () => undefined),
  onSnapshot: jest.fn(() => jest.fn()),
  runTransaction: jest.fn(async (_db, fn) => fn({ get: async () => ({ exists: () => false, data: () => ({}) }), update: jest.fn(), set: jest.fn() })),
  writeBatch: jest.fn(() => ({ set: jest.fn(), update: jest.fn(), delete: jest.fn(), commit: jest.fn(async () => undefined) })),
  increment: jest.fn(n => ({ __increment: n })),
  arrayUnion: jest.fn((...items) => ({ __arrayUnion: items })),
  serverTimestamp: jest.fn(() => Date.now()),
}));

jest.mock('firebase/functions', () => ({
  getFunctions: jest.fn(() => ({})),
  httpsCallable: jest.fn(() => jest.fn(async () => ({ data: {} }))),
}));

jest.mock('firebase/storage', () => ({
  getStorage: jest.fn(() => ({})),
  ref: jest.fn((_s, path) => ({ fullPath: path })),
  uploadBytes: jest.fn(async () => ({})),
  getDownloadURL: jest.fn(async () => 'https://example.com/mock'),
  deleteObject: jest.fn(async () => undefined),
  getMetadata: jest.fn(async () => ({})),
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn(async () => true),
    signIn: jest.fn(async () => ({ data: { idToken: null }, idToken: null })),
    signOut: jest.fn(async () => undefined),
  },
}));

jest.mock('@invertase/react-native-apple-authentication', () => ({
  appleAuth: {
    isSupported: false,
    Operation: { LOGIN: 1 },
    Scope: { FULL_NAME: 0, EMAIL: 1 },
    performRequest: jest.fn(),
  },
}));

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    requestPermission: jest.fn(async () => ({ authorizationStatus: 1 })),
    createChannel: jest.fn(async () => 'prepassist_v4'),
    displayNotification: jest.fn(async () => 'notif-id'),
    createTriggerNotification: jest.fn(async () => 'trigger-id'),
    cancelTriggerNotifications: jest.fn(async () => undefined),
    cancelAllNotifications: jest.fn(async () => undefined),
    onForegroundEvent: jest.fn(() => jest.fn()),
    onBackgroundEvent: jest.fn(),
  },
  AndroidImportance: { HIGH: 4, DEFAULT: 3 },
  TriggerType: { TIMESTAMP: 0 },
  RepeatFrequency: { DAILY: 1 },
  EventType: {
    DISMISSED: 0,
    PRESS: 1,
    ACTION_PRESS: 2,
    DELIVERED: 3,
    APP_BLOCKED: 4,
    CHANNEL_BLOCKED: 5,
    CHANNEL_GROUP_BLOCKED: 6,
    TRIGGER_NOTIFICATION_CREATED: 7,
    UNKNOWN: -1,
  },
}));

jest.mock('@react-native-documents/picker', () => ({
  pick: jest.fn(async () => []),
  types: { allFiles: '*/*', pdf: 'application/pdf', images: 'image/*', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', plainText: 'text/plain' },
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  isErrorWithCode: jest.fn(() => false),
}));

jest.mock('react-native-image-picker', () => ({
  launchCamera: jest.fn(async () => ({ didCancel: true })),
  launchImageLibrary: jest.fn(async () => ({ didCancel: true })),
}));

jest.mock('react-native-fs', () => ({
  CachesDirectoryPath: '/tmp/caches',
  DocumentDirectoryPath: '/tmp/docs',
  DownloadDirectoryPath: '/tmp/downloads',
  exists: jest.fn(async () => false),
  mkdir: jest.fn(async () => undefined),
  readFile: jest.fn(async () => ''),
  writeFile: jest.fn(async () => undefined),
  copyFile: jest.fn(async () => undefined),
  unlink: jest.fn(async () => undefined),
  readDir: jest.fn(async () => []),
  stat: jest.fn(async () => ({ size: 0, isFile: () => true, isDirectory: () => false })),
}));

jest.mock('react-native-haptic-feedback', () => ({
  __esModule: true,
  default: { trigger: jest.fn() },
}));

jest.mock('react-native-iap', () => ({
  initConnection: jest.fn(async () => true),
  endConnection: jest.fn(async () => true),
  fetchProducts: jest.fn(async () => []),
  requestPurchase: jest.fn(async () => undefined),
  finishTransaction: jest.fn(async () => undefined),
  getAvailablePurchases: jest.fn(async () => []),
  purchaseUpdatedListener: jest.fn(() => ({ remove: jest.fn() })),
  purchaseErrorListener: jest.fn(() => ({ remove: jest.fn() })),
}));

jest.mock('react-native-razorpay', () => ({
  __esModule: true,
  default: { open: jest.fn(async () => ({})) },
}));

jest.mock('react-native-video', () => 'Video');
jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('react-native-markdown-display', () => ({ __esModule: true, default: 'Markdown' }));
jest.mock('@react-native-clipboard/clipboard', () => ({
  __esModule: true,
  default: { setString: jest.fn(), getString: jest.fn(async () => '') },
}));

jest.mock('singular-react-native', () => ({
  Singular: {
    init: jest.fn(),
    setCustomUserId: jest.fn(),
    unsetCustomUserId: jest.fn(),
    setUserDetails: jest.fn(),
    clearUserDetails: jest.fn(),
    event: jest.fn(),
    eventWithArgs: jest.fn(),
  },
  SingularConfig: jest.fn().mockImplementation(() => ({
    withSessionTimeoutInSec: jest.fn(),
    withSkAdNetworkEnabled: jest.fn(),
    withWaitForTrackingAuthorizationWithTimeoutInterval: jest.fn(),
    withCustomUserId: jest.fn(),
    withSingularLink: jest.fn(),
  })),
  Events: { sngLogin: 'sng_login', sngCompleteRegistration: 'sng_complete_registration', sngSubscribe: 'sng_subscribe', sngEcommercePurchase: 'sng_ecommerce_purchase' },
  Attributes: { sngAttrContentId: 'sng_attr_content_id', sngAttrTransactionId: 'sng_attr_transaction_id' },
}));

jest.mock('react-native/Libraries/Share/NativeShareModule', () => ({
  __esModule: true,
  default: { share: jest.fn(async () => ({ action: 'sharedAction', activityType: null })) },
}));

jest.mock('react-native/Libraries/ActionSheetIOS/NativeActionSheetManager', () => ({
  __esModule: true,
  default: {
    showActionSheetWithOptions: jest.fn(),
    showShareActionSheetWithOptions: jest.fn((_opts, _errCb, successCb) => {
      if (typeof successCb === 'function') successCb(true, null);
    }),
  },
}));

const rn = require('react-native');
if (rn && rn.Share) {
  rn.Share.share = jest.fn(async () => ({ action: 'sharedAction', activityType: null }));
}

jest.mock('react-native-keyboard-controller', () => {
  const React = require('react');
  const { ScrollView } = require('react-native');
  return {
    KeyboardProvider: ({ children }) => children,
    KeyboardAwareScrollView: React.forwardRef((props, ref) => React.createElement(ScrollView, { ...props, ref })),
  };
});

jest.mock('react-native-pdf', () => {
  const React = require('react');
  const { View } = require('react-native');
  return function MockPdf(props: Record<string, unknown>) {
    return React.createElement(View, { ...props, testID: props.testID || 'mock.pdf' });
  };
});

jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: { fs: { dirs: { CacheDir: '/tmp', DocumentDir: '/tmp' } } },
}));
