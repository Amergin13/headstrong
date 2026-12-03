import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Check, Bluetooth, Scale, Ruler, ChevronDown, ChevronUp, type LucideIcon } from 'lucide-react';
import { BiometricLog, BodyMeasurementSite, Gender } from '../../engine/types';
import {
  BODY_MEASUREMENT_SITES,
  computeRenphoScaleMetrics,
  connectRenphoScale,
  connectRenphoTape,
  forgetPairedRenphoDevice,
  isWebBluetoothSupported,
  loadSavedRenphoDevices,
  recordRenphoDeviceSync,
  resolveRememberedBleDevice,
  RENPHO_SCALE_METRICS,
  RenphoBleConnection,
  RenphoScaleMetrics,
  RenphoScaleReading,
  RenphoTapeReading,
  SavedRenphoDevices,
} from '../../services/renphoBluetooth';
import {
  getNativeScaleStatus,
  isNativeScaleAvailable,
  NativeScaleFound,
  NativeScaleStatus,
  openNativeScaleSettings,
  requestNativeScalePermission,
  startNativeScaleScan,
  stopNativeScale,
} from '../../services/nativeScale';
import { localDateString } from '../../utils/date';
import { useUnits } from '../../utils/unitsContext';
import { triggerHaptic } from '../../utils/haptics';
import { HeaderActionButton } from '../common/Header';

export type LogModalMode = 'weight' | 'measurements';

/** Unit words read out by screen readers ("Waist in inches", not "Waist in in"). */
const UNIT_WORDS: Record<string, string> = { kg: 'kilograms', lb: 'pounds', cm: 'centimetres', in: 'inches', '%': 'percent' };

export interface MeasurementEntry {
  // 13 RENPHO Scale metrics
  bodyweightKg?: number;
  bmi?: number;
  bodyFatPct?: number;
  fatFreeMassKg?: number;
  subcutaneousFatPct?: number;
  visceralFat?: number;
  bodyWaterPct?: number;
  skeletalMuscleMassKg?: number;
  muscleMassKg?: number;
  boneMassKg?: number;
  proteinMassKg?: number;
  bmrKcal?: number;
  metabolicAge?: number;
  impedanceOhms?: number;
  // 12 RENPHO Smart Tape Measure sites
  neckCm?: number;
  shouldersCm?: number;
  chestCm?: number;
  waistCm?: number;
  abdomenCm?: number;
  hipsCm?: number;
  bicepLeftCm?: number;
  bicepRightCm?: number;
  thighLeftCm?: number;
  thighRightCm?: number;
  calfLeftCm?: number;
  calfRightCm?: number;
  // Legacy optional aliases
  armCm?: number;
  forearmCm?: number;
  thighCm?: number;
  calfCm?: number;
  heightCm?: number;
  /** Asked once on the weight form; saved to the profile, never to the day's log. */
  ageYears?: number;
  sex?: Gender;
}

interface WeightLogModalProps {
  currentWeight: number;
  currentEma: number;
  /** Optional full biometric history so today's logged fields are pre-filled and previous values are shown. */
  biometrics?: BiometricLog[];
  /** Which separated flow to open: 'weight' (manual weight or RENPHO scale) or 'measurements' (12 body tape sites). */
  initialMode?: LogModalMode;
  /** Optional starting body site when opening directly from a tape chart card. */
  initialSite?: BodyMeasurementSite;
  /** Height the athlete already entered (asked once). */
  heightCm?: number;
  /** Only an age the athlete entered (never the placeholder). */
  athleteAge?: number;
  /** Only a sex the athlete chose (never the default). */
  athleteGender?: Gender;
  /** The smart scale card on Log weight; the athlete can hide it (Settings or the coach bring it back). Default shown. */
  showScaleCard?: boolean;
  /** The smart tape card on Log measurements; hidden and restored the same way. Default shown. */
  showTapeCard?: boolean;
  /** Hides the scale or tape card for good (saved on the profile). */
  onHideDeviceCard?: (kind: 'scale' | 'tape') => void;
  onSave: (entry: MeasurementEntry) => void;
  /** Called automatically when a RENPHO Bluetooth scale or smart tape locks a reading so data is persisted immediately. */
  onAutoCapture?: (entry: MeasurementEntry) => void;
  onClose: () => void;
}

const CM_PER_IN = 2.54;

/**
 * Separated modal for logging either:
 * 1. Weight (`mode === 'weight'`): the manual fields, plus one inline alert for the Renpho scale
 *    (offer to pair → confirmed → listening each time; reconnect when the browser needs a tap).
 * 2. Body Measurements (`mode === 'measurements'`): Enter any of the 12 tape sites manually OR use the RENPHO smart tape.
 */
export const WeightLogModal: React.FC<WeightLogModalProps> = ({
  currentWeight,
  currentEma,
  biometrics = [],
  initialMode = 'weight',
  initialSite,
  heightCm,
  athleteAge,
  athleteGender,
  showScaleCard = true,
  showTapeCard = true,
  onHideDeviceCard,
  onSave,
  onAutoCapture,
  onClose,
}) => {
  // A card hidden while this sheet is open: say where to bring it back instead of leaving a gap.
  const [hiddenNow, setHiddenNow] = useState<'scale' | 'tape' | null>(null);
  const units = useUnits();
  const imperial = units.unit === 'lb';
  const lengthUnit = imperial ? 'in' : 'cm';
  const toCm = (v: number) => (imperial ? v * CM_PER_IN : v);
  const fromCmToDisplay = (cm: number) =>
    Math.round((imperial ? cm / CM_PER_IN : cm) * 10) / 10;

  // The Progress tab's Weight / Measurements tab decides what this form logs.
  const mode: LogModalMode = initialMode;

  const todayStr = localDateString();
  const todayLog = useMemo(
    () => biometrics.find((b) => b.date === todayStr),
    [biometrics, todayStr]
  );

  // Find most recent logged value for each tape site across history (for helpful "Last: X cm" hints)
  const latestSiteCmByField = useMemo(() => {
    const map: Partial<Record<BodyMeasurementSite, number>> = {};
    for (let i = biometrics.length - 1; i >= 0; i--) {
      const log = biometrics[i];
      for (const site of BODY_MEASUREMENT_SITES) {
        if (map[site.id] !== undefined) continue;
        const val = log[site.field];
        const fallbackVal =
          val ??
          (site.id === 'bicep_right'
            ? log.armCm
            : site.id === 'thigh_right'
            ? log.thighCm
            : site.id === 'calf_right'
            ? log.calfCm
            : undefined);
        if (typeof fallbackVal === 'number' && fallbackVal > 0) {
          map[site.id] = fallbackVal;
        }
      }
    }
    return map;
  }, [biometrics]);

  const hasPrevious = currentWeight > 0;
  // Only today's own weigh-in fills the box; the last one is a placeholder, so Save never logs an old number as today's.
  const initialWeightKg = todayLog?.bodyweightKg && todayLog.bodyweightKg > 0 ? todayLog.bodyweightKg : 0;

  const initialWeightInput = initialWeightKg > 0 ? `${units.toDisplayPrecise(initialWeightKg)}` : '';
  const [weightInput, setWeightInput] = useState(initialWeightInput);
  const [bodyFat, setBodyFat] = useState(
    todayLog?.bodyFatPct && todayLog.bodyFatPct > 0 ? `${todayLog.bodyFatPct}` : ''
  );
  const [capturedScaleMetrics, setCapturedScaleMetrics] = useState<Partial<RenphoScaleMetrics>>(
    () => {
      if (!todayLog) return {};
      const m: Partial<RenphoScaleMetrics> = {};
      for (const def of RENPHO_SCALE_METRICS) {
        const val = todayLog[def.field];
        if (typeof val === 'number' && val > 0) {
          m[def.field] = val;
        }
      }
      return m;
    }
  );
  const [capturedImpedanceOhms, setCapturedImpedanceOhms] = useState<number | undefined>(
    todayLog?.impedanceOhms
  );

  const [siteValues, setSiteValues] = useState<Record<BodyMeasurementSite, string>>(() => {
    const initial: Record<BodyMeasurementSite, string> = {
      neck: '',
      shoulder: '',
      chest: '',
      waist: '',
      abdomen: '',
      hip: '',
      bicep_left: '',
      bicep_right: '',
      thigh_left: '',
      thigh_right: '',
      calf_left: '',
      calf_right: '',
    };
    if (todayLog) {
      for (const site of BODY_MEASUREMENT_SITES) {
        const cm = todayLog[site.field];
        if (typeof cm === 'number' && cm > 0) {
          initial[site.id] = `${fromCmToDisplay(cm)}`;
        }
      }
    }
    return initial;
  });

  const [height, setHeight] = useState('');
  const [heightFeet, setHeightFeet] = useState('');
  const [heightInches, setHeightInches] = useState('');
  const useFeetInches = units.heightUnit === 'ft_in';

  // Remembered & Live RENPHO Bluetooth state
  const [savedDevices, setSavedDevices] = useState<SavedRenphoDevices>(() =>
    loadSavedRenphoDevices()
  );
  const [activeSite, setActiveSite] = useState<BodyMeasurementSite>(initialSite ?? 'waist');
  const [showAllSites, setShowAllSites] = useState(false);
  const [showLimbSites, setShowLimbSites] = useState(() =>
    Boolean(
      todayLog &&
        BODY_MEASUREMENT_SITES.some(
          (s) => !s.primary && typeof todayLog[s.field] === 'number' && (todayLog[s.field] as number) > 0
        )
    )
  );
  const singleSiteMode = mode === 'measurements' && Boolean(initialSite) && !showAllSites;
  const [bleDeviceKind, setBleDeviceKind] = useState<'scale' | 'tape' | null>(null);
  const [bleDeviceName, setBleDeviceName] = useState<string | null>(null);
  const [bleStatus, setBleStatus] = useState<string | null>(null);
  const [bleError, setBleError] = useState<string | null>(null);
  const [liveScaleReading, setLiveScaleReading] = useState<RenphoScaleReading | null>(null);
  const [liveTapeReading, setLiveTapeReading] = useState<RenphoTapeReading | null>(null);
  const [autoSavedBanner, setAutoSavedBanner] = useState<string | null>(null);
  /** Where this weigh-in is: reading the weight, then measuring body composition, then finished. */
  const [capturePhase, setCapturePhase] = useState<'idle' | 'measuring' | 'analysing' | 'complete' | 'no-body-reading' | 'partial' | 'cut-short'>('idle');
  // The scale normally ends this by finishing or sleeping. If neither arrives, don't hold the form.
  useEffect(() => {
    if (capturePhase !== 'analysing') return;
    const timer = window.setTimeout(() => setCapturePhase('cut-short'), 30000);
    return () => window.clearTimeout(timer);
  }, [capturePhase]);
  /** A low reading the scale settled on (one foot, a hand), so its repeats can be told from a real step. */
  const partialKgRef = useRef<number | null>(null);
  /** Can the page reach the paired scale without a tap? null until checked. */
  const [scaleReachable, setScaleReachable] = useState<boolean | null>(null);
  const [scaleBusy, setScaleBusy] = useState(false);
  const [justPaired, setJustPaired] = useState(false);
  const mountedRef = useRef(true);
  // In the Android app the app itself reaches the scale, so pairing happens once.
  const nativeScale = isNativeScaleAvailable();
  const [nativeScanning, setNativeScanning] = useState(false);
  const [nativeFound, setNativeFound] = useState<NativeScaleFound[]>([]);
  const [nativeIssue, setNativeIssue] = useState<'permission' | 'bluetooth-off' | null>(null);
  const stopNativeScanRef = useRef<(() => void) | null>(null);
  /** A pair attempt ended without a scale: offer the full device list. */
  const [offerAllDevices, setOfferAllDevices] = useState(false);
  /** The form as the scale left it, so "Done" doesn't re-save a rounded copy of the reading. */
  const [capturedForm, setCapturedForm] = useState<string | null>(null);
  /** A weigh-in was saved: ignore the falling readings as the athlete steps off. */
  const weighInSavedRef = useRef(false);

  const bleConnectionRef = useRef<RenphoBleConnection | null>(null);
  const lastScaleSaveKeyRef = useRef<string | null>(null);
  const bleConnectInFlightRef = useRef(false);
  const activeSiteRef = useRef<BodyMeasurementSite>(activeSite);
  activeSiteRef.current = activeSite;
  const singleSiteModeRef = useRef(singleSiteMode);
  singleSiteModeRef.current = singleSiteMode;

  const typedHeightCm = useMemo(() => {
    if (useFeetInches) {
      if (!heightFeet.trim() && !heightInches.trim()) return undefined;
      const ft = Number(heightFeet);
      const inches = heightInches.trim() === '' ? 0 : Number(heightInches);
      if (!Number.isInteger(ft) || ft < 3 || ft > 8) return undefined;
      if (!Number.isFinite(inches) || inches < 0 || inches >= 12) return undefined;
      const cm = units.feetInchesToCm(ft, inches);
      return cm >= 100 && cm <= 250 ? cm : undefined;
    }
    const parsed = parseFloat(height);
    if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
    return parsed >= 100 && parsed <= 250 ? Math.round(parsed) : undefined;
  }, [height, heightFeet, heightInches, useFeetInches, units]);

  const typedAgeRef = useRef<number | undefined>(undefined);
  const sexInputRef = useRef<Gender | undefined>(undefined);
  const [ageInput, setAgeInput] = useState('');
  const [sexInput, setSexInput] = useState<Gender | undefined>(undefined);
  const typedAge = useMemo(() => {
    const parsed = Math.round(parseFloat(ageInput));
    return parsed >= 16 && parsed <= 99 ? parsed : undefined;
  }, [ageInput]);

  const athleteContext = useMemo(
    () => ({
      measuredHeightCm: heightCm ?? typedHeightCm,
      age: athleteAge ?? typedAge,
      gender: athleteGender ?? sexInput,
      lastWeightKg: currentWeight > 0 ? currentWeight : undefined,
    }),
    [heightCm, typedHeightCm, athleteAge, typedAge, athleteGender, sexInput, currentWeight]
  );
  typedAgeRef.current = typedAge;
  sexInputRef.current = sexInput;
  /** Everything body metrics need. Without it the scale weighs only, and the form says why. */
  const canCaptureMetrics = Boolean(athleteContext.measuredHeightCm && athleteContext.age && athleteContext.gender);
  // The reading handler lives as long as the connection, so it reads the latest answers from here.
  const athleteContextRef = useRef(athleteContext);
  athleteContextRef.current = athleteContext;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopNativeScanRef.current?.();
      bleConnectionRef.current?.disconnect();
      bleConnectionRef.current = null;
      if (isNativeScaleAvailable()) stopNativeScale();
    };
  }, []);

  const setSiteValue = (site: BodyMeasurementSite, val: string) => {
    setSiteValues((prev) => ({ ...prev, [site]: val }));
  };

  const applyTapeReadingToSite = (
    lengthCm: number,
    targetSite: BodyMeasurementSite,
    advance = false,
    autoPersist = false
  ) => {
    const roundedCm = Math.round(lengthCm * 10) / 10;
    const displayVal = fromCmToDisplay(roundedCm);
    setSiteValue(targetSite, `${displayVal}`);
    const siteMeta = BODY_MEASUREMENT_SITES.find((s) => s.id === targetSite);
    if (siteMeta && autoPersist) {
      const autoEntry: MeasurementEntry = { [siteMeta.field]: roundedCm };
      if (targetSite === 'bicep_right') autoEntry.armCm = roundedCm;
      if (targetSite === 'thigh_right') autoEntry.thighCm = roundedCm;
      if (targetSite === 'calf_right') autoEntry.calfCm = roundedCm;
      (onAutoCapture ?? onSave)(autoEntry);
      const summary = `${siteMeta.label}: ${displayVal} ${lengthUnit}`;
      setSavedDevices(recordRenphoDeviceSync('tape', summary));
    }
    if (advance && !singleSiteModeRef.current) {
      const idx = BODY_MEASUREMENT_SITES.findIndex((s) => s.id === targetSite);
      if (idx >= 0 && idx + 1 < BODY_MEASUREMENT_SITES.length) {
        const nextSite = BODY_MEASUREMENT_SITES[idx + 1];
        setActiveSite(nextSite.id);
        setAutoSavedBanner(
          `Saved ${siteMeta?.label ?? targetSite} (${displayVal} ${lengthUnit}) to app. Next site ready: ${nextSite.label}.`
        );
      } else {
        setAutoSavedBanner(
          `Saved ${siteMeta?.label ?? targetSite} (${displayVal} ${lengthUnit}) to app.`
        );
      }
    } else if (advance) {
      setAutoSavedBanner(`Saved ${siteMeta?.label ?? targetSite} (${displayVal} ${lengthUnit}) to app.`);
    }
  };

  const disconnectBle = () => {
    bleConnectionRef.current?.disconnect();
    bleConnectionRef.current = null;
    setBleDeviceKind(null);
    setBleDeviceName(null);
  };

  const handleScaleReading = (reading: RenphoScaleReading) => {
    if (reading.weightKg < 20) {
      weighInSavedRef.current = false; // stepped off: the next weigh-in can start
      return;
    }
    if (!reading.stabilized && weighInSavedRef.current) return;
    // The scale echoes a low reading it locked onto; only a real change means someone stepped on.
    if (partialKgRef.current !== null && Math.abs(reading.weightKg - partialKgRef.current) < 1) return;
    partialKgRef.current = null;
    if (!reading.stabilized) setCapturePhase('measuring');
    // A hand or one foot can hold a low weight steady long enough to look settled. Well under the
    // athlete's last weight, it's not a weigh-in: show it as measuring, but never save it.
    if (reading.stabilized && currentWeight > 0 && reading.weightKg < currentWeight * 0.6) {
      partialKgRef.current = reading.weightKg;
      setLiveScaleReading({ ...reading, stabilized: false });
      setCapturePhase('partial');
      return;
    }
    const fullMetrics = computeRenphoScaleMetrics(reading, athleteContextRef.current) ?? reading.metrics;
    const enrichedReading: RenphoScaleReading = fullMetrics
      ? { ...reading, ...fullMetrics, metrics: fullMetrics }
      : reading;
    setLiveScaleReading(enrichedReading);

    // Only a settled weight goes in the form: tapping Done mid-step must never save a partial reading.
    // The alert shows the live number meanwhile.
    if (enrichedReading.stabilized && enrichedReading.weightKg > 0) {
      const displayWeight =
        Math.round(
          (imperial ? enrichedReading.weightKg * 2.2046226218 : enrichedReading.weightKg) * 10
        ) / 10;
      setWeightInput(`${displayWeight}`);
    }
    if (enrichedReading.bodyFatPct && enrichedReading.bodyFatPct > 0) {
      setBodyFat(`${enrichedReading.bodyFatPct}`);
    }
    if (enrichedReading.impedanceOhms) {
      setCapturedImpedanceOhms(enrichedReading.impedanceOhms);
    }
    if (fullMetrics) {
      setCapturedScaleMetrics(fullMetrics);
    }

    if (enrichedReading.stabilized && enrichedReading.weightKg > 0) {
      // Only a 0x55AA scale says when it has finished; a weight that settled first is still in progress.
      // A final with no resistance: the scale finished, but its body reading found nothing.
      const { measuredHeightCm, age, gender } = athleteContextRef.current;
      const noBodyReading =
        enrichedReading.isFinal && !enrichedReading.impedanceOhms && Boolean(measuredHeightCm && age && gender);
      setCapturePhase(
        noBodyReading
          ? 'no-body-reading'
          : enrichedReading.isFinal || enrichedReading.sourceProtocol !== 'lefu_55aa'
            ? 'complete'
            : 'analysing'
      );
      // Scales repeat the locked packet several times; save each weigh-in once,
      // but allow a subsequent BIA packet (with impedance/body fat) to upgrade a weight-only lock.
      const hasBioComp = Boolean(
        (fullMetrics?.bodyFatPct && fullMetrics.bodyFatPct > 0) ||
          (enrichedReading.bodyFatPct && enrichedReading.bodyFatPct > 0) ||
          (enrichedReading.impedanceOhms && enrichedReading.impedanceOhms > 0)
      );
      const saveKey = `${Math.round(enrichedReading.weightKg * 10)}:${hasBioComp ? 1 : 0}`;
      if (lastScaleSaveKeyRef.current === saveKey) return;
      lastScaleSaveKeyRef.current = saveKey;
      const autoEntry: MeasurementEntry = {
        // Answers typed on this form belong with the reading they made possible.
        heightCm: !heightCm ? typedHeightCm : undefined,
        ageYears: !athleteAge ? typedAgeRef.current : undefined,
        sex: !athleteGender ? sexInputRef.current : undefined,
        bodyweightKg: Math.round(enrichedReading.weightKg * 100) / 100,
        bmi: fullMetrics?.bmi ?? enrichedReading.bmi,
        bodyFatPct: fullMetrics?.bodyFatPct ?? enrichedReading.bodyFatPct,
        fatFreeMassKg: fullMetrics?.fatFreeMassKg ?? enrichedReading.fatFreeMassKg,
        subcutaneousFatPct:
          fullMetrics?.subcutaneousFatPct ?? enrichedReading.subcutaneousFatPct,
        visceralFat: fullMetrics?.visceralFat ?? enrichedReading.visceralFat,
        bodyWaterPct: fullMetrics?.bodyWaterPct ?? enrichedReading.bodyWaterPct,
        skeletalMuscleMassKg:
          fullMetrics?.skeletalMuscleMassKg ?? enrichedReading.skeletalMuscleMassKg,
        muscleMassKg: fullMetrics?.muscleMassKg ?? enrichedReading.muscleMassKg,
        boneMassKg: fullMetrics?.boneMassKg ?? enrichedReading.boneMassKg,
        proteinMassKg: fullMetrics?.proteinMassKg ?? enrichedReading.proteinMassKg,
        bmrKcal: fullMetrics?.bmrKcal ?? enrichedReading.bmrKcal,
        metabolicAge: fullMetrics?.metabolicAge ?? enrichedReading.metabolicAge,
        impedanceOhms: enrichedReading.impedanceOhms,
      };
      (onAutoCapture ?? onSave)(autoEntry);
      const summary = `${units.formatPrecise(enrichedReading.weightKg)}${
        autoEntry.bodyFatPct ? ` · ${autoEntry.bodyFatPct}% BF` : ''
      }`;
      setSavedDevices(recordRenphoDeviceSync('scale', summary));
      // Other scale readings are stored with the weigh-in but not shown: Composition tracks weight,
      // body fat and lean mass.
      setAutoSavedBanner(summary);
      setJustPaired(false);
      weighInSavedRef.current = true;
      setCapturedForm('pending');
    }
  };

  const handleTapeReading = (reading: RenphoTapeReading) => {
    setLiveTapeReading(reading);
    const currentTarget = activeSiteRef.current;
    const targetDef =
      BODY_MEASUREMENT_SITES.find((s) => s.id === currentTarget) ?? BODY_MEASUREMENT_SITES[0];
    if (reading.stabilized) {
      applyTapeReadingToSite(reading.lengthCm, currentTarget, true, true);
      setBleStatus(
        `Locked & saved ${fromCmToDisplay(reading.lengthCm)} ${lengthUnit} for ${targetDef.label}.`
      );
    } else {
      setBleStatus(
        `Live tape reading for ${targetDef.label}: ${fromCmToDisplay(reading.lengthCm)} ${lengthUnit}. Press confirm on the tape or tap "Save to ${targetDef.shortLabel}" below.`
      );
    }
  };

  const noteNativeStatus = (status: NativeScaleStatus): boolean => {
    setNativeIssue(!status.granted ? 'permission' : !status.enabled ? 'bluetooth-off' : null);
    return status.granted && status.enabled;
  };

  /** Android app: ask for access if needed, then look for nearby scales to choose from. */
  const startNativePairing = async (showAll = false) => {
    setBleError(null);
    setOfferAllDevices(false);
    setNativeFound([]);
    let status = await getNativeScaleStatus();
    if (status.supported && !status.granted) status = await requestNativeScalePermission();
    if (!mountedRef.current) return;
    if (!status.supported) {
      setBleError("This phone doesn't support Bluetooth scales.");
      return;
    }
    if (!noteNativeStatus(status)) return;
    setNativeScanning(true);
    let found = 0;
    stopNativeScanRef.current = startNativeScaleScan(
      {
        onFound: (scale) => {
          found++;
          setNativeFound((prev) => (prev.some((d) => d.id === scale.id) ? prev : [...prev, scale]));
        },
        onEnded: () => {
          stopNativeScanRef.current = null;
          setNativeScanning(false);
          if (!found) {
            setBleError("Couldn't find a scale. Step on it to wake it, then try again.");
            setOfferAllDevices(true);
          }
        },
      },
      { showAll }
    );
  };

  const handleChooseNativeScale = (scale: NativeScaleFound) => {
    stopNativeScanRef.current?.();
    stopNativeScanRef.current = null;
    setNativeScanning(false);
    setNativeFound([]);
    handleConnectScale(false, false, false, scale);
  };

  const handleConnectScale = async (
    forceNewPairing = false,
    silentOnly = false,
    showAllDevices = false,
    chosenNativeScale?: NativeScaleFound
  ) => {
    const known = loadSavedRenphoDevices().scale;
    if (!silentOnly) {
      setBleError(null);
      setScaleBusy(true);
    }
    disconnectBle();
    lastScaleSaveKeyRef.current = null;
    try {
      const conn = await connectRenphoScale(
        {
          onReading: handleScaleReading,
          onDisconnect: () => {
            // The scale sleeps soon after a weigh-in; the loop below listens for it again.
            bleConnectionRef.current?.disconnect();
            bleConnectionRef.current = null;
            // The scale slept before settling: don't leave a partial reading ready to be saved.
            if (!weighInSavedRef.current) {
              setWeightInput(initialWeightInput);
              setCapturedForm(null);
              setCapturePhase('idle');
              partialKgRef.current = null;
            } else {
              setCapturePhase((phase) => (phase === 'analysing' ? 'cut-short' : phase));
            }
            weighInSavedRef.current = false;
            setBleDeviceKind(null);
            setBleDeviceName(null);
            setLiveScaleReading(null);
          },
        },
        {
          acceptAllDevices: showAllDevices,
          unit: units.unit,
          athlete: athleteContext,
          getAthlete: () => athleteContextRef.current,
          forceNewPairing,
          silentOnly,
          // A nameless scale was saved under the fallback name, which no device advertises.
          onlyDeviceName: known?.name && known.name !== 'RENPHO Scale' ? known.name : undefined,
          nativeScale: chosenNativeScale,
        }
      );
      // The form closed while this was connecting: don't leave the scale connected.
      if (!mountedRef.current) {
        conn.disconnect();
        return;
      }
      bleConnectionRef.current = conn;
      setBleDeviceKind('scale');
      setBleDeviceName(conn.deviceName);
      setSavedDevices(loadSavedRenphoDevices());
      setScaleReachable(true);
      if (!silentOnly) {
        setJustPaired(!known);
        setOfferAllDevices(false);
      }
    } catch (err) {
      if (silentOnly || !mountedRef.current) return;
      setOfferAllDevices(true);
      const msg = err instanceof Error ? err.message : '';
      if (!/cancelled|canceled/i.test(msg)) {
        setBleError(
          /no scale weight stream/i.test(msg)
            ? msg
            : "Couldn't reach your scale. Step on it to wake it, then try again."
        );
      }
    } finally {
      if (!silentOnly && mountedRef.current) setScaleBusy(false);
    }
  };

  const handleConnectTape = async (forceNewPairing = false, silentOnly = false) => {
    if (!silentOnly) {
      setBleError(null);
    }
    disconnectBle();
    try {
      const conn = await connectRenphoTape(
        {
          onStatus: (msg) => setBleStatus(msg),
          onReading: handleTapeReading,
          onDisconnect: () => {
            bleConnectionRef.current?.disconnect();
            bleConnectionRef.current = null;
            setBleDeviceKind(null);
            setBleDeviceName(null);
            const remembered = loadSavedRenphoDevices().tape;
            setBleStatus(
              remembered
                ? `${remembered.name} is on standby. Pull the tape or press a button to wake it.`
                : 'Smart tape disconnected.'
            );
          },
        },
        {
          forceNewPairing,
          silentOnly,
        }
      );
      if (!mountedRef.current) {
        conn.disconnect();
        return;
      }
      bleConnectionRef.current = conn;
      setBleDeviceKind('tape');
      setBleDeviceName(conn.deviceName);
      setSavedDevices(loadSavedRenphoDevices());
    } catch (err) {
      if (silentOnly) return;
      const msg = err instanceof Error ? err.message : 'Could not connect to RENPHO smart tape.';
      if (!/cancelled|canceled|User cancelled/i.test(msg)) {
        setBleError(msg);
      } else {
        setBleStatus(null);
      }
    }
  };

  // Automatically attempt silent reconnection to a remembered RENPHO device when opening or switching modes,
  // and poll every 3s while in standby so waking the scale/tape by stepping on it connects automatically.
  useEffect(() => {
    if (!isWebBluetoothSupported() && !isNativeScaleAvailable()) return;
    let cancelled = false;
    const remembered = loadSavedRenphoDevices();

    // Only claim to be listening when the page really can reach the paired scale.
    if (mode === 'weight' && remembered.scale) {
      resolveRememberedBleDevice('scale').then((device) => {
        if (!cancelled) setScaleReachable(Boolean(device));
      });
    }

    const tryAutoConnect = async () => {
      // A reconnect to a sleeping device can take a while; never stack attempts.
      if (cancelled || bleConnectInFlightRef.current) return;
      bleConnectInFlightRef.current = true;
      try {
        if (mode === 'weight' && remembered.scale && bleDeviceKind !== 'scale') {
          await handleConnectScale(false, true);
        } else if (mode === 'measurements' && remembered.tape && bleDeviceKind !== 'tape') {
          await handleConnectTape(false, true);
        }
      } finally {
        bleConnectInFlightRef.current = false;
      }
    };

    const tick = async () => {
      if (bleConnectionRef.current) return;
      // Android app: Bluetooth may be off or its permission removed, even mid-wait. Never keep
      // saying "listening" then: stop, say why, and start again once it's sorted.
      if (mode === 'weight' && remembered.scale && isNativeScaleAvailable()) {
        const status = await getNativeScaleStatus();
        if (!mountedRef.current) return;
        if (!noteNativeStatus(status)) {
          stopNativeScale();
          return;
        }
      }
      tryAutoConnect();
    };

    tick();
    const timer = setInterval(tick, 3000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, bleDeviceKind, savedDevices.scale?.id, savedDevices.tape?.id]);

  const handleForgetDevice = (kind: 'scale' | 'tape') => {
    if (bleDeviceKind === kind) {
      disconnectBle();
    }
    const updated = forgetPairedRenphoDevice(kind);
    setSavedDevices(updated);
    setBleStatus(null);
    setBleError(null);
    if (kind === 'scale') {
      if (isNativeScaleAvailable()) stopNativeScale();
      setNativeIssue(null);
      setScaleReachable(null);
      setJustPaired(false);
      setAutoSavedBanner(null);
      setLiveScaleReading(null);
    }
  };

  const num = (s: string) => {
    const n = parseFloat(s);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const weightKg = num(weightInput) ? units.fromDisplay(num(weightInput)) : 0;
  const weightValid = weightKg === 0 || (weightKg > 30 && weightKg < 300);
  const bfValid = !bodyFat || (num(bodyFat) >= 3 && num(bodyFat) <= 60);
  const lengthValid = (s: string, min: number, max: number) =>
    !s || (toCm(num(s)) >= min && toCm(num(s)) <= max);

  const scopedSites = singleSiteMode
    ? BODY_MEASUREMENT_SITES.filter((s) => s.id === activeSite)
    : BODY_MEASUREMENT_SITES;
  const allSitesValid = scopedSites.every((site) =>
    lengthValid(siteValues[site.id], site.minCm, site.maxCm)
  );
  const hasAnySiteValue = scopedSites.some((site) => num(siteValues[site.id]) > 0);
  const hasAnyScaleMetric = Object.values(capturedScaleMetrics).some(
    (v) => typeof v === 'number' && v > 0
  );

  const heightEntered = useFeetInches
    ? Boolean(heightFeet.trim() || heightInches.trim())
    : Boolean(height.trim());
  const heightFieldValid = !heightEntered || typedHeightCm !== undefined;

  const valid =
    weightValid &&
    bfValid &&
    allSitesValid &&
    heightFieldValid &&
    (weightKg > 0 ||
      num(bodyFat) > 0 ||
      hasAnySiteValue ||
      hasAnyScaleMetric ||
      typedHeightCm !== undefined);
  const previewEmaKg =
    currentEma > 0 && hasPrevious && weightKg > 0
      ? weightKg * 0.25 + currentEma * 0.75
      : weightKg;

  const formSnapshot = JSON.stringify([weightInput, bodyFat, height, heightFeet, heightInches, capturedScaleMetrics]);
  useEffect(() => {
    if (capturedForm === 'pending') setCapturedForm(formSnapshot);
  }, [capturedForm, formSnapshot]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) {
      disconnectBle();
      onClose();
      return;
    }
    // The scale already saved this reading; "Done" only saves what the athlete changed afterwards.
    if (mode === 'weight' && capturedForm === formSnapshot) {
      disconnectBle();
      onClose();
      return;
    }
    const round = (v: number) => Math.round(v * 10) / 10;
    const sitePayload: Partial<MeasurementEntry> = {};
    for (const site of scopedSites) {
      const val = num(siteValues[site.id]);
      if (val > 0) {
        const cmVal = round(toCm(val));
        sitePayload[site.field] = cmVal;
        if (site.id === 'bicep_right') sitePayload.armCm = cmVal;
        if (site.id === 'thigh_right') sitePayload.thighCm = cmVal;
        if (site.id === 'calf_right') sitePayload.calfCm = cmVal;
      }
    }
    // The weight is saved only when it's a real reading: typed or confirmed on the weight tab, or
    // sent by the scale. Saving measurements never re-saves a pre-filled weight, which would copy an
    // earlier weigh-in onto today and drift through kg/lb rounding.
    const prefilledUnchanged = weightInput === initialWeightInput;
    const sendWeight = weightKg > 0 && (mode === 'weight' || !prefilledUnchanged);
    const finalWeightKg = sendWeight
      ? prefilledUnchanged && initialWeightKg > 0
        ? initialWeightKg
        : Math.round(weightKg * 100) / 100
      : undefined;
    const finalBfPct = num(bodyFat) ? round(num(bodyFat)) : capturedScaleMetrics.bodyFatPct;
    const finalHeightCm = !heightCm ? typedHeightCm : undefined;
    const effectiveHeightCm = finalHeightCm ?? heightCm;

    // If both weight and body fat are entered manually, also populate exact Fat-Free Mass, BMI (when height is known), and Katch-McArdle BMR
    const derivedFfm =
      capturedScaleMetrics.fatFreeMassKg ??
      (finalWeightKg && finalBfPct ? round(finalWeightKg * (1 - finalBfPct / 100)) : undefined);
    const derivedBmi =
      capturedScaleMetrics.bmi ??
      (finalWeightKg && effectiveHeightCm && effectiveHeightCm >= 100
        ? round(finalWeightKg / ((effectiveHeightCm / 100) * (effectiveHeightCm / 100)))
        : undefined);
    const derivedBmr =
      capturedScaleMetrics.bmrKcal ??
      (derivedFfm && derivedFfm > 15 ? Math.round(370 + 21.6 * derivedFfm) : undefined);

    disconnectBle();
    onSave({
      bodyweightKg: finalWeightKg,
      bmi: derivedBmi,
      bodyFatPct: finalBfPct,
      fatFreeMassKg: derivedFfm,
      subcutaneousFatPct: capturedScaleMetrics.subcutaneousFatPct,
      visceralFat: capturedScaleMetrics.visceralFat,
      bodyWaterPct: capturedScaleMetrics.bodyWaterPct,
      skeletalMuscleMassKg: capturedScaleMetrics.skeletalMuscleMassKg,
      muscleMassKg: capturedScaleMetrics.muscleMassKg,
      boneMassKg: capturedScaleMetrics.boneMassKg,
      proteinMassKg: capturedScaleMetrics.proteinMassKg,
      bmrKcal: derivedBmr,
      metabolicAge: capturedScaleMetrics.metabolicAge,
      impedanceOhms: capturedImpedanceOhms,
      ...sitePayload,
      heightCm: finalHeightCm,
      ageYears: !athleteAge ? typedAge : undefined,
      sex: !athleteGender ? sexInput : undefined,
    });
    onClose();
  };

  // One number box for every reading, the same .wk-input the workout's set rows log with.
  const numberBox = (
    label: string,
    value: string,
    set: (v: string) => void,
    unit: string,
    ok = true,
    onFocus?: () => void,
    placeholder?: string,
    inputMode: 'decimal' | 'numeric' = 'decimal'
  ) => (
    <span
      className="wk-input flex items-center justify-center gap-1 px-3 min-w-0"
      style={ok ? undefined : { outline: '2px solid var(--color-status-danger)', outlineOffset: 2 }}
    >
      <input
        type="number"
        inputMode={inputMode}
        step={inputMode === 'decimal' ? '0.1' : '1'}
        value={value}
        placeholder={placeholder ?? '—'}
        onFocus={onFocus}
        onChange={(e) => set(e.target.value)}
        aria-label={`${label}${UNIT_WORDS[unit] ? ` in ${UNIT_WORDS[unit]}` : ''}`}
        aria-invalid={!ok}
        className="min-w-0 flex-1 bg-transparent text-right tabular-nums outline-none placeholder:text-[color:var(--color-text-muted)]"
      />
      <span className="wk-caption flex-1 text-left">{unit}</span>
    </span>
  );

  const field = (
    label: string,
    value: string,
    set: (v: string) => void,
    unit: string,
    hint?: string,
    ok = true,
    onFocus?: () => void,
    placeholder?: string
  ) => (
    <label className="flex flex-col gap-2 min-w-0">
      <span className="wk-meta-title">{label}</span>
      {numberBox(label, value, set, unit, ok, onFocus, placeholder)}
      {!ok ? <span className="wk-caption" style={{ color: 'var(--color-status-danger)' }}>Check this number</span> : hint && <span className="wk-caption">{hint}</span>}
    </label>
  );

  const activeSiteDef =
    BODY_MEASUREMENT_SITES.find((s) => s.id === activeSite) ?? BODY_MEASUREMENT_SITES[0];
  const bluetoothAvailable = nativeScale || isWebBluetoothSupported();
  const rememberedScale = savedDevices.scale;
  const rememberedTape = savedDevices.tape;

  // The one place the scale appears: what's happening now, and at most one action.
  const measuring = bleDeviceKind === 'scale' && liveScaleReading && !liveScaleReading.stabilized && liveScaleReading.weightKg > 0;
  const scaleConnected = bleDeviceKind === 'scale';
  const needsReconnect = Boolean(rememberedScale) && !scaleConnected && scaleReachable === false;
  let alertTitle: string | null = null;
  let alertBody: string;
  let alertTone: 'info' | 'live' | 'success' = 'info';
  let scaleIsPromo = false;
  if (nativeIssue === 'permission') {
    alertTitle = 'Allow Bluetooth access';
    alertBody = 'Treise needs Nearby devices access to connect to your scale. Nothing else uses it.';
  } else if (nativeIssue === 'bluetooth-off') {
    alertTitle = 'Bluetooth is off';
    alertBody = 'Turn it on to capture from your scale. Or type your weight above.';
  } else if (nativeScanning) {
    alertTitle = 'Looking for your scale';
    alertBody = nativeFound.length ? 'Tap your scale to pair it.' : 'Step on your scale to wake it.';
    alertTone = 'live';
  } else if (scaleBusy) {
    alertTitle = nativeScale ? 'Connecting to your scale' : rememberedScale ? 'Reconnecting your scale' : 'Pairing your scale';
    alertBody = nativeScale ? 'Stay on the scale until it connects.' : 'Step on your scale to wake it, then choose it from the list.';
  } else if (capturePhase === 'partial' && liveScaleReading) {
    alertTitle = 'Step on with both feet';
    alertBody = `Your scale read ${units.formatPrecise(liveScaleReading.weightKg)}, which looks like a partial reading. Nothing was saved.`;
    alertTone = 'live';
  } else if (capturePhase === 'analysing') {
    alertTitle = `Weight saved: ${autoSavedBanner?.split(' ·')[0].split(' and ')[0] ?? ''}`;
    alertBody = canCaptureMetrics ? 'Stay on the scale. Measuring your body composition.' : 'Stay on for a moment while the scale finishes.';
    alertTone = 'live';
  } else if (capturePhase === 'no-body-reading' && autoSavedBanner) {
    alertTitle = 'Weight saved';
    alertBody = `${autoSavedBanner.split(' and ')[0]}. Your scale couldn't read your body composition. Next time, step on with bare, dry feet on the metal pads.`;
    alertTone = 'success';
  } else if (capturePhase === 'complete' && autoSavedBanner) {
    alertTitle = 'Measurement complete';
    alertBody = `${autoSavedBanner}. You can step off.`;
    alertTone = 'success';
  } else if (capturePhase === 'cut-short' && autoSavedBanner) {
    alertTitle = 'Weight saved';
    alertBody = canCaptureMetrics
      ? `${autoSavedBanner}. Body metrics weren't captured this time. Stay on until it says complete, about 15 seconds.`
      : `${autoSavedBanner}.`;
    alertTone = 'success';
  } else if (measuring) {
    alertTitle = `Measuring: ${units.formatPrecise(liveScaleReading!.weightKg)}`;
    alertBody = 'Stand still until it settles.';
    alertTone = 'live';
  } else if (justPaired && scaleConnected) {
    alertTitle = 'Scale connected';
    alertBody = 'Step on it now and your weight and other metrics save automatically.';
    alertTone = 'success';
  } else if (needsReconnect) {
    alertTitle = 'Reconnect your scale';
    alertBody = 'Your browser asks again after the app restarts. Step on your scale, then tap Reconnect.';
  } else if (rememberedScale) {
    alertTitle = 'Listening for your scale';
    alertBody = 'Step on it and your weight and other metrics save automatically. Or type your weight above.';
    alertTone = 'live';
  } else {
    // Nothing paired yet: lead with what tracking more than weight is worth.
    scaleIsPromo = true;
    alertTitle = 'See what your weight is made of';
    alertBody =
      'A Renpho smart scale saves your weight, body fat and lean mass each time you step on. Over weeks the trend shows whether you are adding muscle or losing fat, which weight alone can\'t tell you.';
  }
  const alertAction =
    nativeIssue === 'permission'
      ? 'Allow'
      : nativeIssue === 'bluetooth-off' || nativeScanning || scaleBusy || (rememberedScale && !needsReconnect)
      ? null
      : rememberedScale
      ? 'Reconnect'
      : 'Pair';
  const handleAlertAction = async () => {
    triggerHaptic('light');
    if (nativeIssue === 'permission') {
      const status = await requestNativeScalePermission();
      if (!mountedRef.current) return;
      // Android stops showing its prompt after a refusal: the setting is the only way left.
      if (!status.granted) openNativeScaleSettings();
      noteNativeStatus(status);
    } else if (nativeScale) {
      startNativePairing();
    } else {
      handleConnectScale(false, false);
    }
  };

  // One row for every device and saved notice: what's happening now, and at most one action.
  const statusRow = ({
    tone,
    title,
    body,
    action,
    children,
    icon: Icon = Bluetooth,
    onDismiss,
  }: {
    tone: 'info' | 'live' | 'success';
    title?: string | null;
    body?: string | null;
    action?: { label: string; onClick: () => void; ariaLabel?: string } | null;
    children?: React.ReactNode;
    icon?: LucideIcon;
    onDismiss?: { label: string; onClick: () => void } | null;
  }) => (
    <div
      role="status"
      aria-live="polite"
      className="wk-raised flex flex-col gap-2"
      style={tone === 'success' ? { background: 'var(--color-status-positive-soft)' } : undefined}
    >
      <div className={`flex gap-3 ${onDismiss ? 'items-start' : 'items-center'}`}>
        {tone === 'success' ? (
          <Check className="w-5 h-5 text-[color:var(--wk-accent)] shrink-0 stroke-[2]" aria-hidden="true" />
        ) : tone === 'live' ? (
          <span className="w-2.5 h-2.5 mx-1 rounded-full shrink-0 animate-pulse motion-reduce:animate-none" style={{ background: 'var(--color-data-telemetry)' }} aria-hidden="true" />
        ) : (
          <Icon className="w-5 h-5 shrink-0 stroke-[2]" style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
        )}
        <div className="flex-1 min-w-0">
          {title && <span className="block wk-subhead">{title}</span>}
          {body && <span className="block wk-caption max-w-prose" style={{ color: bleError && body === bleError ? 'var(--color-status-danger)' : 'var(--color-text-secondary)' }}>{body}</span>}
        </div>
        {action && !onDismiss && (
          <button type="button" onClick={action.onClick} aria-label={action.ariaLabel} className="wk-btn-secondary shrink-0">
            {action.label}
          </button>
        )}
        {onDismiss && <HeaderActionButton icon={X} label={onDismiss.label} onClick={onDismiss.onClick} />}
      </div>
      {action && onDismiss && (
        <button type="button" onClick={action.onClick} aria-label={action.ariaLabel} className="wk-btn-secondary self-start">
          {action.label}
        </button>
      )}
      {children}
    </div>
  );

  // Quiet text actions (forget a device, show more devices, other body parts): one style everywhere.
  const textAction = (label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className="wk-caption underline min-h-[44px] self-start"
      style={{ color: 'var(--color-text-secondary)' }}
    >
      {label}
    </button>
  );

  const hideDeviceCard = (kind: 'scale' | 'tape') => {
    triggerHaptic('light');
    setHiddenNow(kind);
    onHideDeviceCard?.(kind);
  };
  // A hidden card says once where it went, then stays out of the way.
  const hiddenNote = (kind: 'scale' | 'tape') => (
    <p className="wk-caption max-w-prose" role="status">
      Smart {kind} card hidden. Turn it back on in Settings, under Wearable &amp; recovery, or ask the coach to add your smart {kind}.
    </p>
  );

  const scaleAlert = statusRow({
    tone: alertTone,
    title: alertTitle,
    body: alertBody,
    icon: scaleIsPromo ? Scale : Bluetooth,
    action: alertAction ? { label: alertAction === 'Pair' ? 'Pair scale' : alertAction, onClick: handleAlertAction } : null,
    onDismiss: scaleIsPromo && onHideDeviceCard ? { label: 'Hide smart scale card', onClick: () => hideDeviceCard('scale') } : null,
    children: (
      <>
        {nativeFound.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label="Scales nearby">
            {nativeFound.map((scale) => (
              <li key={scale.id}>
                <button type="button" onClick={() => handleChooseNativeScale(scale)} className="wk-btn-secondary w-full justify-start">
                  Pair {scale.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        {capturePhase === 'complete' && !canCaptureMetrics && (
          <p className="wk-caption max-w-prose" style={{ color: 'var(--wk-body)' }}>Add your height, age and sex here and your next weigh-in includes body metrics.</p>
        )}
        <p className="wk-caption max-w-prose">
          Your scale measures body composition with a small electrical current. Don't use a scale like this if you're pregnant or have a pacemaker or other implant.
        </p>
        {bleError && <p className="wk-caption" style={{ color: 'var(--color-status-danger)' }}>{bleError}</p>}
        {offerAllDevices && !scaleBusy && !nativeScanning && !scaleConnected &&
          textAction("Can't find your scale? Show all devices", () => (nativeScale ? startNativePairing(true) : handleConnectScale(true, false, true)))}
        {rememberedScale && !scaleBusy && !nativeScanning && textAction('Forget this scale', () => handleForgetDevice('scale'))}
      </>
    ),
  });

  // The tape: the same row as the scale. Tap a site, wrap the tape, press its button.
  const tapeConnected = bleDeviceKind === 'tape';
  const tapeIsPromo = !rememberedTape && !tapeConnected && !liveTapeReading && !bleError && !bleStatus;
  const tapeRow = hiddenNow === 'tape'
    ? hiddenNote('tape')
    : (bluetoothAvailable || Boolean(rememberedTape)) &&
    !(tapeIsPromo && !showTapeCard) &&
    statusRow({
      tone: liveTapeReading ? 'success' : tapeConnected ? 'live' : 'info',
      icon: tapeIsPromo ? Ruler : Bluetooth,
      onDismiss: tapeIsPromo && onHideDeviceCard ? { label: 'Hide smart tape card', onClick: () => hideDeviceCard('tape') } : null,
      title: tapeIsPromo
        ? 'See where your body is changing'
        : liveTapeReading
        ? `${fromCmToDisplay(liveTapeReading.lengthCm)} ${lengthUnit} for ${activeSiteDef.label.toLowerCase()}`
        : tapeConnected
        ? `${bleDeviceName ?? 'Smart tape'} connected`
        : rememberedTape
        ? rememberedTape.name
        : 'Renpho smart tape',
      body:
        bleError ??
        bleStatus ??
        (tapeIsPromo
          ? 'Tape measurements show where you are adding muscle or losing fat, at your arms, chest, waist or thighs, which the scale can\'t. A Renpho smart tape fills in each one as you measure.'
          : singleSiteMode
          ? `Wrap the tape round your ${activeSiteDef.label.toLowerCase()} and press its button.`
          : 'Tap a body part, wrap the tape round it and press its button. It fills in and moves to the next one.'),
      action: liveTapeReading
        ? {
            label: singleSiteMode ? 'Use' : 'Use & next',
            ariaLabel: `Use ${fromCmToDisplay(liveTapeReading.lengthCm)} ${lengthUnit} for ${activeSiteDef.label.toLowerCase()}`,
            onClick: () => applyTapeReadingToSite(liveTapeReading.lengthCm, activeSiteDef.id, true, true),
          }
        : tapeConnected
        ? null
        : {
            label: rememberedTape ? 'Connect' : 'Pair tape',
            ariaLabel: 'Connect RENPHO Smart Tape',
            onClick: () => handleConnectTape(false, false),
          },
      children: rememberedTape && !tapeConnected ? textAction('Forget this tape', () => handleForgetDevice('tape')) : null,
    });

  const siteRow = (site: (typeof BODY_MEASUREMENT_SITES)[number], index: number) => {
    const prevCm = latestSiteCmByField[site.id];
    return (
      <label
        key={site.id}
        className="flex items-center justify-between gap-3 py-2"
        style={index > 0 ? { borderTop: '1px solid var(--color-border-subtle)' } : undefined}
      >
        <span className="min-w-0">
          <span className="block wk-subhead">{site.label}</span>
          {!lengthValid(siteValues[site.id], site.minCm, site.maxCm) ? (
            <span className="block wk-caption" style={{ color: 'var(--color-status-danger)' }}>Check this number</span>
          ) : prevCm && prevCm > 0 ? (
            <span className="block wk-caption tabular-nums">Last {fromCmToDisplay(prevCm)} {lengthUnit}</span>
          ) : null}
        </span>
        <span className="shrink-0" style={{ width: 128 }}>
          {numberBox(
            site.label,
            siteValues[site.id],
            (v) => setSiteValue(site.id, v),
            lengthUnit,
            lengthValid(siteValues[site.id], site.minCm, site.maxCm),
            () => setActiveSite(site.id)
          )}
        </span>
      </label>
    );
  };

  const saveDisabled = (!valid && !autoSavedBanner) || capturePhase === 'analysing';
  const lastWeighIn = !todayLog?.bodyweightKg && currentWeight > 0 ? units.formatPrecise(currentWeight) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        mode === 'weight'
          ? 'Log weight'
          : singleSiteMode
          ? `Log ${activeSiteDef.label.toLowerCase()} measurement`
          : 'Log measurements'
      }
      className="wk fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 backdrop-blur-md"
      style={{ background: 'var(--color-bg-scrim)' }}
    >
      <div className="wk-card wk-sheet w-full max-w-lg shadow-2xl flex flex-col overflow-hidden max-h-[90vh]">
        <div className="wk-sheet-header">
          <div className="wk-card-header">
            <h3 className="wk-h1 min-w-0">
              {mode === 'weight'
                ? 'Log weight'
                : singleSiteMode
                ? `Log ${activeSiteDef.label.toLowerCase()}`
                : 'Log measurements'}
            </h3>
            <HeaderActionButton
              icon={X}
              label="Close"
              onClick={() => {
                disconnectBle();
                onClose();
              }}
            />
          </div>
        </div>
        <form onSubmit={handleSubmit} className="wk-sheet-body">
          {autoSavedBanner && mode === 'measurements' && statusRow({ tone: 'success', title: autoSavedBanner })}

          {mode === 'weight' ? (
            <>
              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-3">
                  {field('Weight', weightInput, setWeightInput, units.unit, undefined, weightValid, undefined, lastWeighIn ? units.toDisplayPrecise(currentWeight).toString() : undefined)}
                  {field('Body fat (optional)', bodyFat, setBodyFat, '%', undefined, bfValid)}
                </div>
                <p className="wk-caption tabular-nums">
                  {weightKg > 0 && weightValid ? (
                    <>
                      New 7-day average: <strong style={{ color: 'var(--color-text-primary)' }}>{units.formatPrecise(previewEmaKg)}</strong>
                    </>
                  ) : (
                    <>Morning, before eating.{lastWeighIn ? ` Last weigh-in ${lastWeighIn}.` : ''}</>
                  )}
                </p>
              </div>

              {(!heightCm || !athleteAge || !athleteGender) && (
                <fieldset className="flex flex-col gap-3">
                  <legend className="mb-3">
                    <span className="block wk-subhead">About you (optional)</span>
                    <span className="block wk-caption">Asked once, for body metrics</span>
                  </legend>
                  {(!heightCm || !athleteAge) && (
                    <div className="grid grid-cols-2 gap-3">
                      {!heightCm &&
                        (useFeetInches ? (
                          <div role="group" aria-label="Height" className="flex flex-col gap-2 min-w-0">
                            <span className="wk-meta-title">Height</span>
                            <div className="grid grid-cols-2 gap-2">
                              {numberBox('Height feet', heightFeet, setHeightFeet, 'ft', true, undefined, '5', 'numeric')}
                              {numberBox('Height inches', heightInches, setHeightInches, 'in', true, undefined, '10', 'numeric')}
                            </div>
                          </div>
                        ) : (
                          field('Height', height, setHeight, 'cm', undefined, !height || typedHeightCm !== undefined)
                        ))}
                      {!athleteAge && field('Age', ageInput, setAgeInput, 'yrs', undefined, !ageInput || typedAge !== undefined)}
                    </div>
                  )}
                  {!athleteGender && (
                    <div role="group" aria-label="Sex" className="flex flex-col gap-2">
                      <span className="wk-meta-title">Sex</span>
                      <div className="wk-segments grid grid-cols-2">
                        {(['male', 'female'] as const).map((option) => (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={sexInput === option}
                            onClick={() => setSexInput(option)}
                            className={`wk-segment text-center ${sexInput === option ? 'is-active' : ''}`}
                          >
                            {option === 'male' ? 'Male' : 'Female'}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </fieldset>
              )}

              {hiddenNow === 'scale'
                ? hiddenNote('scale')
                : bluetoothAvailable && !(rememberedScale && scaleReachable === null) && !(scaleIsPromo && !showScaleCard) && scaleAlert}
            </>
          ) : singleSiteMode ? (
            <>
              {(() => {
                const prevCm = latestSiteCmByField[activeSiteDef.id];
                const ok = lengthValid(siteValues[activeSiteDef.id], activeSiteDef.minCm, activeSiteDef.maxCm);
                // The sheet's title already names the body part, so the box needs no label of its own.
                return (
                  <div className="flex flex-col gap-2">
                    {numberBox(activeSiteDef.label, siteValues[activeSiteDef.id], (v) => setSiteValue(activeSiteDef.id, v), lengthUnit, ok)}
                    {!ok ? (
                      <span className="wk-caption" style={{ color: 'var(--color-status-danger)' }}>Check this number</span>
                    ) : (
                      <span className="wk-caption tabular-nums">
                        {activeSiteDef.hint}.{prevCm && prevCm > 0 ? ` Last ${fromCmToDisplay(prevCm)} ${lengthUnit}.` : ''}
                      </span>
                    )}
                  </div>
                );
              })()}
              {tapeRow}
              {textAction('Measure other body parts', () => setShowAllSites(true))}
            </>
          ) : (
            <>
              <div className="flex flex-col">
                {BODY_MEASUREMENT_SITES.filter((s) => s.primary).map(siteRow)}
                <button
                  type="button"
                  onClick={() => setShowLimbSites((prev) => !prev)}
                  aria-expanded={showLimbSites}
                  className="w-full flex items-center justify-between gap-3 wk-subhead min-h-[44px] py-2"
                  style={{ borderTop: '1px solid var(--color-border-subtle)', color: 'var(--color-text-secondary)' }}
                >
                  <span>{showLimbSites ? 'Hide arms & legs' : 'Add arms & legs (6 sites)'}</span>
                  {showLimbSites ? <ChevronUp className="wk-chevron stroke-[2]" /> : <ChevronDown className="wk-chevron stroke-[2]" />}
                </button>
                {showLimbSites && (
                  <div style={{ borderTop: '1px solid var(--color-border-subtle)' }}>
                    {BODY_MEASUREMENT_SITES.filter((s) => !s.primary).map(siteRow)}
                  </div>
                )}
              </div>
              {tapeRow}
            </>
          )}

          <button
            type="submit"
            disabled={saveDisabled}
            aria-label={
              mode === 'weight'
                ? 'Save weight'
                : singleSiteMode
                ? `Save ${activeSiteDef.label.toLowerCase()}`
                : 'Save measurements'
            }
            className="wk-button active:scale-[0.98] transition-transform"
            style={saveDisabled ? undefined : { background: 'var(--color-action-primary-bg)', color: 'var(--color-action-primary-fg)' }}
          >
            {capturePhase === 'analysing'
              ? 'Measuring…'
              : autoSavedBanner && (mode === 'measurements' || capturedForm === formSnapshot)
              ? 'Done'
              : mode === 'weight'
              ? 'Save weight'
              : singleSiteMode
              ? `Save ${activeSiteDef.label.toLowerCase()}`
              : 'Save measurements'}
          </button>
        </form>
      </div>
    </div>
  );
};
