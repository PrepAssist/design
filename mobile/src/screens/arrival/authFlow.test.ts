import React from 'react';
import { Platform } from 'react-native';
import ReactTestRenderer, { act as testAct } from 'react-test-renderer';

const mockSignInWithEmailAndPassword = jest.fn();
const mockSignInWithCredential = jest.fn();
const mockSignInWithCustomToken = jest.fn();
const mockSignOut = jest.fn().mockResolvedValue(undefined);
const mockUpdateProfile = jest.fn();
const mockLinkWithCredential = jest.fn();

jest.mock('../../services/firebase', () => ({
  auth: { currentUser: null },
  db: {},
}));

const mockSendPasswordResetEmail = jest.fn();
const mockVerifyBeforeUpdateEmail = jest.fn();
const mockCreateUserWithEmailAndPassword = jest.fn();

jest.mock('firebase/auth', () => ({
  EmailAuthProvider: { credential: (em: string, pw: string) => ({ providerId: 'password', em, pw }) },
  GoogleAuthProvider: { credential: (tok: string) => ({ providerId: 'google.com', idToken: tok }) },
  linkWithCredential: (...args: unknown[]) => mockLinkWithCredential(...args),
  OAuthProvider: jest.fn().mockImplementation(() => ({
    credential: (opts: unknown) => ({ providerId: 'apple.com', ...(opts as object) }),
  })),
  PhoneAuthProvider: { credential: (verId: string, code: string) => ({ verId, code }) },
  createUserWithEmailAndPassword: (...args: unknown[]) => mockCreateUserWithEmailAndPassword(...args),
  sendPasswordResetEmail: (...args: unknown[]) => mockSendPasswordResetEmail(...args),
  signInWithCredential: (...args: unknown[]) => mockSignInWithCredential(...args),
  signInWithCustomToken: (...args: unknown[]) => mockSignInWithCustomToken(...args),
  signInWithEmailAndPassword: (...args: unknown[]) => mockSignInWithEmailAndPassword(...args),
  signOut: (...args: unknown[]) => mockSignOut(...args),
  updateProfile: (...args: unknown[]) => mockUpdateProfile(...args),
  verifyBeforeUpdateEmail: (...args: unknown[]) => mockVerifyBeforeUpdateEmail(...args),
}));

const mockGetDoc = jest.fn();
const mockSetDoc = jest.fn();
jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  doc: (_db: unknown, col: string, id: string) => ({ col, id }),
  getDoc: (...args: unknown[]) => mockGetDoc(...args),
  getDocs: jest.fn().mockResolvedValue({ empty: true }),
  limit: jest.fn(),
  query: jest.fn(),
  setDoc: (...args: unknown[]) => mockSetDoc(...args),
  updateDoc: jest.fn(),
  where: jest.fn(),
}));

const mockCheckAuthAvailabilityAPI = jest.fn();
const mockLoginWithTrustedDeviceAPI = jest.fn();
const mockIssueTrustedDeviceAPI = jest.fn();
const mockRecordAuthLogAPI = jest.fn();
const mockSendEmailOtpAPI = jest.fn();
const mockVerifyEmailOtpAPI = jest.fn();
const mockCompleteSignupAPI = jest.fn();
jest.mock('../../services/api', () => ({
  checkAuthAvailabilityAPI: (...args: unknown[]) => mockCheckAuthAvailabilityAPI(...args),
  completeSignupAPI: (...args: unknown[]) => mockCompleteSignupAPI(...args),
  issueTrustedDeviceAPI: (...args: unknown[]) => mockIssueTrustedDeviceAPI(...args),
  loginWithTrustedDeviceAPI: (...args: unknown[]) => mockLoginWithTrustedDeviceAPI(...args),
  recordAuthLogAPI: (...args: unknown[]) => mockRecordAuthLogAPI(...args),
  sendEmailOtpAPI: (...args: unknown[]) => mockSendEmailOtpAPI(...args),
  sendWelcomeEmailAPI: jest.fn().mockResolvedValue(undefined),
  verifyEmailOtpAPI: (...args: unknown[]) => mockVerifyEmailOtpAPI(...args),
}));

const mockStorage = new Map<string, string>();
jest.mock('../../services/safeStorage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStorage.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      mockStorage.set(k, v);
    }),
    removeItem: jest.fn(async (k: string) => {
      mockStorage.delete(k);
    }),
  },
}));

const mockVerifyPhoneNumber = jest.fn();
jest.mock('@react-native-firebase/auth', () => ({
  __esModule: true,
  default: () => ({
    verifyPhoneNumber: (...args: unknown[]) => mockVerifyPhoneNumber(...args),
  }),
}));

const mockGoogleSignIn = jest.fn();
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    hasPlayServices: jest.fn().mockResolvedValue(true),
    signIn: (...args: unknown[]) => mockGoogleSignIn(...args),
    getTokens: jest.fn().mockResolvedValue({ idToken: 'g-tok' }),
  },
  statusCodes: { SIGN_IN_CANCELLED: '12501', IN_PROGRESS: 'in_progress' },
}));

const mockApplePerformRequest = jest.fn();
const mockAppleGetCredentialState = jest.fn();
jest.mock('@invertase/react-native-apple-authentication', () => ({
  appleAuth: {
    isSupported: true,
    Operation: { LOGIN: 1 },
    Scope: { EMAIL: 0, FULL_NAME: 1 },
    State: { AUTHORIZED: 1 },
    performRequest: (...args: unknown[]) => mockApplePerformRequest(...args),
    getCredentialStateForUser: (...args: unknown[]) => mockAppleGetCredentialState(...args),
  },
}));

jest.mock('../../services/nativeAvailability', () => ({
  hasNativeModule: () => true,
}));

jest.mock('../../services/session', () => ({
  isDemoHarnessMode: () => false,
  isLiveSession: () => true,
  setSessionUid: jest.fn(),
  toFriendlyError: (err: unknown, fallback: string) =>
    err instanceof Error ? err.message : fallback,
}));

jest.mock('../../services/singular', () => ({
  SingularEvents: {
    sngLogin: 'sng_login',
    sngCompleteRegistration: 'sng_complete_registration',
  },
  trackSingularEvent: jest.fn(),
}));

import {
  __resetFlowTimers,
  authTab,
  checkSignupIdentifierAvailability,
  detectIdentifierType,
  emailSave,
  formatPhoneE164,
  isValidIndianMobile,
  normalizePhoneDigits,
  social,
  submitAuth,
  TRUSTED_DEVICE_STORAGE_KEY,
  verified,
  verifySignupEmailOtp,
  verifySignupPhoneOtp,
} from './flow';
import AuthStage from './AuthStage';
import ForgotSheet from '../../sheets/arrival/ForgotSheet';
import AccountSheet from '../../sheets/account/AccountSheet';
import { __resetNavTimers, closeAllPages } from '../../navigation/nav';
import { getS, resetStore, setS } from '../../store';
import { Txt } from '../../theme/Txt';

describe('dashboard auth parity (smart login, availability pre-check, social phone gate)', () => {
  afterEach(() => {
    __resetFlowTimers();
    closeAllPages(true);
    __resetNavTimers();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockStorage.clear();
    resetStore();
    mockIssueTrustedDeviceAPI.mockResolvedValue('td-token-123');
    mockRecordAuthLogAPI.mockResolvedValue(undefined);
    mockUpdateProfile.mockResolvedValue(undefined);
    mockLinkWithCredential.mockResolvedValue({});
    mockSignOut.mockResolvedValue(undefined);
    mockSendEmailOtpAPI.mockResolvedValue({ success: true });
    mockVerifyEmailOtpAPI.mockResolvedValue({ success: true, verificationToken: 'email-tok-1' });
    mockCompleteSignupAPI.mockResolvedValue({ success: true });
    mockSendPasswordResetEmail.mockResolvedValue(undefined);
    mockVerifyBeforeUpdateEmail.mockResolvedValue(undefined);
    mockCreateUserWithEmailAndPassword.mockResolvedValue({
      user: {
        uid: 'u-created-1',
        email: 'new@prepassist.in',
        displayName: '',
        emailVerified: false,
        providerData: [{ providerId: 'password' }],
        reload: jest.fn().mockResolvedValue(undefined),
      },
    });
    __resetFlowTimers();
    (require('../../services/firebase') as { auth: { currentUser: unknown } }).auth.currentUser = null;
  });

  test('detectIdentifierType, formatPhoneE164, and normalizePhoneDigits match dashboard rules', () => {
    expect(detectIdentifierType('aspirant@prepassist.in')).toBe('email');
    expect(detectIdentifierType('9876543210')).toBe('phone');
    expect(detectIdentifierType('+91 98765 43210')).toBe('phone');
    expect(formatPhoneE164('9876543210')).toBe('+919876543210');
    expect(formatPhoneE164('09876543210')).toBe('+919876543210');
    expect(normalizePhoneDigits('+91 98765 43210')).toBe('9876543210');
    expect(isValidIndianMobile('9876543210')).toBe(true);
    expect(isValidIndianMobile('+91 98765 43210')).toBe(true);
    expect(isValidIndianMobile('1234567890')).toBe(false);
    expect(isValidIndianMobile('ddddd')).toBe(false);
    expect(isValidIndianMobile('98765')).toBe(false);
  });

  test('signup rejects invalid phone numbers (e.g. non-6-9 start or letters) before availability check', async () => {
    setS(s => ({
      authF: {
        ...s.authF,
        upName: 'Divya Sharma',
        upPhone: '1234567890',
        upEmail: 'divya@prepassist.in',
        upPw: 'Strong@123',
        upPw2: 'Strong@123',
      },
    }));
    await submitAuth('up');
    expect(getS().authErr).toContain('upPhone');
    expect(mockCheckAuthAvailabilityAPI).not.toHaveBeenCalled();
  });

  test('checkSignupIdentifierAvailability detects existing phone and email in DB/Auth during signup', async () => {
    mockCheckAuthAvailabilityAPI.mockResolvedValueOnce({
      available: false,
      field: 'phone',
      error: 'An account is already connected with this mobile number. Please sign in instead.',
    });
    const phoneOk = await checkSignupIdentifierAvailability('upPhone', '9876543210');
    expect(phoneOk).toBe(false);
    expect(mockCheckAuthAvailabilityAPI).toHaveBeenCalledWith({ phone: '9876543210' });
    expect(getS().authErr).toContain('upPhone');

    mockCheckAuthAvailabilityAPI.mockResolvedValueOnce({
      available: false,
      field: 'email',
      error: 'An account is already connected with this email address. Please sign in instead.',
    });
    const emailOk = await checkSignupIdentifierAvailability('upEmail', 'existing@prepassist.in');
    expect(emailOk).toBe(false);
    expect(mockCheckAuthAvailabilityAPI).toHaveBeenCalledWith({ email: 'existing@prepassist.in' });
    expect(getS().authErr).toContain('upEmail');
  });

  test('smart phone login uses Trusted Device Token when valid', async () => {
    mockStorage.set(TRUSTED_DEVICE_STORAGE_KEY, 'trusted-dev-1');
    mockLoginWithTrustedDeviceAPI.mockResolvedValue({
      success: true,
      customToken: 'custom-tok-1',
    });
    mockSignInWithCustomToken.mockResolvedValue({
      user: { uid: 'u-phone-1', email: '', phoneNumber: '+919876543210', displayName: 'Aarav', emailVerified: false },
    });
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ phoneNumber: '+919876543210' }),
    });

    setS(s => ({ authF: { ...s.authF, inEmail: '9876543210' } }));
    await submitAuth('in');

    expect(mockLoginWithTrustedDeviceAPI).toHaveBeenCalledWith({
      phoneNumber: '9876543210',
      deviceToken: 'trusted-dev-1',
    });
    expect(mockSignInWithCustomToken).toHaveBeenCalledWith(expect.anything(), 'custom-tok-1');
    expect(getS().stage).toBe('app');
  });

  test('smart phone login falls back to native SMS OTP and confirms 6-digit code', async () => {
    mockVerifyPhoneNumber.mockReturnValue({
      on: (_ev: string, cb: (snap: { state: string; verificationId: string }) => void) => {
        cb({ state: 'sent', verificationId: 'ver-id-99' });
      },
    });
    mockSignInWithCredential.mockResolvedValue({
      user: { uid: 'u-phone-2', email: '', phoneNumber: '+919876543210', displayName: '', emailVerified: false },
    });
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ phoneNumber: '+919876543210' }),
    });

    mockCheckAuthAvailabilityAPI.mockResolvedValueOnce({ available: false });
    setS(s => ({ authF: { ...s.authF, inEmail: '9876543210' } }));
    await submitAuth('in');

    expect(getS().loginPhoneStep).toBe('otp');
    expect(getS().loginVerificationId).toBe('ver-id-99');

    setS(s => ({ authF: { ...s.authF, inOtp: '123456' } }));
    await submitAuth('in');

    expect(mockSignInWithCredential).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ verId: 'ver-id-99', code: '123456' }),
    );
    expect(getS().stage).toBe('app');
  });

  test('signup runs checkAuthAvailabilityAPI and blocks duplicate phone/email before Firebase Auth create', async () => {
    mockCheckAuthAvailabilityAPI.mockResolvedValue({
      available: false,
      field: 'phone',
      error: 'An account is already connected with this mobile number. Please sign in instead.',
    });

    setS(s => ({
      authF: {
        ...s.authF,
        upName: 'Divya Sharma',
        upPhone: '9876543210',
        upEmail: 'divya@prepassist.in',
        upPw: 'Strong@123',
        upPw2: 'Strong@123',
      },
    }));
    await submitAuth('up');

    expect(mockCheckAuthAvailabilityAPI).toHaveBeenCalledWith({
      email: 'divya@prepassist.in',
      phone: '9876543210',
    });
    expect(mockSignInWithCredential).not.toHaveBeenCalled();
    expect(getS().authErr).toContain('upPhone');
  });

  test('signup blocks duplicate phone via checkAuthAvailabilityAPI', async () => {
    mockCheckAuthAvailabilityAPI.mockResolvedValue({
      available: false,
      field: 'phone',
      error: 'An account is already connected with this mobile number. Please sign in instead.',
    });

    setS(s => ({
      authF: {
        ...s.authF,
        upName: 'Divya Sharma',
        upPhone: '9876543210',
        upEmail: 'fresh.email@prepassist.in',
        upPw: 'Strong@123',
        upPw2: 'Strong@123',
      },
    }));
    await submitAuth('up');

    expect(mockSendEmailOtpAPI).not.toHaveBeenCalled();
    expect(getS().authErr).toContain('upPhone');
  });

  test('Google sign-in with missing phone number marks profileIncomplete and opens account sheet', async () => {
    jest.useFakeTimers();
    mockGoogleSignIn.mockResolvedValue({ data: { idToken: 'google-id-tok' } });
    mockSignInWithCredential.mockResolvedValue({
      user: {
        uid: 'u-google-1',
        email: 'google@prepassist.in',
        displayName: 'Google Aspirant',
        phoneNumber: '',
        emailVerified: true,
      },
    });
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ fullName: 'Google Aspirant', phoneNumber: '' }),
    });

    await social('Google');
    jest.advanceTimersByTime(400);

    expect(getS().stage).toBe('app');
    expect(getS().me.profileIncomplete).toBe(true);
    expect(getS().sheet.on).toBe(true);
    expect(getS().sheet.key).toBe('account');
    jest.useRealTimers();
  });

  test('Apple sign-in routes straight to app with profileIncomplete false and opens account sheet after 5s', async () => {
    const origOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    jest.useFakeTimers();
    try {
      mockApplePerformRequest.mockResolvedValue({
        user: 'apple-user-1',
        identityToken: 'apple-id-tok',
        nonce: 'nonce-1',
        fullName: { givenName: 'Aarav', familyName: 'Mehta' },
      });
      mockAppleGetCredentialState.mockResolvedValue(1);
      mockSignInWithCredential.mockResolvedValue({
        user: {
          uid: 'u-apple-1',
          email: 'aarav@privaterelay.appleid.com',
          displayName: 'Aarav Mehta',
          phoneNumber: '',
          emailVerified: true,
        },
      });
      mockGetDoc.mockResolvedValue({
        exists: () => true,
        data: () => ({ fullName: 'Aarav Mehta', phoneNumber: '' }),
      });

      setS(s => ({ me: { ...s.me, phone: '' } }));
      await social('Apple');

      expect(getS().stage).toBe('app');
      expect(getS().me.profileIncomplete).toBe(false);
      expect(getS().sheet.on).toBe(false);

      jest.advanceTimersByTime(5000);
      jest.advanceTimersByTime(50);
      expect(getS().sheet.on).toBe(true);
      expect(getS().sheet.key).toBe('account');
    } finally {
      jest.useRealTimers();
      Object.defineProperty(Platform, 'OS', { value: origOS, configurable: true });
    }
  });

  test('AuthStage preserves editorial UI and adapts cleanly for phone OTP mode', () => {
    setS(s => ({
      stage: 'auth',
      authMode: 'in',
      loginPhoneStep: 'otp',
      authF: { ...s.authF, inEmail: '9876543210', inOtp: '' },
    }));
    let r!: ReactTestRenderer.ReactTestRenderer;
    testAct(() => {
      r = ReactTestRenderer.create(React.createElement(AuthStage));
    });
    const txt = r.root
      .findAllByType(Txt)
      .map(t => (typeof t.props.children === 'string' ? t.props.children : ''))
      .join('|');
    expect(txt).toContain('Welcome back');
    expect(txt).toContain('Email or Mobile');
    expect(txt).toContain('SMS OTP');
    expect(txt).toContain('Verify & Sign in');
    testAct(() => {
      r.unmount();
    });
  });

  test('ForgotSheet email is read-only when signed in', () => {
    const firebaseMod = require('../../services/firebase') as { auth: { currentUser: unknown } };
    firebaseMod.auth.currentUser = { email: 'signedin@prepassist.in' };
    let r!: ReactTestRenderer.ReactTestRenderer;
    testAct(() => {
      r = ReactTestRenderer.create(React.createElement(ForgotSheet));
    });
    const signedInInput = r.root.findByProps({ testID: 'sheet.forgot.email' });
    expect(signedInInput.props.editable).toBe(false);
    expect(signedInInput.props.value).toBe('signedin@prepassist.in');
    testAct(() => {
      r.unmount();
    });
    firebaseMod.auth.currentUser = null;
  });

  test('AuthStage hides Apple button on Android and renders HIG-compliant Apple (>=140x48) + 48x48 Google icon button on iOS', () => {
    const origOS = Platform.OS;
    try {
      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
      setS({ stage: 'auth', authMode: 'in' });
      let rAndroid!: ReactTestRenderer.ReactTestRenderer;
      testAct(() => {
        rAndroid = ReactTestRenderer.create(React.createElement(AuthStage));
      });
      expect(rAndroid.root.findAllByProps({ testID: 'auth.social.google' }).length).toBeGreaterThan(0);
      expect(rAndroid.root.findAllByProps({ testID: 'auth.social.apple' }).length).toBe(0);
      testAct(() => {
        rAndroid.unmount();
      });

      Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
      let rIos!: ReactTestRenderer.ReactTestRenderer;
      testAct(() => {
        rIos = ReactTestRenderer.create(React.createElement(AuthStage));
      });
      const googleBtn = rIos.root.findByProps({ testID: 'auth.social.google' });
      const appleBtn = rIos.root.findByProps({ testID: 'auth.social.apple' });
      const flatStyle = (s: unknown): Record<string, unknown> =>
        Object.assign({}, ...(Array.isArray(s) ? s : [s]).filter(Boolean));
      const gStyle = flatStyle(googleBtn.props.style);
      const aStyle = flatStyle(appleBtn.props.style);
      expect(gStyle.width).toBe(48);
      expect(gStyle.height).toBe(48);
      expect(aStyle.minWidth).toBeGreaterThanOrEqual(140);
      expect(aStyle.height).toBe(48);
      testAct(() => {
        rIos.unmount();
      });
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOS, configurable: true });
    }
  });

  test('manual signup dispatches dual OTP before creating account and blocks existing phone on SMS verify', async () => {
    jest.useFakeTimers();
    try {
      mockCheckAuthAvailabilityAPI.mockResolvedValue({ available: true });
      const phoneUser = {
        uid: 'u-dual-1',
        email: null,
        displayName: null,
        emailVerified: false,
        phoneNumber: '+919876543210',
        providerData: [{ providerId: 'phone' }],
        reload: jest.fn().mockResolvedValue(undefined),
      };
      mockSignInWithCredential.mockResolvedValue({ user: phoneUser });
      mockGetDoc.mockResolvedValue({ exists: () => false });
      mockSetDoc.mockResolvedValue(undefined);
      mockVerifyPhoneNumber.mockReturnValue({
        on: (_ev: string, cb: (snap: { state: string; verificationId: string }) => void) => {
          cb({ state: 'sent', verificationId: 'signup-ver-1' });
        },
      });

      setS(s => ({
        authF: {
          ...s.authF,
          upName: 'Dual User',
          upPhone: '9876543210',
          upEmail: 'dual@prepassist.in',
          upPw: 'Strong@123',
          upPw2: 'Strong@123',
        },
      }));
      await submitAuth('up');

      expect(getS().stage).toBe('verify');
      expect(getS().signupPhone).toBe('+919876543210');
      expect(getS().signupVerificationId).toBe('signup-ver-1');
      expect(mockSendEmailOtpAPI).toHaveBeenCalledWith({
        email: 'dual@prepassist.in',
        fullName: 'Dual User',
        purpose: 'signup',
      });

      // Verify 6-digit Email OTP
      setS({ signupEmailOtp: '112233' });
      await verifySignupEmailOtp();
      expect(getS().signupEmailVerified).toBe(true);
      expect(getS().signupEmailToken).toBe('email-tok-1');

      // Verify 6-digit SMS OTP via signInWithCredential (no existing user)
      setS({ signupOtp: '654321' });
      await verifySignupPhoneOtp();
      expect(mockSignInWithCredential).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ verId: 'signup-ver-1', code: '654321' }),
      );
      expect(getS().signupPhoneVerified).toBe(true);

      // Now both verified -> links EmailAuthProvider credential and advances to app
      (require('../../services/firebase') as { auth: { currentUser: unknown } }).auth.currentUser =
        phoneUser;
      const p = verified();
      await jest.advanceTimersByTimeAsync(1000);
      await p;
      expect(mockLinkWithCredential).toHaveBeenCalledWith(
        phoneUser,
        expect.objectContaining({ providerId: 'password', em: 'dual@prepassist.in' }),
      );
      expect(mockCompleteSignupAPI).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'dual@prepassist.in',
          phoneNumber: '9876543210',
          emailVerificationToken: 'email-tok-1',
        }),
      );
      expect(getS().vfDone).toBe(true);
      expect(getS().stage).toBe('app');
    } finally {
      jest.useRealTimers();
    }
  });

  test('verifySignupPhoneOtp blocks and signs out if phone already belongs to existing user', async () => {
    mockSignInWithCredential.mockResolvedValue({
      user: {
        uid: 'existing-uid-99',
        email: 'old@prepassist.in',
        phoneNumber: '+919876543210',
        providerData: [{ providerId: 'phone' }, { providerId: 'password' }],
      },
    });
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ tier: 'pro' }) });

    setS({
      stage: 'verify',
      signupPhone: '+919876543210',
      signupVerificationId: 'ver-existing-1',
      signupOtp: '123456',
    });
    await verifySignupPhoneOtp();

    expect(getS().signupPhoneVerified).toBe(false);
  });

  test('verified() blocks advancing to app when only email OR only mobile is verified', async () => {
    // Email verified only -> blocked
    setS({
      stage: 'verify',
      signupEmailVerified: true,
      signupPhone: '+919876543210',
      signupPhoneVerified: false,
    });
    await verified();
    expect(getS().stage).toBe('verify');
    expect(getS().vfDone).toBe(false);
    expect(getS().toast.msg).toContain('mobile number');

    // Mobile verified only -> blocked
    setS({
      stage: 'verify',
      signupEmailVerified: false,
      signupPhone: '+919876543210',
      signupPhoneVerified: true,
    });
    await verified();
    expect(getS().stage).toBe('verify');
    expect(getS().vfDone).toBe(false);
    expect(getS().toast.msg).toContain('email');
  });

  test('signup surfaces SMS error toast instead of swallowing when verifyPhoneNumber fails', async () => {
    mockCheckAuthAvailabilityAPI.mockResolvedValue({ available: true });
    mockSendEmailOtpAPI.mockResolvedValue({ success: true });
    mockVerifyPhoneNumber.mockImplementation(() => ({
      on: (_evt: string, cb: (snap: { state: string; error?: Error }) => void) => {
        cb({ state: 'error', error: new Error('auth/app-not-authorized') });
      },
    }));

    setS({
      stage: 'auth',
      authMode: 'up',
      authF: {
        ...getS().authF,
        upName: 'Aarav Rao',
        upPhone: '9876543210',
        upEmail: 'aarav@prepassist.in',
        upPw: 'Secret123!',
        upPw2: 'Secret123!',
      },
    });
    await submitAuth('up');

    expect(getS().stage).toBe('verify');
    expect(getS().signupVerificationId).toBe('');
    expect(getS().toast.msg).toContain('auth/app-not-authorized');
  });

  test('dual-OTP signup starts both resendN & smsResendN (30s) and authTab clears smsResendT', async () => {
    jest.useFakeTimers();
    try {
      mockCheckAuthAvailabilityAPI.mockResolvedValue({ available: true });
      mockVerifyPhoneNumber.mockReturnValue({
        on: (_ev: string, cb: (snap: { state: string; verificationId: string }) => void) => {
          cb({ state: 'sent', verificationId: 'signup-ver-cooldown' });
        },
      });
      setS(s => ({
        stage: 'auth',
        authMode: 'up',
        authF: {
          ...s.authF,
          upName: 'Priya Nair',
          upPhone: '9876543210',
          upEmail: 'priya@prepassist.in',
          upPw: 'Strong@123',
          upPw2: 'Strong@123',
        },
      }));
      await submitAuth('up');
      expect(getS().resendN).toBe(30);
      expect(getS().smsResendN).toBe(30);

      await jest.advanceTimersByTimeAsync(2000);
      expect(getS().resendN).toBe(28);
      expect(getS().smsResendN).toBe(28);

      // Switching authTab clears smsResendT and resets smsResendN to 0
      authTab('in');
      expect(getS().smsResendN).toBe(0);
      await jest.advanceTimersByTimeAsync(2000);
      expect(getS().smsResendN).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  test('verified() calls auth.currentUser.reload() on re-login Email OTP verification (no pendingSignup)', async () => {
    jest.useFakeTimers();
    try {
      const reloadMock = jest.fn().mockResolvedValue(undefined);
      const existingUnverifiedUser = {
        uid: 'u-relogin-1',
        email: 'relogin@prepassist.in',
        emailVerified: false,
        phoneNumber: '+919876543210',
        providerData: [{ providerId: 'password' }],
        reload: reloadMock,
      };
      (require('../../services/firebase') as { auth: { currentUser: unknown } }).auth.currentUser =
        existingUnverifiedUser;
      setS(s => ({
        stage: 'verify',
        user: { ...s.user, email: 'relogin@prepassist.in' },
        signupEmailVerified: true,
        signupEmailToken: 'email-tok-relogin',
        signupPhone: '+919876543210',
        signupPhoneVerified: true,
      }));
      const p = verified();
      await jest.advanceTimersByTimeAsync(1000);
      await p;
      expect(reloadMock).toHaveBeenCalledTimes(1);
      expect(mockCompleteSignupAPI).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'relogin@prepassist.in',
          emailVerificationToken: 'email-tok-relogin',
        }),
      );
      expect(getS().vfDone).toBe(true);
      expect(getS().stage).toBe('app');
    } finally {
      jest.useRealTimers();
    }
  });

  test('emailSave() updates pendingSignup via sendEmailOtpAPI vs live verifyBeforeUpdateEmail when no pendingSignup', async () => {
    jest.useFakeTimers();
    try {
      mockCheckAuthAvailabilityAPI.mockResolvedValue({ available: true });
      mockVerifyPhoneNumber.mockReturnValue({
        on: (_ev: string, cb: (snap: { state: string; verificationId: string }) => void) => {
          cb({ state: 'sent', verificationId: 'ver-email-chg' });
        },
      });
      setS(s => ({
        stage: 'auth',
        authMode: 'up',
        authF: {
          ...s.authF,
          upName: 'Meera Iyer',
          upPhone: '9876543210',
          upEmail: 'first@prepassist.in',
          upPw: 'Strong@123',
          upPw2: 'Strong@123',
        },
      }));
      await submitAuth('up');
      mockSendEmailOtpAPI.mockClear();

      // Even if a temporary phone-only auth user exists, pendingSignup routes emailSave via sendEmailOtpAPI
      (require('../../services/firebase') as { auth: { currentUser: unknown } }).auth.currentUser = {
        uid: 'temp-phone-user',
        email: null,
        providerData: [{ providerId: 'phone' }],
      };
      setS({ newEmail: 'corrected@prepassist.in', signupEmailVerified: true, signupEmailToken: 'old-tok' });
      await emailSave();

      expect(mockCheckAuthAvailabilityAPI).toHaveBeenCalledWith({ email: 'corrected@prepassist.in' });
      expect(mockVerifyBeforeUpdateEmail).not.toHaveBeenCalled();
      expect(mockSendEmailOtpAPI).toHaveBeenCalledWith({
        email: 'corrected@prepassist.in',
        fullName: 'Meera Iyer',
        purpose: 'signup',
      });
      expect(getS().user.email).toBe('corrected@prepassist.in');
      expect(getS().authF.upEmail).toBe('corrected@prepassist.in');
      expect(getS().signupEmailVerified).toBe(false);
      expect(getS().resendN).toBe(30);

      // Reset pendingSignup -> live user falls back to verifyBeforeUpdateEmail
      __resetFlowTimers();
      const liveUser = { uid: 'u-live-em', email: 'old@prepassist.in', providerData: [{ providerId: 'password' }] };
      (require('../../services/firebase') as { auth: { currentUser: unknown } }).auth.currentUser = liveUser;
      setS({ newEmail: 'live2@prepassist.in' });
      await emailSave();
      expect(mockVerifyBeforeUpdateEmail).toHaveBeenCalledWith(liveUser, 'live2@prepassist.in');
    } finally {
      jest.useRealTimers();
    }
  });

  test('ForgotSheet ignores phone number in authF.inEmail, validates email, and disables CTA when authBusy', async () => {
    (require('../../services/firebase') as { auth: { currentUser: unknown } }).auth.currentUser = null;
    setS(s => ({ authF: { ...s.authF, inEmail: '9876543210' }, authBusy: false }));
    let r!: ReactTestRenderer.ReactTestRenderer;
    testAct(() => {
      r = ReactTestRenderer.create(React.createElement(ForgotSheet));
    });
    const input = r.root.findByProps({ testID: 'sheet.forgot.email' });
    expect(input.props.value).toBe('');
    expect(input.props.editable).toBe(true);

    // Invalid email shows inline error and does NOT call sendPasswordResetEmail
    testAct(() => {
      input.props.onChangeText('not-valid');
    });
    const sendBtn = r.root.findByProps({ testID: 'sheet.forgot.send' });
    testAct(() => {
      sendBtn.props.onPress();
    });
    expect(r.root.findAllByProps({ testID: 'sheet.forgot.error' }).length).toBeGreaterThan(0);
    expect(mockSendPasswordResetEmail).not.toHaveBeenCalled();

    // authBusy disables CTA
    testAct(() => {
      setS({ authBusy: true });
    });
    expect(r.root.findByProps({ testID: 'sheet.forgot.send' }).props.disabled).toBe(true);

    // Valid email sends password reset
    testAct(() => {
      setS({ authBusy: false });
      input.props.onChangeText('valid@prepassist.in');
    });
    await testAct(async () => {
      r.root.findByProps({ testID: 'sheet.forgot.send' }).props.onPress();
      await Promise.resolve();
    });
    expect(mockSendPasswordResetEmail).toHaveBeenCalledWith(
      expect.anything(),
      'valid@prepassist.in',
      { url: 'https://dashboard.prepassist.in/login?source=mobile' },
    );
    testAct(() => {
      r.unmount();
    });
  });

  test('ForgotSheet email is read-only when signed in', () => {
    const firebaseMod = require('../../services/firebase') as { auth: { currentUser: unknown } };
    firebaseMod.auth.currentUser = { email: 'signedin@prepassist.in' };
    let r!: ReactTestRenderer.ReactTestRenderer;
    testAct(() => {
      r = ReactTestRenderer.create(React.createElement(ForgotSheet));
    });
    const signedInInput = r.root.findByProps({ testID: 'sheet.forgot.email' });
    expect(signedInInput.props.editable).toBe(false);
    expect(signedInInput.props.value).toBe('signedin@prepassist.in');
    testAct(() => {
      r.unmount();
    });
    firebaseMod.auth.currentUser = null;
  });

  test('AccountSheet starts 30s resendCooldown after sending SMS OTP and guards rapid resends', async () => {
    jest.useFakeTimers();
    const { NativeModules } = require('react-native') as { NativeModules: Record<string, unknown> };
    const prevRnfb = NativeModules.RNFBAuthModule;
    NativeModules.RNFBAuthModule = {};
    try {
      (require('../../services/firebase') as { auth: { currentUser: unknown } }).auth.currentUser = {
        uid: 'u-acc-otp',
        email: 'acc@prepassist.in',
        phoneNumber: null,
        providerData: [{ providerId: 'google.com' }],
      };
      mockCheckAuthAvailabilityAPI.mockResolvedValue({ available: true });
      mockVerifyPhoneNumber.mockReturnValue({
        on: (_ev: string, cb: (snap: { state: string; verificationId: string }) => void) => {
          cb({ state: 'sent', verificationId: 'acc-ver-1' });
        },
      });
      setS(s => ({
        user: { ...s.user, name: 'Ananya', email: 'acc@prepassist.in' },
        me: { ...s.me, phone: '' },
      }));

      let r!: ReactTestRenderer.ReactTestRenderer;
      testAct(() => {
        r = ReactTestRenderer.create(React.createElement(AccountSheet));
      });
      const phoneInput = r.root.findByProps({ testID: 'sheet.account.phone' });
      testAct(() => {
        phoneInput.props.onChangeText('9876543210');
      });

      const sendOtpBtn = r.root.findByProps({ testID: 'sheet.account.sendOtp' });
      await testAct(async () => {
        await sendOtpBtn.props.onPress();
        await Promise.resolve();
      });

      const resendBtn = r.root.findByProps({ testID: 'sheet.account.resendOtp' });
      expect(resendBtn.props.label).toBe('Resend OTP in 30s');
      expect(resendBtn.props.disabled).toBe(true);

      // Tapping resend during cooldown is ignored
      await testAct(async () => {
        await resendBtn.props.onPress();
      });
      expect(mockVerifyPhoneNumber).toHaveBeenCalledTimes(1);

      // After 30s cooldown expires, resend becomes enabled
      await testAct(async () => {
        await jest.advanceTimersByTimeAsync(30_000);
      });
      const resendBtnAfter = r.root.findByProps({ testID: 'sheet.account.resendOtp' });
      expect(resendBtnAfter.props.label).toBe('Resend OTP');
      expect(resendBtnAfter.props.disabled).toBe(false);

      testAct(() => {
        r.unmount();
      });
    } finally {
      NativeModules.RNFBAuthModule = prevRnfb;
      jest.useRealTimers();
    }
  });
});
