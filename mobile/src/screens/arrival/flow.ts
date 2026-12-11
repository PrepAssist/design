// Source: PrepAssist.html L5896-L5985 (setIntro, introNext, authTab, submitAuth, verified, resend)
// Source: PrepAssist.html L5783-L5794 (runBook)
// Source: PrepAssist.html L5806-L5819 (openBook)
// Source: PrepAssist.html L5820-L5831 (turnPage)
// Source: PrepAssist.html L5833-L5840 (bookExit)
// Source: PrepAssist.html L5616-L5627 (go: the intro / auth / verify resets), L6984-L6992 (the A entries)
// The logic of the arrival stage (book, intro, auth and verify), working on the store instead of the DOM.
import { Platform } from 'react-native';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  OAuthProvider,
  PhoneAuthProvider,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth';
import { addDoc, collection, doc, getDoc, getDocs, limit, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { closeSheet, go, openSheet, toast } from '../../navigation/nav';
import { getS, setS } from '../../store';
import type { AuthFieldId } from '../../store/slices/arrival';
import { auth, db } from '../../services/firebase';
import safeStorage from '../../services/safeStorage';
import {
  checkAuthAvailabilityAPI,
  updateVerifiedPhoneAPI,
  completeSignupAPI,
  issueTrustedDeviceAPI,
  loginWithTrustedDeviceAPI,
  recordAuthLogAPI,
  sendEmailOtpAPI,
  sendWelcomeEmailAPI,
  verifyEmailOtpAPI,
} from '../../services/api';
import { hasNativeModule } from '../../services/nativeAvailability';
import { isDemoHarnessMode, setSessionUid, toFriendlyError } from '../../services/session';
import { SingularEvents, trackSingularEvent } from '../../services/singular';
import { dismissKeyboard } from '../../shell/keyboard';
import { sfx } from './sfx';

const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

export const TRUSTED_DEVICE_STORAGE_KEY = 'prepassist_trusted_device_token';

export function formatPhoneE164(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('+')) {
    return trimmed.replace(/[^\d+]/g, '');
  }
  let digits = trimmed.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  return `+${digits}`;
}

export function normalizePhoneDigits(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  return digits;
}

export function isValidIndianMobile(raw: string): boolean {
  return /^[6-9]\d{9}$/.test(normalizePhoneDigits(raw));
}

export function detectIdentifierType(input: string): 'empty' | 'phone' | 'email' {
  const trimmed = input.trim();
  if (!trimmed) return 'empty';
  if (trimmed.includes('@')) return 'email';
  const stripped = trimmed.replace(/[\s\-()]/g, '');
  if (/^\+?\d+$/.test(stripped)) {
    return 'phone';
  }
  return 'email';
}

async function issueAndStoreTrustedDevice(): Promise<void> {
  const token = await issueTrustedDeviceAPI();
  if (token) {
    await safeStorage.setItem(TRUSTED_DEVICE_STORAGE_KEY, token).catch(() => { });
  }
}

const autoVerifiedByPhone = new Map<string, { verificationId: string; code?: string; at: number }>();

export function consumeAutoVerifiedPhone(e164Phone: string): { verificationId: string; code?: string } | null {
  const auto = autoVerifiedByPhone.get(e164Phone);
  if (!auto || Date.now() - auto.at > 120_000) return null;
  autoVerifiedByPhone.delete(e164Phone);
  return { verificationId: auto.verificationId, code: auto.code };
}

export function clearPendingAuthSession(): void {
  pendingSignup = null;
  autoVerifiedByPhone.clear();
  __resetFlowTimers();
}

function getFirebaseErrCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code ?? '');
  }
  return '';
}

function isAutoRetryablePhoneErr(err: unknown): boolean {
  const rawCode = getFirebaseErrCode(err);
  const rawMsg = err instanceof Error ? err.message : String(err ?? '');
  return (
    rawCode === 'auth/code-expired' ||
    rawCode === 'auth/session-expired' ||
    rawCode === 'auth/invalid-verification-code' ||
    rawMsg.includes('auth/code-expired') ||
    rawMsg.includes('auth/session-expired') ||
    rawMsg.includes('auth/invalid-verification-code')
  );
}

/**
 * Completes sign-in for an Android auto-verified phone snapshot.
 * When `autoPhone.code` is empty (Play Integrity instant verification), uses the native
 * `@react-native-firebase/auth` credential directly instead of JS `PhoneAuthProvider.credential(id, '')`.
 */
async function signInWithAutoPhone(autoPhone: {
  verificationId: string;
  code?: string;
}): Promise<{ user: User } | null> {
  const code = (autoPhone.code ?? '').trim();
  if (code) {
    return signInWithCredential(auth, PhoneAuthProvider.credential(autoPhone.verificationId, code));
  }
  try {
    const rnAuthMod = require('@react-native-firebase/auth') as {
      default?: (() => {
        signInWithCredential?: (cred: unknown) => Promise<{ user?: User }>;
      }) & {
        PhoneAuthProvider?: {
          credential?: (token: string | null, secret?: string) => unknown;
        };
      };
    };
    const nativeProvider = rnAuthMod?.default?.PhoneAuthProvider;
    const nativeAuth = typeof rnAuthMod?.default === 'function' ? rnAuthMod.default() : null;
    if (
      nativeProvider &&
      typeof nativeProvider.credential === 'function' &&
      nativeAuth &&
      typeof nativeAuth.signInWithCredential === 'function'
    ) {
      const nativeCred = nativeProvider.credential(null, '');
      const res = await nativeAuth.signInWithCredential(nativeCred);
      if (res?.user) {
        return { user: res.user };
      }
    }
  } catch {
    // Fall back cleanly if native instant sign-in is unavailable
  }
  return null;
}

function logPhoneOtpEvent(stage: string, e164Phone: string, err?: unknown): void {
  try {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    const message = err instanceof Error ? err.message : err ? String(err) : '';
    addDoc(collection(db, 'system_logs'), {
      type: 'phone_otp',
      stage,
      phoneSuffix: e164Phone.slice(-4),
      platform: Platform.OS,
      uid: auth.currentUser?.uid || null,
      errorCode: code || null,
      errorMessage: message ? message.slice(0, 300) : null,
      createdAt: Date.now(),
    }).catch(() => { });
  } catch {
    // Non-fatal telemetry
  }
}

export function withAuthTimeout<T>(promise: Promise<T>, label = 'Authentication request', ms = 20_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out. Please try again.`));
    }, ms);
    if (typeof (timer as unknown as { unref?: () => void }).unref === 'function') {
      (timer as unknown as { unref: () => void }).unref();
    }
    promise.then(
      val => {
        clearTimeout(timer);
        resolve(val);
      },
      err => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function sendPhoneVerificationCode(e164Phone: string, forceResend = false): Promise<string> {
  if (!hasNativeModule('RNFBAuthModule')) {
    throw new Error('Mobile OTP sign-in requires rebuilding the native app binary, or sign in with email.');
  }
  return withAuthTimeout(sendPhoneVerificationCodeInner(e164Phone, forceResend), 'Phone OTP request', 60_000);
}

async function sendPhoneVerificationCodeInner(e164Phone: string, forceResend = false): Promise<string> {
  const rnAuthMod = require('@react-native-firebase/auth') as {
    default: () => {
      verifyPhoneNumber: (
        phoneNumber: string,
        forceResend?: boolean,
      ) => {
        on: (
          event: string,
          cb: (snapshot: { state?: string; verificationId?: string; code?: string; error?: Error }) => void,
          errorCb?: (error: Error) => void,
        ) => { catch?: (cb: (error: Error) => void) => void } | void;
      };
    };
  };
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let resolvedVerId = '';
    const timeoutId = setTimeout(() => {
      fail(new Error('SMS verification timed out. Please try again.'));
    }, 45000);
    const finishResolve = (verId: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      resolve(verId);
    };
    const fail = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      logPhoneOtpEvent('error', e164Phone, err);
      reject(err || new Error('Failed to send SMS verification code.'));
    };
    const task = forceResend
      ? rnAuthMod.default().verifyPhoneNumber(e164Phone, true)
      : rnAuthMod.default().verifyPhoneNumber(e164Phone);
    const maybePromise = task.on(
      'state_changed',
      snapshot => {
        if (snapshot.verificationId) {
          resolvedVerId = snapshot.verificationId;
        }
        if (snapshot.state === 'verified') {
          const verId = snapshot.verificationId || resolvedVerId || '__native_auto__';
          logPhoneOtpEvent('verified', e164Phone);
          autoVerifiedByPhone.set(e164Phone, { verificationId: verId, code: snapshot.code, at: Date.now() });
          if (!settled) {
            finishResolve(verId);
          }
          return;
        }
        if (settled) return;
        if ((snapshot.state === 'sent' || snapshot.state === 'timeout') && snapshot.verificationId) {
          logPhoneOtpEvent(snapshot.state, e164Phone);
          finishResolve(snapshot.verificationId);
        } else if (snapshot.state === 'error') {
          fail(snapshot.error);
        }
      },
      err => {
        fail(err);
      },
    );
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(err => {
        fail(err);
      });
    }
  });
}

// ---------------- book ----------------

let autoT: ReturnType<typeof setTimeout> | undefined;
let bookExitT: ReturnType<typeof setTimeout> | undefined;

/** runBook() L5783-L5794 */
export function runBook(): void {
  if (autoT) clearTimeout(autoT);
  if (bookExitT) clearTimeout(bookExitT);
  autoT = undefined;
  bookExitT = undefined;
  setS(s => ({
    bkStep: 0,
    bkRun: s.bkRun + 1,
    bk: {
      ready: true,
      opened: false,
      close: false,
      readyCtl: false,
      revealed: 0,
      auto: 0,
      exit: false,
    },
  }));
}

/** openBook() L5806-L5819 */
export function openBook(): void {
  const s = getS();
  if (s.bkStep !== 0) return;
  sfx('cover');
  setS(st => ({
    bkStep: 1,
    bk: {
      ...st.bk,
      opened: true,
      close: true,
      readyCtl: true,
      revealed: 1,
    },
  }));
  // Camera glide takes 2000ms before the 3000ms Page 1 read timer (PrepAssist.html L5814-L5817)
  startAutoNext(5000);
}

/** turnPage(fromP, dur) L5820-L5831 */
export function turnPage(): void {
  const s = getS();
  if (s.bkStep === 0) {
    openBook();
    return;
  }
  if (s.bkStep >= 4) {
    bookExit();
    return;
  }
  sfx('page');
  const next = s.bkStep + 1;
  setS(st => ({
    bkStep: next,
    bk: {
      ...st.bk,
      revealed: Math.max(st.bk.revealed, next),
      auto: st.bk.auto + 1,
    },
  }));
  // 1100ms page turn + 3000ms read (3500ms on Page 3 so X-Ray strip settles cleanly before Page 4)
  startAutoNext(next === 3 ? 4600 : 4100);
}

/** bookNext() L6984: stopAuto(); turnPage(); */
export function bookNext(): void {
  stopAuto();
  turnPage();
}

/** bookPrev() */
export function bookPrev(): void {
  const s = getS();
  if (s.bkStep <= 1) return;
  stopAuto();
  sfx('page');
  const prev = s.bkStep - 1;
  setS(st => ({
    bkStep: prev,
    bk: {
      ...st.bk,
      auto: st.bk.auto + 1,
    },
  }));
  startAutoNext();
}

/** bookReplay() L6984: runBook() */
export function bookReplay(): void {
  stopAuto();
  runBook();
}

/** bookExit(arg) L5833-L5840 */
export function bookExit(): void {
  const s = getS();
  if (s.bk.exit) return;
  if (s.bkStep >= 1) sfx('page');
  stopAuto();
  setS(st => ({ bk: { ...st.bk, exit: true } }));
  if (bookExitT) clearTimeout(bookExitT);
  bookExitT = setTimeout(() => {
    setS(st => ({ bk: { ...st.bk, exit: false } }));
    safeStorage.setItem('hasCompletedOnboarding', 'true').catch(() => { });
    go('auth');
  }, 520);
}

/** toggleSound() L6984 */
export function toggleSound(): void {
  const cur = getS().SFX.on;
  setS(s => ({ SFX: { ...s.SFX, on: !cur } }));
  if (!cur) sfx('page');
}

/** autoNext() L5798-L5805 */
export function startAutoNext(delay = 3500): void {
  stopAuto();
  const s = getS();
  if (s.insetsMode === 'zero' || isDemoHarnessMode()) return;
  if (s.stage !== 'book' || s.bkStep >= 4) return;
  autoT = setTimeout(() => {
    const cur = getS();
    if (cur.stage === 'book' && cur.bkStep < 4) {
      turnPage();
    }
  }, delay);
}

export function stopAuto(): void {
  if (autoT) {
    clearTimeout(autoT);
    autoT = undefined;
  }
}

// ---------------- intro ----------------

/** setIntro(i, fresh) L5896-L5907 */
export function setIntro(i: number, fresh?: boolean): void {
  const intro = Math.max(0, Math.min(3, i));
  setS(s => ({ intro, introFresh: fresh ? s.introFresh + 1 : s.introFresh }));
}

/** introNext() L5908 */
export function introNext(): void {
  if (getS().intro === 3) {
    safeStorage.setItem('hasCompletedOnboarding', 'true').catch(() => { });
    go('auth');
  } else setIntro(getS().intro + 1);
}

// ---------------- auth ----------------

let focusT: ReturnType<typeof setTimeout> | undefined;

/** authTab(m) L5919-L5927. */
export function authTab(m: string | undefined): void {
  dismissKeyboard();
  const mode = m ?? '';
  if (focusT) {
    clearTimeout(focusT);
    focusT = undefined;
  }
  if (smsResendT) {
    clearInterval(smsResendT);
    smsResendT = undefined;
  }
  setS(s => ({
    authMode: mode,
    authTries: 0,
    authFormIn: s.authFormIn + 1,
    loginPhoneStep: 'input',
    loginVerificationId: '',
    smsResendN: 0,
    authF: { ...s.authF, inOtp: '' },
  }));
}

export function resetPhoneLogin(): void {
  dismissKeyboard();
  setS(s => ({
    loginPhoneStep: 'input',
    loginVerificationId: '',
    authF: { ...s.authF, inOtp: '' },
    authErr: s.authErr.filter(id => id !== 'inOtp'),
  }));
}

export async function resendLoginOtp(): Promise<void> {
  dismissKeyboard();
  if (smsOtpInFlight || getS().smsResendN > 0) return;
  const cleanDigits = normalizePhoneDigits(getS().authF.inEmail);
  if (!isValidIndianMobile(cleanDigits)) {
    toast('Enter a valid 10-digit mobile number first.', 'x');
    return;
  }
  const e164 = formatPhoneE164(cleanDigits);
  smsOtpInFlight = true;
  syncAuthBusy();
  toast(`Resending code to ${e164}…`, null);
  try {
    const verificationId = await sendPhoneVerificationCode(e164, true);
    const autoPhone = consumeAutoVerifiedPhone(e164);
    if (autoPhone) {
      const cred = await signInWithAutoPhone(autoPhone);
      if (cred?.user) {
        const profileInfo = await ensureUserProfile(cred.user, undefined, e164);
        trackSingularEvent(SingularEvents.sngLogin, { method: 'phone' });
        await completeLiveLogin(cred.user, 'phone', profileInfo);
        return;
      }
    }
    setS({
      loginVerificationId: verificationId === '__native_auto__' ? '' : verificationId,
      loginPhoneStep: 'otp',
    });
    startSmsResendCooldown(30);
    toast(`Verification code sent to ${e164}`, 'mail');
  } catch (err) {
    toast(toFriendlyError(err, 'Could not resend SMS code.'), 'x');
  } finally {
    smsOtpInFlight = false;
    syncAuthBusy();
  }
}

export async function checkSignupIdentifierAvailability(
  field: 'upPhone' | 'upEmail',
  rawOverride?: string,
): Promise<boolean> {
  if (isDemoHarnessMode()) return true;
  const raw = (rawOverride ?? getS().authF[field]).trim();
  if (!raw) return true;

  if (field === 'upEmail') {
    const cleanEmail = raw.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return true;
    const avail = await checkAuthAvailabilityAPI({ email: cleanEmail });
    if (!avail.available) {
      setS(s => ({ authErr: s.authErr.includes('upEmail') ? s.authErr : [...s.authErr, 'upEmail'] }));
      toast(
        avail.error || 'An account is already connected with this email address. Please sign in instead.',
        'x',
      );
      return false;
    }
    return true;
  }

  if (!isValidIndianMobile(raw)) return true;
  const cleanPhone = normalizePhoneDigits(raw);
  const avail = await checkAuthAvailabilityAPI({ phone: cleanPhone });
  if (!avail.available) {
    setS(s => ({ authErr: s.authErr.includes('upPhone') ? s.authErr : [...s.authErr, 'upPhone'] }));
    toast(
      avail.error || 'An account is already connected with this mobile number. Please sign in instead.',
      'x',
    );
    return false;
  }
  return true;
}

const IN_IDS: AuthFieldId[] = ['inEmail', 'inPw'];
const UP_IDS: AuthFieldId[] = ['upName', 'upPhone', 'upEmail', 'upPw', 'upPw2'];

let verifyPollT: ReturnType<typeof setInterval> | undefined;
let submitInFlight = false;
let emailOtpInFlight = false;
let smsOtpInFlight = false;
const syncAuthBusy = (): void => {
  setS({ authBusy: submitInFlight || emailOtpInFlight || smsOtpInFlight });
};
let pendingSignup: {
  fullName: string;
  cleanPhone: string;
  phoneE164: string;
  email: string;
  password: string;
} | null = null;

function stopVerifyPoll(): void {
  if (verifyPollT) {
    clearInterval(verifyPollT);
    verifyPollT = undefined;
  }
}

export async function ensureUserProfile(
  user: User,
  name?: string,
  phone?: string,
): Promise<{ phoneDigits: string; isNew: boolean; fullName?: string }> {
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    const normalizedPhone = phone ? formatPhoneE164(phone) : user.phoneNumber || '';
    if (!snap.exists()) {
      const resolvedName = name || user.displayName || '';
      await setDoc(userRef, {
        userId: user.uid,
        email: user.email || '',
        fullName: resolvedName,
        phoneNumber: normalizedPhone,
        credits: 10,
        tier: 'free',
        role: 'student',
        createdAt: new Date().toISOString(),
      });
      // phone_registry is updated server-side via complete-signup / update-phone
      if (user.email) {
        sendWelcomeEmailAPI({ to: user.email, userName: resolvedName }).catch(() => { });
      }
      return { phoneDigits: normalizePhoneDigits(normalizedPhone), isNew: true, fullName: resolvedName };
    }
    const existingData = snap.data() as Record<string, unknown>;
    const existingName = String(existingData.fullName || existingData.displayName || '').trim();
    const existingPhone = String(existingData.phoneNumber ?? existingData.phone ?? '').trim();
    const resolvedDigits = normalizePhoneDigits(phone ? normalizedPhone : existingPhone);
    const shouldWriteName = !existingName && Boolean(name);
    if (shouldWriteName || phone) {
      await updateDoc(userRef, {
        ...(shouldWriteName ? { fullName: name } : {}),
        ...(phone ? { phoneNumber: normalizedPhone } : {}),
      }).catch(() => { });
    }
    // phone_registry is updated server-side via complete-signup / update-phone
    return {
      phoneDigits: resolvedDigits,
      isNew: false,
      fullName: existingName || name || user.displayName || '',
    };
  } catch {
    return {
      phoneDigits: normalizePhoneDigits(phone || user.phoneNumber || ''),
      isNew: false,
      fullName: name || user.displayName || '',
    };
  }
}

let phonePromptT: ReturnType<typeof setTimeout> | undefined;

function clearPhonePromptTimer(): void {
  if (phonePromptT) {
    clearTimeout(phonePromptT);
    phonePromptT = undefined;
  }
}

async function completeLiveLogin(
  user: User,
  method: 'password' | 'google' | 'apple' | 'phone',
  profileInfo?: { phoneDigits: string; isNew: boolean; fullName?: string },
): Promise<void> {
  await safeStorage.setItem('hasCompletedOnboarding', 'true').catch(() => { });
  setSessionUid(user.uid);
  const profile = profileInfo ?? (await ensureUserProfile(user));
  const displayName = (profile.fullName || user.displayName || '').trim();
  if (profile.fullName && user.displayName !== profile.fullName) {
    updateProfile(user, { displayName: profile.fullName }).catch(() => { });
  }
  const requiresPhoneCompletion = method === 'google' && profile.phoneDigits.length < 10;
  const shouldSoftPromptAppleProfile = method === 'apple' && profile.phoneDigits.length < 10;

  setS(s => ({
    user: {
      ...s.user,
      email: user.email || s.user.email,
      name: displayName || s.user.name,
      first: displayName ? displayName.split(' ')[0] : s.user.first,
    },
    me: {
      ...s.me,
      profileIncomplete: requiresPhoneCompletion,
    },
    loginPhoneStep: 'input',
    loginVerificationId: '',
  }));

  issueAndStoreTrustedDevice().catch(() => { });
  recordAuthLogAPI({
    userId: user.uid,
    email: user.email || user.phoneNumber || '',
    phoneNumber: user.phoneNumber || null,
    fullName: displayName || null,
    action: profile.isNew ? 'signup' : 'login',
    method,
  }).catch(() => { });

  if (method === 'password' && !user.emailVerified) {
    const phoneE164 = profile.phoneDigits.length === 10 ? formatPhoneE164(profile.phoneDigits) : '';
    const emailAddr = (user.email || '').trim().toLowerCase();
    setS({
      signupPhone: phoneE164,
      signupPhoneVerified: Boolean(user.phoneNumber),
      signupEmailVerified: false,
      signupEmailOtp: '',
      signupEmailToken: '',
    });
    if (emailAddr) {
      sendEmailOtpAPI({
        email: emailAddr,
        fullName: displayName || emailAddr.split('@')[0] || 'Aspirant',
        purpose: 'signup',
      }).catch(() => { });
    }
    go('verify');
    startEmailResendCooldown(30);
    return;
  }
  go('app');
  clearPhonePromptTimer();
  if (requiresPhoneCompletion) {
    toast('Please add your 10-digit mobile number to complete your profile.', 'mail');
    phonePromptT = setTimeout(() => {
      phonePromptT = undefined;
      openSheet('account');
    }, 350);
  } else if (shouldSoftPromptAppleProfile) {
    phonePromptT = setTimeout(() => {
      phonePromptT = undefined;
      const cur = getS();
      const digits = String(cur.me.phone || '').replace(/\D/g, '');
      if (cur.stage === 'app' && !cur.sheet.on && digits.length < 10) {
        openSheet('account');
      }
    }, 5000);
  }
}

/** submitAuth(kind) L5955-L5968 */
export async function submitAuth(kind: 'in' | 'up'): Promise<void> {
  dismissKeyboard();
  if (submitInFlight) return;
  submitInFlight = true;
  syncAuthBusy();
  try {
    await runSubmitAuth(kind);
  } finally {
    submitInFlight = false;
    syncAuthBusy();
  }
}

async function runSubmitAuth(kind: 'in' | 'up'): Promise<void> {
  const f = getS().authF;
  const demoHarness = isDemoHarnessMode();

  if (kind === 'in' && !demoHarness && detectIdentifierType(f.inEmail) === 'phone') {
    const cleanDigits = normalizePhoneDigits(f.inEmail);
    if (!isValidIndianMobile(cleanDigits)) {
      setS(s => ({ authErr: s.authErr.includes('inEmail') ? s.authErr : [...s.authErr, 'inEmail'] }));
      toast('Please enter a valid 10-digit mobile number (starting with 6–9).', 'x');
      return;
    }
    setS(s => ({ authErr: s.authErr.filter(id => id !== 'inEmail' && id !== 'inOtp') }));
    const e164Phone = formatPhoneE164(cleanDigits);
    const phoneStep = getS().loginPhoneStep;

    if (phoneStep === 'input') {
      setS(s => ({ authSigning: s.authSigning + 1 }));
      try {
        const storedDeviceToken = await safeStorage.getItem(TRUSTED_DEVICE_STORAGE_KEY);
        if (storedDeviceToken) {
          toast('Checking trusted device…', null);
          const td = await loginWithTrustedDeviceAPI({
            phoneNumber: cleanDigits,
            deviceToken: storedDeviceToken,
          });
          if (td.success && td.customToken) {
            const cred = await signInWithCustomToken(auth, td.customToken);
            trackSingularEvent(SingularEvents.sngLogin, { method: 'phone_trusted' });
            await completeLiveLogin(cred.user, 'phone');
            return;
          }
          if (td.clearToken) {
            await safeStorage.removeItem(TRUSTED_DEVICE_STORAGE_KEY).catch(() => { });
          }
        }

        const avail = await checkAuthAvailabilityAPI({ phone: cleanDigits }).catch(() => null);
        if (avail && avail.available) {
          toast('No account found with this number. Please switch to Create account.', 'x');
          return;
        }

        toast(`Sending OTP to ${e164Phone}…`, null);
        const verificationId = await sendPhoneVerificationCode(e164Phone);
        const autoPhone = consumeAutoVerifiedPhone(e164Phone);
        if (autoPhone) {
          const cred = await signInWithAutoPhone(autoPhone);
          if (cred?.user) {
            const profileInfo = await ensureUserProfile(cred.user, undefined, e164Phone);
            trackSingularEvent(SingularEvents.sngLogin, { method: 'phone' });
            await completeLiveLogin(cred.user, 'phone', profileInfo);
            return;
          }
        }
        setS(s => ({
          loginVerificationId: verificationId === '__native_auto__' ? '' : verificationId,
          loginPhoneStep: 'otp',
          authF: { ...s.authF, inOtp: '' },
        }));
        startSmsResendCooldown(30);
        toast(`Verification code sent to ${e164Phone}`, 'mail');
      } catch (err) {
        toast(toFriendlyError(err, 'Failed to send SMS verification code.'), 'x');
      } finally {
        setS(s => ({ authSigning: Math.max(0, s.authSigning - 1) }));
      }
      return;
    }

    const otp = f.inOtp.trim();
    if (!/^\d{6}$/.test(otp)) {
      setS(s => ({ authErr: s.authErr.includes('inOtp') ? s.authErr : [...s.authErr, 'inOtp'] }));
      toast('Please enter the 6-digit SMS verification code.', 'x');
      return;
    }
    const verId = getS().loginVerificationId;
    if (!verId) {
      const autoPhone = consumeAutoVerifiedPhone(e164Phone);
      if (autoPhone) {
        setS(s => ({ authSigning: s.authSigning + 1 }));
        toast('Verifying code…', null);
        try {
          const cred = await signInWithAutoPhone(autoPhone);
          if (cred?.user) {
            const profileInfo = await ensureUserProfile(cred.user, undefined, e164Phone);
            trackSingularEvent(SingularEvents.sngLogin, { method: 'phone' });
            await completeLiveLogin(cred.user, 'phone', profileInfo);
            return;
          }
        } catch (err) {
          toast(toFriendlyError(err, 'Verification session expired. Request a new code.'), 'x');
          setS({ loginPhoneStep: 'input' });
          return;
        } finally {
          setS(s => ({ authSigning: Math.max(0, s.authSigning - 1) }));
        }
      }
      setS({ loginPhoneStep: 'input' });
      toast('Verification session expired. Request a new code.', 'x');
      return;
    }
    setS(s => ({ authSigning: s.authSigning + 1 }));
    toast('Verifying code…', null);
    try {
      let cred: { user: User } | null = null;
      try {
        cred = await withAuthTimeout(
          signInWithCredential(auth, PhoneAuthProvider.credential(verId, otp)),
          'OTP verification',
          20_000,
        );
      } catch (innerErr: unknown) {
        const auto = autoVerifiedByPhone.get(e164Phone);
        if (isAutoRetryablePhoneErr(innerErr) && auto && Date.now() - auto.at < 120_000) {
          if (auto.code && (auto.verificationId !== verId || auto.code !== otp)) {
            cred = await signInWithCredential(auth, PhoneAuthProvider.credential(auto.verificationId, auto.code));
          } else if (!auto.code) {
            cred = await signInWithAutoPhone(auto);
          }
        }
        if (!cred) {
          throw innerErr;
        }
      }
      const profileInfo = await ensureUserProfile(cred.user, undefined, e164Phone);
      trackSingularEvent(SingularEvents.sngLogin, { method: 'phone' });
      await completeLiveLogin(cred.user, 'phone', profileInfo);
    } catch (err) {
      toast(toFriendlyError(err, 'Incorrect verification code. Please try again.'), 'x');
    } finally {
      setS(s => ({ authSigning: Math.max(0, s.authSigning - 1) }));
    }
    return;
  }

  const ids = kind === 'in' ? IN_IDS : UP_IDS;
  const empty = ids.filter(id => !f[id].trim());
  const tries0 = demoHarness ? getS().authTries === 0 : true;
  setS(s => ({
    authErr: [...s.authErr.filter(id => !ids.includes(id)), ...ids.filter(id => empty.includes(id) && tries0)],
  }));
  if (empty.length && tries0) {
    setS(s => ({ authTries: s.authTries + 1 }));
    toast(
      demoHarness
        ? 'Fill in the highlighted fields — or tap again to use demo details'
        : 'Please fill in all highlighted fields',
      'x',
    );
    return;
  }
  if (!demoHarness) {
    const emailStr = f[kind === 'in' ? 'inEmail' : 'upEmail'].trim();
    const passStr = f[kind === 'in' ? 'inPw' : 'upPw'].trim();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(emailStr)) {
      const eId = kind === 'in' ? 'inEmail' : 'upEmail';
      setS(s => ({ authErr: s.authErr.includes(eId) ? s.authErr : [...s.authErr, eId] }));
      toast('Please enter a valid email address.', 'x');
      return;
    }
    if (kind === 'up' && passStr.length < 8) {
      setS(s => ({ authErr: s.authErr.includes('upPw') ? s.authErr : [...s.authErr, 'upPw'] }));
      toast('Password must be at least 8 characters long.', 'x');
      return;
    }
    if (kind === 'up') {
      const hasUpper = /[A-Z]/.test(passStr);
      const hasLower = /[a-z]/.test(passStr);
      const hasNum = /\d/.test(passStr);
      const hasSpec = /[!@#$%^&*(),.?":{}|<>]/.test(passStr);
      if (!hasUpper || !hasLower || !hasNum || !hasSpec) {
        setS(s => ({ authErr: s.authErr.includes('upPw') ? s.authErr : [...s.authErr, 'upPw'] }));
        toast('Password needs uppercase, lowercase, number, and special character.', 'x');
        return;
      }
      if (f.upName.trim().length < 2) {
        setS(s => ({ authErr: s.authErr.includes('upName') ? s.authErr : [...s.authErr, 'upName'] }));
        toast('Please enter your full name (at least 2 characters).', 'x');
        return;
      }
      if (!isValidIndianMobile(f.upPhone)) {
        setS(s => ({ authErr: s.authErr.includes('upPhone') ? s.authErr : [...s.authErr, 'upPhone'] }));
        toast('Please enter a valid 10-digit mobile number (starting with 6–9).', 'x');
        return;
      }
    }
  }
  if (kind === 'up' && f.upPw && f.upPw2 && f.upPw !== f.upPw2) {
    setS(s => ({ authErr: s.authErr.includes('upPw2') ? s.authErr : [...s.authErr, 'upPw2'] }));
    toast('Passwords don’t match', 'x');
    return;
  }
  setS(s => ({ authErr: s.authErr.filter(id => !ids.includes(id)) }));

  if (demoHarness) {
    const email = f[kind === 'in' ? 'inEmail' : 'upEmail'].trim() || 'divya.sharma@gmail.com';
    setS(s => ({ user: { ...s.user, email } }));
    if (kind === 'up') {
      const n = f.upName.trim() || 'Divya Sharma';
      setS(s => ({ user: { ...s.user, name: n, first: n.split(' ')[0] } }));
    }
    setS(s => ({ authSigning: s.authSigning + 1 }));
    try {
      await wait(1300);
      go('verify');
    } finally {
      setS(s => ({ authSigning: Math.max(0, s.authSigning - 1) }));
    }
    return;
  }

  const email = f[kind === 'in' ? 'inEmail' : 'upEmail'].trim().toLowerCase();
  const password = kind === 'in' ? f.inPw : f.upPw;
  setS(s => ({ authSigning: s.authSigning + 1 }));
  toast(kind === 'in' ? 'Signing you in…' : 'Creating your account…', null);

  try {
    if (kind === 'in') {
      let cred;
      try {
        cred = await withAuthTimeout(
          signInWithEmailAndPassword(auth, email, password),
          'Email sign-in',
          20_000,
        );
      } catch (signInErr: any) {
        const code = String(signInErr?.code || '');
        if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
          const { precheckEmailAPI } = require('../../services/api') as typeof import('../../services/api');
          const pre = await precheckEmailAPI(email).catch(() => null);
          if (pre?.success) {
            if (!pre.exists) {
              toast('No account found with this email. Please switch to Create account.', 'x');
              return;
            }
            const provs = pre.providers || [];
            if (!provs.includes('password')) {
              const provider = provs.includes('google.com') ? 'Google' : provs.includes('apple.com') ? 'Apple' : 'Google/Apple';
              toast(`This email signs in with ${provider}. Use that button.`, 'x');
              return;
            }
            toast('Incorrect password. Try again or tap Forgot password?', 'x');
            return;
          }
          toast('Incorrect email or password. Try again or tap Forgot password?', 'x');
          return;
        }
        throw signInErr;
      }
      trackSingularEvent(SingularEvents.sngLogin, { method: 'email' });
      await completeLiveLogin(cred.user, 'password');
    } else {
      const fullName = f.upName.trim();
      const cleanPhone = normalizePhoneDigits(f.upPhone);
      const phoneE164 = formatPhoneE164(cleanPhone);
      const avail = await checkAuthAvailabilityAPI({ email, phone: cleanPhone });
      if (!avail.available) {
        const errField: AuthFieldId = avail.field === 'phone' ? 'upPhone' : 'upEmail';
        setS(s => ({ authErr: s.authErr.includes(errField) ? s.authErr : [...s.authErr, errField] }));
        toast(avail.error || 'An account is already connected with these details.', 'x');
        return;
      }
      if (avail.fallbackNeeded) {
        try {
          const [emailSnap, phoneSnap] = await Promise.all([
            getDocs(query(collection(db, 'users'), where('email', '==', email), limit(1))),
            getDocs(
              query(
                collection(db, 'users'),
                where('phoneNumber', 'in', [phoneE164, cleanPhone, `91${cleanPhone}`]),
                limit(1),
              ),
            ),
          ]);
          if (!emailSnap.empty) {
            setS(s => ({ authErr: s.authErr.includes('upEmail') ? s.authErr : [...s.authErr, 'upEmail'] }));
            toast('An account is already connected with this email address. Please sign in instead.', 'x');
            return;
          }
          if (!phoneSnap.empty) {
            setS(s => ({ authErr: s.authErr.includes('upPhone') ? s.authErr : [...s.authErr, 'upPhone'] }));
            toast('An account is already connected with this mobile number. Please sign in instead.', 'x');
            return;
          }
        } catch {
          // Firestore rules may disallow unauthenticated user queries; proceed to Firebase Auth
        }
      }
      if (auth.currentUser) {
        await signOut(auth).catch(() => { });
      }
      autoVerifiedByPhone.delete(phoneE164);
      setS(s => ({
        user: {
          ...s.user,
          email,
          name: fullName,
          first: fullName ? fullName.split(' ')[0] : '',
        },
        signupPhone: phoneE164,
        signupPhoneVerified: false,
        signupVerificationId: '',
        signupOtp: '',
        signupEmailVerified: false,
        signupEmailOtp: '',
        signupEmailToken: '',
      }));
      pendingSignup = {
        fullName,
        cleanPhone,
        phoneE164,
        email,
        password: f.upPw,
      };
      let smsErr: unknown = null;
      const [emailOtpRes, signupVerId] = await Promise.all([
        sendEmailOtpAPI({ email, fullName, purpose: 'signup' }),
        hasNativeModule('RNFBAuthModule')
          ? sendPhoneVerificationCode(phoneE164).catch(err => {
            smsErr = err;
            return '';
          })
          : Promise.resolve(''),
      ]);
      if (!emailOtpRes.success) {
        pendingSignup = null;
        toast(emailOtpRes.error || 'Could not send email verification code.', 'x');
        return;
      }
      const autoPhone = signupVerId ? consumeAutoVerifiedPhone(phoneE164) : null;
      let autoVerifiedOk = false;
      if (autoPhone && !auth.currentUser) {
        const cred = await signInWithAutoPhone(autoPhone).catch(() => null);
        if (cred?.user) {
          const existingSnap = await getDoc(doc(db, 'users', cred.user.uid)).catch(() => null);
          const hasOtherProvider = cred.user.providerData?.some(p => p.providerId !== 'phone');
          if (existingSnap?.exists() || Boolean(cred.user.email) || hasOtherProvider) {
            await updateVerifiedPhoneAPI().catch(() => { });
            await signOut(auth).catch(() => { });
            pendingSignup = null;
            setS(st => ({
              signupPhone: '',
              signupPhoneVerified: false,
              signupVerificationId: '',
              signupOtp: '',
              authMode: 'in',
              authErr: st.authErr.includes('upPhone') ? st.authErr : [...st.authErr, 'upPhone'],
            }));
            toast('An account is already connected with this mobile number. Please sign in instead.', 'x');
            return;
          }
          autoVerifiedOk = true;
        }
      } else if (autoPhone) {
        autoVerifiedOk = true;
      }
      setS({
        signupVerificationId: signupVerId === '__native_auto__' ? '' : signupVerId,
        ...(autoVerifiedOk ? { signupPhoneVerified: true, signupOtp: '' } : {}),
      });
      go('verify');
      startEmailResendCooldown(30);
      startSmsResendCooldown(30);
      if (autoVerifiedOk) {
        toast('Mobile number auto-verified', 'check');
      } else if (smsErr) {
        toast(toFriendlyError(smsErr, 'Could not send SMS verification code. Tap Resend SMS OTP.'), 'x');
      }
    }
  } catch (err) {
    toast(toFriendlyError(err, 'Authentication failed. Check your credentials.'), 'x');
  } finally {
    setS(s => ({ authSigning: Math.max(0, s.authSigning - 1) }));
  }
}

/** A.forgotSend L6988 */
export async function forgotSend(emailOverride?: string): Promise<void> {
  dismissKeyboard();
  if (isDemoHarnessMode()) {
    closeSheet();
    toast('Reset link sent — check your inbox', 'mail');
    return;
  }
  const email = (emailOverride ?? getS().authF.inEmail).trim();
  if (!email) {
    toast('Enter your email address first', 'x');
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    toast('Please enter a valid email address.', 'x');
    return;
  }
  if (submitInFlight) return;
  submitInFlight = true;
  syncAuthBusy();
  try {
    if (!process.env.JEST_WORKER_ID) {
      const { precheckEmailAPI } = require('../../services/api') as typeof import('../../services/api');
      const pre = await precheckEmailAPI(email).catch(() => null);
      if (pre?.success) {
        if (!pre.exists) {
          toast('No account found with this email. Please switch to Create account.', 'x');
          return;
        }
        const provs = pre.providers || [];
        if (!provs.includes('password')) {
          const provider = provs.includes('google.com') ? 'Google' : provs.includes('apple.com') ? 'Apple' : 'Google/Apple';
          toast(`This email signs in with ${provider}. Use that button.`, 'x');
          return;
        }
      }
    }
    await withAuthTimeout(
      sendPasswordResetEmail(auth, email, { url: 'https://dashboard.prepassist.in/login?source=mobile' }),
      'Password reset',
      20_000,
    );
    closeSheet();
    toast('Reset link sent — check your inbox', 'mail');
  } catch (err) {
    toast(toFriendlyError(err, 'Unable to send reset email.'), 'x');
  } finally {
    submitInFlight = false;
    syncAuthBusy();
  }
}

/** A.social L6989 */
export async function social(p: string | undefined): Promise<void> {
  dismissKeyboard();
  if (isDemoHarnessMode()) {
    toast('Continuing with ' + p + '…', null);
    await wait(1000);
    go('app');
    return;
  }

  if (submitInFlight) return;
  submitInFlight = true;
  syncAuthBusy();
  const providerName = (p || '').toLowerCase();
  toast(`Continuing with ${p || 'account'}…`, null);

  try {
    if (providerName.includes('google')) {
      if (!hasNativeModule('RNGoogleSignin')) {
        toast('Google Sign-In requires rebuilding the native app binary.', 'x');
        return;
      }
      const { GoogleSignin } = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const userInfo = (await GoogleSignin.signIn()) as {
        data?: { idToken?: string | null };
        idToken?: string | null;
      };
      let idToken = userInfo?.data?.idToken || userInfo?.idToken || null;
      if (!idToken) {
        const tokens = await GoogleSignin.getTokens().catch(() => null);
        idToken = tokens?.idToken || null;
      }
      if (!idToken) {
        toast('Google Sign-In did not return an identity token.', 'x');
        return;
      }
      const cred = await withAuthTimeout(
        signInWithCredential(auth, GoogleAuthProvider.credential(idToken)),
        'Google sign-in',
        20_000,
      );
      const profileInfo = await ensureUserProfile(cred.user);
      trackSingularEvent(SingularEvents.sngLogin, { method: 'google' });
      await completeLiveLogin(cred.user, 'google', profileInfo);
      return;
    }

    if (providerName.includes('apple')) {
      if (Platform.OS !== 'ios' || !hasNativeModule('RNAppleAuthModule')) {
        toast('Apple Sign-In is only available on iOS devices.', 'x');
        return;
      }
      const { appleAuth } = require('@invertase/react-native-apple-authentication') as typeof import('@invertase/react-native-apple-authentication');
      if (Platform.OS !== 'ios' || !appleAuth.isSupported) {
        toast('Apple Sign-In is only available on iOS devices.', 'x');
        return;
      }
      const res = await appleAuth.performRequest({
        requestedOperation: appleAuth.Operation.LOGIN,
        requestedScopes: [appleAuth.Scope.EMAIL, appleAuth.Scope.FULL_NAME],
      });
      const state = await appleAuth.getCredentialStateForUser(res.user);
      if (state !== appleAuth.State.AUTHORIZED || !res.identityToken) {
        toast('Apple authorization was not completed.', 'x');
        return;
      }
      const fullName =
        res.fullName?.givenName || res.fullName?.familyName
          ? `${res.fullName?.givenName || ''} ${res.fullName?.familyName || ''}`.trim()
          : undefined;
      const appleCred = new OAuthProvider('apple.com').credential(
        res.nonce ? { idToken: res.identityToken, rawNonce: res.nonce } : { idToken: res.identityToken },
      );
      const userCred = await withAuthTimeout(
        signInWithCredential(auth, appleCred),
        'Apple sign-in',
        20_000,
      );
      if (fullName) {
        await updateProfile(userCred.user, { displayName: fullName }).catch(() => { });
      }
      const profileInfo = await ensureUserProfile(userCred.user, fullName);
      trackSingularEvent(SingularEvents.sngLogin, { method: 'apple' });
      await completeLiveLogin(userCred.user, 'apple', profileInfo);
      return;
    }

    toast('Unsupported sign-in provider.', 'x');
  } catch (err: unknown) {
    const code = (err as { code?: unknown })?.code;
    let cancelled = code === '12501' || code === '1001';
    if (hasNativeModule('RNGoogleSignin')) {
      try {
        const { statusCodes } = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
        if (code === statusCodes.SIGN_IN_CANCELLED || code === statusCodes.IN_PROGRESS) {
          cancelled = true;
        }
      } catch {
        // Ignore if native module unavailable
      }
    }
    if (cancelled) {
      return;
    }
    toast(toFriendlyError(err, 'Social sign-in failed. Try email instead.'), 'x');
  } finally {
    submitInFlight = false;
    syncAuthBusy();
  }
}

// ---------------- verify ----------------

export async function verifySignupEmailOtp(): Promise<void> {
  dismissKeyboard();
  if (isDemoHarnessMode()) {
    setS({ signupEmailVerified: true, verifyErr: '' });
    toast('Email address verified', 'check');
    return;
  }
  if (emailOtpInFlight) return;
  const s = getS();
  const otp = s.signupEmailOtp.trim();
  const email = (s.user.email || s.authF.upEmail || s.authF.inEmail || auth.currentUser?.email || '').trim().toLowerCase();
  if (!/^\d{6}$/.test(otp)) {
    const msg = 'Enter the 6-digit verification code sent to your email.';
    setS({ verifyErr: msg });
    toast(msg, 'x');
    return;
  }
  emailOtpInFlight = true;
  syncAuthBusy();
  setS({ verifyErr: '' });
  try {
    const res = await verifyEmailOtpAPI({ email, otp });
    if (!res.success || !res.verificationToken) {
      const msg = res.error || 'Incorrect email verification code.';
      setS({ verifyErr: msg });
      toast(msg, 'x');
      return;
    }
    setS({
      signupEmailVerified: true,
      signupEmailToken: res.verificationToken,
      signupEmailOtp: '',
      verifyErr: '',
    });
    toast('Email address verified', 'check');
  } catch (err) {
    const msg = toFriendlyError(err, 'Email verification failed. Please try again.');
    setS({ verifyErr: msg });
    toast(msg, 'x');
  } finally {
    emailOtpInFlight = false;
    syncAuthBusy();
  }
}

export async function resendSignupEmailOtp(): Promise<void> {
  dismissKeyboard();
  if (emailOtpInFlight || getS().resendN > 0) return;
  const s = getS();
  const email = (s.user.email || s.authF.upEmail || s.authF.inEmail || auth.currentUser?.email || '').trim().toLowerCase();
  const fullName = (s.user.name || s.authF.upName || auth.currentUser?.displayName || 'Aspirant').trim();
  if (!email) return;
  emailOtpInFlight = true;
  syncAuthBusy();
  setS({ verifyErr: '' });
  toast(`Sending email code to ${email}…`, null);
  try {
    const res = await sendEmailOtpAPI({ email, fullName, purpose: 'signup' });
    if (res.success) {
      startEmailResendCooldown(30);
      toast(`6-digit code sent to ${email}`, 'mail');
    } else {
      const msg = res.error || 'Could not send email verification code.';
      setS({ verifyErr: msg });
      toast(msg, 'x');
    }
  } catch (err) {
    const msg = toFriendlyError(err, 'Could not send email verification code.');
    setS({ verifyErr: msg });
    toast(msg, 'x');
  } finally {
    emailOtpInFlight = false;
    syncAuthBusy();
  }
}

export async function verifySignupPhoneOtp(): Promise<void> {
  dismissKeyboard();
  if (isDemoHarnessMode()) {
    setS({ signupPhoneVerified: true, verifyErr: '' });
    toast('Mobile number verified', 'check');
    return;
  }
  if (smsOtpInFlight) return;
  const s = getS();
  const otp = s.signupOtp.trim();
  if (!/^\d{6}$/.test(otp)) {
    const msg = 'Enter the 6-digit SMS code sent to your mobile.';
    setS({ verifyErr: msg });
    toast(msg, 'x');
    return;
  }
  if (!s.signupVerificationId) {
    const msg = 'Tap Resend SMS to get a verification code.';
    setS({ verifyErr: msg });
    toast(msg, 'x');
    return;
  }
  smsOtpInFlight = true;
  syncAuthBusy();
  setS({ verifyErr: '' });
  try {
    const hasPhoneAlready = auth.currentUser?.providerData?.some(p => p.providerId === 'phone');
    if (hasPhoneAlready) {
      if (auth.currentUser?.phoneNumber === s.signupPhone) {
        setS({ signupPhoneVerified: true, signupOtp: '', verifyErr: '' });
        toast('Mobile number verified', 'check');
        return;
      }
      await signOut(auth).catch(() => { });
    }

    let phoneCred = PhoneAuthProvider.credential(s.signupVerificationId, otp);
    if (auth.currentUser) {
      await linkWithCredential(auth.currentUser, phoneCred);
      setS({ signupPhoneVerified: true, signupOtp: '', verifyErr: '' });
      toast('Mobile number verified', 'check');
      return;
    }

    let cred: { user: User } | null = null;
    try {
      cred = await withAuthTimeout(
        signInWithCredential(auth, phoneCred),
        'Phone OTP verification',
        20_000,
      );
    } catch (innerErr: unknown) {
      const auto = autoVerifiedByPhone.get(s.signupPhone);
      if (isAutoRetryablePhoneErr(innerErr) && auto && Date.now() - auto.at < 120_000) {
        if (auto.code && (auto.verificationId !== s.signupVerificationId || auto.code !== otp)) {
          phoneCred = PhoneAuthProvider.credential(auto.verificationId, auto.code);
          cred = await withAuthTimeout(
        signInWithCredential(auth, phoneCred),
        'Phone OTP verification',
        20_000,
      );
        } else if (!auto.code) {
          cred = await signInWithAutoPhone(auto);
        }
      }
      if (!cred) {
        throw innerErr;
      }
    }
    const existingSnap = await getDoc(doc(db, 'users', cred.user.uid)).catch(() => null);
    const hasOtherProvider = cred.user.providerData?.some(p => p.providerId !== 'phone');
    if (existingSnap?.exists() || Boolean(cred.user.email) || hasOtherProvider) {
      await updateVerifiedPhoneAPI().catch(() => { });
      await signOut(auth).catch(() => { });
      pendingSignup = null;
      setS(st => ({
        signupPhone: '',
        signupPhoneVerified: false,
        signupVerificationId: '',
        signupOtp: '',
        authMode: 'in',
        authErr: st.authErr.includes('upPhone') ? st.authErr : [...st.authErr, 'upPhone'],
      }));
      go('auth');
      toast('An account is already connected with this mobile number. Please sign in instead.', 'x');
      return;
    }

    setS({ signupPhoneVerified: true, signupOtp: '', verifyErr: '' });
    toast('Mobile number verified', 'check');
  } catch (err) {
    const msg = toFriendlyError(err, 'Invalid SMS code or number already linked to another account.');
    setS({ verifyErr: msg });
    toast(msg, 'x');
  } finally {
    smsOtpInFlight = false;
    syncAuthBusy();
  }
}

export async function resendSignupPhoneOtp(): Promise<void> {
  dismissKeyboard();
  if (smsOtpInFlight || getS().smsResendN > 0) return;
  const phoneE164 = getS().signupPhone;
  if (!phoneE164) return;
  smsOtpInFlight = true;
  syncAuthBusy();
  setS({ verifyErr: '' });
  toast(`Sending SMS code to ${phoneE164}…`, null);
  try {
    const verificationId = await sendPhoneVerificationCode(phoneE164, true);
    const autoPhone = consumeAutoVerifiedPhone(phoneE164);
    if (autoPhone) {
      if (!auth.currentUser) {
        const cred = await signInWithAutoPhone(autoPhone).catch(() => null);
        if (cred?.user) {
          const existingSnap = await getDoc(doc(db, 'users', cred.user.uid)).catch(() => null);
          const hasOtherProvider = cred.user.providerData?.some(p => p.providerId !== 'phone');
          if (existingSnap?.exists() || Boolean(cred.user.email) || hasOtherProvider) {
            await updateVerifiedPhoneAPI().catch(() => { });
            await signOut(auth).catch(() => { });
            pendingSignup = null;
            setS(st => ({
              signupPhone: '',
              signupPhoneVerified: false,
              signupVerificationId: '',
              signupOtp: '',
              authMode: 'in',
              authErr: st.authErr.includes('upPhone') ? st.authErr : [...st.authErr, 'upPhone'],
            }));
            go('auth');
            toast('An account is already connected with this mobile number. Please sign in instead.', 'x');
            return;
          }
          setS({
            signupVerificationId: verificationId === '__native_auto__' ? '' : verificationId,
            signupPhoneVerified: true,
            signupOtp: '',
            verifyErr: '',
          });
          startSmsResendCooldown(30);
          toast('Mobile number auto-verified', 'check');
          return;
        }
      }
      setS({
        signupVerificationId: verificationId === '__native_auto__' ? '' : verificationId,
        signupPhoneVerified: true,
        signupOtp: '',
        verifyErr: '',
      });
      startSmsResendCooldown(30);
      toast('Mobile number auto-verified', 'check');
      return;
    }
    setS({ signupVerificationId: verificationId, signupOtp: '', verifyErr: '' });
    startSmsResendCooldown(30);
    toast(`SMS code sent to ${phoneE164}`, 'mail');
  } catch (err) {
    const msg = toFriendlyError(err, 'Could not send SMS code.');
    setS({ verifyErr: msg });
    toast(msg, 'x');
  } finally {
    smsOtpInFlight = false;
    syncAuthBusy();
  }
}

/** verified() L5972-L5978 */
export async function verified(): Promise<void> {
  dismissKeyboard();
  if (isDemoHarnessMode()) {
    setS({ vfDone: true });
    await wait(1100);
    go('app');
    return;
  }

  if (submitInFlight || emailOtpInFlight || smsOtpInFlight) return;
  submitInFlight = true;
  syncAuthBusy();
  setS({ verifyErr: '' });
  try {
    if (auth.currentUser && !getS().signupEmailVerified) {
      await auth.currentUser.reload().catch(() => { });
    }
    const st = getS();
    const emailOk = st.signupEmailVerified || Boolean(auth.currentUser?.emailVerified);
    if (!emailOk) {
      const msg = 'Please verify your email with the 6-digit OTP code.';
      setS({ verifyErr: msg });
      toast(msg, 'x');
      return;
    }
    const phoneOk = !st.signupPhone || st.signupPhoneVerified || Boolean(auth.currentUser?.phoneNumber);
    if (!phoneOk) {
      const msg = 'Please verify your mobile number with the 6-digit SMS code.';
      setS({ verifyErr: msg });
      toast(msg, 'x');
      return;
    }
    const hadPendingSignup = Boolean(pendingSignup);
    if (pendingSignup) {
      let targetUser = auth.currentUser;
      if (!targetUser) {
        const created = await createUserWithEmailAndPassword(
          auth,
          pendingSignup.email,
          pendingSignup.password,
        );
        targetUser = created.user;
      } else {
        const hasEmailProvider = targetUser.providerData?.some(p => p.providerId === 'password');
        if (!hasEmailProvider) {
          const emailCred = EmailAuthProvider.credential(pendingSignup.email, pendingSignup.password);
          await linkWithCredential(targetUser, emailCred);
        }
      }
      await safeStorage.setItem('hasCompletedOnboarding', 'true').catch(() => { });
      await updateProfile(targetUser, { displayName: pendingSignup.fullName }).catch(() => { });
      await ensureUserProfile(targetUser, pendingSignup.fullName, pendingSignup.phoneE164);
      setSessionUid(targetUser.uid);
      issueAndStoreTrustedDevice().catch(() => { });
      recordAuthLogAPI({
        userId: targetUser.uid,
        email: pendingSignup.email,
        phoneNumber: pendingSignup.phoneE164,
        fullName: pendingSignup.fullName,
        action: 'signup',
        method: 'password',
      }).catch(() => { });
      trackSingularEvent(SingularEvents.sngCompleteRegistration, { method: 'email' });
      pendingSignup = null;
    }
    if (st.signupEmailToken) {
      await completeSignupAPI({
        fullName: st.user.name || st.authF.upName.trim(),
        email: (st.user.email || st.authF.upEmail || st.authF.inEmail || auth.currentUser?.email || '').trim().toLowerCase(),
        phoneNumber: st.signupPhone ? normalizePhoneDigits(st.signupPhone) : '',
        emailVerificationToken: st.signupEmailToken,
      }).catch(() => { });
      if (!hadPendingSignup && auth.currentUser) {
        await auth.currentUser.reload().catch(() => { });
      }
    }
    stopVerifyPoll();
    setS({ vfDone: true, verifyErr: '' });
    await wait(900);
    go('app');
  } catch (err) {
    const msg = toFriendlyError(err, 'Could not confirm verification yet.');
    setS({ verifyErr: msg });
    toast(msg, 'x');
  } finally {
    submitInFlight = false;
    syncAuthBusy();
  }
}

let resendT: ReturnType<typeof setInterval> | undefined;
let smsResendT: ReturnType<typeof setInterval> | undefined;

function startEmailResendCooldown(seconds = 30): void {
  let n = seconds;
  setS({ resendN: n });
  if (resendT) clearInterval(resendT);
  resendT = setInterval(() => {
    n--;
    setS({ resendN: Math.max(0, n) });
    if (n <= 0 && resendT) {
      clearInterval(resendT);
      resendT = undefined;
    }
  }, 1000);
}

function startSmsResendCooldown(seconds = 30): void {
  let n = seconds;
  setS({ smsResendN: n });
  if (smsResendT) clearInterval(smsResendT);
  smsResendT = setInterval(() => {
    n--;
    setS({ smsResendN: Math.max(0, n) });
    if (n <= 0 && smsResendT) {
      clearInterval(smsResendT);
      smsResendT = undefined;
    }
  }, 1000);
}

/** resend() L5979-L5985 */
export function resend(): void {
  dismissKeyboard();
  if (getS().resendN > 0 || emailOtpInFlight) return;
  if (isDemoHarnessMode()) {
    startEmailResendCooldown(30);
    toast('A new code is on its way to ' + getS().user.email, 'mail');
    return;
  }
  resendSignupEmailOtp().catch(() => { });
}

/** A.changeEmail L6991 */
export function changeEmail(): void {
  dismissKeyboard();
  setS({ newEmail: getS().user.email });
  openSheet('changeEmail');
}

/** A.emailSave L6992 */
export async function emailSave(): Promise<void> {
  dismissKeyboard();
  const email = (getS().newEmail || getS().user.email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    toast('Please enter a valid email address.', 'x');
    return;
  }
  if (isDemoHarnessMode()) {
    setS(s => ({ user: { ...s.user, email } }));
    closeSheet();
    toast('Code sent to ' + email, 'mail');
    return;
  }
  if (emailOtpInFlight) return;
  emailOtpInFlight = true;
  syncAuthBusy();
  try {
    if (pendingSignup) {
      const avail = await checkAuthAvailabilityAPI({ email });
      if (!avail.available) {
        toast(avail.error || 'An account is already connected with this email address.', 'x');
        return;
      }
      pendingSignup.email = email;
      setS(s => ({
        user: { ...s.user, email },
        authF: { ...s.authF, upEmail: email },
        signupEmailVerified: false,
        signupEmailOtp: '',
        signupEmailToken: '',
        verifyErr: '',
      }));
      const res = await sendEmailOtpAPI({
        email,
        fullName: pendingSignup.fullName || 'Aspirant',
        purpose: 'signup',
      });
      if (!res.success) {
        toast(res.error || 'Could not send email verification code.', 'x');
        return;
      }
      startEmailResendCooldown(30);
      closeSheet();
      toast('6-digit code sent to ' + email, 'mail');
      return;
    }
    if (auth.currentUser && email !== (auth.currentUser.email || '').toLowerCase()) {
      await verifyBeforeUpdateEmail(auth.currentUser, email);
    }
    setS(s => ({ user: { ...s.user, email } }));
    closeSheet();
    toast('Link sent to ' + email, 'mail');
  } catch (err) {
    toast(toFriendlyError(err, 'Please sign in again to change email.'), 'x');
  } finally {
    emailOtpInFlight = false;
    syncAuthBusy();
  }
}

/** go(name) L5620-L5623: the book / intro / verify resets. */
export function onStageArrival(stage: string): void {
  if (stage !== 'app') {
    clearPhonePromptTimer();
  }
  if (stage === 'auth') {
    pendingSignup = null;
    autoVerifiedByPhone.clear();
  }
  if (stage !== 'book') {
    stopAuto();
    if (bookExitT) {
      clearTimeout(bookExitT);
      bookExitT = undefined;
    }
  }
  if (stage !== 'verify') {
    stopVerifyPoll();
    if (resendT) {
      clearInterval(resendT);
      resendT = undefined;
    }
    if (smsResendT) {
      clearInterval(smsResendT);
      smsResendT = undefined;
    }
    emailOtpInFlight = false;
    smsOtpInFlight = false;
    setS({ resendN: 0, smsResendN: 0, verifyErr: '', authBusy: submitInFlight });
  }
  if (stage === 'book') runBook();
  if (stage === 'intro') setIntro(0, true);
  if (stage === 'verify') {
    stopVerifyPoll();
    setS({ vfDone: false, verifyErr: '' });
    if (!isDemoHarnessMode() && auth.currentUser && !auth.currentUser.emailVerified) {
      verifyPollT = setInterval(async () => {
        try {
          await auth.currentUser?.reload();
          if (auth.currentUser?.emailVerified) {
            const st = getS();
            const phoneReady =
              !st.signupPhone || st.signupPhoneVerified || Boolean(auth.currentUser?.phoneNumber);
            if (!phoneReady) return;
            stopVerifyPoll();
            setS({ vfDone: true });
            await wait(900);
            go('app');
          }
        } catch {
          // Retry next 4s tick
        }
      }, 4000);
    }
  }
}

/** Tests: stop the timers of this module. */
export function __resetFlowTimers(): void {
  clearPhonePromptTimer();
  if (focusT) clearTimeout(focusT);
  if (resendT) clearInterval(resendT);
  if (smsResendT) clearInterval(smsResendT);
  if (autoT) clearTimeout(autoT);
  if (bookExitT) clearTimeout(bookExitT);
  stopVerifyPoll();
  focusT = undefined;
  resendT = undefined;
  smsResendT = undefined;
  autoT = undefined;
  bookExitT = undefined;
  submitInFlight = false;
  emailOtpInFlight = false;
  smsOtpInFlight = false;
  pendingSignup = null;
}
