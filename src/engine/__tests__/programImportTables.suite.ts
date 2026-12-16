/**
 * 89. Program spreadsheets laid out as ordinary tables: which layouts are read, what is left out, and what the
 * athlete is told. Every case runs the importer itself.
 */
import { NEW_USER_PROFILE, SEED_EXERCISES } from '../../services/seedData';
import {
  ParsedProgramImport,
  ProgramImportError,
  applySpreadsheetImportToState,
  describeProgramImport,
  describeProgramImportError,
  describeSkippedRow,
  parseProgramSpreadsheet,
} from '../../services/spreadsheetProgramImport';
import { matchCatalogExercise } from '../../services/competitorCsvImport';
import { prepareSessionForAthlete } from '../../services/sessionPreparation';
import { generatePlanWorkout, getNextProgramWorkoutNumber } from '../muscleBuildingProgram';
import { explainExerciseLoad } from '../loadPersonalization';
import { resolveActivePlan } from '../trainingPlans';
import type { ExerciseSession, UserProfile, WorkoutSession } from '../types';

type AssertFn = (condition: boolean, message: string) => void;

/** "w1 Push: Barbell Bench Press 3x8-10 | …" for each workout, the whole program on a few lines. */
const outline = (p: ParsedProgramImport, weeks = 99) =>
  p.savedPlan.templates
    .filter((t) => t.week <= weeks)
    .map((t) => `w${t.week} ${t.title}: ${t.exercises.map((e) => `${e.name} ${e.sets}x${e.reps}`).join(' | ')}`);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const failure = (csv: string) => {
  try {
    parseProgramSpreadsheet(csv);
    return null;
  } catch (err) {
    return err;
  }
};

export function runProgramImportTablesSuite(assert: AssertFn): void {
  console.log('\n--- 89. Program spreadsheets laid out as tables ---');

  const DAY1 = 'Day 1: Barbell Back Squat 3x8-10 | Barbell Bench Press 3x5';
  const DAY2 = 'Day 2: Conventional Deadlift 3x5';
  const layouts: { name: string; csv: string; weeks: number; expected: string[]; firstWeeks?: number }[] = [
    {
      name: 'Workout, Exercise, Sets, Reps',
      csv: 'Workout,Exercise,Sets,Reps\nDay 1,Back Squat,3,8-10\nDay 1,Bench Press,3,5\nDay 2,Deadlift,3,5\n',
      weeks: 6, firstWeeks: 1, expected: [`w1 ${DAY1}`, `w1 ${DAY2}`],
    },
    {
      name: 'columns in another order, other headings, the day written once, a title above',
      csv: 'My summer block,,,\nTarget Reps,Working Sets,Movement,Day\n8 to 10,3,Squats,1\n5 reps,3 sets,Bench,\n5,3,Deadlifts,2\n',
      weeks: 6, firstWeeks: 1, expected: [`w1 ${DAY1}`, `w1 ${DAY2}`],
    },
    {
      name: 'tabs, with commas in the notes',
      csv: 'Day\tExercise\tSets\tReps\tNotes\n1\tBack Squat\t3\t8-10\tslow, tight, deep\n1\tBench Press\t3\t5\t\n2\tDeadlift\t3\t5\t\n',
      weeks: 6, firstWeeks: 1, expected: [`w1 ${DAY1}`, `w1 ${DAY2}`],
    },
    {
      name: 'semicolons, with 8-10 saved as a date by Excel',
      csv: 'Day;Exercise;Sets;Reps\n1;Back Squat;3;10-Aug\n1;Bench Press;3;5\n2;Deadlift;3;5\n',
      weeks: 6, firstWeeks: 1, expected: [`w1 ${DAY1}`, `w1 ${DAY2}`],
    },
    {
      name: 'sets and reps in one column, weeks as ranges',
      csv: 'Week,Day,Exercise,Sets x Reps\n1-2,1,Squat,3x8\n1-2,2,Deadlift,3 x 5\n3,1,Squat,4 sets of 6\n3,2,Deadlift,5×3\n',
      weeks: 3,
      expected: [
        'w1 Day 1: Barbell Back Squat 3x8', 'w1 Day 2: Conventional Deadlift 3x5',
        'w2 Day 1: Barbell Back Squat 3x8', 'w2 Day 2: Conventional Deadlift 3x5',
        'w3 Day 1: Barbell Back Squat 4x6', 'w3 Day 2: Conventional Deadlift 5x3',
      ],
    },
    {
      name: 'a column for each week',
      csv: 'Day,Exercise,Week 1,Week 2\nPush,Bench Press,3x10,4x8\nPull,Barbell Row,3x10,4x8\n',
      weeks: 2,
      expected: [
        'w1 Push: Barbell Bench Press 3x10', 'w1 Pull: Barbell Bent-Over Row 3x10',
        'w2 Push: Barbell Bench Press 4x8', 'w2 Pull: Barbell Bent-Over Row 4x8',
      ],
    },
    {
      name: 'a titled table for each workout',
      csv: 'Day 1 - Push,,\nExercise,Sets,Reps\nBench Press,4,8\n,,\nDay 2 - Pull,,\nExercise,Sets,Reps\nBarbell Row,4,8\n',
      weeks: 6, firstWeeks: 1, expected: ['w1 Push: Barbell Bench Press 4x8', 'w1 Pull: Barbell Bent-Over Row 4x8'],
    },
    {
      name: 'workout and week names on rows of their own',
      csv: 'Exercise,Sets,Reps\nWeek 1,,\nUpper A,,\nBench Press,4,8\nLower A,,\nSquat,4,6\nWeek 2,,\nUpper A,,\nBench Press,5,8\nLower A,,\nSquat,5,6\n',
      weeks: 2,
      expected: [
        'w1 Upper A: Barbell Bench Press 4x8', 'w1 Lower A: Barbell Back Squat 4x6',
        'w2 Upper A: Barbell Bench Press 5x8', 'w2 Lower A: Barbell Back Squat 5x6',
      ],
    },
    {
      name: 'the same days again with no week named',
      csv: 'Day,Exercise,Sets,Reps\nDay 1,Squat,3,5\nDay 2,Bench Press,3,5\nDay 1,Squat,3,3\nDay 2,Bench Press,3,3\n',
      weeks: 2,
      expected: [
        'w1 Day 1: Barbell Back Squat 3x5', 'w1 Day 2: Barbell Bench Press 3x5',
        'w2 Day 1: Barbell Back Squat 3x3', 'w2 Day 2: Barbell Bench Press 3x3',
      ],
    },
    {
      name: 'one row for each set',
      csv: 'Day,Exercise,Set,Reps\n1,Squat,1,5\n1,Squat,2,5\n1,Squat,3,5\n1,Bench Press,1,8\n1,,2,8\n',
      weeks: 6, firstWeeks: 1, expected: ['w1 Day 1: Barbell Back Squat 3x5 | Barbell Bench Press 2x8'],
    },
    {
      name: 'phases',
      csv: 'Phase,Week,Day,Exercise,Sets,Reps\nBase,1,1,Squat,3,10\nBase,2,1,Squat,3,10\nPeak,3,1,Squat,5,3\n',
      weeks: 3,
      expected: ['w1 Day 1: Barbell Back Squat 3x10', 'w2 Day 1: Barbell Back Squat 3x10', 'w3 Day 1: Barbell Back Squat 5x3'],
    },
    {
      name: 'no day column at all',
      csv: 'Exercise,Sets,Reps\nSquat,3,5\nBench Press,3,5\n',
      weeks: 6, firstWeeks: 1, expected: ['w1 Workout 1: Barbell Back Squat 3x5 | Barbell Bench Press 3x5'],
    },
  ];
  for (const l of layouts) {
    let got: string[] = [];
    let weeks = 0;
    let skipped = -1;
    try {
      const p = parseProgramSpreadsheet(l.csv);
      got = outline(p, l.firstWeeks);
      weeks = p.summary.weeksCount;
      skipped = p.summary.skippedRows.length;
    } catch (err) {
      got = [String(err)];
    }
    assert(same(got, l.expected) && weeks === l.weeks && skipped === 0, `Program table read: ${l.name} (${weeks} weeks: ${got.join(' / ')})`);
  }

  // An exercise only some weeks name stays in those weeks, and the plan's next workout follows.
  const uneven = parseProgramSpreadsheet('Week,Day,Exercise,Sets,Reps\n1,1,Squat,3,5\n1,1,Leg Press,3,12\n1,2,Bench Press,3,5\n2,1,Squat,3,3\n3,1,Squat,3,2\n3,2,Bench Press,3,2\n');
  assert(
    same(outline(uneven), [
      'w1 Day 1: Barbell Back Squat 3x5 | Leg Press 3x12', 'w1 Day 2: Barbell Bench Press 3x5',
      'w2 Day 1: Barbell Back Squat 3x3',
      'w3 Day 1: Barbell Back Squat 3x2', 'w3 Day 2: Barbell Bench Press 3x2',
    ]),
    `A week keeps only the workouts and exercises its rows name (${outline(uneven).join(' / ')})`
  );
  const imported = applySpreadsheetImportToState(
    { profile: { ...NEW_USER_PROFILE }, workouts: [], biometrics: [], exercises: SEED_EXERCISES },
    uneven,
    { activateProgram: true, importHistory: true }
  );
  const plan = resolveActivePlan(imported.profile);
  const done: WorkoutSession[] = [1, 2, 3].map((n) => {
    const w = generatePlanWorkout(plan, n);
    return { ...w, id: `done-${n}`, date: `2026-01-0${n}`, completed: true, completedAt: `2026-01-0${n}T10:00:00.000Z`, exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, completed: true })) })) };
  });
  assert(
    getNextProgramWorkoutNumber(done, plan) === 4 && plan.templates[3].week === 3,
    `An imported program with an uneven week moves on to the right workout (workout ${getNextProgramWorkoutNumber(done, plan)}, week ${plan.templates[3].week})`
  );

  // What is missing is left out and named, never guessed.
  const partial = parseProgramSpreadsheet('Day,Exercise,Sets,Reps\n1,Squat,3,5\n1,Bench Press,,8\n1,,3,8\n1,Pull-ups,3,AMRAP\n1,Stretching,,\n1,Plank,3,45s\n');
  const told = describeProgramImport(partial);
  assert(
    same(partial.summary.skippedRows.map(describeSkippedRow), [
      'Row 3: Bench Press, no number of sets',
      'Row 4: 1, 3, 8, no exercise name',
      'Row 5: Pull-ups, no rep target',
      'Row 6: Stretching, no sets or rep target',
    ]) &&
      partial.savedPlan.templates[0].exercises.length === 2 &&
      partial.savedPlan.templates[0].exercises[1].durationSeconds === 45 &&
      told.title === "Part of your program couldn't be read" &&
      told.found === 'Found 1 workout and 2 exercises.' &&
      told.notes[told.notes.length - 1].startsWith('4 rows left out.'),
    `Rows missing a name, sets or reps are left out and listed (${partial.summary.skippedRows.map(describeSkippedRow).join('; ')})`
  );

  const clean = describeProgramImport(parseProgramSpreadsheet(layouts[4].csv));
  const oneWeek = describeProgramImport(parseProgramSpreadsheet(layouts[0].csv));
  assert(
    clean.title === 'Program ready to import' && clean.found === 'Found 6 workouts across 3 weeks and 2 exercises.' && clean.notes.length === 0 &&
      oneWeek.found === 'Found 2 workouts and 3 exercises.' && same(oneWeek.notes, ['Your file has one week, so Treise repeats it for 6 weeks.']),
    `The importer says what it found and that a single week is repeated (${clean.found} / ${oneWeek.found} ${oneWeek.notes.join(' ')})`
  );

  const custom = parseProgramSpreadsheet('Day,Exercise,Sets,Reps\n1,Squat,3,5\n1,Zercher Zoomer,3,10\n');
  assert(
    same(custom.newExercises.map((e) => e.name), ['Zercher Zoomer']) &&
      describeProgramImport(custom).notes.includes("1 exercise isn't in Treise's library: Zercher Zoomer. Treise keeps it as a custom exercise."),
    `An unknown exercise is kept and named (${describeProgramImport(custom).notes.join(' ')})`
  );

  // Failures say which kind.
  const problems: [string, string, string][] = [
    ['an empty file', '  \n', 'unsupported'],
    ['an Excel workbook renamed .csv', 'PK\u0003\u0004\u0000', 'unsupported'],
    ['unfamiliar columns', 'Name,Amount\nFoo,3\n', 'no_workouts'],
    ['headings with nothing usable under them', 'Exercise,Sets,Reps\nSquat,,\n', 'no_workouts'],
    ['a Hevy log', 'title,start_time,exercise_title,set_index,weight_kg,reps\nPush,1 Dec 2025,Bench Press,0,80,8\n', 'workout_log'],
    ['a Strong log', 'Date,Workout Name,Exercise Name,Set Order,Weight,Reps\n2025-12-01,Push,Bench Press (Barbell),1,80,8\n', 'workout_log'],
  ];
  for (const [name, csv, problem] of problems) {
    const err = failure(csv);
    const said = describeProgramImportError(err);
    assert(
      err instanceof ProgramImportError && err.problem === problem && said.isWorkoutLog === (problem === 'workout_log') && said.message.length > 0,
      `Importing ${name} fails as ${problem} (${said.title})`
    );
  }

  // Weights: kg stored whatever the sheet uses, and used as written until the exercise is logged.
  const firstSquat = (csv: string, unit?: 'kg' | 'lb') => parseProgramSpreadsheet(csv, { defaultWeightUnit: unit }).savedPlan.templates[0].exercises[0].defaultWeightKg;
  const row = (heading: string, value: string) => `Day,Exercise,Sets,Reps,${heading}\n1,Squat,3,5,${value}\n`;
  assert(
    firstSquat(row('Weight (lb)', '225')) === 102.06 &&
      firstSquat(row('Weight', '225'), 'lb') === 102.06 &&
      firstSquat(row('Weight', '100 kg'), 'lb') === 100 &&
      firstSquat(row('Weight', '100')) === 100 &&
      firstSquat(row('Weight', '75%')) === undefined &&
      firstSquat(row('Weight', 'RPE 8')) === undefined,
    'Sheet weights are stored in kg from the cell, heading or athlete unit; a percentage or effort is not a weight'
  );
  const blockLog = 'WORKOUT 1: LOWER BODY\nA,Back squat,,1,3,5,2010,90,,225 x 5\n';
  const loggedKg = (unit?: 'kg' | 'lb') => parseProgramSpreadsheet(blockLog, { defaultWeightUnit: unit }).historicalWorkouts[0]?.exercises[0].sets[0].targetWeightKg;
  assert(Math.abs((loggedKg('lb') ?? 0) - 102.06) < 0.1 && loggedKg() === 225, `Sets logged in a sheet convert for an athlete who uses lb (${loggedKg('lb')}, ${loggedKg()})`);

  const weighted = applySpreadsheetImportToState(
    { profile: { ...NEW_USER_PROFILE }, workouts: [], biometrics: [], exercises: SEED_EXERCISES },
    parseProgramSpreadsheet('Day,Exercise,Sets,Reps,Weight\n1,Squat,3,5,100\n1,Bench Press,3,5,\n'),
    { activateProgram: true }
  );
  const first = prepareSessionForAthlete(generatePlanWorkout(resolveActivePlan(weighted.profile), 1), {
    history: [], bodyweightKg: 60, gender: 'female', experienceLevel: 'new', readinessState: 'Normal', unit: 'kg', isProgramPlan: true,
  } as Parameters<typeof prepareSessionForAthlete>[1]);
  const squat = first.exercises.find((e) => e.exerciseId === 'ex-barbell-squat') as ExerciseSession;
  const topSet = squat.sets.filter((s) => !s.isWarmup)[0];
  const why = explainExerciseLoad(squat, [], 'Normal', 'kg');
  assert(
    topSet.targetWeightKg === 100 && /100 kg, the weight in the program you imported/.test(why?.reason ?? ''),
    `A weight from the athlete's own program is used as written the first time (${topSet.targetWeightKg} kg; ${why?.reason})`
  );
  const swapped: ExerciseSession = { ...squat, exerciseId: 'ex-leg-press', name: 'Leg Press' };
  assert(!/the program you imported/.test(explainExerciseLoad(swapped, [], 'Normal', 'kg')?.reason ?? ''), 'A swapped exercise does not claim the weight written for the one it replaced');

  // Saved plans are JSON, and the new field goes with them.
  const saved = JSON.parse(JSON.stringify(weighted.profile)) as UserProfile;
  assert(
    saved.customPlans?.[0].templates[0].exercises[0].writtenWeightFor === 'ex-barbell-squat',
    'An imported program keeps its written weights when saved'
  );

  // Ten or more numbered exercises never read as pairs done back to back.
  const long = parseProgramSpreadsheet(`Order,Exercise,Sets,Reps,Rest\n${Array.from({ length: 12 }, (_, i) => `${i + 1},Custom Lift ${'ABCDEFGHIJKL'[i]},3,10,2 min`).join('\n')}\n`);
  const rests = generatePlanWorkout(resolveActivePlan({ ...NEW_USER_PROFILE, customPlans: [long.savedPlan], programType: long.savedPlan.id } as UserProfile), 1).exercises.map((e) => e.restSeconds);
  assert(rests.length === 12 && rests.every((r) => r === 120), `Numbered rows keep their rest (${rests.join(', ')})`);

  // Everyday names. A rear delt fly was read as a chest fly, in workout logs too.
  const names: [string, string][] = [
    ['Bench', 'ex-bench-press'], ['Barbell Row', 'ex-barbell-row'], ['Leg Curls', 'ex-leg-curl'], ['Calf Raises', 'ex-standing-calf-raise'],
    ["Farmer's Walk", 'ex-farmers-walk'], ['Rear Delt Fly', 'ex-rear-delt-db-fly'], ['Chest Fly', 'ex-db-fly'], ['Step Ups', 'ex-db-step-up'],
  ];
  const wrong = names.filter(([n, id]) => parseProgramSpreadsheet(`Exercise,Sets,Reps\n${n},3,8\n`).savedPlan.templates[0].exercises[0].exerciseId !== id);
  assert(wrong.length === 0 && matchCatalogExercise('Rear Delt Fly', SEED_EXERCISES)?.id === 'ex-rear-delt-db-fly', `Everyday exercise names match the library (${wrong.map(([n]) => n).join(', ') || 'all'})`);
}
