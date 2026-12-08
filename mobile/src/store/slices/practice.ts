// Practice slice: OWNED BY THE PRACTICE WORKSTREAM (quiz, qbank, pqb, testquiz, engine, tests, history,
// mains, mainsResult, answerbank, answer, pastevals).
// The fields of the prototype's `S` that those views and handlers use, with the prototype's names, plus
// the DOM state the HTML keeps in elements (named with a trailing comment saying which element).
import type { InitialState, StateMv, StateTqLibItem } from '../../data/initialState';
import type { QuizItem } from '../../data/practice';
import type { QuizState } from '../../screens/practice/logic/quiz';

/** Direct single-question seed passed from Syllabus Matrix linked questions into QuizScreen. */
export interface DirectQuestionSeed {
  id?: string;
  questionText?: string;
  question?: string;
  options?: string[];
  optionA?: string;
  optionB?: string;
  optionC?: string;
  optionD?: string;
  correctIndex?: number;
  correctAnswer?: string;
  explanation?: string;
  topic?: string;
  sub?: string;
  pyq?: string;
  st?: string[];
  ask?: string;
}

export type ActiveQuizResumeQuestion = QuizItem & {
  id?: string;
  prompt?: string;
  questionText?: string;
  options?: string[];
  correctIndex?: number;
  explanation?: string;
  subtopic?: string;
};

/** Saved in-progress quiz session persisted under `prepAssistActiveQuiz` for resume/discard. */
export interface ActiveQuizResume {
  id: string;
  attemptId?: string;
  subjectKey?: string;
  topicKey?: string;
  topic: string;
  source: string;
  testSeriesId?: string;
  fromConvert?: boolean;
  questions: ActiveQuizResumeQuestion[];
  answers: Array<number | null>;
  currentIndex: number;
  score?: number;
  durationSec?: number;
  timestamp: number;
}

/** S.pqb (L7650). `sel` maps a question index to the picked option. */
export interface PqbState {
  i: number;
  sel: Record<number, number>;
  lang: string;
  done: number;
  revision?: number;
}

/** S.tq (L7651) */
export interface TqState {
  tab: string;
  file: { n: string; pg: number; sz: string } | null;
  lang: string;
  busy: boolean;
  lib: StateTqLibItem[];
}

/** S.ab (L7656) */
export interface AbState {
  lang: string;
  p: string;
  open: Record<string, boolean>;
}

export interface PracticeSlice {
  /** S.quiz (L5131): null until startQuiz (L6703). */
  quiz: QuizState | null;
  /** Increments on every renderQuiz() (L6711): the HTML rebuilds the quiz page (el.innerHTML), so the screen remounts. */
  quizRender: number;
  /** Increments once a second while S.quiz.timer runs (L6708): the #qzTime text. */
  quizTick: number;
  /** S.mainsQ (L5132) */
  mainsQ: string;
  /** S.pages (L5132) */
  pages: number;
  /** S.pqb (L7650) */
  pqb: PqbState;
  /** Increments on every pqRedraw() (L8094): the pqb page is rebuilt (p.el.innerHTML). */
  pqRender: number;
  /** S.tq (L7651) */
  tq: TqState;
  /** #tqBusy (L8148): -1 = empty; otherwise how many of the four `.tq-s` rows have `.ok`. */
  tqBusyRows: number;
  /** S.mv (L7652-L7655) */
  mv: StateMv;
  /** #mvRun (L8219): -1 = the pen CTA; otherwise how many of the five `.tq-s` rows have `.ok`. */
  mvProcRows: number;
  /** Rows of the mv-proc box, fixed when mvProcess() starts (the fourth depends on S.mv.notes then). */
  mvProcSteps: string[];
  /** entryKey of the mains page that mvProcess() swapped in place to the evaluation report (L8223); 0 = none. */
  mvDone: number;
  /** S.ab (L7656) */
  ab: AbState;
  /** S.mains (created L6657 by the older VIEWS.mains mount; read by A.mPick / mStep / mAdd / mSubmit). */
  mains: { step: number; q: string; pages: number } | undefined;
  /** entryKey of the engine page whose #engGo shows the spinner (A.engineGo L7030); 0 = none. */
  engBusy: number;
  /** `.model.open` of #abModel / #evModel (A.modelOpen L7026). */
  modelOpen: Record<string, boolean>;
  /** Target PQB question ID for Syllabus-to-PQB deep navigation. */
  pqbTargetQuestionId: string | null;
  /** Single linked question seed for direct QuizScreen drill from Syllabus Matrix. */
  quizDirectQuestion: DirectQuestionSeed | null;
  /** Question & paper seed for Mains evaluation launched from Syllabus/Answerbank. */
  mvSeed: { q: string; paper?: string } | null;
  /** Active resumable PDF/test-series quiz state from `prepAssistActiveQuiz`. */
  activeQuizResume: ActiveQuizResume | null;
  /** Per-series paused quiz snapshots so "My test series" always keeps Resume + Re-attempt. */
  seriesPaused: Record<string, ActiveQuizResume>;
  /** Active source filter on Quiz History screen ('all' | 'topic' | 'pdf' | 'pyq' | 'series'). */
  historySourceFilter: string;
}

export function createPracticeSlice(seed: InitialState): PracticeSlice {
  return {
    quiz: seed.quiz,
    quizRender: 0,
    quizTick: 0,
    mainsQ: seed.mainsQ,
    pages: seed.pages,
    pqb: { ...seed.pqb, sel: {} },
    pqRender: 0,
    tq: { ...seed.tq, file: null, lib: seed.tq.lib.map(x => ({ ...x })) },
    tqBusyRows: -1,
    mv: { ...seed.mv },
    mvProcRows: -1,
    mvProcSteps: [],
    mvDone: 0,
    ab: { ...seed.ab, open: {} },
    mains: undefined,
    engBusy: 0,
    modelOpen: {},
    pqbTargetQuestionId: null,
    quizDirectQuestion: null,
    mvSeed: null,
    activeQuizResume: null,
    seriesPaused: {},
    historySourceFilter: 'all',
  };
}
