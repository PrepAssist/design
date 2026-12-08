import { Platform } from 'react-native';
import type { SingularLinkParams } from 'singular-react-native';
import { handleLink } from '../shell/deeplinks';
import { hasNativeModule } from './nativeAvailability';

export const SingularEvents = {
  sngLogin: 'sng_login',
  sngCompleteRegistration: 'sng_complete_registration',
  sngSubscribe: 'sng_subscribe',
  sngEcommercePurchase: 'sng_ecommerce_purchase',
} as const;

export const SingularAttributes = {
  sngAttrContentId: 'sng_attr_content_id',
  sngAttrTransactionId: 'sng_attr_transaction_id',
} as const;

type SingularSdk = typeof import('singular-react-native');
export type SingularDeepLinkHandler = (params: SingularLinkParams) => void;

let cachedSingular: SingularSdk | null | undefined;
let customDeepLinkHandler: SingularDeepLinkHandler | null = null;

function getSingularSdk(): SingularSdk | null {
  if (cachedSingular !== undefined) return cachedSingular;
  if (Platform.OS === 'web' || !hasNativeModule('SingularBridge')) {
    cachedSingular = null;
    return null;
  }
  try {
    cachedSingular = require('singular-react-native') as SingularSdk;
  } catch {
    cachedSingular = null;
  }
  return cachedSingular;
}

const SINGULAR_API_KEY = process.env.EXPO_PUBLIC_SINGULAR_API_KEY || 'prepassist_3eea95d7';
const SINGULAR_API_SECRET = process.env.EXPO_PUBLIC_SINGULAR_API_SECRET || '4619d058ad4803cbc50c33c3175905d6';

let isInitialized = false;

/**
 * Register a callback handler for Singular Links (deep linking and deferred deep linking).
 */
export function setSingularLinkHandler(handler: SingularDeepLinkHandler | null): void {
  customDeepLinkHandler = handler;
}

export function initSingular(customUserId?: string, onDeepLink?: SingularDeepLinkHandler): void {
  if (Platform.OS === 'web') return;
  if (onDeepLink) {
    customDeepLinkHandler = onDeepLink;
  }
  if (isInitialized) {
    if (customUserId) setSingularCustomUserId(customUserId);
    return;
  }
  const sdk = getSingularSdk();
  if (!sdk) return;
  try {
    const config = new sdk.SingularConfig(SINGULAR_API_KEY, SINGULAR_API_SECRET);
    config.withSessionTimeoutInSec(60);
    config.withSkAdNetworkEnabled(true);
    if (Platform.OS === 'ios') {
      config.withWaitForTrackingAuthorizationWithTimeoutInterval(300);
    }
    if (customUserId) config.withCustomUserId(customUserId);
    config.withSingularLink((params: SingularLinkParams) => {
      if (customDeepLinkHandler) {
        try {
          customDeepLinkHandler(params);
        } catch {
          // Non-fatal
        }
        return;
      }
      if (params?.deeplink) {
        try {
          handleLink(params.deeplink);
        } catch {
          // Non-fatal
        }
      }
    });
    sdk.Singular.init(config);
    isInitialized = true;
  } catch {
    // Safe fallback when native SDK unavailable
  }
}

export function setSingularCustomUserId(userId: string): void {
  if (!userId) return;
  const sdk = getSingularSdk();
  if (!sdk) return;
  try {
    sdk.Singular.setCustomUserId(userId);
  } catch {
    // Non-fatal
  }
}

export function unsetSingularCustomUserId(): void {
  const sdk = getSingularSdk();
  if (!sdk) return;
  try {
    sdk.Singular.unsetCustomUserId();
  } catch {
    // Non-fatal
  }
}

export function setSingularUserDetails(email?: string, phone?: string): void {
  const sdk = getSingularSdk();
  if (!sdk) return;
  try {
    const userDetails = new sdk.SingularUserDetails();
    if (email) userDetails.setEmail(email);
    if (phone) userDetails.setPhoneNumber(phone);
    sdk.Singular.setUserDetails(userDetails);
  } catch {
    // Non-fatal
  }
}

export function clearSingularUserDetails(): void {
  const sdk = getSingularSdk();
  if (!sdk) return;
  try {
    sdk.Singular.clearUserDetails();
  } catch {
    // Non-fatal
  }
}

export function trackSingularEvent(eventName: string, attributes?: Record<string, string | number | boolean>): void {
  const sdk = getSingularSdk();
  if (!sdk) return;
  try {
    if (attributes && Object.keys(attributes).length > 0) {
      sdk.Singular.eventWithArgs(eventName, attributes);
    } else {
      sdk.Singular.event(eventName);
    }
  } catch {
    // Non-fatal
  }
}

export function trackSingularRevenue(
  eventName: string,
  currency: string,
  amount: number,
  attributes?: Record<string, string | number | boolean>,
): void {
  const sdk = getSingularSdk();
  if (!sdk) return;
  try {
    if (attributes && Object.keys(attributes).length > 0) {
      sdk.Singular.customRevenueWithArgs(eventName, currency, amount, attributes);
    } else {
      sdk.Singular.customRevenue(eventName, currency, amount);
    }
  } catch {
    // Non-fatal
  }
}

export function trackSingularInAppPurchase(
  eventName: string,
  purchase: unknown,
  attributes?: Record<string, string | number | boolean>,
): void {
  const sdk = getSingularSdk();
  if (!sdk) return;
  try {
    if (attributes && Object.keys(attributes).length > 0) {
      sdk.Singular.inAppPurchaseWithArgs(eventName, purchase, attributes);
    } else {
      sdk.Singular.inAppPurchase(eventName, purchase);
    }
  } catch {
    // Non-fatal
  }
}
