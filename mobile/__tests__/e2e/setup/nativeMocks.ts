/* global jest */
/**
 * Isolated native module mock factories for E2E tests (`__tests__/e2e/**`).
 * Covers RNFS, DocumentPicker, ImagePicker, IAP, Razorpay, Singular, Notifee,
 * RNFB Messaging, Google Sign-In, Apple Auth, and ShareIntentModule/Share.
 * Never mutates global `jest.setup.js`.
 */

const fsFiles = new Map<string, string>();
const fsDirs = new Set<string>(['/tmp/caches', '/tmp/docs', '/tmp/downloads']);

export const rnfsMockControl = {
  reset(): void {
    fsFiles.clear();
    fsDirs.clear();
    fsDirs.add('/tmp/caches');
    fsDirs.add('/tmp/docs');
    fsDirs.add('/tmp/downloads');
    jest.clearAllMocks();
  },
  seedFile(path: string, content: string): void {
    const clean = path.replace(/^file:\/\//, '');
    fsFiles.set(clean, content);
  },
  getFile(path: string): string | undefined {
    return fsFiles.get(path.replace(/^file:\/\//, ''));
  },
  listFiles(): string[] {
    return Array.from(fsFiles.keys());
  },
};

export const rnfsModule = {
  CachesDirectoryPath: '/tmp/caches',
  DocumentDirectoryPath: '/tmp/docs',
  DownloadDirectoryPath: '/tmp/downloads',
  exists: jest.fn(async (path: string) => {
    const clean = path.replace(/^file:\/\//, '');
    return fsFiles.has(clean) || fsDirs.has(clean);
  }),
  mkdir: jest.fn(async (path: string) => {
    fsDirs.add(path.replace(/^file:\/\//, ''));
  }),
  readFile: jest.fn(async (path: string) => {
    const clean = path.replace(/^file:\/\//, '');
    return fsFiles.get(clean) ?? '';
  }),
  writeFile: jest.fn(async (path: string, content: string) => {
    const clean = path.replace(/^file:\/\//, '');
    fsFiles.set(clean, content);
  }),
  copyFile: jest.fn(async (src: string, dest: string) => {
    const sClean = src.replace(/^file:\/\//, '');
    const dClean = dest.replace(/^file:\/\//, '');
    fsFiles.set(dClean, fsFiles.get(sClean) ?? 'copied-binary');
  }),
  unlink: jest.fn(async (path: string) => {
    const clean = path.replace(/^file:\/\//, '');
    fsFiles.delete(clean);
    for (const k of Array.from(fsFiles.keys())) {
      if (k.startsWith(`${clean}/`)) fsFiles.delete(k);
    }
    fsDirs.delete(clean);
  }),
  readDir: jest.fn(async (dirPath: string) => {
    const prefix = dirPath.replace(/^file:\/\//, '').replace(/\/+$/, '') + '/';
    const out: Array<{ name: string; path: string; size: number; isFile: () => boolean }> = [];
    for (const [p, content] of fsFiles.entries()) {
      if (p.startsWith(prefix)) {
        out.push({
          name: p.slice(prefix.length),
          path: p,
          size: Buffer.byteLength(content, 'utf8'),
          isFile: () => true,
        });
      }
    }
    return out;
  }),
  stat: jest.fn(async (path: string) => {
    const clean = path.replace(/^file:\/\//, '');
    const content = fsFiles.get(clean) ?? '';
    return { size: Buffer.byteLength(content, 'utf8'), isFile: () => fsFiles.has(clean), isDirectory: () => fsDirs.has(clean) };
  }),
};

export const documentPickerModule = {
  pick: jest.fn(async () => []),
  types: {
    allFiles: '*/*',
    pdf: 'application/pdf',
    images: 'image/*',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    doc: 'application/msword',
    plainText: 'text/plain',
  },
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  isErrorWithCode: jest.fn(() => false),
};

export const imagePickerModule = {
  launchCamera: jest.fn(async () => ({ didCancel: true })),
  launchImageLibrary: jest.fn(async () => ({ didCancel: true })),
};

let iapPurchaseCb: ((purchase: Record<string, unknown>) => void) | null = null;
let iapErrorCb: ((err: unknown) => void) | null = null;

export const iapMockControl = {
  emitPurchaseUpdated(purchase: Record<string, unknown>): void {
    iapPurchaseCb?.(purchase);
  },
  emitPurchaseError(err: unknown): void {
    iapErrorCb?.(err);
  },
  reset(): void {
    iapPurchaseCb = null;
    iapErrorCb = null;
  },
};

export const iapModule = {
  initConnection: jest.fn(async () => true),
  endConnection: jest.fn(async () => true),
  fetchProducts: jest.fn(async () => [
    { productId: 'com.prepassist.pro.monthly', localizedPrice: '₹399' },
    { productId: 'com.prepassist.credits.80', localizedPrice: '₹99' },
  ]),
  getSubscriptions: jest.fn(async () => []),
  getProducts: jest.fn(async () => []),
  requestPurchase: jest.fn(async () => ({ transactionId: 'tx_ios_1' })),
  finishTransaction: jest.fn(async () => undefined),
  getAvailablePurchases: jest.fn(async () => []),
  purchaseUpdatedListener: jest.fn((cb: (p: Record<string, unknown>) => void) => {
    iapPurchaseCb = cb;
    return { remove: jest.fn(() => { iapPurchaseCb = null; }) };
  }),
  purchaseErrorListener: jest.fn((cb: (e: unknown) => void) => {
    iapErrorCb = cb;
    return { remove: jest.fn(() => { iapErrorCb = null; }) };
  }),
};

export const razorpayModule = {
  __esModule: true,
  default: {
    open: jest.fn(async () => ({
      razorpay_payment_id: 'pay_rzp_e2e_1',
      razorpay_signature: 'sig_e2e_1',
    })),
  },
};

const singularUserDetailsInstance = {
  setEmail: jest.fn(),
  setPhoneNumber: jest.fn(),
};

let singularLinkCb: ((params: { deeplink?: string; passthrough?: string; isDeferred?: boolean }) => void) | null = null;

export const singularMockControl = {
  triggerLink(params: { deeplink?: string; passthrough?: string; isDeferred?: boolean }): void {
    singularLinkCb?.(params);
  },
  userDetailsInstance: singularUserDetailsInstance,
};

export const singularModule = {
  Singular: {
    init: jest.fn(),
    setCustomUserId: jest.fn(),
    unsetCustomUserId: jest.fn(),
    setUserDetails: jest.fn(),
    clearUserDetails: jest.fn(),
    event: jest.fn(),
    eventWithArgs: jest.fn(),
    customRevenue: jest.fn(),
    customRevenueWithArgs: jest.fn(),
  },
  SingularUserDetails: jest.fn().mockImplementation(() => singularUserDetailsInstance),
  SingularConfig: jest.fn().mockImplementation(() => ({
    withSessionTimeoutInSec: jest.fn(),
    withSkAdNetworkEnabled: jest.fn(),
    withWaitForTrackingAuthorizationWithTimeoutInterval: jest.fn(),
    withCustomUserId: jest.fn(),
    withSingularLink: jest.fn((cb: (params: { deeplink?: string }) => void) => {
      singularLinkCb = cb;
    }),
  })),
  Events: {
    sngLogin: 'sng_login',
    sngCompleteRegistration: 'sng_complete_registration',
    sngSubscribe: 'sng_subscribe',
    sngEcommercePurchase: 'sng_ecommerce_purchase',
  },
  Attributes: {
    sngAttrContentId: 'sng_attr_content_id',
    sngAttrTransactionId: 'sng_attr_transaction_id',
  },
};

let fgMessageCb: ((msg: Record<string, unknown>) => Promise<void> | void) | null = null;
let bgMessageCb: ((msg: Record<string, unknown>) => Promise<void> | void) | null = null;
let notifeeBgCb: ((ev: Record<string, unknown>) => Promise<void> | void) | null = null;
let notifeeFgCb: ((ev: Record<string, unknown>) => Promise<void> | void) | null = null;
let tokenRefreshCb: ((token: string) => void) | null = null;
let notifOpenedCb: ((msg: Record<string, unknown>) => void) | null = null;

export const pushMockControl = {
  async emitForegroundMessage(msg: Record<string, unknown>): Promise<void> {
    await fgMessageCb?.(msg);
  },
  async emitBackgroundMessage(msg: Record<string, unknown>): Promise<void> {
    await bgMessageCb?.(msg);
  },
  async emitNotifeeBackgroundEvent(ev: Record<string, unknown>): Promise<void> {
    await notifeeBgCb?.(ev);
  },
  async emitNotifeeForegroundEvent(ev: Record<string, unknown>): Promise<void> {
    await notifeeFgCb?.(ev);
  },
  emitTokenRefresh(token: string): void {
    tokenRefreshCb?.(token);
  },
  emitNotificationOpened(msg: Record<string, unknown>): void {
    notifOpenedCb?.(msg);
  },
  reset(): void {
    fgMessageCb = null;
    bgMessageCb = null;
    notifeeBgCb = null;
    notifeeFgCb = null;
    tokenRefreshCb = null;
    notifOpenedCb = null;
  },
};

export const notifeeModule = {
  __esModule: true,
  default: {
    requestPermission: jest.fn(async () => ({ authorizationStatus: 1 })),
    createChannel: jest.fn(async () => 'prepassist_v4'),
    displayNotification: jest.fn(async () => 'notif-e2e-1'),
    createTriggerNotification: jest.fn(async () => 'trigger-e2e-1'),
    cancelNotification: jest.fn(async () => undefined),
    cancelTriggerNotifications: jest.fn(async () => undefined),
    cancelAllNotifications: jest.fn(async () => undefined),
    onForegroundEvent: jest.fn((cb: (ev: Record<string, unknown>) => void) => {
      notifeeFgCb = cb;
      return jest.fn();
    }),
    onBackgroundEvent: jest.fn((cb: (ev: Record<string, unknown>) => void) => {
      notifeeBgCb = cb;
    }),
  },
  EventType: { DISMISSED: 0, PRESS: 1, ACTION_PRESS: 2, DELIVERED: 3 },
  AndroidImportance: { HIGH: 4, DEFAULT: 3 },
  TriggerType: { TIMESTAMP: 0 },
  RepeatFrequency: { DAILY: 1 },
};

const messagingInstance = {
  requestPermission: jest.fn(async () => 1),
  registerDeviceForRemoteMessages: jest.fn(async () => undefined),
  getToken: jest.fn(async () => 'e2e-fcm-token-1'),
  deleteToken: jest.fn(async () => undefined),
  onMessage: jest.fn((cb: (msg: Record<string, unknown>) => void) => {
    fgMessageCb = cb;
    return jest.fn();
  }),
  onTokenRefresh: jest.fn((cb: (tok: string) => void) => {
    tokenRefreshCb = cb;
    return jest.fn();
  }),
  onNotificationOpenedApp: jest.fn((cb: (msg: Record<string, unknown>) => void) => {
    notifOpenedCb = cb;
    return jest.fn();
  }),
  getInitialNotification: jest.fn(async () => null),
  setBackgroundMessageHandler: jest.fn((cb: (msg: Record<string, unknown>) => void) => {
    bgMessageCb = cb;
  }),
};

const messagingFn = Object.assign(() => messagingInstance, {
  AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2, DENIED: 0 },
});

export const messagingModule = {
  __esModule: true,
  default: messagingFn,
  AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2, DENIED: 0 },
  getMessaging: jest.fn(() => messagingInstance),
  requestPermission: jest.fn(async () => 1),
  registerDeviceForRemoteMessages: jest.fn(async () => undefined),
  getToken: jest.fn(async () => 'e2e-fcm-token-1'),
  onMessage: jest.fn((_m: unknown, cb: (msg: Record<string, unknown>) => void) => {
    fgMessageCb = cb;
    return jest.fn();
  }),
  onTokenRefresh: jest.fn((_m: unknown, cb: (tok: string) => void) => {
    tokenRefreshCb = cb;
    return jest.fn();
  }),
  onNotificationOpenedApp: jest.fn((_m: unknown, cb: (msg: Record<string, unknown>) => void) => {
    notifOpenedCb = cb;
    return jest.fn();
  }),
  getInitialNotification: jest.fn(async () => null),
  setBackgroundMessageHandler: jest.fn((_m: unknown, cb: (msg: Record<string, unknown>) => void) => {
    bgMessageCb = cb;
  }),
};

export const googleSigninModule = {
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn(async () => true),
    signIn: jest.fn(async () => ({ data: { idToken: 'google-id-token-e2e' }, idToken: 'google-id-token-e2e' })),
    getTokens: jest.fn(async () => ({ idToken: 'google-id-token-e2e' })),
    signOut: jest.fn(async () => undefined),
  },
  statusCodes: { SIGN_IN_CANCELLED: '12501', IN_PROGRESS: '12502' },
};

export const appleAuthModule = {
  appleAuth: {
    isSupported: true,
    Operation: { LOGIN: 1 },
    Scope: { FULL_NAME: 0, EMAIL: 1 },
    State: { AUTHORIZED: 1, REVOKED: 0 },
    performRequest: jest.fn(async () => ({
      user: 'apple-user-1',
      identityToken: 'apple-id-token-e2e',
      nonce: 'apple-nonce-1',
      fullName: { givenName: 'Ananya', familyName: 'Sharma' },
    })),
    getCredentialStateForUser: jest.fn(async () => 1),
  },
};

export const shareIntentNativeMock = {
  getInitialShareIntent: jest.fn(async () => null as unknown),
  clearShareIntent: jest.fn(),
  savePdfToDownloads: jest.fn(async (_b64: string, name: string) => ({ path: `/tmp/downloads/${name}` })),
  openPdf: jest.fn(async () => undefined),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

export function patchReactNativeRuntimeForE2E(): { shareSpy: jest.Mock; openUrlSpy: jest.SpyInstance } {
  const rn = require('react-native') as {
    NativeModules: Record<string, unknown>;
    Share: { share: jest.Mock };
    Linking: { openURL: (...args: unknown[]) => Promise<unknown> };
  };
  rn.NativeModules.ShareIntentModule = shareIntentNativeMock;
  const shareSpy = jest.fn(async () => ({ action: 'sharedAction' }));
  if (rn.Share) {
    rn.Share.share = shareSpy;
  } else {
    (rn as Record<string, unknown>).Share = { share: shareSpy };
  }
  const openUrlSpy = jest.spyOn(rn.Linking, 'openURL').mockResolvedValue(true as never);
  return { shareSpy, openUrlSpy };
}

describe('E2E setup contract: nativeMocks', () => {
  it('provides stateful virtual FS and native payment/push/share mocks without mutating jest.setup.js', async () => {
    rnfsMockControl.reset();
    await rnfsModule.writeFile('/tmp/caches/sample.txt', 'upsc-notes');
    expect(await rnfsModule.exists('/tmp/caches/sample.txt')).toBe(true);
    expect(await rnfsModule.readFile('/tmp/caches/sample.txt')).toBe('upsc-notes');
    const dir = await rnfsModule.readDir('/tmp/caches');
    expect(dir.some(f => f.name === 'sample.txt')).toBe(true);
  });
});
