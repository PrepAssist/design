// Source: PrepAssist.html L6607-L6612 (VIEWS.history)
// Source: PrepAssist.html L2931-L2935 (.slot, .tm, .bx), L3067
// Computed (reference/android view-history): the chart is the inline SVG (viewBox 0 0 340 170, width 100 %:
// 372 x 186); .slot two columns 52 / 1fr gap 12, padding 10 0, border-bottom --rule; .tm 12.5px / 18.125px
// --muted, padding-top 3; .bx 3px left border (--brand inline), padding 2 0 2 12, row space-between;
// b Inter 600 14.5px / 21.025px; small Inter 600 12.5px --ink (inline style), line box 21.025.
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path, Polyline, Text as SvgText } from 'react-native-svg';
import { drillWeakTopic } from '../../actions/practice';
import { ChipGroup, Eyebrow, Icon } from '../../components';
import type { ViewDef } from '../../navigation/routes';
import { getLiveQuizzesList, subscribeLiveHydration } from '../../services/bootstrap';
import {
  computeWeakAreas,
  getLivePqbProgress,
  getRecentLiveQuizzes,
} from '../../services/quizHelpers';
import { getCurrentUid, formatDateShort, isDemoHarnessMode, isLiveSession } from '../../services/session';
import { fetchUserQuizzes, type QuizAttemptRecord } from '../../services/sync';
import { setS, useStore } from '../../store';
import { font, palettes, Txt, useTheme } from '../../theme';
import { PgHero, Sec } from './parts/PgHero';

const C = palettes.free;
const H = [52, 58, 62, 60, 67, 71, 74];
const inter = font('sans', 400).fontFamily;
const SOURCE_FILTERS = [
  ['all', 'All Sources'],
  ['topic', 'AI Prelims'],
  ['pyq', 'Question Bank'],
  ['pdf', 'PDF Quiz'],
  ['series', 'Test Series'],
] as const;

const s = StyleSheet.create({
  slot: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.rule },
  tm: { width: 52, fontSize: 12.5, lineHeight: 18.125, color: C.muted, paddingTop: 3, fontVariant: ['tabular-nums'] },
  bx: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', borderLeftWidth: 3, paddingVertical: 2, paddingLeft: 12 },
  b: { ...font('sans', 600), fontSize: 14.5, lineHeight: 21.025, flexShrink: 1 },
  sm: { ...font('sans', 600), fontSize: 12.5, lineHeight: 21.025, color: C.ink },
  h1S: { fontSize: 18, color: C.muted },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  kpiCard: { flexGrow: 1, minWidth: '45%', padding: 12, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: C.rule },
  kpiVal: { ...font('serif', 700), fontSize: 22, lineHeight: 28, color: C.ink },
  kpiLab: { ...font('sans', 700), fontSize: 10.5, lineHeight: 15, textTransform: 'uppercase', letterSpacing: 0.7, color: C.muted, marginTop: 2 },
  weakCard: { marginTop: 18, padding: 14, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: C.rule, gap: 10 },
  weakRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.rule },
  drillBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#EAF4FC' },
  drillT: { ...font('sans', 700), fontSize: 12, color: '#1B8AD3' },
  empty: { paddingVertical: 24, textAlign: 'center', fontSize: 14, color: C.muted },
});

function Chart({ points }: { points: number[] }): React.JSX.Element {
  const t = useTheme();
  const [w, setW] = useState(0);
  const series = points.length >= 2 ? points.slice(-7) : points.length === 1 ? [points[0], points[0]] : [];
  if (series.length === 0) return <View />;
  const step = series.length > 1 ? 288 / (series.length - 1) : 48;
  const pts = series.map((v, i) => `${20 + i * step},${Math.max(20, Math.min(145, 150 - (v - 40) * 3.2))}`).join(' ');
  return (
    <View onLayout={e => setW(e.nativeEvent.layout.width)}>
      {w ? (
        <Svg width={w} height={(w * 170) / 340} viewBox="0 0 340 170">
          <G stroke={C.rule}>
            {[50, 90, 130].map(y => (
              <Path key={y} d={`M10 ${y}H330`} />
            ))}
          </G>
          <Polyline points={pts} fill="none" stroke={t.brand} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          {series.map((v, i) => {
            const cy = Math.max(20, Math.min(145, 150 - (v - 40) * 3.2));
            return (
              <G key={i}>
                <Circle cx={20 + i * step} cy={cy} r={4} fill={C.paper} stroke={t.brand} strokeWidth={2} />
                <SvgText x={20 + i * step} y={cy - 10} textAnchor="middle" fontSize={10} fill={C.ink2} fontFamily={inter}>
                  {String(v)}
                </SvgText>
              </G>
            );
          })}
          <SvgText x={10} y={166} fontSize={10} fill={C.muted} fontFamily={inter}>
            Earlier
          </SvgText>
          <SvgText x={330} y={166} textAnchor="end" fontSize={10} fill={C.muted} fontFamily={inter}>
            Today
          </SvgText>
        </Svg>
      ) : null}
    </View>
  );
}

function HistoryScreen(): React.JSX.Element {
  const t = useTheme();
  const live = isLiveSession() && !isDemoHarnessMode();
  const sourceFilter = useStore(st => st.historySourceFilter) || 'all';
  const [hydr, setHydr] = useState(0);
  const [liveQuizzes, setLiveQuizzes] = useState<QuizAttemptRecord[]>(() =>
    live ? [...getRecentLiveQuizzes(), ...getLiveQuizzesList()] : [],
  );

  useEffect(() => subscribeLiveHydration(() => setHydr(v => v + 1)), []);

  useEffect(() => {
    const uid = getCurrentUid();
    if (!live || !uid) return;
    let alive = true;
    fetchUserQuizzes(uid)
      .then(list => {
        if (!alive) return;
        const merged = [...getRecentLiveQuizzes(), ...list].filter(
          (q, idx, arr) => q.completed !== false && arr.findIndex(x => x.id === q.id) === idx,
        );
        setLiveQuizzes(merged);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [live]);

  const filteredLive = useMemo(() => {
    if (!live || hydr < 0) return [];
    return [...getRecentLiveQuizzes(), ...liveQuizzes].filter(
      (q, idx, arr) =>
        q.completed !== false &&
        arr.findIndex(x => x.id === q.id) === idx &&
        (sourceFilter === 'all' || q.source === sourceFilter),
    );
  }, [live, hydr, liveQuizzes, sourceFilter]);

  const rows: Array<[string, string, string]> = live
    ? filteredLive.slice(0, 20).map(q => [
        q.topic || 'UPSC Quiz',
        `${q.score}/${Math.max(1, q.totalQuestions || (Array.isArray(q.questions) ? q.questions.length : 0) || 1)}`,
        formatDateShort(q.createdAt),
      ])
    : [
        ['Polity · Writs', '8/10', '20 Oct'],
        ['Prelims Test 11 · Modern History', '68/100', '18 Oct'],
        ['Economy · Inflation', '6/10', '16 Oct'],
        ['Environment · Wetlands', '7/10', '14 Oct'],
        ['Full-Length Mock 3', '94/200', '11 Oct'],
      ];

  const accuracies = live
    ? [...filteredLive]
        .slice(0, 7)
        .reverse()
        .map(q => Math.round((q.score / Math.max(1, q.totalQuestions || (Array.isArray(q.questions) ? q.questions.length : 0) || 1)) * 100))
    : H;

  const totalTests = filteredLive.length;
  const totalQuestions = filteredLive.reduce((sum, q) => sum + Math.max(0, q.totalQuestions || (Array.isArray(q.questions) ? q.questions.length : 0) || 0), 0);
  const totalCorrect = filteredLive.reduce((sum, q) => sum + Math.max(0, Number(q.score || 0)), 0);
  const totalMissed = Math.max(0, totalQuestions - totalCorrect);
  const avg = live
    ? totalQuestions > 0
      ? Math.round((totalCorrect / totalQuestions) * 100)
      : 0
    : 71;

  const weakAreas = useMemo(
    () => (live ? computeWeakAreas(filteredLive, getLivePqbProgress()) : []),
    [live, filteredLive],
  );
  const filterIdx = Math.max(0, SOURCE_FILTERS.findIndex(([k]) => k === sourceFilter));

  return (
    <>
      <PgHero
        title={
          <>
            {avg}% <Txt style={s.h1S}>avg. accuracy</Txt>
          </>
        }
        sub={
          live
            ? totalTests > 0
              ? `${totalTests} synced quiz attempt${totalTests === 1 ? '' : 's'} tracked across ${totalQuestions} questions.`
              : 'No quiz attempts yet. Complete an AI Prelims, PQB, or PDF quiz to track your progress.'
            : 'Up 9 points in 30 days. Writs and Economy still pull the average down.'
        }
      />
      <Sec>
        {live ? (
          <>
            <View style={s.kpiGrid}>
              <View style={s.kpiCard}>
                <Txt style={s.kpiVal}>{totalTests}</Txt>
                <Txt style={s.kpiLab}>Exams</Txt>
              </View>
              <View style={s.kpiCard}>
                <Txt style={s.kpiVal}>{avg}%</Txt>
                <Txt style={s.kpiLab}>Accuracy</Txt>
              </View>
              <View style={s.kpiCard}>
                <Txt style={[s.kpiVal, { color: C.ok }]}>{totalCorrect}</Txt>
                <Txt style={s.kpiLab}>Correct</Txt>
              </View>
              <View style={s.kpiCard}>
                <Txt style={[s.kpiVal, { color: C.bad }]}>{totalMissed}</Txt>
                <Txt style={s.kpiLab}>Missed</Txt>
              </View>
            </View>
            <View style={{ marginBottom: 14 }}>
              <ChipGroup
                mode="one"
                items={SOURCE_FILTERS.map(([, label]) => label)}
                initial={[filterIdx]}
                onChange={idx => setS({ historySourceFilter: SOURCE_FILTERS[idx]?.[0] || 'all' })}
                testID="history.sourceFilter"
              />
            </View>
          </>
        ) : null}
        <Chart points={accuracies} />
        {live && rows.length === 0 ? (
          <Txt style={s.empty}>No historical data found for this filter yet.</Txt>
        ) : (
          rows.map((x, idx) => (
            <View key={`${x[0]}.${idx}`} style={s.slot}>
              <Txt style={s.tm}>{x[2]}</Txt>
              <View style={[s.bx, { borderLeftColor: t.brand }]}>
                <Txt style={s.b}>{x[0]}</Txt>
                <Txt style={s.sm}>{x[1]}</Txt>
              </View>
            </View>
          ))
        )}
        {live && weakAreas.length > 0 ? (
          <View style={s.weakCard} testID="history.weakAreas">
            <Eyebrow>Weak areas breakdown</Eyebrow>
            {weakAreas.slice(0, 8).map(stat => {
              const badgeColor =
                stat.tier === 'weak' ? C.bad : stat.tier === 'developing' ? '#E8890C' : C.ok;
              const tierLabel =
                stat.tier === 'weak' ? 'Weak (<60%)' : stat.tier === 'developing' ? 'Developing (60–79%)' : 'Strong (≥80%)';
              return (
                <View key={stat.topic} style={s.weakRow}>
                  <View style={{ flex: 1 }}>
                    <Txt style={s.b}>{stat.topic}</Txt>
                    <Txt style={{ fontSize: 12, color: badgeColor }}>
                      {stat.accuracy}% · {stat.correct}/{stat.total} · {tierLabel}
                    </Txt>
                  </View>
                  <Pressable
                    style={s.drillBtn}
                    onPress={() => drillWeakTopic(stat.topic).catch(() => {})}
                    testID={`history.drill.${stat.topic}`}
                  >
                    <Icon name="refresh" size={13} color="#1B8AD3" />
                    <Txt style={s.drillT}>Drill</Txt>
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : null}
      </Sec>
    </>
  );
}

const view: ViewDef = {
  useTitle: () => 'Quiz history',
  Screen: HistoryScreen,
};

export default view;
