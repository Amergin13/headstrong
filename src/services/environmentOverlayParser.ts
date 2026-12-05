import { DAY_MS } from '../utils/date';
import {
  EnvironmentOverlay,
  EnvironmentProfileType,
  EquipmentAvailabilityToken,
  OverlayScope,
} from '../engine/types';
import { computeOverlayExpiryMs, createPresetOverlay } from '../engine/continuityEngine';
import { LB_PER_KG } from '../utils/units';

export interface ParsedOverlayOptions {
  nowMs?: number;
  defaultScope?: OverlayScope;
}

const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * Pure, deterministic, offline parser turning natural-language training environment descriptions
 * (e.g. "Hotel dumbbells only up to 30 kg for the next 5 days") into a structured EnvironmentOverlay.
 *
 * Strictly local — never makes network calls and never computes loads or e1RMs.
 */
export function parseEnvironmentConstraintText(
  rawText: string,
  options?: ParsedOverlayOptions
): EnvironmentOverlay {
  const nowMs = options?.nowMs ?? Date.now();
  const text = (rawText || '').trim();
  const lower = text.toLowerCase();

  if (!text) {
    return createPresetOverlay('HOME_GYM', 'TODAY_ONLY', { nowMs });
  }

  // 1) Parse duration / scope & expiration
  let scope: OverlayScope = options?.defaultScope ?? 'TODAY_ONLY';
  let expiresAtEpochMs: number | null = computeOverlayExpiryMs(scope, nowMs);

  const daysMatch = lower.match(/(?:for\s+(?:the\s+next\s+)?|next\s+)(\d{1,2})\s*days?\b/);
  const weeksMatch = lower.match(/(?:for\s+(?:the\s+next\s+)?|next\s+)(\d{1,2})\s*weeks?\b/);
  const untilWeekdayMatch = lower.match(/\buntil\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);

  if (daysMatch) {
    const days = Math.max(1, Math.min(30, parseInt(daysMatch[1], 10)));
    scope = 'CUSTOM_UNTIL_DATE';
    expiresAtEpochMs = nowMs + days * DAY_MS;
  } else if (weeksMatch) {
    const weeks = Math.max(1, Math.min(6, parseInt(weeksMatch[1], 10)));
    scope = weeks === 1 ? 'WEEK_OVERRIDE' : 'CUSTOM_UNTIL_DATE';
    expiresAtEpochMs = nowMs + weeks * 7 * DAY_MS;
  } else if (untilWeekdayMatch) {
    const targetDay = WEEKDAY_NAMES.indexOf(untilWeekdayMatch[1]);
    const d = new Date(nowMs);
    let delta = targetDay - d.getDay();
    if (delta <= 0) delta += 7;
    d.setDate(d.getDate() + delta);
    d.setHours(23, 59, 59, 999);
    scope = 'CUSTOM_UNTIL_DATE';
    expiresAtEpochMs = d.getTime();
  } else if (/\b(this week|all week|whole week|for the week|for a week)\b/.test(lower)) {
    scope = 'WEEK_OVERRIDE';
    expiresAtEpochMs = computeOverlayExpiryMs('WEEK_OVERRIDE', nowMs);
  } else if (/\b(today|just today|this session|tonight|this morning)\b/.test(lower)) {
    scope = 'TODAY_ONLY';
    expiresAtEpochMs = computeOverlayExpiryMs('TODAY_ONLY', nowMs);
  }

  // 2) Parse max dumbbell cap (kg or lb)
  let maxDumbbellKg: number | null = null;
  const weightCapMatch = lower.match(
    /(?:up\s*to|max(?:imum)?|capped?\s*at|under|<=|≤|to)\s*(\d+(?:\.\d+)?)\s*(kg|kgs|kilos?|lb|lbs|pounds?)\b/
  );
  if (weightCapMatch) {
    const val = parseFloat(weightCapMatch[1]);
    const unitRaw = weightCapMatch[2];
    if (Number.isFinite(val) && val > 0) {
      maxDumbbellKg = unitRaw.startsWith('lb') || unitRaw.startsWith('pound')
        ? Math.round((val / LB_PER_KG) * 2) / 2
        : Math.round(val * 2) / 2;
    }
  }

  // 3) Parse session duration cap (minutes)
  let maxSessionMinutes: number | null = null;
  const minsMatch = lower.match(/\b(\d{2,3})\s*(?:min|mins|minutes?)\b/);
  if (minsMatch) {
    const mins = parseInt(minsMatch[1], 10);
    if (Number.isFinite(mins) && mins >= 10 && mins <= 120) {
      maxSessionMinutes = mins;
    }
  } else if (/\b(short on time|quick|express|rush|rushed|half hour)\b/.test(lower)) {
    maxSessionMinutes = 30;
  }

  // 4) Parse equipment availability & profile type
  const mentionsNoEquipment = /\b(bodyweight|no equipment|no gear|no weights?|calisthenics|zero equipment|nothing)\b/.test(lower);
  const mentionsDumbbells =
    (/\b(dumbbells?|dbs?|hotel gym)\b/.test(lower) || (/\bhotel\b/.test(lower) && !mentionsNoEquipment)) &&
    !/\bno dumbbells?\b/.test(lower);
  const mentionsBarbell = /\b(barbell|full gym|back at the gym|home gym|commercial gym)\b/.test(lower) && !/\bno barbell\b/.test(lower) && !/\bdumbbells?\s+only\b/.test(lower);
  const mentionsNoBench = /\b(no bench|without a? ?bench|floor only)\b/.test(lower);
  const mentionsCable = /\b(cables?|pulley)\b/.test(lower) && !/\bno cables?\b/.test(lower);
  const mentionsMachine = /\b(machines?|pin[- ]?loaded|smith)\b/.test(lower) && !/\bno machines?\b/.test(lower);
  const mentionsPullupBar = /\b(pull[- ]?up bar|chin[- ]?up bar)\b/.test(lower);
  const mentionsTrx = /\b(trx|rings|suspension)\b/.test(lower);
  const mentionsBands = /\b(bands?|resistance band)\b/.test(lower);

  const equipment = new Set<EquipmentAvailabilityToken>(['NONE']);
  let activeProfileType: EnvironmentProfileType = 'CUSTOM';

  if (mentionsNoEquipment && !mentionsDumbbells && !mentionsBarbell && !mentionsMachine && !mentionsCable) {
    activeProfileType = 'BODYWEIGHT';
    if (mentionsPullupBar) equipment.add('PULLUP_BAR');
    if (mentionsTrx) equipment.add('TRX');
    if (mentionsBands) equipment.add('BANDS');
  } else if (mentionsDumbbells && !mentionsBarbell) {
    activeProfileType = 'HOTEL_DUMBBELLS';
    equipment.add('DUMBBELLS');
    if (!mentionsNoBench) equipment.add('BENCH');
    if (mentionsCable) equipment.add('CABLE');
    if (mentionsMachine) equipment.add('MACHINE');
    if (mentionsPullupBar) equipment.add('PULLUP_BAR');
    if (mentionsTrx) equipment.add('TRX');
    if (mentionsBands) equipment.add('BANDS');
  } else if (mentionsBarbell && !maxSessionMinutes) {
    return createPresetOverlay('HOME_GYM', 'TODAY_ONLY', { nowMs });
  } else if (maxSessionMinutes != null && !mentionsDumbbells && !mentionsNoEquipment && !mentionsMachine && !mentionsCable) {
    return createPresetOverlay('TIME_CONSTRAINED', scope, {
      nowMs,
      maxSessionMinutes,
      expiresAtEpochMs,
      sourcePrompt: text,
    });
  } else {
    // Custom equipment list
    if (mentionsBarbell) equipment.add('BARBELL');
    if (mentionsDumbbells) equipment.add('DUMBBELLS');
    if (!mentionsNoBench && (mentionsBarbell || mentionsDumbbells || /\bbench\b/.test(lower))) {
      equipment.add('BENCH');
    }
    if (mentionsCable) equipment.add('CABLE');
    if (mentionsMachine) equipment.add('MACHINE');
    if (mentionsPullupBar) equipment.add('PULLUP_BAR');
    if (mentionsTrx) equipment.add('TRX');
    if (mentionsBands) equipment.add('BANDS');
    if (equipment.size === 1) {
      activeProfileType = 'BODYWEIGHT';
    }
  }

  let label: string;
  if (activeProfileType === 'HOTEL_DUMBBELLS') {
    label = maxDumbbellKg ? `Hotel Dumbbells (≤${maxDumbbellKg} kg)` : 'Hotel Dumbbells';
  } else if (activeProfileType === 'BODYWEIGHT') {
    label = 'Bodyweight Only';
  } else {
    label = maxDumbbellKg ? `Custom Gym (≤${maxDumbbellKg} kg)` : 'Custom Gym';
  }

  return {
    overlayId: `overlay-parsed-${nowMs}`,
    activeProfileType,
    label,
    availableEquipment: Array.from(equipment),
    maxDumbbellKg,
    dumbbellStepKg: equipment.has('DUMBBELLS') ? 2 : null,
    maxSessionMinutes,
    scope,
    expiresAtEpochMs,
    sourcePrompt: text,
    createdAtEpochMs: nowMs,
  };
}

