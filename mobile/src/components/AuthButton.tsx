import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { font, Txt, useTheme } from '../theme';
import { Icon } from './Icon';

export type AuthButtonStatus = 'idle' | 'loading' | 'success' | 'error';

export interface AuthButtonProps {
  label: string;
  loadingLabel: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  status?: AuthButtonStatus;
  variant?: 'brand' | 'ink' | 'soft' | 'ghost' | 'danger';
  style?: StyleProp<ViewStyle>;
  testID?: string;
  leftIcon?: React.ReactNode;
}

export function useAuthButtonState(loading: boolean) {
  const [reduceMotion, setReduceMotion] = useState(false);
  const [minLoading, setMinLoading] = useState(false);
  const loadingStartRef = useRef<number | null>(null);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then(v => {
        if (mounted) setReduceMotion(Boolean(v));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (loading) {
      loadingStartRef.current = Date.now();
      setMinLoading(true);
      return;
    }
    if (loadingStartRef.current !== null) {
      const elapsed = Date.now() - loadingStartRef.current;
      loadingStartRef.current = null;
      if (elapsed < 300) {
        const t = setTimeout(() => setMinLoading(false), 300 - elapsed);
        return () => clearTimeout(t);
      }
    }
    setMinLoading(false);
  }, [loading]);

  return { isBusy: loading || minLoading, reduceMotion };
}

export function AuthButtonShimmer({ active }: { active: boolean }): React.JSX.Element | null {
  const shimmerAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) {
      shimmerAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(shimmerAnim, {
        toValue: 1,
        duration: 1200,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [active, shimmerAnim]);

  if (!active) return null;
  const shimmerTranslate = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-180, 260],
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.shimmer, { transform: [{ translateX: shimmerTranslate }] }]}
    />
  );
}

export function AuthButtonContent({
  loading,
  label,
  loadingLabel,
  status,
  color = '#FFFFFF',
  textStyle,
  testID,
}: {
  loading: boolean;
  label: string;
  loadingLabel: string;
  status?: AuthButtonStatus;
  color?: string;
  textStyle?: StyleProp<any>;
  testID?: string;
}): React.JSX.Element {
  const { isBusy, reduceMotion } = useAuthButtonState(loading);
  const spinAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!isBusy || reduceMotion) {
      spinAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 900,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [isBusy, reduceMotion, spinAnim]);

  const effectiveStatus: AuthButtonStatus = status ?? (isBusy ? 'loading' : 'idle');
  const displayText =
    effectiveStatus === 'success' ? 'Done' : isBusy ? loadingLabel : label;

  return (
    <Animated.View style={styles.inner}>
      {effectiveStatus === 'success' ? (
        <Icon name="check" size={16} color={color} />
      ) : isBusy ? (
        <Animated.View
          testID={testID ? `${testID}.spinner` : undefined}
          style={[
            styles.spinner,
            {
              borderColor: 'rgba(255,255,255,0.35)',
              borderTopColor: color,
              transform: [
                {
                  rotate: spinAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['0deg', '360deg'],
                  }),
                },
              ],
            },
          ]}
        />
      ) : null}
      <Txt style={textStyle ?? [styles.txt, { color }]}>{displayText}</Txt>
    </Animated.View>
  );
}

export function AuthButton({
  label,
  loadingLabel,
  onPress,
  loading = false,
  disabled = false,
  status,
  variant = 'brand',
  style,
  testID,
  leftIcon,
}: AuthButtonProps): React.JSX.Element {
  const P = useTheme();
  const [reduceMotion, setReduceMotion] = useState(false);
  const [minLoading, setMinLoading] = useState(false);
  const loadingStartRef = useRef<number | null>(null);

  const shimmerAnim = useRef(new Animated.Value(0)).current;
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const labelAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then(v => {
        if (mounted) setReduceMotion(Boolean(v));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const effectiveStatus: AuthButtonStatus = status ?? (loading ? 'loading' : 'idle');
  const isBusy = effectiveStatus === 'loading' || loading || minLoading;

  // Minimum 300ms loading display to prevent flicker
  useEffect(() => {
    if (loading) {
      loadingStartRef.current = Date.now();
      setMinLoading(true);
      return;
    }
    if (loadingStartRef.current !== null) {
      const elapsed = Date.now() - loadingStartRef.current;
      loadingStartRef.current = null;
      if (elapsed < 300) {
        const t = setTimeout(() => setMinLoading(false), 300 - elapsed);
        return () => clearTimeout(t);
      }
    }
    setMinLoading(false);
  }, [loading]);

  // Shimmer loop (~1.2s) while busy
  useEffect(() => {
    if (!isBusy || reduceMotion) {
      shimmerAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(shimmerAnim, {
        toValue: 1,
        duration: 1200,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [isBusy, reduceMotion, shimmerAnim]);

  // Label transition (~180ms)
  useEffect(() => {
    if (reduceMotion) {
      labelAnim.setValue(1);
      return;
    }
    labelAnim.setValue(0);
    Animated.timing(labelAnim, {
      toValue: 1,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [isBusy, effectiveStatus, reduceMotion, labelAnim]);

  // Error shake (~300ms)
  useEffect(() => {
    if (effectiveStatus !== 'error' || reduceMotion) return;
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: -6, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 6, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -4, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 4, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 60, useNativeDriver: true }),
    ]).start();
  }, [effectiveStatus, reduceMotion, shakeAnim]);

  const bg =
    variant === 'brand'
      ? P.brand
      : variant === 'danger'
        ? P.bad
        : variant === 'ink'
          ? P.ink
          : variant === 'soft'
            ? P.paper
            : 'transparent';

  const fg =
    variant === 'brand' || variant === 'danger' || variant === 'ink'
      ? '#FFFFFF'
      : P.ink;

  const isDisabledLook = disabled && !isBusy;
  const displayText =
    effectiveStatus === 'success' ? 'Done' : isBusy ? loadingLabel : label;

  const shimmerTranslate = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-180, 260],
  });

  const labelTranslateY = labelAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [6, 0],
  });

  return (
    <Animated.View style={[{ transform: [{ translateX: shakeAnim }] }, style]}>
      <Pressable
        testID={testID}
        onPress={() => {
          if (isBusy || disabled) return;
          onPress();
        }}
        disabled={isBusy || disabled}
        accessibilityRole="button"
        accessibilityState={{ busy: isBusy, disabled: isDisabledLook }}
        accessibilityLabel={isBusy ? loadingLabel : label}
        style={({ pressed }) => [
          styles.btn,
          {
            backgroundColor: bg,
            opacity: isDisabledLook ? 0.45 : pressed && !isBusy ? 0.9 : 1,
          },
        ]}>
        {isBusy && !reduceMotion ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.shimmer,
              { transform: [{ translateX: shimmerTranslate }] },
            ]}
          />
        ) : null}

        <Animated.View
          style={[
            styles.inner,
            {
              opacity: labelAnim,
              transform: [{ translateY: labelTranslateY }],
            },
          ]}>
          {effectiveStatus === 'success' ? (
            <Icon name="check" size={16} color={fg} />
          ) : isBusy ? (
            <Animated.View
              testID={testID ? `${testID}.spinner` : undefined}
              style={[
                styles.spinner,
                {
                  borderColor: 'rgba(255,255,255,0.35)',
                  borderTopColor: fg,
                  transform: [
                    {
                      rotate: shimmerAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0deg', '360deg'],
                      }),
                    },
                  ],
                },
              ]}
            />
          ) : (
            leftIcon ?? null
          )}
          <Txt style={[styles.txt, { color: fg }]}>{displayText}</Txt>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  btn: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    overflow: 'hidden',
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  txt: {
    ...font('sans', 700),
    fontSize: 15,
    lineHeight: 20,
  },
  shimmer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 90,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  spinner: {
    width: 15,
    height: 15,
    borderRadius: 7.5,
    borderWidth: 2,
  },
});

export default AuthButton;
