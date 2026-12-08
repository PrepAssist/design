// Source: PrepAssist.html L6931-L6931 (SHEETS.settings)
// Computed from reference/android/sheet-settings. Rows are the private .set copy (SetRow.tsx).
import React, { useEffect, useState } from 'react';
import { act } from '../../actions';
import { SheetFrame } from '../../components';
import {
  clearOfflineAppCache,
  formatCacheBytes,
  persistPreferenceValue,
} from '../../services/accountHelpers';
import { getCacheSizeBytes } from '../../services/cacheManager';
import { isDemoHarnessMode, isLiveSession } from '../../services/session';
import { useStore } from '../../store';
import { SetBtn, SetTog } from './SetRow';

const ROWS: [string, boolean, 'push' | 'wifi' | 'bigText' | 'motion' | 'darkMode'][] = [
  ['Notifications', true, 'push'],
  ['Download lectures on Wi-Fi only', true, 'wifi'],
  ['Larger reading text', false, 'bigText'],
  ['Reduce motion', false, 'motion'],
  ['Dark reading mode at night', false, 'darkMode'],
];

function SettingsSheet(): React.JSX.Element {
  const me = useStore(s => s.me);
  const live = isLiveSession() && !isDemoHarnessMode();
  const [cacheBytes, setCacheBytes] = useState<number | null>(null);
  const [clearedCache, setClearedCache] = useState(false);

  useEffect(() => {
    if (!live) return;
    let alive = true;
    getCacheSizeBytes()
      .then(bytes => {
        if (alive) setCacheBytes(bytes);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [live]);

  const cacheLabel = live
    ? clearedCache
      ? '0 MB'
      : cacheBytes === null
        ? 'Clear cache'
        : formatCacheBytes(cacheBytes)
    : clearedCache
      ? '0 MB'
      : '312 MB';

  return (
    <SheetFrame title="Settings" testID="sheet.settings">
      {ROWS.map(([l, on, key], i) => (
        <SetTog
          key={l}
          label={l}
          initial={on}
          value={live ? (key === 'darkMode' ? (me.darkMode ?? on) : me[key]) : undefined}
          onToggle={
            live
              ? next =>
                  key === 'darkMode'
                    ? persistPreferenceValue('darkMode', next)
                    : act('meTog', key)
              : undefined
          }
          testID={`sheet.settings.tog.${i}`}
        />
      ))}
      <SetBtn
        icon="refresh"
        label="Clear downloaded content"
        small={cacheLabel}
        onPress={() => {
          clearOfflineAppCache('sheet')
            .then(() => {
              setClearedCache(true);
              setCacheBytes(0);
            })
            .catch(() => {});
        }}
        testID="sheet.settings.clear"
      />
    </SheetFrame>
  );
}

export default SettingsSheet;
