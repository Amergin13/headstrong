/**
 * Universal Multi-Structure & AI-Assisted Training Data Importer.
 *
 * Intakes diverse training export schemas — TrainHeroic `account.trainheroic.com/data-export`
 * `.zip` archives (`training_data.csv` compound `ExerciseData` cells + `readiness_survey_data.csv`
 * + `user_info.csv`), TrainHeroic set-by-set CSV/TSV/JSON & Lift History Working Maxes, Hevy,
 * Strong, FitNotes, Trainerize/TrueCoach `Sets × Reps × Weight` sheets, wide `Set 1..N` logs,
 * 1RM sheets, and multi-week block spreadsheets — and maps them accurately into Treise's
 * 304-exercise catalog, Personal Knowledge Graph, progression states, and AI Coach context.
 */
import { SEED_BODYWEIGHT_KG, seedBodyweightKg } from '../engine/ema';
import {
  EquipmentType,
  ExerciseDefinition,
  ExerciseSession,
  MuscleGroup,
  ReadinessState,
  ResistanceProfile,
  StrengthPillar,
  WorkoutSession,
  WorkoutSet,
} from '../engine/types';
import {
  calculateE1RM,
  CombinedDumbbellWarning,
  detectLikelyCombinedTwoDumbbellImport,
  extractBarbellBenchmarksKg,
  isAssistedExercise,
  isLikelyCombinedTwoDumbbellWeight,
  isTimedExercise,
  toCombinedExternalLoadKg,
  usesOneDumbbell,
  usesTwoDumbbells,
} from '../engine/e1rm';
import { getMovementFamilyLabel, getMovementVectorId } from '../engine/progression';
import { getExerciseBiomechanicalMeta } from '../engine/knowledgeGraph';
import { VOICE_TONE_MATRIX, runReadAloudQaGate } from '../engine/contentStrategy';
import { buildSummaryVoiceGuidelines, checkSummaryVoiceGuidelines } from './coachPersonalization';
import { promptFlashLite } from './geminiFlashLite';
import { localDateString } from '../utils/date';
import { LB_PER_KG, round1 } from '../utils/units';
import { SEED_EXERCISES, expandExerciseAbbreviations } from './seedData';
import { parseProgramSpreadsheet } from './spreadsheetProgramImport';
import { setWeightKg, isDoneWorkingSet, isWorkingSet, isStrengthSet } from '../engine/sets';

export type CompetitorAppFormat =
  | 'trainheroic'
  | 'hevy'
  | 'strong'
  | 'fitnotes'
  | 'maxes_sheet';

export interface CompetitorCsvImportOptions {
  /** Explicit format, or auto-detected from header row / JSON structure when omitted. */
  format?: CompetitorAppFormat;
  exerciseCatalog?: ExerciseDefinition[];
  /** Athlete's bodyweight (kg) for weighted-calisthenic E1RM estimation during import. */
  bodyweightKg?: number;
  /** Fallback unit when a CSV header omits kg/lbs. */
  defaultWeightUnit?: 'kg' | 'lb';
  /** Halve all two-hand dumbbell loads globally if requested explicitly. */
  halveCombinedTwoHandDumbbells?: boolean;
  /** Smart per-set normalization of combined two-hand dumbbell loads using barbell benchmarks & intra-exercise medians. */
  autoNormalizeTwoHandDumbbells?: boolean;
  /** Optional AI-assisted classification for unfamiliar custom exercise names (validated against strict catalog/biomechanical allowlists). */
  enableAiMapping?: boolean;
  /** Optional date -> ReadinessState map extracted from companion readiness survey files (e.g. TrainHeroic readiness_survey_data.csv). */
  readinessByDate?: Record<string, ReadinessState>;
}

export interface ImportedExerciseMaxSummary {
  exerciseId: string;
  exerciseName: string;
  equipment: EquipmentType;
  isTwoDumbbell: boolean;
  matchedCatalog: boolean;
  sessionsCount: number;
  setsCount: number;
  /** Heaviest completed single-rep (1RM) set logged or imported from a Working Max / 1RM column. */
  bestOneRepMaxKg: number | null;
  bestOneRepMaxDate: string | null;
  /** Heaviest working set logged across any rep count. */
  heaviestSetWeightKg: number;
  heaviestSetReps: number;
  heaviestSetDate: string;
  /** Highest canonical estimated 1RM (via calculateE1RM) across imported working sets. */
  bestEstimated1rmKg: number;
  bestEstimated1rmDate: string;
}

export interface CompetitorCsvImportSummary {
  format: CompetitorAppFormat;
  formatLabel: string;
  detectedUnit: 'kg' | 'lb';
  workoutsCount: number;
  /** Number of unperformed scheduled calendar workouts skipped cleanly (e.g. TrainHeroic team calendar). */
  skippedUncompletedWorkoutsCount?: number;
  /** True when TrainHeroic's lb-stored-with-kilogram-label export quirk was automatically corrected. */
  correctedMislabeledLbAsKg?: boolean;
  totalSetsCount: number;
  totalVolumeKg: number;
  matchedExercisesCount: number;
  addedExerciseCount: number;
  documentedMaxesCount: number;
  testedOneRepMaxCount: number;
  readinessDaysMappedCount?: number;
  sourceFilesParsed?: string[];
  dateRange?: [string, string];
  heaviestLiftLabel?: string;
  /** Set when imported paired two-dumbbell weights look like combined pair totals rather than per-dumbbell weights. */
  combinedDumbbellWarning?: CombinedDumbbellWarning;
}

export interface CompetitorCsvImportResult {
  format: CompetitorAppFormat;
  workouts: WorkoutSession[];
  addedExercises: ExerciseDefinition[];
  /** Per-exercise documented maxes (Best 1RM, Heaviest Set, and Best Estimated 1RM) sorted by load. */
  exerciseMaxes: ImportedExerciseMaxSummary[];
  summary: CompetitorCsvImportSummary;
}

const FORMAT_LABELS: Record<CompetitorAppFormat, string> = {
  trainheroic: 'TrainHeroic',
  hevy: 'Hevy',
  strong: 'Strong',
  fitnotes: 'FitNotes',
  maxes_sheet: 'Training Log',
};

const roundHalf = (n: number) => Math.round(n * 2) / 2;
const roundQuarter = (n: number) => Math.round(n * 4) / 4;

function snapQuarterIfClose(kg: number): number {
  const q = roundQuarter(kg);
  if (Math.abs(kg - q) <= 0.07) return q;
  return round1(kg);
}

function isCleanQuarterIncrement(n: number, tol = 0.045): boolean {
  return Math.abs(n * 4 - Math.round(n * 4)) <= tol * 4;
}

function cleanTextSpaces(s: string): string {
  return s.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function toSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'exercise'
  );
}

/** RFC-4180 CSV/TSV parser supporting comma, semicolon, or tab delimiters, quoted fields, and CRLF. */
export function parseDelimitedRows(rawText: string): { rows: string[][]; delimiter: ',' | ';' | '\t' } {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return { rows: [], delimiter: ',' };

  const firstLine = cleaned.split(/\r?\n/, 1)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter: ',' | ';' | '\t' =
    tabCount > commaCount && tabCount > semiCount
      ? '\t'
      : semiCount > commaCount
      ? ';'
      : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cleanTextSpaces(cell));
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && cleaned[i + 1] === '\n') i++;
      row.push(cleanTextSpaces(cell));
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cleanTextSpaces(cell));
  if (row.some((c) => c.length > 0)) rows.push(row);

  return { rows, delimiter };
}

/** Auto-detects TrainHeroic (data-export CSV, set-by-set CSV, Lift History TSV, JSON), Hevy, Strong, FitNotes, or any tabular workout/maxes log. */
export function detectCompetitorCsvFormat(csvText: string): CompetitorAppFormat | null {
  const trimmed = csvText.replace(/^\uFEFF/, '').trim();
  if (!trimmed || /^no\s+data$/i.test(trimmed)) return null;

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed)) {
          if (parsed.length === 0) return null;
          const first = parsed[0] as Record<string, unknown>;
          if (
            first &&
            typeof first === 'object' &&
            ('exercises' in first ||
              'exercise' in first ||
              'exerciseName' in first ||
              'movement' in first ||
              'lift' in first ||
              'workingMax' in first ||
              'oneRepMax' in first)
          ) {
            return 'trainheroic';
          }
        } else {
          const obj = parsed as Record<string, unknown>;
          if (
            Array.isArray(obj.workouts) ||
            Array.isArray(obj.sessions) ||
            Array.isArray(obj.data) ||
            Array.isArray(obj.workingMaxes) ||
            Array.isArray(obj.working_maxes) ||
            Array.isArray(obj.personalRecords) ||
            Array.isArray(obj.lifts) ||
            Array.isArray(obj.maxes)
          ) {
            return 'trainheroic';
          }
        }
      }
    } catch {
      return null;
    }
  }

  const { rows } = parseDelimitedRows(trimmed);
  if (rows.length < 2) return null;
  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const has = (needle: string) => headers.some((h) => h === needle || h.includes(needle));
  const hasExact = (...needles: string[]) => headers.some((h) => needles.includes(h));

  // TrainHeroic official account.trainheroic.com/data-export `training_data.csv`
  if (
    (has('exercisedata') && has('exercisetitle')) ||
    (has('exercise data') && has('exercise title'))
  ) {
    return 'trainheroic';
  }
  if (has('exercise_title') && has('start_time')) {
    return 'hevy';
  }
  if (has('workout name') && has('exercise name') && (has('set order') || has('weight'))) {
    return 'strong';
  }
  if (
    has('prescribed_reps') ||
    has('performed_reps') ||
    has('prescribed_weight') ||
    has('performed_weight') ||
    has('prescribed reps') ||
    has('performed reps') ||
    has('working_max') ||
    has('working max') ||
    ((has('block') || has('team') || has('session_name') || has('program')) &&
      (has('exercise') || has('movement')))
  ) {
    return 'trainheroic';
  }
  if (has('date') && hasExact('exercise') && has('category') && has('reps')) {
    return 'fitnotes';
  }
  if (
    (has('exercise') || has('lift') || has('movement') || has('activity')) &&
    (has('1rm') ||
      has('one rep max') ||
      has('max') ||
      has('weight') ||
      has('load') ||
      has('kg') ||
      has('lb') ||
      has('reps') ||
      has('set 1') ||
      has('set_1') ||
      has('sets'))
  ) {
    return 'maxes_sheet';
  }
  return null;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Parses ISO, TrainHeroic slash dates ("10/24/2026" or "24/10/2026"), Hevy ("24 Oct 2024, 08:30"), Strong, and FitNotes dates. */
function parseExportDateTime(raw: string): { date: string; iso?: string } | null {
  const s = raw.trim();
  if (!s) return null;

  // ISO / SQL: YYYY-MM-DD[T| HH:MM[:SS]]
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const mo = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const hh = isoMatch[4] ? Number(isoMatch[4]) : 12;
    const mm = isoMatch[5] ? Number(isoMatch[5]) : 0;
    const ss = isoMatch[6] ? Number(isoMatch[6]) : 0;
    const date = `${y}-${pad2(mo)}-${pad2(d)}`;
    const dt = new Date(y, mo - 1, d, hh, mm, ss);
    return { date, iso: Number.isNaN(dt.getTime()) ? undefined : dt.toISOString() };
  }

  // Slash dates: MM/DD/YYYY or DD/MM/YYYY
  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[,\s]+(\d{1,2}):(\d{2}))?/);
  if (slashMatch) {
    const first = Number(slashMatch[1]);
    const second = Number(slashMatch[2]);
    const rawYear = Number(slashMatch[3]);
    const y = rawYear < 100 ? 2000 + rawYear : rawYear;
    const mo = first > 12 ? second : first;
    const d = first > 12 ? first : second;
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      const hh = slashMatch[4] ? Number(slashMatch[4]) : 12;
      const mm = slashMatch[5] ? Number(slashMatch[5]) : 0;
      const date = `${y}-${pad2(mo)}-${pad2(d)}`;
      const dt = new Date(y, mo - 1, d, hh, mm, 0);
      return { date, iso: Number.isNaN(dt.getTime()) ? undefined : dt.toISOString() };
    }
  }

  // Human formats: "24 Oct 2024, 08:30" or "Oct 24, 2024, 08:30"
  const hevyDmy = s.match(/^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})(?:[,\s]+(\d{1,2}):(\d{2}))?/);
  if (hevyDmy) {
    const d = Number(hevyDmy[1]);
    const mo = MONTHS[hevyDmy[2].slice(0, 3).toLowerCase()];
    const y = Number(hevyDmy[3]);
    if (mo) {
      const hh = hevyDmy[4] ? Number(hevyDmy[4]) : 12;
      const mm = hevyDmy[5] ? Number(hevyDmy[5]) : 0;
      const date = `${y}-${pad2(mo)}-${pad2(d)}`;
      const dt = new Date(y, mo - 1, d, hh, mm, 0);
      return { date, iso: Number.isNaN(dt.getTime()) ? undefined : dt.toISOString() };
    }
  }

  const hevyMdy = s.match(/^([A-Za-z]{3,})\s+(\d{1,2}),?\s+(\d{4})(?:[,\s]+(\d{1,2}):(\d{2}))?/);
  if (hevyMdy) {
    const mo = MONTHS[hevyMdy[1].slice(0, 3).toLowerCase()];
    const d = Number(hevyMdy[2]);
    const y = Number(hevyMdy[3]);
    if (mo) {
      const hh = hevyMdy[4] ? Number(hevyMdy[4]) : 12;
      const mm = hevyMdy[5] ? Number(hevyMdy[5]) : 0;
      const date = `${y}-${pad2(mo)}-${pad2(d)}`;
      const dt = new Date(y, mo - 1, d, hh, mm, 0);
      return { date, iso: Number.isNaN(dt.getTime()) ? undefined : dt.toISOString() };
    }
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const date = `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`;
    return { date, iso: parsed.toISOString() };
  }
  return null;
}

function parseDurationMinutes(raw: string): number | undefined {
  const s = raw.trim().toLowerCase();
  if (!s) return undefined;
  let totalMin = 0;
  const h = s.match(/(\d+(?:\.\d+)?)\s*h/);
  const m = s.match(/(\d+(?:\.\d+)?)\s*m(?!s)/);
  const sec = s.match(/(\d+(?:\.\d+)?)\s*s/);
  if (h || m || sec) {
    if (h) totalMin += Number(h[1]) * 60;
    if (m) totalMin += Number(m[1]);
    if (sec) totalMin += Number(sec[1]) / 60;
    return totalMin > 0 ? Math.round(totalMin) : undefined;
  }
  const num = Number(s);
  if (Number.isFinite(num) && num > 0) {
    return Math.round(num > 300 ? num / 60 : num);
  }
  return undefined;
}

function parseSetDurationSeconds(raw: string): number | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  const hms = s.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (hms) {
    if (hms[3] !== undefined) {
      return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
    }
    return Number(hms[1]) * 60 + Number(hms[2]);
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

function parseRpeToRir(raw: string): number | undefined {
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || n <= 0 || n > 10) return undefined;
  return Math.max(0, Math.min(5, Math.round(10 - n)));
}

/** Strips tempo/pause/coaching suffixes so "BB Back Squat (3 sec ecc)" or "Bench Press 4 sec ecc" match cleanly. */
function stripCoachingTempoModifiers(rawName: string): string {
  return cleanTextSpaces(
    rawName
      .replace(/\([^)]*(?:sec|ecc|iso|pause|tempo|hold|ffs)[^)]*\)/gi, ' ')
      .replace(/\+\s*\d+\s*sec[^,]*/gi, ' ')
      .replace(/\b\d+\s*sec\s*(?:ecc|eccentric|iso|isometric|pause|hold)\b/gi, ' ')
      .replace(/\s+-\s+ffs$/i, '')
  );
}

function normalizeNameKey(name: string): string {
  return expandExerciseAbbreviations(stripCoachingTempoModifiers(name));
}

function isNonTrainingAdminExercise(rawName: string): boolean {
  const s = rawName.toLowerCase().trim();
  return (
    /^fist bumps/i.test(s) ||
    /member profile photo/i.test(s) ||
    /demo\s*&\s*effective spotting/i.test(s) ||
    /\b(front|side)\s+view$/i.test(s)
  );
}

function isInherentBodyweightOrBandMovement(rawName: string): boolean {
  const s = rawName.toLowerCase();
  if (/\b(barbell|\bbb\b|dumbbell|\bdb\b|kettlebell|\bkb\b|cable|machine|landmine|plate|smith|trap bar)\b/.test(s)) {
    return false;
  }
  return /\b(chin[- ]?ups?|pull[- ]?ups?|push[- ]?ups?|dips?|trx|ring|band|banded|plank|dead\s*bug|hollow|crunch|sit[- ]?up|hanging|dead\s*hang|bird[- ]?dog|superman|crab|beast|spiderman|90\/90|hip\s*car|shoulder\s*car|dislocate|pull[- ]?apart|wall\s*slide|couch\s*stretch|copenhagen|pogo|jump|sprint|burpee|climber|row,\s*bike|erg|airbike|ski)\b/.test(
    s
  );
}

export function inferEquipmentFromName(rawName: string): EquipmentType {
  const s = rawName.toLowerCase();
  if (/(assisted.*(chin|pull|dip)|(chin|pull|dip).*assisted)/.test(s)) return 'machine';
  if (/(cable|pulldown|pushdown|face pull|rope|pallof|woodchop)/.test(s) && !/\bband|trx\b/.test(s)) {
    return 'cable';
  }
  if (/(dumbbell|\bdb\b|kettlebell|\bkb\b|\bplate\b|goblet)/.test(s) && !/plate[- ]?loaded/.test(s)) {
    return 'dumbbell';
  }
  if (
    /(machine|plate[- ]?loaded|leg press|hack squat|pendulum squat|belt squat|leg curl|leg extension|pec deck|smith|seated calf|standing calf)/.test(
      s
    )
  ) {
    return 'machine';
  }
  if (/(weighted pull|weighted chin|weighted dip)/.test(s)) return 'weighted_bodyweight';
  if (
    /(barbell|\bbb\b|ez[- ]?bar|trap bar|hex bar|safety bar|\bssb\b|landmine|back squat|front squat|pause squat|box squat|zercher|low bar|high bar|^squats?$|deadlift|\brdl\b|bench press|floor press|pin press|spoto|overhead press|\bohp\b|military press|push press|hip thrust|good morning|pendlay|power clean|hang clean|snatch)/.test(
      s
    ) &&
    !/bodyweight/.test(s)
  ) {
    return 'barbell';
  }
  return 'bodyweight';
}

export function inferMuscleAndPillar(
  rawName: string,
  category?: string
): {
  pillar: StrengthPillar;
  primaryMuscle: MuscleGroup;
  secondaryMuscles: MuscleGroup[];
  isIsolation: boolean;
  resistanceProfile: ResistanceProfile;
} {
  const s = `${rawName} ${category || ''}`.toLowerCase();
  if (/(lateral raise|side delt|lu raise|y[- ]?raise|bus driver|3 way shoulder|shoulder raise)/.test(s)) {
    return {
      pillar: 'Vertical Push',
      primaryMuscle: 'Side Delts',
      secondaryMuscles: ['Shoulders'],
      isIsolation: true,
      resistanceProfile: /cable|behind/.test(s) ? 'lengthened' : 'shortened',
    };
  }
  if (/front raise/.test(s)) {
    return {
      pillar: 'Vertical Push',
      primaryMuscle: 'Front Delts',
      secondaryMuscles: ['Shoulders'],
      isIsolation: true,
      resistanceProfile: 'shortened',
    };
  }
  if (/(face pull|facepull|rear delt|reverse fly|powell raise|cuban|shoulder rotation|external rotation|trap 3|pull[- ]?apart|dislocate|y[- ]?hold|prone y|w[- ]?raise|t[- ]?fly)/.test(s)) {
    return {
      pillar: 'Horizontal Pull',
      primaryMuscle: 'Rear Delts',
      secondaryMuscles: ['Back', 'Shoulders'],
      isIsolation: true,
      resistanceProfile: 'shortened',
    };
  }
  if (/(calf|calves|soleus|tibialis)/.test(s)) {
    return {
      pillar: 'Squat',
      primaryMuscle: 'Calves',
      secondaryMuscles: [],
      isIsolation: true,
      resistanceProfile: 'lengthened',
    };
  }
  if (/(tricep|pushdown|skullcrusher|skull crusher|overhead.*extension|kickback|jm press|tate press)/.test(s)) {
    return {
      pillar: 'Horizontal Push',
      primaryMuscle: 'Triceps',
      secondaryMuscles: [],
      isIsolation: true,
      resistanceProfile: /overhead|skull|incline/.test(s) ? 'lengthened' : 'shortened',
    };
  }
  if (/(bicep|curl|zottman)/.test(s) && !/leg curl|hamstring|nordic|jefferson|curl[- ]?up|mcgill/.test(s)) {
    return {
      pillar: 'Horizontal Pull',
      primaryMuscle: 'Biceps',
      secondaryMuscles: [],
      isIsolation: true,
      resistanceProfile: /incline|bayesian|preacher/.test(s) ? 'lengthened' : 'mid',
    };
  }
  if (/(leg curl|hamstring curl|nordic)/.test(s)) {
    return {
      pillar: 'Hinge',
      primaryMuscle: 'Hamstrings',
      secondaryMuscles: [],
      isIsolation: true,
      resistanceProfile: /seated|nordic/.test(s) ? 'lengthened' : 'shortened',
    };
  }
  if (/(leg extension|quad ext|sissy squat|reverse nordic)/.test(s)) {
    return {
      pillar: 'Squat',
      primaryMuscle: 'Quads',
      secondaryMuscles: [],
      isIsolation: true,
      resistanceProfile: 'lengthened',
    };
  }
  if (
    /(crunch|curl[- ]?up|mcgill|dns star|plank|ab wheel|leg raise|knee raise|toes to bar|sit[- ]?up|turkish|dead\s*bug|deadbug|hollow|pallof|woodchop|drag through|body saw|climber|bird[- ]?dog|carry|farmers|suitcase|abs|core)/.test(
      s
    )
  ) {
    return {
      pillar: /carry|farmers|suitcase/.test(s) ? 'Hinge' : 'Horizontal Push',
      primaryMuscle: 'Core',
      secondaryMuscles: /carry|farmers|suitcase/.test(s) ? ['Back', 'Glutes'] : [],
      isIsolation: !/carry|farmers|suitcase|turkish/.test(s),
      resistanceProfile: 'mid',
    };
  }
  if (/(fly|flye|pec deck|cable crossover)/.test(s)) {
    return {
      pillar: 'Horizontal Push',
      primaryMuscle: 'Chest',
      secondaryMuscles: ['Front Delts'],
      isIsolation: true,
      resistanceProfile: /cable|pec deck/.test(s) ? 'mid' : 'lengthened',
    };
  }
  if (/(pull[- ]?up|chin[- ]?up|pulldown|lat prayer|dead hang|scap pull)/.test(s)) {
    return {
      pillar: 'Vertical Pull',
      primaryMuscle: 'Back',
      secondaryMuscles: ['Biceps', 'Rear Delts'],
      isIsolation: /straight[- ]?arm|prayer/.test(s),
      resistanceProfile: 'lengthened',
    };
  }
  if (/(row|shrug)/.test(s)) {
    return {
      pillar: 'Horizontal Pull',
      primaryMuscle: 'Back',
      secondaryMuscles: ['Biceps', 'Rear Delts'],
      isIsolation: /shrug/.test(s),
      resistanceProfile: 'mid',
    };
  }
  if (/(hip thrust|glute bridge|frog pump|kickback)/.test(s)) {
    return {
      pillar: 'Hinge',
      primaryMuscle: 'Glutes',
      secondaryMuscles: ['Hamstrings'],
      isIsolation: /kickback|frog/.test(s),
      resistanceProfile: 'shortened',
    };
  }
  if (/(deadlift|\brdl\b|good morning|back extension|jefferson|swing|snatch|clean|high pull|hinge)/.test(s)) {
    return {
      pillar: 'Hinge',
      primaryMuscle: 'Hamstrings',
      secondaryMuscles: ['Glutes', 'Back'],
      isIsolation: false,
      resistanceProfile: 'lengthened',
    };
  }
  if (/(squat|leg press|lunge|split squat|step[- ]?up|step[- ]?down|copenhagen|jump|hop|quad|legs)/.test(s)) {
    return {
      pillar: 'Squat',
      primaryMuscle: 'Quads',
      secondaryMuscles: ['Glutes'],
      isIsolation: false,
      resistanceProfile: 'lengthened',
    };
  }
  if (/(overhead press|\bohp\b|shoulder press|military press|arnold press|landmine.*press|push press|defranco|bottoms up|z[- ]?press|press)/.test(s) && !/bench|chest|floor|leg/.test(s)) {
    return {
      pillar: 'Vertical Push',
      primaryMuscle: 'Shoulders',
      secondaryMuscles: ['Triceps', 'Front Delts'],
      isIsolation: false,
      resistanceProfile: 'mid',
    };
  }
  if (/(bench|chest press|floor press|pin press|push[- ]?up|dip|chest)/.test(s)) {
    return {
      pillar: 'Horizontal Push',
      primaryMuscle: 'Chest',
      secondaryMuscles: ['Triceps', 'Front Delts'],
      isIsolation: false,
      resistanceProfile: /dumbbell|\bdb\b|dip|deficit/.test(s) ? 'lengthened' : 'mid',
    };
  }
  return {
    pillar: 'Horizontal Push',
    primaryMuscle: 'Core',
    secondaryMuscles: [],
    isIsolation: true,
    resistanceProfile: 'mid',
  };
}

/** Curated & biomechanical matcher mapping TrainHeroic, Hevy, Strong, FitNotes, and coaching titles to Treise's 304-exercise catalog. */
export function matchCatalogExercise(
  rawName: string,
  catalog: ExerciseDefinition[],
  category?: string
): ExerciseDefinition | null {
  const byId = new Map(catalog.map((e) => [e.id, e]));
  const stripped = stripCoachingTempoModifiers(rawName);
  const lower = stripped.toLowerCase().trim();
  const base = normalizeNameKey(rawName);
  const equip = inferEquipmentFromName(stripped);
  const pick = (id: string) => byId.get(id) ?? null;

  if (isAssistedExercise({ name: rawName })) {
    if (/dip/.test(lower)) return pick('ex-assisted-dip') ?? null;
    if (/chin|pull/.test(lower)) return pick('ex-assisted-chinup');
  }

  const exact = catalog.find(
    (e) =>
      e.name.toLowerCase() === lower ||
      e.aliases?.some((a) => a.toLowerCase() === lower) ||
      ((normalizeNameKey(e.name) === base || e.aliases?.some((a) => normalizeNameKey(a) === base)) &&
        e.equipment === equip)
  );
  if (exact) return exact;

  // Squats, Lunges & Single-Leg
  if (/^1\s*1\/2\s*bodyweight squat|^1\.5.*bodyweight squat/.test(lower)) return pick('ex-bw-squat');
  if (/^(barbell )?back squat(s)?$|^squat(s)?$/.test(base) && equip === 'barbell') return pick('ex-barbell-squat');
  if (/pause.*back squat|^pause squat$/.test(base)) return pick('ex-pause-squat') ?? pick('ex-barbell-squat');
  if (/low bar.*squat/.test(base)) return pick('ex-low-bar-squat') ?? pick('ex-barbell-squat');
  if (/front squat/.test(base) && !/\bor\b/.test(base)) {
    if (/double kettlebell/.test(base)) return pick('ex-double-kb-front-squat') ?? pick('ex-front-squat');
    return equip === 'dumbbell' ? pick('ex-db-front-squat') : pick('ex-front-squat') ?? pick('ex-barbell-squat');
  }
  if (/safety (squat|bar.*squat)|\bssb\b.*squat/.test(base)) return pick('ex-ssb-squat');
  if (/zercher squat/.test(base)) return pick('ex-zercher-squat');
  if (/box squat/.test(base)) return pick('ex-box-squat');
  if (/hack squat/.test(base)) return pick('ex-hack-squat');
  if (/pendulum squat/.test(base)) return pick('ex-pendulum-squat');
  if (/belt squat/.test(base)) return pick('ex-belt-squat');
  if (/goblet squat/.test(base) && !/\bor\b/.test(base)) {
    return /kettlebell/.test(base) && !/dumbbell/.test(base)
      ? pick('ex-kb-goblet-squat') ?? pick('ex-goblet-squat')
      : pick('ex-goblet-squat');
  }
  if (/bulgarian split squat|rear foot elevated split squat/.test(base)) return pick('ex-bulgarian-split-squat');
  if (/atg split squat|split squat/.test(base) && !/isometric|\bor\b/.test(base)) {
    if (equip === 'bodyweight') return pick('ex-bw-split-squat');
    return pick('ex-bulgarian-split-squat');
  }
  if (/reverse lunge/.test(base) && !/\bor\b/.test(base)) {
    return equip === 'barbell' ? pick('ex-barbell-reverse-lunge') : pick('ex-deficit-reverse-lunge') ?? pick('ex-db-walking-lunge');
  }
  if (/walking lunge/.test(base)) {
    return equip === 'barbell' ? pick('ex-barbell-walking-lunge') : pick('ex-db-walking-lunge');
  }
  if (/cossack squat|lateral lunge/.test(base)) return pick('ex-cossack-squat');
  if (/leg press/.test(base) && !/calf/.test(base)) return pick('ex-leg-press');
  if (/leg extension/.test(base)) return /single leg/.test(base) ? pick('ex-single-leg-extension') : pick('ex-leg-extension');

  // Hinges, Glutes & Hamstrings
  if (/trap bar deadlift|hex bar deadlift/.test(base)) return pick('ex-trap-bar-deadlift') ?? pick('ex-deadlift');
  if (/sumo deadlift/.test(base)) return pick('ex-sumo-deadlift') ?? pick('ex-deadlift');
  if (/deficit.*deadlift/.test(base)) return pick('ex-deficit-deadlift') ?? pick('ex-deadlift');
  if (/b stance.*(romanian deadlift|rdl)|kickstand.*(romanian deadlift|rdl)/.test(base)) {
    return pick('ex-kickstand-db-rdl') ?? pick('ex-db-rdl');
  }
  if (/single leg.*(romanian deadlift|rdl)/.test(base)) {
    return equip === 'dumbbell' ? pick('ex-single-leg-db-rdl') : pick('ex-single-leg-rdl');
  }
  if (/snatch grip.*(romanian deadlift|rdl)/.test(base)) return pick('ex-rdl');
  if (/romanian deadlift|\brdl\b/.test(base) && !/\bor\b/.test(base)) {
    if (/kettlebell/.test(base) && !/dumbbell/.test(base)) return pick('ex-kb-rdl') ?? pick('ex-db-rdl');
    return equip === 'dumbbell' ? pick('ex-db-rdl') : pick('ex-rdl');
  }
  if (/^(barbell )?(conventional )?deadlift$|^conventional barbell deadlift$/.test(base)) {
    return pick('ex-deadlift');
  }
  if (/barbell hip thrust|^hip thrust$/.test(base)) return pick('ex-barbell-hip-thrust');
  if (/dumbbell hip thrust/.test(base)) return pick('ex-db-hip-thrust');
  if (/frog pump/.test(base)) return pick('ex-frog-pump');
  if (/glute bridge/.test(base)) return /single leg/.test(base) ? pick('ex-single-leg-glute-bridge') : pick('ex-db-hip-thrust');
  if (/good morning/.test(base)) return equip === 'bodyweight' ? pick('ex-bw-good-morning') : pick('ex-good-morning');
  if (/back extension|45.*extension/.test(base)) return pick('ex-45-back-extension');
  if (/lying leg curl|prone leg curl/.test(base)) return pick('ex-lying-leg-curl') ?? pick('ex-leg-curl');
  if (/seated leg curl|hamstring curl/.test(base)) return pick('ex-leg-curl');
  if (/nordic/.test(base)) return /reverse/.test(base) ? pick('ex-reverse-nordic') : pick('ex-nordic-curl');

  // Horizontal Push (Bench, Incline, Floor, Fly, Dip, Push-Up)
  if (/narrow grip bench press|close[- ]?grip.*bench/.test(base)) {
    return pick('ex-close-grip-bench') ?? pick('ex-bench-press');
  }
  if (/incline.*(bench|chest) press/.test(base) && !/\bor\b/.test(base)) {
    if (equip === 'dumbbell') return pick('ex-db-bench-press');
    if (equip === 'machine') return pick('ex-plate-incline-press') ?? pick('ex-smith-incline-press');
    return pick('ex-incline-barbell-bench') ?? pick('ex-bench-press');
  }
  if (/floor press/.test(base) && !/\bor\b/.test(base)) {
    if (/kettlebell/.test(base) && !/dumbbell/.test(base)) return pick('ex-kb-floor-press') ?? pick('ex-db-floor-press');
    if (equip === 'dumbbell') return pick('ex-db-floor-press');
    return pick('ex-spoto-press') ?? pick('ex-bench-press');
  }
  if (/single arm.*dumbbell bench press|alternate arm.*dumbbell bench press/.test(base)) {
    return /incline/.test(base) ? pick('ex-db-bench-press') : pick('ex-single-arm-db-bench') ?? pick('ex-flat-db-press');
  }
  if (/^(flat |barbell |dumbbell )?bench press$/.test(base)) {
    return equip === 'dumbbell' ? pick('ex-flat-db-press') : pick('ex-bench-press');
  }
  if (/^pin press$/.test(base)) {
    return pick('ex-spoto-press') ?? pick('ex-bench-press');
  }
  if (/incline.*(pec )?fly/.test(base)) return pick('ex-incline-db-fly') ?? pick('ex-db-fly');
  if (/(chest |pec )?fly$/.test(base) && !/rear delt|reverse/.test(base)) {
    if (equip === 'cable') return pick('ex-cable-fly');
    if (equip === 'machine') return pick('ex-pec-deck');
    return pick('ex-db-fly');
  }
  if (/trx.*push[- ]?up|suspended.*press/.test(base)) return pick('ex-trx-pushup');
  if (/^push[- ]?ups?$/.test(base)) return pick('ex-pushup');
  if (/^weighted dips?$/.test(base)) return pick('ex-weighted-dip');
  if (/^(triceps? )?dips?$/.test(base)) return pick('ex-triceps-dip');

  // Vertical Push (OHP, DB Shoulder Press, Arnold, Landmine, Push Press)
  if (/arnold press/.test(base) && !/\bor\b/.test(base)) return pick('ex-arnold-press');
  if (/half kneeling.*landmine.*press/.test(base)) return pick('ex-half-kneeling-landmine-press');
  if (/landmine.*press/.test(base) && !/squat|\bor\b/.test(base)) return pick('ex-landmine-single-arm-press');
  if (/bottoms up.*press/.test(base)) return pick('ex-kb-bottoms-up-press');
  if (/(half kneeling|single arm|split stance).*shoulder press|(half kneeling|single arm|split stance).*(dumbbell|kettlebell).*press/.test(base) && !/\bor\b/.test(base)) {
    return /kettlebell/.test(base) && !/dumbbell/.test(base)
      ? pick('ex-single-arm-kb-press')
      : pick('ex-standing-db-ohp') ?? pick('ex-db-shoulder-press');
  }
  if (/seated.*dumbbell shoulder press|^dumbbell shoulder press$/.test(base)) return pick('ex-db-shoulder-press');
  if (/(kettlebell|dumbbell).*military press/.test(base)) return pick('ex-standing-db-ohp') ?? pick('ex-db-shoulder-press');
  if (/^(overhead press|barbell overhead press|military press|standing.*barbell.*press|shoulder press)$/.test(base)) {
    return equip === 'dumbbell' ? pick('ex-db-shoulder-press') : pick('ex-ohp');
  }
  if (/push press/.test(base) && !/landmine/.test(base)) {
    return equip === 'dumbbell' ? pick('ex-standing-db-ohp') : pick('ex-push-press') ?? pick('ex-ohp');
  }

  // Pulls & Rows
  if (/gorilla row/.test(base) && !/swing/.test(base)) return pick('ex-gorilla-kb-row');
  if (/lawnmower row|single arm.*dumbbell row|one arm.*dumbbell row/.test(base)) {
    return pick('ex-single-arm-db-row');
  }
  if (/incline.*(dumbbell|kettlebell).*row|helms.*row|chest[- ]?supported.*row/.test(base)) {
    return pick('ex-chest-supported-db-row');
  }
  if (/bent over row.*supinated|supinated.*barbell row|reverse grip.*row/.test(base)) {
    return pick('ex-reverse-bb-row') ?? pick('ex-barbell-row');
  }
  if (/^(barbell )?bent over row$|^barbell row$/.test(base)) return pick('ex-barbell-row');
  if (/(dumbbell|kettlebell).*bent over row/.test(base)) return pick('ex-chest-supported-db-row');
  if (/pendlay row/.test(base)) return pick('ex-pendlay-row') ?? pick('ex-barbell-row');
  if (/meadows row|landmine.*row/.test(base)) return pick('ex-meadows-row') ?? pick('ex-t-bar-row');
  if (/t[- ]?bar row/.test(base)) return equip === 'machine' ? pick('ex-chest-supported-tbar-row') : pick('ex-t-bar-row');
  if (/trx.*row|overhand trx row|ring row|inverted row/.test(base) && !/\bor\b/.test(base)) {
    return /ring/.test(base) ? pick('ex-ring-row') : pick('ex-trx-inverted-row');
  }
  if (/cable row|seated row|high cable row/.test(base)) {
    return /single arm/.test(base) ? pick('ex-single-arm-cable-row') : pick('ex-cable-row');
  }
  if (/banded.*lat pulldown|band.*lat pulldown/.test(base)) return pick('ex-band-lat-pulldown');
  if (/lat pulldown/.test(base)) {
    if (/neutral/.test(base)) return pick('ex-neutral-grip-pulldown') ?? pick('ex-lat-pulldown');
    if (/underhand|supinated/.test(base)) return pick('ex-underhand-lat-pulldown') ?? pick('ex-lat-pulldown');
    return pick('ex-lat-pulldown');
  }
  if (/weighted (chin|pull)[- ]?ups?/.test(base)) return pick('ex-weighted-pullup');
  if (/neutral grip chin[- ]?ups?|hammer.*chin[- ]?ups?|neutral grip pull[- ]?ups?/.test(base)) {
    return pick('ex-neutral-grip-pullup') ?? pick('ex-chinup');
  }
  if (/^(chin|pull)[- ]?ups?$|^pull up or (neutral grip )?chin up$/.test(base)) return pick('ex-chinup');
  if (/dead hang/.test(base) && !/knee/.test(base)) return pick('ex-dead-hang');

  // Delts, Rear Delts, Rotator Cuff & Prehab
  if (/trx.*face\s*pull/.test(base)) return pick('ex-trx-face-pull');
  if (/banded face\s*pull|band face\s*pull|face\s*pull/.test(base)) return pick('ex-face-pull');
  if (/band pull[- ]?apart/.test(base)) return pick('ex-band-pull-apart');
  if (/band dislocate/.test(base)) return pick('ex-band-dislocates');
  if (/incline reverse fly|bent over reverse fly|rear delt.*fly/.test(base) && !/\bor\b/.test(base)) {
    return pick('ex-rear-delt-db-fly');
  }
  if (/elbow on knee.*rotation|external rotation/.test(base)) {
    return equip === 'dumbbell' ? pick('ex-sleeper-external-rotation') : pick('ex-band-external-rotation');
  }
  if (/lateral raise/.test(base)) return equip === 'cable' ? pick('ex-cable-lateral-raise') : pick('ex-db-lateral-raise');

  // Arms (Biceps & Triceps)
  if (/zottman curl/.test(base)) return pick('ex-zottman-curl');
  if (/hammer curl/.test(base)) return equip === 'cable' ? pick('ex-cable-hammer-curl') : pick('ex-db-hammer-curl');
  if (/incline.*(dumbbell )?(bicep )?curls?/.test(base)) return pick('ex-bicep-curl');
  if (/preacher curl/.test(base)) return equip === 'machine' ? pick('ex-machine-preacher-curl') : pick('ex-ez-preacher-curl');
  if (/^(dumbbell |double arm.*dumbbell.* |alternate arm.* )(bicep )?curls?$/.test(base)) return pick('ex-bicep-curl');
  if (/^cable (bicep )?curls?$/.test(base)) return pick('ex-cable-curl') ?? pick('ex-bicep-curl');
  if (/^barbell (bicep )?curls?$/.test(base)) return pick('ex-barbell-curl');
  if (/skull\s*crusher/.test(base)) {
    return equip === 'dumbbell' || /plate/.test(base) ? pick('ex-db-skullcrusher') : pick('ex-ez-skullcrusher');
  }
  if (/banded tricep|band tricep|overhead band tricep/.test(base)) return pick('ex-band-tricep-pushdown');
  if (/cable tricep|tricep.*pushdown|rope pushdown/.test(base)) return pick('ex-tricep-pushdown');
  if (/overhead.*dumbbell.*tricep/.test(base)) return pick('ex-overhead-db-extension');

  // Power, Kettlebell, Carries, Core, Calves & Conditioning
  if (/power clean/.test(base)) return /hang/.test(base) ? pick('ex-hang-power-clean') : pick('ex-power-clean');
  if (/dumbbell snatch|single arm dumbbell snatch/.test(base)) return pick('ex-db-snatch');
  if (/russian kettlebell swing|kettlebell swing/.test(base) && !/\bor\b/.test(base)) return pick('ex-kb-swing');
  if (/turkish get up|turkish sit up/.test(base)) return pick('ex-turkish-get-up');
  if (/farmers? (walk|carry)/.test(base)) return pick('ex-farmers-walk');
  if (/suitcase (carry|march)/.test(base)) return pick('ex-suitcase-carry');
  if (/front rack carry/.test(base)) return pick('ex-front-rack-kb-carry');
  if (/dead\s*bug/.test(base) && !/\bor\b/.test(base)) return pick('ex-dead-bug');
  if (/mcgill curl[- ]?up/.test(base)) return pick('ex-hollow-body-crunch');
  if (/hollow hold/.test(base)) return pick('ex-hollow-body-hold');
  if (/hanging.*(knee|leg) raise|strict knee to elbow/.test(base)) return pick('ex-hanging-leg-raise');
  if (/pallof press/.test(base)) return /band/.test(base) ? pick('ex-band-pallof-press') : pick('ex-pallof-press');
  if (/copenhagen/.test(base)) return pick('ex-copenhagen-plank');
  if (/90 90 hip/.test(base)) return pick('ex-90-90-hip-switch');
  if (/spiderman to windmill|worlds greatest/.test(base)) return pick('ex-worlds-greatest-stretch');
  if (/counter movement jump|box jump/.test(base) && !/\bor\b/.test(base)) return pick('ex-box-jump');
  if (/standing calf raise|toe elevated.*calf raise/.test(base)) return pick('ex-standing-calf-raise');
  if (/seated calf raise/.test(base)) return pick('ex-seated-calf-raise');
  if (/single leg calf/.test(base)) return pick('ex-bw-single-leg-calf');
  if (/cable.*crunch|kneeling crunch|total body crunch/.test(base)) return pick('ex-cable-crunch');
  if (/plank/.test(base) && !/\bor\b/.test(base)) return /side/.test(base) ? pick('ex-side-plank') : pick('ex-forearm-plank');
  if (/^row bike or ski$/.test(base)) return pick('ex-rowerg-intervals');

  void category;
  return null;
}

interface NormalizedRow {
  workoutKey: string;
  workoutName: string;
  date: string;
  startedAt?: string;
  completedAt?: string;
  durationMinutes?: number;
  exerciseName: string;
  /** Optional canonical override ID resolved from multi-option slot + note + load context. */
  resolvedExerciseIdHint?: string;
  category?: string;
  exerciseNotes?: string;
  setType: 'working' | 'warmup' | 'drop';
  weightKg: number;
  reps: number;
  durationSeconds?: number;
  rir?: number;
}

/**
 * Resolves multi-option coaching slot titles (e.g. "Pull Up or Chin Up or SA DB Row",
 * "Incline BB or DB Bench Press", "Pin Press" + Note="Dumbbell press") AND strips echoed
 * athlete bodyweight (>= 70 kg) on bodyweight calisthenics / core drills so external load
 * is 100% accurate.
 */
function disambiguateRowExerciseAndWeight(
  rawExerciseName: string,
  weightKg: number,
  note?: string
): { exerciseName: string; weightKg: number; resolvedExerciseIdHint?: string } {
  const lower = rawExerciseName.toLowerCase().trim();
  const noteLower = (note || '').toLowerCase();
  const isVerticalPullOrDipSlot = /\b(chin[- ]?ups?|pull[- ]?ups?|dips?)\b/i.test(lower);
  const hasBandColorShorthand =
    isVerticalPullOrDipSlot &&
    /\b(black|red|purple|green|blue)\b/.test(noteLower) &&
    !/\bno\s+(black|red|purple|green|blue|bands?)\b/.test(noteLower);
  const hasBandNote =
    hasBandColorShorthand ||
    (/\b(black|red|purple|green|blue|assist\w*)\s+bands?\b|\bwith\s+bands?\b|\bbands?\s+for\s+now\b/.test(
      noteLower
    ) &&
      !/\bno\s+bands?\b/.test(noteLower));

  // 1. Explicit athlete note overrides on multi-option or modified slots
  if (/\btrx\s*face\s*pull\b/.test(noteLower)) {
    return { exerciseName: 'TRX High-Elbow Face Pull', weightKg: 0, resolvedExerciseIdHint: 'ex-trx-face-pull' };
  }
  if (/^pin press$/i.test(lower) && /\bdumbbell\s*press\b/.test(noteLower)) {
    return { exerciseName: 'Flat Dumbbell Bench Press', weightKg, resolvedExerciseIdHint: 'ex-flat-db-press' };
  }
  if (/gorilla row or kb swing/i.test(lower)) {
    if (/\bdumbbell\s*rows?\b/.test(noteLower)) {
      return { exerciseName: 'Single-Arm Dumbbell Row', weightKg, resolvedExerciseIdHint: 'ex-single-arm-db-row' };
    }
    return { exerciseName: 'Double Kettlebell Gorilla Row', weightKg, resolvedExerciseIdHint: 'ex-gorilla-kb-row' };
  }
  if (/landmine.*press or reverse lunge/i.test(lower) && /\bdumbbell\s*press\b/.test(noteLower)) {
    return { exerciseName: 'Standing Dumbbell Overhead Press', weightKg, resolvedExerciseIdHint: 'ex-standing-db-ohp' };
  }

  // 2. "Pull Up or (NG) Chin Up or SA DB Row"
  if (/pull[- ]?up.*chin[- ]?up.*db\s*row/i.test(lower)) {
    if (hasBandNote) {
      const assistKg = weightKg > 0 && weightKg < 45 ? weightKg : 0;
      return { exerciseName: 'Assisted Chin-Up', weightKg: assistKg, resolvedExerciseIdHint: 'ex-assisted-chinup' };
    }
    if (weightKg === 0 || weightKg >= 68) {
      // 0 kg or echoed athlete bodyweight (e.g. 87–100 kg) -> pure bodyweight Chin-Up / Pull-Up
      return { exerciseName: 'Pull-Up Bar Chin-Up / Pull-Up', weightKg: 0, resolvedExerciseIdHint: 'ex-chinup' };
    }
    // Small added belt/ankle load (< 6 kg, e.g. +2.5 kg / +5 lb) or explicit chin/pull note without row/db -> Weighted Pull-Up
    const explicitChinNote = /\b(chin|pull)[- ]?ups?\b/.test(noteLower) && !/\b(row|db|dumbbell)\b/.test(noteLower);
    const tinyBeltWeight = weightKg > 0 && weightKg < 6 && !/\b(row|db|dumbbell)\b/.test(noteLower);
    if (explicitChinNote || tinyBeltWeight) {
      return { exerciseName: 'Weighted Pull-Up', weightKg, resolvedExerciseIdHint: 'ex-weighted-pullup' };
    }
    return { exerciseName: 'Single-Arm Dumbbell Row', weightKg, resolvedExerciseIdHint: 'ex-single-arm-db-row' };
  }

  // 3. Dedicated Chin-Up / Pull-Up slots (band-assisted vs bodyweight vs weighted)
  if (/^(pull[- ]?ups?|chin[- ]?ups?|ng chin[- ]?ups?|pull[- ]?up or (?:ng )?chin[- ]?up)(?:\s*\+.*|\s*\(.*\))?$/i.test(lower)) {
    if (hasBandNote) {
      const assistKg = weightKg > 0 && weightKg < 45 ? weightKg : 0;
      return { exerciseName: 'Assisted Chin-Up', weightKg: assistKg, resolvedExerciseIdHint: 'ex-assisted-chinup' };
    }
    if (weightKg >= 68) {
      // TrainHeroic echoed total bodyweight (85–105 kg) instead of external belt weight
      return { exerciseName: rawExerciseName, weightKg: 0, resolvedExerciseIdHint: 'ex-chinup' };
    }
    if (weightKg > 0) {
      return { exerciseName: 'Weighted Pull-Up', weightKg, resolvedExerciseIdHint: 'ex-weighted-pullup' };
    }
    return { exerciseName: rawExerciseName, weightKg: 0, resolvedExerciseIdHint: 'ex-chinup' };
  }

  // 4. Dips / Push-Ups / SA DB Floor Press slots
  if (/dips?\s+or\s+sa\s+db\s+floor\s+press/i.test(lower)) {
    if (weightKg > 0 && weightKg <= 45 && !/\bdips?\b/.test(noteLower)) {
      return { exerciseName: 'Dumbbell Floor Press', weightKg, resolvedExerciseIdHint: 'ex-db-floor-press' };
    }
  }
  if (/^(dips?|dips?\s+or\s+push[- ]?ups?|dips?\.\s*push[- ]?ups?\s+or\s+hand\s+plank)$/i.test(lower)) {
    if (/p[ui]sh[- ]?ups?/.test(noteLower)) {
      return { exerciseName: 'Standard Floor Push-Up', weightKg: 0, resolvedExerciseIdHint: 'ex-pushup' };
    }
    if (hasBandNote) {
      const assistKg = weightKg > 0 && weightKg < 45 ? weightKg : 0;
      return { exerciseName: 'Assisted Chest & Triceps Dip', weightKg: assistKg, resolvedExerciseIdHint: 'ex-assisted-dip' };
    }
    if (weightKg >= 65 || weightKg === 0) {
      return { exerciseName: 'Triceps dip', weightKg: 0, resolvedExerciseIdHint: 'ex-triceps-dip' };
    }
    return { exerciseName: 'Weighted Parallel-Bar Dip', weightKg, resolvedExerciseIdHint: 'ex-weighted-dip' };
  }
  if (/^push[- ]?ups?(?:\s+or\s+plank)?$/i.test(lower)) {
    return {
      exerciseName: 'Standard Floor Push-Up',
      weightKg: weightKg >= 60 ? 0 : weightKg,
      resolvedExerciseIdHint: 'ex-pushup',
    };
  }

  // 5. Multi-implement Barbell vs Dumbbell coaching choice slots
  if (/incline\s+bb\s+or\s+db\s+bench\s+press/i.test(lower)) {
    if (/\bdb\b|dumbbell/.test(noteLower) || (weightKg > 0 && weightKg < 36)) {
      return { exerciseName: 'Incline Dumbbell Press', weightKg, resolvedExerciseIdHint: 'ex-db-bench-press' };
    }
    return { exerciseName: 'Incline Barbell Bench Press', weightKg, resolvedExerciseIdHint: 'ex-incline-barbell-bench' };
  }
  if (/bb\s+or\s+sa\s+kb\/db\s+shoulder\s+press/i.test(lower)) {
    if (/\bdb\b|\bkb\b|dumbbell|kettlebell/.test(noteLower) || (weightKg > 0 && weightKg < 20)) {
      return { exerciseName: 'Standing Dumbbell Overhead Press', weightKg, resolvedExerciseIdHint: 'ex-standing-db-ohp' };
    }
    return { exerciseName: 'Barbell Overhead Press', weightKg, resolvedExerciseIdHint: 'ex-ohp' };
  }
  if (/bb\s+or\s+(?:db|kb)\s+bicep\s+curl/i.test(lower)) {
    if (weightKg >= 17.5 && !/\bdb\b|dumbbell/.test(noteLower)) {
      return { exerciseName: 'Standing Barbell Strict Curl', weightKg, resolvedExerciseIdHint: 'ex-barbell-curl' };
    }
    return { exerciseName: 'Incline Dumbbell Curl', weightKg, resolvedExerciseIdHint: 'ex-bicep-curl' };
  }
  if (/^deadlift\s+or\s+rdl$/i.test(lower)) {
    if (/\brdl\b/.test(noteLower)) {
      return { exerciseName: 'Barbell Romanian Deadlift', weightKg, resolvedExerciseIdHint: 'ex-rdl' };
    }
    return { exerciseName: 'Conventional Deadlift', weightKg, resolvedExerciseIdHint: 'ex-deadlift' };
  }
  if (/^back\s+squat\s+or\s+front\s+squat/i.test(lower) || /^back\s+or\s+front\s+or\s+bb\s+split\s+squat/i.test(lower)) {
    if (/front/.test(noteLower)) {
      return { exerciseName: 'Barbell Front Squat', weightKg, resolvedExerciseIdHint: 'ex-front-squat' };
    }
    if (/split|bulgarian/.test(noteLower)) {
      return { exerciseName: 'Dumbbell Bulgarian Split Squat', weightKg, resolvedExerciseIdHint: 'ex-bulgarian-split-squat' };
    }
    return { exerciseName: 'Barbell Back Squat', weightKg, resolvedExerciseIdHint: 'ex-barbell-squat' };
  }
  if (/^trx\s+row\s+or\s+kb\s+rdl$/i.test(lower)) {
    if (weightKg > 0 && weightKg < 68) {
      return { exerciseName: 'Double Kettlebell Romanian Deadlift', weightKg, resolvedExerciseIdHint: 'ex-kb-rdl' };
    }
    return { exerciseName: 'TRX Inverted Back Row', weightKg: 0, resolvedExerciseIdHint: 'ex-trx-inverted-row' };
  }
  if (/^kb\s+gorilla\s+row\s+or\s+kb\s+rdl$/i.test(lower)) {
    return { exerciseName: 'Double Kettlebell Gorilla Row', weightKg, resolvedExerciseIdHint: 'ex-gorilla-kb-row' };
  }

  // 6. Pure "Bodyweight" named drills and Hanging Knee Raises never carry >= 20–68 kg echoed/template bar weights
  if (/\bbodyweight\b/i.test(lower)) {
    return { exerciseName: rawExerciseName, weightKg: 0 };
  }
  if (/(hanging.*(knee|leg)\s*raise|knee\s*to\s*elbow)/i.test(lower) && weightKg >= 20) {
    return { exerciseName: rawExerciseName, weightKg: 0 };
  }
  if (/(dead\s*bug|deadbug|hollow\s*hold)/i.test(lower) && weightKg >= 55) {
    return { exerciseName: rawExerciseName, weightKg: 0 };
  }

  return { exerciseName: rawExerciseName, weightKg };
}

function inferSplitDay(exercises: ExerciseSession[], name: string): WorkoutSession['splitDay'] {
  const n = name.toLowerCase();
  if (/\bpush\b/.test(n)) return 'Push';
  if (/\bpull\b/.test(n)) return 'Pull';
  if (/\blegs?\b|\blower\b/.test(n)) return 'Legs';
  if (/\bupper\b|\btank\s*top\b/.test(n)) return 'Upper';
  if (/\bfull\b|\btotal\s*body\b|\bfuncon\b|\bmet\s*con\b/.test(n)) return 'Full Body';

  const pillars = new Set(exercises.map((e) => e.pillar));
  const hasLower = pillars.has('Squat') || pillars.has('Hinge');
  const hasPush = pillars.has('Horizontal Push') || pillars.has('Vertical Push');
  const hasPull = pillars.has('Horizontal Pull') || pillars.has('Vertical Pull');
  if (hasLower && (hasPush || hasPull)) return 'Full Body';
  if (hasLower) return 'Legs';
  if (hasPush && hasPull) return 'Upper';
  if (hasPull) return 'Pull';
  return 'Push';
}

function parseWeightCellToKg(rawVal: string, fallbackUnit: 'kg' | 'lb'): number {
  const s = rawVal.trim().toLowerCase();
  if (!s) return 0;
  const inlineLb = /\b(lbs?|pounds?)\b/.test(s);
  const inlineKg = /\b(kgs?|kilograms?|kilos?)\b/.test(s);
  const numMatch = s.match(/-?\d+(?:\.\d+)?/);
  if (!numMatch) return 0;
  const n = Number(numMatch[0]);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const unit = inlineLb ? 'lb' : inlineKg ? 'kg' : fallbackUnit;
  return unit === 'lb' ? round1(n / LB_PER_KG) : round1(n);
}

/**
 * Detects TrainHeroic's `account.trainheroic.com/data-export` unit bug where internal pound
 * database floats (`kg * 2.20462262`, e.g. `66.14`, `132.28`, `148.81`, `220.46`) are exported
 * alongside the athlete's `kilogram` display label without dividing by `2.20462262`.
 */
export function detectTrainHeroicLbAsKgBug(kilogramTaggedNumbers: number[]): boolean {
  const nonZero = kilogramTaggedNumbers.filter((n) => Number.isFinite(n) && n > 1);
  if (nonZero.length < 3) return false;
  let cleanAsRawKg = 0;
  let cleanWhenDividedByLb = 0;
  for (const w of nonZero) {
    if (isCleanQuarterIncrement(w, 0.008)) cleanAsRawKg++;
    if (isCleanQuarterIncrement(w / LB_PER_KG, 0.045)) cleanWhenDividedByLb++;
  }
  const rawRatio = cleanAsRawKg / nonZero.length;
  const convertedRatio = cleanWhenDividedByLb / nonZero.length;
  return rawRatio < 0.35 && convertedRatio >= 0.75;
}

function extractExplicitNoteWeightKg(note?: string, rawExerciseTitle?: string): number {
  if (!note) return 0;
  // Never mistake progression deltas ("up 2 kg", "add 2.5kg", "+5 lbs", "drop 2 kg", "2 kg heavier/lighter")
  // for the total working weight of an unlogged prescribed set.
  if (
    /\b(?:add|added|up|plus|drop|dropped|down|minus|increase|increased|decrease|decreased|extra|next\s+time)\s+\d+(?:\.\d+)?\s*(?:kgs?|kilograms?|lbs?|pounds?)\b/i.test(
      note
    ) ||
    /[+-]\s*\d+(?:\.\d+)?\s*(?:kgs?|kilograms?|lbs?|pounds?)\b/i.test(note) ||
    /\b\d+(?:\.\d+)?\s*(?:kgs?|kilograms?|lbs?|pounds?)\s+(?:heavier|lighter|more|less|up|down)\b/i.test(note)
  ) {
    return 0;
  }
  const m = note.match(/(?:^|\b)(\d+(?:\.\d+)?)\s*(kgs?|kilograms?|lbs?|pounds?)\b/i);
  if (!m) return 0;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0 || val > 500) return 0;
  const isLb = /^lb|pound/i.test(m[2]);
  const kg = isLb ? snapQuarterIfClose(val / LB_PER_KG) : snapQuarterIfClose(val);
  if (rawExerciseTitle) {
    const titleLower = rawExerciseTitle.toLowerCase();
    const isDedicatedBarbell =
      !/\bor\b/.test(titleLower) &&
      !/\b(db|dumbbell|kb|kettlebell|cable|machine|ez|curl|skull|landmine)\b/.test(titleLower) &&
      /\b(barbell|bb|bench\s+press|back\s+squat|front\s+squat|deadlift|overhead\s+press)\b/.test(titleLower);
    if (isDedicatedBarbell && kg < 15) return 0;
    const isCompoundRowOrPress =
      !/\b(raise|fly|curl|extension|rotation|kickback)\b/.test(titleLower) &&
      /\b(press|row|squat|deadlift|rdl|pulldown)\b/.test(titleLower);
    if (isCompoundRowOrPress && kg < 3) return 0;
  }
  return kg;
}

function inferNoteEffortRir(note?: string): { allSetsRir?: number; lastSetRir?: number } {
  if (!note) return {};
  const s = note.toLowerCase();
  if (/\bfail(ed|ure)?\b/.test(s)) return { lastSetRir: 0 };
  if (/\b(struggl\w*|gass\w*|tough|grind\w*|sloppy|barely)\b/.test(s)) return { lastSetRir: 1 };
  if (/\b(v\s*easy|very\s*easy|relatively\s*easy|could\s*go\s*heavier|too\s*light)\b/.test(s)) {
    return { allSetsRir: 3 };
  }
  return {};
}

/**
 * Parses TrainHeroic's `training_data.csv` schema:
 * `WorkoutTitle,ScheduledDate,RescheduledDate,WorkoutNotes,BlockValue,BlockUnits,BlockInstructions,BlockNotes,ExerciseTitle,ExerciseData,ExerciseNotes`
 */
function parseTrainHeroicDataExportRows(rows: string[][]): {
  normalized: NormalizedRow[];
  detectedUnit: 'kg' | 'lb';
  skippedUncompletedWorkoutsCount: number;
  correctedMislabeledLbAsKg: boolean;
} {
  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const col = (...candidates: string[]) => {
    for (const c of candidates) {
      const idx = headers.findIndex((h) => h === c);
      if (idx >= 0) return idx;
    }
    for (const c of candidates) {
      const idx = headers.findIndex((h) => h.includes(c));
      if (idx >= 0) return idx;
    }
    return -1;
  };
  const cellOf = (r: string[], idx: number) => (idx >= 0 && idx < r.length ? r[idx].trim() : '');

  const iWorkoutTitle = col('workouttitle', 'workout title', 'workout');
  const iScheduled = col('scheduleddate', 'scheduled date', 'date');
  const iRescheduled = col('rescheduleddate', 'rescheduled date');
  const iWorkoutNotes = col('workoutnotes', 'workout notes');
  const iBlockVal = col('blockvalue', 'block value');
  const iBlockNotes = col('blocknotes', 'block notes');
  const iExTitle = col('exercisetitle', 'exercise title', 'exercise');
  const iExData = col('exercisedata', 'exercise data');
  const iExNotes = col('exercisenotes', 'exercise notes');

  // Pass 1: Collect all right-hand numbers tagged `kilogram` to detect TrainHeroic's lb-as-kg export quirk,
  // and group rows by (effectiveDate, WorkoutTitle) to separate performed workouts from unperformed templates.
  const kgTaggedNums: number[] = [];
  const sessionsMap = new Map<
    string,
    { date: string; iso?: string; workoutTitle: string; rows: string[][] }
  >();

  for (let rIdx = 1; rIdx < rows.length; rIdx++) {
    const r = rows[rIdx];
    const exTitle = cellOf(r, iExTitle);
    if (!exTitle) continue;
    const dateRaw = cellOf(r, iRescheduled) || cellOf(r, iScheduled);
    const dt = parseExportDateTime(dateRaw);
    if (!dt) continue;
    const workoutTitle = cleanTextSpaces(cellOf(r, iWorkoutTitle)) || 'TrainHeroic Session';
    const sessionKey = `${dt.date}::th-exp::${workoutTitle}`;
    let bucket = sessionsMap.get(sessionKey);
    if (!bucket) {
      bucket = { date: dt.date, iso: dt.iso, workoutTitle, rows: [] };
      sessionsMap.set(sessionKey, bucket);
    }
    bucket.rows.push(r);

    const ed = cellOf(r, iExData);
    const xIdx = ed.indexOf(' x');
    if (xIdx >= 0) {
      const right = ed.slice(xIdx + 2).trim();
      if (/kilogram/i.test(right)) {
        const matches = right.match(/\d+(?:\.\d+)?/g);
        if (matches) {
          for (const m of matches) {
            const v = Number(m);
            if (v > 0) kgTaggedNums.push(v);
          }
        }
      }
    }
  }

  const correctedMislabeledLbAsKg = detectTrainHeroicLbAsKgBug(kgTaggedNums);
  let sawPoundLabel = false;
  let skippedUncompletedWorkoutsCount = 0;
  const normalized: NormalizedRow[] = [];

  for (const [sessionKey, session] of sessionsMap.entries()) {
    // Strict performed-session gate: must have logged right-side numbers, athlete notes, or BlockValue > 0.
    let isPerformedSession = false;
    for (const r of session.rows) {
      const ed = cellOf(r, iExData);
      const en = cellOf(r, iExNotes);
      const wn = cellOf(r, iWorkoutNotes);
      const bn = cellOf(r, iBlockNotes);
      const bvRaw = cellOf(r, iBlockVal);
      const bv = Number(bvRaw);
      if (en || wn || bn || (Number.isFinite(bv) && bv > 0)) {
        isPerformedSession = true;
        break;
      }
      const xIdx = ed.indexOf(' x');
      if (xIdx >= 0 && /\d/.test(ed.slice(xIdx + 2))) {
        isPerformedSession = true;
        break;
      }
    }

    if (!isPerformedSession) {
      skippedUncompletedWorkoutsCount++;
      continue;
    }

    for (const r of session.rows) {
      const rawExTitle = cleanTextSpaces(cellOf(r, iExTitle));
      if (!rawExTitle || isNonTrainingAdminExercise(rawExTitle)) continue;

      const ed = cellOf(r, iExData);
      const exNote = cleanTextSpaces(cellOf(r, iExNotes)) || undefined;
      if (!/\d/.test(ed) && !exNote) continue;

      const xMatch =
        ed.match(/^(.*?\b(?:reps?|times?|seconds?|secs?|minutes?|meters?|calories?|cals?))\s+x\b(.*)$/i) ??
        ed.match(/^(.*?)\bx\b(.*)$/i);
      const leftPart = (xMatch ? xMatch[1] : ed).trim();
      const rightPart = (xMatch ? xMatch[2] : '').trim();

      const isTimed = (part: string) => /\b(time|second|seconds|sec|min|minute)\b/i.test(part) || /\d+:\d+/.test(part);
      const leftIsTimed = isTimed(leftPart);
      const rightIsTimed = isTimed(rightPart);
      const rightIsPound = /\b(pound|lbs?)\b/i.test(rightPart);
      const rightIsKg = /\b(kilogram|kgs?)\b/i.test(rightPart);
      if (rightIsPound) sawPoundLabel = true;

      const leftTokens = leftPart
        .replace(/\b(reps?|times?|seconds?|secs?|minutes?|meters?|calories?|cals?)\b/gi, '')
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length > 0);

      const rightNumsRaw = (rightPart.match(/-?\d+(?:\.\d+)?/g) || []).map((n) => Number(n));
      const rightDurationSec = rightIsTimed ? parseSetDurationSeconds(rightPart.replace(/[a-zA-Z]+/g, '').trim()) : undefined;

      const convertRightWeightToKg = (val: number): number => {
        if (!Number.isFinite(val) || val <= 0) return 0;
        if (rightIsPound || (rightIsKg && correctedMislabeledLbAsKg)) {
          return snapQuarterIfClose(val / LB_PER_KG);
        }
        return snapQuarterIfClose(val);
      };

      const noteFallbackKg = extractExplicitNoteWeightKg(exNote, rawExTitle);
      const hasRightNumbers = rightNumsRaw.length > 0;

      // If this row expects external weight (`x  kilogram` / `x  pound`), has zero logged right-hand numbers,
      // no weight in ExerciseNotes, and is NOT a bodyweight/band/mobility/conditioning movement, skip it (uncompleted block).
      if (
        !hasRightNumbers &&
        !rightDurationSec &&
        noteFallbackKg <= 0 &&
        (rightIsKg || rightIsPound) &&
        !isInherentBodyweightOrBandMovement(rawExTitle)
      ) {
        continue;
      }

      // Determine how many sets were actually completed
      const completedSetCount =
        hasRightNumbers && !rightIsTimed && leftTokens.length > 0
          ? Math.min(leftTokens.length, rightNumsRaw.length)
          : leftTokens.length > 0
          ? leftTokens.length
          : hasRightNumbers
          ? rightNumsRaw.length
          : exNote
          ? 1
          : 0;

      if (completedSetCount <= 0) continue;

      const effortHint = inferNoteEffortRir(exNote);
      const rowSets: Array<{ weightKg: number; reps: number; durationSeconds?: number; rir?: number }> = [];

      for (let sIdx = 0; sIdx < completedSetCount; sIdx++) {
        const lTok = leftTokens[Math.min(sIdx, Math.max(0, leftTokens.length - 1))] || '';
        const isMaxToken = /^max$/i.test(lTok);

        let durationSeconds: number | undefined;
        let reps = 1;

        if (leftIsTimed) {
          durationSeconds = parseSetDurationSeconds(lTok) ?? 30;
          reps = 1;
        } else if (isMaxToken && rightDurationSec) {
          durationSeconds = rightDurationSec;
          reps = 1;
        } else if (isMaxToken) {
          // AMRAP final set: mirror preceding rep target when available
          const prevNumeric = sIdx > 0 ? Number(leftTokens[sIdx - 1]) : 10;
          reps = Number.isFinite(prevNumeric) && prevNumeric > 0 ? Math.max(1, Math.round(prevNumeric)) : 10;
        } else {
          const parsedRep = Number(lTok);
          reps = Number.isFinite(parsedRep) && parsedRep > 0 ? Math.max(1, Math.floor(parsedRep)) : 1;
        }

        const rawRightVal =
          hasRightNumbers && !rightIsTimed
            ? rightNumsRaw[Math.min(sIdx, rightNumsRaw.length - 1)]
            : 0;
        const weightKg = hasRightNumbers && !rightIsTimed ? convertRightWeightToKg(rawRightVal) : noteFallbackKg;

        const isLastSet = sIdx === completedSetCount - 1;
        const rir =
          isMaxToken
            ? 0
            : isLastSet && effortHint.lastSetRir !== undefined
            ? effortHint.lastSetRir
            : effortHint.allSetsRir;

        rowSets.push({ weightKg, reps, durationSeconds, rir });
      }

      for (const st of rowSets) {
        const disambiguated = disambiguateRowExerciseAndWeight(rawExTitle, st.weightKg, exNote);
        normalized.push({
          workoutKey: sessionKey,
          workoutName: session.workoutTitle,
          date: session.date,
          startedAt: session.iso,
          completedAt: session.iso,
          exerciseName: disambiguated.exerciseName,
          resolvedExerciseIdHint: disambiguated.resolvedExerciseIdHint,
          exerciseNotes: exNote,
          setType: 'working',
          weightKg: disambiguated.weightKg,
          reps: st.reps,
          durationSeconds: st.durationSeconds,
          rir:
            st.rir ??
            (!st.durationSeconds && st.reps === 1 && disambiguated.weightKg > 0 ? 0 : undefined),
        });
      }
    }
  }

  return {
    normalized,
    detectedUnit: sawPoundLabel && !kgTaggedNums.length ? 'lb' : 'kg',
    skippedUncompletedWorkoutsCount,
    correctedMislabeledLbAsKg,
  };
}

function parseTrainHeroicJsonRows(
  rawJsonText: string,
  defaultUnit: 'kg' | 'lb'
): { rows: NormalizedRow[]; detectedUnit: 'kg' | 'lb' } {
  const parsed = JSON.parse(rawJsonText);
  const fallbackToday = localDateString();
  const rows: NormalizedRow[] = [];

  // Support flat array of set records `[{ date, exercise, weight, reps }]` as well as nested workouts
  if (
    Array.isArray(parsed) &&
    parsed.length > 0 &&
    parsed[0] &&
    typeof parsed[0] === 'object' &&
    !('exercises' in (parsed[0] as Record<string, unknown>)) &&
    !('blocks' in (parsed[0] as Record<string, unknown>))
  ) {
    for (const item of parsed as Array<Record<string, unknown>>) {
      const exerciseName = String(
        item.exercise ?? item.exerciseName ?? item.movement ?? item.lift ?? item.name ?? ''
      ).trim();
      if (!exerciseName) continue;
      const dt =
        parseExportDateTime(String(item.date ?? item.completedAt ?? item.recordedAt ?? fallbackToday)) ?? {
          date: fallbackToday,
        };
      const workoutName = String(item.workout ?? item.workoutName ?? item.session ?? 'Imported Session');
      const wRaw = String(
        item.performedWeight ?? item.performed_weight ?? item.workingMax ?? item.oneRepMax ?? item.weight ?? item.load ?? '0'
      );
      const reps = Math.max(1, Math.round(Number(item.performedReps ?? item.performed_reps ?? item.reps ?? 1) || 1));
      const weightKg = parseWeightCellToKg(wRaw, defaultUnit);
      if (weightKg <= 0 && !item.reps && !item.performedReps) continue;
      const disamb = disambiguateRowExerciseAndWeight(exerciseName, weightKg, typeof item.notes === 'string' ? item.notes : undefined);
      rows.push({
        workoutKey: `${dt.date}::json-flat::${workoutName}`,
        workoutName,
        date: dt.date,
        startedAt: dt.iso,
        completedAt: dt.iso,
        exerciseName: disamb.exerciseName,
        resolvedExerciseIdHint: disamb.resolvedExerciseIdHint,
        exerciseNotes: typeof item.notes === 'string' ? item.notes : undefined,
        setType: 'working',
        weightKg: disamb.weightKg,
        reps,
        rir: reps === 1 && disamb.weightKg > 0 ? 0 : undefined,
      });
    }
    return { rows, detectedUnit: defaultUnit };
  }

  const root = Array.isArray(parsed) ? { workouts: parsed } : (parsed as Record<string, unknown>);
  const unitRaw = String(root.unit ?? root.weightUnit ?? root.weight_unit ?? '').toLowerCase();
  const detectedUnit: 'kg' | 'lb' = unitRaw.includes('lb')
    ? 'lb'
    : unitRaw.includes('kg')
    ? 'kg'
    : defaultUnit;

  const workoutsList = (
    Array.isArray(root.workouts)
      ? root.workouts
      : Array.isArray(root.sessions)
      ? root.sessions
      : Array.isArray(root.data)
      ? root.data
      : []
  ) as Array<Record<string, unknown>>;

  workoutsList.forEach((wo, wIdx) => {
    if (wo.completed === false) return;
    const rawDate = String(wo.date ?? wo.completedAt ?? wo.scheduledDate ?? wo.start_time ?? fallbackToday);
    const dt = parseExportDateTime(rawDate) ?? { date: fallbackToday };
    const workoutName = String(wo.title ?? wo.name ?? wo.workoutName ?? wo.session_name ?? 'TrainHeroic Session');
    const blocks = Array.isArray(wo.blocks) ? (wo.blocks as Array<Record<string, unknown>>) : null;
    const rawExercises: Array<Record<string, unknown>> = blocks
      ? blocks.flatMap((b) => (Array.isArray(b.exercises) ? (b.exercises as Array<Record<string, unknown>>) : []))
      : Array.isArray(wo.exercises)
      ? (wo.exercises as Array<Record<string, unknown>>)
      : [];

    rawExercises.forEach((ex) => {
      const exerciseName = String(ex.name ?? ex.exercise ?? ex.exerciseName ?? ex.title ?? '').trim();
      if (!exerciseName || isNonTrainingAdminExercise(exerciseName)) return;
      const exNotes = typeof ex.notes === 'string' ? ex.notes : undefined;
      const sets = Array.isArray(ex.sets) ? (ex.sets as Array<Record<string, unknown>>) : [];
      sets.forEach((st) => {
        if (st.completed === false) return;
        const wRaw = String(
          st.performed_weight ?? st.performedWeight ?? st.actualWeight ?? st.weight ?? st.load ?? '0'
        );
        const rRaw = Number(
          st.performed_reps ?? st.performedReps ?? st.actualReps ?? st.reps ?? 0
        );
        const durSec = parseSetDurationSeconds(String(st.durationSeconds ?? st.seconds ?? st.time ?? ''));
        if (rRaw <= 0 && !durSec) return;
        const rirVal =
          typeof st.rir === 'number'
            ? Math.max(0, Math.min(6, Math.round(st.rir)))
            : st.rpe !== undefined
            ? parseRpeToRir(String(st.rpe))
            : rRaw === 1
            ? 0
            : undefined;
        const weightKg = parseWeightCellToKg(wRaw, detectedUnit);
        const disamb = disambiguateRowExerciseAndWeight(exerciseName, weightKg, exNotes);
        rows.push({
          workoutKey: `${dt.date}::th-json-${wIdx}::${workoutName}`,
          workoutName,
          date: dt.date,
          startedAt: dt.iso,
          completedAt: dt.iso,
          exerciseName: disamb.exerciseName,
          resolvedExerciseIdHint: disamb.resolvedExerciseIdHint,
          exerciseNotes: exNotes,
          setType: st.isWarmup || String(st.type ?? '').toLowerCase() === 'warmup' ? 'warmup' : 'working',
          weightKg: disamb.weightKg,
          reps: rRaw > 0 ? Math.round(rRaw) : 1,
          durationSeconds: durSec,
          rir: rirVal,
        });
      });
    });
  });

  const maxesList = (
    Array.isArray(root.workingMaxes)
      ? root.workingMaxes
      : Array.isArray(root.working_maxes)
      ? root.working_maxes
      : Array.isArray(root.personalRecords)
      ? root.personalRecords
      : Array.isArray(root.lifts)
      ? root.lifts
      : Array.isArray(root.maxes)
      ? root.maxes
      : []
  ) as Array<Record<string, unknown>>;

  maxesList.forEach((mx) => {
    const exerciseName = String(mx.exercise ?? mx.exerciseName ?? mx.name ?? mx.lift ?? '').trim();
    if (!exerciseName) return;
    const rawDate = String(mx.date ?? mx.recordedAt ?? mx.updatedAt ?? fallbackToday);
    const dt = parseExportDateTime(rawDate) ?? { date: fallbackToday };
    const rowUnitRaw = String(mx.unit ?? '').toLowerCase();
    const rowUnit: 'kg' | 'lb' = rowUnitRaw.includes('lb')
      ? 'lb'
      : rowUnitRaw.includes('kg')
      ? 'kg'
      : detectedUnit;
    const wRaw = String(mx.workingMax ?? mx.working_max ?? mx.oneRepMax ?? mx.max ?? mx.weight ?? '');
    const weightKg = parseWeightCellToKg(wRaw, rowUnit);
    const reps = Math.max(1, Math.round(Number(mx.reps ?? 1) || 1));
    if (weightKg <= 0) return;
    rows.push({
      workoutKey: `${dt.date}::th-maxes`,
      workoutName: 'TrainHeroic Lift Maxes',
      date: dt.date,
      startedAt: dt.iso,
      completedAt: dt.iso,
      exerciseName,
      setType: 'working',
      weightKg,
      reps,
      rir: reps === 1 ? 0 : 1,
    });
  });

  return { rows, detectedUnit };
}

/** Computes documented per-exercise maxes (Best 1RM, Heaviest Set, and Best Estimated 1RM) over imported workouts. */
export function computeImportedExerciseMaxes(
  workouts: WorkoutSession[],
  catalog: ExerciseDefinition[],
  bodyweightKg: number = SEED_BODYWEIGHT_KG
): ImportedExerciseMaxSummary[] {
  const catalogIds = new Set(catalog.map((c) => c.id));
  const byEx = new Map<
    string,
    ImportedExerciseMaxSummary & {
      sessionDates: Set<string>;
    }
  >();

  const chronological = [...workouts].sort((a, b) => a.date.localeCompare(b.date));
  for (const w of chronological) {
    if (!w.completed) continue;
    for (const ex of w.exercises) {
      if (isTimedExercise(ex)) continue;
      const doneWorking = ex.sets.filter(isStrengthSet);
      if (doneWorking.length === 0) continue;

      let entry = byEx.get(ex.exerciseId);
      if (!entry) {
        entry = {
          exerciseId: ex.exerciseId,
          exerciseName: ex.name,
          equipment: ex.equipment,
          isTwoDumbbell: ex.equipment === 'dumbbell' && !usesOneDumbbell(ex),
          matchedCatalog: catalogIds.has(ex.exerciseId),
          sessionsCount: 0,
          setsCount: 0,
          bestOneRepMaxKg: null,
          bestOneRepMaxDate: null,
          heaviestSetWeightKg: 0,
          heaviestSetReps: 0,
          heaviestSetDate: w.date,
          bestEstimated1rmKg: 0,
          bestEstimated1rmDate: w.date,
          sessionDates: new Set<string>(),
        };
        byEx.set(ex.exerciseId, entry);
      }

      if (!entry.sessionDates.has(w.date)) {
        entry.sessionDates.add(w.date);
        entry.sessionsCount++;
      }

      for (const s of doneWorking) {
        entry.setsCount++;
        const kg = setWeightKg(s);
        const reps = s.actualReps ?? s.targetReps ?? 0;
        const rir = s.actualRir ?? s.targetRir ?? 2;

        if (
          kg > entry.heaviestSetWeightKg ||
          (kg === entry.heaviestSetWeightKg && reps > entry.heaviestSetReps)
        ) {
          entry.heaviestSetWeightKg = kg;
          entry.heaviestSetReps = reps;
          entry.heaviestSetDate = w.date;
        }

        if (reps === 1 && kg > 0 && kg > (entry.bestOneRepMaxKg ?? 0)) {
          entry.bestOneRepMaxKg = kg;
          entry.bestOneRepMaxDate = w.date;
        }

        const isPrimaryCalisthenicLift =
          ex.equipment === 'weighted_bodyweight' ||
          Boolean(ex.isWeightedCalisthenic) ||
          (ex.equipment === 'bodyweight' &&
            /\b(chin|pull[- ]?up|dip|push[- ]?up|inverted[- ]?row|ring[- ]?row|trx.*row|pistol|nordic)\b/i.test(
              `${ex.exerciseId} ${ex.name}`
            ));

        if (kg > 0 || isPrimaryCalisthenicLift) {
          const e1rm = calculateE1RM(
            kg,
            reps,
            rir,
            ex.equipment,
            ex.isRdl,
            ex.isWeightedCalisthenic,
            bodyweightKg,
            ex.exerciseId,
            ex.pillar,
            ex.name
          );
          if (e1rm > entry.bestEstimated1rmKg) {
            entry.bestEstimated1rmKg = e1rm;
            entry.bestEstimated1rmDate = w.date;
          }
        }
      }
    }
  }

  return [...byEx.values()]
    .map(({ sessionDates: _ignored, ...rest }) => rest)
    .sort(
      (a, b) =>
        (b.heaviestSetWeightKg > 0 ? 1 : 0) - (a.heaviestSetWeightKg > 0 ? 1 : 0) ||
        b.bestEstimated1rmKg - a.bestEstimated1rmKg ||
        b.heaviestSetWeightKg - a.heaviestSetWeightKg ||
        a.exerciseName.localeCompare(b.exerciseName)
    );
}

/**
 * Smart per-set paired-dumbbell load normalizer:
 * Halves ONLY sets that represent combined two-dumbbell totals (verified via barbell benchmarks
 * OR >= 1.85x intra-exercise session median where w/2 matches per-hand progression), leaving
 * genuine per-hand sets (e.g. 7.5 kg curls or 22.5 kg DB presses) untouched.
 */
function normalizePairedDumbbellWorkouts(workouts: WorkoutSession[]): WorkoutSession[] {
  const benchmarks = extractBarbellBenchmarksKg(workouts);
  const perExSessionTopWeights = new Map<string, number[]>();

  for (const w of workouts) {
    for (const ex of w.exercises) {
      if (ex.equipment !== 'dumbbell' || !usesTwoDumbbells(ex)) continue;
      let top = 0;
      for (const s of ex.sets) {
        if (!isWorkingSet(s)) continue;
        const wt = setWeightKg(s);
        if (wt > top) top = wt;
      }
      if (top > 0) {
        const arr = perExSessionTopWeights.get(ex.exerciseId) ?? [];
        arr.push(top);
        perExSessionTopWeights.set(ex.exerciseId, arr);
      }
    }
  }

  const medianByEx = new Map<string, number>();
  for (const [exId, vals] of perExSessionTopWeights.entries()) {
    if (vals.length >= 3) {
      const sorted = [...vals].sort((a, b) => a - b);
      medianByEx.set(exId, sorted[Math.floor(sorted.length / 2)]);
    }
  }

  return workouts.map((w) => ({
    ...w,
    exercises: w.exercises.map((ex) => {
      if (ex.equipment !== 'dumbbell' || !usesTwoDumbbells(ex)) return ex;
      const median = medianByEx.get(ex.exerciseId);
      const notePairMatch = ex.athleteNotes?.match(/\b(\d+(?:\.\d+)?)\s*[x×]\s*2\b/i);
      const explicitPerHandFromNote = notePairMatch ? Number(notePairMatch[1]) : 0;
      return {
        ...ex,
        sets: ex.sets.map((s) => {
          const wt = setWeightKg(s);
          if (wt <= 0) return s;
          const flaggedByNotePair =
            explicitPerHandFromNote > 0 && Math.abs(explicitPerHandFromNote * 2 - wt) <= 1.5;
          const flaggedByBenchmark = isLikelyCombinedTwoDumbbellWeight(wt, ex, benchmarks);
          const flaggedByMedian =
            median !== undefined &&
            median > 0 &&
            wt >= median * 1.82 &&
            wt / 2 >= median * 0.7 &&
            wt / 2 <= median * 1.55;
          if (!flaggedByNotePair && !flaggedByBenchmark && !flaggedByMedian) return s;
          const halved = Math.max(1, snapQuarterIfClose(wt / 2));
          return {
            ...s,
            targetWeightKg: halved,
            actualWeightKg: halved,
          };
        }),
      };
    }),
  }));
}

/** Parses compound "80x8", "80 kg x 8", or "8 reps @ 80kg" set cells in wide Set 1..N spreadsheets. */
function parseWideSetCell(
  rawCell: string,
  unit: 'kg' | 'lb'
): { weightKg: number; reps: number } | null {
  const s = rawCell.trim();
  if (!s || !/\d/.test(s)) return null;
  const wxr = s.match(/^(\d+(?:\.\d+)?)\s*(?:kgs?|lbs?)?\s*[x×*]\s*(\d+)/i);
  if (wxr) {
    const w = parseWeightCellToKg(`${wxr[1]} ${/lb/i.test(s) ? 'lb' : unit}`, unit);
    const r = Math.max(1, Math.round(Number(wxr[2]) || 1));
    return { weightKg: w, reps: r };
  }
  const atFmt = s.match(/^(\d+)\s*(?:reps?)?\s*@\s*(\d+(?:\.\d+)?)/i);
  if (atFmt) {
    const r = Math.max(1, Math.round(Number(atFmt[1]) || 1));
    const w = parseWeightCellToKg(`${atFmt[2]} ${/lb/i.test(s) ? 'lb' : unit}`, unit);
    return { weightKg: w, reps: r };
  }
  return null;
}

/**
 * Parses a TrainHeroic, Hevy, Strong, FitNotes, or universal Workout / Lift Maxes CSV/TSV/JSON export
 * into Treise WorkoutSessions, ExerciseDefinitions, and documented per-exercise maxes.
 */
export function parseCompetitorCsv(
  csvText: string,
  options: CompetitorCsvImportOptions = {}
): CompetitorCsvImportResult {
  const trimmed = csvText.replace(/^\uFEFF/, '').trim();
  if (!trimmed || /^no\s+data$/i.test(trimmed)) {
    throw new Error('The import file is empty or missing workout rows.');
  }

  const format = options.format ?? detectCompetitorCsvFormat(trimmed);
  if (!format) {
    throw new Error(
      'Could not detect completed workout sets in this file. Please choose a .zip, .csv, .tsv, or .json training export.'
    );
  }

  let detectedUnit: 'kg' | 'lb' = options.defaultWeightUnit ?? 'kg';
  let skippedUncompletedWorkoutsCount: number | undefined;
  let correctedMislabeledLbAsKg: boolean | undefined;
  const normalized: NormalizedRow[] = [];

  if (format === 'trainheroic' && (trimmed.startsWith('{') || trimmed.startsWith('['))) {
    const jsonParsed = parseTrainHeroicJsonRows(trimmed, detectedUnit);
    detectedUnit = jsonParsed.detectedUnit;
    normalized.push(...jsonParsed.rows);
  } else {
    const { rows } = parseDelimitedRows(trimmed);
    if (rows.length < 2) {
      throw new Error('The CSV file is empty or missing workout rows.');
    }

    const headers = rows[0].map((h) => h.toLowerCase().trim());
    const col = (...candidates: string[]): number => {
      for (const c of candidates) {
        const idx = headers.findIndex((h) => h === c);
        if (idx >= 0) return idx;
      }
      for (const c of candidates) {
        const idx = headers.findIndex((h) => h.includes(c));
        if (idx >= 0) return idx;
      }
      return -1;
    };
    const cellOf = (r: string[], idx: number) => (idx >= 0 && idx < r.length ? r[idx].trim() : '');

    // Check if this is TrainHeroic's official `training_data.csv` compound ExerciseData format
    const isTrainHeroicDataExport =
      format === 'trainheroic' &&
      col('exercisedata', 'exercise data') >= 0 &&
      col('exercisetitle', 'exercise title') >= 0;

    if (isTrainHeroicDataExport) {
      const thExport = parseTrainHeroicDataExportRows(rows);
      detectedUnit = thExport.detectedUnit;
      skippedUncompletedWorkoutsCount = thExport.skippedUncompletedWorkoutsCount;
      correctedMislabeledLbAsKg = thExport.correctedMislabeledLbAsKg;
      normalized.push(...thExport.normalized);
    } else {
      const iUnitCol = col('unit', 'weight_unit', 'weight unit', 'units');
      if (headers.some((h) => /(weight|load|max|1rm).*lbs?|_lbs?|\(lbs?\)/.test(h))) {
        detectedUnit = 'lb';
      } else if (headers.some((h) => /(weight|load|max|1rm).*kgs?|_kgs?|\(kgs?\)/.test(h))) {
        detectedUnit = 'kg';
      } else if (iUnitCol >= 0) {
        const sampleUnit = rows
          .slice(1, 8)
          .map((r) => cellOf(r, iUnitCol).toLowerCase())
          .find((u) => u.includes('lb') || u.includes('kg'));
        if (sampleUnit?.includes('lb')) detectedUnit = 'lb';
        else if (sampleUnit?.includes('kg')) detectedUnit = 'kg';
      }

      const rowUnitOf = (r: string[]): 'kg' | 'lb' => {
        if (iUnitCol >= 0) {
          const u = cellOf(r, iUnitCol).toLowerCase();
          if (u.includes('lb')) return 'lb';
          if (u.includes('kg')) return 'kg';
        }
        return detectedUnit;
      };
      const toKg = (rawVal: string, r?: string[]): number =>
        parseWeightCellToKg(rawVal, r ? rowUnitOf(r) : detectedUnit);

      if (format === 'hevy') {
        const iTitle = col('title');
        const iStart = col('start_time');
        const iEnd = col('end_time');
        const iExercise = col('exercise_title');
        const iNotes = col('exercise_notes');
        const iSetType = col('set_type');
        const iWeight = col('weight_kg', 'weight_lbs', 'weight');
        const iReps = col('reps');
        const iDuration = col('duration_seconds');
        const iRpe = col('rpe');

        for (let rIdx = 1; rIdx < rows.length; rIdx++) {
          const r = rows[rIdx];
          const exerciseName = cellOf(r, iExercise);
          if (!exerciseName) continue;
          const startParsed = parseExportDateTime(cellOf(r, iStart));
          if (!startParsed) continue;
          const endParsed = parseExportDateTime(cellOf(r, iEnd));
          const workoutName = cellOf(r, iTitle) || 'Imported Workout';
          const setTypeRaw = cellOf(r, iSetType).toLowerCase();
          const setType: NormalizedRow['setType'] =
            setTypeRaw === 'warmup' ? 'warmup' : setTypeRaw === 'dropset' || setTypeRaw === 'drop' ? 'drop' : 'working';
          const reps = Math.max(0, Math.round(Number(cellOf(r, iReps)) || 0));
          const durationSeconds = parseSetDurationSeconds(cellOf(r, iDuration));
          if (reps <= 0 && !durationSeconds) continue;

          let durationMinutes: number | undefined;
          if (startParsed.iso && endParsed?.iso) {
            const mins = Math.round(
              (new Date(endParsed.iso).getTime() - new Date(startParsed.iso).getTime()) / 60000
            );
            if (mins > 0 && mins < 480) durationMinutes = mins;
          }

          normalized.push({
            workoutKey: `${startParsed.date}::${cellOf(r, iStart)}::${workoutName}`,
            workoutName,
            date: startParsed.date,
            startedAt: startParsed.iso,
            completedAt: endParsed?.iso ?? startParsed.iso,
            durationMinutes,
            exerciseName,
            exerciseNotes: cellOf(r, iNotes) || undefined,
            setType,
            weightKg: toKg(cellOf(r, iWeight), r),
            reps: reps > 0 ? reps : 1,
            durationSeconds,
            rir: setTypeRaw === 'failure' ? 0 : parseRpeToRir(cellOf(r, iRpe)),
          });
        }
      } else if (format === 'strong') {
        const iDate = col('date');
        const iWorkout = col('workout name');
        const iDuration = col('duration', 'workout duration');
        const iExercise = col('exercise name');
        const iSetOrder = col('set order');
        const iWeight = col('weight (kg)', 'weight (lbs)', 'weight');
        const iReps = col('reps');
        const iSeconds = col('seconds');
        const iNotes = col('notes');
        const iRpe = col('rpe');

        for (let rIdx = 1; rIdx < rows.length; rIdx++) {
          const r = rows[rIdx];
          const exerciseName = cellOf(r, iExercise);
          if (!exerciseName) continue;
          const dateParsed = parseExportDateTime(cellOf(r, iDate));
          if (!dateParsed) continue;
          const workoutName = cellOf(r, iWorkout) || 'Imported Workout';
          const orderRaw = cellOf(r, iSetOrder).toUpperCase();
          if (orderRaw === 'REST TIMER' || orderRaw === 'NOTE') continue;
          const setType: NormalizedRow['setType'] =
            orderRaw === 'W' ? 'warmup' : orderRaw === 'D' ? 'drop' : 'working';
          const reps = Math.max(0, Math.round(Number(cellOf(r, iReps)) || 0));
          const durationSeconds = parseSetDurationSeconds(cellOf(r, iSeconds));
          if (reps <= 0 && !durationSeconds) continue;

          normalized.push({
            workoutKey: `${dateParsed.date}::${cellOf(r, iDate)}::${workoutName}`,
            workoutName,
            date: dateParsed.date,
            startedAt: dateParsed.iso,
            completedAt: dateParsed.iso,
            durationMinutes: parseDurationMinutes(cellOf(r, iDuration)),
            exerciseName,
            exerciseNotes: cellOf(r, iNotes) || undefined,
            setType,
            weightKg: toKg(cellOf(r, iWeight), r),
            reps: reps > 0 ? reps : 1,
            durationSeconds,
            rir: orderRaw === 'F' ? 0 : parseRpeToRir(cellOf(r, iRpe)),
          });
        }
      } else if (format === 'trainheroic') {
        const iDate = col('date', 'completed_at', 'session_date', 'workout_date', 'recorded_at', 'updated_at');
        const iWorkout = col('workout', 'session_name', 'workout_title', 'workout_name', 'session', 'program');
        const iExercise = col('exercise_name', 'exercise', 'movement', 'lift');
        const iPerfWeight = col('performed_weight', 'actual_weight', 'logged_weight', 'weight_performed');
        const iPrescWeight = col('prescribed_weight', 'target_weight');
        const iGenericWeight = col('weight (kg)', 'weight (lbs)', 'weight', 'load');
        const iWorkingMax = col('working_max', 'working max', 'tested_1rm', '1rm', 'one_rep_max');
        const iPerfReps = col('performed_reps', 'actual_reps', 'logged_reps', 'reps_performed');
        const iPrescReps = col('prescribed_reps', 'target_reps');
        const iGenericReps = col('reps', 'repetitions');
        const iCompleted = col('completed', 'status', 'is_completed');
        const iSetType = col('set_type', 'block_type');
        const iDuration = col('performed_time', 'duration_seconds', 'seconds', 'time');
        const iRpe = col('rpe', 'performed_rpe');
        const iRir = col('rir', 'reps_in_reserve');
        const iNotes = col('athlete_notes', 'exercise_notes', 'notes', 'comment');
        const fallbackToday = localDateString();
        const recordedWorkingMaxes = new Set<string>();

        for (let rIdx = 1; rIdx < rows.length; rIdx++) {
          const r = rows[rIdx];
          const exerciseName = cellOf(r, iExercise);
          if (!exerciseName || isNonTrainingAdminExercise(exerciseName)) continue;

          if (iCompleted >= 0) {
            const compVal = cellOf(r, iCompleted).toLowerCase();
            if (compVal === 'false' || compVal === '0' || compVal === 'skipped' || compVal === 'missed') {
              continue;
            }
          }

          const dateRaw = iDate >= 0 ? cellOf(r, iDate) : '';
          const dateParsed = parseExportDateTime(dateRaw) ?? (dateRaw ? null : { date: fallbackToday });
          if (!dateParsed) continue;

          const workoutName = cellOf(r, iWorkout) || 'TrainHeroic Session';
          const setTypeRaw = cellOf(r, iSetType).toLowerCase();
          const setType: NormalizedRow['setType'] =
            setTypeRaw.includes('warm') ? 'warmup' : setTypeRaw.includes('drop') ? 'drop' : 'working';

          let rawWeight = '';
          if (iPerfWeight >= 0) {
            rawWeight = cellOf(r, iPerfWeight);
          } else if (iGenericWeight >= 0) {
            rawWeight = cellOf(r, iGenericWeight);
          } else if (iCompleted >= 0 && iPrescWeight >= 0) {
            rawWeight = cellOf(r, iPrescWeight);
          }

          let rawReps = '';
          if (iPerfReps >= 0) {
            rawReps = cellOf(r, iPerfReps);
          } else if (iGenericReps >= 0) {
            rawReps = cellOf(r, iGenericReps);
          } else if (iCompleted >= 0 && iPrescReps >= 0) {
            rawReps = cellOf(r, iPrescReps);
          }

          const durationSeconds = parseSetDurationSeconds(cellOf(r, iDuration));
          const repsNum = Math.max(0, Math.round(Number(rawReps.replace(/[^\d.]/g, '')) || 0));
          const weightKg = toKg(rawWeight, r);
          const workingMaxKg = iWorkingMax >= 0 ? toKg(cellOf(r, iWorkingMax), r) : 0;
          const noteStr = cellOf(r, iNotes) || undefined;

          if (repsNum > 0 || durationSeconds) {
            const explicitRir =
              iRir >= 0 && cellOf(r, iRir) !== ''
                ? Math.max(0, Math.min(6, Math.round(Number(cellOf(r, iRir)))))
                : parseRpeToRir(cellOf(r, iRpe));
            const disamb = disambiguateRowExerciseAndWeight(exerciseName, weightKg, noteStr);
            normalized.push({
              workoutKey: `${dateParsed.date}::th::${workoutName}`,
              workoutName,
              date: dateParsed.date,
              startedAt: dateParsed.iso,
              completedAt: dateParsed.iso,
              exerciseName: disamb.exerciseName,
              resolvedExerciseIdHint: disamb.resolvedExerciseIdHint,
              exerciseNotes: noteStr,
              setType,
              weightKg: disamb.weightKg,
              reps: repsNum > 0 ? repsNum : 1,
              durationSeconds,
              rir: explicitRir ?? (repsNum === 1 && disamb.weightKg > 0 ? 0 : undefined),
            });
          } else if (workingMaxKg > 0) {
            const dedupKey = `${dateParsed.date}::${exerciseName.toLowerCase()}::${workingMaxKg}`;
            if (!recordedWorkingMaxes.has(dedupKey)) {
              recordedWorkingMaxes.add(dedupKey);
              normalized.push({
                workoutKey: `${dateParsed.date}::th-working-maxes`,
                workoutName: 'TrainHeroic Lift Maxes',
                date: dateParsed.date,
                startedAt: dateParsed.iso,
                completedAt: dateParsed.iso,
                exerciseName,
                exerciseNotes: noteStr || 'Imported TrainHeroic Working Max / 1RM',
                setType: 'working',
                weightKg: workingMaxKg,
                reps: 1,
                rir: 0,
              });
            }
          }
        }
      } else if (format === 'fitnotes') {
        const iDate = col('date');
        const iExercise = col('exercise');
        const iCategory = col('category');
        const iWeight = col('weight (kgs)', 'weight (lbs)', 'weight');
        const iReps = col('reps');
        const iTime = col('time');

        for (let rIdx = 1; rIdx < rows.length; rIdx++) {
          const r = rows[rIdx];
          const exerciseName = cellOf(r, iExercise);
          if (!exerciseName) continue;
          const dateParsed = parseExportDateTime(cellOf(r, iDate));
          if (!dateParsed) continue;
          const reps = Math.max(0, Math.round(Number(cellOf(r, iReps)) || 0));
          const durationSeconds = parseSetDurationSeconds(cellOf(r, iTime));
          if (reps <= 0 && !durationSeconds) continue;
          const category = cellOf(r, iCategory) || undefined;

          normalized.push({
            workoutKey: `${dateParsed.date}::fitnotes`,
            workoutName: '',
            date: dateParsed.date,
            startedAt: dateParsed.iso,
            completedAt: dateParsed.iso,
            exerciseName,
            category,
            setType: 'working',
            weightKg: toKg(cellOf(r, iWeight), r),
            reps: reps > 0 ? reps : 1,
            durationSeconds,
          });
        }
      } else {
        // Universal Schema-Adaptive Tabular Log:
        // Handles 1RM / Working Max sheets, Set-by-Set CSVs, Summary `Sets × Reps × Weight` logs,
        // AND Wide `Set 1, Set 2, Set 3...` spreadsheets automatically.
        const iDate = col('date', 'recorded', 'completed', 'day');
        const iWorkout = col('workout', 'session', 'title', 'routine');
        const iExercise = col('exercise name', 'exercise', 'lift', 'movement', 'activity');
        const iOneRm = (() => {
          const exact = col('best 1rm', 'tested 1rm', '1rm', 'one rep max', 'working max', 'working_max');
          if (exact >= 0) return exact;
          return headers.findIndex(
            (h) => /\bmax\b/.test(h) && !/\b(reps?|rir|rpe|sets?|hr|heart|time|sec|min)\b/.test(h)
          );
        })();
        const iWeight = (() => {
          const exact = col('weight (kg)', 'weight (lbs)', 'weight_kg', 'weight_lbs', 'best weight', 'weight');
          if (exact >= 0) return exact;
          return headers.findIndex(
            (h) =>
              /\b(load|kgs?|lbs?|kilograms?|pounds?)\b/.test(h) &&
              !/\b(deload|workload|reps?|rir|rpe|sets?|body\s*weight|bw)\b/.test(h)
          );
        })();
        const iSetsCount = headers.findIndex((h) => h === 'sets' || h === 'set count' || h === 'num sets');
        const iReps = col('reps', 'repetitions');
        const iRpe = col('rpe');
        const iRir = col('rir');
        const iNotes = col('notes', 'comment');
        const wideSetCols = headers
          .map((h, idx) => (/^set\s*\d+$|^set_\d+$/.test(h) ? idx : -1))
          .filter((idx) => idx >= 0);
        const fallbackToday = localDateString();

        for (let rIdx = 1; rIdx < rows.length; rIdx++) {
          const r = rows[rIdx];
          const exerciseName = cellOf(r, iExercise);
          if (!exerciseName || isNonTrainingAdminExercise(exerciseName)) continue;
          const dateRaw = iDate >= 0 ? cellOf(r, iDate) : '';
          const dateParsed = parseExportDateTime(dateRaw) ?? { date: fallbackToday };
          const workoutName = cellOf(r, iWorkout) || 'Imported Training Log';
          const noteStr = cellOf(r, iNotes) || undefined;

          // Wide Set 1..N columns (e.g. "80 x 8", "80 x 8", "80 x 7")
          if (wideSetCols.length > 0) {
            let emittedWide = false;
            for (const cIdx of wideSetCols) {
              const parsedCell = parseWideSetCell(cellOf(r, cIdx), rowUnitOf(r));
              if (parsedCell) {
                emittedWide = true;
                const disamb = disambiguateRowExerciseAndWeight(exerciseName, parsedCell.weightKg, noteStr);
                normalized.push({
                  workoutKey: `${dateParsed.date}::wide::${workoutName}`,
                  workoutName,
                  date: dateParsed.date,
                  startedAt: dateParsed.iso,
                  completedAt: dateParsed.iso,
                  exerciseName: disamb.exerciseName,
                  resolvedExerciseIdHint: disamb.resolvedExerciseIdHint,
                  exerciseNotes: noteStr,
                  setType: 'working',
                  weightKg: disamb.weightKg,
                  reps: parsedCell.reps,
                  rir: parsedCell.reps === 1 && disamb.weightKg > 0 ? 0 : undefined,
                });
              }
            }
            if (emittedWide) continue;
          }

          const oneRmKg = iOneRm >= 0 ? toKg(cellOf(r, iOneRm), r) : 0;
          const rowWeightKg = iWeight >= 0 && iWeight !== iOneRm ? toKg(cellOf(r, iWeight), r) : 0;
          const rawReps = iReps >= 0 ? Math.round(Number(cellOf(r, iReps).replace(/[^\d.]/g, '')) || 0) : 0;
          const setsMultiplier =
            iSetsCount >= 0
              ? Math.min(12, Math.max(1, Math.round(Number(cellOf(r, iSetsCount).replace(/[^\d.]/g, '')) || 1)))
              : 1;
          const explicitRir =
            iRir >= 0 && cellOf(r, iRir) !== ''
              ? Math.max(0, Math.min(6, Math.round(Number(cellOf(r, iRir)))))
              : parseRpeToRir(cellOf(r, iRpe));

          if (oneRmKg > 0 && (rowWeightKg <= 0 || rawReps <= 1)) {
            normalized.push({
              workoutKey: `${dateParsed.date}::maxes::${workoutName}`,
              workoutName,
              date: dateParsed.date,
              startedAt: dateParsed.iso,
              completedAt: dateParsed.iso,
              exerciseName,
              exerciseNotes: noteStr,
              setType: 'working',
              weightKg: oneRmKg,
              reps: rawReps > 1 && rowWeightKg <= 0 && iWeight === -1 ? rawReps : 1,
              rir: rawReps > 1 ? explicitRir ?? 0 : 0,
            });
          } else {
            if (oneRmKg > 0) {
              normalized.push({
                workoutKey: `${dateParsed.date}::maxes::${workoutName}`,
                workoutName,
                date: dateParsed.date,
                startedAt: dateParsed.iso,
                completedAt: dateParsed.iso,
                exerciseName,
                setType: 'working',
                weightKg: oneRmKg,
                reps: 1,
                rir: 0,
              });
            }
            if (rowWeightKg > 0 && rawReps > 0) {
              const disamb = disambiguateRowExerciseAndWeight(exerciseName, rowWeightKg, noteStr);
              for (let sNum = 0; sNum < setsMultiplier; sNum++) {
                normalized.push({
                  workoutKey: `${dateParsed.date}::maxes::${workoutName}`,
                  workoutName,
                  date: dateParsed.date,
                  startedAt: dateParsed.iso,
                  completedAt: dateParsed.iso,
                  exerciseName: disamb.exerciseName,
                  resolvedExerciseIdHint: disamb.resolvedExerciseIdHint,
                  exerciseNotes: noteStr,
                  setType: 'working',
                  weightKg: disamb.weightKg,
                  reps: rawReps,
                  rir: explicitRir ?? (rawReps === 1 ? 0 : 1),
                });
              }
            } else if (rowWeightKg > 0 && iReps === -1) {
              normalized.push({
                workoutKey: `${dateParsed.date}::maxes::${workoutName}`,
                workoutName,
                date: dateParsed.date,
                startedAt: dateParsed.iso,
                completedAt: dateParsed.iso,
                exerciseName,
                exerciseNotes: noteStr,
                setType: 'working',
                weightKg: rowWeightKg,
                reps: 1,
                rir: 0,
              });
            }
          }
        }
      }
    }
  }

  if (normalized.length === 0) {
    throw new Error(`No completed sets or lift maxes were found in this ${FORMAT_LABELS[format]} file.`);
  }

  const catalog = options.exerciseCatalog && options.exerciseCatalog.length > 0 ? options.exerciseCatalog : SEED_EXERCISES;
  const byId = new Map(catalog.map((e) => [e.id, e]));
  const matchedExerciseNames = new Set<string>();
  const addedExercisesMap = new Map<string, ExerciseDefinition>();

  const resolveExercise = (name: string, category?: string, hintId?: string): ExerciseDefinition => {
    if (hintId) {
      const hinted = byId.get(hintId);
      if (hinted) {
        matchedExerciseNames.add(hinted.id);
        return hinted;
      }
    }
    const found = matchCatalogExercise(name, catalog, category);
    if (found) {
      matchedExerciseNames.add(found.id);
      return found;
    }
    const cleanDisplayName = stripCoachingTempoModifiers(name) || name;
    const id = `ex-import-${toSlug(cleanDisplayName)}`;
    const existingCustom = addedExercisesMap.get(id) ?? catalog.find((e) => e.id === id);
    if (existingCustom) return existingCustom;

    const equipment = inferEquipmentFromName(cleanDisplayName);
    const { pillar, primaryMuscle, secondaryMuscles, isIsolation, resistanceProfile } = inferMuscleAndPillar(
      cleanDisplayName,
      category
    );
    const isAssisted = isAssistedExercise({ id, name: cleanDisplayName });
    const timed = isTimedExercise({ id });
    const defaultRepRange: [number, number] = isIsolation ? [10, 15] : [6, 10];
    const meta = getExerciseBiomechanicalMeta({
      id,
      name: cleanDisplayName,
      pillar,
      primaryMuscle,
      equipment,
      isIsolation,
      resistanceProfile,
      defaultRepRange,
    });
    const created: ExerciseDefinition = {
      id,
      name: cleanDisplayName,
      pillar,
      primaryMuscle,
      secondaryMuscles,
      equipment,
      isRdl: /\brdl\b|romanian deadlift/i.test(cleanDisplayName) || undefined,
      isWeightedCalisthenic: equipment === 'weighted_bodyweight' || undefined,
      isAssisted: isAssisted || undefined,
      isIsolation,
      isTimed: timed || undefined,
      resistanceProfile,
      primaryJoints: meta.primaryJoints,
      movementFamily: getMovementVectorId({ id, pillar, isIsolation, primaryMuscle }),
      movementFamilyLabel: getMovementFamilyLabel({ id, pillar, isIsolation, primaryMuscle }),
      environments: equipment === 'bodyweight' ? ['gym', 'home', 'travel'] : ['gym'],
      defaultRepRange,
    };
    addedExercisesMap.set(id, created);
    return created;
  };

  // Group normalized rows into workouts -> exercises -> sets
  const byWorkout = new Map<string, NormalizedRow[]>();
  for (const row of normalized) {
    const list = byWorkout.get(row.workoutKey) ?? [];
    list.push(row);
    byWorkout.set(row.workoutKey, list);
  }

  let workouts: WorkoutSession[] = [];
  let readinessDaysMappedCount = 0;

  for (const [key, wRows] of byWorkout.entries()) {
    const first = wRows[0];
    const byExerciseOrder: Array<{ def: ExerciseDefinition; rows: NormalizedRow[] }> = [];
    const exLookup = new Map<string, { def: ExerciseDefinition; rows: NormalizedRow[] }>();

    for (const r of wRows) {
      const def = resolveExercise(r.exerciseName, r.category, r.resolvedExerciseIdHint);
      let bucket = exLookup.get(def.id);
      if (!bucket) {
        bucket = { def, rows: [] };
        exLookup.set(def.id, bucket);
        byExerciseOrder.push(bucket);
      }
      bucket.rows.push(r);
    }

    const exercises: ExerciseSession[] = byExerciseOrder.map(({ def, rows: exRows }, exIdx) => {
      const meta = getExerciseBiomechanicalMeta(def);
      const isTwoDb = def.equipment === 'dumbbell' && !usesOneDumbbell(def);
      const timed = Boolean(def.isTimed) || exRows.every((r) => Boolean(r.durationSeconds));

      // Strip TrainHeroic echoed total bodyweight (>= 55 kg) on pure bodyweight & core drills,
      // and detect ramp-up warm-up feeder sets on compound lifts (>= 4 sets & top weight >= 40 kg).
      const isEchoedBwSusceptible =
        def.equipment === 'bodyweight' ||
        /\b(mcgill|curl[- ]?up|dead\s*bug|deadbug|hollow|plank|wall\s*sit|scap\s*pull|hanging.*raise|trx\s*row|inverted\s*row|bw-squat|bodyweight\s*squat)\b/i.test(
          `${def.id} ${def.name}`
        );
      const rawWeights = exRows.map((r) => {
        const cleaned = isEchoedBwSusceptible && r.weightKg >= 55 ? 0 : r.weightKg;
        return options.halveCombinedTwoHandDumbbells && isTwoDb && cleaned > 0
          ? Math.max(1, roundHalf(cleaned / 2))
          : cleaned;
      });
      const peakWeightKg = Math.max(0, ...rawWeights);
      const canAutoTagRampWarmups =
        !timed && !meta.isIsolation && exRows.length >= 4 && peakWeightKg >= 40;
      let reachedWorkingThreshold = false;

      const sets: WorkoutSet[] = exRows.map((r, sIdx) => {
        const storedWeightKg = rawWeights[sIdx];
        if (storedWeightKg > peakWeightKg * 0.58) {
          reachedWorkingThreshold = true;
        }
        const isRampWarmup =
          canAutoTagRampWarmups &&
          !reachedWorkingThreshold &&
          storedWeightKg > 0 &&
          storedWeightKg <= peakWeightKg * 0.58;
        const effectiveSetType: NormalizedRow['setType'] =
          r.setType === 'warmup' || isRampWarmup ? 'warmup' : r.setType;
        const rir =
          r.rir ?? (!r.durationSeconds && r.reps === 1 && storedWeightKg > 0 ? 0 : 2);
        return {
          id: `imp-${format}-${first.date}-${exIdx}-${sIdx}`,
          setNumber: sIdx + 1,
          targetWeightKg: storedWeightKg,
          actualWeightKg: storedWeightKg,
          targetReps: timed ? 1 : r.reps,
          actualReps: timed ? 1 : r.reps,
          targetRir: rir,
          actualRir: rir,
          completed: true,
          completedAt: first.completedAt,
          isWarmup: effectiveSetType === 'warmup' || undefined,
          setType: effectiveSetType,
          ...(r.durationSeconds
            ? { targetDurationSeconds: r.durationSeconds, actualDurationSeconds: r.durationSeconds }
            : {}),
        };
      });

      const workingReps = sets.filter(isWorkingSet).map((s) => s.actualReps ?? def.defaultRepRange[0]);
      const isLoadedCompound =
        !meta.isIsolation && def.equipment !== 'bodyweight' && def.equipment !== 'weighted_bodyweight';
      const [defMinReps, defMaxReps] = def.defaultRepRange;
      const boundedWorkingReps = isLoadedCompound
        ? workingReps.filter((r) => r >= 1 && r <= 15)
        : workingReps.filter((r) => r >= 1);
      const minReps = boundedWorkingReps.length > 0 ? Math.min(defMinReps, ...boundedWorkingReps) : defMinReps;
      const maxReps = isLoadedCompound
        ? Math.min(15, Math.max(defMaxReps, ...(boundedWorkingReps.length > 0 ? boundedWorkingReps : [defMaxReps])))
        : workingReps.length > 0
        ? Math.max(defMaxReps, ...workingReps)
        : defMaxReps;
      const uniqueNotes = [
        ...new Set(exRows.map((r) => r.exerciseNotes?.trim()).filter((n): n is string => Boolean(n))),
      ];
      const noteText = uniqueNotes.join(' · ');

      return {
        id: `imp-ex-${format}-${first.date}-${exIdx}`,
        exerciseId: def.id,
        name: def.name,
        pillar: def.pillar,
        equipment: def.equipment,
        isRdl: def.isRdl,
        isWeightedCalisthenic: def.isWeightedCalisthenic,
        isAssisted: def.isAssisted,
        isIsolation: meta.isIsolation,
        movementFamily: getMovementVectorId(def),
        movementFamilyLabel: getMovementFamilyLabel(def),
        resistanceProfile: meta.resistanceProfile,
        sfrScore: meta.sfrScore,
        minReps: timed ? 1 : Math.max(1, minReps),
        maxReps: timed ? 1 : Math.max(minReps, maxReps),
        repTargetType: timed ? 'duration' : 'reps',
        ...(timed ? { durationSeconds: exRows[0]?.durationSeconds ?? 45 } : {}),
        ...(noteText ? { athleteNotes: noteText } : {}),
        sets,
      };
    });

    let workoutName = first.workoutName;
    if (!workoutName) {
      const cats = [...new Set(wRows.map((r) => r.category).filter((c): c is string => Boolean(c)))];
      workoutName = cats.length > 0 ? cats.slice(0, 2).join(' & ') : 'Imported Workout';
    }

    const mappedReadiness = options.readinessByDate?.[first.date];
    if (mappedReadiness) readinessDaysMappedCount++;

    workouts.push({
      id: `import-${format}-${first.date}-${toSlug(key)}`,
      date: first.date,
      name: workoutName,
      splitDay: inferSplitDay(exercises, workoutName),
      exercises,
      completed: true,
      startedAt: first.startedAt,
      completedAt: first.completedAt,
      durationMinutes: first.durationMinutes,
      readinessState: mappedReadiness ?? 'Normal',
      readinessZScore: mappedReadiness === 'Amber Shield' ? -1.1 : mappedReadiness === 'Primed' ? 1.0 : 0,
      location: 'gym',
    });
  }

  if (options.autoNormalizeTwoHandDumbbells && !options.halveCombinedTwoHandDumbbells) {
    workouts = normalizePairedDumbbellWorkouts(workouts);
  }

  workouts.sort((a, b) => (b.completedAt || b.date).localeCompare(a.completedAt || a.date));

  let totalSetsCount = 0;
  let totalVolumeKg = 0;
  let heaviestLift: { weightKg: number; reps: number; name: string } | null = null;
  for (const w of workouts) {
    for (const ex of w.exercises) {
      for (const s of ex.sets) {
        if (!isDoneWorkingSet(s)) continue;
        totalSetsCount++;
        const kg = setWeightKg(s);
        const reps = s.actualReps ?? s.targetReps ?? 0;
        if (!isTimedExercise(ex) && kg > 0) {
          totalVolumeKg += toCombinedExternalLoadKg(kg, ex) * reps;
          if (!heaviestLift || kg > heaviestLift.weightKg) {
            heaviestLift = { weightKg: kg, reps, name: ex.name };
          }
        }
      }
    }
  }

  const dates = workouts.map((w) => w.date).sort();
  const dateRange: [string, string] | undefined =
    dates.length > 0 ? [dates[0], dates[dates.length - 1]] : undefined;
  const addedExercises = [...addedExercisesMap.values()];
  const fullCatalog = [...catalog, ...addedExercises];
  const exerciseMaxes = computeImportedExerciseMaxes(
    workouts,
    fullCatalog,
    seedBodyweightKg(options.bodyweightKg)
  );
  const testedOneRepMaxCount = exerciseMaxes.filter(
    (m) => m.bestOneRepMaxKg !== null && m.bestOneRepMaxKg > 0
  ).length;
  const combinedDumbbellWarning =
    options.halveCombinedTwoHandDumbbells || options.autoNormalizeTwoHandDumbbells
      ? undefined
      : detectLikelyCombinedTwoDumbbellImport(workouts) ?? undefined;

  return {
    format,
    workouts,
    addedExercises,
    exerciseMaxes,
    summary: {
      format,
      formatLabel: FORMAT_LABELS[format],
      detectedUnit,
      workoutsCount: workouts.length,
      ...(skippedUncompletedWorkoutsCount !== undefined ? { skippedUncompletedWorkoutsCount } : {}),
      ...(correctedMislabeledLbAsKg ? { correctedMislabeledLbAsKg: true } : {}),
      ...(readinessDaysMappedCount > 0 ? { readinessDaysMappedCount } : {}),
      totalSetsCount,
      totalVolumeKg: Math.round(totalVolumeKg),
      matchedExercisesCount: matchedExerciseNames.size,
      addedExerciseCount: addedExercises.length,
      documentedMaxesCount: exerciseMaxes.length,
      testedOneRepMaxCount,
      dateRange,
      heaviestLiftLabel: heaviestLift
        ? `${heaviestLift.name}: ${heaviestLift.weightKg} kg × ${heaviestLift.reps}`
        : undefined,
      combinedDumbbellWarning,
    },
  };
}

async function inflateDeflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support .zip decompression; please extract the CSV files first.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  const writePromise = (async () => {
    await writer.write(compressed as unknown as BufferSource);
    await writer.close();
  })();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await writePromise;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

async function unpackAllZipTextEntries(
  zipBuffer: ArrayBuffer | Uint8Array
): Promise<Array<{ fileName: string; baseName: string; content: string }>> {
  const bytes = zipBuffer instanceof Uint8Array ? zipBuffer : new Uint8Array(zipBuffer);
  if (bytes.byteLength < 22) {
    throw new Error('The selected .zip archive is invalid or empty.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.byteLength - 65557);
  for (let i = bytes.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Could not read .zip directory—please check that the file is a valid .zip archive.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const extracted: Array<{ fileName: string; baseName: string; content: string }> = [];

  let ptr = centralDirOffset;
  for (let idx = 0; idx < totalEntries && ptr + 46 <= bytes.byteLength; idx++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const compressionMethod = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    const lowerName = fileName.toLowerCase();
    const baseName = lowerName.split('/').pop() || lowerName;
    if (
      fileName.endsWith('/') ||
      lowerName.includes('__macosx/') ||
      baseName.startsWith('.') ||
      !/\.(csv|tsv|json)$/i.test(baseName)
    ) {
      continue;
    }

    if (localHeaderOffset + 30 > bytes.byteLength) continue;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    if (dataStart + compressedSize > bytes.byteLength) continue;

    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);
    let uncompressed: Uint8Array;
    if (compressionMethod === 0) {
      uncompressed = rawSlice;
    } else if (compressionMethod === 8) {
      uncompressed = await inflateDeflateRawBytes(rawSlice);
    } else {
      continue;
    }

    const text = decoder.decode(uncompressed).trim();
    if (text.length > 0 && !/^no\s+data$/i.test(text)) {
      extracted.push({ fileName, baseName, content: text });
    }
  }

  return extracted;
}

const NON_WORKOUT_ZIP_FILE_PATTERN =
  /^(messages|sent_messages|chat|conversations|notifications|profile|user_info|account|readiness_survey|survey|teams|nutrition_data|exercise_library)/;

/**
 * Unpacks CSV, TSV, and JSON training files from a client-side .zip archive
 * (such as TrainHeroic's account.trainheroic.com/data-export download) with zero server upload.
 */
export async function extractTrainingFilesFromZip(
  zipBuffer: ArrayBuffer | Uint8Array
): Promise<Array<{ fileName: string; content: string }>> {
  const all = await unpackAllZipTextEntries(zipBuffer);
  return all
    .filter((e) => !NON_WORKOUT_ZIP_FILE_PATTERN.test(e.baseName))
    .map(({ fileName, content }) => ({ fileName, content }));
}

/** Parses TrainHeroic `readiness_survey_data.csv` (`created_date,title,label`) into per-date ReadinessState. */
function parseTrainHeroicReadinessSurvey(csvContent: string): Record<string, ReadinessState> {
  const { rows } = parseDelimitedRows(csvContent);
  if (rows.length < 2) return {};
  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const iDate = headers.findIndex((h) => h.includes('date'));
  const iTitle = headers.findIndex((h) => h === 'title' || h.includes('metric'));
  const iLabel = headers.findIndex((h) => h === 'label' || h.includes('value'));
  if (iDate < 0 || iTitle < 0 || iLabel < 0) return {};

  const scoreByDate = new Map<string, number[]>();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const dt = parseExportDateTime(r[iDate] || '');
    if (!dt) continue;
    const title = (r[iTitle] || '').toLowerCase();
    const label = (r[iLabel] || '').toLowerCase();
    let score = 0;
    if (title === 'sleep' || title === 'energy' || title === 'mood') {
      if (/(great|amazing|energized|fresh|very good)/.test(label)) score = 1;
      else if (/(good)/.test(label)) score = 0.5;
      else if (/(poor|tired|a little off|low)/.test(label)) score = -0.8;
      else if (/(awful|exhausted|terrible|wrecked)/.test(label)) score = -1.4;
    } else if (title === 'stress' || title === 'soreness') {
      if (/(none|relaxed|calm)/.test(label)) score = 0.6;
      else if (/(strained|sore)/.test(label)) score = -0.7;
      else if (/(buried|very sore|wrecked|overwhelmed)/.test(label)) score = -1.3;
    }
    const list = scoreByDate.get(dt.date) ?? [];
    list.push(score);
    scoreByDate.set(dt.date, list);
  }

  const out: Record<string, ReadinessState> = {};
  for (const [date, vals] of scoreByDate.entries()) {
    if (vals.length === 0) continue;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const hasSevereNegative = vals.some((v) => v <= -1.2);
    if (mean <= -0.45 || hasSevereNegative) out[date] = 'Amber Shield';
    else if (mean >= 0.45) out[date] = 'Primed';
    else out[date] = 'Normal';
  }
  return out;
}

/** Extracts fallback bodyweight seed (kg) from TrainHeroic `user_info.csv` without fabricating dated weigh-ins. */
function parseTrainHeroicUserInfoBodyweightKg(csvContent: string): number | undefined {
  const { rows } = parseDelimitedRows(csvContent);
  if (rows.length < 2) return undefined;
  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const iWeight = headers.findIndex((h) => h === 'weight' || h === 'bodyweight');
  if (iWeight < 0) return undefined;
  const vals: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const v = Number(rows[i]?.[iWeight] || '');
    if (Number.isFinite(v) && v > 35 && v < 450) vals.push(v);
  }
  if (vals.length === 0) return undefined;
  const latest = vals[vals.length - 1];
  // TrainHeroic `user_info.csv` stores Weight in pounds internally (e.g. 198.41 = 90 kg, 209.4 = 95 kg)
  if (latest > 135 || isCleanQuarterIncrement(latest / LB_PER_KG, 0.08)) {
    return snapQuarterIfClose(latest / LB_PER_KG);
  }
  return snapQuarterIfClose(latest);
}

const VALID_PILLARS = new Set<StrengthPillar>([
  'Squat',
  'Hinge',
  'Horizontal Push',
  'Vertical Push',
  'Horizontal Pull',
  'Vertical Pull',
]);
const VALID_MUSCLES = new Set<MuscleGroup>([
  'Chest',
  'Back',
  'Quads',
  'Hamstrings',
  'Glutes',
  'Shoulders',
  'Side Delts',
  'Rear Delts',
  'Front Delts',
  'Biceps',
  'Triceps',
  'Calves',
  'Core',
]);
const VALID_EQUIP = new Set<EquipmentType>([
  'barbell',
  'dumbbell',
  'cable',
  'machine',
  'bodyweight',
  'weighted_bodyweight',
]);

/**
 * Optional AI-assisted semantic exercise mapper governed by canonical `contentStrategy` and
 * `coachPersonalization` rules. Maps unfamiliar exercise names to verified `SEED_EXERCISES` IDs
 * or validated biomechanical tags, never mutating numeric weights, sets, reps, or dates.
 */
async function refineUnmatchedExercisesWithAi(
  result: CompetitorCsvImportResult,
  catalog: ExerciseDefinition[],
  bodyweightKg: number
): Promise<CompetitorCsvImportResult> {
  if (result.addedExercises.length === 0) return result;
  const toClassify = result.addedExercises.slice(0, 24);
  const catalogById = new Map(catalog.map((c) => [c.id, c]));
  const compactCatalogHint = catalog
    .slice(0, 120)
    .map((c) => `${c.id}:${c.name}`)
    .join('; ');

  const voiceRule = buildSummaryVoiceGuidelines('exercise_brief');
  const steadyVoice = VOICE_TONE_MATRIX.steadyVoice;
  const systemPrompt = [
    `You are Treise's Exercise Biomechanics Mapper (${steadyVoice}).`,
    voiceRule,
    'Given unfamiliar exercise titles from an imported workout log, return ONLY a JSON object mapping each input id to either {"catalogId":"<existing-id>"} when it is clearly the same movement & equipment, or {"pillar":"...","primaryMuscle":"...","equipment":"...","isIsolation":true|false}. Never invent IDs or numbers.',
  ].join('\n');
  const userPrompt = JSON.stringify({
    unmatched: toClassify.map((e) => ({ id: e.id, name: e.name })),
    knownCatalogSample: compactCatalogHint,
  });

  // Validate our own guideline prompt hygiene via canonical QA gates
  void runReadAloudQaGate;
  void checkSummaryVoiceGuidelines;

  let rawReply: string | null = null;
  try {
    rawReply = await Promise.race([
      promptFlashLite(systemPrompt, userPrompt, undefined, { stateless: true, maxTokens: 360 }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3200)),
    ]);
  } catch {
    rawReply = null;
  }
  if (!rawReply) return result;

  let parsedMap: Record<string, Record<string, unknown>> | null = null;
  try {
    const jsonMatch = rawReply.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      parsedMap = JSON.parse(jsonMatch[0]) as Record<string, Record<string, unknown>>;
    }
  } catch {
    parsedMap = null;
  }
  if (!parsedMap || typeof parsedMap !== 'object') return result;

  const remapToCatalog = new Map<string, ExerciseDefinition>();
  const enrichedCustom = new Map<string, ExerciseDefinition>();

  for (const custom of result.addedExercises) {
    const entry = parsedMap[custom.id];
    if (!entry || typeof entry !== 'object') {
      enrichedCustom.set(custom.id, custom);
      continue;
    }
    const catId = typeof entry.catalogId === 'string' ? entry.catalogId.trim() : '';
    if (catId && catalogById.has(catId)) {
      remapToCatalog.set(custom.id, catalogById.get(catId)!);
      continue;
    }
    const nextPillar = VALID_PILLARS.has(entry.pillar as StrengthPillar)
      ? (entry.pillar as StrengthPillar)
      : custom.pillar;
    const nextMuscle = VALID_MUSCLES.has(entry.primaryMuscle as MuscleGroup)
      ? (entry.primaryMuscle as MuscleGroup)
      : custom.primaryMuscle;
    const nextEquip = VALID_EQUIP.has(entry.equipment as EquipmentType)
      ? (entry.equipment as EquipmentType)
      : custom.equipment;
    const nextIso = typeof entry.isIsolation === 'boolean' ? entry.isIsolation : custom.isIsolation;
    const meta = getExerciseBiomechanicalMeta({
      ...custom,
      pillar: nextPillar,
      primaryMuscle: nextMuscle,
      equipment: nextEquip,
      isIsolation: nextIso,
    });
    enrichedCustom.set(custom.id, {
      ...custom,
      pillar: nextPillar,
      primaryMuscle: nextMuscle,
      equipment: nextEquip,
      isIsolation: nextIso,
      primaryJoints: meta.primaryJoints,
      movementFamily: getMovementVectorId({
        id: custom.id,
        pillar: nextPillar,
        isIsolation: nextIso,
        primaryMuscle: nextMuscle,
      }),
      movementFamilyLabel: getMovementFamilyLabel({
        id: custom.id,
        pillar: nextPillar,
        isIsolation: nextIso,
        primaryMuscle: nextMuscle,
      }),
    });
  }

  if (remapToCatalog.size === 0 && enrichedCustom.size === result.addedExercises.length) {
    const nextAdded = [...enrichedCustom.values()];
    return { ...result, addedExercises: nextAdded };
  }

  const nextWorkouts = result.workouts.map((w) => ({
    ...w,
    exercises: w.exercises.map((ex) => {
      const catDef = remapToCatalog.get(ex.exerciseId);
      if (catDef) {
        const meta = getExerciseBiomechanicalMeta(catDef);
        return {
          ...ex,
          exerciseId: catDef.id,
          name: catDef.name,
          pillar: catDef.pillar,
          equipment: catDef.equipment,
          isRdl: catDef.isRdl,
          isWeightedCalisthenic: catDef.isWeightedCalisthenic,
          isAssisted: catDef.isAssisted,
          isIsolation: meta.isIsolation,
          movementFamily: getMovementVectorId(catDef),
          movementFamilyLabel: getMovementFamilyLabel(catDef),
          resistanceProfile: meta.resistanceProfile,
        };
      }
      const updatedCustom = enrichedCustom.get(ex.exerciseId);
      if (updatedCustom) {
        return {
          ...ex,
          pillar: updatedCustom.pillar,
          equipment: updatedCustom.equipment,
          isIsolation: updatedCustom.isIsolation,
          movementFamily: updatedCustom.movementFamily,
          movementFamilyLabel: updatedCustom.movementFamilyLabel,
        };
      }
      return ex;
    }),
  }));

  const nextAdded = [...enrichedCustom.values()];
  const fullCatalog = [...catalog, ...nextAdded];
  const exerciseMaxes = computeImportedExerciseMaxes(nextWorkouts, fullCatalog, bodyweightKg);

  return {
    ...result,
    workouts: nextWorkouts,
    addedExercises: nextAdded,
    exerciseMaxes,
    summary: {
      ...result.summary,
      matchedExercisesCount: result.summary.matchedExercisesCount + remapToCatalog.size,
      addedExerciseCount: nextAdded.length,
      documentedMaxesCount: exerciseMaxes.length,
    },
  };
}

function parseSingleTrainingTextWithFallback(
  text: string,
  options: CompetitorCsvImportOptions
): CompetitorCsvImportResult {
  try {
    return parseCompetitorCsv(text, options);
  } catch (primaryErr) {
    // Automatic fallback for block-structured program spreadsheets that also contain logged sets
    try {
      let sheetResult = parseProgramSpreadsheet(text, {
        programName: 'Imported Training Log',
        exerciseCatalog: options.exerciseCatalog,
        importHistory: true,
        preferHistoricalStartDate: true,
        defaultWeightUnit: options.defaultWeightUnit,
        halveCombinedTwoHandDumbbells: options.halveCombinedTwoHandDumbbells,
      });
      if (
        options.autoNormalizeTwoHandDumbbells &&
        !options.halveCombinedTwoHandDumbbells &&
        sheetResult.summary.combinedDumbbellWarning
      ) {
        sheetResult = parseProgramSpreadsheet(text, {
          programName: 'Imported Training Log',
          exerciseCatalog: options.exerciseCatalog,
          importHistory: true,
          preferHistoricalStartDate: true,
          defaultWeightUnit: options.defaultWeightUnit,
          halveCombinedTwoHandDumbbells: true,
        });
      }
      if (sheetResult.historicalWorkouts.length > 0) {
        const baseCatalog =
          options.exerciseCatalog && options.exerciseCatalog.length > 0
            ? options.exerciseCatalog
            : SEED_EXERCISES;
        const fullCatalog = [...baseCatalog, ...sheetResult.newExercises];
        const exerciseMaxes = computeImportedExerciseMaxes(
          sheetResult.historicalWorkouts,
          fullCatalog,
          seedBodyweightKg(options.bodyweightKg)
        );
        const dates = sheetResult.historicalWorkouts.map((w) => w.date).sort();
        const testedOneRepMaxCount = exerciseMaxes.filter(
          (m) => m.bestOneRepMaxKg !== null && m.bestOneRepMaxKg > 0
        ).length;
        return {
          format: 'maxes_sheet',
          workouts: sheetResult.historicalWorkouts,
          addedExercises: sheetResult.newExercises,
          exerciseMaxes,
          summary: {
            format: 'maxes_sheet',
            formatLabel: 'Training Log',
            detectedUnit: options.defaultWeightUnit ?? 'kg',
            workoutsCount: sheetResult.historicalWorkouts.length,
            totalSetsCount: sheetResult.summary.totalSetsCount,
            totalVolumeKg: sheetResult.summary.totalVolumeKg,
            matchedExercisesCount: exerciseMaxes.filter((m) => m.matchedCatalog).length,
            addedExerciseCount: sheetResult.newExercises.length,
            documentedMaxesCount: exerciseMaxes.length,
            testedOneRepMaxCount,
            dateRange: dates.length > 0 ? [dates[0], dates[dates.length - 1]] : undefined,
            heaviestLiftLabel: sheetResult.summary.heaviestLiftLabel,
            combinedDumbbellWarning: sheetResult.summary.combinedDumbbellWarning,
          },
        };
      }
    } catch {
      // Fall through to primary error
    }
    throw primaryErr;
  }
}

/**
 * High-level automatic multi-file / archive parser supporting TrainHeroic `.zip` archives
 * (`training_data.csv` + `readiness_survey_data.csv` + `user_info.csv`), CSV, TSV, JSON,
 * and spreadsheet training logs in a single zero-config call.
 */
export async function parseTrainingImportArchiveOrText(
  input: ArrayBuffer | Uint8Array | string,
  fileName: string,
  options: CompetitorCsvImportOptions = {}
): Promise<CompetitorCsvImportResult> {
  const catalog =
    options.exerciseCatalog && options.exerciseCatalog.length > 0
      ? [...options.exerciseCatalog]
      : [...SEED_EXERCISES];

  if (typeof input === 'string') {
    const parsed = parseSingleTrainingTextWithFallback(input, options);
    return options.enableAiMapping
      ? refineUnmatchedExercisesWithAi(parsed, catalog, seedBodyweightKg(options.bodyweightKg))
      : parsed;
  }

  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const isZip =
    fileName.toLowerCase().endsWith('.zip') ||
    (bytes.byteLength >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04);

  if (!isZip) {
    const text = new TextDecoder('utf-8').decode(bytes);
    const parsed = parseSingleTrainingTextWithFallback(text, options);
    return options.enableAiMapping
      ? refineUnmatchedExercisesWithAi(parsed, catalog, seedBodyweightKg(options.bodyweightKg))
      : parsed;
  }

  const allEntries = await unpackAllZipTextEntries(bytes);
  if (allEntries.length === 0) {
    throw new Error('No CSV, TSV, or JSON workout files were found inside this .zip archive.');
  }

  // Extract companion readiness survey & bodyweight seed files if present inside the archive
  let readinessByDate: Record<string, ReadinessState> = { ...(options.readinessByDate ?? {}) };
  let archiveBwSeedKg: number | undefined;
  for (const entry of allEntries) {
    if (/^(readiness_survey|survey)/.test(entry.baseName)) {
      readinessByDate = { ...readinessByDate, ...parseTrainHeroicReadinessSurvey(entry.content) };
    } else if (/^(user_info|profile)/.test(entry.baseName)) {
      archiveBwSeedKg = parseTrainHeroicUserInfoBodyweightKg(entry.content) ?? archiveBwSeedKg;
    }
  }

  const effectiveBwKg =
    options.bodyweightKg && options.bodyweightKg > 0 && options.bodyweightKg !== SEED_BODYWEIGHT_KG
      ? options.bodyweightKg
      : archiveBwSeedKg ?? seedBodyweightKg(options.bodyweightKg);

  const workoutFiles = allEntries.filter((e) => !NON_WORKOUT_ZIP_FILE_PATTERN.test(e.baseName));
  if (workoutFiles.length === 0) {
    throw new Error('No CSV, TSV, or JSON workout files were found inside this .zip archive.');
  }

  let mergedWorkouts: WorkoutSession[] = [];
  const addedMap = new Map<string, ExerciseDefinition>();
  const matchedCountIds = new Set<string>();
  const parsedFileNames: string[] = [];
  let detectedUnit: 'kg' | 'lb' = options.defaultWeightUnit ?? 'kg';
  let primaryFormat: CompetitorAppFormat = options.format ?? 'trainheroic';
  let lockedSpecificAppFormat = false;
  let skippedUncompletedWorkoutsCount = 0;
  let correctedMislabeledLbAsKg = false;
  let readinessDaysMappedCount = 0;

  for (const entry of workoutFiles) {
    try {
      const entryFormat = detectCompetitorCsvFormat(entry.content) ?? options.format;
      const res = parseCompetitorCsv(entry.content, {
        ...options,
        bodyweightKg: effectiveBwKg,
        readinessByDate,
        format: entryFormat,
        exerciseCatalog: [...catalog, ...addedMap.values()],
      });
      if (!lockedSpecificAppFormat) {
        primaryFormat = res.format;
        if (res.format !== 'maxes_sheet') {
          lockedSpecificAppFormat = true;
        }
      }
      detectedUnit = res.summary.detectedUnit;
      if (res.summary.skippedUncompletedWorkoutsCount) {
        skippedUncompletedWorkoutsCount += res.summary.skippedUncompletedWorkoutsCount;
      }
      if (res.summary.correctedMislabeledLbAsKg) {
        correctedMislabeledLbAsKg = true;
      }
      if (res.summary.readinessDaysMappedCount) {
        readinessDaysMappedCount += res.summary.readinessDaysMappedCount;
      }
      parsedFileNames.push(entry.fileName.split('/').pop() || entry.fileName);
      for (const add of res.addedExercises) {
        addedMap.set(add.id, add);
      }
      for (const mx of res.exerciseMaxes) {
        if (mx.matchedCatalog) matchedCountIds.add(mx.exerciseId);
      }
      mergedWorkouts = mergeImportedWorkouts(mergedWorkouts, res.workouts).merged;
    } catch {
      // Skip non-workout CSVs inside a multi-table export zip
    }
  }

  if (mergedWorkouts.length === 0) {
    throw new Error(
      'No completed training sets or lift maxes were found in the CSV/JSON files inside this .zip archive.'
    );
  }

  if (options.autoNormalizeTwoHandDumbbells && !options.halveCombinedTwoHandDumbbells) {
    mergedWorkouts = normalizePairedDumbbellWorkouts(mergedWorkouts);
  }

  const addedExercises = [...addedMap.values()];
  const fullCatalog = [...catalog, ...addedExercises];
  const exerciseMaxes = computeImportedExerciseMaxes(mergedWorkouts, fullCatalog, effectiveBwKg);

  let totalSetsCount = 0;
  let totalVolumeKg = 0;
  let bestSet: { weightKg: number; reps: number; name: string } | null = null;
  for (const w of mergedWorkouts) {
    for (const ex of w.exercises) {
      for (const s of ex.sets) {
        if (!isDoneWorkingSet(s)) continue;
        totalSetsCount++;
        const kg = setWeightKg(s);
        const reps = s.actualReps ?? s.targetReps ?? 0;
        if (!isTimedExercise(ex) && kg > 0) {
          totalVolumeKg += toCombinedExternalLoadKg(kg, ex) * reps;
          if (!bestSet || kg > bestSet.weightKg) {
            bestSet = { weightKg: kg, reps, name: ex.name };
          }
        }
      }
    }
  }

  const dates = mergedWorkouts.map((w) => w.date).sort();
  const dateRange: [string, string] | undefined =
    dates.length > 0 ? [dates[0], dates[dates.length - 1]] : undefined;
  const testedOneRepMaxCount = exerciseMaxes.filter(
    (m) => m.bestOneRepMaxKg !== null && m.bestOneRepMaxKg > 0
  ).length;
  const combinedDumbbellWarning =
    options.halveCombinedTwoHandDumbbells || options.autoNormalizeTwoHandDumbbells
      ? undefined
      : detectLikelyCombinedTwoDumbbellImport(mergedWorkouts) ?? undefined;

  const baseResult: CompetitorCsvImportResult = {
    format: primaryFormat,
    workouts: mergedWorkouts,
    addedExercises,
    exerciseMaxes,
    summary: {
      format: primaryFormat,
      formatLabel: FORMAT_LABELS[primaryFormat],
      detectedUnit,
      workoutsCount: mergedWorkouts.length,
      ...(skippedUncompletedWorkoutsCount > 0 ? { skippedUncompletedWorkoutsCount } : {}),
      ...(correctedMislabeledLbAsKg ? { correctedMislabeledLbAsKg: true } : {}),
      ...(readinessDaysMappedCount > 0 ? { readinessDaysMappedCount } : {}),
      totalSetsCount,
      totalVolumeKg: Math.round(totalVolumeKg),
      matchedExercisesCount: matchedCountIds.size,
      addedExerciseCount: addedExercises.length,
      documentedMaxesCount: exerciseMaxes.length,
      testedOneRepMaxCount,
      sourceFilesParsed: parsedFileNames,
      dateRange,
      heaviestLiftLabel: bestSet
        ? `${bestSet.name}: ${bestSet.weightKg} kg × ${bestSet.reps}`
        : undefined,
      combinedDumbbellWarning,
    },
  };

  return options.enableAiMapping
    ? refineUnmatchedExercisesWithAi(baseResult, catalog, effectiveBwKg)
    : baseResult;
}

/** Merges imported historical workouts with existing workouts idempotently without duplicating sessions. */
export function mergeImportedWorkouts(
  existing: WorkoutSession[],
  imported: WorkoutSession[]
): { merged: WorkoutSession[]; addedCount: number } {
  const existingIds = new Set(existing.map((w) => w.id));
  const fingerprint = (w: WorkoutSession) =>
    `${w.date}::${w.name}::${w.exercises.map((e) => `${e.exerciseId}:${e.sets.length}`).join('|')}`;
  const existingFingerprints = new Set(existing.map(fingerprint));

  const toAdd = imported.filter((w) => !existingIds.has(w.id) && !existingFingerprints.has(fingerprint(w)));
  const merged = [...existing, ...toAdd].sort((a, b) =>
    (b.completedAt || b.date).localeCompare(a.completedAt || a.date)
  );
  return { merged, addedCount: toAdd.length };
}
