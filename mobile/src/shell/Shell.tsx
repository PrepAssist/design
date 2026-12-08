// Source: PrepAssist.html L42-L42 (#app), L5076-L5102 (app shell markup: #s-app, #layer, #ask, #scrim, #sheet, #toast), L10679-L10679 (ultimate #app background)
// #app: the one full-screen surface. Layers bottom to top, with the z-index of the HTML:
//   stages (auto) · #layer 50 · #ask 70 · #scrim 90 · #reelV 90 (later in the DOM, so above the
//   scrim) · #sheet 91 · #toast 200 · .pm-ov 200 (appended after the toast, so above it)
import React, { useEffect, useState } from 'react';
import { Dimensions, Image, StyleSheet, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import { OVERLAYS } from '../navigation/registry';
import { useStore } from '../store';
import { useTheme } from '../theme/useTheme';
import { AppSizeContext } from './AppSize';
import type { AppSize } from './AppSize';
import { AskButton } from './AskButton';
import { startDeepLinks } from './deeplinks';
import { startBootstrap } from '../services/bootstrap';
import { PageLayer } from './PageLayer';
import { Scrim, SheetHost } from './SheetHost';
import { StageHost } from './StageHost';
import { Toast } from './Toast';
import { useBackButton } from './useBackButton';

const LAUNCH_LOGO = require('../assets/1024x1024.png');

const styles = StyleSheet.create({
  app: { flex: 1, overflow: 'hidden' },
  overlay: { ...StyleSheet.absoluteFill },
  reel: { zIndex: 85 },
  magic: { zIndex: 200 },
  launch: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 95,
  },
  launchLogo: {
    width: 160,
    height: 160,
  },
});

export function Shell(): React.JSX.Element {
  const theme = useTheme();
  const stage = useStore(s => s.stage);
  const [size, setSize] = useState<AppSize>(() => {
    const d = Dimensions.get('window');
    return { w: d.width || 0, h: d.height || 0 };
  });
  useBackButton();
  // init (L8682-L8683): a start link runs A.jump and friends, otherwise go('book')
  useEffect(() => {
    const stopLinks = startDeepLinks();
    const stopBoot = startBootstrap();
    return () => {
      stopBoot();
      stopLinks();
    };
  }, []);
  const onLayout = (e: LayoutChangeEvent): void => {
    const { width, height } = e.nativeEvent.layout;
    setSize(prev => (prev.w === width && prev.h === height ? prev : { w: width, h: height }));
  };
  const Reel = OVERLAYS.reel;
  const Magic = OVERLAYS.planMagic;
  return (
    <AppSizeContext.Provider value={size}>
      <View style={[styles.app, { backgroundColor: theme.appBg }]} onLayout={onLayout} testID="app">
        {size.w > 0 ? (
          <>
            <StageHost />
            {stage === null ? (
              <View style={styles.launch} testID="launch.loading">
                <Image source={LAUNCH_LOGO} style={styles.launchLogo} resizeMode="contain" accessibilityLabel="PrepAssist logo" />
              </View>
            ) : null}
            <PageLayer />
            <AskButton />
            <Scrim />
            <View style={[styles.overlay, styles.reel]} pointerEvents="box-none">
              <Reel />
            </View>
            <SheetHost />
            <Toast />
            <View style={[styles.overlay, styles.magic]} pointerEvents="box-none">
              <Magic />
            </View>
          </>
        ) : null}
      </View>
    </AppSizeContext.Provider>
  );
}
