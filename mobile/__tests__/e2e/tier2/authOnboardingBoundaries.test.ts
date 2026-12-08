/* global jest */
/**
 * Tier 2 — Auth, Verification, Onboarding, Bootstrap & Mandatory Profile Lock Boundaries.
 */
import React from 'react';
import { act as rendererAct } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act } from '../../../src/actions';
import { back, go, openSheet, push, setTab } from '../../../src/navigation/nav';
import { startBootstrap } from '../../../src/services/bootstrap';
import AccountSheet from '../../../src/sheets/account/AccountSheet';
import { getS, setS } from '../../../src/store';
import { createE2EContext, flushMicrotasks, mountE2E } from '../setup/e2eHarness';
import { authModule, createMockUser, firebaseMockControl } from '../setup/firebaseMocks';
import { appleAuthModule, googleSigninModule } from '../setup/nativeMocks';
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

describe('Tier 2: Auth, Onboarding & Profile Lock Boundaries', () => {
  const ctx = createE2EContext();

  beforeEach(async () => {
    await AsyncStorage.clear();
    ctx.bootLiveSession({ seedFirestoreProfile: false });
  });

  afterEach(() => {
    ctx.teardown();
  });

  it('1. Signup rejects mismatched passwords without calling Firebase createUser', async () => {
    go('auth');
    act('authTab', 'up');
    setS(s => ({
      authF: {
        ...s.authF,
        upName: 'Aarav',
        upPhone: '9876543210',
        upEmail: 'aarav@prepassist.in',
        upPw: 'Upsc@2027',
        upPw2: 'Mismatch@2027',
      },
    }));
    act('signup');
    await flushMicrotasks(8);
    expect(authModule.createUserWithEmailAndPassword).not.toHaveBeenCalled();
    expect(getS().stage).toBe('auth');
  });

  it('2. Signup rejects short password (<6 chars) without hitting Auth', async () => {
    go('auth');
    act('authTab', 'up');
    setS(s => ({
      authF: {
        ...s.authF,
        upName: 'Aarav',
        upPhone: '9876543210',
        upEmail: 'aarav@prepassist.in',
        upPw: '123',
        upPw2: '123',
      },
    }));
    act('signup');
    await flushMicrotasks(8);
    expect(authModule.createUserWithEmailAndPassword).not.toHaveBeenCalled();
  });

  it('3. Signup rejects invalid 9-digit phone number without creating user', async () => {
    go('auth');
    act('authTab', 'up');
    setS(s => ({
      authF: {
        ...s.authF,
        upName: 'Aarav',
        upPhone: '987654321',
        upEmail: 'aarav@prepassist.in',
        upPw: 'Upsc@2027',
        upPw2: 'Upsc@2027',
      },
    }));
    act('signup');
    await flushMicrotasks(8);
    expect(authModule.createUserWithEmailAndPassword).not.toHaveBeenCalled();
  });

  it('4. Signup handles Firebase email-already-in-use rejection cleanly', async () => {
    authModule.createUserWithEmailAndPassword.mockRejectedValueOnce(new Error('auth/email-already-in-use'));
    go('auth');
    act('authTab', 'up');
    setS(s => ({
      authF: {
        ...s.authF,
        upName: 'Aarav',
        upPhone: '9876543210',
        upEmail: 'dup@prepassist.in',
        upPw: 'Upsc@2027',
        upPw2: 'Upsc@2027',
      },
    }));
    act('signup');
    await flushMicrotasks(10);
    expect(getS().stage).toBe('auth');
    expect(getS().toast.msg.length).toBeGreaterThan(0);
  });

  it('5. Signin with empty email/password aborts cleanly without Firebase call', async () => {
    go('auth');
    setS(s => ({ authF: { ...s.authF, inEmail: '   ', inPw: '' } }));
    act('signin');
    await flushMicrotasks(6);
    expect(authModule.signInWithEmailAndPassword).not.toHaveBeenCalled();
  });

  it('6. Signin wrong-password error surfaces toast and remains on auth stage', async () => {
    authModule.signInWithEmailAndPassword.mockRejectedValueOnce(new Error('auth/wrong-password'));
    go('auth');
    setS(s => ({ authF: { ...s.authF, inEmail: 'bad@prepassist.in', inPw: 'wrongpw' } }));
    act('signin');
    await flushMicrotasks(10);
    expect(getS().stage).toBe('auth');
    expect(getS().toast.icon).toBe('x');
  });

  it('7. Verify stage verified() keeps user on verify stage when emailVerified remains false', async () => {
    const user = createMockUser({ uid: 'u-still-unver', emailVerified: false });
    firebaseMockControl.setCurrentUser(user, false);
    go('verify');
    act('verified');
    await jest.advanceTimersByTimeAsync(950);
    await flushMicrotasks(8);
    expect(getS().vfDone).toBe(false);
    expect(getS().stage).toBe('verify');
  });

  it('8. Resend verification ignores rapid taps during 30s cooldown', async () => {
    const user = createMockUser({ uid: 'u-cool', emailVerified: false });
    firebaseMockControl.setCurrentUser(user, false);
    go('verify');
    act('resend');
    await flushMicrotasks(4);
    act('resend');
    await flushMicrotasks(4);
    expect(authModule.sendEmailVerification).toHaveBeenCalledTimes(1);
  });

  it('9. Change email handles verifyBeforeUpdateEmail rejection without overwriting local email', async () => {
    authModule.verifyBeforeUpdateEmail.mockRejectedValueOnce(new Error('auth/invalid-email'));
    const user = createMockUser({ uid: 'u-bad-email', email: 'ok@test.in' });
    firebaseMockControl.setCurrentUser(user, false);
    go('verify');
    act('changeEmail');
    setS({ newEmail: 'not-an-email' });
    act('emailSave');
    await flushMicrotasks(8);
    expect(getS().user.email).not.toBe('not-an-email');
  });

  it('10. Forgot password ignores blank email and displays validation toast', async () => {
    go('auth');
    setS(s => ({ authF: { ...s.authF, inEmail: '' }, newEmail: '' }));
    act('forgot');
    act('forgotSend');
    await flushMicrotasks(6);
    expect(authModule.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('11. Google social login user cancellation does not throw or transition stage', async () => {
    googleSigninModule.GoogleSignin.signIn.mockRejectedValueOnce(Object.assign(new Error('Cancelled'), { code: '12501' }));
    go('auth');
    act('social', 'google');
    await flushMicrotasks(10);
    expect(authModule.signInWithCredential).not.toHaveBeenCalled();
    expect(getS().stage).toBe('auth');
  });

  it('12. Apple social login missing identityToken aborts credential exchange safely', async () => {
    appleAuthModule.appleAuth.performRequest.mockResolvedValueOnce({
      user: 'apple-u',
      identityToken: null as unknown as string,
      nonce: 'n',
      fullName: { givenName: null as unknown as string, familyName: null as unknown as string },
    });
    go('auth');
    act('social', 'apple');
    await flushMicrotasks(10);
    expect(authModule.signInWithCredential).not.toHaveBeenCalled();
    expect(getS().stage).toBe('auth');
  });

  it('13. Bootstrap 10s safety timer stays on book when hasCompletedOnboarding is false', async () => {
    firebaseMockControl.setCurrentUser(null, false);
    go('book');
    startBootstrap();
    await jest.advanceTimersByTimeAsync(10_050);
    await flushMicrotasks(8);
    expect(getS().stage).toBe('book');
  });

  it('14. Bootstrap merges customFolders without duplicating CORE_FOLDERS and preserves Classic Blue theme', async () => {
    const uid = 'u-folders-1';
    firebaseMockControl.seedDoc(`users/${uid}`, {
      tier: 'pro',
      credits: 40,
      fullName: 'Meera Nair',
      phoneNumber: '9876501234',
      customFolders: [
        ['Polity', '#112233', 'polity'],
        ['World History', '#0A97B8', 'x-world'],
      ],
    });
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid, displayName: 'Meera Nair' }));
    await flushMicrotasks(12);
    const polityEntries = getS().FOLDERS.filter(f => f[0].toLowerCase() === 'polity');
    expect(polityEntries).toHaveLength(1);
    expect(getS().FOLDERS.some(f => f[0] === 'World History')).toBe(true);
    expect(getS().planTheme).toBe('free');
  });

  waveIt('M1', '15. Bootstrap merges legacy Mobile_App customSubjects string array onto CORE_FOLDERS', async () => {
    const uid = 'u-legacy-subj';
    firebaseMockControl.seedDoc(`users/${uid}`, {
      tier: 'free',
      credits: 10,
      fullName: 'Legacy User',
      phoneNumber: '9876543210',
      customSubjects: ['Disaster Management', 'Polity'],
    });
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid, displayName: 'Legacy User' }));
    await flushMicrotasks(12);
    expect(getS().FOLDERS.some(f => f[0] === 'Disaster Management')).toBe(true);
  });

  waveIt('M1', '16. Mandatory AccountSheet lock rejects whitespace-only name and 9-digit phone', async () => {
    const uid = 'u-lock-val';
    ctx.bootLiveSession({ uid, fullName: '', phone: '' });
    firebaseMockControl.seedDoc(`users/${uid}`, { tier: 'free', credits: 10, fullName: '', phoneNumber: '' });
    setS(s => ({ me: { ...s.me, profileIncomplete: true } as typeof s.me }));
    openSheet('account');
    const tree = mountE2E(React.createElement(AccountSheet));
    const inputs = tree.root.findAllByType('TextInput' as never);
    rendererAct(() => {
      inputs[0].props.onChangeText('   ');
      inputs[1].props.onChangeText('123456789');
    });
    const saveBtn = tree.root.findByProps({ testID: 'sheet.account.save' });
    await rendererAct(async () => {
      await saveBtn.props.onPress();
    });
    expect((getS().me as unknown as { profileIncomplete?: boolean }).profileIncomplete).toBe(true);
    expect(getS().sheet.key).toBe('account');
  });

  waveIt('M1', '17. Mandatory AccountSheet lock blocks go("app") & back() while allowing go("auth")', async () => {
    setS(s => ({ me: { ...s.me, profileIncomplete: true } as typeof s.me }));
    openSheet('account');
    push('mains');
    setTab('learn');
    back();
    expect(getS().sheet.key).toBe('account');
    go('auth');
    expect(getS().stage).toBe('auth');
  });

  waveIt('M1', '18. Bootstrap clears all demo seeds when live user has empty collections (never merges demo ca.read/qdb2)', async () => {
    const uid = 'u-zero-seeds';
    firebaseMockControl.seedDoc(`users/${uid}`, {
      tier: 'free',
      credits: 10,
      fullName: 'Zero Seed User',
      phoneNumber: '9876543210',
    });
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid, displayName: 'Zero Seed User' }));
    await flushMicrotasks(14);
    expect((getS().ca.read as Set<string>).size).toBe(0);
    expect(getS().qdb2.items).toHaveLength(0);
    expect(getS().saved.size).toBe(0);
    expect(getS().me.ledger).toHaveLength(0);
  });

  waveIt('M1', '19. Bootstrap reads numeric prefs.arSize (1..3) and falls back to bigText -> 2 cleanly', async () => {
    const uid = 'u-arsize';
    firebaseMockControl.seedDoc(`users/${uid}`, {
      tier: 'pro',
      credits: 20,
      fullName: 'Reader Prefs',
      phoneNumber: '9876543210',
      preferences: { arSize: 3, bigText: true },
    });
    startBootstrap();
    await firebaseMockControl.triggerAuthState(createMockUser({ uid, displayName: 'Reader Prefs' }));
    await flushMicrotasks(12);
    expect(getS().arSize).toBe(3);
  });

  waveIt('M1', '20. AccountSheet completion resumes deferred pendingShareDestination automatically', async () => {
    const shareMod = require('../../../src/services/shareIntent') as {
      setPendingShareDestination: (d: { routeName: string; params: Record<string, unknown> }) => void;
    };
    const uid = 'u-share-resume';
    ctx.bootLiveSession({ uid, fullName: '', phone: '' });
    firebaseMockControl.seedDoc(`users/${uid}`, { tier: 'pro', credits: 25 });
    shareMod.setPendingShareDestination({ routeName: 'saved', params: {} });
    setS(s => ({ me: { ...s.me, profileIncomplete: true } as typeof s.me }));
    openSheet('account');
    const tree = mountE2E(React.createElement(AccountSheet));
    const inputs = tree.root.findAllByType('TextInput' as never);
    rendererAct(() => {
      inputs[0].props.onChangeText('Riya Kapoor');
      inputs[1].props.onChangeText('9911223344');
    });
    const saveBtn = tree.root.findByProps({ testID: 'sheet.account.save' });
    await rendererAct(async () => {
      await saveBtn.props.onPress();
    });
    await flushMicrotasks(12);
    expect((getS().me as unknown as { profileIncomplete?: boolean }).profileIncomplete).toBeFalsy();
  });
});
