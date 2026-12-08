import { Platform } from 'react-native';
import { hasNativeModule } from './nativeAvailability';
import { auth } from './firebase';
import { API_BASE_URL } from './api';
import { trackSingularEvent, SingularEvents, SingularAttributes } from './singular';

interface IAPProduct {
  productId?: string;
  id?: string;
  localizedPrice?: string;
  displayPrice?: string;
}

interface IAPPurchase {
  productId: string;
  transactionId?: string;
  originalTransactionIdIOS?: string;
  originalTransactionId?: string;
  purchaseToken?: string;
  transactionReceipt?: string;
  transactionDate?: number | string;
}

interface IAPModuleShape {
  initConnection?: () => Promise<boolean>;
  endConnection?: () => Promise<boolean>;
  fetchProducts?: (opts: { skus: string[]; type?: 'subs' | 'in-app' | 'all' }) => Promise<IAPProduct[]>;
  getSubscriptions?: (opts: { skus: string[] }) => Promise<IAPProduct[]>;
  getProducts?: (opts: { skus: string[] }) => Promise<IAPProduct[]>;
  requestPurchase?: (opts: Record<string, unknown>) => Promise<unknown>;
  finishTransaction?: (opts: { purchase: IAPPurchase; isConsumable?: boolean }) => Promise<void>;
  getAvailablePurchases?: () => Promise<IAPPurchase[]>;
  purchaseUpdatedListener?: (cb: (purchase: IAPPurchase) => void) => { remove?: () => void };
  purchaseErrorListener?: (cb: (error: unknown) => void) => { remove?: () => void };
}

let cachedIap: IAPModuleShape | null | undefined;

function getIapModule(): IAPModuleShape | null {
  if (Platform.OS !== 'ios' || !hasNativeModule('NitroModules')) {
    return null;
  }
  if (cachedIap !== undefined) return cachedIap;
  try {
    cachedIap = require('react-native-iap') as IAPModuleShape;
  } catch {
    cachedIap = null;
  }
  return cachedIap;
}

export const IOS_PRODUCTS = {
  PRO: 'com.prepassist.pro.monthly',
  ULTIMATE: 'com.prepassist.ultimate.monthly',
  CLOUD_VAULT: 'com.prepassist.cloudvault.monthly',
  STARTER: 'com.prepassist.test.monthly',
  CREDIT_1: 'com.prepassist.credits.1',
  CREDIT_80: 'com.prepassist.credits.80',
  CREDIT_170: 'com.prepassist.credits.170',
  CREDIT_280: 'com.prepassist.credits.280',
  CREDIT_399: 'com.prepassist.credits.399',
} as const;

export const IOS_SUB_IDS: string[] = [
  IOS_PRODUCTS.PRO,
  IOS_PRODUCTS.ULTIMATE,
  IOS_PRODUCTS.CLOUD_VAULT,
  IOS_PRODUCTS.STARTER,
];

export const IOS_CONSUMABLE_IDS: string[] = [
  IOS_PRODUCTS.CREDIT_1,
  IOS_PRODUCTS.CREDIT_80,
  IOS_PRODUCTS.CREDIT_170,
  IOS_PRODUCTS.CREDIT_280,
  IOS_PRODUCTS.CREDIT_399,
];

export const IOS_PRODUCT_IDS: string[] = [...IOS_SUB_IDS, ...IOS_CONSUMABLE_IDS];

export function mapPurchaseTargetToSku(kind: string, id: string): string {
  if (kind === 'plan') {
    if (id === 'ultimate') return IOS_PRODUCTS.ULTIMATE;
    if (id === 'vault' || id === 'cloudvault') return IOS_PRODUCTS.CLOUD_VAULT;
    if (id === 'starter') return IOS_PRODUCTS.STARTER;
    return IOS_PRODUCTS.PRO;
  }
  if (id.includes('399')) return IOS_PRODUCTS.CREDIT_399;
  if (id.includes('280')) return IOS_PRODUCTS.CREDIT_280;
  if (id.includes('170')) return IOS_PRODUCTS.CREDIT_170;
  if (id.includes('80')) return IOS_PRODUCTS.CREDIT_80;
  return IOS_PRODUCTS.CREDIT_1;
}

export async function verifyPurchaseOnBackend(purchase: IAPPurchase): Promise<Record<string, unknown>> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('User token not available. Please sign in.');

  const txId = purchase.transactionId || `tx_${Date.now()}`;
  const response = await fetch(`${API_BASE_URL}/api/iap/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      productId: purchase.productId,
      transactionId: txId,
      originalTransactionId: purchase.originalTransactionId || purchase.originalTransactionIdIOS || txId,
      purchaseToken: purchase.purchaseToken || purchase.transactionReceipt || '',
      purchaseDate: new Date(Number(purchase.transactionDate) || Date.now()).toISOString(),
      environment: typeof __DEV__ !== 'undefined' && __DEV__ ? 'Sandbox' : 'Production',
      platform: 'ios',
    }),
  });

  const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(String(result.detail || result.message || `IAP verification failed (${response.status})`));
  }
  return result;
}

export function setupIAPListeners(
  onSuccess: (data: { purchase: IAPPurchase; result: Record<string, unknown> }) => void,
  onError: (error: unknown) => void,
): () => void {
  const iapModule = getIapModule();
  if (Platform.OS !== 'ios' || !iapModule) return () => {};

  let purchaseSub: { remove?: () => void } | undefined;
  let errorSub: { remove?: () => void } | undefined;
  const inFlightTxIds = new Set<string>();

  try {
    purchaseSub = iapModule.purchaseUpdatedListener?.(async (purchase: IAPPurchase) => {
      const txKey = purchase.transactionId || `${purchase.productId}:${purchase.purchaseToken || ''}`;
      if (txKey && inFlightTxIds.has(txKey)) return;
      if (txKey) inFlightTxIds.add(txKey);
      try {
        const result = await verifyPurchaseOnBackend(purchase);
        const isSub = IOS_SUB_IDS.includes(purchase.productId);
        await iapModule.finishTransaction?.({ purchase, isConsumable: !isSub });
        trackSingularEvent(isSub ? SingularEvents.sngSubscribe : SingularEvents.sngEcommercePurchase, {
          [SingularAttributes.sngAttrContentId]: purchase.productId,
          [SingularAttributes.sngAttrTransactionId]: purchase.transactionId || '',
        });
        onSuccess({ purchase, result });
      } catch (err) {
        onError(err);
      } finally {
        if (txKey) inFlightTxIds.delete(txKey);
      }
    });

    errorSub = iapModule.purchaseErrorListener?.(error => {
      onError(error);
    });
  } catch {
    // Non-fatal in simulator/headless
  }

  return () => {
    purchaseSub?.remove?.();
    errorSub?.remove?.();
  };
}

const storeKitPrices = new Map<string, string>();
const storeKitListeners = new Set<() => void>();

function cacheStoreKitProducts(products: IAPProduct[] | undefined): void {
  if (!Array.isArray(products) || products.length === 0) return;
  let changed = false;
  for (const item of products) {
    const sku = item.productId || item.id;
    const price = item.localizedPrice || item.displayPrice;
    if (sku && price && storeKitPrices.get(sku) !== price) {
      storeKitPrices.set(sku, price);
      changed = true;
    }
  }
  if (changed) {
    storeKitListeners.forEach(cb => cb());
  }
}

export function getStoreKitDisplayPrice(sku: string): string | null {
  return storeKitPrices.get(sku) ?? null;
}

export function resolveDisplayPrice(kind: string, id: string, fallbackInr: number): string {
  if (Platform.OS === 'ios') {
    const sku = mapPurchaseTargetToSku(kind, id);
    const localized = storeKitPrices.get(sku);
    if (localized) return localized;
  }
  return `₹${fallbackInr}`;
}

export function subscribeStoreKitPrices(cb: () => void): () => void {
  storeKitListeners.add(cb);
  return () => {
    storeKitListeners.delete(cb);
  };
}

export async function initializeStoreKit(): Promise<void> {
  const iapModule = getIapModule();
  if (Platform.OS !== 'ios' || !iapModule) return;
  try {
    await iapModule.initConnection?.();
    if (iapModule.fetchProducts) {
      const [subs, consumables] = await Promise.all([
        iapModule.fetchProducts({ skus: IOS_SUB_IDS, type: 'subs' }).catch(() => [] as IAPProduct[]),
        iapModule.fetchProducts({ skus: IOS_CONSUMABLE_IDS, type: 'in-app' }).catch(() => [] as IAPProduct[]),
      ]);
      cacheStoreKitProducts(subs);
      cacheStoreKitProducts(consumables);
    } else {
      const [subs, consumables] = await Promise.all([
        iapModule.getSubscriptions?.({ skus: IOS_SUB_IDS }).catch(() => [] as IAPProduct[]),
        iapModule.getProducts?.({ skus: IOS_CONSUMABLE_IDS }).catch(() => [] as IAPProduct[]),
      ]);
      cacheStoreKitProducts(subs);
      cacheStoreKitProducts(consumables);
    }
  } catch {
    // StoreKit may be unavailable on simulator without StoreKit config
  }
}

export async function purchaseProduct(productId: string): Promise<unknown> {
  const iapModule = getIapModule();
  if (Platform.OS !== 'ios' || !iapModule?.requestPurchase) {
    throw new Error('Apple In-App Purchases are only supported on iOS.');
  }
  return iapModule.requestPurchase({
    request: {
      apple: {
        sku: productId,
        andDangerouslyFinishTransactionAutomatically: false,
      },
    },
    type: 'in-app',
  });
}

export async function purchaseSubscription(subscriptionId: string): Promise<unknown> {
  const iapModule = getIapModule();
  if (Platform.OS !== 'ios' || !iapModule?.requestPurchase) {
    throw new Error('Apple Subscriptions are only supported on iOS.');
  }
  return iapModule.requestPurchase({
    request: {
      apple: {
        sku: subscriptionId,
        andDangerouslyFinishTransactionAutomatically: false,
      },
    },
    type: 'subs',
  });
}

export async function restoreUserPurchases(
  onSuccess?: (data: { productId: string; result: Record<string, unknown> }) => void,
  onError?: (error: unknown) => void,
): Promise<number> {
  const iapModule = getIapModule();
  if (Platform.OS !== 'ios' || !iapModule?.getAvailablePurchases) return 0;
  try {
    const purchases = await iapModule.getAvailablePurchases();
    let restoredCount = 0;
    for (const purchase of purchases || []) {
      try {
        const result = await verifyPurchaseOnBackend(purchase);
        const isSub = IOS_SUB_IDS.includes(purchase.productId);
        await iapModule.finishTransaction?.({ purchase, isConsumable: !isSub });
        onSuccess?.({ productId: purchase.productId, result });
        restoredCount++;
      } catch {
        // Skip invalid or already-consumed entries
      }
    }
    return restoredCount;
  } catch (err) {
    onError?.(err);
    throw err;
  }
}
