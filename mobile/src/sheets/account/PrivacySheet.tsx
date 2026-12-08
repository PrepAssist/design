// Source: PrepAssist.html L6932-L6932 (SHEETS.privacy)
// Computed from reference/android/sheet-privacy. Rows are the private .set copy (SetRow.tsx).
import React from 'react';
import { act } from '../../actions';
import { SheetFrame } from '../../components';
import {
  persistPreferenceValue,
  requestUserDataExport,
} from '../../services/accountHelpers';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import { useStore } from '../../store';
import { SetBtn, SetTog } from './SetRow';

const ROWS: [string, boolean, 'privacyImprove' | 'privacyLeaderboard' | 'privacyRecs'][] = [
  ['Use my answers to improve evaluations', true, 'privacyImprove'],
  ['Show me on the weekly leaderboard', false, 'privacyLeaderboard'],
  ['Personalised recommendations', true, 'privacyRecs'],
];

function PrivacySheet(): React.JSX.Element {
  const me = useStore(s => s.me);
  const live = isLiveSession() && !isDemoHarnessMode();
  return (
    <SheetFrame title="Privacy" testID="sheet.privacy">
      {ROWS.map(([l, on, key], i) => (
        <SetTog
          key={l}
          label={l}
          initial={on}
          value={live ? (me[key] ?? on) : undefined}
          onToggle={
            live
              ? next => persistPreferenceValue(key, next)
              : undefined
          }
          testID={`sheet.privacy.tog.${i}`}
        />
      ))}
      <SetBtn
        icon="share"
        label="Download my data"
        onPress={() => {
          requestUserDataExport().catch(() => {});
        }}
        testID="sheet.privacy.export"
      />
      <SetBtn
        icon="x"
        label="Delete account"
        red
        onPress={() =>
          live
            ? act('delAsk')
            : act('toast:Account deletion would require confirmation')
        }
        testID="sheet.privacy.delete"
      />
    </SheetFrame>
  );
}

export default PrivacySheet;
