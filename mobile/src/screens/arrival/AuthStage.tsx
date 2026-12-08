// Source: PrepAssist.html L4940-L5015 (#s-auth static markup)
// Source: PrepAssist.html L5919-L5927 (authTab)
// Source: PrepAssist.html L5955-L5968 (submitAuth)
// Source: PrepAssist.html L5931-L5938 (startCountdown)
// Source: PrepAssist.html L5949-L5954 (pwStrength)
// Source: PrepAssist.html L880-L1210 (the AUTH v4…v18 rules; ported from the computed result)
// The sign-in / create-account stage ("the pledge"). Two layouts on one stage, switched by
// #s-auth.up (S.authMode). Values from reference/android stage-auth-signin and stage-auth-signup.
//
// Not rendered, as in the HTML:
//   #pwS (password strength): `#s-auth #pwS{display:none!important}` (L1146). pwStrength() only writes
//     into the hidden meter, so it is not ported.
//   startCountdown / passTilt: their elements (#cdD…, #passStage) are not in the final markup.
//   `.alt2 > span` ("or continue with") is display:none (L1166).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView, type KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';
import type { KeyboardEvent, ReturnKeyTypeOptions, TextInputInstance } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { act } from '../../actions';
import { Field, Logo, PenCTA, Icon } from '../../components';
import { easeVar } from '../../shell/anim';
import { dismissKeyboard } from '../../shell/keyboard';
import { getS, setS, useStore } from '../../store';
import type { AuthFieldId } from '../../store/slices/arrival';
import { font, palettes, useInsets } from '../../theme';
import { Txt } from '../../theme/Txt';
import { AuthBg } from './AuthBg';
import {
  checkSignupIdentifierAvailability,
  detectIdentifierType,
  isValidIndianMobile,
  resendLoginOtp,
  resetPhoneLogin,
} from './flow';
import { Ul } from './Ul';

const C = palettes.free;
/** #s-auth .letter colour (inputs inherit it) */
const LETTER_INK = 'rgb(42, 39, 34)';
const H_INK = '#14161C';
const GOLD = '#B86E00';
const LABEL_GREY = '#8A909B';

const AnimatedPath = Animated.createAnimatedComponent(Path);

// ---------------------------------------------------------------- animations

/** @keyframes penW2 (L1031): .9s ease-in-out, restarted by submitAuth's .signing. */
const EASE_IN_OUT = Easing.bezier(0.42, 0, 0.58, 1);
function usePenWiggle(n: number) {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const r = useSharedValue(0);
  useEffect(() => {
    if (!n) return;
    const seg = (v: number) => withTiming(v, { duration: 225, easing: EASE_IN_OUT });
    x.value = 0;
    y.value = 0;
    r.value = 0;
    x.value = withSequence(seg(-4), seg(6), seg(-2), seg(0));
    y.value = withSequence(seg(-3), seg(1), seg(-2), seg(0));
    r.value = withSequence(seg(-1.5), seg(0.8), seg(-1), seg(0));
  }, [n, x, y, r]);
  return useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { rotate: `${r.value}deg` }],
  }));
}

/** #s-auth .au-form.on{animation:formIn .45s var(--ease)} (L439-L440): from opacity 0, translateY 8px. */
function FormIn({ children, style }: { children: React.ReactNode; style?: object }): React.JSX.Element {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(1, { duration: 450, easing: easeVar });
  }, [p]);
  const a = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: 8 * (1 - p.value) }] }));
  return <Animated.View style={[style, a]}>{children}</Animated.View>;
}

/** .pl-days i: 6 px dot with static soft halo ring. */
function LiveDot(): React.JSX.Element {
  return (
    <View style={styles.dot}>
      <View style={styles.dotHalo} />
      <View style={styles.dotCore} />
    </View>
  );
}

/** .und path: stroke-dasharray 1 (pathLength 1), dashoffset 1 -> 0, `sign .9s .6s cubic-bezier(.5,.1,.3,1) forwards` (L1039). */
const UND_LEN = 195.123; // length of the path in its viewBox units
function SignedUnderline(): React.JSX.Element {
  const off = useSharedValue(UND_LEN);
  useEffect(() => {
    off.value = withDelay(600, withTiming(0, { duration: 900, easing: Easing.bezier(0.5, 0.1, 0.3, 1) }));
  }, [off]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: off.value }));
  return (
    <Svg style={styles.undSvg} viewBox="0 0 200 14" preserveAspectRatio="none">
      <AnimatedPath
        d="M3 9 C 40 3, 90 3, 130 7 S 185 11, 197 5"
        fill="none"
        stroke="#F5A01F"
        strokeWidth={3}
        strokeLinecap="round"
        strokeDasharray={[UND_LEN, UND_LEN]}
        animatedProps={props}
      />
    </Svg>
  );
}

// ---------------------------------------------------------------- pieces

function GoogleMark({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <Path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </Svg>
  );
}

function AppleMark({ color = '#FFFFFF', size = 18 }: { color?: string; size?: number }): React.JSX.Element {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.7-1-2.7-4.1zM13.9 5c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.3 2-1.1 3.1 1.1.1 2.3-.6 3-1.5z" />
    </Svg>
  );
}

/** .pl-foot (L5010-L5013): App Store 4.8 / HIG compliant (Apple >=140x48pt + Google 48x48 icon-only on iOS). */
function Foot({ up, sab, busy }: { up: boolean; sab: number; busy: boolean }): React.JSX.Element {
  const isIos = Platform.OS === 'ios';
  const appleLabel = up ? 'Sign up with Apple' : 'Sign in with Apple';
  const handleSocial = (provider: 'Apple' | 'Google') => {
    if (busy) return;
    dismissKeyboard();
    act(`social:${provider}`);
  };
  const handleLegal = (docType: 'terms' | 'privacy') => {
    dismissKeyboard();
    act(`push:legal:${docType}`);
  };
  return (
    <View style={[up ? styles.footUp : styles.foot, up && { paddingBottom: 18 + sab }]}>
      <View style={[styles.alt2, up && styles.alt2Up]}>
        {isIos ? (
          <>
            <Pressable
              onPress={() => handleSocial('Apple')}
              disabled={busy}
              style={[styles.socBtn, styles.socApple, busy && styles.btnDisabled]}
              accessibilityRole="button"
              accessibilityLabel={appleLabel}
              accessibilityState={{ disabled: busy }}
              testID="auth.social.apple">
              <AppleMark color="#FFFFFF" size={18} />
              <Txt style={styles.socAppleT} numberOfLines={1}>
                {appleLabel}
              </Txt>
            </Pressable>
            <Pressable
              onPress={() => handleSocial('Google')}
              disabled={busy}
              style={[styles.socBtn, styles.socGoogleIos, busy && styles.btnDisabled]}
              accessibilityRole="button"
              accessibilityLabel="Continue with Google"
              accessibilityState={{ disabled: busy }}
              testID="auth.social.google">
              <GoogleMark size={20} />
            </Pressable>
          </>
        ) : (
          <Pressable
            onPress={() => handleSocial('Google')}
            disabled={busy}
            style={[styles.socBtn, styles.socGoogle, busy && styles.btnDisabled]}
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            accessibilityState={{ disabled: busy }}
            testID="auth.social.google">
            <GoogleMark size={16} />
            <Txt style={styles.socGoogleT} numberOfLines={1}>
              Continue with Google
            </Txt>
          </Pressable>
        )}
      </View>
      <Txt style={[styles.fine, up && styles.fineUp]}>
        By continuing you agree to PrepAssist’s{' '}
        <Txt style={styles.fineA} onPress={() => handleLegal('terms')}>
          Terms
        </Txt>{' '}
        &amp;{' '}
        <Txt style={styles.fineA} onPress={() => handleLegal('privacy')}>
          Privacy Policy
        </Txt>
        .
      </Txt>
    </View>
  );
}

/** One `.fl` of the letter (#s-auth .letter .fl, L993-L996; Field header). */
function AuthField({
  id,
  label,
  secure,
  up,
  prefix,
  placeholder,
  inputRef,
  keyboardType,
  returnKeyType,
  textContentType,
  autoComplete,
  onSubmitEditing,
  onFocus,
  onBlur,
}: {
  id: AuthFieldId;
  label: string;
  secure?: boolean;
  up: boolean;
  prefix?: string;
  placeholder?: string;
  inputRef?: React.Ref<TextInputInstance>;
  keyboardType?: 'email-address' | 'phone-pad' | 'number-pad';
  returnKeyType?: ReturnKeyTypeOptions;
  textContentType?: 'oneTimeCode' | 'emailAddress' | 'password' | 'newPassword' | 'name' | 'telephoneNumber' | 'none';
  autoComplete?: 'sms-otp' | 'one-time-code' | 'email' | 'password' | 'name' | 'tel' | 'off';
  onSubmitEditing?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
}): React.JSX.Element {
  const value = useStore(s => s.authF[id]);
  const err = useStore(s => s.authErr.includes(id));
  const sanitize = (raw: string): string => {
    if (id === 'upPhone') return raw.replace(/\D/g, '').slice(0, 10);
    if (id === 'inOtp') return raw.replace(/\D/g, '').slice(0, 6);
    return raw;
  };
  return (
    <Field
      // Field spreads its other props onto the TextInput; in React 19 `ref` is such a prop.
      {...(inputRef ? ({ ref: inputRef } as object) : null)}
      label={label}
      value={value}
      onChangeText={v => {
        const nextVal = sanitize(v);
        setS(s => ({
          authF: { ...s.authF, [id]: nextVal },
          authErr: s.authErr.includes(id) ? s.authErr.filter(e => e !== id) : s.authErr,
          ...(id === 'inEmail' && s.loginPhoneStep === 'otp'
            ? { loginPhoneStep: 'input' as const, loginVerificationId: '' }
            : null),
        }));
        if (id === 'upPhone' && nextVal.length === 10 && isValidIndianMobile(nextVal)) {
          checkSignupIdentifierAvailability('upPhone', nextVal).catch(() => {});
        }
      }}
      onFocus={onFocus}
      onBlur={onBlur}
      error={err}
      secureTextEntry={secure}
      prefix={prefix}
      placeholder={placeholder}
      keyboardType={keyboardType}
      returnKeyType={returnKeyType}
      textContentType={textContentType}
      autoComplete={autoComplete}
      onSubmitEditing={onSubmitEditing}
      maxLength={id === 'upPhone' ? 10 : id === 'inOtp' ? 6 : undefined}
      autoCapitalize={keyboardType === 'email-address' || id === 'inEmail' || secure ? 'none' : undefined}
      radius={14}
      focusColor="#1B8AD3"
      focusRingWidth={3}
      errorBorder={false}
      focusOverError
      style={up ? styles.flUp : styles.flIn}
      inputStyle={up ? styles.inputUp : styles.inputIn}
      testID={`auth.${id}`}
    />
  );
}

// ---------------------------------------------------------------- stage

function AuthStage(): React.JSX.Element {
  const { sat, sab } = useInsets();
  const mode = useStore(s => s.authMode);
  const up = mode === 'up';
  // a stage that becomes display:block again restarts its CSS animations (formIn, the underline)
  const shown = useStore(s => (s.stage === 'auth' ? s.stageShown : -1));
  const formIn = useStore(s => s.authFormIn);
  const signing = useStore(s => s.authSigning);
  const authBusy = useStore(s => s.authBusy);
  const smsResendN = useStore(s => s.smsResendN);
  const inEmailVal = useStore(s => s.authF.inEmail);
  const loginPhoneStep = useStore(s => s.loginPhoneStep);
  const isPhoneLogin = detectIdentifierType(inEmailVal) === 'phone';
  const nameRef = useRef<TextInputInstance>(null);
  const inPwRef = useRef<TextInputInstance>(null);
  const upPhoneRef = useRef<TextInputInstance>(null);
  const upEmailRef = useRef<TextInputInstance>(null);
  const upPwRef = useRef<TextInputInstance>(null);
  const upPw2Ref = useRef<TextInputInstance>(null);
  const inScrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const upScrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const letterY = useRef(0);
  const upFormY = useRef(0);
  const upFieldY = useRef<Partial<Record<AuthFieldId, number>>>({});
  const focusedUpId = useRef<AuthFieldId | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kbH = useSharedValue(0);
  const kbSpacerStyle = useAnimatedStyle(() => ({ height: kbH.value }));
  const wiggle = usePenWiggle(signing);
  const [segW, setSegW] = useState(0);
  const pillP = useSharedValue(up ? 1 : 0);
  useEffect(() => {
    pillP.value = withTiming(up ? 1 : 0, { duration: 220, easing: easeVar });
  }, [up, pillP]);
  const segPillStyle = useAnimatedStyle(() => {
    const travel = segW > 8 ? (segW - 8) / 2 : 0;
    return {
      transform: [{ translateX: pillP.value * travel }],
    };
  });

  const scrollInToCard = useCallback(() => {
    const targetY = Math.max(0, letterY.current - sat - 12);
    inScrollRef.current?.scrollTo({ y: targetY, animated: true });
  }, [sat]);

  const scrollUpToField = useCallback(
    (id: AuthFieldId | null) => {
      if (!id) return;
      const fy = upFieldY.current[id];
      if (fy == null) return;
      const targetY = Math.max(0, upFormY.current + fy - sat - 28);
      upScrollRef.current?.scrollTo({ y: targetY, animated: true });
    },
    [sat],
  );

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e: KeyboardEvent) => {
      const h = e.endCoordinates.height;
      kbH.value = h;
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = setTimeout(() => {
        if (getS().authMode === 'up') {
          scrollUpToField(focusedUpId.current);
        } else {
          scrollInToCard();
        }
      }, 100);
    });
    const hideSub = Keyboard.addListener(hideEvent, (e: KeyboardEvent) => {
      const dur = Platform.OS === 'ios' ? Math.max(200, e.duration || 240) : 240;
      kbH.value = withTiming(0, { duration: dur, easing: Easing.out(Easing.cubic) });
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      if (getS().authMode !== 'up') {
        inScrollRef.current?.scrollTo({ y: 0, animated: true });
      }
      focusedUpId.current = null;
    });
    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, [kbH, scrollInToCard, scrollUpToField]);

  // Reset keyboard spacer when switching between Sign in and Create account
  useEffect(() => {
    if (!up) focusedUpId.current = null;
  }, [up]);

  const switchTab = useCallback((next: 'in' | 'up') => {
    dismissKeyboard();
    act(`authTab:${next}`);
  }, []);

  const handleSignInPress = useCallback(() => {
    if (authBusy) return;
    dismissKeyboard();
    act('signin');
  }, [authBusy]);

  const handleSignUpPress = useCallback(() => {
    if (authBusy) return;
    dismissKeyboard();
    act('signup');
  }, [authBusy]);

  const onUpFocus = useCallback(
    (id: AuthFieldId) => {
      focusedUpId.current = id;
      if (kbH.value > 0) scrollUpToField(id);
    },
    [kbH, scrollUpToField],
  );

  const onInFocus = useCallback(() => {
    if (kbH.value > 0) scrollInToCard();
  }, [kbH, scrollInToCard]);

  const inLabel = authBusy
    ? isPhoneLogin
      ? loginPhoneStep === 'otp'
        ? 'Verifying OTP…'
        : 'Sending OTP…'
      : 'Signing in…'
    : isPhoneLogin
      ? loginPhoneStep === 'otp'
        ? 'Verify & Sign in'
        : 'Continue with OTP'
      : 'Sign in';

  const inBody = (
    <KeyboardAwareScrollView
      bottomOffset={24}
      ref={inScrollRef}
      style={styles.fill}
      contentContainerStyle={[styles.wrap, { paddingTop: sat + 10, paddingBottom: sab + 12 }]}
      showsVerticalScrollIndicator={false}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled">
      <View style={styles.dismissWrap}>
        <View style={styles.halo} />
        <View style={styles.top}>
          <View style={styles.logo}>
            <Logo size={44} />
          </View>
          <View style={styles.name}>
            <Txt style={styles.nameT}>PrepAssist</Txt>
            <Txt style={styles.nameS}>Civil Services · 2027</Txt>
          </View>
        </View>
        <View style={styles.h1}>
          <Txt style={styles.h1T}>Every officer</Txt>
          <View style={styles.h1Row}>
            <Txt style={styles.h1T}>once </Txt>
            <View style={styles.und}>
              <Txt style={[styles.h1T, styles.h1Em]}>signed in.</Txt>
              <SignedUnderline key={shown} />
            </View>
          </View>
        </View>
        <View style={styles.days}>
          <LiveDot />
          <Txt style={styles.daysT}>Your preparation, one desk</Txt>
        </View>
        <View
          style={styles.letter}
          onLayout={e => {
            letterY.current = e.nativeEvent.layout.y;
          }}>
          <Txt style={styles.ltK}>Aspirant’s register · CSE 2027</Txt>
          <Txt style={[styles.ltT, styles.ltTIn]}>Welcome back</Txt>
          <View
            style={styles.seg}
            onLayout={e => {
              setSegW(e.nativeEvent.layout.width);
            }}>
            <Animated.View style={[styles.segPill, segPillStyle]} />
            <Pressable onPress={() => switchTab('in')} style={styles.segB} testID="auth.tab.in">
              <Txt style={[styles.segT, !up && styles.segOn]}>Sign in</Txt>
            </Pressable>
            <Pressable onPress={() => switchTab('up')} style={styles.segB} testID="auth.tab.up">
              <Txt style={[styles.segT, up && styles.segOn]}>Create account</Txt>
            </Pressable>
          </View>
          <FormIn key={`${shown}.${formIn}`} style={styles.formIn}>
            <AuthField
              id="inEmail"
              label="Email or Mobile"
              up={false}
              keyboardType="email-address"
              returnKeyType={isPhoneLogin ? 'done' : 'next'}
              textContentType="emailAddress"
              autoComplete="email"
              onSubmitEditing={() => {
                if (isPhoneLogin) {
                  handleSignInPress();
                } else {
                  inPwRef.current?.focus();
                }
              }}
              onFocus={onInFocus}
            />
            {isPhoneLogin ? (
              loginPhoneStep === 'otp' ? (
                <>
                  <AuthField
                    id="inOtp"
                    label="SMS OTP"
                    up={false}
                    keyboardType="number-pad"
                    returnKeyType="done"
                    textContentType="oneTimeCode"
                    autoComplete="sms-otp"
                    onSubmitEditing={handleSignInPress}
                    onFocus={onInFocus}
                  />
                  <View style={styles.flRowSplit}>
                    <Ul
                      label="Change number"
                      textStyle={styles.fg}
                      onPress={() => {
                        dismissKeyboard();
                        resetPhoneLogin();
                      }}
                      testID="auth.phoneReset"
                    />
                    <Ul
                      label={smsResendN > 0 ? `Resend in ${smsResendN}s` : 'Resend OTP'}
                      textStyle={smsResendN > 0 ? styles.fgOff : styles.fg}
                      noLine={smsResendN > 0}
                      disabled={smsResendN > 0 || authBusy}
                      onPress={() => {
                        dismissKeyboard();
                        resendLoginOtp().catch(() => {});
                      }}
                      testID="auth.phoneResend"
                    />
                  </View>
                </>
              ) : (
                <View style={styles.flRow}>
                  <Txt style={styles.phoneHint}>Verified via Trusted Device or SMS OTP</Txt>
                </View>
              )
            ) : (
              <>
                <AuthField
                  id="inPw"
                  label="Password"
                  secure
                  up={false}
                  inputRef={inPwRef}
                  returnKeyType="done"
                  textContentType="password"
                  autoComplete="password"
                  onSubmitEditing={handleSignInPress}
                  onFocus={onInFocus}
                />
                <View style={styles.flRow}>
                  <Ul
                    label="Forgot password?"
                    textStyle={styles.fg}
                    onPress={() => {
                      dismissKeyboard();
                      act('forgot');
                    }}
                    testID="auth.forgot"
                  />
                </View>
              </>
            )}
          </FormIn>
        </View>
        <Animated.View style={[styles.penRow, wiggle, authBusy && styles.ctaBusy]} pointerEvents={authBusy ? 'none' : 'auto'}>
          <PenCTA
            label={inLabel}
            onPress={authBusy ? undefined : handleSignInPress}
            accessibilityLabel={inLabel}
            testID="auth.signin"
          />
          {authBusy ? (
            <View style={styles.ctaSpin} pointerEvents="none">
              <Txt style={styles.ctaSpinT}>…</Txt>
            </View>
          ) : null}
        </Animated.View>
        <Foot up={false} sab={sab} busy={authBusy} />
        <Animated.View style={kbSpacerStyle} />
      </View>
    </KeyboardAwareScrollView>
  );

  const upBody = (
    <KeyboardAwareScrollView
      bottomOffset={24}
      ref={upScrollRef}
      style={styles.fill}
      contentContainerStyle={[styles.wrapUp, { paddingTop: sat + 4 }]}
      showsVerticalScrollIndicator={false}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled">
      <View style={styles.dismissWrap}>
        <View style={styles.letterUp}>
          <View style={styles.upBar}>
            <Pressable
              onPress={() => switchTab('in')}
              style={styles.upBack}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Back to sign in"
              testID="auth.back">
              <Icon name="back" color={C.ink} />
            </Pressable>
            <View style={styles.upHero}>
              <View style={styles.upLogo}>
                <Logo size={36} />
              </View>
              <Txt style={styles.upB}>PrepAssist</Txt>
              <Txt style={styles.upSmall}>Civil Services · 2027</Txt>
            </View>
          </View>
          <Txt style={[styles.ltK, styles.ltKUp]}>Aspirant’s register · CSE 2027</Txt>
          <Txt style={[styles.ltT, styles.ltTUp]}>Create your account</Txt>
          <View
            onLayout={e => {
              upFormY.current = e.nativeEvent.layout.y;
            }}>
            <FormIn key={`${shown}.${formIn}`} style={styles.formUp}>
              <View
                onLayout={e => {
                  upFieldY.current.upName = e.nativeEvent.layout.y;
                }}>
                <AuthField
                  id="upName"
                  label="Full name"
                  up
                  inputRef={nameRef}
                  returnKeyType="next"
                  textContentType="name"
                  autoComplete="name"
                  onSubmitEditing={() => upPhoneRef.current?.focus()}
                  onFocus={() => onUpFocus('upName')}
                />
              </View>
              <View
                onLayout={e => {
                  upFieldY.current.upPhone = e.nativeEvent.layout.y;
                }}>
                <AuthField
                  id="upPhone"
                  label="Phone number"
                  prefix="+91"
                  placeholder="Phone number"
                  up
                  inputRef={upPhoneRef}
                  keyboardType="phone-pad"
                  returnKeyType="next"
                  textContentType="telephoneNumber"
                  autoComplete="tel"
                  onSubmitEditing={() => upEmailRef.current?.focus()}
                  onFocus={() => onUpFocus('upPhone')}
                  onBlur={() => {
                    checkSignupIdentifierAvailability('upPhone').catch(() => {});
                  }}
                />
              </View>
              <View
                onLayout={e => {
                  upFieldY.current.upEmail = e.nativeEvent.layout.y;
                }}>
                <AuthField
                  id="upEmail"
                  label="Email"
                  up
                  inputRef={upEmailRef}
                  keyboardType="email-address"
                  returnKeyType="next"
                  textContentType="emailAddress"
                  autoComplete="email"
                  onSubmitEditing={() => upPwRef.current?.focus()}
                  onFocus={() => onUpFocus('upEmail')}
                  onBlur={() => {
                    checkSignupIdentifierAvailability('upEmail').catch(() => {});
                  }}
                />
              </View>
              <View
                onLayout={e => {
                  upFieldY.current.upPw = e.nativeEvent.layout.y;
                }}>
                <AuthField
                  id="upPw"
                  label="Password"
                  secure
                  up
                  inputRef={upPwRef}
                  returnKeyType="next"
                  textContentType="newPassword"
                  onSubmitEditing={() => upPw2Ref.current?.focus()}
                  onFocus={() => onUpFocus('upPw')}
                />
              </View>
              <View
                onLayout={e => {
                  upFieldY.current.upPw2 = e.nativeEvent.layout.y;
                }}>
                <AuthField
                  id="upPw2"
                  label="Confirm password"
                  secure
                  up
                  inputRef={upPw2Ref}
                  returnKeyType="done"
                  textContentType="newPassword"
                  onSubmitEditing={handleSignUpPress}
                  onFocus={() => onUpFocus('upPw2')}
                />
              </View>
              <View style={styles.upAlt}>
                <Txt style={styles.upAltT}>Already registered? </Txt>
                <Ul label="Sign in" textStyle={styles.upAltA} onPress={() => switchTab('in')} testID="auth.upAlt" />
              </View>
              <Animated.View style={[styles.btnUp, wiggle, authBusy && styles.ctaBusy]} pointerEvents={authBusy ? 'none' : 'auto'}>
                <PenCTA
                  label={authBusy ? 'Creating account…' : 'Create account'}
                  onPress={authBusy ? undefined : handleSignUpPress}
                  accessibilityLabel={authBusy ? 'Creating account' : 'Create account'}
                  testID="auth.signup"
                />
                {authBusy ? (
                  <View style={styles.ctaSpin} pointerEvents="none">
                    <Txt style={styles.ctaSpinT}>…</Txt>
                  </View>
                ) : null}
              </Animated.View>
            </FormIn>
          </View>
        </View>
        <Foot up sab={sab} busy={authBusy} />
        <Animated.View style={kbSpacerStyle} />
      </View>
    </KeyboardAwareScrollView>
  );

  return (
    <View style={[styles.stage, up && styles.stageUp]} testID="auth">
      {up ? null : <AuthBg />}
      {up ? upBody : inBody}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  dismissWrap: { flexGrow: 1 },
  ctaBusy: { opacity: 0.72 },
  ctaSpin: {
    position: 'absolute',
    left: 20,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  ctaSpinT: { color: '#FFFFFF', fontSize: 13 },
  btnDisabled: { opacity: 0.6 },
  fgOff: { ...font('sans', 600), fontSize: 12.5, lineHeight: 18.125, color: C.faint },
  // #s-auth background (computed rgb(244,247,251)); #s-auth.up{background:#fff!important} (L1121)
  stage: { flex: 1, backgroundColor: '#F4F7FB', overflow: 'hidden' },
  stageUp: { backgroundColor: '#fff' },
  // .pl-wrap: column, padding 10 22 12 (sat / sab added by the CSS: zero in the reference)
  wrap: { flexGrow: 1, paddingTop: 10, paddingHorizontal: 22, paddingBottom: 12 },
  // #s-auth.up .pl-wrap: padding 4 22 0, overflow-y auto
  wrapUp: { flexGrow: 1, paddingTop: 4, paddingHorizontal: 22 },
  // .pl-halo{height:0;flex:none;margin-top:auto}
  halo: { height: 0, flexShrink: 0, marginTop: 'auto' },
  // .pl-top: column, centred, gap 12
  top: { alignItems: 'center', gap: 12 },
  // .pl-logo: 72, radius 22, white, three shadows
  logo: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow:
      '0px 0px 0px 8px rgba(255, 255, 255, 0.55), 0px 0px 0px 9px rgba(27, 138, 211, 0.1), 0px 18px 36px -14px rgba(27, 138, 211, 0.55)',
  },
  name: { alignItems: 'center' },
  // .pl-name: Inter Tight 800 22px / 22px, -0.66px
  nameT: { ...font('serif', 800), fontSize: 22, lineHeight: 22, letterSpacing: -0.66, color: C.ink, textAlign: 'center' },
  // .pl-name small: block, margin-top 6, Inter 600 10.5px / 10.5px, 3.15px, uppercase, #B86E00
  nameS: {
    ...font('sans', 600),
    fontSize: 10.5,
    lineHeight: 10.5,
    letterSpacing: 3.15,
    textTransform: 'uppercase',
    color: GOLD,
    marginTop: 6,
    textAlign: 'center',
  },
  // h1.pl-h: margin 22 0 4, EB Garamond 500 34px / 36.72px, -0.34px, #14161C, centred
  h1: { marginTop: 22, marginBottom: 4, alignItems: 'center' },
  h1Row: { flexDirection: 'row' },
  h1T: { ...font('book', 500), fontSize: 34, lineHeight: 36.72, letterSpacing: -0.34, color: H_INK, textAlign: 'center' },
  // em.und: italic, --brand (#1B8AD3)
  h1Em: { ...font('book', 500, true), color: '#1B8AD3' },
  und: { position: 'relative' },
  // .und svg: absolute, left 0 right 0, bottom -6px, height 12px
  undSvg: { position: 'absolute', left: 0, right: 0, bottom: -6, height: 12 },
  // .pl-days: margin 12 0 auto, row centred, gap 8, Inter 700 12.5px / 18.125px, 2.5px, uppercase, #8A909B
  days: { marginTop: 12, marginBottom: 'auto', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  daysT: {
    ...font('sans', 700),
    fontSize: 12.5,
    lineHeight: 18.125,
    letterSpacing: 2.5,
    textTransform: 'uppercase',
    color: LABEL_GREY,
  },
  dot: { width: 6, height: 6 },
  dotCore: { ...StyleSheet.absoluteFill, borderRadius: 3, backgroundColor: '#F5A01F' },
  dotHalo: { position: 'absolute', top: -3, left: -3, right: -3, bottom: -3, borderRadius: 6, backgroundColor: 'rgba(245, 160, 31, 0.25)' },
  // .letter: margin-top 26, white, radius 20, padding 20 18 18, two shadows, colour rgb(42,39,34)
  letter: {
    flexShrink: 0,
    marginTop: 26,
    backgroundColor: '#fff',
    borderRadius: 20,
    paddingTop: 20,
    paddingHorizontal: 18,
    paddingBottom: 18,
    boxShadow: '0px 0px 0px 1px rgba(20, 30, 50, 0.06), 0px 24px 48px -24px rgba(20, 40, 80, 0.28)',
  },
  // #s-auth.up .letter: flex 1 0 auto, no box, padding 6 0 0
  letterUp: { flexGrow: 1, flexShrink: 0, paddingTop: 6 },
  // .lt-k: Inter 700 9.5px / 13.775px, 2.09px, uppercase, #8A909B, padding-right 60, margin-bottom 4
  ltK: {
    ...font('sans', 700),
    fontSize: 9.5,
    lineHeight: 13.775,
    letterSpacing: 2.09,
    textTransform: 'uppercase',
    color: LABEL_GREY,
    paddingRight: 60,
    marginBottom: 4,
  },
  // #s-auth.up .lt-k: margin 12 0 6, text-align left
  ltKUp: { marginTop: 12, marginBottom: 6, textAlign: 'left' },
  // .lt-t: Inter Tight 800 28px / 40.6px, -0.84px, #14161C
  ltT: { ...font('serif', 800), fontSize: 28, lineHeight: 40.6, letterSpacing: -0.84, color: H_INK },
  ltTIn: { marginTop: 2 },
  ltTUp: { marginTop: 4 },
  // .seg.seg3: grid 2 x 162, padding 4, radius 14, #F1F3F7, margin 14 0
  seg: { flexDirection: 'row', padding: 4, borderRadius: 14, backgroundColor: '#F1F3F7', marginVertical: 14 },
  // .seg-pill: absolute, top/left/bottom 4, width 50 % - 4, radius 10, white, shadow
  segPill: {
    position: 'absolute',
    top: 4,
    left: 4,
    bottom: 4,
    width: '50%',
    marginRight: 4,
    borderRadius: 10,
    backgroundColor: '#fff',
    boxShadow: '0px 2px 8px -2px rgba(20, 30, 50, 0.18)',
  },
  segB: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' },
  // .seg button: Inter 600 14.5px / 21.025px, --muted; .on --ink
  segT: { ...font('sans', 600), fontSize: 14.5, lineHeight: 21.025, color: C.muted, textAlign: 'center' },
  segOn: { color: C.ink },
  formIn: { flexShrink: 0 },
  // #s-auth.up #fUp: flex 1 0 auto, padding-top 10
  formUp: { flexGrow: 1, flexShrink: 0, paddingTop: 10 },
  // #s-auth .letter .fl{margin-bottom:10px}; #s-auth.up .letter .fl{margin-bottom:12px}
  flIn: { marginBottom: 10 },
  flUp: { marginBottom: 12 },
  // input: colour of .letter; padding-top 20 (sign in) / 18 (sign up), height 54
  inputIn: { color: LETTER_INK, paddingTop: 20 },
  inputUp: { color: LETTER_INK, paddingTop: 18 },
  // .fl-row: flex-end, margin-bottom 4
  flRow: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 4 },
  flRowSplit: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  phoneHint: { ...font('sans', 500), fontSize: 11.5, lineHeight: 16, color: C.muted },
  // a.ul.fg: Inter 600 12.5px / 18.125px, --ink-2
  fg: { ...font('sans', 600), fontSize: 12.5, lineHeight: 18.125, color: C.ink2 },
  // .pen-row{margin-top:18px}
  penRow: { marginTop: 18 },
  // .pl-foot: padding-top 12, centred, --muted
  foot: { paddingTop: 12 },
  // #s-auth.up .pl-foot: padding 16 0 18
  footUp: { paddingTop: 16, paddingBottom: 18 },
  // .alt2: row centred, gap 10
  alt2: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10 },
  alt2Up: { gap: 10 },
  socBtn: {
    height: 44,
    minHeight: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  socGoogle: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E3E7ED',
    minWidth: 200,
  },
  socGoogleIos: {
    width: 48,
    height: 48,
    minHeight: 48,
    paddingHorizontal: 0,
    gap: 0,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E3E7ED',
  },
  socApple: {
    flex: 1,
    height: 48,
    minHeight: 48,
    minWidth: 140,
    paddingHorizontal: 16,
    backgroundColor: '#000000',
  },
  socGoogleT: { ...font('sans', 600), fontSize: 13.5, lineHeight: 18, color: C.ink },
  socAppleT: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2, color: '#FFFFFF' },
  // .au-fine: margin-top 8 (14 and opacity .8 in .up), Inter 400 10.5px / 15.75px, centred, --muted
  fine: { marginTop: 8, fontSize: 10.5, lineHeight: 15.75, color: C.muted, textAlign: 'center' },
  fineUp: { marginTop: 14, opacity: 0.8 },
  fineA: { color: C.ink2, textDecorationLine: 'underline' },
  // .up-bar: row centred, align flex-start, padding 6 0 14
  upBar: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start', paddingTop: 6, paddingBottom: 14 },
  // .up-back: absolute left 0 top 6, 38 x 38, radius 12, 1px #E3E7ED
  upBack: {
    position: 'absolute',
    left: 0,
    top: 6,
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E3E7ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  upHero: { alignItems: 'center' },
  // .up-logo: 60, radius 19, white, shadows
  upLogo: {
    width: 60,
    height: 60,
    borderRadius: 19,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 0px 0px 6px #F1F6FC, 0px 14px 28px -12px rgba(27, 138, 211, 0.55)',
  },
  // .up-hero b: Inter Tight 800 20px / 29px, -0.6px, margin-top 12
  upB: { ...font('serif', 800), fontSize: 20, lineHeight: 29, letterSpacing: -0.6, marginTop: 12, color: LETTER_INK, textAlign: 'center' },
  // .up-hero small: Inter 700 9.5px / 13.775px, 2.66px, uppercase, #B86E00, margin-top 3
  upSmall: {
    ...font('sans', 700),
    fontSize: 9.5,
    lineHeight: 13.775,
    letterSpacing: 2.66,
    textTransform: 'uppercase',
    color: GOLD,
    marginTop: 3,
    textAlign: 'center',
  },
  // .up-alt: margin 6 0 22, centred, 12.5px / 18.125px --muted; a: 600 --ink-2, underline offset 4
  upAlt: { flexDirection: 'row', justifyContent: 'center', marginTop: 6, marginBottom: 22 },
  upAltT: { fontSize: 12.5, lineHeight: 18.125, color: C.muted },
  upAltA: { ...font('sans', 600), fontSize: 12.5, lineHeight: 18.125, color: C.ink2 },
  // #s-auth.up #btnUp{margin-top:auto}
  btnUp: { marginTop: 'auto' },
});

export default AuthStage;
