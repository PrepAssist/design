// Source: PrepAssist.html L6591-L6600 (VIEWS.engine)
// Source: PrepAssist.html L7030-L7030 (A.engineGo), L7035-L7036 (chipToggle, chipOne)
// Computed (reference/android view-engine, view-engine-building): .pg-hero / .sec (parts/PgHero), .fldlab,
// .opt-row of .chip (shared), .why margin-top 4 (parts/Why), #engGo .btn-brand.btn-wide; while building, the
// button holds `.spin` and " Building your test…".
import React, { useEffect, useState } from 'react';
import { act } from '../../actions';
import { Btn, ChipGroup, FldLab, OptRow } from '../../components';
import { SUBJ } from '../../data';
import type { ViewDef, ViewProps } from '../../navigation/routes';
import { getLiveQuizzesList, subscribeLiveHydration } from '../../services/bootstrap';
import {
  computeWeakAreas,
  getEngineConfig,
  getLivePqbProgress,
  getRecentLiveQuizzes,
  setEngineConfig,
} from '../../services/quizHelpers';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import { useStore } from '../../store';
import { PgHero, Sec } from './parts/PgHero';
import { Spin } from './parts/Spin';
import { Why } from './parts/Why';
import { font, Txt } from '../../theme';

/** the .btn label (Btn draws `label` before its children; here the spinner comes first) */
const busyT = { ...font('sans', 600), fontSize: 15.5, lineHeight: 22.475, color: '#FFFFFF', textAlign: 'center' as const };

const ENG_SUBJS = Object.values(SUBJ).slice(0, 7).map(x => x.n);
const ENG_DIFFS = ['Foundation', 'UPSC level', 'Tougher than UPSC'];
const ENG_COUNTS_DEMO = ['10', '25', '50', '100'];
const ENG_COUNTS_LIVE = ['5', '10', '15', '20'];
const ENG_SRCS = ['PYQs 2013–2025', 'AI-generated', 'Mixed'];
const ENG_LANGS = ['English', 'Hindi'] as const;

function EngineScreen({ entryKey }: ViewProps): React.JSX.Element {
  const [, setHydr] = useState(0);
  useEffect(() => subscribeLiveHydration(() => setHydr(v => v + 1)), []);
  const busy = useStore(s => s.engBusy === entryKey);
  const storeLang = useStore(s => s.lang);
  const live = isLiveSession() && !isDemoHarnessMode();
  const ENG_COUNTS = live ? ENG_COUNTS_LIVE : ENG_COUNTS_DEMO;
  const cfg = getEngineConfig();
  const initSubjs = cfg.subjects.map(s => ENG_SUBJS.indexOf(s)).filter(i => i >= 0);
  const initDiff = Math.max(0, ENG_DIFFS.indexOf(cfg.difficulty));
  const rawCountIdx = ENG_COUNTS.indexOf(String(cfg.numQuestions));
  const initCount = rawCountIdx >= 0 ? rawCountIdx : live ? 1 : 0;
  const initSrc = Math.max(0, ENG_SRCS.indexOf(cfg.source));
  const activeLang: 'English' | 'Hindi' = cfg.language || (storeLang === 'hi' ? 'Hindi' : 'English');
  const initLang = ENG_LANGS.indexOf(activeLang) >= 0 ? ENG_LANGS.indexOf(activeLang) : 0;

  const mergedQuizzes = live
    ? [...getRecentLiveQuizzes(), ...getLiveQuizzesList()].filter(
        (q, idx, arr) => arr.findIndex(x => x.id === q.id) === idx,
      )
    : [];
  const weakAreas = live ? computeWeakAreas(mergedQuizzes, getLivePqbProgress()) : [];
  const topWeak = weakAreas.filter(w => w.tier === 'weak').slice(0, 3);
  const whyCopy = !live
    ? 'Writs (48%), Emergency provisions (52%) and Monetary policy (55%) are your weakest areas this month. They’ll make up 60% of this test.'
    : topWeak.length > 0
      ? `${topWeak.map(w => `${w.label} (${w.accuracy}%)`).join(', ')} ${topWeak.length === 1 ? 'is' : 'are'} your weakest area${topWeak.length === 1 ? '' : 's'} right now. Questions will prioritize these topics.`
      : weakAreas.length > 0
        ? `Your tracked topics average ${Math.round(weakAreas.reduce((a, b) => a + b.accuracy, 0) / weakAreas.length)}% accuracy. Select subjects above to drill targeted MCQs.`
        : 'Complete a quiz or PQB set so the engine can identify your weak areas and weight future tests automatically.';

  return (
    <>
      <PgHero title="Build a test around your gaps" sub="Questions are weighted toward topics where your accuracy is lowest." />
      <Sec>
        <FldLab>Subjects</FldLab>
        <OptRow>
          <ChipGroup
            mode="toggle"
            items={ENG_SUBJS}
            initial={initSubjs.length ? initSubjs : [0, 1]}
            onChange={(_i, on) => setEngineConfig({ subjects: on.map(idx => ENG_SUBJS[idx]).filter(Boolean) })}
            testID="engine.subj"
          />
        </OptRow>
        <FldLab>Difficulty</FldLab>
        <OptRow>
          <ChipGroup
            mode="one"
            items={ENG_DIFFS}
            initial={[initDiff]}
            onChange={i => setEngineConfig({ difficulty: ENG_DIFFS[i] || 'UPSC level' })}
          />
        </OptRow>
        <FldLab>Number of questions</FldLab>
        <OptRow>
          <ChipGroup
            mode="one"
            items={ENG_COUNTS}
            initial={[initCount]}
            onChange={i => setEngineConfig({ numQuestions: Number(ENG_COUNTS[i]) || 10 })}
          />
        </OptRow>
        <FldLab>Source</FldLab>
        <OptRow>
          <ChipGroup
            mode="one"
            items={ENG_SRCS}
            initial={[initSrc]}
            onChange={i => setEngineConfig({ source: ENG_SRCS[i] || 'Mixed' })}
          />
        </OptRow>
        {live ? (
          <>
            <FldLab>Language</FldLab>
            <OptRow>
              <ChipGroup
                mode="one"
                items={[...ENG_LANGS]}
                initial={[initLang]}
                onChange={i => setEngineConfig({ language: ENG_LANGS[i] || 'English' })}
                testID="engine.lang"
              />
            </OptRow>
          </>
        ) : null}
        <Why title="The engine noticed" style={{ marginTop: 4 }}>
          {whyCopy}
        </Why>
        {busy ? (
          <Btn variant="brand" wide onPress={() => act('engineGo')} testID="engine.go">
            <Spin />
            <Txt style={busyT}>Building your test…</Txt>
          </Btn>
        ) : (
          <Btn variant="brand" wide icon="bolt" label="Generate test" onPress={() => act('engineGo')} testID="engine.go" />
        )}
      </Sec>
    </>
  );
}

const view: ViewDef = {
  useTitle: () => 'AI Prelims Engine',
  Screen: EngineScreen,
};

export default view;
