// Source: PrepAssist.html L8140-L8140 (A.pqHist)
// Source: PrepAssist.html L3568-L3572 (.ld-r, .ld-i, .ld-r b / small / em), L4411 (.ld-list), L2724 (.empty)
// "Your attempts": one row per answered question (sheetFrame), or "No questions attempted yet.".
// Computed (reference/android sheet-pqb-attempts, sheet-pqb-attempts-empty):
//   .ld-r   row gap 12, padding 12 0, border-bottom #F1F4F8 (a full-width button)
//   .ld-i   34 x 34 radius 10, #E6F4EA / #2F8A4A (.p) or the inline #FDECEC / #C0392B; icon 16
//   b       Inter 600 13.5px / 19.575px #14161C (block); small inline 11.5px (line box 22.475) #9AA3AF
//   em      Inter Tight 800 16.5px / 23.925px #C0392B (.p #2F8A4A)
//   .empty  padding 40 20, centred, Inter Tight italic (synthesised) 400 15.5px / 22.475px --muted
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Eyebrow, Icon, SheetFrame } from '../../components';
import { pqbAttempts, pqbDailyAnalytics } from '../../screens/practice/logic/pqb';
import { fetchQuestionBankItemById, fetchQuestionBankProgress, type QuestionBankItem } from '../../services/quiz';
import { getActivePqbBank, getLivePqbProgress, setLivePqbProgress } from '../../services/quizHelpers';
import { getCurrentUid, isDemoHarnessMode, isLiveSession } from '../../services/session';
import { getS } from '../../store';
import { font, palettes, Txt } from '../../theme';

const s = StyleSheet.create({
  r: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F1F4F8' },
  i: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  mid: { flex: 1, minWidth: 0 },
  b: { ...font('sans', 600), fontSize: 13.5, lineHeight: 19.575, color: '#14161C' },
  sm: { fontSize: 11.5, lineHeight: 22.475, color: '#9AA3AF' },
  em: { ...font('serif', 800), fontSize: 16.5, lineHeight: 23.925 },
  empty: { ...font('serif', 400, true), paddingVertical: 40, paddingHorizontal: 20, textAlign: 'center', fontSize: 15.5, lineHeight: 22.475, color: palettes.free.muted },
  analyticsBox: { marginBottom: 14, padding: 12, borderRadius: 12, backgroundColor: '#F5F7FA', gap: 8 },
  analyticsHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  pill: { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 8, backgroundColor: '#EAF4FC' },
  pillT: { ...font('sans', 700), fontSize: 11.5, color: '#1B8AD3' },
  dayRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: '#FFFFFF' },
});

function PqbAttemptsSheet(): React.JSX.Element {
  const live = isLiveSession() && !isDemoHarnessMode();
  const [prog, setProg] = useState(() => getLivePqbProgress());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [dayItems, setDayItems] = useState<QuestionBankItem[]>([]);
  const [loadingDay, setLoadingDay] = useState(false);

  useEffect(() => {
    const uid = getCurrentUid();
    if (!live || !uid) return;
    if (Object.keys(prog.solvedByQuestionId).length > 0) return;
    let alive = true;
    fetchQuestionBankProgress(uid)
      .then(fetched => {
        if (!alive) return;
        setLivePqbProgress(fetched);
        setProg({
          solvedByQuestionId: fetched.solvedByQuestionId,
          solvedTimestamps: fetched.solvedTimestamps,
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initial live sync
  }, [live]);

  const rows = pqbAttempts(
    getS().pqb.sel,
    getActivePqbBank(),
    live ? prog.solvedByQuestionId : undefined,
    live ? prog.solvedTimestamps : undefined,
  );
  const dailyBlocks = live ? pqbDailyAnalytics(prog.solvedByQuestionId, prog.solvedTimestamps) : [];
  const totalSolved = dailyBlocks.reduce((sum, b) => sum + b.count, 0);

  const dayReqSeq = React.useRef(0);
  const mountedRef = React.useRef(true);
  React.useEffect(() => () => {
    mountedRef.current = false;
  }, []);

  const openDayQuestions = (dateLabel: string, qids: string[]): void => {
    const seq = ++dayReqSeq.current;
    setSelectedDay(dateLabel);
    setLoadingDay(true);
    Promise.all(qids.slice(0, 15).map(id => fetchQuestionBankItemById(id)))
      .then(list => {
        if (mountedRef.current && dayReqSeq.current === seq) {
          setDayItems(list.filter((x): x is QuestionBankItem => x !== null));
        }
      })
      .catch(() => {
        if (mountedRef.current && dayReqSeq.current === seq) setDayItems([]);
      })
      .finally(() => {
        if (mountedRef.current && dayReqSeq.current === seq) setLoadingDay(false);
      });
  };

  return (
    <SheetFrame title={selectedDay ? `Solved · ${selectedDay}` : 'Your attempts'} testID="sheet.pqbAttempts">
      {live && selectedDay ? (
        <View>
          <Pressable
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 }}
            onPress={() => {
              setSelectedDay(null);
              setDayItems([]);
            }}
          >
            <Icon name="back" size={16} color="#1B8AD3" />
            <Txt style={{ ...font('sans', 700), fontSize: 13, color: '#1B8AD3' }}>Back to Daily Analytics</Txt>
          </Pressable>
          {loadingDay ? (
            <Txt style={s.empty}>Loading solved questions…</Txt>
          ) : dayItems.length === 0 ? (
            <Txt style={s.empty}>No solved items available for this day.</Txt>
          ) : (
            dayItems.map(item => {
              const rec = prog.solvedByQuestionId[item.id];
              const ok = Boolean(rec?.correct);
              return (
                <View key={item.id} style={s.r}>
                  <View style={[s.i, { backgroundColor: ok ? '#E6F4EA' : '#FDECEC' }]}>
                    <Icon name={ok ? 'check' : 'x'} size={16} color={ok ? '#2F8A4A' : '#C0392B'} />
                  </View>
                  <View style={s.mid}>
                    <Txt style={s.b}>{item.topic}</Txt>
                    <Txt style={s.sm} numberOfLines={2}>
                      {item.question}
                    </Txt>
                  </View>
                  <Txt style={[s.em, { color: ok ? '#2F8A4A' : '#C0392B' }]}>{ok ? '+2' : '−0.66'}</Txt>
                </View>
              );
            })
          )}
        </View>
      ) : (
        <>
          {live && dailyBlocks.length > 0 ? (
            <View style={s.analyticsBox} testID="sheet.pqbAttempts.analytics">
              <View style={s.analyticsHead}>
                <Eyebrow>Daily Analytics</Eyebrow>
                <View style={s.pill}>
                  <Txt style={s.pillT}>Total {totalSolved} Solved</Txt>
                </View>
              </View>
              {dailyBlocks.slice(0, 7).map(block => (
                <Pressable
                  key={block.dayStartMs}
                  style={s.dayRow}
                  onPress={() => openDayQuestions(block.dateLabel, block.questionIds)}
                >
                  <View>
                    <Txt style={s.b}>{block.count} Question{block.count === 1 ? '' : 's'} Solved</Txt>
                    <Txt style={s.sm}>{block.dateLabel}</Txt>
                  </View>
                  <Icon name="chev" size={16} color="#9AA3AF" />
                </Pressable>
              ))}
            </View>
          ) : null}
          {rows.length ? (
            <View>
              {rows.map(a => (
                <Pressable key={a.i} style={s.r} onPress={() => act(`pqGo:${a.i}`)} testID={`sheet.pqbAttempts.${a.i}`}>
                  <View style={[s.i, { backgroundColor: a.ok ? '#E6F4EA' : '#FDECEC' }]}>
                    <Icon name={a.ok ? 'check' : 'x'} size={16} color={a.ok ? '#2F8A4A' : '#C0392B'} />
                  </View>
                  <View style={s.mid}>
                    <Txt style={s.b}>{a.title}</Txt>
                    <Txt style={s.sm}>
                      {a.dateLabel ? `${a.dateLabel} · ` : ''}
                      {a.sub}
                    </Txt>
                  </View>
                  <Txt style={[s.em, { color: a.ok ? '#2F8A4A' : '#C0392B' }]}>{a.pts}</Txt>
                </Pressable>
              ))}
            </View>
          ) : (
            <Txt style={s.empty}>No questions attempted yet.</Txt>
          )}
        </>
      )}
    </SheetFrame>
  );
}

export default PqbAttemptsSheet;
