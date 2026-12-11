// Source: PrepAssist.html L6924-L6924 (SHEETS.account)
// Computed from reference/android/sheet-account: five .fld fields (the shared Fld), then .btn.btn-ink.btn-wide.
import React, { useEffect, useRef, useState } from 'react';
import { NativeModules, StyleSheet, TurboModuleRegistry, View } from 'react-native';
import type { TextInputInstance } from 'react-native';
import { PhoneAuthProvider, linkWithCredential, updateProfile } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { act } from '../../actions';
import { Btn, Fld, SheetFrame } from '../../components';
import { closeSheet, toast } from '../../navigation/nav';
import { consumeAutoVerifiedPhone, sendPhoneVerificationCode } from '../../screens/arrival/flow';
import { Spin } from '../../screens/practice/parts/Spin';
import { auth, db } from '../../services/firebase';
import { checkAuthAvailabilityAPI } from '../../services/api';
import { hasNativeModule } from '../../services/nativeAvailability';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../services/session';
import {
  clearPendingShareDestination,
  clearPendingSharePayload,
  resumeDeferredShare,
} from '../../services/shareIntent';
import { dismissKeyboard } from '../../shell/keyboard';
import { getS, setS, useStore } from '../../store';
import { font, palettes, Txt } from '../../theme';

const s = StyleSheet.create({
  notice: {
    fontSize: 12.5,
    lineHeight: 18.125,
    color: palettes.free.muted,
    marginBottom: 12,
  },
  err: {
    ...font('sans', 600),
    fontSize: 12.5,
    lineHeight: 18.125,
    color: palettes.free.bad,
    marginBottom: 10,
  },
  spinWrap: {
    marginLeft: 2,
  },
  signOutBtn: {
    marginTop: 10,
  },
  phoneNote: {
    ...font('sans', 500),
    fontSize: 11.5,
    lineHeight: 16,
    color: palettes.free.muted,
    marginTop: -4,
    marginBottom: 10,
  },
  otpRow: {
    marginBottom: 10,
  },
  otpBtn: {
    marginBottom: 10,
  },
  resendBtn: {
    marginTop: 8,
  },
});

function normalizeTenDigitPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits;
}

function AccountSheet(): React.JSX.Element {
  const user = useStore(st => st.user);
  const me = useStore(st => st.me);
  const optional = useStore(st => st.optional);

  const live = isLiveSession() && !isDemoHarnessMode();

  const [fullName, setFullName] = useState(live ? user.name || '' : user.name);
  const [phone, setPhone] = useState(live ? normalizeTenDigitPhone(me.phone || '') : '+91 98765 43210');
  const [email, setEmail] = useState(user.email || '');
  const [targetExam, setTargetExam] = useState(me.studyGoal || 'UPSC CSE 2027');
  const [city, setCity] = useState(live ? me.city || '' : '');
  const [optionalSubj, setOptionalSubj] = useState(live ? optional || '' : optional || 'Sociology');

  const [busy, setBusy] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpStep, setOtpStep] = useState<'idle' | 'sent' | 'verified'>('idle');
  const [otpCode, setOtpCode] = useState('');
  const [verificationId, setVerificationId] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState('');
  const [nameErr, setNameErr] = useState(false);
  const [phoneErr, setPhoneErr] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = setInterval(() => {
      setResendCooldown(prev => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [resendCooldown]);

  const isPhoneLocked = live && normalizeTenDigitPhone(me.phone || '').length === 10;
  const isAppleUser =
    live && Boolean(auth.currentUser?.providerData?.some(p => p.providerId === 'apple.com'));
  const hasNativePhoneAuth = (() => {
    if (!hasNativeModule('RNFBAuthModule')) return false;
    if (typeof process !== 'undefined' && process.env?.JEST_WORKER_ID) {
      const reg = TurboModuleRegistry as { get?: (name: string) => unknown } | undefined;
      const legacy = NativeModules as Record<string, unknown> | undefined;
      return Boolean(reg?.get?.('RNFBAuthModule') || legacy?.RNFBAuthModule);
    }
    return true;
  })();

  const phoneRef = useRef<TextInputInstance>(null);
  const cityRef = useRef<TextInputInstance>(null);
  const targetRef = useRef<TextInputInstance>(null);
  const optionalRef = useRef<TextInputInstance>(null);

  const seededRef = React.useRef(false);
  useEffect(() => {
    if (!live || seededRef.current) return;
    if (me.phone || me.city || me.studyGoal || optional) {
      seededRef.current = true;
    }
    if (user.name && !fullName) setFullName(user.name);
    if (me.phone && !phone) setPhone(normalizeTenDigitPhone(me.phone));
    if (user.email && !email) setEmail(user.email);
    if (me.studyGoal && targetExam === 'UPSC CSE 2027') setTargetExam(me.studyGoal);
    if (me.city && !city) setCity(me.city);
    if (optional && !optionalSubj) setOptionalSubj(optional);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, user.name, user.email, me.phone, me.studyGoal, me.city, optional]);

  const handleClose = (): void => {
    dismissKeyboard();
    if (me.profileIncomplete) {
      toast('Please verify your mobile number to continue.', 'x');
      return;
    }
    closeSheet();
  };

  const persistLinkedPhone = async (tenDigits: string, e164: string): Promise<void> => {
    const uid = getCurrentUid();
    if (uid && tenDigits.length === 10) {
      await Promise.all([
        setDoc(doc(db, 'users', uid), { phoneNumber: e164 }, { merge: true }).catch(() => {}),
        setDoc(
          doc(db, 'phone_registry', tenDigits),
          { uid, phone: e164, updatedAt: Date.now() },
          { merge: true },
        ).catch(() => {}),
      ]);
      setS(st => ({ me: { ...st.me, phone: tenDigits } }));
    }
  };

  const tryAutoLinkPhone = async (
    autoPhone: { verificationId: string; code?: string },
    tenDigits: string,
    e164: string,
  ): Promise<boolean> => {
    if (!auth.currentUser) return false;
    const code = (autoPhone.code ?? '').trim();
    if (code) {
      const cred = PhoneAuthProvider.credential(autoPhone.verificationId, code);
      await linkWithCredential(auth.currentUser, cred);
      await persistLinkedPhone(tenDigits, e164);
      return true;
    }
    const rnAuthMod = require('@react-native-firebase/auth') as {
      default?: (() => {
        currentUser?: { linkWithCredential?: (cred: unknown) => Promise<unknown> } | null;
      }) & {
        PhoneAuthProvider?: {
          credential?: (token: string | null, secret?: string) => unknown;
        };
      };
    };
    const nativeProvider = rnAuthMod?.default?.PhoneAuthProvider;
    const nativeUser = typeof rnAuthMod?.default === 'function' ? rnAuthMod.default()?.currentUser : null;
    if (
      nativeProvider &&
      typeof nativeProvider.credential === 'function' &&
      nativeUser &&
      typeof nativeUser.linkWithCredential === 'function'
    ) {
      const nativeCred = nativeProvider.credential(null, '');
      await nativeUser.linkWithCredential(nativeCred);
      await persistLinkedPhone(tenDigits, e164);
      return true;
    }
    return false;
  };

  const handleSendPhoneOtp = async (forceResend = false): Promise<void> => {
    dismissKeyboard();
    if (otpBusy || (forceResend && resendCooldown > 0)) return;
    const tenDigits = normalizeTenDigitPhone(phone);
    if (!/^[6-9]\d{9}$/.test(tenDigits)) {
      setPhoneErr(true);
      setError('Please enter a valid 10-digit mobile number (starting with 6–9).');
      toast('Valid 10-digit phone number is required', 'x');
      return;
    }
    setOtpBusy(true);
    setPhoneErr(false);
    setError('');
    try {
      const avail = await checkAuthAvailabilityAPI({ phone: tenDigits });
      if (!avail.available) {
        setPhoneErr(true);
        const msg = avail.error || 'This mobile number is already connected to another account.';
        setError(msg);
        toast(msg, 'x');
        return;
      }
      if (avail.fallbackNeeded) {
        const regSnap = await getDoc(doc(db, 'phone_registry', tenDigits)).catch(() => null);
        const regUid = regSnap?.exists() ? (regSnap.data() as { uid?: string })?.uid : undefined;
        if (regSnap?.exists() && regUid && regUid !== getCurrentUid()) {
          setPhoneErr(true);
          const msg = 'This mobile number is already connected to another account.';
          setError(msg);
          toast(msg, 'x');
          return;
        }
      }
      const e164 = `+91${tenDigits}`;
      const verId = await sendPhoneVerificationCode(e164, forceResend);
      setVerificationId(verId === '__native_auto__' ? '' : verId);
      const autoPhone = consumeAutoVerifiedPhone(e164);
      if (autoPhone && auth.currentUser) {
        try {
          const linked = await tryAutoLinkPhone(autoPhone, tenDigits, e164);
          if (linked) {
            setOtpStep('verified');
            setResendCooldown(0);
            toast('Mobile number auto-verified & linked', 'check');
            return;
          }
        } catch {
          // Fall back to manual OTP entry if auto-link fails
        }
      }
      setOtpStep('sent');
      setResendCooldown(30);
      toast(`SMS OTP sent to ${e164}`, 'mail');
    } catch (err) {
      const msg = toFriendlyError(err, 'Could not send SMS OTP.');
      setError(msg);
      toast(msg, 'x');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyPhoneOtp = async (): Promise<void> => {
    dismissKeyboard();
    if (otpBusy) return;
    const cleanOtp = otpCode.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Please enter the 6-digit SMS OTP.');
      toast('Enter 6-digit SMS OTP', 'x');
      return;
    }
    if (!verificationId || !auth.currentUser) {
      setError('Request a new SMS OTP first.');
      return;
    }
    setOtpBusy(true);
    setError('');
    const tenDigits = normalizeTenDigitPhone(phone);
    const e164 = `+91${tenDigits}`;
    try {
      try {
        const cred = PhoneAuthProvider.credential(verificationId, cleanOtp);
        await linkWithCredential(auth.currentUser, cred);
        await persistLinkedPhone(tenDigits, e164);
      } catch (innerErr: unknown) {
        const rawCode =
          typeof innerErr === 'object' && innerErr !== null && 'code' in innerErr
            ? String((innerErr as { code?: unknown }).code ?? '')
            : '';
        const rawMsg = innerErr instanceof Error ? innerErr.message : String(innerErr);
        const isAutoRetryable =
          rawCode === 'auth/code-expired' ||
          rawCode === 'auth/session-expired' ||
          rawCode === 'auth/invalid-verification-code' ||
          rawMsg.includes('auth/code-expired') ||
          rawMsg.includes('auth/session-expired') ||
          rawMsg.includes('auth/invalid-verification-code');
        const autoPhone = isAutoRetryable ? consumeAutoVerifiedPhone(e164) : null;
        if (autoPhone && (await tryAutoLinkPhone(autoPhone, tenDigits, e164).catch(() => false))) {
          // Linked cleanly via auto-verified credential
        } else {
          throw innerErr;
        }
      }
      setOtpStep('verified');
      setResendCooldown(0);
      toast('Mobile number verified & linked', 'check');
    } catch (err) {
      const msg = toFriendlyError(err, 'Invalid OTP or mobile number already linked to another account.');
      setError(msg);
      toast(msg, 'x');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleSave = async (): Promise<void> => {
    dismissKeyboard();
    if (!live) {
      act('saved');
      return;
    }
    if (busy) return;

    const trimmedName = fullName.trim();
    const tenDigits = normalizeTenDigitPhone(phone);
    const trimmedGoal = targetExam.trim();
    const trimmedCity = city.trim();
    const trimmedOptional = optionalSubj.trim();

    if (trimmedName.length < 2) {
      setNameErr(true);
      setPhoneErr(false);
      setError('Please enter your full name (at least 2 characters).');
      toast('Full name is required', 'x');
      return;
    }
    if ((me.profileIncomplete || phone.trim().length > 0) && !/^[6-9]\d{9}$/.test(tenDigits)) {
      setNameErr(false);
      setPhoneErr(true);
      setError('Please enter a valid 10-digit mobile number (starting with 6–9).');
      toast('Valid 10-digit phone number is required', 'x');
      return;
    }
    if (
      !isAppleUser &&
      !isPhoneLocked &&
      tenDigits.length === 10 &&
      hasNativePhoneAuth &&
      otpStep !== 'verified' &&
      !auth.currentUser?.phoneNumber
    ) {
      setPhoneErr(true);
      setError('Please verify your mobile number via SMS OTP first.');
      toast('Verify mobile number with SMS OTP first', 'x');
      return;
    }

    setNameErr(false);
    setPhoneErr(false);
    setError('');

    const uid = getCurrentUid();
    if (!uid) {
      setError('Not signed in. Please sign in again.');
      return;
    }

    setBusy(true);
    try {
      const existingDigits = normalizeTenDigitPhone(me.phone || '');
      if (tenDigits.length === 10 && tenDigits !== existingDigits) {
        const avail = await checkAuthAvailabilityAPI({ phone: tenDigits });
        if (!avail.available) {
          setPhoneErr(true);
          const msg = avail.error || 'This mobile number is already connected to another account.';
          setError(msg);
          toast(msg, 'x');
          return;
        }
        if (avail.fallbackNeeded) {
          const regSnap = await getDoc(doc(db, 'phone_registry', tenDigits)).catch(() => null);
          const regUid = regSnap?.exists() ? (regSnap.data() as { uid?: string })?.uid : undefined;
          if (regSnap?.exists() && regUid && regUid !== uid) {
            setPhoneErr(true);
            const msg = 'This mobile number is already connected to another account.';
            setError(msg);
            toast(msg, 'x');
            return;
          }
        }
      }

      const payload: Record<string, unknown> = {
        userId: uid,
        email: auth.currentUser?.email || email.trim(),
        fullName: trimmedName,
        displayFirst: trimmedName.split(' ')[0] || trimmedName,
        phoneNumber: tenDigits ? `+91${tenDigits}` : '',
      };
      if (trimmedGoal) payload.studyGoal = trimmedGoal;
      if (trimmedCity) payload.city = trimmedCity;
      if (trimmedOptional) payload.optionalSubject = trimmedOptional;

      await setDoc(doc(db, 'users', uid), payload, { merge: true });
      if (tenDigits.length === 10) {
        setDoc(
          doc(db, 'phone_registry', tenDigits),
          { uid, phone: `+91${tenDigits}`, updatedAt: Date.now() },
          { merge: true },
        ).catch(() => {});
      }
      if (auth.currentUser) {
        await updateProfile(auth.currentUser, { displayName: trimmedName }).catch(() => {});
      }

      setS(st => ({
        user: {
          ...st.user,
          name: trimmedName,
          first: trimmedName.split(' ')[0] || trimmedName,
          email: auth.currentUser?.email || email.trim() || st.user.email,
        },
        me: {
          ...st.me,
          phone: tenDigits,
          studyGoal: trimmedGoal || st.me.studyGoal,
          city: trimmedCity || st.me.city,
          profileIncomplete: false,
        } as typeof st.me,
        optional: trimmedOptional || st.optional,
      }));

      if (getS().sheet.key === 'account') {
        closeSheet();
      }
      toast('Profile saved', 'check');
      if (!(getS().sheet.on && getS().sheet.key === 'shareIntent')) {
        resumeDeferredShare();
      }
    } catch (err) {
      const msg = toFriendlyError(err, 'Could not save profile. Please try again.');
      setError(msg);
      toast(msg, 'x');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = (): void => {
    dismissKeyboard();
    setS(st => ({
      me: {
        ...st.me,
        profileIncomplete: false,
      } as typeof st.me,
    }));
    clearPendingSharePayload();
    clearPendingShareDestination();
    act('logout');
  };

  return (
    <SheetFrame
      title="Account"
      onClose={handleClose}
      testID="sheet.account"
      scrollProps={{ keyboardShouldPersistTaps: 'handled', keyboardDismissMode: 'on-drag' }}
    >
      <Fld
        label="Full name"
        value={fullName}
        onChangeText={v => {
          setFullName(v);
          if (nameErr) setNameErr(false);
          if (error) setError('');
        }}
        error={nameErr}
        placeholder={live ? 'Your full name' : undefined}
        autoCapitalize="words"
        returnKeyType="next"
        onSubmitEditing={() => {
          if (!isPhoneLocked) phoneRef.current?.focus();
          else cityRef.current?.focus();
        }}
        testID="sheet.account.name"
      />
      <Fld
        {...({ ref: phoneRef } as object)}
        label="Phone"
        value={phone}
        onChangeText={v => {
          setPhone(live ? v.replace(/\D/g, '').slice(0, 10) : v);
          if (otpStep !== 'idle') {
            setOtpStep('idle');
            setOtpCode('');
            setVerificationId('');
            setResendCooldown(0);
          }
          if (phoneErr) setPhoneErr(false);
          if (error) setError('');
        }}
        editable={!isPhoneLocked}
        error={phoneErr}
        placeholder={live ? '10-digit mobile number' : undefined}
        keyboardType="phone-pad"
        returnKeyType="next"
        onSubmitEditing={() => cityRef.current?.focus()}
        testID="sheet.account.phone"
      />
      {isPhoneLocked ? (
        <Txt style={s.phoneNote}>
          Verified &amp; permanently linked to your account for sign-in.
        </Txt>
      ) : isAppleUser ? (
        <Txt style={s.phoneNote}>
          You can also sign in with this phone number, and you cannot change it in the future once saved.
        </Txt>
      ) : live ? (
        <Txt style={s.phoneNote}>
          Once verified, this mobile number is permanently linked for login.
        </Txt>
      ) : null}
      {live && !isAppleUser && !isPhoneLocked && phone.replace(/\D/g, '').length === 10 && otpStep !== 'verified' && !auth.currentUser?.phoneNumber ? (
        otpStep === 'sent' ? (
          <View style={s.otpRow}>
            <Fld
              label="SMS OTP"
              value={otpCode}
              onChangeText={v => {
                setOtpCode(v.replace(/\D/g, '').slice(0, 6));
                if (error) setError('');
              }}
              placeholder="6-digit SMS code"
              keyboardType="number-pad"
              returnKeyType="done"
              textContentType="oneTimeCode"
              autoComplete="sms-otp"
              onSubmitEditing={() => {
                handleVerifyPhoneOtp().catch(() => undefined);
              }}
              testID="sheet.account.otp"
            />
            <Btn
              variant="brand"
              wide
              label={otpBusy ? 'Verifying…' : 'Verify mobile OTP'}
              disabled={otpBusy}
              onPress={() => {
                handleVerifyPhoneOtp().catch(() => undefined);
              }}
              testID="sheet.account.verifyOtp"
            />
            <Btn
              variant="ghost"
              wide
              label={resendCooldown > 0 ? `Resend OTP in ${resendCooldown}s` : 'Resend OTP'}
              disabled={otpBusy || resendCooldown > 0}
              onPress={() => {
                handleSendPhoneOtp(true).catch(() => undefined);
              }}
              style={s.resendBtn}
              testID="sheet.account.resendOtp"
            />
          </View>
        ) : (
          <View style={s.otpBtn}>
            <Btn
              variant="ghost"
              wide
              label={otpBusy ? 'Sending OTP…' : 'Send SMS OTP to verify mobile'}
              disabled={otpBusy}
              onPress={() => {
                handleSendPhoneOtp(false).catch(() => undefined);
              }}
              testID="sheet.account.sendOtp"
            />
          </View>
        )
      ) : null}
      <Fld
        label="Email"
        value={email}
        onChangeText={v => {
          setEmail(v);
          if (error) setError('');
        }}
        editable={!live}
        keyboardType="email-address"
        autoCapitalize="none"
        returnKeyType="next"
        onSubmitEditing={() => cityRef.current?.focus()}
        testID="sheet.account.email"
      />
      <Fld
        {...({ ref: cityRef } as object)}
        label="City"
        value={city}
        onChangeText={v => {
          setCity(v);
          if (error) setError('');
        }}
        placeholder={live ? 'e.g. New Delhi' : undefined}
        autoCapitalize="words"
        returnKeyType="next"
        onSubmitEditing={() => targetRef.current?.focus()}
        testID="sheet.account.city"
      />
      <Fld
        {...({ ref: targetRef } as object)}
        label="Target exam"
        value={targetExam}
        onChangeText={v => {
          setTargetExam(v);
          if (error) setError('');
        }}
        placeholder={live ? 'e.g. UPSC CSE 2027' : undefined}
        returnKeyType="next"
        onSubmitEditing={() => optionalRef.current?.focus()}
        testID="sheet.account.target"
      />
      <Fld
        {...({ ref: optionalRef } as object)}
        label="Optional subject"
        value={optionalSubj}
        onChangeText={v => {
          setOptionalSubj(v);
          if (error) setError('');
        }}
        placeholder={live ? 'e.g. Sociology' : undefined}
        returnKeyType="done"
        onSubmitEditing={() => {
          handleSave().catch(() => undefined);
        }}
        testID="sheet.account.optional"
      />
      {error ? (
        <Txt style={s.err} testID="sheet.account.error">
          {error}
        </Txt>
      ) : null}
      <Btn
        variant="ink"
        wide
        label={busy ? 'Saving…' : 'Save changes'}
        disabled={busy}
        onPress={() => {
          handleSave().catch(() => undefined);
        }}
        testID="sheet.account.save"
      >
        {busy ? (
          <View style={s.spinWrap}>
            <Spin />
          </View>
        ) : null}
      </Btn>
      {live ? (
        <Btn
          variant="line"
          wide
          label="Sign Out"
          disabled={busy}
          onPress={handleSignOut}
          style={s.signOutBtn}
          testID="sheet.account.signout"
        />
      ) : null}
    </SheetFrame>
  );
}

export default AccountSheet;
