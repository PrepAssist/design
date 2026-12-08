import { Platform } from 'react-native';

const mockGetDoc = jest.fn();
const mockSetDoc = jest.fn();
const mockDoc = jest.fn((_db: unknown, col: string, id: string) => ({ col, id }));

jest.mock('../services/firebase', () => ({
  auth: { currentUser: { uid: 'user-pay-1' } },
  db: {},
}));

jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  deleteDoc: jest.fn(),
  doc: (...args: unknown[]) => mockDoc(args[0], String(args[1]), String(args[2])),
  getDoc: (...args: unknown[]) => mockGetDoc(...args),
  getDocs: jest.fn(),
  query: jest.fn(),
  setDoc: (...args: unknown[]) => mockSetDoc(...args),
  updateDoc: jest.fn(),
  where: jest.fn(),
  writeBatch: jest.fn(),
}));

const mockRazorpayOpen = jest.fn();
jest.mock('react-native-razorpay', () => ({
  __esModule: true,
  default: {
    open: (...args: unknown[]) => mockRazorpayOpen(...args),
  },
}));

const mockCreateRazorpayOrderAPI = jest.fn();
const mockVerifyRazorpayPaymentAPI = jest.fn();
jest.mock('../services/api', () => ({
  createRazorpayOrderAPI: (...args: unknown[]) => mockCreateRazorpayOrderAPI(...args),
  verifyRazorpayPaymentAPI: (...args: unknown[]) => mockVerifyRazorpayPaymentAPI(...args),
}));

const mockFetchUserPayments = jest.fn();
jest.mock('../services/sync', () => ({
  fetchUserPayments: (...args: unknown[]) => mockFetchUserPayments(...args),
}));

const mockPurchaseProduct = jest.fn();
const mockPurchaseSubscription = jest.fn();
const mockRestoreUserPurchases = jest.fn();
jest.mock('../services/iap', () => ({
  IOS_SUB_IDS: ['com.prepassist.pro.monthly', 'com.prepassist.ultimate.monthly'],
  mapPurchaseTargetToSku: (kind: string, target: string) => {
    if (kind === 'plan' && target === 'pro') return 'com.prepassist.pro.monthly';
    if (kind === 'vault') return 'com.prepassist.cloudvault.addon';
    return 'com.prepassist.credits.80';
  },
  purchaseProduct: (...args: unknown[]) => mockPurchaseProduct(...args),
  purchaseSubscription: (...args: unknown[]) => mockPurchaseSubscription(...args),
  restoreUserPurchases: (...args: unknown[]) => mockRestoreUserPurchases(...args),
}));

jest.mock('../services/nativeAvailability', () => ({
  hasNativeModule: () => true,
}));

jest.mock('../services/session', () => ({
  getCurrentUid: () => 'user-pay-1',
  isDemoHarnessMode: () => false,
  isLiveSession: () => true,
  setSessionUid: jest.fn(),
  toFriendlyError: (err: unknown, fallback: string) =>
    err instanceof Error ? err.message : fallback,
}));

jest.mock('../services/singular', () => ({
  clearSingularUserDetails: jest.fn(),
  SingularEvents: {
    sngSubscribe: 'sng_subscribe',
    sngEcommercePurchase: 'sng_ecommerce_purchase',
  },
  trackSingularRevenue: jest.fn(),
  unsetSingularCustomUserId: jest.fn(),
}));

import { handlers as accountActions } from './account';
import { getS, resetStore, setS } from '../store';

describe('payments actions (Android & iOS)', () => {
  const origOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    resetStore();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    setS({
      user: {
        ...getS().user,
        name: 'Test User',
        email: 'test@prepassist.in',
      },
      buyStep: 'confirm',
    });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: origOS, configurable: true });
  });

  test('Android byPay completes Razorpay flow and writes plain numeric credits & timestamp', async () => {
    mockCreateRazorpayOrderAPI.mockResolvedValue({ id: 'order_123', amount: 39900 });
    mockRazorpayOpen.mockResolvedValue({
      razorpay_payment_id: 'pay_abc123',
      razorpay_signature: 'sig_xyz',
    });
    mockVerifyRazorpayPaymentAPI.mockResolvedValue({ success: true });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ credits: 50, tier: 'free', storageLimitBytes: 0 }),
    });
    mockSetDoc.mockResolvedValue(undefined);
    mockFetchUserPayments.mockResolvedValue([
      {
        id: 'pay_abc123',
        k: 'pro',
        t: 'Pro Monthly',
        d: 'Today',
        m: 'Razorpay',
        amt: 499,
      },
    ]);

    await accountActions.byPay('plan:pro');

    expect(mockCreateRazorpayOrderAPI).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 39900, currency: 'INR' }),
    );
    expect(mockRazorpayOpen).toHaveBeenCalled();
    expect(mockVerifyRazorpayPaymentAPI).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 'pay_abc123', userId: 'user-pay-1' }),
    );
    // Plain numeric credits (50 + 100) — no Firestore increment() sentinel
    expect(mockSetDoc).toHaveBeenCalledWith(
      { col: 'users', id: 'user-pay-1' },
      expect.objectContaining({
        credits: 150,
        tier: 'pro',
        zeroCreditsEmailSent: false,
      }),
      { merge: true },
    );
    // Plain numeric timestamp in payments doc
    expect(mockSetDoc).toHaveBeenCalledWith(
      { col: 'payments', id: 'pay_abc123' },
      expect.objectContaining({
        paymentId: 'pay_abc123',
        date: expect.any(Number),
      }),
    );
    expect(getS().buyStep).toBe('done');
    expect(getS().me.plan).toBe('pro');
    expect(getS().me.credits).toBe(150);
  });

  test('iOS byPay dispatches StoreKit purchaseSubscription for Pro plan', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    mockPurchaseSubscription.mockResolvedValue(undefined);

    await accountActions.byPay('plan:pro');

    expect(mockPurchaseSubscription).toHaveBeenCalledWith('com.prepassist.pro.monthly');
    expect(mockCreateRazorpayOrderAPI).not.toHaveBeenCalled();
  });

  test('iOS restore refreshes both payments and user entitlement snapshot', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    mockRestoreUserPurchases.mockResolvedValue(1);
    mockFetchUserPayments.mockResolvedValue([
      {
        id: 'tx_ios_1',
        k: 'ultimate',
        t: 'Ultimate Monthly',
        d: 'Today',
        m: 'Apple In-App Purchase',
        amt: 999,
      },
    ]);
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        tier: 'ultimate',
        credits: 1500,
        hasCloudNotes: true,
        storageLimitBytes: 1024 * 1024 * 1024,
      }),
    });

    await accountActions.restore(undefined);

    expect(mockRestoreUserPurchases).toHaveBeenCalledTimes(1);
    expect(getS().me.plan).toBe('ultimate');
    expect(getS().me.credits).toBe(1500);
    expect(getS().me.vault).toBe(true);
    expect(getS().me.payments).toHaveLength(1);
  });
});
