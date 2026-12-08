// Source: PrepAssist.html L8170-L8174 (A.syOpen, A.sySt, A.syP, A.syReset, A.syTopic, A.syDrill, A.syMains, A.syFilter)
import type { HandlerMap } from '../../../actions/types';
import { closeSheet, openSheet, push, toast } from '../../../navigation/nav';
import { generateQuizAIAPI } from '../../../services/api';
import { CREDIT_COSTS, deductCredit, refundCredit } from '../../../services/credits';
import { fetchAssociatedQuestionsForKeyword, type AssociatedQuestionItem } from '../../../services/keywords';
import { mapBackendQuizToStore, setActiveQuizQuestions } from '../../../services/quizHelpers';
import { getCurrentUid, isDemoHarnessMode, isLiveSession, toFriendlyError } from '../../../services/session';
import { getS, setS } from '../../../store';
import type { DirectQuestionSeed } from '../../../store/slices/practice';
import { findSyllabusConcept } from './syl';

function formatConceptPaper(paper?: string): string | undefined {
  if (!paper) return undefined;
  return paper.replace(/^(GS)(\d)$/i, '$1-$2');
}

let syllabusDrillInFlight = false;

export async function launchSyllabusDrill(
  rawTopicName?: string,
  numQuestions: 5 | 10 = 10,
): Promise<void> {
  if (syllabusDrillInFlight) return;
  const topicName = (rawTopicName || String(getS().sheet.arg || 'Indian Polity')).trim() || 'Indian Polity';
  const count: 5 | 10 = numQuestions === 5 ? 5 : 10;
  const uid = getCurrentUid();
  if (!isLiveSession() || isDemoHarnessMode() || !uid) {
    closeSheet();
    push('quiz');
    toast(count === 5 ? '5-MCQ sprint · 7-min check' : 'AI drill · 10 questions on this topic', 'bolt');
    return;
  }

  syllabusDrillInFlight = true;
  toast(`Preparing ${count}-MCQ drill · ${topicName}…`, 'bolt');
  let charged = false;
  try {
    const dbItems = await fetchAssociatedQuestionsForKeyword(topicName, topicName);
    const mcqs = dbItems.filter(x => x.source !== 'mains_bank' && x.options && x.options.length >= 2);
    if (mcqs.length >= 3) {
      const mapped = mcqs.slice(0, count).map(m => ({
        sub: m.topic || topicName,
        topic: m.topic || topicName,
        pyq: m.sourceLabel,
        q: m.questionText,
        st: [] as string[],
        ask: '',
        o: m.options || ['A', 'B', 'C', 'D'],
        a: m.correctIndex ?? 0,
        ex: m.explanation || 'Syllabus drill question.',
        path: [topicName],
      }));
      setActiveQuizQuestions(mapped, { source: 'syllabus', title: `Syllabus Drill · ${topicName}` });
      setS({ quiz: { i: 0, sel: {}, sub: {}, t0: Date.now(), done: false, showRes: false } });
      closeSheet();
      push('quiz');
      return;
    }

    await deductCredit(uid, CREDIT_COSTS.prelimsAi, `Syllabus Drill · ${topicName}`);
    charged = true;
    const res = await generateQuizAIAPI({
      topic: topicName,
      numQuestions: count,
      language: getS().lang === 'hi' ? 'Hindi' : 'English',
    });
    const qs = mapBackendQuizToStore(res.results, topicName);
    if (qs.length === 0) throw new Error('Could not generate drill questions.');
    setActiveQuizQuestions(qs, { source: 'syllabus', title: `Syllabus Drill · ${topicName}` });
    setS({ quiz: { i: 0, sel: {}, sub: {}, t0: Date.now(), done: false, showRes: false } });
    closeSheet();
    push('quiz');
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('INSUFFICIENT_CREDITS')) {
      openSheet('lowCredits');
    } else {
      if (charged) {
        await refundCredit(uid, CREDIT_COSTS.prelimsAi, 'Syllabus drill failed').catch(() => {});
      }
      toast(toFriendlyError(err), 'x');
    }
  } finally {
    syllabusDrillInFlight = false;
  }
}

export function sySprint(topicName: string): Promise<void> {
  return launchSyllabusDrill(topicName, 5);
}

export function syExam(topicName: string): Promise<void> {
  return launchSyllabusDrill(topicName, 10);
}

export function openLinkedSyllabusQuestion(item: AssociatedQuestionItem, topicName: string): void {
  if (item.source === 'prelims_bank') {
    setS({ pqbTargetQuestionId: item.id });
    closeSheet();
    push('pqb');
    return;
  }

  if (item.source === 'quiz_series') {
    const opts =
      item.options && item.options.length >= 2
        ? item.options
        : [item.optionA || '', item.optionB || '', item.optionC || '', item.optionD || ''].filter(Boolean);
    const correctIdx =
      typeof item.correctIndex === 'number'
        ? item.correctIndex
        : (() => {
            const letter = (item.correctAnswer || 'A').toUpperCase();
            return letter === 'B' ? 1 : letter === 'C' ? 2 : letter === 'D' ? 3 : 0;
          })();
    const direct: DirectQuestionSeed = {
      id: item.id,
      questionText: item.questionText,
      question: item.questionText,
      options: opts,
      optionA: item.optionA,
      optionB: item.optionB,
      optionC: item.optionC,
      optionD: item.optionD,
      correctIndex: correctIdx,
      correctAnswer: item.correctAnswer,
      explanation: item.explanation,
      topic: item.topic || topicName,
      sub: item.topic || topicName,
      pyq: item.sourceLabel,
    };
    setActiveQuizQuestions(
      [
        {
          sub: item.topic || topicName,
          topic: item.topic || topicName,
          pyq: item.sourceLabel,
          q: item.questionText,
          st: [],
          ask: '',
          o: opts.length >= 2 ? opts : ['A', 'B', 'C', 'D'],
          a: correctIdx,
          ex: item.explanation || 'Syllabus linked question.',
          path: [item.topic || topicName],
        },
      ],
      { source: 'syllabus', title: item.topic || topicName },
    );
    setS({
      quizDirectQuestion: direct,
      quiz: { i: 0, sel: {}, sub: {}, t0: Date.now(), done: false, showRes: false },
    });
    closeSheet();
    push('quiz');
    return;
  }

  const concept = findSyllabusConcept(item.topic || topicName);
  const paper = formatConceptPaper(concept?.paper);
  setS({
    mvSeed: {
      q: item.questionText,
      ...(paper ? { paper } : {}),
    },
  });
  closeSheet();
  push('mains');
}

export const syHandlers: HandlerMap = {
  syOpen: i => {
    if (i === undefined) return;
    const idx = Number(i);
    setS(s => ({
      syl: {
        ...s.syl,
        open: { ...s.syl.open, [idx]: !s.syl.open[idx] },
      },
    }));
  },
  sySt: k => {
    if (!k) return;
    setS(s => ({
      syl: {
        ...s.syl,
        st: s.syl.st === k && k !== 'All' ? 'All' : k,
      },
    }));
  },
  syP: p => {
    closeSheet();
    if (!p) return;
    setS(s => ({
      syl: { ...s.syl, p },
    }));
  },
  syReset: () => {
    setS(s => ({
      syl: { ...s.syl, q: '', st: 'All', p: 'All' },
    }));
  },
  syTopic: n => {
    if (n) openSheet('syllabusTopic', { arg: n, tall: true });
  },
  syDrill: arg => {
    let topicArg = arg;
    let count: 5 | 10 = 10;
    if (arg && arg.endsWith('::5')) {
      topicArg = arg.slice(0, -3);
      count = 5;
    } else if (arg && arg.endsWith('::10')) {
      topicArg = arg.slice(0, -4);
      count = 10;
    }
    launchSyllabusDrill(topicArg, count).catch(() => {});
  },
  syMains: arg => {
    const topicName = (arg || String(getS().sheet.arg || '')).trim();
    closeSheet();
    if (!isLiveSession() || isDemoHarnessMode()) {
      push('answerbank');
      return;
    }
    const concept = topicName ? findSyllabusConcept(topicName) : undefined;
    const paper = formatConceptPaper(concept?.paper);
    setS({
      mvSeed: topicName
        ? {
            q: `Examine the UPSC significance and key dimensions of ${topicName}.`,
            ...(paper ? { paper } : {}),
          }
        : null,
    });
    push('mains');
  },
  syFilter: () => {
    openSheet('syllabusFilter');
  },
};
