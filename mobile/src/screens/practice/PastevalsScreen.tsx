// Source: PrepAssist.html L6626-L6630 (VIEWS.pastevals)
// Source: PrepAssist.html L2615-L2620 (.pe), L2986 (.pe .sc weight)
// Computed (reference/android view-pastevals):
//   h1 span   EB Garamond 500 18px --muted (inline in the 28px heading)
//   .pe       row, centred, gap 14, padding 12 0, border-bottom --rule (inline border-color)
//   .sc       52 round, 1px --rule-2 (inline), #fff, centred; Inter Tight 700 16.5px --muted… the number
//             text; small Inter Tight 700 10.5px, letter-spacing -0.495px, --muted
//   b         Inter 500 14.5px / 21.025px, block; span inline (line box 22.475) 11.5px --muted
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Btn, Icon } from '../../components';
import { PASTEVALS } from '../../data';
import { push, pushRaw } from '../../navigation/nav';
import type { ViewDef } from '../../navigation/routes';
import { getLiveEvaluations, setActiveEvaluation, subscribeLiveHydration } from '../../services/bootstrap';
import { formatDateShort, getCurrentUid, isDemoHarnessMode, isLiveSession } from '../../services/session';
import { fetchUserEvaluations, type MainsEvaluationRecord } from '../../services/sync';
import { font, palettes, Txt } from '../../theme';
import { PgHero, Sec } from './parts/PgHero';

const PASTEVALS_PAGE_SIZE = 20;

const C = palettes.free;
const s = StyleSheet.create({
  pe: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.rule },
  sc: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderColor: C.rule2, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  scT: { ...font('serif', 700), fontSize: 16.5, lineHeight: 23.925, letterSpacing: -0.495, color: C.muted },
  scS: { fontSize: 10.5 },
  mid: { flex: 1 },
  b: { ...font('sans', 500), fontSize: 14.5, lineHeight: 21.025 },
  sp: { fontSize: 11.5, lineHeight: 22.475, color: C.muted },
  h1S: { fontSize: 18, color: C.muted },
  empty: {
    marginTop: 12,
    padding: 20,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: C.rule2,
    gap: 10,
  },
  emptyT: { ...font('serif', 600), fontSize: 17, lineHeight: 23, color: C.ink },
  emptyP: { fontSize: 13.5, lineHeight: 20, color: C.muted },
  moreBtn: { marginTop: 12, alignItems: 'center', justifyContent: 'center', height: 42, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: C.rule2 },
  moreTx: { ...font('sans', 700), fontSize: 13, color: C.ink },
});

function PastevalsScreen(): React.JSX.Element {
  const live = isLiveSession() && !isDemoHarnessMode();
  const [liveEvals, setLiveEvals] = useState<MainsEvaluationRecord[]>(() =>
    live ? getLiveEvaluations() : [],
  );
  const [loading, setLoading] = useState<boolean>(() => live && getLiveEvaluations().length === 0);
  const [visibleLimit, setVisibleLimit] = useState(PASTEVALS_PAGE_SIZE);

  useEffect(() => {
    if (!live) return;
    const unsub = subscribeLiveHydration(() => {
      setLiveEvals(getLiveEvaluations());
    });
    const uid = getCurrentUid();
    if (!uid) {
      setLoading(false);
      return unsub;
    }
    let alive = true;
    fetchUserEvaluations(uid)
      .then(list => {
        if (alive) setLiveEvals(list);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      unsub();
    };
  }, [live]);

  const hasLive = live && liveEvals.length > 0;
  const maxRef = hasLive ? String(Number.isFinite(liveEvals[0].maxScore) && liveEvals[0].maxScore > 0 ? liveEvals[0].maxScore : 15) : '15';
  const targetMax = Number(maxRef) || 15;
  const avg = live
    ? hasLive
      ? (
          liveEvals.reduce((sum, ev) => {
            const sc = Number.isFinite(ev.score) ? ev.score : 0;
            const mx = Number.isFinite(ev.maxScore) && ev.maxScore > 0 ? ev.maxScore : targetMax;
            return sum + (mx === targetMax ? sc : (sc / mx) * targetMax);
          }, 0) / liveEvals.length
        ).toFixed(1)
      : '0'
    : '8.1';

  const visibleLiveEvals = useMemo(() => liveEvals.slice(0, visibleLimit), [liveEvals, visibleLimit]);

  return (
    <>
      <PgHero
        title={
          <>
            {avg} <Txt style={s.h1S}>/ {maxRef} average</Txt>
          </>
        }
        sub={
          live
            ? hasLive
              ? `${liveEvals.length} evaluation${liveEvals.length === 1 ? '' : 's'} synced from your AI Mains workspace.`
              : 'No Mains answers evaluated yet. Submit an answer to see your detailed scorecards.'
            : '12 answers evaluated. Structure has improved; content depth is the next lever.'
        }
      />
      <Sec>
        {live ? (
          hasLive ? (
            <>
              {visibleLiveEvals.map(ev => (
                <Pressable
                  key={ev.id}
                  style={s.pe}
                  onPress={() => {
                    setActiveEvaluation(ev);
                    pushRaw('mainsResult', ev.id);
                  }}>
                  <View style={s.sc}>
                    <Txt style={s.scT}>
                      {Number.isFinite(ev.score) ? ev.score : 0}
                      <Txt style={s.scS}>/{Number.isFinite(ev.maxScore) && ev.maxScore > 0 ? ev.maxScore : 100}</Txt>
                    </Txt>
                  </View>
                  <View style={s.mid}>
                    <Txt style={s.b} numberOfLines={2}>
                      {ev.question}
                    </Txt>
                    <Txt style={s.sp}>
                      {ev.paper} · {formatDateShort(ev.createdAt)}
                    </Txt>
                  </View>
                  <Icon name="chev" color={C.ink} />
                </Pressable>
              ))}
              {liveEvals.length > visibleLiveEvals.length ? (
                <Pressable
                  style={s.moreBtn}
                  onPress={() => setVisibleLimit(v => v + PASTEVALS_PAGE_SIZE)}
                  testID="pastevals.loadMore">
                  <Txt style={s.moreTx}>{`Show more (${liveEvals.length - visibleLiveEvals.length} remaining)`}</Txt>
                </Pressable>
              ) : null}
            </>
          ) : (
            <View style={s.empty} testID="pastevals.empty">
              <Txt style={s.emptyT}>{loading ? 'Syncing your evaluations…' : 'No past evaluations yet'}</Txt>
              <Txt style={s.emptyP}>
                {loading
                  ? 'Checking your synced AI Mains reports.'
                  : 'Write or upload a handwritten Mains answer to receive an examiner-style rubric scorecard.'}
              </Txt>
              {!loading ? (
                <Btn variant="ink" wide icon="pen" label="Evaluate an answer" onPress={() => push('mains')} />
              ) : null}
            </View>
          )
        ) : (
          PASTEVALS.map((e, i) => (
            <Pressable key={e.t} style={s.pe} onPress={() => act(i === 0 ? 'push:mainsResult' : 'toast:Evaluation report would open here')}>
              <View style={s.sc}>
                <Txt style={s.scT}>
                  {e.s}
                  <Txt style={s.scS}>/{e.of}</Txt>
                </Txt>
              </View>
              <View style={s.mid}>
                <Txt style={s.b}>{e.t}</Txt>
                <Txt style={s.sp}>
                  {e.p} · {e.d}
                </Txt>
              </View>
              <Icon name="chev" color={C.ink} />
            </Pressable>
          ))
        )}
      </Sec>
    </>
  );
}

const view: ViewDef = {
  useTitle: () => 'Past evaluations',
  Screen: PastevalsScreen,
};

export default view;
