// Source: PrepAssist.html L6631-L6636 (VIEWS.qbank)
// Source: PrepAssist.html L2787-L2792 (.rb), L3010 (fill colour)
// Computed (reference/android view-qbank, view-qbank-economy):
//   .pg-hero with a .tag (inline colour = the subject; the unrelated `.sw` rule L924 gives the square
//   margin-top 12 and rgb(122,114,98)); h1 margin-top 8
//   .rb rows with the inline grid `1fr 70px 36px`: the label column flexes and holds a block <small>
//   ("N questions", 11.5px / 16.675px --muted); the 70 px track; fill --bad under 55 %, else the subject
//   colour; the shared ::after --brand mark at 70 %. The shared RatioBar has fixed label / value widths and
//   a text-only label, so this row is a private port of `.rb` (see the practice report).
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { act } from '../../actions';
import { Btn, Icon, Tag } from '../../components';
import { INLINE_qbank_L6631, SUBJ } from '../../data';
import { openSheet, toast } from '../../navigation/nav';
import type { ViewDef } from '../../navigation/routes';
import { generateQuizAIAPI } from '../../services/api';
import { getLiveQuizzesList, subscribeLiveHydration } from '../../services/bootstrap';
import { CREDIT_COSTS, deductCredit, refundCredit } from '../../services/credits';
import { fetchPracticeProgress, fetchQuestionBankProgress } from '../../services/quiz';
import {
  getLivePqbProgress,
  getLivePracticeProgress,
  getRecentLiveQuizzes,
  mapBackendQuizToStore,
  matchesQbSubject,
  setActiveQuizQuestions,
  setLivePqbProgress,
  setLivePracticeProgress,
} from '../../services/quizHelpers';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../services/session';
import { fetchUserQuizzes, type QuizAttemptRecord } from '../../services/sync';
import { getS } from '../../store';
import { cssColor, font, palettes, Txt, useTheme } from '../../theme';
import { PgHero, Sec } from './parts/PgHero';
import { ProcBox } from './parts/Proc';

const C = palettes.free;
const s = StyleSheet.create({
  rb: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.rule },
  b: { ...font('sans', 600), flex: 1, fontSize: 13.5, lineHeight: 19.575 },
  sm: { ...font('sans', 400), fontSize: 11.5, lineHeight: 16.675, color: C.muted },
  tr: { width: 70, height: 6, borderRadius: 3, backgroundColor: C.paper3, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3 },
  mark: { position: 'absolute', left: '70%', top: 0, bottom: 0, width: 1 },
  sp: { ...font('sans', 600), width: 36, fontSize: 13.5, lineHeight: 19.575, textAlign: 'right', fontVariant: ['tabular-nums'] },
});

function QbankScreen({ arg }: { arg: string | undefined }): React.JSX.Element {
  const t = useTheme();
  const [busyTopic, setBusyTopic] = useState<string | null>(null);
  const [busyStep, setBusyStep] = useState(0);
  const live = isLiveSession() && !isDemoHarnessMode();
  const [hydr, setHydr] = useState(0);
  const [fetchedQuizzes, setFetchedQuizzes] = useState<QuizAttemptRecord[]>(() =>
    live ? [...getRecentLiveQuizzes(), ...getLiveQuizzesList()] : [],
  );

  useEffect(() => subscribeLiveHydration(() => setHydr(v => v + 1)), []);

  useEffect(() => {
    if (!busyTopic) {
      setBusyStep(0);
      return;
    }
    setBusyStep(0);
    const id = setInterval(() => {
      setBusyStep(prev => (prev < 2 ? prev + 1 : prev));
    }, 1100);
    return () => clearInterval(id);
  }, [busyTopic]);

  useEffect(() => {
    const uid = getCurrentUid();
    if (!live || !uid) return;
    let alive = true;
    Promise.all([fetchUserQuizzes(uid), fetchQuestionBankProgress(uid), fetchPracticeProgress(uid)])
      .then(([quizzes, prog, practiceProg]) => {
        if (!alive) return;
        setFetchedQuizzes(quizzes);
        if (Object.keys(prog.solvedByQuestionId || {}).length > 0) {
          setLivePqbProgress(prog);
        }
        setLivePracticeProgress(practiceProg);
        setHydr(v => v + 1);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [live]);

  const liveQuizzes = useMemo(() => {
    if (!live) return [];
    const byId = new Map<string, QuizAttemptRecord>();
    for (const qz of [...getRecentLiveQuizzes(), ...fetchedQuizzes, ...getLiveQuizzesList()]) {
      if (qz?.id && !byId.has(qz.id)) byId.set(qz.id, qz);
    }
    return Array.from(byId.values());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hydr triggers recomputation on new attempts
  }, [live, fetchedQuizzes, hydr]);

  const sj = SUBJ[arg ?? ''] || SUBJ.polity;
  const c = cssColor(sj.c, t);
  const topics = useMemo(
    () => INLINE_qbank_L6631[arg ?? ''] || ['Topic A', 'Topic B', 'Topic C'],
    [arg],
  );
  const pqbSolved = useMemo(
    () => (live ? Object.values(getLivePqbProgress().solvedByQuestionId || {}) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on hydration/quizzes change
    [live, liveQuizzes, hydr],
  );
  const practiceProg = live ? getLivePracticeProgress() : null;
  const savedAttemptIds = useMemo(
    () => new Set(Object.keys(practiceProg?.quizAttempts || {})),
    [practiceProg],
  );
  const subjKey = arg ?? 'polity';
  const savedSubjTopics = useMemo(
    () => practiceProg?.topics?.[subjKey] || {},
    [practiceProg, subjKey],
  );
  const hasSavedPqbSubj = Boolean(practiceProg?.pqbSubjects?.[subjKey]);

  const mixedStats = useMemo(() => {
    if (!live) return { total: 0, acc: 0 };
    const topicLows = topics.map(tp => tp.toLowerCase());
    let total = 0;
    let correct = 0;
    for (const [tk, bucket] of Object.entries(savedSubjTopics)) {
      const tkLow = tk.toLowerCase();
      if (!topicLows.some(tl => tkLow.includes(tl))) {
        total += bucket.attempted;
        correct += bucket.correct;
      }
    }
    for (const qz of liveQuizzes) {
      if (savedAttemptIds.has(qz.id)) continue;
      const qTopic = (qz.topic || '').toLowerCase();
      const matchesTopicRow = topicLows.some(tl => qTopic.includes(tl));
      if (!matchesTopicRow && matchesQbSubject(qz.topic, subjKey, sj.n)) {
        const answeredLen = Array.isArray(qz.answers)
          ? qz.answers.filter(a => a !== null && a !== undefined).length
          : Object.keys(qz.answers || {}).length;
        const qLen = Array.isArray(qz.questions) ? qz.questions.length : 0;
        total +=
          qz.completed === false
            ? Math.max(answeredLen, qz.totalQuestions || 0)
            : Math.max(qLen, qz.totalQuestions || 0);
        const computedCorrect =
          Array.isArray(qz.answers) && Array.isArray(qz.questions) && qz.questions.length > 0
            ? qz.questions.reduce(
                (acc, item, qi) =>
                  qz.answers[qi] !== null && qz.answers[qi] !== undefined && Number(qz.answers[qi]) === Number(item.a)
                    ? acc + 1
                    : acc,
                0,
              )
            : 0;
        correct += Math.max(Number(qz.score || 0), computedCorrect);
      }
    }
    return { total, acc: total > 0 ? Math.round((correct / total) * 100) : 0 };
  }, [live, liveQuizzes, savedAttemptIds, savedSubjTopics, subjKey, sj.n, topics]);

  const launchTopicQuiz = (topicName: string): void => {
    const uid = getCurrentUid();
    if (!live || !uid) {
      act('quiz');
      return;
    }
    if (busyTopic) return;
    setBusyTopic(topicName);
    toast(`Preparing 10 MCQs on ${topicName}…`, null);
    let charged = false;
    deductCredit(uid, CREDIT_COSTS.prelimsAi, `Question Bank · ${topicName}`)
      .then(() => {
        charged = true;
        return generateQuizAIAPI({
          topic: `${sj.n} - ${topicName}`,
          numQuestions: 10,
          language: getS().lang === 'hi' ? 'Hindi' : 'English',
        });
      })
      .then(res => {
        const qs = mapBackendQuizToStore(res.results, topicName);
        if (qs.length === 0) throw new Error('No questions generated.');
        setActiveQuizQuestions(qs, {
          source: 'qbank',
          title: `${sj.n} · ${topicName}`,
          subjectKey: subjKey,
          topicKey: topicName,
        });
        setBusyTopic(null);
        act('testStart', 'keep');
      })
      .catch(err => {
        setBusyTopic(null);
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('INSUFFICIENT_CREDITS')) openSheet('lowCredits');
        else {
          if (charged) {
            refundCredit(uid, CREDIT_COSTS.prelimsAi, 'Qbank generation failed').catch(() => {});
          }
          toast(toFriendlyError(err), 'x');
        }
      });
  };

  return (
    <>
      <PgHero
        before={
          <Tag color={c} swatch swatchStyle={{ marginTop: 12, backgroundColor: 'rgb(122, 114, 98)' }}>
            Unlimited Question Bank
          </Tag>
        }
        h1Style={{ marginTop: 8 }}
        title={sj.n}
        sub={
          live
            ? 'Practise by topic. Accuracy reflects your live quiz and PQB attempts.'
            : 'Practise by topic. Accuracy is from your last 30 days.'
        }
      />
      <Sec>
        {busyTopic ? (
          <ProcBox
            title={`Preparing ${busyTopic}…`}
            steps={[
              'Selecting UPSC-level questions',
              'Formatting statements & options',
              'Preparing answer explanations',
            ]}
            done={busyStep}
            style={{ marginTop: 12 }}
          />
        ) : (
          <>
            {topics.map((x, i) => {
              let acc = [48, 62, 71, 52, 66, 80][i] || 60;
              let countSub = `${180 + i * 74} questions`;
              if (live) {
                const xLow = x.toLowerCase();
                let quizTotal = 0;
                let quizCorrect = 0;
                for (const [tk, bucket] of Object.entries(savedSubjTopics)) {
                  if (tk.toLowerCase().includes(xLow)) {
                    quizTotal += bucket.attempted;
                    quizCorrect += bucket.correct;
                  }
                }
                for (const qz of liveQuizzes) {
                  if (savedAttemptIds.has(qz.id)) continue;
                  if ((qz.topic || '').toLowerCase().includes(xLow)) {
                    const answeredLen = Array.isArray(qz.answers)
                      ? qz.answers.filter(a => a !== null && a !== undefined).length
                      : Object.keys(qz.answers || {}).length;
                    const qLen = Array.isArray(qz.questions) ? qz.questions.length : 0;
                    quizTotal +=
                      qz.completed === false
                        ? Math.max(answeredLen, qz.totalQuestions || 0)
                        : Math.max(qLen, qz.totalQuestions || 0);
                    const computedCorrect =
                      Array.isArray(qz.answers) && Array.isArray(qz.questions) && qz.questions.length > 0
                        ? qz.questions.reduce(
                            (sum, item, qi) =>
                              qz.answers[qi] !== null &&
                              qz.answers[qi] !== undefined &&
                              Number(qz.answers[qi]) === Number(item.a)
                                ? sum + 1
                                : sum,
                            0,
                          )
                        : 0;
                    quizCorrect += Math.max(Number(qz.score || 0), computedCorrect);
                  } else if (Array.isArray(qz.questions)) {
                    qz.questions.forEach((item, qi) => {
                      const itemMeta = `${item.topic || ''} ${(item.path || []).join(' ')}`.toLowerCase();
                      if (itemMeta.includes(xLow)) {
                        const ans = qz.answers?.[qi];
                        if (ans !== undefined && ans !== null) {
                          quizTotal += 1;
                          if (Number(ans) === Number(item.a)) quizCorrect += 1;
                        }
                      }
                    });
                  }
                }
                const matchingPqb = hasSavedPqbSubj
                  ? []
                  : pqbSolved.filter(r => (r.topic || '').toLowerCase().includes(xLow));
                const total = matchingPqb.length + quizTotal;
                const correct = matchingPqb.filter(r => r.correct).length + quizCorrect;
                acc = total > 0 ? Math.round((correct / total) * 100) : 0;
                countSub = `${total} attempted`;
              }
              return (
                <Pressable key={x} style={s.rb} onPress={() => launchTopicQuiz(x)}>
                  <Txt style={s.b}>
                    {x}
                    {'\n'}
                    <Txt style={s.sm}>{countSub}</Txt>
                  </Txt>
                  <View style={s.tr}>
                    <View style={[s.fill, { width: `${acc}%`, backgroundColor: acc < 55 ? C.bad : c }]} />
                    <View style={[s.mark, { backgroundColor: t.brand }]} />
                  </View>
                  <Txt style={s.sp}>{acc}%</Txt>
                </Pressable>
              );
            })}
            {live && mixedStats.total > 0 && (
              <Pressable style={s.rb} onPress={() => launchTopicQuiz(`${sj.n} Mixed`)}>
                <Txt style={s.b}>
                  {`${sj.n} Mixed`}
                  {'\n'}
                  <Txt style={s.sm}>{`${mixedStats.total} attempted`}</Txt>
                </Txt>
                <View style={s.tr}>
                  <View style={[s.fill, { width: `${mixedStats.acc}%`, backgroundColor: mixedStats.acc < 55 ? C.bad : c }]} />
                  <View style={[s.mark, { backgroundColor: t.brand }]} />
                </View>
                <Txt style={s.sp}>{mixedStats.acc}%</Txt>
              </Pressable>
            )}
            <Btn
              variant="ink"
              wide
              label="Start 10 mixed questions"
              onPress={() => launchTopicQuiz(`${sj.n} Mixed`)}
              style={{ marginTop: 20 }}>
              <Icon name="arrow" color="#FFFFFF" />
            </Btn>
          </>
        )}
      </Sec>
    </>
  );
}

const view: ViewDef = {
  useTitle: arg => (SUBJ[arg ?? ''] || SUBJ.polity).n + ' · Question bank',
  Screen: QbankScreen,
};

export default view;
