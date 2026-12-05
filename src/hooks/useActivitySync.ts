import { DAY_MS } from '../utils/date';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BiometricLog, UserProfile, WorkoutSession } from '../engine/types';
import {
  ActivityLog,
  ActivityType,
  DetectedActivity,
  SOURCE_LABELS,
  createManualActivity,
  describeActivity,
  mergeDetectedActivities,
  qualifiesAsActiveDay,
  trimLiftingOverlap,
} from '../engine/activeDays';
import {
  LOOKBACK_DAYS,
  exchangeStravaCode,
  fetchStravaActivities,
  fetchWhoopActivities,
  onStravaTokensRefreshed,
  toDetectedActivities,
} from '../services/activitySources';
import {
  DailyStepRecord,
  HealthConnectBiometricsResult,
  HealthConnectStatus,
  getHealthConnectStatus,
  onHealthConnectStatus,
  readHealthConnectBiometricsWithProfile,
  readHealthConnectSessions,
  readHealthConnectSteps,
  startHealthConnectBridge,
} from '../services/healthConnectBridge';
import {
  extractHealthConnectDemographics,
  mergeHealthConnectProfile,
} from '../services/healthConnectProfile';
import { mergeDailySteps, mergeHealthConnectBiometrics } from '../services/wearableSyncService';
import { loadDismissedActivityIds, saveDismissedActivityIds } from '../services/storage';
import { trackMetric } from '../services/telemetry';

const RESYNC_MS = 10 * 60 * 1000;
const LOOKBACK_MS = LOOKBACK_DAYS * DAY_MS;
// Use the full 29-day Health Connect window for biometrics so infrequent records like height aren't missed.
const HEALTH_CONNECT_BIOMETRICS_LOOKBACK_MS = 29 * DAY_MS;

interface ActivitySyncDeps {
  profile: UserProfile;
  setProfile: React.Dispatch<React.SetStateAction<UserProfile>>;
  activities: ActivityLog[];
  setActivities: React.Dispatch<React.SetStateAction<ActivityLog[]>>;
  setBiometrics?: React.Dispatch<React.SetStateAction<BiometricLog[]>>;
  workouts: WorkoutSession[];
  notify: (message: string, tag: string) => void;
}

/**
 * Active days: manual logging, plus workouts found automatically on Fitbit / Pixel Watch, Whoop,
 * Strava and Health Connect. Runs when the app opens and when it comes back to the foreground.
 */
export function useActivitySync({ profile, setProfile, activities, setActivities, setBiometrics, workouts, notify }: ActivitySyncDeps) {
  const [hcStatus, setHcStatus] = useState<HealthConnectStatus>(getHealthConnectStatus());
  const [syncing, setSyncing] = useState(false);
  const lastSyncRef = useRef(0);
  const latest = useRef({ profile, workouts, activities });
  latest.current = { profile, workouts, activities };
  // App passes a new notify each render. Held here so a render can't restart the sync: repeated syncs
  // waste requests, and a burst of refreshes can break a Whoop sign-in (each refresh token works once).
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const syncInFlight = useRef(false);

  useEffect(() => {
    startHealthConnectBridge();
    return onHealthConnectStatus(setHcStatus);
  }, []);

  // Strava rotates refresh tokens; save the newest pair straight away.
  useEffect(
    () =>
      onStravaTokensRefreshed((t) =>
        setProfile((prev) => ({
          ...prev,
          stravaAccessToken: t.accessToken,
          stravaRefreshToken: t.refreshToken || prev.stravaRefreshToken,
          stravaTokenExpiresAt: t.expiresAt || prev.stravaTokenExpiresAt,
        }))
      ),
    [setProfile]
  );

  const syncActivities = useCallback(
    async (force = false) => {
      if (syncInFlight.current) return;
      if (!force && Date.now() - lastSyncRef.current < RESYNC_MS) return;
      syncInFlight.current = true;
      lastSyncRef.current = Date.now();
      const { profile: p, workouts: w } = latest.current;
      const hc = getHealthConnectStatus();
      const jobs: Promise<DetectedActivity[]>[] = [
        fetchWhoopActivities(p),
        fetchStravaActivities(p),
        p.healthConnectActivities && hc.granted
          ? readHealthConnectSessions(new Date(Date.now() - LOOKBACK_MS)).then((raw) => toDetectedActivities('health_connect', raw))
          : Promise.resolve([]),
      ];
      const stepsJob: Promise<DailyStepRecord[]> =
        p.healthConnectActivities && hc.stepsGranted && setBiometrics
          ? readHealthConnectSteps(new Date(Date.now() - LOOKBACK_MS))
          : Promise.resolve([]);
      const biometricsJob: Promise<HealthConnectBiometricsResult> =
        (p.healthConnectActivities || p.healthConnectConnected) && (hc.biometricsGranted || hc.heightGranted)
          ? readHealthConnectBiometricsWithProfile(new Date(Date.now() - HEALTH_CONNECT_BIOMETRICS_LOOKBACK_MS))
          : Promise.resolve({ days: [] });
      setSyncing(true);
      const [results, stepsResult, bioResult] = await Promise.all([
        Promise.allSettled(jobs),
        Promise.allSettled([stepsJob]),
        Promise.allSettled([biometricsJob]),
      ]);
      setSyncing(false);
      syncInFlight.current = false;
      const stepOutcome = stepsResult[0];
      if (stepOutcome?.status === 'fulfilled' && stepOutcome.value.length > 0 && setBiometrics) {
        setBiometrics((prev) => mergeDailySteps(prev, stepOutcome.value, 'health_connect'));
      } else if (stepOutcome?.status === 'rejected') {
        console.warn('Activity sync skipped Health Connect steps:', stepOutcome.reason);
      }
      const bioOutcome = bioResult[0];
      if (bioOutcome?.status === 'fulfilled') {
        const { days, profile: hcProfile } = bioOutcome.value;
        if (days.length > 0 && setBiometrics) {
          setBiometrics((prev) => mergeHealthConnectBiometrics(prev, days));
        }
        const extracted = extractHealthConnectDemographics({ profile: hcProfile, days });
        if (extracted.latestHeightCm !== undefined || extracted.gender !== undefined || extracted.age !== undefined) {
          setProfile((prev) => {
            const patch = mergeHealthConnectProfile(prev, extracted, { overwriteExplicit: false });
            return Object.keys(patch).length > 0 ? { ...prev, ...patch } : prev;
          });
        }
      } else if (bioOutcome?.status === 'rejected') {
        console.warn('Activity sync skipped Health Connect biometrics:', bioOutcome.reason);
      }
      const detected = results
        .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
        .map((a) => trimLiftingOverlap(a, w))
        .filter((a): a is DetectedActivity => a !== null);
      results.forEach((r) => {
        if (r.status === 'rejected') console.warn('Activity sync skipped a source:', r.reason);
      });
      if (!detected.length) return;
      const { merged, added } = mergeDetectedActivities(latest.current.activities, detected, loadDismissedActivityIds());
      if (!added.length) return;
      setActivities(merged);
      const counted = added.filter(qualifiesAsActiveDay);
      if (counted.length === 1) {
        notifyRef.current(`Found a ${describeActivity(counted[0])} (${SOURCE_LABELS[counted[0].source].replace('From ', '')}). It counts as an active day.`, 'Active day');
      } else if (counted.length > 1) {
        notifyRef.current(`Found ${counted.length} workouts from your apps. They count as active days.`, 'Active days');
      }
    },
    [setActivities, setBiometrics, setProfile]
  );

  // On launch, when Health Connect becomes readable, and whenever the app comes back to the front.
  useEffect(() => {
    syncActivities(true);
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncActivities();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [syncActivities]);
  useEffect(() => {
    if (
      (hcStatus.granted || hcStatus.stepsGranted || hcStatus.biometricsGranted || hcStatus.heightGranted) &&
      (profile.healthConnectActivities || profile.healthConnectConnected)
    ) {
      syncActivities(true);
    }
  }, [
    hcStatus.granted,
    hcStatus.stepsGranted,
    hcStatus.biometricsGranted,
    hcStatus.heightGranted,
    profile.healthConnectActivities,
    profile.healthConnectConnected,
    syncActivities,
  ]);

  const logManualActivity = useCallback(
    (type: ActivityType, minutes: number) => {
      const log = createManualActivity(type, minutes);
      const qualifies = qualifiesAsActiveDay(log);
      trackMetric('activity.logged', 1, {
        source: 'manual',
        qualifies_active_day: String(qualifies),
      });
      setActivities((prev) => [...prev, log].sort((a, b) => a.startedAt.localeCompare(b.startedAt)));
      notify(
        qualifies ? `${describeActivity(log)} logged. It counts as an active day.` : `${describeActivity(log)} logged.`,
        'Active day'
      );
    },
    [setActivities, notify]
  );

  /** Removes an activity. A found one is remembered so it isn't imported again. */
  const removeActivity = useCallback(
    (id: string) => {
      const target = latest.current.activities.find((a) => a.id === id);
      if (!target) return;
      if (target.externalId) {
        saveDismissedActivityIds([...loadDismissedActivityIds(), `${target.source}:${target.externalId}`]);
      }
      setActivities((prev) => prev.filter((a) => a.id !== id));
    },
    [setActivities]
  );

  /** Finishes the Strava sign-in redirect, then looks for activities. */
  const completeStravaConnection = useCallback(
    async (code: string, scope: string | null) => {
      try {
        const tokens = await exchangeStravaCode(code, scope);
        setProfile((prev) => ({
          ...prev,
          stravaConnected: true,
          stravaAccessToken: tokens.accessToken,
          stravaRefreshToken: tokens.refreshToken,
          stravaTokenExpiresAt: tokens.expiresAt,
          stravaAthleteFirstName: tokens.athleteFirstName,
        }));
        latest.current.profile = {
          ...latest.current.profile,
          stravaConnected: true,
          stravaAccessToken: tokens.accessToken,
          stravaRefreshToken: tokens.refreshToken,
          stravaTokenExpiresAt: tokens.expiresAt,
        };
        notify('Strava connected. Your rides, runs and walks will count as active days.', 'Strava');
        syncActivities(true);
      } catch (err: any) {
        notify(err?.message || 'Could not connect to Strava. Please try again.', 'Strava');
      }
    },
    [setProfile, notify, syncActivities]
  );

  const disconnectStrava = useCallback(() => {
    setProfile((prev) => ({
      ...prev,
      stravaConnected: false,
      stravaAccessToken: undefined,
      stravaRefreshToken: undefined,
      stravaTokenExpiresAt: undefined,
      stravaAthleteFirstName: undefined,
    }));
  }, [setProfile]);

  return {
    hcStatus,
    syncing,
    syncActivities,
    logManualActivity,
    removeActivity,
    completeStravaConnection,
    disconnectStrava,
  };
}
