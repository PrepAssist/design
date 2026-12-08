// Source: PrepAssist.html L1760-L1805 (home flashcard reveal)
// Source: PrepAssist.html L2392-L2435 (flashcards)
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Icon, RichText, SheetFrame } from '../../components';
import { FLASH, SUBJ } from '../../data';
import { closeSheet } from '../../navigation/nav';
import type { SheetProps } from '../../navigation/routes';
import { getLiveFlashDeck, subscribeLiveHydration } from '../../services/bootstrap';
import type { LiveFlashItem } from '../../services/flashcards';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import { useStore } from '../../store';
import { font, palettes, Txt } from '../../theme';

const C = palettes.free;
const INK = '#14161C';

function mixHex(hex: string, ratio: number, base: string): string {
  const parse = (h: string): [number, number, number] => {
    const clean = h.replace('#', '');
    return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
  };
  const [r1, g1, b1] = parse(hex);
  const [r2, g2, b2] = parse(base);
  const r = Math.round(r1 * ratio + r2 * (1 - ratio));
  const g = Math.round(g1 * ratio + g2 * (1 - ratio));
  const b = Math.round(b1 * ratio + b2 * (1 - ratio));
  return `rgb(${r}, ${g}, ${b})`;
}

const RATINGS = [
  { key: 'again', label: 'Again', sub: '1d', color: '#D9534F', bg: '#FDF2F2' },
  { key: 'hard', label: 'Hard', sub: '1-2d', color: '#D97F06', bg: '#FFF7EB' },
  { key: 'good', label: 'Good', sub: '3d+', color: '#1B8AD3', bg: '#EEF6FC' },
  { key: 'easy', label: 'Easy', sub: '4d+', color: '#1F8A5B', bg: '#EDF8F3' },
] as const;

function FlashcardExpandSheet({ arg }: SheetProps): React.JSX.Element {
  const fc = useStore(st => st.fc);
  const fcLang = useStore(st => st.fcLang);
  const [, setHydrationTick] = useState(0);
  const [flipped, setFlipped] = useState(false);

  useEffect(() => subscribeLiveHydration(() => setHydrationTick(t => t + 1)), []);

  const liveMode = isLiveSession() && !isDemoHarnessMode();
  const deck: readonly LiveFlashItem[] = liveMode ? getLiveFlashDeck() : FLASH;

  useEffect(() => {
    setFlipped(false);
  }, [arg, fc, fcLang]);

  if (liveMode && deck.length === 0) {
    return (
      <SheetFrame title="Flashcard" testID="sheet.flashcardExpand">
        <View style={s.emptyBox} testID="flashcardExpand.empty">
          <Txt style={s.emptyTitle}>No flashcards available</Txt>
          <Txt style={s.emptyDesc}>
            Save cards from Reels, Current Affairs, or X-Ray Reader to review them here.
          </Txt>
        </View>
        <Pressable style={s.btn} onPress={closeSheet} testID="flashcardExpand.close">
          <Txt style={s.btnTx}>Close</Txt>
        </Pressable>
      </SheetFrame>
    );
  }

  let resolvedIdx = fc;
  if (arg && arg.trim() !== '') {
    const byId = deck.findIndex(item => item.id === arg);
    if (byId >= 0) {
      resolvedIdx = byId;
    } else if (!Number.isNaN(Number(arg))) {
      resolvedIdx = Number(arg);
    }
  }
  const safeIdx = ((resolvedIdx % deck.length) + deck.length) % deck.length;
  const card = deck[safeIdx];
  const subjObj = SUBJ[card.s as keyof typeof SUBJ] || SUBJ.polity;
  const sc = subjObj.hex;
  const topicLabel = card.topic || subjObj.n;
  const langLabel = card.language || (fcLang === 'hi' ? 'Hindi' : 'English');
  const isHi = fcLang === 'hi' || langLabel === 'Hindi';
  const [front, back] = fcLang === 'hi' ? card.hi : card.en;

  const handleRate = (rating: (typeof RATINGS)[number]['key']) => {
    act(`fcRate:${rating}`);
    setFlipped(false);
    if (deck.length <= 1) {
      closeSheet();
    }
  };

  return (
    <SheetFrame title="Flashcard" testID="sheet.flashcardExpand">
      <View style={s.metaRow}>
        <View style={s.metaBadges}>
          <View style={[s.topicPill, { backgroundColor: mixHex(sc, 0.1, '#FFFFFF') }]}>
            <View style={[s.topicDot, { backgroundColor: sc }]} />
            <Txt style={[s.topicTx, { color: sc }]}>{topicLabel}</Txt>
          </View>
          <View style={s.langPill} testID="flashcardExpand.lang">
            <Txt style={s.langTx}>{langLabel}</Txt>
          </View>
        </View>
        <Txt style={s.counter}>
          {String(safeIdx + 1).padStart(2, '0')}
          <Txt style={s.counterMuted}> / {String(deck.length).padStart(2, '0')}</Txt>
        </Txt>
      </View>

      <Pressable
        style={s.card}
        onPress={() => setFlipped(f => !f)}
        testID="flashcardExpand.flip"
        accessibilityLabel={flipped ? 'Hide answer' : 'Reveal answer'}
      >
        <View style={[s.cardBar, { backgroundColor: sc }]} />
        <Txt style={s.eyebrow}>Question</Txt>
        <Txt style={[s.frontTx, isHi && s.frontHi]} testID="flashcardExpand.front">
          {front}
        </Txt>

        <View style={s.ansWrap}>
          <View style={s.ansHead}>
            <Txt style={s.ansEyebrow}>Key Explanation</Txt>
            <Txt style={s.flipHint}>{flipped ? 'Tap to hide' : 'Tap to reveal'}</Txt>
          </View>
          {flipped ? (
            <View testID="flashcardExpand.back">
              <RichText
                html={back}
                styles={{
                  base: isHi ? { ...s.backTx, ...font('deva', 400) } : s.backTx,
                  b: isHi ? { ...font('deva', 700), color: INK } : { ...font('sans', 700), color: INK },
                }}
              />
            </View>
          ) : (
            <View style={s.revealPill}>
              <Icon name="eye" size={14} color="#1B8AD3" />
              <Txt style={s.revealTx}>Tap card to reveal answer</Txt>
            </View>
          )}
        </View>
      </Pressable>

      <Txt style={s.rateLabel}>Rate recall (SM-2 spaced repetition)</Txt>
      <View style={s.rateRow}>
        {RATINGS.map(item => (
          <Pressable
            key={item.key}
            style={[s.rateBtn, { backgroundColor: item.bg, borderColor: mixHex(item.color, 0.3, '#FFFFFF') }]}
            onPress={() => handleRate(item.key)}
            testID={`flashcardExpand.rate.${item.key}`}
          >
            <Txt style={[s.rateTx, { color: item.color }]}>{item.label}</Txt>
            <Txt style={[s.rateSub, { color: item.color }]}>{item.sub}</Txt>
          </Pressable>
        ))}
      </View>

      <Pressable style={s.btn} onPress={closeSheet} testID="flashcardExpand.close">
        <Txt style={s.btnTx}>Done</Txt>
      </Pressable>
    </SheetFrame>
  );
}

const s = StyleSheet.create({
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  metaBadges: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, flexWrap: 'wrap' },
  topicPill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 24, paddingHorizontal: 10, borderRadius: 12 },
  topicDot: { width: 6, height: 6, borderRadius: 3 },
  topicTx: { ...font('sans', 700), fontSize: 11.5, lineHeight: 16.675 },
  langPill: { height: 24, paddingHorizontal: 10, borderRadius: 12, backgroundColor: '#F3F6FA', borderWidth: 1, borderColor: '#E1E8F0', justifyContent: 'center' },
  langTx: { ...font('sans', 600), fontSize: 11.5, lineHeight: 16.675, color: C.muted },
  counter: { ...font('serif', 800), fontSize: 16, lineHeight: 22, color: INK },
  counterMuted: { ...font('serif', 700), fontSize: 12, color: '#AEB7C3' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingTop: 18,
    paddingRight: 18,
    paddingBottom: 18,
    paddingLeft: 22,
    borderWidth: 1,
    borderColor: '#E1E8F0',
    overflow: 'hidden',
    marginBottom: 16,
  },
  cardBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 5 },
  eyebrow: { ...font('sans', 800), fontSize: 10.5, lineHeight: 15.225, letterSpacing: 1.4, textTransform: 'uppercase', color: '#9AA3AF' },
  frontTx: { ...font('book', 400), fontSize: 20, lineHeight: 28, color: INK, marginTop: 6, marginBottom: 16 },
  frontHi: { ...font('deva', 400), fontSize: 18, lineHeight: 27.9 },
  ansWrap: { borderTopWidth: 1, borderStyle: 'dashed', borderColor: '#E1E8F0', paddingTop: 12 },
  ansHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  ansEyebrow: { ...font('sans', 800), fontSize: 10.5, lineHeight: 15.225, letterSpacing: 1.4, textTransform: 'uppercase', color: '#1F8A5B' },
  flipHint: { ...font('sans', 600), fontSize: 11.5, lineHeight: 16.675, color: '#1B8AD3' },
  backTx: { fontSize: 14.5, lineHeight: 22.475, color: '#3A404B' },
  revealPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#F4F9FE',
    borderWidth: 1,
    borderColor: '#D6E8F7',
  },
  revealTx: { ...font('sans', 700), fontSize: 13.5, lineHeight: 19.575, color: '#1B8AD3' },
  rateLabel: { ...font('sans', 600), fontSize: 12, lineHeight: 17.4, color: C.muted, marginBottom: 8 },
  rateRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  rateBtn: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rateTx: { ...font('sans', 700), fontSize: 13, lineHeight: 18 },
  rateSub: { ...font('sans', 600), fontSize: 10.5, lineHeight: 14, opacity: 0.85, marginTop: 2 },
  emptyBox: { paddingVertical: 24, paddingHorizontal: 16, borderRadius: 16, backgroundColor: '#F5F7FA', marginBottom: 16 },
  emptyTitle: { ...font('serif', 700), fontSize: 17, lineHeight: 23, color: INK, marginBottom: 6 },
  emptyDesc: { fontSize: 13.5, lineHeight: 20, color: C.muted },
  btn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: INK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnTx: { ...font('sans', 700), fontSize: 14.5, color: '#FFFFFF' },
});

export default FlashcardExpandSheet;
