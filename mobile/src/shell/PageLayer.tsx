// Source: PrepAssist.html L2469-L2473 (#layer, .page, .page.in, .page.under, .page > .scroll), L6470-L6506 (pageShell, push, back, closeAllPages, syncChrome), L5093-L5093 (#layer)
// The pushed pages. Each `.page` is `position:absolute; inset:0` over everything below z-index 50
// (it covers the tab bar), with `box-shadow: -20px 0 40px -20px rgba(0,0,0,.25)`.
//   enters   translateX(100%) -> none, .42s var(--ease)
//   .under   translateX(-18%) and filter:brightness(.96); the filter transitions over .42s with `ease`
//   leaves   `.in` removed -> back to translateX(100%), element removed after 420 ms
// brightness(.96) multiplies every channel by .96, which is exactly a black layer at 4 % opacity over
// the page, so that is how it is drawn (no dependence on platform filter support).
//
// Why this is not @react-navigation/stack: see CONTRACT.md "Page stack". In short the stack navigator
// animates only the focused card, and the HTML moves several pages at once (closeAllPages, and
// back()+push() in the same tick), keeps an `under` page shifted while it is being closed, and removes
// pages instantly on stage changes.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { act } from '../actions';
import { PageHeader, pageHeaderHeight } from '../components/PageHeader';
import { VIEWS } from '../navigation/registry';
import { VIEW_META } from '../navigation/routes';
import type { ViewDef, ViewProps } from '../navigation/routes';
import { useStore } from '../store';
import type { LayerPage } from '../store/slices/base';
import { durations } from '../theme/tokens';
import { useInsets } from '../theme/useTheme';
import { easeCss, easeVar, shouldReduceMotion } from './anim';
import { useAppSize } from './AppSize';
import { ErrorBoundary } from './ErrorBoundary';

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, zIndex: 50 },
  page: {
    ...StyleSheet.absoluteFill,
    ...(Platform.OS === 'ios'
      ? { boxShadow: '-20px 0px 40px -20px rgba(0, 0, 0, 0.25)' }
      : { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: 'rgba(0, 0, 0, 0.08)' }),
  },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: '#000' },
  // .page > .scroll{position:absolute;inset:0;padding-bottom:100px}
  scroll: { ...StyleSheet.absoluteFill },
  scrollContent: { paddingBottom: 100 },
});

const noTitle = (): string => '';

const PageScrollContext = createContext<((y: number) => void) | null>(null);

export function usePageScrollTo(): ((y: number) => void) | null {
  return useContext(PageScrollContext);
}

/** pageShell(v) for a non-focus view: `.scroll > .ph + v.html`. */
const StandardPage = React.memo(function StandardPageImpl({
  def,
  props,
  phBg,
}: {
  def: ViewDef;
  props: ViewProps;
  phBg: string;
}): React.JSX.Element {
  const { sat } = useInsets();
  const useTitle = def.useTitle ?? noTitle;
  const title = useTitle(props.arg);
  const { Screen, Action } = def;
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onBack = useCallback(() => act('back'), []);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, []);

  const scrollTo = useCallback((y: number) => {
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, y), animated: true });
    }, 80);
  }, []);

  const contentStyle = useMemo(() => [styles.scrollContent, { paddingTop: pageHeaderHeight(sat) }], [sat]);

  return (
    <PageScrollContext.Provider value={scrollTo}>
      <KeyboardAvoidingView
        style={styles.scroll}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={contentStyle}
          showsVerticalScrollIndicator={false}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled">
          <Screen {...props} />
        </ScrollView>
      </KeyboardAvoidingView>
      <PageHeader
        title={title}
        onBack={onBack}
        action={Action ? <Action {...props} /> : undefined}
        bg={phBg}
        sat={sat}
        testID={`page.${props.entryKey}`}
      />
    </PageScrollContext.Provider>
  );
});

const PageView = React.memo(function PageViewImpl({ page }: { page: LayerPage }): React.JSX.Element | null {
  const { w } = useAppSize();
  const meta = VIEW_META[page.id];
  const def = VIEWS[page.id];
  const reduceMotion = useStore(s => Boolean(s.me?.motion)) || shouldReduceMotion();
  const tx = useSharedValue(page.under ? -0.18 : page.live ? 1 : 1);
  const dim = useSharedValue(page.under ? 1 : 0);

  useEffect(() => {
    const targetX = page.under ? -0.18 : page.live ? 0 : 1;
    const targetDim = page.under ? 1 : 0;
    const dur = reduceMotion ? 0 : durations.page;
    tx.value = withTiming(targetX, { duration: dur, easing: easeVar });
    dim.value = withTiming(targetDim, { duration: dur, easing: easeCss });
  }, [page.under, page.live, reduceMotion, tx, dim]);

  const move = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value * w }] }));
  const dimStyle = useAnimatedStyle(() => ({ opacity: 0.04 * dim.value }));
  const props = useMemo<ViewProps>(() => ({ arg: page.arg, entryKey: page.key }), [page.arg, page.key]);
  if (!def || !meta) return null;
  return (
    <Animated.View
      style={[styles.page, { backgroundColor: meta.bg }, move]}
      pointerEvents={page.live ? 'auto' : 'none'}
      testID={`page.${page.id}`}>
      <ErrorBoundary>
        {meta.focus || meta.phBg === null ? (
          <def.Screen {...props} />
        ) : (
          <StandardPage def={def} props={props} phBg={meta.phBg} />
        )}
      </ErrorBoundary>
      <Animated.View style={[styles.dim, dimStyle]} pointerEvents="none" />
    </Animated.View>
  );
});

export function PageLayer(): React.JSX.Element {
  const layer = useStore(s => s.layer);
  return (
    <View style={styles.layer} pointerEvents="box-none">
      {layer.map(p => (
        <PageView key={p.key} page={p} />
      ))}
    </View>
  );
}
