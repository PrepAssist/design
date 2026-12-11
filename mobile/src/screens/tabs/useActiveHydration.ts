import { useEffect, useRef, useState } from 'react';
import { subscribeLiveHydration } from '../../services/bootstrap';
import { useTabActive } from '../../shell/TabHost';

/**
 * Subscribes to live hydration updates while the tab is active.
 * Off-screen hidden tabs record a dirty flag without re-rendering and reconcile once on refocus.
 */
export function useActiveHydration(enabled = true): number {
  const isActive = useTabActive();
  const [tick, setTick] = useState(0);
  const dirtyRef = useRef(false);
  const wasActiveRef = useRef(isActive);

  useEffect(() => {
    if (!enabled) return;
    if (!isActive) {
      wasActiveRef.current = false;
      return subscribeLiveHydration(() => {
        dirtyRef.current = true;
      });
    }
    if (!wasActiveRef.current && dirtyRef.current) {
      dirtyRef.current = false;
      setTick(t => t + 1);
    }
    wasActiveRef.current = true;
    return subscribeLiveHydration(() => setTick(t => t + 1));
  }, [enabled, isActive]);

  return tick;
}
