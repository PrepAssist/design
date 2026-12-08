import { auth } from './firebase';
import { getS } from '../store';

let overrideUid: string | null = null;
let demoHarnessOverride: boolean | null = null;

/** Allow tests or bootstrap to reflect the active authenticated UID. */
export function setSessionUid(uid: string | null): void {
  overrideUid = uid;
}

/** Allow Jest integration tests to disable demo-harness mode and run real production flows. */
export function setDemoHarnessOverride(val: boolean | null): void {
  demoHarnessOverride = val;
}

/**
 * True only when running inside Jest or via the screenshot harness (`prepassist://insets/zero`).
 * Always false during normal real user app execution on iOS/Android.
 */
export function isDemoHarnessMode(): boolean {
  if (demoHarnessOverride !== null) return demoHarnessOverride;
  if (getS().insetsMode === 'zero') return true;
  if (typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID)) return true;
  return false;
}

/** Returns the active Firebase Auth UID (or null when running in unauthenticated demo/test mode). */
export function getCurrentUid(): string | null {
  return overrideUid ?? auth.currentUser?.uid ?? null;
}

/**
 * True whenever a real signed-in user session is active.
 * Unauthenticated test runs (`resetStore()`) and preview deep links return false so deterministic
 * prototype fixtures continue to work unchanged.
 */
export function isLiveSession(): boolean {
  return getCurrentUid() !== null;
}

export async function getIdTokenSafe(forceRefresh = false): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export function triggerHaptic(
  _kind: 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error' = 'light',
): void {
  // No-op: CONTRACT.md §10 forbids platform haptic engines.
}

export function formatDateShort(ts?: number | Date | string): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let date: Date;
  if (!ts) {
    date = new Date();
  } else if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === 'number') {
    date = new Date(ts > 1e11 ? ts : ts * 1000);
  } else {
    date = new Date(ts);
  }
  if (Number.isNaN(date.getTime())) date = new Date();
  return `${date.getDate()} ${months[date.getMonth()] || 'Jan'}`;
}

export function formatTimeAgo(ts?: number): string {
  if (!ts) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return formatDateShort(ts);
}

export function toFriendlyError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!err) return fallback;
  const raw = typeof err === 'string' ? err : err instanceof Error ? err.message : String(err);
  if (!raw || raw === '[object Object]') return fallback;
  if (raw === 'INSUFFICIENT_CREDITS' || raw.includes('INSUFFICIENT_CREDITS')) {
    return 'Not enough credits. Please top up or upgrade your plan.';
  }
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
    return 'Incorrect email or password.';
  }
  if (raw.includes('auth/user-not-found')) {
    return 'No account found with that email.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account already exists with this email.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Password should be at least 6 characters.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (raw.includes('auth/network-request-failed')) {
    return 'Network unavailable. Check your internet connection.';
  }
  if (raw.includes('auth/requires-recent-login')) {
    return 'Please sign out and sign back in before deleting your account.';
  }
  if (raw.includes('auth/missing-client-identifier') || raw.includes('auth/app-not-authorized')) {
    return 'Mobile OTP app verification failed. Please update the app or try again.';
  }
  if (raw.includes('auth/captcha-check-failed')) {
    return 'Security check failed. Please try again.';
  }
  if (raw.includes('auth/quota-exceeded')) {
    return 'SMS quota exceeded. Please try again later.';
  }
  if (raw.includes('auth/invalid-verification-code') || raw.includes('auth/missing-verification-code')) {
    return 'Incorrect SMS verification code. Please try again.';
  }
  if (raw.includes('auth/code-expired') || raw.includes('auth/session-expired')) {
    return 'This SMS code has expired. Tap Resend SMS OTP to get a new code.';
  }
  if (raw.includes('auth/provider-already-linked')) {
    return 'This mobile number is already verified for your account.';
  }
  if (raw.includes('auth/credential-already-in-use')) {
    return 'This mobile number is already linked to another account. Please sign in instead.';
  }
  if (raw.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (raw.includes('auth/user-disabled')) {
    return 'This account has been disabled. Please contact support.';
  }
  if (raw.includes('auth/operation-not-allowed') || raw.includes('auth/internal-error')) {
    return 'Verification service is temporarily unavailable. Please try again.';
  }
  if (raw.includes('auth/invalid-phone-number')) {
    return 'Please enter a valid mobile number with country code.';
  }
  if (raw.includes('User not found.') && raw.includes('401')) {
    return 'AI Mentor service authentication failed on the server. Please try again later.';
  }
  const jsonStart = raw.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart)) as { error?: { message?: string } | string; detail?: string; message?: string };
      const nested = typeof parsed.error === 'object' ? parsed.error?.message : parsed.error;
      const clean = nested || parsed.detail || parsed.message;
      if (clean && typeof clean === 'string' && !/firebase:\s*error|auth\//i.test(clean)) {
        return clean.length > 140 ? clean.slice(0, 137) + '...' : clean;
      }
    } catch {
      // fall through
    }
  }
  if (/firebase:\s*error|auth\//i.test(raw)) {
    return fallback;
  }
  return raw.length > 140 ? raw.slice(0, 137) + '...' : raw;
}
