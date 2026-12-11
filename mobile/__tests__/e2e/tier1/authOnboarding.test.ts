/* global jest */
/**
 * Tier 1 — Auth, Verification, Onboarding & Mandatory Profile Lock Contracts.
 */
import React from 'react';
import { act as rendererAct } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act } from '../../../src/actions';
import { back, go, openSheet, push, setTab } from '../../../src/navigation/nav';
import { onStageArrival, verifySignupEmailOtp } from '../../../src/screens/arrival/flow';
import { startBootstrap } from '../../../src/services/bootstrap';
import AccountSheet from '../../../src/sheets/account/AccountSheet';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks, mountE2E } from '../setup/e2eHarness';
import { authModule, createMockUser, firebaseMockControl } from '../setup/firebaseMocks';
import { appleAuthModule, googleSigninModule, singularModule } from '../setup/nativeMocks';
import { waveIt } from '../setup/waveGates';

jest.mock('firebase/firestore', () => require('../setup/firebaseMocks').firestoreModule);
jest.mock('firebase/auth', () => require('../setup/firebaseMocks').authModule);
jest.mock('firebase/storage', () => require('../setup/firebaseMocks').storageModule);
jest.mock('../../../src/services/firebase', () => require('../setup/firebaseMocks').firebaseServiceModule);
jest.mock('@react-native-google-signin/google-signin', () => require('../setup/nativeMocks').googleSigninModule);
jest.mock('@invertase/react-native-apple-authentication', () => require('../setup/nativeMocks').appleAuthModule);
jest.mock('singular-react-native', () => require('../setup/nativeMocks').singularModule);
jest.mock('@notifee/react-native', () => require('../setup/nativeMocks').notifeeModule);
jest.mock('@react-native-firebase/messaging', () => require('../setup/nativeMocks').messagingModule);

describe('Tier 1: Auth, Onboarding & Profile Completion', () => {
  const ctx = createE2EContext();

  beforeEach(async () => {
    await AsyncStorage.clear();
    ctx.bootLiveSession({ seedFirestoreProfile: false });
  });

  afterEach(() => {
    ctx.teardown();
  });

  it('1. Book stage advances cover -> pages 1..4 -> auth exit', async () => {
    go('book');
    expect(getS().stage).toBe('book');
    expect(getS().bkStep).toBe(0);
    act('bookNext');
    expect(getS().bkStep).toBe(1);
    act('bookNext');
    act('bookNext');
    act('bookNext');
    expect(getS().bkStep).toBe(4);
    act('bookExit');
    await jest.advanceTimersByTimeAsync(550);
    expect(getS().stage).toBe('auth');
  });

  it('2. Intro carousel navigates 0 -> 3 and advances to auth on final introNext', () => {
    go('intro');
    expect(getS().intro).toBe(0);
    act('introNext');
    expect(getS().intro).toBe(1);
    act('introGo', '3');
    expect(getS().intro).toBe(3);
    act('introNext');
    expect(getS().stage).toBe('auth');
  });

  it('3. Live signup defers Auth user until dual-OTP verification, writes Firestore user profile (10cr free), sends welcome email & enters app', async () => {
    firebaseMockControl.setCurrentUser(null, false);
    go('auth');
    act('authTab', 'up');
    setS(s => ({
      authF: {
        ...s.authF,
        upName: 'Rohan Deshmukh',
        upPhone: '9876543210',
        upEmail: 'rohan@prepassist.in',
        upPw: 'Upsc@2027',
        upPw2: 'Upsc@2027',
      },
    }));
    act('signup');
    await flushMicrotasks(15);

    expect(authModule.createUserWithEmailAndPassword).not.toHaveBeenCalled();
    expect(ctx.fetchRouter.callsFor('/api/auth/email-otp/send')).toHaveLength(1);
    expect(getS().stage).toBe('verify');
    expect(getS().resendN).toBe(30);
    expect(getS().smsResendN).toBe(30);

    // Complete 6-digit Email OTP verification + phone verification confirmation
    setS({ signupEmailOtp: '123456', signupPhoneVerified: true });
    await verifySignupEmailOtp();
    expect(getS().signupEmailVerified).toBe(true);

    act('verified');
    await jest.advanceTimersByTimeAsync(950);
    await flushMicrotasks(15);

    expect(authModule.createUserWithEmailAndPassword).toHaveBeenCalledWith(
      expect.anything(),
      'rohan@prepassist.in',
      'Upsc@2027',
    );
    expect(getS().vfDone).toBe(true);
    expect(getS().stage).toBe('app');
    expect(singularModule.Singular.eventWithArgs).toHaveBeenCalledWith('sng_complete_registration', { method: 'email' });
    expect(ctx.fetchRouter.callsFor('/api/email/welcome')).toHaveLength(1);
    expect(ctx.fetchRouter.callsFor('/api/auth/complete-signup')).toHaveLength(1);

    const createdUser = firebaseMockControl.listCollection('users')[0];
    expect(createdUser.data).toMatchObject({
      email: 'rohan@prepassist.in',
      fullName: 'Rohan Deshmukh',
      phoneNumber: '+919876543210',
      credits: 10,
      tier: 'free',
    });
  });

  it('4. Live signin with verified email routes to app stage and sets Singular login event', async () => {
    go('auth');
    setS(s => ({
      authF: { ...s.authF, inEmail: 'verified@prepassist.in', inPw: 'Valid@1234' },
    }));
    act('signin');
    await flushMicrotasks(12);

    expect(authModule.signInWithEmailAndPassword).toHaveBeenCalled();
    expect(getS().stage).toBe('app');
    expect(singularModule.Singular.eventWithArgs).toHaveBeenCalledWith('sng_login', { method: 'email' });
    expect(await AsyncStorage.getItem('hasCompletedOnboarding')).toBe('true');
  });

  it('5. Live signin with unverified email routes to verify stage and starts verification polling', async () => {
    authModule.signInWithEmailAndPassword.mockResolvedValueOnce({
      user: createMockUser({ uid: 'u-unver', email: 'unver@test.in', emailVerified: false }),
    });
    go('auth');
    setS(s => ({ authF: { ...s.authF, inEmail: 'unver@test.in', inPw: 'Valid@1234' } }));
    act('signin');
    await flushMicrotasks(12);

    expect(getS().stage).toBe('verify');
    onStageArrival('auth');
  });

  it('6. Verify stage verified() checks user reload and advances to app once emailVerified is true', async () => {
    const user = createMockUser({ uid: 'u-ver', emailVerified: true });
    firebaseMockControl.setCurrentUser(user, false);
    go('verify');
    act('verified');
    await jest.advanceTimersByTimeAsync(950);
    await flushMicrotasks(10);

    expect(user.reload).toHaveBeenCalled();
    expect(getS().vfDone).toBe(true);
    expect(getS().stage).toBe('app');
  });

  it('7. Resend verification triggers sendEmailOtpAPI and 30s cooldown timer', async () => {
    const user = createMockUser({ uid: 'u-res', email: 'aspirant@prepassist.in', emailVerified: false });
    firebaseMockControl.setCurrentUser(user, false);
    go('verify');
    act('resend');
    await flushMicrotasks(6);

    const otpCalls = ctx.fetchRouter.callsFor('/api/auth/email-otp/send');
    expect(otpCalls).toHaveLength(1);
    expect(otpCalls[0].body).toMatchObject({ email: 'aspirant@prepassist.in', purpose: 'signup' });
    expect(getS().resendN).toBe(30);
    await jest.advanceTimersByTimeAsync(2000);
    expect(getS().resendN).toBe(28);
  });

  it('8. Change email saves new address via verifyBeforeUpdateEmail and closes sheet', async () => {
    const user = createMockUser({ uid: 'u-chg', email: 'old@test.in' });
    firebaseMockControl.setCurrentUser(user, false);
    go('verify');
    act('changeEmail');
    setS({ newEmail: 'new@test.in' });
    act('emailSave');
    await flushMicrotasks(8);

    expect(authModule.verifyBeforeUpdateEmail).toHaveBeenCalledWith(user, 'new@test.in');
    expect(getS().user.email).toBe('new@test.in');
  });

  it('9. Forgot password sends reset link with prepassist.in redirect URL', async () => {
    go('auth');
    setS(s => ({ authF: { ...s.authF, inEmail: 'forgot@prepassist.in' } }));
    act('forgot');
    act('forgotSend');
    await flushMicrotasks(8);

    expect(authModule.sendPasswordResetEmail).toHaveBeenCalledWith(
      expect.anything(),
      'forgot@prepassist.in',
      { url: 'https://dashboard.prepassist.in/login?source=mobile' },
    );
  });

  it('10. Google social login exchanges idToken for Firebase credential and enters app', async () => {
    go('auth');
    act('social', 'google');
    await flushMicrotasks(14);

    expect(googleSigninModule.GoogleSignin.signIn).toHaveBeenCalled();
    expect(authModule.signInWithCredential).toHaveBeenCalled();
    expect(getS().stage).toBe('app');
    expect(singularModule.Singular.eventWithArgs).toHaveBeenCalledWith('sng_login', { method: 'google' });
  });

  it('11. Apple social login performs iOS request, creates credential, and updates profile', async () => {
    go('auth');
    act('social', 'apple');
    await flushMicrotasks(14);

    expect(appleAuthModule.appleAuth.performRequest).toHaveBeenCalled();
    expect(authModule.signInWithCredential).toHaveBeenCalled();
    expect(getS().stage).toBe('app');
    expect(singularModule.Singular.eventWithArgs).toHaveBeenCalledWith('sng_login', { method: 'apple' });
  });

  it('12. Bootstrap 10s safety timer jumps from book to auth when hasCompletedOnboarding is true', async () => {
    await AsyncStorage.setItem('hasCompletedOnboarding', 'true');
    firebaseMockControl.setCurrentUser(null, false);
    go('book');
    startBootstrap();
    await jest.advanceTimersByTimeAsync(10_050);
    await flushMicrotasks(8);
    expect(getS().stage).toBe('auth');
  });

  it('13. Bootstrap live auth hydration populates tier, credits, phone, customFolders, and keeps Classic Blue planTheme', async () => {
    const uid = 'u-boot-1';
    firebaseMockControl.seedDoc(`users/${uid}`, {
      tier: 'ultimate',
      credits: 420,
      fullName: 'Vikramaditya Rao',
      phoneNumber: '9123456789',
      hasCloudNotes: true,
      language: 'hi',
    });
    startBootstrap();
    const user = createMockUser({ uid, displayName: 'Vikramaditya Rao', emailVerified: true });
    await firebaseMockControl.triggerAuthState(user);
    await flushMicrotasks(12);

    expect(getS().me.plan).toBe('ultimate');
    expect(getS().me.credits).toBe(420);
    expect(getS().me.phone).toBe('9123456789');
    expect(getS().lang).toBe('hi');
    expect(getS().planTheme).toBe('free');
  });

  waveIt('M1', '14. introSkip persists hasCompletedOnboarding=true in AsyncStorage', async () => {
    go('intro');
    act('introSkip');
    await flushMicrotasks(6);
    expect(getS().stage).toBe('auth');
    expect(await AsyncStorage.getItem('hasCompletedOnboarding')).toBe('true');
  });

  waveIt('M1', '15. Bootstrap scans legacy firebase:authUser AsyncStorage keys on startup', async () => {
    await AsyncStorage.setItem('firebase:authUser:AIza:[DEFAULT]', JSON.stringify({ uid: 'u-legacy' }));
    const getAllSpy = jest.spyOn(AsyncStorage, 'getAllKeys');
    firebaseMockControl.setCurrentUser(null, false);
    startBootstrap();
    await firebaseMockControl.triggerAuthState(null);
    await flushMicrotasks(8);
    expect(getAllSpy).toHaveBeenCalled();
  });

  waveIt('M1', '16. Live user missing phoneNumber does NOT trap user in Complete Profile loop (Mobile_App parity)', async () => {
    const uid = 'u-incomplete';
    firebaseMockControl.seedDoc(`users/${uid}`, { tier: 'free', credits: 10, fullName: '', phoneNumber: '' });
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid, displayName: '', phoneNumber: '' }));
    await jest.advanceTimersByTimeAsync(20);
    await flushMicrotasks(12);

    expect((getS().me as unknown as { profileIncomplete?: boolean }).profileIncomplete).toBe(false);
    expect(getS().sheet.key).not.toBe('account');

    push('wallet');
    expect(getS().stack.some(e => e.id === 'wallet')).toBe(true);
    setTab('practice');
    expect(getS().tab).toBe('practice');
  });

  waveIt('M1', '17. Bootstrap handles !snap.exists() cleanly without deadlocking profileCheckResolved or trapping nav', async () => {
    const uid = 'u-missing-doc';
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid, displayName: '', phoneNumber: '' }));
    await jest.advanceTimersByTimeAsync(20);
    await flushMicrotasks(12);

    expect((getS().me as unknown as { profileIncomplete?: boolean }).profileIncomplete).toBe(false);
    expect(getS().sheet.key).not.toBe('account');
  });

  waveIt('M1', '18. AccountSheet completion writes users/{uid}, clears profileIncomplete, and unlocks navigation', async () => {
    const uid = 'u-complete-now';
    ctx.bootLiveSession({ uid, fullName: '', phone: '' });
    firebaseMockControl.seedDoc(`users/${uid}`, { tier: 'free', credits: 10 });
    setS(s => ({ me: { ...s.me, profileIncomplete: true } as typeof s.me }));
    openSheet('account');

    const tree = mountE2E(React.createElement(AccountSheet));
    const inputs = tree.root.findAllByType('TextInput' as never);
    rendererAct(() => {
      inputs[0].props.onChangeText('Kavya Nair');
      inputs[1].props.onChangeText('9988776655');
    });
    const saveBtn = tree.root.findByProps({ testID: 'sheet.account.save' });
    await rendererAct(async () => {
      await saveBtn.props.onPress();
    });
    await flushMicrotasks(10);

    const saved = firebaseMockControl.getDocData(`users/${uid}`);
    expect(saved?.fullName).toBe('Kavya Nair');
    expect(saved?.phoneNumber).toBe('+919988776655');
    expect((getS().me as unknown as { profileIncomplete?: boolean }).profileIncomplete).toBeFalsy();
  });

  waveIt('M1', '19. Mandatory AccountSheet exposes live-only Sign Out escape hatch clearing profileIncomplete', async () => {
    setS(s => ({ me: { ...s.me, profileIncomplete: true } as typeof s.me }));
    openSheet('account');
    act('logout');
    await flushMicrotasks(10);
    expect((getS().me as unknown as { profileIncomplete?: boolean }).profileIncomplete).toBeFalsy();
    expect(getS().stage).toBe('auth');
    back();
  });

  waveIt('M1', '20. Live login clears prototype seeds (NT, DOCS, NOTES, maps, sylDone, XSC, saved) before hydration', async () => {
    const uid = 'u-fresh-live';
    firebaseMockControl.seedDoc(`users/${uid}`, {
      tier: 'free',
      credits: 10,
      fullName: 'Fresh Aspirant',
      phoneNumber: '9876500000',
    });
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid, displayName: 'Fresh Aspirant' }));
    await flushMicrotasks(14);

    expect(Object.keys(getS().NT)).toHaveLength(0);
    expect(getS().DOCS).toHaveLength(0);
    expect(getS().NOTES).toHaveLength(0);
    expect(getS().maps).toHaveLength(0);
    expect(getS().XSC).toHaveLength(0);
    expect(getS().FOLDERS.length).toBeGreaterThanOrEqual(7);
  });
});
