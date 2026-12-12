export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function normalizePhoneE164(raw: string): string {
  const trimmed = raw.trim();
  let digits = trimmed.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (trimmed.startsWith('+') && digits.length >= 10) {
    return `+${digits}`;
  }
  return digits ? `+${digits}` : '';
}

export const AUTH_MESSAGES = {
  EMAIL_ALREADY_EXISTS: 'Account already exists. Sign in instead.',
  EMAIL_REGISTERED_PROVIDER: (provider: 'Google' | 'Apple') =>
    `This email is registered with ${provider}. Use that button.`,
  PHONE_ALREADY_REGISTERED: 'This number is already registered. Sign in instead.',
  PHONE_NOT_FOUND: 'No account found with this number. Please switch to Create account.',
  PHONE_UNVERIFIED_PROVIDER: (method: string) =>
    `This phone number is saved on your ${method} account, but hasn't been OTP-verified yet. Sign in with ${method} and verify it in Account Details first.`,
  EMAIL_NOT_FOUND: 'No account found with this email. Please switch to Create account.',
  WRONG_PASSWORD: 'Incorrect password. Try again or tap Forgot password?',
  EMAIL_PROVIDER_ONLY: (provider: 'Google' | 'Apple') =>
    `This email signs in with ${provider}. Use that button.`,
  EMAIL_ALREADY_IN_USE_OTHER: 'This email is already used by another account.',
  EMAIL_SAME_AS_CURRENT: 'This is already your email.',
  PHONE_ALREADY_IN_USE_OTHER: 'This number is already used by another account.',
  PHONE_SAME_AS_CURRENT: 'This is already your number.',
  RESET_LINK_SENT: 'Reset link sent',
  SESSION_REVOKED: 'Your session expired or was signed out from another device. Please sign in again.',
  ACCOUNT_DISABLED: 'This account has been disabled. Please contact support.',
} as const;

export const AUTH_LOADING_LABELS = {
  SIGN_IN: 'Signing in…',
  CREATE_ACCOUNT: 'Creating account…',
  SEND_OTP: 'Sending OTP…',
  VERIFY: 'Verifying…',
  RESEND: 'Resending…',
  SEND_RESET_LINK: 'Sending link…',
  SAVE: 'Saving…',
  GOOGLE: 'Connecting to Google…',
  APPLE: 'Connecting to Apple…',
  LOGOUT: 'Signing out…',
  DELETE: 'Deleting…',
} as const;
