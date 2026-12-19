/**
 * Writes the program audit for a person to review:
 *   docs/quality/program-audit.md
 *
 *   npm run audit:programs
 *
 * For each built-in program (goal × layout) it lays the lifting workouts onto 2, 3, 4 and 5 training days a week,
 * in plan order, as the app's queue does (sessionSchedule.ts: days decide when, the queue decides what; active days
 * are skipped). It then counts each calendar week's hard sets per muscle the way the app counts them
 * (storage.ts plannedWeeklyMuscleSets) and compares them with the app's own weekly ranges
 * (hypertrophyVolume.ts getGoalAdaptedVolumeRange) for a new and an intermediate lifter. Workout length is
 * sessionLength.ts plannedWorkoutMinutes. Nothing here is a new rule: it reads the app's.
 */
import * as fs from 'fs';
import * as path from 'path';
import { buildStarterPlan, starterLayoutFor, StarterLayout } from '../src/engine/starterPlan';
import { isActiveSlot } from '../src/engine/muscleBuildingProgram';
import { plannedWeeklyMuscleSets } from '../src/services/storage';
import { SEED_EXERCISES } from '../src/services/seedData';
import { getGoalAdaptedVolumeRange, HYPERTROPHY_VOLUME_LANDMARKS } from '../src/engine/hypertrophyVolume';
import { plannedWorkoutMinutes } from '../src/engine/sessionLength';
import { planTypeForTrainingDays } from '../src/services/sessionSchedule';
import type { ExperienceLevel, GoalPhase } from '../src/engine/types';

const GOALS: GoalPhase[] = ['Lean Bulk', 'Cut / Recomp', 'Maingain'];
const LAYOUTS: StarterLayout[] = ['lift2', 'lift3_active1', 'lift4'];
const DAYS = [2, 3, 4, 5];
const LEVELS: ExperienceLevel[] = ['new', 'intermediate'];
const MUSCLES = Object.keys(HYPERTROPHY_VOLUME_LANDMARKS).filter((m) => m !== 'FrontDelts');
const LAYOUT_NAME: Record<StarterLayout, string> = { lift2: '2 full-body workouts', lift3_active1: '3 full-body workouts + 1 active day', lift4: '4 upper/lower workouts' };
const layoutFor = (days: number): StarterLayout => starterLayoutFor(planTypeForTrainingDays(days));

type Sets = Record<string, number>;
const round = (n: number) => Math.round(n * 10) / 10;

function calendarWeeks(layout: StarterLayout, goal: GoalPhase, days: number): Sets[] {
  const lifts = buildStarterPlan(goal, layout).templates.filter((t) => !isActiveSlot(t));
  const weeks: Sets[] = [];
  for (let i = 0; i < lifts.length; i += days) weeks.push(plannedWeeklyMuscleSets(lifts.slice(i, i + days), SEED_EXERCISES));
  return weeks;
}

/** Muscles below the range's bottom in a typical full week (the median of the weeks that are not the first, the heavy week or the deload). */
function shortfall(weeks: Sets[], goal: GoalPhase, level: ExperienceLevel): { muscle: string; sets: number; min: number }[] {
  const full = weeks.slice(1, Math.max(2, weeks.length - 2));
  return MUSCLES.flatMap((m) => {
    const values = full.map((w) => w[m] ?? 0).sort((a, b) => a - b);
    const median = values[Math.floor(values.length / 2)] ?? 0;
    const { minSets } = getGoalAdaptedVolumeRange(m, goal, level);
    return median < minSets ? [{ muscle: m, sets: round(median), min: minSets }] : [];
  });
}

const name = (m: string) => HYPERTROPHY_VOLUME_LANDMARKS[m]?.displayName ?? m;
const lines: string[] = [];
lines.push('# Program audit', '');
lines.push('Written by `npm run audit:programs` from the app\'s own rules. Each built-in program is laid onto 2–5 training days a week as the queue does, and each calendar week\'s hard sets per muscle are compared with the app\'s weekly range. Front shoulders are left out: pressing trains them, and their range is small on purpose.', '');

lines.push('## Which program each number of days gets', '');
lines.push('| Days a week | Program | Calendar weeks for the 6-week block | Typical full week: muscles below the new-lifter range | Below the intermediate range |');
lines.push('|---|---|---|---|---|');
for (const days of DAYS) {
  const layout = layoutFor(days);
  const weeks = calendarWeeks(layout, 'Lean Bulk', days);
  const low = (level: ExperienceLevel) => shortfall(weeks, 'Lean Bulk', level).map((s) => `${name(s.muscle)} ${s.sets}/${s.min}`).join(', ') || 'none';
  lines.push(`| ${days} | ${LAYOUT_NAME[layout]} | ${weeks.length} | ${low('new')} | ${low('intermediate')} |`);
}
lines.push('', 'Build Muscle goal. "6/8" means 6 sets in a typical week against a range that starts at 8.', '');

lines.push('## Every program on every number of days', '');
for (const goal of GOALS) {
  for (const layout of LAYOUTS) {
    const plan = buildStarterPlan(goal, layout);
    lines.push(`### ${goal}: ${LAYOUT_NAME[layout]}`, '');
    const minutes = [1, 2, 3, 4, 5, 6].map((w) => {
      const m = plan.templates.filter((t) => t.week === w && !isActiveSlot(t)).map((t) => plannedWorkoutMinutes(t.exercises));
      return `week ${w}: ${Math.min(...m)}–${Math.max(...m)} min`;
    });
    lines.push(`Workout length: ${minutes.join(' · ')}.`, '');
    lines.push('| Days a week | Calendar weeks | New lifter: below range | Intermediate: below range |');
    lines.push('|---|---|---|---|');
    for (const days of DAYS) {
      const weeks = calendarWeeks(layout, goal, days);
      const cell = (level: ExperienceLevel) => shortfall(weeks, goal, level).map((s) => `${name(s.muscle)} ${s.sets}/${s.min}`).join(', ') || 'none';
      lines.push(`| ${days}${layoutFor(days) === layout ? ' (default)' : ''} | ${weeks.length} | ${cell('new')} | ${cell('intermediate')} |`);
    }
    lines.push('');
  }
}

lines.push('## Plan weeks', '');
lines.push('Weekly sets per muscle in each plan week, Build Muscle goal. Full-body weeks alternate A B A and B A B, so a muscle trained only in one workout swings between weeks.', '');
for (const layout of LAYOUTS) {
  const plan = buildStarterPlan('Lean Bulk', layout);
  lines.push(`### ${LAYOUT_NAME[layout]}`, '');
  lines.push(`| Muscle | ${[1, 2, 3, 4, 5, 6].map((w) => `Week ${w}`).join(' | ')} |`);
  lines.push(`|---|${[1, 2, 3, 4, 5, 6].map(() => '---').join('|')}|`);
  const weeks = [1, 2, 3, 4, 5, 6].map((w) => plannedWeeklyMuscleSets(plan.templates.filter((t) => t.week === w), SEED_EXERCISES));
  for (const m of MUSCLES) lines.push(`| ${name(m)} | ${weeks.map((s) => round(s[m] ?? 0)).join(' | ')} |`);
  lines.push('');
}

const out = process.env.PROGRAM_AUDIT_DIR || path.join(process.cwd(), 'docs/quality');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'program-audit.md'), `${lines.join('\n')}\n`);
console.log(`Program audit written to ${path.join(out, 'program-audit.md')}`);
