// Source: PrepAssist.html L6925-L6926 (SHEETS.prefs)
// Computed from reference/android/sheet-prefs: .fldlab, .opt-row of .chip (chipOne), .set rows with .tog.
import React from 'react';
import { act } from '../../actions';
import { ChipGroup, FldLab, OptRow, SheetFrame } from '../../components';
import { persistPreferenceValue } from '../../services/accountHelpers';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import { useStore } from '../../store';
import { SetTog } from './SetRow';

const GOALS = ['4 h', '6 h', '8 h', '10 h'] as const;
const PAPERS = ['The Hindu', 'Indian Express', 'Times of India'] as const;
const TOGS: [string, boolean, 'plan7' | 'nudges' | 'weeklySummary' | 'quietHours'][] = [
  ['Morning plan reminder · 7:00', true, 'plan7'],
  ['Revision nudges', true, 'nudges'],
  ['Weekly progress summary', true, 'weeklySummary'],
  ['Quiet hours 23:00–6:00', false, 'quietHours'],
];

function PrefsSheet(): React.JSX.Element {
  const me = useStore(s => s.me);
  const live = isLiveSession() && !isDemoHarnessMode();
  const goalIdx = Math.max(0, GOALS.indexOf((me.studyGoal || '6 h') as (typeof GOALS)[number]));
  const paperIdx = Math.max(
    0,
    PAPERS.indexOf((me.preferredPaper || 'The Hindu') as (typeof PAPERS)[number]),
  );
  return (
    <SheetFrame title="Study preferences" testID="sheet.prefs">
      <FldLab>Daily study goal</FldLab>
      <OptRow>
        <ChipGroup
          items={GOALS}
          mode="one"
          initial={[live ? goalIdx : 1]}
          onChange={i => {
            if (live) persistPreferenceValue('studyGoal', GOALS[i]);
          }}
          testID="sheet.prefs.goal"
        />
      </OptRow>
      <FldLab>Newspaper source</FldLab>
      <OptRow>
        <ChipGroup
          items={PAPERS}
          mode="one"
          initial={[live ? paperIdx : 0]}
          onChange={i => {
            if (live) persistPreferenceValue('preferredPaper', PAPERS[i]);
          }}
          testID="sheet.prefs.paper"
        />
      </OptRow>
      {TOGS.map(([l, on, key], i) => (
        <SetTog
          key={l}
          label={l}
          initial={on}
          value={
            live
              ? key === 'plan7' || key === 'nudges'
                ? me[key]
                : (me[key] ?? on)
              : undefined
          }
          onToggle={
            live
              ? next =>
                  key === 'plan7' || key === 'nudges'
                    ? act('meTog', key)
                    : persistPreferenceValue(key, next)
              : undefined
          }
          testID={`sheet.prefs.tog.${i}`}
        />
      ))}
    </SheetFrame>
  );
}

export default PrefsSheet;
