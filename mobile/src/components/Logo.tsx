// The official PrepAssist hexagon mark (src/assets/brand-mark.png), used everywhere the in-app logo appears.
import React from 'react';
import { Image } from 'react-native';
import type { ImageStyle, StyleProp } from 'react-native';

export interface LogoProps {
  size: number;
  style?: StyleProp<ImageStyle>;
  testID?: string;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const MARK = require('../assets/brand-mark.png');

const MemoLogo = React.memo(function LogoImpl({ size, style, testID }: LogoProps): React.JSX.Element {
  return (
    <Image
      source={MARK}
      style={[{ width: size, height: size }, style]}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
      testID={testID}
    />
  );
});

export function Logo(props: LogoProps): React.JSX.Element {
  return <MemoLogo {...props} />;
}
