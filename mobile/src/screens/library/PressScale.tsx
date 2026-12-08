// Source: PrepAssist.html L9453-L9453 (.x4-card:active{transform:scale(.985)} with transition transform .15s)
// A pressable whose :active state is a scale, with the element's transform transition. Used by the
// library cards that have an `:active{transform:scale(…)}` rule.
import React from 'react';
import { Pressable } from 'react-native';
import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { easeCss } from '../../shell/anim';

export interface PressScaleProps extends Omit<PressableProps, 'style'> {
  scale: number;
  /** transition duration of transform, ms */
  ms: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

export function PressScale({ scale, ms, style, children, onPressIn, onPressOut, ...rest }: PressScaleProps): React.JSX.Element {
  const v = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: v.value }] }));
  const downMs = Math.min(ms, 80);
  const upMs = Math.min(ms, 100);
  return (
    <Pressable
      {...rest}
      onPressIn={e => {
        v.value = withTiming(scale, { duration: downMs, easing: easeCss });
        onPressIn?.(e);
      }}
      onPressOut={e => {
        v.value = withTiming(1, { duration: upMs, easing: easeCss });
        onPressOut?.(e);
      }}>
      <Animated.View style={[style, anim]}>{children}</Animated.View>
    </Pressable>
  );
}
