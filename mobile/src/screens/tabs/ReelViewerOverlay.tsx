// Source: PrepAssist.html L6366-L6396 (reelOpen, reelPaint, reelStep, reelClose)
// Source: PrepAssist.html L1428-L1453 (#reelV, .rv-bars, .rv-top, .rv-sub, .rv-x, .rv-k, .rv-body, .rv-tap, .rv-act, .rv-next)
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Dimensions,
  FlatList,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { act } from '../../actions';
import { Icon } from '../../components';
import { REELS, SUBJ, type ReelsItem } from '../../data';
import type { IconName } from '../../icons/iconPaths.generated';
import { push } from '../../navigation/nav';
import { getLiveReelMeta, getLiveReels, subscribeLiveHydration } from '../../services/bootstrap';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import type { LiveReelMeta } from '../../services/sync';
import { useAppSize } from '../../shell/AppSize';
import { setS, useStore } from '../../store';
import { font, Txt, useInsets } from '../../theme';
import { Spin } from '../practice/parts/Spin';

export interface ReelCtaConfig {
  type: 'pricing' | 'appointment' | 'courses' | 'website';
  label: string;
  icon: string;
  url: string;
}

export function getCtaIconName(iconId?: string): IconName {
  switch (iconId) {
    case 'zap':
    case 'bolt':
      return 'bolt';
    case 'book-open':
      return 'lecture';
    case 'calendar':
      return 'calendar';
    case 'play-circle':
      return 'play';
    case 'shopping-bag':
      return 'card';
    case 'arrow-right':
      return 'arrow';
    case 'star':
    case 'sparkles':
      return 'star';
    case 'gift':
      return 'crown';
    case 'check-circle':
      return 'check';
    case 'flame':
      return 'flame';
    default:
      return 'globe';
  }
}

export function getCtaConfig(
  courseLink?: string,
  customLabel?: string,
  customIcon?: string,
): ReelCtaConfig | null {
  const link = (courseLink || '').trim();
  if (!link) return null;

  const lower = link.toLowerCase();
  let defaultType: ReelCtaConfig['type'] = 'website';
  let defaultLabel = 'Visit Website';
  let defaultIcon = 'external-link';

  if (lower.includes('/pricing') || lower.includes('pricing')) {
    defaultType = 'pricing';
    defaultLabel = 'Upgrade Tier';
    defaultIcon = 'zap';
  } else if (lower.includes('schedule-appointment') || lower.includes('appointment')) {
    defaultType = 'appointment';
    defaultLabel = 'Book Appointment';
    defaultIcon = 'calendar';
  } else if (lower.includes('purchase-courses')) {
    defaultType = 'courses';
    defaultLabel = 'Explore Courses';
    defaultIcon = 'book-open';
  } else if (lower.includes('learn.prepassist.in')) {
    defaultType = 'courses';
    defaultLabel = 'Learning Hub';
    defaultIcon = 'book-open';
  }

  return {
    type: defaultType,
    label: customLabel && customLabel.trim() ? customLabel.trim() : defaultLabel,
    icon: customIcon && customIcon.trim() ? customIcon.trim() : defaultIcon,
    url: link,
  };
}

function getVideoComponent(): React.ComponentType<Record<string, unknown>> | null {
  try {
    const mod = require('react-native-video');
    const comp = mod?.default ?? mod;
    return comp || null;
  } catch {
    return null;
  }
}

function handleCtaPress(config: ReelCtaConfig): void {
  if (config.type === 'pricing') {
    act('reelClose');
    push('upgrade');
    return;
  }
  if (config.type === 'appointment' || config.type === 'courses') {
    act('reelClose');
    if (/^https?:\/\//i.test(config.url) || config.url.includes('learn.prepassist.in')) {
      const target = /^https?:\/\//i.test(config.url) ? config.url : `https://${config.url}`;
      Linking.openURL(target).catch(() => { });
    } else {
      push('courses');
    }
    return;
  }
  const url = /^https?:\/\//i.test(config.url) ? config.url : `https://${config.url}`;
  Linking.openURL(url).catch(() => { });
}

interface ReelVideoPageProps {
  item: ReelsItem;
  meta?: LiveReelMeta;
  index: number;
  pageHeight: number;
  sat: number;
  sab: number;
  isFocused: boolean;
  shouldMount: boolean;
  isMuted: boolean;
  appState: string;
  onToggleMute: () => void;
  onSearch: () => void;
  VideoComp: React.ComponentType<Record<string, unknown>> | null;
}

const ReelVideoPage = React.memo(function ReelVideoPageInner({
  item,
  meta,
  index,
  pageHeight,
  sat,
  sab,
  isFocused,
  shouldMount,
  isMuted,
  appState,
  onToggleMute,
  onSearch,
  VideoComp,
}: ReelVideoPageProps): React.JSX.Element {
  const [isPaused, setIsPaused] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [progress, setProgress] = useState(0);
  const durationRef = useRef(0);
  const videoRef = useRef<{ seek?: (time: number) => void } | null>(null);
  const bufferingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    durationRef.current = 0;
    setProgress(0);
    setIsLoaded(false);
    setIsBuffering(false);
  }, [item.id]);

  useEffect(() => {
    if (!isFocused) {
      setIsPaused(false);
      if (bufferingTimerRef.current) clearTimeout(bufferingTimerRef.current);
      bufferingTimerRef.current = setTimeout(() => setIsBuffering(false), 300);
    }
    return () => {
      if (bufferingTimerRef.current) clearTimeout(bufferingTimerRef.current);
    };
  }, [isFocused]);

  const videoUri = meta?.playbackId ? `https://stream.mux.com/${meta.playbackId}.m3u8` : meta?.videoUrl;
  const videoSource = useMemo(() => (videoUri ? { uri: videoUri } : undefined), [videoUri]);
  const posterUri = meta?.playbackId
    ? `https://image.mux.com/${meta.playbackId}/thumbnail.png`
    : meta?.thumbnailUrl;
  const ctaConfig = getCtaConfig(meta?.courseLink, meta?.ctaLabel, meta?.ctaIcon);
  const summaryText = item.slides[0]?.[1] || '';

  const seekByX = (pageX: number): void => {
    const winW = Math.max(1, Dimensions.get('window').width);
    const pct = Math.max(0, Math.min(1, pageX / winW));
    const dur = durationRef.current;
    if (videoRef.current?.seek && dur > 0) {
      videoRef.current.seek(pct * dur);
      setProgress(pct * 100);
    }
  };

  return (
    <View
      style={[
        s.page,
        {
          height: pageHeight,
          backgroundColor: '#000000',
        },
      ]}
      testID={`reel.page.${index}`}
    >
      {posterUri && !isLoaded ? (
        <Image source={{ uri: posterUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : null}

      {shouldMount && videoSource && VideoComp ? (
        <VideoComp
          ref={videoRef}
          source={videoSource}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          repeat={true}
          poster={posterUri}
          posterResizeMode="cover"
          paused={!isFocused || isPaused || appState !== 'active'}
          muted={!isFocused || isMuted}
          volume={!isFocused ? 0 : isMuted ? 0 : 1.0}
          playInBackground={false}
          playWhenInactive={false}
          ignoreSilentSwitch="ignore"
          hideShutterView={true}
          maxBitRate={1500000}
          onReadyForDisplay={() => {
            setIsLoaded(true);
            setIsBuffering(false);
          }}
          onLoad={(data: { duration?: number }) => {
            setIsLoaded(true);
            setIsBuffering(false);
            if (typeof data?.duration === 'number' && data.duration > 0) {
              durationRef.current = data.duration;
            }
          }}
          onProgress={(data: { currentTime?: number }) => {
            if (!isLoaded) setIsLoaded(true);
            if (isBuffering) setIsBuffering(false);
            const totalDur = durationRef.current;
            if (totalDur > 0 && typeof data?.currentTime === 'number') {
              const nextProg = Math.max(0, Math.min(100, (data.currentTime / totalDur) * 100));
              setProgress(prev => (Math.abs(prev - nextProg) >= 2.5 ? nextProg : prev));
            }
          }}
          onBuffer={(e: { isBuffering?: boolean }) => {
            if (isFocused && !isLoaded) setIsBuffering(Boolean(e?.isBuffering));
          }}
          onError={() => {
            setIsLoaded(true);
            setIsBuffering(false);
          }}
        />
      ) : posterUri ? (
        <Image source={{ uri: posterUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000000' }]} />
      )}

      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => setIsPaused(p => !p)}
        testID={`reel.tap.${index}`}
      />

      <View style={s.videoGradient} pointerEvents="none" />

      <View style={[s.videoTopControls, { top: sat + 10 }]} pointerEvents="box-none">
        <Pressable style={s.videoCircleBtn} onPress={() => act('reelClose')} testID="reel.close">
          <Icon name="back" size={22} color="#FFFFFF" />
        </Pressable>
        <Pressable style={s.videoCircleBtn} onPress={onSearch} testID="reel.search">
          <Icon name="search" size={20} color="#FFFFFF" />
        </Pressable>
      </View>

      {shouldMount && videoSource && !isLoaded && isFocused ? (
        <View
          style={[
            s.centerBadgeWrap,
            { backgroundColor: 'transparent' },
          ]}
          pointerEvents="none"
          testID="reel.buffering"
        >
          <Spin />
        </View>
      ) : isPaused ? (
        <View style={s.centerBadgeWrap} pointerEvents="none">
          <View style={s.centerBadge}>
            <Icon name="play" size={28} color="#FFFFFF" />
          </View>
        </View>
      ) : null}

      <View style={[s.videoContentOverlay, { bottom: sab + 80 }]} pointerEvents="box-none">
        <Txt style={s.videoTitle} numberOfLines={2}>
          {item.t}
        </Txt>
        {summaryText ? (
          <Txt style={s.videoDesc} numberOfLines={3}>
            {summaryText}
          </Txt>
        ) : null}

        <View style={s.videoBottomRow}>
          {ctaConfig ? (
            <Pressable
              style={s.videoActionBtn}
              onPress={() => handleCtaPress(ctaConfig)}
              testID="reel.cta"
            >
              <Icon name={getCtaIconName(ctaConfig.icon)} size={16} color="#4F46E5" />
              <Txt style={s.videoActionBtnTx}>{ctaConfig.label}</Txt>
            </Pressable>
          ) : (
            <View />
          )}
          <Pressable
            style={[s.videoMuteBtn, isMuted && s.iconBtnMuted]}
            onPress={onToggleMute}
            accessibilityLabel={isMuted ? 'Unmute reel' : 'Mute reel'}
            testID="reel.mute"
          >
            <Icon name="volume" size={18} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      <View
        style={[s.scrubberContainer, { bottom: sab }]}
        onStartShouldSetResponder={() => true}
        onResponderGrant={e => seekByX(e.nativeEvent.pageX)}
        onResponderMove={e => seekByX(e.nativeEvent.pageX)}
        testID="reel.scrubber"
      >
        <View style={s.scrubberTrack}>
          <View style={[s.scrubberFill, { width: `${Math.max(0, Math.min(100, progress))}%` }]} />
        </View>
      </View>
    </View>
  );
}, (prev, next) => (
  prev.isFocused === next.isFocused &&
  prev.shouldMount === next.shouldMount &&
  prev.isMuted === next.isMuted &&
  prev.appState === next.appState &&
  prev.pageHeight === next.pageHeight &&
  prev.item.id === next.item.id &&
  prev.item.t === next.item.t &&
  prev.meta?.playbackId === next.meta?.playbackId &&
  prev.meta?.videoUrl === next.meta?.videoUrl &&
  prev.meta?.courseLink === next.meta?.courseLink &&
  prev.meta?.ctaLabel === next.meta?.ctaLabel &&
  prev.meta?.ctaIcon === next.meta?.ctaIcon
));

function ReelViewerOverlay(): React.JSX.Element | null {
  const reel = useStore(st => st.reel);
  const { sat, sab } = useInsets();
  const { h } = useAppSize();
  const { height: windowHeight } = useWindowDimensions();
  const [, setHydrationTick] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [appState, setAppState] = useState<string>(AppState.currentState || 'active');
  const listRef = useRef<FlatList<ReelsItem>>(null);

  useEffect(() => subscribeLiveHydration(() => setHydrationTick(t => t + 1)), []);

  useEffect(() => {
    if (!reel.on) {
      setSearchOpen(false);
      setSearchQuery('');
      return;
    }
    setAppState(AppState.currentState || 'active');
    const sub = AppState.addEventListener('change', nextState => {
      setAppState(nextState);
    });
    return () => sub.remove();
  }, [reel.on]);

  const toggleMute = useCallback(() => {
    setIsMuted(m => !m);
  }, []);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
  }, []);

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 80,
    minimumViewTime: 200,
  }).current;

  const liveMode = isLiveSession() && !isDemoHarnessMode();
  const list = liveMode ? getLiveReels() : REELS;

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: Array<{ item?: unknown; index?: number | null; isViewable?: boolean }> }) => {
      const first = viewableItems[0];
      if (!first || !first.isViewable || typeof first.index !== 'number') return;
      const nextIdx = first.index;
      const item = first.item as ReelsItem | undefined;
      setS(st => ({
        reel: st.reel.i === nextIdx ? st.reel : { ...st.reel, i: nextIdx, j: 0 },
        reelSeen: item ? new Set(st.reelSeen).add(item.id) : st.reelSeen,
      }));
    },
    [],
  );

  if (!reel.on) return null;

  if (liveMode && list.length === 0) {
    return (
      <View
        style={[
          s.overlay,
          {
            paddingTop: Math.max(48, sat + 10),
            paddingBottom: Math.max(28, sab + 12),
            backgroundColor: '#14161C',
          },
        ]}
        testID="overlay.reel"
      >
        <View style={s.topBar}>
          <Txt style={s.subTx}>Reels</Txt>
          <Pressable style={s.closeBtn} onPress={() => act('reelClose')} testID="reel.close">
            <Icon name="x" size={16} color="#FFFFFF" />
          </Pressable>
        </View>
        <View style={s.body} testID="reel.empty">
          <Txt style={s.title}>No reels available yet</Txt>
          <Txt style={s.desc}>Check back soon for new 60-second concept capsules.</Txt>
        </View>
        <View style={s.nextBox}>
          <Pressable style={s.nextBtn} onPress={() => act('reelClose')} testID="reel.done">
            <Txt style={s.nextTx}>Close</Txt>
            <Icon name="check" size={15} color="#14304F" />
          </Pressable>
        </View>
      </View>
    );
  }

  const hasVideoReels =
    liveMode &&
    list.some(item => {
      const m = getLiveReelMeta(item.id);
      return Boolean(m?.playbackId || m?.videoUrl);
    });

  if (hasVideoReels) {
    const pageHeight = Math.max(400, windowHeight || h || 800);
    const activeIndex = Math.min(Math.max(0, reel.i), list.length - 1);
    const VideoComp = getVideoComponent();
    const qLower = searchQuery.trim().toLowerCase();
    const filteredReels = qLower
      ? list.filter(
        item =>
          item.t.toLowerCase().includes(qLower) ||
          (item.slides[0]?.[1] || '').toLowerCase().includes(qLower),
      )
      : list;

    return (
      <View style={s.videoOverlay} testID="overlay.reel">
        <FlatList
          ref={listRef}
          data={list as ReelsItem[]}
          keyExtractor={item => item.id}
          extraData={{ activeIndex, isMuted, appState, searchOpen }}
          pagingEnabled
          snapToInterval={pageHeight}
          snapToAlignment="start"
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          initialScrollIndex={activeIndex}
          getItemLayout={(_data, index) => ({
            length: pageHeight,
            offset: pageHeight * index,
            index,
          })}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
          windowSize={3}
          maxToRenderPerBatch={2}
          initialNumToRender={2}
          renderItem={({ item, index }) => (
            <ReelVideoPage
              item={item}
              meta={getLiveReelMeta(item.id)}
              index={index}
              pageHeight={pageHeight}
              sat={sat}
              sab={sab}
              isFocused={!searchOpen && index === activeIndex}
              shouldMount={!searchOpen && index === activeIndex}
              isMuted={isMuted}
              appState={appState}
              onToggleMute={toggleMute}
              onSearch={openSearch}
              VideoComp={VideoComp}
            />
          )}
        />
        {searchOpen ? (
          <View style={[s.searchModal, { paddingTop: sat + 12, paddingBottom: sab + 16 }]} testID="reel.searchModal">
            <View style={s.searchHeader}>
              <Pressable style={s.searchBackBtn} onPress={() => setSearchOpen(false)} testID="reel.searchClose">
                <Icon name="back" size={20} color="#FFFFFF" />
              </Pressable>
              <View style={s.searchInputWrap}>
                <Icon name="search" size={16} color="#94A3B8" />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search reels..."
                  placeholderTextColor="#94A3B8"
                  style={s.searchInput}
                  autoFocus
                  testID="reel.searchInput"
                />
              </View>
            </View>
            <FlatList
              data={filteredReels as ReelsItem[]}
              keyExtractor={item => item.id}
              numColumns={3}
              columnWrapperStyle={s.searchGridRow}
              contentContainerStyle={s.searchGrid}
              renderItem={({ item }) => {
                const m = getLiveReelMeta(item.id);
                const thumb = m?.playbackId
                  ? `https://image.mux.com/${m.playbackId}/thumbnail.png?time=1`
                  : m?.thumbnailUrl;
                const targetIdx = list.findIndex(r => r.id === item.id);
                return (
                  <Pressable
                    style={s.searchGridItem}
                    onPress={() => {
                      setSearchOpen(false);
                      if (targetIdx >= 0) {
                        setS(st => ({ reel: { ...st.reel, i: targetIdx, j: 0 } }));
                        listRef.current?.scrollToIndex({ index: targetIdx, animated: false });
                      }
                    }}
                  >
                    {thumb ? (
                      <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                    ) : (
                      <View style={[StyleSheet.absoluteFill, { backgroundColor: '#1E1B4B' }]} />
                    )}
                    <View style={s.searchThumbOverlay}>
                      <Txt style={s.searchThumbTitle} numberOfLines={2}>
                        {item.t}
                      </Txt>
                    </View>
                  </Pressable>
                );
              }}
            />
          </View>
        ) : null}
      </View>
    );
  }

  const r = list[reel.i] || list[0];
  const sl = r.slides[reel.j] || r.slides[0] || [r.t, ''];
  const subjObj = SUBJ[r.s as keyof typeof SUBJ];
  const subjColor = subjObj ? subjObj.hex : '#3B5BCC';
  const subjName = subjObj ? subjObj.n : r.s;
  const isLast = reel.i >= list.length - 1;
  const nextReel = !isLast ? list[reel.i + 1] : null;
  const meta = liveMode ? getLiveReelMeta(r.id) : undefined;
  const ctaConfig = meta ? getCtaConfig(meta.courseLink, meta.ctaLabel, meta.ctaIcon) : null;

  const tapTop = Math.max(110, sat + 72);
  return (
    <View
      style={[
        s.overlay,
        {
          paddingTop: Math.max(48, sat + 10),
          paddingBottom: Math.max(28, sab + 12),
          backgroundColor: subjColor,
        },
      ]}
      testID="overlay.reel"
    >
      <View style={s.barsRow}>
        {r.slides.map((_, k) => {
          const isDone = k < reel.j;
          const isRun = k === reel.j;
          return (
            <View key={k} style={s.barTrack}>
              <View style={[s.barFill, (isDone || isRun) && s.barFillActive]} />
            </View>
          );
        })}
      </View>

      <View style={s.topBar}>
        <Txt style={s.subTx}>{`${subjName} · ${reel.i + 1}/${list.length}`}</Txt>
        <Pressable style={s.closeBtn} onPress={() => act('reelClose')} testID="reel.close">
          <Icon name="x" size={16} color="#FFFFFF" />
        </Pressable>
      </View>

      <Txt style={s.watermark}>{r.k}</Txt>

      <View style={s.body}>
        <Txt style={s.title}>{sl[0]}</Txt>
        <Txt style={s.desc}>{sl[1]}</Txt>
      </View>

      <Pressable style={[s.tapL, { top: tapTop }]} onPress={() => act('reelStep', '-1')} testID="reel.tapL" />
      <Pressable style={[s.tapR, { top: tapTop }]} onPress={() => act('reelStep', '1')} testID="reel.tapR" />

      {ctaConfig ? (
        <Pressable style={s.ctaBtn} onPress={() => handleCtaPress(ctaConfig)} testID="reel.cta">
          <Icon name={getCtaIconName(ctaConfig.icon)} size={15} color="#14304F" />
          <Txt style={s.ctaTx}>{ctaConfig.label}</Txt>
        </Pressable>
      ) : null}

      <View style={s.actRow}>
        <Pressable style={s.actBtn} onPress={() => act('reelSave')} testID="reel.save">
          <Icon name="layers" size={16} color="#FFFFFF" />
          <Txt style={s.actTx}>Save as flashcard</Txt>
        </Pressable>
        <Pressable style={s.actBtn} onPress={() => act('reelAsk')} testID="reel.ask">
          <Icon name="spark" size={16} color="#FFFFFF" />
          <Txt style={s.actTx}>Ask PrepAssist</Txt>
        </Pressable>
      </View>

      <View style={s.nextBox}>
        {nextReel ? (
          <Pressable style={s.nextBtn} onPress={() => act('reelJump')} testID="reel.next">
            <Txt style={s.nextTx} numberOfLines={1}>{`Next · ${nextReel.t}`}</Txt>
            <Icon name="arrow" size={15} color="#14304F" />
          </Pressable>
        ) : (
          <Pressable style={s.nextBtn} onPress={() => act('reelClose')} testID="reel.done">
            <Txt style={s.nextTx}>You’re done for today</Txt>
            <Icon name="check" size={15} color="#14304F" />
          </Pressable>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 90,
    paddingTop: 48,
    paddingHorizontal: 22,
    paddingBottom: 28,
    justifyContent: 'space-between',
  },
  videoOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 90,
    backgroundColor: '#000000',
  },
  page: {
    width: '100%',
    paddingHorizontal: 22,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(11, 14, 20, 0.35)',
  },
  centerBadgeWrap: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 3,
  },
  centerBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  barsRow: { flexDirection: 'row', gap: 5, marginBottom: 14 },
  barTrack: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  barFill: { height: '100%', width: 0, backgroundColor: '#FFFFFF' },
  barFillActive: { width: '100%' },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 4 },
  topBtns: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  iconBtnMuted: { opacity: 0.5 },
  subTx: { ...font('sans', 700), fontSize: 11.5, letterSpacing: 1.4, textTransform: 'uppercase', color: 'rgba(255,255,255,0.85)' },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  watermark: { ...font('book', 400, true), fontSize: 76, lineHeight: 76, letterSpacing: -1.5, color: 'rgba(255,255,255,0.2)', marginTop: 'auto' },
  body: { marginVertical: 14, zIndex: 1 },
  title: { ...font('serif', 800), fontSize: 28, lineHeight: 32.2, color: '#FFFFFF' },
  desc: { ...font('book', 400), fontSize: 20, lineHeight: 29, color: 'rgba(255,255,255,0.95)', marginTop: 14 },
  videoGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '50%',
    backgroundImage: 'linear-gradient(180deg, rgba(0,0,0,0), rgba(0,0,0,0.8))',
  },
  videoTopControls: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 10,
  },
  videoCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoContentOverlay: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 10,
  },
  videoTitle: { ...font('sans', 800), fontSize: 20, lineHeight: 26, color: '#FFFFFF', marginBottom: 8 },
  videoDesc: { ...font('sans', 500), fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.9)', marginBottom: 16 },
  videoBottomRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  videoActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    gap: 8,
  },
  videoActionBtnTx: { ...font('sans', 700), fontSize: 14, color: '#4F46E5' },
  videoMuteBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrubberContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 30,
    justifyContent: 'flex-end',
    paddingBottom: 4,
    zIndex: 20,
  },
  scrubberTrack: { height: 2, backgroundColor: 'rgba(255,255,255,0.2)', width: '100%' },
  scrubberFill: { height: '100%', backgroundColor: 'rgba(255,255,255,0.6)' },
  searchModal: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
    zIndex: 30,
    paddingHorizontal: 12,
  },
  searchHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  searchBackBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  searchInputWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, borderRadius: 12, backgroundColor: '#1E293B', paddingHorizontal: 12 },
  searchInput: { flex: 1, color: '#FFFFFF', fontSize: 14, paddingVertical: 0 },
  searchGrid: { paddingBottom: 24 },
  searchGridRow: { gap: 4, marginBottom: 4 },
  searchGridItem: { flex: 1, maxWidth: '33%', aspectRatio: 9 / 16, borderRadius: 8, overflow: 'hidden', backgroundColor: '#0F172A' },
  searchThumbOverlay: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 6, backgroundImage: 'linear-gradient(180deg, rgba(0,0,0,0), rgba(0,0,0,0.85))' },
  searchThumbTitle: { ...font('sans', 700), fontSize: 11, lineHeight: 14, color: '#FFFFFF' },
  ctaBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    marginBottom: 12,
    zIndex: 4,
  },
  ctaTx: { ...font('sans', 700), fontSize: 13, color: '#14304F' },
  tapL: { position: 'absolute', top: 110, bottom: 180, left: 0, width: '50%', zIndex: 2 },
  tapR: { position: 'absolute', top: 110, bottom: 180, right: 0, width: '50%', zIndex: 2 },
  actRow: { flexDirection: 'row', gap: 10, marginTop: 'auto', zIndex: 3 },
  actBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 46, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', backgroundColor: 'rgba(255,255,255,0.12)' },
  actTx: { ...font('sans', 600), fontSize: 13.5, color: '#FFFFFF' },
  nextBox: { marginTop: 12, zIndex: 3 },
  nextBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 14, backgroundColor: '#FFFFFF', paddingHorizontal: 14 },
  nextTx: { ...font('sans', 700), fontSize: 13.5, color: '#14304F' },
});

export default ReelViewerOverlay;
