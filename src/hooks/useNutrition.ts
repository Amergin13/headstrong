import { useEffect, useState } from 'react';
import { emptyNutrition } from '../engine/nutrition';
import { loadNutrition, saveNutrition } from '../services/storage';
import { canSeeNutrition, isNutritionCode, loadNutritionUnlock, readNutritionLink, saveNutritionUnlock, type NutritionLink } from '../services/nutritionAccess';
import { usePersistedState } from './usePersistedState';

/**
 * Nutrition's saved data and whether this phone shows it (nutritionAccess.ts). Call it before useLaunchLinks,
 * which clears the address the private link arrives in.
 */
export function useNutrition(signedInId: string | undefined, onUnlocked: () => void) {
  const [data, setData] = usePersistedState(loadNutrition, saveNutrition);
  const [unlock, setUnlock] = useState(loadNutritionUnlock);
  const [planText, setPlanText] = useState<string>();
  const [launchLink] = useState(() => readNutritionLink(window.location.hash));
  const visible = canSeeNutrition(unlock, signedInId);

  useEffect(() => {
    const open = async (link: NutritionLink | undefined) => {
      if (!link || !(await isNutritionCode(link.code))) return;
      const next = { unlocked: true as const, ...(signedInId ? { accountId: signedInId } : {}) };
      saveNutritionUnlock(next);
      setUnlock(next);
      setPlanText(link.plan);
      onUnlocked();
    };
    // The app was already open when the link was tapped.
    const onHashChange = () => {
      const link = readNutritionLink(window.location.hash);
      if (!link) return;
      window.history.replaceState({}, document.title, window.location.pathname);
      void open(link);
    };
    void open(launchLink);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
    // The launch link is used once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The first account signed in after unlocking is the one it stays with.
  useEffect(() => {
    if (!unlock || unlock.accountId || !signedInId) return;
    const bound = { ...unlock, accountId: signedInId };
    saveNutritionUnlock(bound);
    setUnlock(bound);
  }, [unlock, signedInId]);

  return {
    visible,
    data,
    setData,
    planText,
    clearPlanText: () => setPlanText(undefined),
    /** Read it again after something else restored it. */
    reload: () => setData(loadNutrition()),
    /** "Delete all data": nothing left, and the phone needs its link again. */
    reset: () => {
      setData(emptyNutrition());
      setUnlock(undefined);
    },
  };
}
