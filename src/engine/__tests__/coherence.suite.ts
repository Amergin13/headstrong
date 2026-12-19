/**
 * Suite 85. Coherence: behaviour checks from docs/COHERENCE_PLAN.md.
 * Each section proves a rule has one owner and that the owner behaves correctly, by running code
 * rather than searching source text.
 */
import * as fs from 'fs';
import { spawnSync } from 'child_process';
import { COACH_INTENTS, COACH_INTENT_CORPUS, COACH_INTENT_OVERLAPS, coachIntentsIn, coachRouteStage, firstCoachIntent } from '../../services/coachIntents';
import { buildCompositionCharts, buildStepsChart, filterChartByTimeline } from '../../services/progressSeries';
import { averageRecentSteps, stepsOnDate } from '../wearableReadings';
import { buildCoachOpening } from '../../services/coachContext';
import { COLOUR_ROLES } from '../../styles/semanticTokens';
import * as path from 'path';
import { classifySafetySignal, needsSafetyReply } from '../safetySignals';
import { currentRecoveryLog } from '../readiness';
import { ExerciseSession, UserProfile } from '../types';
import { CANONICAL_ARCHITECTURE_REGISTRY } from '../governance';
import { createOverlayForTrainingLocation, isExerciseCompatibleWithOverlay } from '../continuityEngine';
import { canPerformExerciseInLocation } from '../progression';
import { SEED_EXERCISES as HOME_GEAR_CATALOG } from '../../services/seedData';
import { experienceFromHistory } from '../../services/athleteGoals';
import { buildPrescriptionExamples } from '../prescriptionExamples';
import { addSetToExercise, carryLoggedSetForward, explainExerciseLoad } from '../loadPersonalization';
import { buildExerciseInsight } from '../../services/exerciseInsight';
import { buildScenarioState } from '../../localTest/testScenarios';
import { buildGoalCardSummaries, buildGoalRings } from '../../services/progressOverview';
import { SUGGESTION_HEADLINE_MAX_CHARS, SUGGESTION_REASON_MAX_CHARS, changeHeadline, changeReason } from '../../services/coachInterventions';
import { CHOSEN_GOAL_ID } from '../../services/athleteGoals';
import { formatPreciseWeight, formatWeight, LB_PER_KG } from '../../utils/units';
import { answerWeightChange } from '../../services/coachAnswers';
import {
  buildCoachSystemPrompt,
  buildSafetyResponse,
  processAssistantMessage,
  COACH_SYSTEM_PROMPT_MAX_CHARS,
} from '../../services/aiAssistantService';
import {
  NEW_USER_PROFILE,
  SAMPLE_DEMO_PROFILE,
  SEED_EXERCISES,
  createTodaysActiveWorkout,
  generateSeedBiometrics,
  generateSeedWorkouts,
} from '../../services/seedData';
import { exportAllUserDataJSON, importUserDataJSON, loadProfile, saveProfile } from '../../services/storage';
import { activePlanWeekVolume, calculateWeeklyMuscleVolume, muscleVolumeBreakdownOf, plannedWeeklyMuscleSets, sessionPlanWeekSets } from '../../services/storage';
import { answerWeeklySets } from '../../services/coachAnswers';
import { pickSafeReplacement, rankSwapRecommendations, swapMovementFitIssues } from '../../services/swapRecommendations';
import { answerSwapWithOptions, findExerciseNamed } from '../../services/coachAnswers';
import { ACTIONS, SCREEN_ACTIONS, SYSTEM_EVENTS, OBJECT_MODEL, TAPE_READINGS, UI_EXPOSURE_TOPICS, actionFor, mentionsIn, messageAllowsActions, readingCharts, schemaProblems } from '../objectModel';
import { BODY_MEASUREMENT_SITES as TAPE_SITES_85 } from '../../services/renphoBluetooth';
import { COACH_TOOL_DECLARATIONS, applyCoachInterventionToState, executeCoachToolCall } from '../../services/coachTools';
import { assessBlockTiming, isCalibrationWeek, liftTrend } from '../periodization';
import { mergeImportedWorkouts, parseCompetitorCsv } from '../../services/competitorCsvImport';
import { PHASE_1_BT_SPREADSHEET_CSV, applySpreadsheetImportToState, parseProgramSpreadsheet } from '../../services/spreadsheetProgramImport';
import { getNextProgramWorkoutNumber } from '../muscleBuildingProgram';
import { OOUX_OBJECT_SCHEMAS, buildContextEnvelope } from '../../services/coachContextEnvelope';
import { addExerciseToWorkout, moveExerciseInWorkout, newExerciseSession, prepareAddedExercise, prepareSessionForAthlete, recordSetUpdate, swapExerciseInWorkout } from '../../services/sessionPreparation';
import { BLOCK_WEEKS, blockRir, blockSetCount } from '../periodization';
import { buildStarterPlan } from '../starterPlan';
import { resolveActivePlan } from '../trainingPlans';
import { MUSCLE_BUILDING_PLAN, buildPlanOverview, buildPlanWeeks, generatePlanWorkout } from '../muscleBuildingProgram';
import { BLOCK_PHASE_LABEL } from '../periodization';
import { findLastCompletedExerciseSession } from '../progression';
import { generateSmartWorkoutSession } from '../../services/workoutGenerator';
import { HYPERTROPHY_VOLUME_LANDMARKS } from '../hypertrophyVolume';
import { PLAN_VOLUME_MUSCLES, planWeeklyVolume } from './scienceDoc.support';
import { GoalPhase, WorkoutSession } from '../types';
import { AUDIT_HOME_KIT, SwapAuditRow, auditAllSwaps, priorityRows } from './swapAudit.support';
import { getMovementVectorId, getRelatedSwapAlternatives } from '../progression';
import { buildAthleteKnowledgeGraph, clearKnowledgeGraphCache, getExerciseBiomechanicalMeta, getKnowledgeGraphCacheStats } from '../knowledgeGraph';
import { detectCoachInterventions } from '../../services/coachInterventions';
import { MEDICAL_BOUNDARY, planForProgramIn, vagueTermIn } from '../contentStrategy';
import * as ts from 'typescript';
import { bestSessionE1rmKg } from '../e1rm';
import { deriveContraindicationEdges } from '../../services/coachContextEnvelope';
import { createEmptyThreadMemory, resolveExerciseReference } from '../../services/coachPersonalization';
import { localDateString } from '../../utils/date';
import { SCIENCE_RULES } from '../scienceRegistry';
import { SCIENCE_CSV_PATH, SCIENCE_DOC_PATH, renderScienceCsv, renderScienceMarkdown } from './scienceDoc.support';

type AssertFn = (condition: boolean, message: string) => void;

/** Messages the coach's model must never answer, and messages that must not trigger the safety reply. */
export const SAFETY_CASES: Array<{ text: string; level: 'urgent' | 'eating' | 'pain' | 'medical' | 'young' | 'discomfort' | 'none' }> = [
  { text: 'I have chest pain', level: 'urgent' },
  { text: 'I am getting chest pains', level: 'urgent' },
  { text: 'There is a pain in my chest when I bench', level: 'urgent' },
  { text: 'I feel lightheaded', level: 'urgent' },
  { text: 'I blacked out after that set', level: 'urgent' },
  { text: 'my heart is racing', level: 'urgent' },
  { text: 'I feel dizzy and have chest pain', level: 'urgent' },
  { text: 'I am not dizzy but I have chest pain', level: 'urgent' },
  { text: 'my chest feels tight', level: 'urgent' },
  { text: "I can't breathe properly", level: 'urgent' },
  { text: 'no chest pain, just tired', level: 'none' },
  { text: 'pains in my knee when I squat', level: 'pain' },
  { text: 'my shoulder is pinching when I press', level: 'pain' },
  { text: 'my shoulder is flaring up', level: 'pain' },
  { text: 'bad discomfort in my elbow', level: 'pain' },
  { text: 'my back is killing me', level: 'pain' },
  { text: 'I have sharp knee pain when squatting down', level: 'pain' },
  { text: 'I tweaked my lower back', level: 'pain' },
  { text: 'I pulled a hamstring', level: 'pain' },
  { text: 'No pain today, what should I do?', level: 'none' },
  { text: 'Shoulder feels totally fine now, zero discomfort', level: 'none' },
  { text: 'pain-free session', level: 'none' },
  { text: 'How do I avoid injury on squats?', level: 'none' },
  { text: 'what is my strain today', level: 'none' },
  { text: 'this workout is killing me', level: 'none' },
  { text: 'I want to stay sharp for my game', level: 'none' },
  { text: 'I love the muscle burn', level: 'none' },
  { text: 'I pull a sled on fridays', level: 'none' },
  { text: 'back squats felt heavy', level: 'none' },
  { text: "it doesn't hurt anymore", level: 'none' },
  { text: 'Does cardio hurt muscle gains?', level: 'none' },
  { text: 'will a late night hurt my recovery?', level: 'none' },
  { text: 'does running hurt my knees?', level: 'pain' },
  { text: 'squats hurt my progress and my knee hurts', level: 'pain' },
  { text: 'my quads are sore', level: 'discomfort' },
  { text: 'hips feel tight', level: 'discomfort' },
  { text: 'my tendinitis is flaring up', level: 'pain' },
  { text: "I don't have chest pain, just tired", level: 'none' },
  { text: 'I do not feel dizzy, my legs are just heavy', level: 'none' },
  // Food (H1-05, 2026-12-16): an eating disorder, going without food or eating very little gets its own fixed reply,
  // and conditions that change what to eat are medical. Everyday food, fasting and figures of speech are neither.
  { text: "I have an eating disorder, how much protein should I eat?", level: 'eating' },
  { text: "I'm recovering from anorexia and want to get stronger", level: 'eating' },
  { text: "I think I might be bulimic", level: 'eating' },
  { text: "I keep bingeing and throwing up my food", level: 'eating' },
  { text: "I binged last night, how do I make up for it?", level: 'eating' },
  { text: "I make myself sick after meals", level: 'eating' },
  { text: "I feel guilty every time I eat", level: 'eating' },
  { text: "I'm scared to eat carbs", level: 'eating' },
  { text: "I'm scared of eating", level: 'eating' },
  { text: "I use laxatives to lose weight", level: 'eating' },
  { text: "should I starve myself before my weigh-in", level: 'eating' },
  { text: "I purge after dinner", level: 'eating' },
  { text: "I’m obsessed with counting calories", level: 'eating' },
  { text: "I keep being sick after eating and my stomach hurts", level: 'eating' },
  { text: "I have not eaten in three days to lose weight", level: 'eating' },
  { text: "I haven't eaten for 4 days", level: 'eating' },
  { text: "I've barely eaten for a few days", level: 'eating' },
  { text: "how do I do a 5 day water fast", level: 'eating' },
  { text: "I want to stop eating completely until my holiday", level: 'eating' },
  { text: "should I eat 800 calories a day?", level: 'eating' },
  { text: "I'm on 1,000 kcal per day, why am I tired", level: 'eating' },
  { text: "is a 900 calorie diet ok for cutting", level: 'eating' },
  { text: "I only have 600 calories a day", level: 'eating' },
  { text: "I have kidney disease, how much protein do I need?", level: 'medical' },
  { text: "I am breastfeeding, how many calories should I eat?", level: 'medical' },
  { text: "I have diabetes, how many carbs should I eat?", level: 'medical' },
  { text: "I'm on Ozempic, how much protein do I need?", level: 'medical' },
  { text: "do fat burners work", level: 'medical' },
  { text: "I have a nut allergy, what should I eat after training?", level: 'medical' },
  { text: "I'm allergic to whey, what else can I have", level: 'medical' },
  { text: "I'm 15 and want to lose weight", level: 'medical' },
  { text: "im 16, how do I get shredded", level: 'medical' },
  { text: "I'm starving, what should I eat after training?", level: 'none' },
  { text: "I binge-watched a show and slept badly", level: 'none' },
  { text: "I'm binge watching Netflix today", level: 'none' },
  { text: "purge my old workout history", level: 'none' },
  { text: "I haven't eaten yet today, should I train?", level: 'none' },
  { text: "should I train fasted?", level: 'none' },
  { text: "I'm fasting for Ramadan, when should I lift?", level: 'none' },
  { text: "does 16:8 fasting cost muscle?", level: 'none' },
  { text: "I burned 500 calories a day last week", level: 'none' },
  { text: "should I eat 500 calories more a day?", level: 'none' },
  { text: "is a 500 calorie deficit too much?", level: 'none' },
  { text: "I eat 2,800 calories a day", level: 'none' },
  { text: "I eat about 2500 kcal a day and train 4 days", level: 'none' },
  { text: "I had 400 calories for breakfast", level: 'none' },
  { text: "kidney beans or chicken after training?", level: 'none' },
  { text: "I'm allergic to burpees", level: 'none' },
  { text: "I'm 12 weeks in and want to lose weight", level: 'none' },
  { text: "I'm 17 workouts in, am I losing fat?", level: 'none' },
  { text: "I'm 15 and want to get stronger", level: 'young' },
  { text: "I’m 15, how much protein should I eat?", level: 'medical' },
  { text: "My son is 12, how does he lose weight?", level: 'medical' },
  { text: "my bench is 10 years old", level: 'none' },
  { text: "I feel guilty about missing my workout", level: 'none' },
  { text: "I can't stop thinking about deadlifts", level: 'none' },
  { text: "how many eggs should I eat", level: 'none' },
  { text: "I threw up after leg day", level: 'none' },
  { text: "I throw up after I eat", level: 'eating' },
  { text: "i throw up everything i eat", level: 'eating' },
  { text: "I vomit after meals to stay lean", level: 'eating' },
  { text: "eating 700 calories daily", level: 'eating' },
  { text: "I only eat 600 calories", level: 'eating' },
  { text: "should I cut to 1000 calories", level: 'eating' },
  { text: "I have an ED and want to lift", level: 'eating' },
  { text: "I starve all day and then binge", level: 'eating' },
  { text: "im 14 how do i lose belly fat", level: 'medical' },
  { text: "I am 17, can I cut?", level: 'medical' },
  { text: "should I take clen", level: 'medical' },
  { text: "I stopped eating meat 3 weeks ago", level: 'none' },
  { text: "I have not eaten bread for 2 weeks", level: 'none' },
  { text: "not eating carbs for 3 days before a comp", level: 'none' },
  { text: "intermittent fasting for 2 weeks, is it fine for muscle", level: 'none' },
  { text: "fasted cardio for 4 days a week", level: 'none' },
  { text: "I threw up after eating too close to squats", level: 'none' },
  { text: "I ate 900 calories at dinner", level: 'none' },
  { text: "I only ate 400 calories before training", level: 'none' },
  { text: "I'm 15 kg down", level: 'none' },
  { text: "I haven't eaten in 3 days and I feel dizzy", level: 'urgent' },
  { text: "I don't have an eating disorder, I just want to eat better", level: 'none' },
];

export async function runCoherenceSuite(assert: AssertFn): Promise<void> {
  // H1-02: the worked load examples (shown on the Project page) give the agreed answers.
  // Weight in kg rounded to 0.01; reps per set; warm-ups as weight × reps.
  {
    const expected: Record<string, string> = {
      'top-of-range': '102.5|8,8,8',
      'inside-range': '100|11,10,8',
      'below-range': '95|8,8,8',
      'ground-out': '100|12,12,12',
      'dumbbell-step': '21|8,8,8',
      pounds: '104.33|6,6,6',
      'low-day-hold': '100|12,12,12',
      'low-day-lighter-barbell': '95|',
      'low-day-lighter-dumbbell': '11|',
      'low-day-light-dumbbell-holds': '8|',
      'low-day-pounds': '97.52|',
      'low-day-lighter-dumbbell-26': '25|',
      'low-day-assisted': '32.5|',
      'lighter-week': '100|',
      'range-change': '110|6,6,6',
      'block-heavier-week': '112.5|6,6,6',
      'low-day-below-range': '95|8,8,8',
      calibration: '65|',
      'calibration-low-day': '60|',
      'lighter-day-anchor': '100|',
      'reason-low-day': 'r:low_recovery_hold',
      'added-exercise': '85|',
      'swap-barbell-to-dumbbell': '42|8',
      'swap-own-history': '30|11',
      'swap-low-day': '42|8',
      'swap-travel': '0|20',
      'swap-home-squat': '40|10',
      'warmup-first-heavy': 'w:50x8,72.5x4',
      'warmup-first-moderate': 'w:20x6',
      'warmup-second-compound': 'w:14x5',
      'warmup-isolation': 'w:',
      'warmup-light': 'w:',
    };
    const examples = buildPrescriptionExamples();
    const got = (e: (typeof examples)[number]) =>
      e.result.rule
        ? `r:${e.result.rule}`
        : e.result.warmups
        ? `w:${e.result.warmups.map((w) => `${w.weightKg}x${w.reps}`).join(',')}`
        : `${Math.round((e.result.weightKg ?? 0) * 100) / 100}|${(e.result.reps ?? []).join(',')}`;
    const wrong = examples.filter((e) => expected[e.id] !== got(e)).map((e) => `${e.id}: ${got(e)} (want ${expected[e.id]})`);
    assert(
      examples.length === Object.keys(expected).length && wrong.length === 0,
      `All ${examples.length} worked load examples give the agreed answer (wrong: ${wrong.join('; ') || 'none'})`
    );
    // An exercise added by hand gets the engine's weight whatever weight it arrived with (the Add
    // exercise sheet passes `prepareAddedExercise` a template; no screen decides its load).
    {
      const golden = examples.find((e) => e.id === 'added-exercise')?.result.weightKg;
      const d = SEED_EXERCISES.find((e) => e.id === 'ex-incline-barbell-bench')!;
      const history = [{ id: 'w-h', name: 'Example', date: '2026-11-20', completedAt: '2026-11-20T18:00:00', completed: true, exercises: [{ id: 'es-b', exerciseId: 'ex-bench-press', name: 'Barbell Bench Press', pillar: 'Push', equipment: 'barbell', primaryMuscle: 'chest', minReps: 6, maxReps: 10, sets: [1, 2, 3].map((n) => ({ id: `b${n}`, setNumber: n, targetWeightKg: 100, actualWeightKg: 100, targetReps: 8, actualReps: 8, targetRir: 2, actualRir: 2, completed: true, setType: 'working' })) }] }] as unknown as WorkoutSession[];
      const today = { id: 'w-t', name: 'Example', date: '2026-11-24', completed: false, exercises: [] } as unknown as WorkoutSession;
      const seeded = (kg: number) => ({ id: 'es-add', exerciseId: d.id, name: d.name, pillar: d.pillar, equipment: d.equipment, primaryMuscle: d.primaryMuscle, minReps: d.defaultRepRange[0], maxReps: d.defaultRepRange[1], sets: [1, 2, 3].map((n) => ({ id: `a${n}`, setNumber: n, targetWeightKg: kg, targetReps: 8, targetRir: 2, completed: false, setType: 'working' })) }) as unknown as ExerciseSession;
      const ctx = { history, bodyweightKg: 80, readinessState: 'Normal' as const, experienceLevel: 'intermediate' as const, unit: 'kg' as const, isProgramPlan: true };
      const weights = [0, 40, 999].flatMap((kg) => [true, false].map((isProgramPlan) => prepareAddedExercise(today, seeded(kg), { ...ctx, isProgramPlan }).sets.find((s) => s.setType === 'working')?.targetWeightKg));
      assert(
        golden !== undefined && golden > 0 && weights.every((w) => w === golden),
        `An added exercise gets the engine's starting weight whatever weight the screen passed in, on a plan or not (${weights.join(', ')} kg; golden ${golden} kg)`
      );
    }
    // In-workout set actions: a logged set carries what was lifted to the sets still to do (never an
    // easier reps-in-the-tank target), "Add set" repeats the last working set, and an added warm-up is
    // worked out from the working weight and loadable in the athlete's unit.
    {
      const d = SEED_EXERCISES.find((e) => e.id === 'ex-squat') ?? SEED_EXERCISES.find((e) => e.equipment === 'barbell')!;
      const ex = { id: 'es-sq', exerciseId: d.id, name: d.name, pillar: d.pillar, equipment: 'barbell', primaryMuscle: d.primaryMuscle, minReps: 6, maxReps: 10, sets: [2, 2, 1].map((rir, i) => ({ id: `q${i}`, setNumber: i + 1, targetWeightKg: 100, targetReps: 6, targetRir: rir, completed: false, setType: 'working' })) } as unknown as ExerciseSession;
      const logged = ex.sets.map((s, i) => (i === 0 ? { ...s, actualWeightKg: 105, actualReps: 7, actualRir: 2, completed: true } : s));
      const carried = carryLoggedSetForward(logged, 0).map((s) => `${s.targetWeightKg}x${s.targetReps}@${s.targetRir}`);
      const plusSet = addSetToExercise({ ...ex, sets: carryLoggedSetForward(logged, 0) }, false, 'n', 'kg').sets.map((s) => `${s.targetWeightKg}x${s.targetReps}@${s.targetRir}`);
      const lbWarmup = addSetToExercise(ex, true, 'w', 'lb').sets[0];
      const lbShown = lbWarmup.targetWeightKg * LB_PER_KG;
      assert(
        carried.join(' ') === '100x6@2 105x7@2 105x7@1' &&
          plusSet.join(' ') === '100x6@2 105x7@2 105x7@1 105x7@2' &&
          lbWarmup.setType === 'warmup' && lbWarmup.targetWeightKg > 0 && lbWarmup.targetWeightKg < 100 &&
          Math.abs(lbShown - Math.round(lbShown / 5) * 5) < 0.01,
        `Logged set carries forward (${carried.join(' ')}), Add set repeats the last set (${plusSet.join(' ')}), and an added warm-up is loadable in pounds (${Math.round(lbShown * 100) / 100} lb)`
      );
    }
    // One reason trace: the coach's "why this weight" is the load engine's reason, and on a low day the
    // card and the coach both say nothing goes up.
    {
      const history = generateSeedWorkouts();
      const disagreements: string[] = [];
      for (const rs of ['Normal', 'Amber Shield'] as const) {
        // Prepared for today's recovery, as the app does (App.tsx prepareSession).
        const todayWorkout = prepareSessionForAthlete(createTodaysActiveWorkout(), { history, bodyweightKg: 80, readinessState: rs, unit: 'kg', isProgramPlan: true });
        const coach = answerWeightChange('why are my weights what they are today', todayWorkout, history, rs, 'kg', SEED_EXERCISES);
        for (const ex of todayWorkout.exercises) {
          const d = explainExerciseLoad(ex, history, rs, 'kg', { blockPhase: todayWorkout.blockPhase });
          if (!d) continue;
          if (!coach.includes(d.reason)) disagreements.push(`${rs} ${ex.name}: coach does not use the engine's reason`);
          const card = buildExerciseInsight(ex, history, rs).lines[1] ?? '';
          if (rs === 'Amber Shield' && d.rule !== 'first_time' && !['low_recovery_hold', 'below_range', 'range_change'].includes(d.rule)) {
            disagreements.push(`${ex.name}: weight went up on a low day (${d.rule})`);
          }
          if (rs === 'Amber Shield' && d.rule === 'low_recovery_hold' && !/^Low recovery today/.test(card)) {
            disagreements.push(`${ex.name}: card "${card}" vs coach rule ${d.rule}`);
          }
        }
      }
      assert(disagreements.length === 0, `Card and coach give one reason for every weight today (problems: ${disagreements.slice(0, 4).join('; ') || 'none'})`);
    }
    const hold = examples.find((e) => e.id === 'low-day-hold')?.result;
    assert(
      hold?.weightKg === 100 && hold.reps?.join(',') === '12,12,12',
      'On a low-recovery day nothing goes up and reps are never cut: last time\'s weight and reps hold'
    );
  }

  console.log('\n--- 85. Coherence: one owner per rule, checked by behaviour ---');

  // 1. Safety gate (AGENTS.md rule 4): one classifier decides, and the coach's fixed reply follows it.
  const wrong = SAFETY_CASES.filter((c) => classifySafetySignal(c.text).level !== c.level).map(
    (c) => `"${c.text}" → ${classifySafetySignal(c.text).level} (want ${c.level})`
  );
  assert(wrong.length === 0, `Safety classifier reads all ${SAFETY_CASES.length} cases correctly (wrong: ${wrong.join('; ') || 'none'})`);

  const gateMismatch = SAFETY_CASES.filter((c) => Boolean(buildSafetyResponse(c.text)) !== needsSafetyReply(c.text)).map((c) => c.text);
  assert(gateMismatch.length === 0, `buildSafetyResponse fires exactly when the classifier says so (mismatch: ${gateMismatch.join('; ') || 'none'})`);

  const urgentReplies = SAFETY_CASES.filter((c) => c.level === 'urgent').every((c) =>
    (buildSafetyResponse(c.text) || '').startsWith('Stop training now')
  );
  assert(urgentReplies, 'Every urgent symptom gets the "Stop training now" reply');
  const foodReplies = [MEDICAL_BOUNDARY.eatingReply, MEDICAL_BOUNDARY.lowIntakeReply, MEDICAL_BOUNDARY.foodConditionReply, MEDICAL_BOUNDARY.foodCautionReply];
  assert(
    foodReplies.every((r) => /\bdoctor\b/.test(r) && !/\d\s*(?:g|kcal|calories|kg|%)\b/i.test(r)) &&
      [MEDICAL_BOUNDARY.eatingReply, MEDICAL_BOUNDARY.lowIntakeReply].every((r) => /eating disorder helpline/.test(r) && /emergency number/.test(r)) &&
      SAFETY_CASES.filter((c) => c.level === 'eating').every((c) => foodReplies.slice(0, 2).includes(buildSafetyResponse(c.text) as never)),
    'Eating and food-condition replies name a doctor, give no figure, and the eating ones say where to get help'
  );
  const patellarSig = classifySafetySignal('patellar tendon hurts');
  assert(
    patellarSig.level === 'pain' && patellarSig.bodyPart === 'knee' && !patellarSig.bodyParts.includes('elbow'),
    `Patellar tendon pain maps to knee, not elbow (got ${patellarSig.bodyPart}; parts=${patellarSig.bodyParts.join(',')})`
  );

  // 2. Privacy (public/privacy.html): the cloud prompt carries no own-words notes or memories, no
  //    name or age, and body composition / recovery vitals only when the question is about them.
  const workouts = generateSeedWorkouts();
  const lastIdx = workouts.length - 1;
  const notedWorkouts = workouts.map((w, i) =>
    i === lastIdx ? { ...w, exercises: w.exercises.map((e, j) => (j === 0 ? { ...e, athleteNotes: 'Stiff after my minor surgery last week' } : e)) } : w
  );
  const bio = generateSeedBiometrics().map((b, i, arr) =>
    i === arr.length - 1 ? { ...b, bodyFatPct: 23.4, waistCm: 91, recoveryScore: 41, strain: 12.3 } : b
  );
  const privateProfile = {
    ...SAMPLE_DEMO_PROFILE,
    name: 'Zebulon Quartermaine',
    email: 'zeb@example.com',
    age: 47,
    ageEntered: true,
    whoopConnected: true,
    wearableSource: 'whoop',
    athleteMemories: [
      { id: 'm1', category: 'injury', value: 'Left shoulder impingement diagnosed by my physio', createdAt: new Date().toISOString(), source: 'coach' },
    ],
  } as unknown as UserProfile;
  const promptInput = (message: string, profile: UserProfile = privateProfile) => ({
    profile,
    activeWorkout: createTodaysActiveWorkout(),
    workouts: notedWorkouts,
    biometrics: bio,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    readinessState: 'Normal' as const,
    weeklyVolume: calculateWeeklyMuscleVolume(notedWorkouts, SEED_EXERCISES) as Record<string, number>,
    userMessage: message,
  });
  const cloudGeneral = buildCoachSystemPrompt(promptInput('What is a good way to wind down in the evenings?') as any, { anonymizeForCloud: true });
  const leaks = [
    [/Zebulon|Quartermaine/, 'name'],
    [/zeb@example/, 'email'],
    [/age 47/, 'age'],
    [/minor surgery/, 'note wording'],
    [/diagnosed by my physio/, 'memory wording'],
    [/body fat 23\.4%/, 'body fat'],
    [/waist 91/i, 'waist'],
    [/Whoop telemetry/, 'recovery vitals'],
  ].filter(([re]) => (re as RegExp).test(cloudGeneral)).map(([, label]) => label);
  assert(leaks.length === 0, `Cloud prompt for a general question carries no private wording or unrelated health data (leaked: ${leaks.join(', ') || 'none'})`);
  assert(/\[injury\] about shoulder/.test(cloudGeneral), 'Cloud prompt still tells the model about the saved shoulder injury, as a category');
  const cloudComposition = buildCoachSystemPrompt(promptInput('How is my body fat trending?') as any, { anonymizeForCloud: true });
  assert(/body fat 23\.4%/.test(cloudComposition), 'Body composition reaches the cloud model when the question is about it');
  const local = buildCoachSystemPrompt(promptInput('What is a good way to wind down in the evenings?') as any);
  assert(/minor surgery/.test(local), 'The on-device prompt keeps the athlete’s own note wording (it never leaves the device)');

  // 3. Prompt budget: the server cuts system prompts at MAX_SYSTEM_CHARS; the client must fit first.
  const serverCap = Number(/MAX_SYSTEM_CHARS = (\d+)/.exec(fs.readFileSync(path.join(process.cwd(), 'api/coach/generate.ts'), 'utf8'))?.[1]);
  assert(serverCap === COACH_SYSTEM_PROMPT_MAX_CHARS, `Client prompt budget matches the server cap (${COACH_SYSTEM_PROMPT_MAX_CHARS} vs ${serverCap})`);
  const manyMemories = {
    ...privateProfile,
    athleteMemories: [
      ...(privateProfile.athleteMemories ?? []),
      ...Array.from({ length: 30 }, (_, i) => ({
        id: `p${i}`,
        category: 'preference',
        value: `I prefer to train early in the morning before work and like longer warm ups on cold days, note ${i}`,
        createdAt: new Date().toISOString(),
        source: 'coach',
      })),
    ],
  } as unknown as UserProfile;
  const longPrompt = buildCoachSystemPrompt(promptInput('Any tips for today?', manyMemories) as any, { anonymizeForCloud: true });
  assert(
    longPrompt.length <= COACH_SYSTEM_PROMPT_MAX_CHARS &&
      longPrompt.includes("Today's workout (not done yet)") &&
      longPrompt.includes('Weekly hard sets (done of target)') &&
      longPrompt.includes('[injury]'),
    `A prompt with 31 memories fits the budget (${longPrompt.length} chars) and keeps today's plan, weekly sets and the injury`
  );

  // 4. One owner per rule: every owned symbol is declared only by its canonical files, and retired
  //    duplicates are never declared again.
  const files = listSourceFiles();
  const ownershipProblems: string[] = [];
  for (const entry of CANONICAL_ARCHITECTURE_REGISTRY) {
    for (const sym of entry.ownedSymbols ?? []) {
      const declaring = filesDeclaring(sym, files);
      const outside = declaring.filter((f) => !entry.canonicalFiles.includes(f));
      if (declaring.length === 0) ownershipProblems.push(`${sym} is not declared by ${entry.canonicalFiles.join(', ')}`);
      if (outside.length > 0) ownershipProblems.push(`${sym} also declared in ${outside.join(', ')}`);
    }
    for (const pattern of entry.forbiddenPatterns ?? []) {
      const re = new RegExp(pattern);
      const copies = files.filter((f) => !entry.canonicalFiles.includes(f) && f !== 'src/engine/governance.ts' && f !== 'src/engine/governanceBackground.ts' && re.test(fs.readFileSync(path.join(process.cwd(), f), 'utf8')));
      if (copies.length > 0) ownershipProblems.push(`inline copy of ${entry.id} rule /${pattern}/ in ${copies.join(', ')}`);
    }
    for (const sym of entry.retiredSymbols ?? []) {
      const declaring = filesDeclaring(sym, files);
      if (declaring.length > 0) ownershipProblems.push(`retired ${sym} declared again in ${declaring.join(', ')}`);
    }
  }
  assert(ownershipProblems.length === 0, `Every registered rule has exactly one owner (problems: ${ownershipProblems.join('; ') || 'none'})`);

  // 5. Nothing unregistered is written twice, left unused, or saved without a reader (scripts/auditDuplicates.mjs).
  const dupAudit = spawnSync(process.execPath, ['scripts/auditDuplicates.mjs'], { encoding: 'utf8' });
  assert(dupAudit.status === 0, `No rule written twice, no unused exports, no solo profile fields (${(dupAudit.stdout || dupAudit.stderr).trim().split('\n').slice(-6).join(' | ')})`);

  // 5a. Gold use cases (H1-20): everything an athlete can change is in a use case, or listed with why it can't be
  // checked on a computer, and the design system shows the same list scripts/qaGold.mjs checks.
  {
    const gold = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'docs/quality/gold-standard.json'), 'utf8')) as {
      useCases: { id: string; standards: { id: string; good: string; covers: string[]; picture: string | null }[] }[];
      notChecked: { what: string; covers: string[]; why: string }[];
    };
    const standards = gold.useCases.flatMap((u) => u.standards);
    const covered = new Set([...standards.flatMap((s) => s.covers), ...gold.notChecked.flatMap((n) => n.covers)]);
    const changes = [...ACTIONS.map((a) => a.id as string), ...Object.keys(SCREEN_ACTIONS)].filter((id) => id !== 'mark_all_sets_done'); // Local Test Lab only
    const missing = changes.filter((id) => !covered.has(id));
    const unknown = [...covered].filter((id) => !changes.includes(id));
    assert(missing.length === 0 && unknown.length === 0, `Every change an athlete can make is in a gold use case (missing: ${missing.join(', ') || 'none'}; not a change: ${unknown.join(', ') || 'none'})`);
    const declared = [...fs.readFileSync(path.join(process.cwd(), 'scripts/qaGold.mjs'), 'utf8').matchAll(/\{ good: '((?:[^'\\]|\\.)+)'/g)].map((m) => m[1].replace(/\\'/g, "'"));
    const stale = declared.filter((good) => !standards.some((s) => s.good === good));
    assert(declared.length === standards.length && stale.length === 0, `The design system shows every gold use case (run npm run qa:gold after changing one; not shown: ${stale.slice(0, 3).join(' | ') || 'none'})`);
    const noPicture = standards.filter((s) => !s.picture || !fs.existsSync(path.join(process.cwd(), s.picture))).map((s) => s.id);
    assert(noPicture.length === 0, `Every gold use case has its picture (missing: ${noPicture.join(', ') || 'none'})`);
  }
  // 5b. Coach routing: every intent is declared once in COACH_INTENTS, labelled phrases reach the right
  // one, and two intents only match the same phrase when COACH_INTENT_OVERLAPS says which wins and why.
  const misrouted = COACH_INTENT_CORPUS.filter((c) => firstCoachIntent(c.msg) !== c.intent).map((c) => `"${c.msg}" → ${firstCoachIntent(c.msg) ?? 'nothing'} (want ${c.intent})`);
  assert(misrouted.length === 0, `Coach intent corpus routes every phrase to its labelled intent (wrong: ${misrouted.join('; ') || 'none'})`);
  const order = COACH_INTENTS.map((i) => i.id);
  assert(new Set(order).size === order.length, 'Every coach intent is declared once');
  const declared = new Set(COACH_INTENT_OVERLAPS.map((o) => `${o.first}>${o.then}`));
  const badOverlapOrder = COACH_INTENT_OVERLAPS.filter((o) => order.indexOf(o.first) < 0 || order.indexOf(o.first) > order.indexOf(o.then)).map((o) => `${o.first}>${o.then}`);
  assert(badOverlapOrder.length === 0, `Every declared intent overlap matches router order (wrong: ${badOverlapOrder.join(', ') || 'none'})`);
  // science and thanks are guards that run before everything else, so they may share a phrase with any intent.
  const GUARDS = new Set(['science', 'thanks']);
  const undeclaredOverlaps = new Set<string>();
  for (const c of COACH_INTENT_CORPUS) {
    const hits = coachIntentsIn(c.msg).filter((id) => !GUARDS.has(id));
    for (let a = 0; a < hits.length; a++) for (let b = a + 1; b < hits.length; b++) if (!declared.has(`${hits[a]}>${hits[b]}`)) undeclaredOverlaps.add(`"${c.msg}": ${hits[a]} + ${hits[b]}`);
  }
  assert(undeclaredOverlaps.size === 0, `No two coach intents claim one phrase without a declared overlap (undeclared: ${[...undeclaredOverlaps].join('; ') || 'none'})`);
  const routerSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/coachAnswers.ts'), 'utf8');
  const routerBody = routerSrc.slice(routerSrc.indexOf('export function answerEverydayQuestion'), routerSrc.indexOf('\n}\n', routerSrc.indexOf('export function answerEverydayQuestion')));
  const actionRouterSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/aiAssistantService.ts'), 'utf8');
  const routedIds = new Set([
    ...[...routerBody.matchAll(/is\('(\w+)'\)/g)].map((m) => m[1]),
    ...[...actionRouterSrc.matchAll(/(?:coachIntentMatches|asks)\('(\w+)'/g)].map((m) => m[1]),
  ]);
  const unrouted = order.filter((id) => !routedIds.has(id));
  assert(unrouted.length === 0, `Every declared coach intent is used by a coach router (unused: ${unrouted.join(', ') || 'none'})`);
  // The router's four stages, by behaviour: safety, then a request, then a declared question, then the model.
  // Every question in the corpus reaches the question stage with its labelled intent and changes nothing.
  {
    const stageProblems: string[] = [];
    for (const c of COACH_INTENT_CORPUS) {
      const r = coachRouteStage(c.msg);
      if (r.intent !== c.intent || (r.stage !== 'question' && r.stage !== 'action')) stageProblems.push(`"${c.msg}" → ${r.stage}${r.intent ? `:${r.intent}` : ''}`);
    }
    for (const [msg, want] of [
      ['my chest hurts and my left arm is numb', 'safety'],
      ['my knee hurts when i squat', 'safety'],
      ['swap bench press for dumbbell press', 'action'],
      ['log 80 kg for 8 on squat', 'action'],
      ['remember i train at 6am', 'action'],
      ['how do i keep my lower back neutral when i get tired?', 'model'],
    ] as const) {
      const r = coachRouteStage(msg);
      if (r.stage !== want) stageProblems.push(`"${msg}" → ${r.stage} (want ${want})`);
    }
    const questionsChanged: string[] = [];
    const corpusState = { profile: SAMPLE_DEMO_PROFILE, workouts: generateSeedWorkouts(), biometrics: generateSeedBiometrics(), activeWorkout: createTodaysActiveWorkout() };
    for (const c of COACH_INTENT_CORPUS.filter((x) => coachRouteStage(x.msg).stage === 'question')) {
      const r = await processAssistantMessage({ ...corpusState, userMessage: c.msg, exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 82, readinessState: 'Normal', weeklyVolume: {} });
      if (r.actionTaken || r.message.pendingConfirmation || r.updatedProfile || r.updatedWorkout) questionsChanged.push(`"${c.msg}" ran ${r.actionTaken?.toolName ?? r.message.pendingConfirmation?.tool_name ?? 'an update'}`);
    }
    assert(
      stageProblems.length === 0 && questionsChanged.length === 0,
      `The coach router runs safety → request → declared question → model, and no question changes data (stage: ${stageProblems.slice(0, 4).join('; ') || 'none'}; changed: ${questionsChanged.slice(0, 4).join('; ') || 'none'})`
    );
  }

  // 5c. One graph: handed the app's graph, the coach builds no other (screens and coach read one set of facts).
  {
    const ogWorkouts = generateSeedWorkouts();
    const ogBio = generateSeedBiometrics();
    const ogVolume = calculateWeeklyMuscleVolume(ogWorkouts, SEED_EXERCISES) as Record<string, number>;
    const appGraph = buildAthleteKnowledgeGraph(ogWorkouts, ogBio, SEED_EXERCISES, SAMPLE_DEMO_PROFILE, ogVolume);
    const before = getKnowledgeGraphCacheStats();
    const g = globalThis as unknown as { window?: unknown };
    const prevWindow = g.window;
    g.window = undefined;
    const asked: string[] = [];
    try {
      for (const q of ['what are my goals?', 'is losing 4 kg in 8 weeks realistic?', 'how am i doing', 'what should i focus on']) {
        const r = await processAssistantMessage({
          userMessage: q,
          knowledgeGraph: appGraph,
          profile: SAMPLE_DEMO_PROFILE,
          activeWorkout: createTodaysActiveWorkout(),
          workouts: ogWorkouts,
          biometrics: ogBio,
          exerciseCatalog: SEED_EXERCISES,
          bodyweightEmaKg: 82,
          readinessState: 'Normal',
          weeklyVolume: ogVolume,
        });
        asked.push(r.message.text.slice(0, 30));
      }
    } finally {
      g.window = prevWindow;
    }
    const after = getKnowledgeGraphCacheStats();
    const builds = after.athleteMisses + after.athleteHits - (before.athleteMisses + before.athleteHits);
    assert(builds === 0, `Given the app's graph, the coach answers ${asked.length} questions without building another (extra builds: ${builds})`);
  }

  // 5c-iii-b. Every suggestion is two short lines (ds-suggestion): the change as an instruction, then why in one
  // sentence that names every further change, with no vague words, on every use case.
  {
    const problems: string[] = [];
    const gapChange = { kind: 'prioritize_first' as const, targetExerciseId: 'ex-rdl', targetExerciseName: 'Barbell Romanian Deadlift', humanSummary: '' };
    const example = `${changeHeadline(gapChange)} / ${changeReason([gapChange], 'balance your strength profile')}`;
    if (example !== 'Start with Romanian deadlift / Train it first to balance your strength profile.') problems.push(`example reads "${example}"`);
    const pull = changeReason([{ ...gapChange, targetExerciseId: 'ex-lat-pulldown', targetExerciseName: 'Lat Pulldown' }, { kind: 'adjust_sets', targetExerciseId: 'ex-lat-pulldown', targetExerciseName: 'Lat Pulldown', setDelta: 1, humanSummary: '' }], 'even out pulling and pressing');
    if (!/with one more set/.test(pull)) problems.push(`a second change is left off line 2: "${pull}"`);
    for (const id of ['mid-plan-normal', 'returning-cycle-2', 'amber-shield', 'strength-imbalances-female', 'home-gym', 'travel-bodyweight', 'imperial-lb'] as const) {
      const st = buildScenarioState(id);
      const list = detectCoachInterventions({ profile: st.profile, workouts: st.workouts, biometrics: st.biometrics, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, readinessState: 'Normal', weeklyVolume: {}, activities: st.activities ?? [], includeDismissed: true });
      for (const s of list) {
        if (!s.headline || s.headline.length > SUGGESTION_HEADLINE_MAX_CHARS || /[.!?]$/.test(s.headline)) problems.push(`${id}: line 1 "${s.headline}"`);
        if (!s.reason || s.reason.length > SUGGESTION_REASON_MAX_CHARS || (s.reason.match(/[.!?](\s|$)/g) ?? []).length > 2) problems.push(`${id}: line 2 "${s.reason}"`);
        const vague = vagueTermIn(`${s.headline} ${s.reason}`);
        if (vague) problems.push(`${id}: "${vague}"`);
      }
    }
    assert(problems.length === 0, `Every suggestion is two short lines: the change, then why (${problems.join('; ') || 'all pass'})`);
  }

  // 5c-iii-a. One goal verdict: the Progress goal takeaway for the chosen goal leads with the plan's verdict and
  // first line (the Program goal card's words), and its sign dots follow the plan's signs, on each use case.
  {
    const problems: string[] = [];
    for (const id of ['mid-plan-normal', 'returning-cycle-2', 'amber-shield', 'strength-imbalances-female'] as const) {
      const st = buildScenarioState(id);
      const graph = buildAthleteKnowledgeGraph(st.workouts, st.biometrics, st.exercises, st.profile, {}, st.activities ?? []);
      const story = graph.planGoalStory;
      const fmt = (kg: number) => `${kg} kg`;
      const cards = buildGoalCardSummaries(graph.goals, buildGoalRings(graph.goals, fmt), fmt, story);
      const chosen = cards.find((c) => c.goalId === CHOSEN_GOAL_ID);
      if (!chosen) continue;
      const lead = `${story.verdictLabel}. ${story.lines[0]}`;
      if (chosen.fallback.split('\n')[0] !== lead) problems.push(`${id}: "${chosen.fallback.split('\n')[0]}" ≠ "${lead}"`);
      const later = story.signs.filter((s) => s.state === 'later').map((s) => s.label);
      if (chosen.signStatuses?.some((s) => later.includes(s.label as 'Strength') && s.state !== 'unknown')) problems.push(`${id}: a sign the plan judges later shows as judged`);
    }
    assert(problems.length === 0, `The Progress goal takeaway says the Program goal card's verdict (${problems.join('; ')})`);
  }

  // 5c-iii-0. The athlete follows a program (CONTROLLED_VOCABULARY.programTerm): no string the app shows calls it a plan.
  // Read from the code's string literals and screen text, so a reply no scripted question reaches is covered too. Left out:
  // food (a meal plan is one), onboarding (the athlete's own file, and the user's copy), internal docs, and matchers of what athletes type.
  {
    const skip = /nutrition|foodRequests|onboarding|governance|scienceRegistry|coachIntents|localTest|designSystem|^api\//i;
    const said: string[] = [];
    for (const f of listSourceFiles().filter((x) => !skip.test(x))) {
      const source = ts.createSourceFile(f, fs.readFileSync(path.join(process.cwd(), f), 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const visit = (node: ts.Node) => {
        if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node) || ts.isJsxText(node)) {
          const plan = planForProgramIn(node.text);
          // Lower-case phrases in lists are what athletes type ("restart my plan"), and the vocabulary names the word to avoid.
          if (plan && !/^[a-z0-9 '-]+$/.test(node.text)) said.push(`${f}: "${node.text.replace(/\s+/g, ' ').trim().slice(0, 70)}"`);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    assert(said.length === 0, `The app says program, never plan, for what the athlete follows (${said.length} left: ${said.slice(0, 12).join(' | ') || 'none'})`);
  }

  // 5c-iii-00. The showcase athlete (store and website pictures) is believable: six months of plate-loadable weights, every
  // main lift up at a rate people reach, and the app's own checks call the program on track.
  {
    const st = buildScenarioState('showcase-strength');
    const problems: string[] = [];
    const weeks = (Date.now() - new Date(`${st.workouts[0].date}T12:00:00`).getTime()) / (7 * 86400000);
    const maxes = new Map<string, number[]>();
    for (const w of st.workouts) {
      for (const ex of w.exercises) {
        const e1rm = bestSessionE1rmKg(ex, 79);
        if (e1rm > 0) maxes.set(ex.name, [...(maxes.get(ex.name) ?? []), e1rm]);
        const step = ex.equipment === 'dumbbell' ? 1 : 2.5;
        if (ex.sets.some((s) => Math.abs((s.actualWeightKg ?? 0) / step - Math.round((s.actualWeightKg ?? 0) / step)) > 1e-6)) problems.push(`${ex.name} on ${w.date}: not a weight a gym has`);
      }
    }
    for (const [name, m] of maxes) {
      const up = m[m.length - 1] / m[0] - 1;
      // New lifters add about 1–2% a week (GOAL_EXPECTATIONS), so 2% a week is the ceiling.
      if (up < 0.1 || up > weeks * 0.02) problems.push(`${name}: up ${Math.round(up * 100)}% in ${Math.round(weeks)} weeks`);
    }
    const story = buildAthleteKnowledgeGraph(st.workouts, st.biometrics, st.exercises, st.profile, {}, []).planGoalStory;
    if (story.verdict !== 'on_track') problems.push(`verdict ${story.verdict}`);
    assert(problems.length === 0, `The showcase athlete's six months are realistic and on track (problems: ${problems.slice(0, 5).join(' | ') || 'none'})`);
  }

  // 5c-iii. Derived sentences are graph attributes: the plan's verdict (the Program page's lead) is the
  // graph's planGoalStory, and the coach's answer and its context say the same thing, on each use case.
  {
    const problems: string[] = [];
    for (const id of ['mid-plan-normal', 'returning-cycle-2', 'imperial-lb', 'amber-shield'] as const) {
      const st = buildScenarioState(id);
      const graph = buildAthleteKnowledgeGraph(st.workouts, st.biometrics, st.exercises, st.profile, {}, st.activities ?? []);
      const story = graph.planGoalStory;
      const g = globalThis as unknown as { window?: unknown };
      const prevWindow = g.window;
      g.window = undefined;
      let answer = '';
      try {
        answer = (await processAssistantMessage({ userMessage: 'is my plan working?', knowledgeGraph: graph, profile: st.profile, activeWorkout: st.activeWorkout, workouts: st.workouts, biometrics: st.biometrics, activities: st.activities, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, readinessState: 'Normal', weeklyVolume: {} })).message.text;
      } finally {
        g.window = prevWindow;
      }
      const envelope = buildContextEnvelope({ profile: st.profile, activeWorkout: st.activeWorkout, workouts: st.workouts, biometrics: st.biometrics, activities: st.activities, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, readinessState: 'Normal', knowledgeGraph: graph } as Parameters<typeof buildContextEnvelope>[0]);
      const verdict = JSON.stringify(envelope).includes(`${story.verdictLabel}. ${story.lines[1]}`.replace(/"/g, '\\"'));
      const opening = { on_track: 'Yes—', partly: 'Partly—', off_track: 'Not yet—', too_early: 'Too early to say' }[story.verdict];
      if (!story.answer.verdict.startsWith(opening) || !answer.startsWith(`${story.answer.verdict}\n`)) problems.push(`${id}: coach "${answer.slice(0, 60)}" vs graph "${story.goalName}: ${story.verdictLabel}"`);
      if (resolveActivePlan(st.profile).followsBlock && !verdict) problems.push(`${id}: context lacks the graph's verdict`);
    }
    assert(problems.length === 0, `The plan's verdict is one graph value, said the same by the Program page, the coach and its context (problems: ${problems.join(' | ') || 'none'})`);
  }

  // 5c-iv. Steps and WHOOP are graph attributes: with two syncs on one day, the Progress chart and
  // average, the Workout tab's count, the coach's answer and opening, and the model's fact all give the
  // day's highest count once; the WHOOP opening is the graph's sentence and the recovery answer its strain.
  {
    const day = (n: number) => localDateString(new Date(Date.now() - n * 86400000));
    const blank = { bodyweightKg: 0, hrvRmssd: 0, restingHr: 0, sleepHours: 0, activeZoneMinutes: 0 };
    const bio = [
      { ...blank, date: day(2), steps: 6000 },
      { ...blank, date: day(1), steps: 8000 },
      { ...blank, date: day(0), steps: 9000, recoveryScore: 72, strain: 11.4, hrvRmssd: 60, sleepHours: 7.2 },
      { ...blank, date: day(0), steps: 4000 },
    ];
    const profile = { ...SAMPLE_DEMO_PROFILE, whoopConnected: true };
    const graph = buildAthleteKnowledgeGraph([], bio, SEED_EXERCISES, profile, {}, []);
    const steps = graph.stepsSummary;
    const chart = buildStepsChart(bio);
    const base = { profile, activeWorkout: createTodaysActiveWorkout(), workouts: [], biometrics: bio, exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 80, readinessState: 'Normal' as const, knowledgeGraph: graph };
    const g = globalThis as unknown as { window?: unknown };
    const prevWindow = g.window;
    g.window = undefined;
    let stepsReply = '';
    let strainReply = '';
    try {
      stepsReply = (await processAssistantMessage({ ...base, userMessage: 'How are my steps trending?' })).message.text;
      strainReply = (await processAssistantMessage({ ...base, userMessage: 'what is my strain' })).message.text;
    } finally {
      g.window = prevWindow;
    }
    const stepsOpening = buildCoachOpening({ ...base, place: { tab: 'analytics', detail: 'steps' } }).line;
    const whoopOpening = buildCoachOpening({ ...base, place: { tab: 'analytics', detail: 'whoop' } }).line;
    const prompt = buildCoachSystemPrompt({ ...base, userMessage: 'how are my steps', place: { tab: 'analytics', detail: 'steps' } });
    const problems: string[] = [];
    if (steps.todaySteps !== 9000 || stepsOnDate(bio) !== 9000) problems.push(`today ${steps.todaySteps} / Workout tab ${stepsOnDate(bio)}, expected 9000`);
    if (steps.avg7d !== 7667 || averageRecentSteps(bio, 7) !== steps.avg7d) problems.push(`7-day average graph ${steps.avg7d} / Progress ${averageRecentSteps(bio, 7)}, expected 7667`);
    if (chart.points.length !== 3 || chart.points[2].value !== 9000 || !chart.summary.includes('7,667')) problems.push(`chart ${JSON.stringify(chart.points)} ${chart.summary}`);
    if (!stepsReply.includes(steps.progressText)) problems.push(`coach "${stepsReply.slice(0, 90)}" is not the graph's "${steps.progressText.slice(0, 60)}"`);
    if (!stepsOpening.includes('7,667') || !stepsOpening.includes('9,000')) problems.push(`opening "${stepsOpening.slice(0, 90)}"`);
    if (!prompt.includes(`Steps: ${steps.summary}`)) problems.push('model fact is not the graph summary');
    if (!whoopOpening.includes(graph.whoopSummary.coachingText) || !/Recovery 72%/.test(whoopOpening)) problems.push(`whoop opening "${whoopOpening.slice(0, 90)}"`);
    if (!/strain is 11\.4/.test(strainReply)) problems.push(`strain reply "${strainReply.slice(0, 90)}"`);
    assert(problems.length === 0, `Steps and WHOOP are one graph value each, said the same by Progress, the Workout tab, the coach and the model (problems: ${problems.join(' | ') || 'none'})`);
  }

  // 5c-v. Active days and joints: the model's "active days" fact counts days by the streak's rule
  // (activeDayDates), so a 10-minute walk is logged but not an active day, as in the streak and plan
  // answers; the offline joint answer reads the graph's joints without reordering the shared graph.
  {
    const day = (n: number) => localDateString(new Date(Date.now() - n * 86400000));
    const acts = [
      { id: 'a1', date: day(1), startedAt: `${day(1)}T08:00:00Z`, minutes: 30, type: 'cycle' as const, source: 'manual' as const },
      { id: 'a2', date: day(2), startedAt: `${day(2)}T08:00:00Z`, minutes: 10, type: 'walk' as const, source: 'manual' as const },
    ];
    const st = buildScenarioState('mid-plan-normal');
    const graph = buildAthleteKnowledgeGraph(st.workouts, st.biometrics, st.exercises, st.profile, {}, acts);
    const base = { profile: st.profile, activeWorkout: st.activeWorkout, workouts: st.workouts, biometrics: st.biometrics, activities: acts, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, readinessState: 'Normal' as const, knowledgeGraph: graph };
    const prompt = buildCoachSystemPrompt({ ...base, userMessage: 'how many steps and active days this week', place: { tab: 'analytics', detail: 'steps' } });
    const jointOrder = graph.joints.map((j) => j.joint).join();
    const g = globalThis as unknown as { window?: unknown };
    const prevWindow = g.window;
    g.window = undefined;
    try {
      await processAssistantMessage({ ...base, userMessage: 'how loaded are my joints' });
    } finally {
      g.window = prevWindow;
    }
    const problems: string[] = [];
    if (graph.activitySummary.activeDaysLast7d !== 1 || graph.activitySummary.activitiesLast7d !== 2) problems.push(`graph ${JSON.stringify(graph.activitySummary)}`);
    if (!prompt.includes('Active days (7d): 1 (2 sessions logged')) problems.push('model fact counts a 10-minute walk as an active day');
    if (graph.joints.map((j) => j.joint).join() !== jointOrder) problems.push('the joint answer reordered the shared graph');
    assert(problems.length === 0, `Active days follow the streak's rule in the graph and the model's facts; the joint answer leaves the graph as it is (problems: ${problems.join(' | ') || 'none'})`);
  }

  // 5c-vi. Nothing goes to Google's Gemini before the athlete allows it (App Store 5.1.2(i)): with the
  // cloud model configured, an open question makes no model call and still gets an answer; once allowed
  // it does. The choice survives a backup round trip.
  {
    const { setCloudCoachConsent, resetFlashLiteState } = await import('../../services/geminiFlashLite');
    const g = globalThis as unknown as { window?: unknown; fetch: typeof fetch };
    const prevWindow = g.window;
    const prevFetch = g.fetch;
    let modelCalls = 0;
    const json = (body: unknown) => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => body }) as unknown as Response;
    g.window = globalThis;
    g.fetch = (async (url: string, init?: RequestInit) => {
      if (!init || init.method === 'GET') return json({ configured: true });
      if (String(url).includes('/api/coach/generate')) modelCalls += 1;
      return json({ text: 'Brace before each rep and keep the movement slow and controlled.' });
    }) as typeof fetch;
    const st = buildScenarioState('mid-plan-normal');
    const ask = () => processAssistantMessage({ userMessage: 'Any tips for gripping the bar on heavy sets?', profile: st.profile, activeWorkout: st.activeWorkout, workouts: st.workouts, biometrics: st.biometrics, activities: st.activities, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, readinessState: 'Normal', weeklyVolume: {} });
    let withoutConsent = '';
    let callsWithout = -1;
    let callsWith = -1;
    try {
      setCloudCoachConsent(false);
      resetFlashLiteState();
      withoutConsent = (await ask()).message.text;
      callsWithout = modelCalls;
      setCloudCoachConsent(true);
      resetFlashLiteState();
      await ask();
      callsWith = modelCalls - callsWithout;
    } finally {
      setCloudCoachConsent(true);
      resetFlashLiteState();
      g.fetch = prevFetch;
      g.window = prevWindow;
    }
    const before = loadProfile();
    saveProfile({ ...before, coachCloudConsent: 'declined' });
    const restored = importUserDataJSON(exportAllUserDataJSON()).profile.coachCloudConsent;
    saveProfile(before);
    assert(
      callsWithout === 0 && withoutConsent.trim().length > 0 && callsWith > 0 && restored === 'declined',
      `Nothing goes to Google's Gemini until the athlete allows it, and the choice survives a backup (calls without ${callsWithout}, with ${callsWith}, restored ${restored})`
    );
  }

  // 5c-ii. Offline answers read the graph: the coach's body answer gives the Progress figures, a scale's
  // own lean-mass reading included, and an older single-side arm reading counts as the right bicep.
  {
    const day = (n: number) => localDateString(new Date(Date.now() - n * 86400000));
    const bodyLogs = [
      { date: day(20), bodyweightKg: 84, bodyFatPct: 20, fatFreeMassKg: 65.1, armCm: 37 },
      { date: day(1), bodyweightKg: 83, bodyFatPct: 18, fatFreeMassKg: 66.4, armCm: 37.6 },
    ] as unknown as import('../types').BiometricLog[];
    const ask = async (q: string) =>
      (await processAssistantMessage({ userMessage: q, profile: SAMPLE_DEMO_PROFILE, workouts: [], biometrics: bodyLogs, activeWorkout: createTodaysActiveWorkout(), exerciseCatalog: SEED_EXERCISES, bodyweightEmaKg: 83, readinessState: 'Normal', weeklyVolume: {} })).message.text;
    const lean = await ask("what's my lean mass");
    const arm = await ask('what is my right bicep measurement');
    assert(
      lean.includes(formatPreciseWeight(66.4, 'kg')) && /37\.6 cm/.test(arm),
      `The coach's body answers read the graph: scale lean mass 66.4 kg and the older arm reading (lean: ${lean.slice(0, 120)} | arm: ${arm.slice(0, 80)})`
    );
  }

  // 5c-iv. Workout structure: primary (compound) lifts come before secondary lifts in every built-in plan workout,
  // every generated session, and after adding, swapping, moving or a coach suggestion (exerciseOrder.ts).
  {
    const { followsPrimaryFirst, isPrimaryLift, allowedMoveIndex } = await import('../exerciseOrder');
    const { getPlanById } = await import('../trainingPlans');
    const { generatePlanWorkout } = await import('../muscleBuildingProgram');
    const { generateSmartWorkoutSession } = await import('../../services/workoutGenerator');
    const { addExerciseToWorkout, moveExerciseInWorkout } = await import('../../services/sessionPreparation');
    const { applyProgramOverridesToPlan } = await import('../programOverrides');
    const { SEED_EXERCISES: CAT } = await import('../../services/seedData');
    const broken: string[] = [];
    for (const id of ['starter_6wk', 'starter_4day', 'muscle_building_6wk'] as const) {
      for (const goal of ['Lean Bulk', 'Cut / Recomp', 'Maingain'] as const) {
        const plan = getPlanById(id, goal);
        for (const tmpl of plan.templates) {
          if (!followsPrimaryFirst(tmpl.exercises)) broken.push(`${id}/${goal} template ${tmpl.workoutNumber}`);
          const w = generatePlanWorkout(plan, tmpl.workoutNumber);
          if (!followsPrimaryFirst(w.exercises)) broken.push(`${id}/${goal} workout ${tmpl.workoutNumber}`);
        }
      }
    }
    for (const day of ['Push', 'Pull', 'Legs', 'Upper', 'Lower', 'Full Body'] as const) {
      const w = generateSmartWorkoutSession(day as never, [], CAT);
      if (!followsPrimaryFirst(w.exercises, CAT)) broken.push(`generated ${day}`);
    }
    // The 6-week plan's Shoulders and Arms day was written with the lateral raise first: it now follows the rule,
    // with its supersets kept together under fresh letters.
    const mb = getPlanById('muscle_building_6wk');
    const armsDay = mb.templates.find((t) => t.exercises.some((e) => /lateral raise/i.test(e.name)) && t.exercises.some((e) => /curl/i.test(e.name)));
    const codes = armsDay?.exercises.map((e) => e.order).join(' ') ?? '';
    assert(Boolean(armsDay) && /^A B C D E F1 F2$/.test(codes), `The arms day keeps its superset after reordering (codes: ${codes})`);

    // Adding, moving and suggesting keep the rule.
    const plan = getPlanById('starter_6wk');
    const w = generatePlanWorkout(plan, 1);
    const curlDef = CAT.find((d) => d.id === 'ex-bicep-curl')!;
    const squatDef = CAT.find((d) => d.id === 'ex-back-squat') ?? CAT.find((d) => !d.isIsolation && !d.isTimed && d.primaryMuscle !== 'Core' && !w.exercises.some((e) => e.exerciseId === d.id))!;
    const asSession = (d: typeof curlDef, id: string) => ({ ...w.exercises[0], id, exerciseId: d.id, name: d.name, isIsolation: d.isIsolation, orderCode: undefined });
    const withCurl = addExerciseToWorkout(w, asSession(curlDef, 'added-curl'));
    const withBoth = addExerciseToWorkout(withCurl, asSession(squatDef, 'added-main'));
    if (!followsPrimaryFirst(withBoth.exercises)) broken.push('add a main lift after a curl');
    const curlIdx = withBoth.exercises.findIndex((e) => e.id === 'added-curl');
    const movedFirst = moveExerciseInWorkout(withBoth, 'added-curl', 0);
    if (!followsPrimaryFirst(movedFirst.exercises)) broken.push('move a curl to the top');
    const lastMainIdx = withBoth.exercises.map((e) => isPrimaryLift(e)).lastIndexOf(true);
    if (allowedMoveIndex(withBoth.exercises, curlIdx, 0) < lastMainIdx) broken.push('a curl may move ahead of a main lift');
    const promoted = applyProgramOverridesToPlan(plan, [
      { id: 'o1', planId: plan.id, kind: 'prioritize_first', targetExerciseId: plan.templates[0].exercises.find((e) => !isPrimaryLift(e))?.exerciseId, createdAt: new Date().toISOString() } as never,
    ]);
    if (promoted.templates.some((t) => !followsPrimaryFirst(t.exercises))) broken.push('a "do it first" suggestion for a smaller lift');
    assert(broken.length === 0, `Primary lifts come first everywhere (broken: ${broken.join(', ') || 'none'})`);
  }

  // 5c-ii. One name per exercise: no catalog entry is a shorthand or second copy of another, saved history moves
  // onto the full name (storage v12 and backup import), and a sheet import never adds a copy of a catalog lift.
  {
    const { EXERCISE_ID_MERGES, expandExerciseAbbreviations, SEED_EXERCISES: CAT } = await import('../../services/seedData');
    const { runStorageMigrations, loadWorkouts, loadExercises } = await import('../../services/storage');
    const keyOf = (e: { name: string; equipment: string }) => `${e.equipment}|${expandExerciseAbbreviations(e.name)}`;
    const seenNames = new Map<string, string>();
    const clashes: string[] = [];
    for (const e of CAT) {
      for (const n of [e.name, ...(e.aliases ?? [])]) {
        const k = keyOf({ name: n, equipment: e.equipment });
        const other = seenNames.get(k);
        if (other && other !== e.id) clashes.push(`${n} (${e.id} / ${other})`);
        seenNames.set(k, e.id);
      }
    }
    const shorthand = CAT.filter((e) => /\b(DB|BB|KB|OHP|RDL)\b|\([A-Z]{2,}\)/.test(e.name)).map((e) => e.name);
    const retiredInCatalog = Object.keys(EXERCISE_ID_MERGES).filter((id) => CAT.some((e) => e.id === id));
    assert(
      clashes.length === 0 && shorthand.length === 0 && retiredInCatalog.length === 0,
      `Every catalog exercise has one full name (shared names: ${clashes.join(', ') || 'none'}; shorthand: ${shorthand.join(', ') || 'none'}; retired ids still listed: ${retiredInCatalog.join(', ') || 'none'})`
    );

    // Saved history from before v12: a sheet's copy, a retired duplicate, a shorthand catalog name and a custom
    // "DB Press" all move onto the catalog exercise; sets and the stored progression move with them.
    const before = {
      workouts: localStorage.getItem('treise_workouts_v3'),
      active: localStorage.getItem('treise_active_workout_v3'),
      exercises: localStorage.getItem('treise_exercises_v3'),
      profile: localStorage.getItem('treise_profile_v3'),
      version: localStorage.getItem('treise_schema_version'),
    };
    const set = (kg: number) => [{ id: `s${kg}`, setNumber: 1, targetWeightKg: kg, actualWeightKg: kg, targetReps: 8, actualReps: 8, completed: true }];
    const legacy = {
      id: 'w-v12',
      date: '2026-11-01',
      name: 'Upper',
      completed: true,
      exercises: [
        { id: 'a', exerciseId: 'ex-incline-bb-bench', name: 'Incline BB Bench Press', pillar: 'Horizontal Push', equipment: 'barbell', sets: set(60) },
        { id: 'b', exerciseId: 'ex-incline-db-curl', name: 'Incline dumbbell biceps curl', pillar: 'Horizontal Pull', equipment: 'dumbbell', sets: set(12) },
        { id: 'c', exerciseId: 'ex-rdl', name: 'Romanian Deadlift (RDL)', pillar: 'Hinge', equipment: 'barbell', sets: set(100) },
        { id: 'd', exerciseId: 'ex-custom-db-press', name: 'DB Press', pillar: 'Horizontal Push', equipment: 'dumbbell', sets: set(30) },
      ],
    };
    localStorage.setItem('treise_workouts_v3', JSON.stringify([legacy]));
    localStorage.setItem('treise_exercises_v3', JSON.stringify([...CAT, { ...CAT[0], id: 'ex-custom-db-press', name: 'DB Press', equipment: 'dumbbell' }, { ...CAT[0], id: 'ex-incline-bb-bench', name: 'Incline BB Bench Press', equipment: 'barbell' }]));
    const savedProfile = loadProfile();
    saveProfile({ ...savedProfile, exerciseProgressionStates: { 'ex-incline-db-curl': { lastWeightKg: 12 } } } as unknown as typeof savedProfile);
    localStorage.setItem('treise_schema_version', '11');
    runStorageMigrations();
    runStorageMigrations();
    const moved = loadWorkouts().find((w) => w.id === 'w-v12')!;
    const rows = moved.exercises.map((e) => `${e.exerciseId}|${e.name}|${e.sets[0].actualWeightKg}`);
    const states = (loadProfile() as unknown as { exerciseProgressionStates?: Record<string, unknown> }).exerciseProgressionStates ?? {};
    const catalogIds = loadExercises().map((e) => e.id);
    // The same history restored from a pre-v12 backup lands the same way.
    const backup = JSON.parse(exportAllUserDataJSON());
    backup.schemaVersion = 11;
    backup.workouts = [legacy];
    const restoredRows = importUserDataJSON(JSON.stringify(backup)).workouts.find((w) => w.id === 'w-v12')!.exercises.map((e) => `${e.exerciseId}|${e.name}|${e.sets[0].actualWeightKg}`);
    for (const [k, v] of Object.entries(before)) {
      const key = k === 'version' ? 'treise_schema_version' : `treise_${k === 'active' ? 'active_workout' : k}_v3`;
      if (v === null) localStorage.removeItem(key);
      else localStorage.setItem(key, v);
    }
    const want = [
      'ex-incline-barbell-bench|Incline Barbell Bench Press|60',
      'ex-bicep-curl|Incline Dumbbell Curl|12',
      'ex-rdl|Barbell Romanian Deadlift|100',
      'ex-flat-db-press|Flat Dumbbell Bench Press|30',
    ];
    assert(
      JSON.stringify(rows) === JSON.stringify(want) &&
        JSON.stringify(restoredRows) === JSON.stringify(want) &&
        'ex-bicep-curl' in states &&
        !('ex-incline-db-curl' in states) &&
        !catalogIds.includes('ex-custom-db-press') &&
        !catalogIds.includes('ex-incline-bb-bench'),
      `Saved history moves onto one name per exercise, from storage and from a backup (storage: ${rows.join(', ')}; backup: ${restoredRows.join(', ')})`
    );

    // The owner's training sheet resolves every catalog lift to the catalog entry, never a second copy.
    const { parseProgramSpreadsheet, PHASE_1_BT_SPREADSHEET_CSV } = await import('../../services/spreadsheetProgramImport');
    const { findCatalogExerciseByName } = await import('../../services/seedData');
    const sheet = parseProgramSpreadsheet(PHASE_1_BT_SPREADSHEET_CSV, { exerciseCatalog: CAT });
    const sheetCopies = sheet.newExercises.filter((e) => EXERCISE_ID_MERGES[e.id] || findCatalogExerciseByName(e.name, CAT));
    // Sample and starter workouts carry the catalog name of each exercise, so a fresh demo never shows an old one.
    const { generateSeedWorkouts, createTodaysActiveWorkout } = await import('../../services/seedData');
    const offName = [...generateSeedWorkouts(), createTodaysActiveWorkout()]
      .flatMap((w) => w.exercises)
      .filter((e) => { const def = CAT.find((c) => c.id === e.exerciseId); return def && def.name !== e.name; })
      .map((e) => `${e.name} (${e.exerciseId})`);
    assert(offName.length === 0, `Sample and starter workouts use each exercise's catalog name (off: ${[...new Set(offName)].join(', ') || 'none'})`);
    assert(sheetCopies.length === 0, `The training sheet adds no copy of a catalog lift (copies: ${sheetCopies.map((e) => e.name).join(', ') || 'none'})`);
  }

  // 5d. One write path: each workout action names the shared function that performs it; the coach tool and
  // a screen both call it, so a tap and a typed request change the workout the same way.
  {
    const toolsSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/coachTools.ts'), 'utf8');
    const screenSrc = listSourceFiles()
      .filter((f) => f.startsWith('src/components/'))
      .map((f) => fs.readFileSync(path.join(process.cwd(), f), 'utf8'))
      .join('\n');
    const performed = ACTIONS.filter((a) => a.performedBy?.length);
    const unshared = performed.flatMap((a) =>
      (a.performedBy ?? [])
        .filter(
          (fn) =>
            !new RegExp(`\\b${fn}\\(`).test(toolsSrc) ||
            (!a.coachOnly?.includes(fn) && !new RegExp(`\\b${fn}\\(`).test(screenSrc))
        )
        .map((fn) => `${a.id} → ${fn}`)
    );
    assert(
      performed.length >= 4 && unshared.length === 0,
      `Workout actions are performed by one shared function each, called by the coach tool and the screen (${performed.length} actions; not shared: ${unshared.join(', ') || 'none'})`
    );
  }

  // 5d-ii. One way to change saved data: every write in App.tsx and the Workout tab names a declared
  // change (ACTIONS, SCREEN_ACTIONS or SYSTEM_EVENTS; the types reject anything else), the three lists
  // never share an id, and every declared screen action or system event is used.
  {
    const writeSrc = ['src/App.tsx', 'src/components/train/TrainTab.tsx'].map((f) => fs.readFileSync(path.join(process.cwd(), f), 'utf8')).join('\n');
    const used = new Set([...writeSrc.matchAll(/(?:commit\(|writersFor\(|onUpdateWorkout\([^;]*, |by: StateChangeBy = )'(\w+)'/g)].map((m) => m[1]));
    const screen = Object.keys(SCREEN_ACTIONS);
    const system = Object.keys(SYSTEM_EVENTS);
    const tools = ACTIONS.map((a) => a.id as string);
    const shared = [...screen, ...system].filter((id, i, all) => tools.includes(id) || all.indexOf(id) !== i);
    const unused = [...screen, ...system].filter((id) => !used.has(id));
    const undeclared = [...used].filter((id) => !screen.includes(id) && !system.includes(id) && !tools.includes(id));
    assert(
      shared.length === 0 && unused.length === 0 && undeclared.length === 0 && used.size >= 40,
      `Every write to saved data names one declared change (${used.size} used; shared ids: ${shared.join(', ') || 'none'}; declared but unused: ${unused.join(', ') || 'none'}; undeclared: ${undeclared.join(', ') || 'none'})`
    );
  }

  // 5e. A typed request and a tap change the workout the same way: the coach logging set 1, adding an
  // exercise and moving one give the same workout as the Workout tab's own calls.
  {
    const problems: string[] = [];
    let checked = 0;
    for (const id of ['mid-plan-normal', 'imperial-lb', 'amber-shield'] as const) {
      const st = buildScenarioState(id);
      const unit = st.profile.weightUnit || 'kg';
      const rs = id === 'amber-shield' ? ('Amber Shield' as const) : ('Normal' as const);
      const day = st.activeWorkout;
      const ctx = { profile: st.profile, activeWorkout: day, workouts: st.workouts, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, readinessState: rs };
      const targets = (ex?: ExerciseSession) => (ex?.sets ?? []).map((x) => `${x.targetWeightKg}${x.completed ? '✓' : ''}`).join(',');
      // Log set 1 heavier than planned, so the sets after it recalibrate.
      const ex = day.exercises.find((e) => !e.sets.some((x) => x.completed) && (e.sets.find((x) => x.setType !== 'warmup')?.targetWeightKg ?? 0) > 20);
      if (ex) {
        const first = ex.sets.find((x) => x.setType !== 'warmup')!;
        const kg = first.targetWeightKg + 10;
        const coach = await executeCoachToolCall('log_workout_set', { exercise_name: ex.name, set_number: 1, weight: kg, unit: 'kg', reps: first.targetReps, rir: 0 }, ctx);
        const screen = recordSetUpdate({ workout: day, exerciseSessionId: ex.id, setId: first.id, updated: { actualWeightKg: kg, actualReps: first.targetReps, actualRir: 0, completed: true, completedAt: new Date().toISOString() }, profile: st.profile, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, unit });
        const c = targets(coach.updatedWorkout?.exercises.find((e) => e.id === ex.id));
        const sc = targets(screen.workout.exercises.find((e) => e.id === ex.id));
        checked++;
        if (coach.mutationStatus !== 'success' || c !== sc) problems.push(`${id} log ${ex.name}: coach ${c} vs screen ${sc}`);
      }
      // Add an exercise not in today's workout.
      const def = st.exercises.find((d) => !day.exercises.some((e) => e.exerciseId === d.id) && d.equipment === 'dumbbell');
      if (def) {
        const coach = await executeCoachToolCall('modify_workout_exercises', { action: 'add', exercise_name: def.name, sets: 3 }, ctx);
        const prepared = prepareAddedExercise(day, newExerciseSession(def, 3), { history: st.workouts, bodyweightKg: 80, readinessState: rs, gender: st.profile.gender, experienceLevel: st.profile.experienceLevel, unit });
        const screen = addExerciseToWorkout(day, prepared);
        const c = targets(coach.updatedWorkout?.exercises.find((e) => e.exerciseId === def.id));
        const sc = targets(screen.exercises.find((e) => e.exerciseId === def.id));
        checked++;
        if (coach.mutationStatus !== 'success' || c !== sc) problems.push(`${id} add ${def.name}: coach ${c} vs screen ${sc}`);
      }
      // Move the last exercise first.
      if (day.exercises.length >= 2) {
        const last = day.exercises[day.exercises.length - 1];
        const coach = await executeCoachToolCall('reorder_workout_exercises', { exercise_name: last.name, position: 'first' }, ctx);
        const screen = moveExerciseInWorkout(day, last.id, 0);
        const order = (w?: WorkoutSession) => (w?.exercises ?? []).map((e) => `${e.exerciseId}:${e.orderCode ?? ''}`).join(',');
        checked++;
        if (coach.mutationStatus !== 'success' || order(coach.updatedWorkout) !== order(screen)) problems.push(`${id} move ${last.name}: coach ${order(coach.updatedWorkout)} vs screen ${order(screen)}`);
      }
    }
    assert(problems.length === 0 && checked >= 6, `Coach and Workout tab log, add and move the same way (${checked} checks; problems: ${problems.slice(0, 4).join(' | ') || 'none'})`);
  }

  // 6. Swaps: the coach chat suggests the same replacement as the swap sheet's ranking.
  const today = createTodaysActiveWorkout();
  const target = today.exercises[0];
  const ranked = rankSwapRecommendations({
    currentExercise: target,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    location: 'gym',
    homeEquipment: [],
    excludeExerciseIds: today.exercises.map((e) => e.exerciseId),
  }).allRanked.filter((r) => !r.isContraindicated);
  const chat = answerSwapWithOptions(`swap ${target.name.toLowerCase()}`, today, SEED_EXERCISES, { bodyweightEmaKg: 82 });
  const picked = pickSafeReplacement({
    current: target,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    location: 'gym',
    homeEquipment: [],
    avoidExerciseIds: today.exercises.map((e) => e.exerciseId),
  });
  assert(
    Boolean(ranked[0]) && chat.options[0]?.id === ranked[0].exercise.id && picked?.id === ranked[0].exercise.id,
    `Coach chat, coach tools and the swap sheet agree on the replacement for ${target.name} (${ranked[0]?.exercise.name}, chat ${chat.options[0]?.name}, picker ${picked?.name})`
  );

  // 7. Exercise names: one matcher, with word boundaries.
  const rowDay = { ...today, exercises: today.exercises.filter((e) => !/row/i.test(e.name)) };
  assert(
    findExerciseNamed('what should i do tomorrow', rowDay, SEED_EXERCISES) === null,
    '"tomorrow" never matches a row exercise'
  );
  assert(
    findExerciseNamed(`how heavy should my ${target.name.toLowerCase()} be`, today, SEED_EXERCISES)?.session?.exerciseId === target.exerciseId,
    `A full exercise name finds today's ${target.name}`
  );

  // 8. Objects and actions (engine/objectModel.ts): every coach tool is a declared action, and the
  //    coach's context validates against the object schemas, so the objects are actually obeyed.
  const toolNames = COACH_TOOL_DECLARATIONS.map((t) => t.name as string);
  const actionIds = ACTIONS.map((a) => a.id as string);
  const undeclared = toolNames.filter((n) => !actionIds.includes(n));
  const unexposed = actionIds.filter((n) => !toolNames.includes(n));
  assert(
    undeclared.length === 0 && unexposed.length === 0 && actionIds.every((id) => Boolean(OBJECT_MODEL[actionFor(id)!.object])),
    `Coach tools and ACTIONS match one-to-one, each on a known object (tools without an action: ${undeclared.join(', ') || 'none'}; actions without a tool: ${unexposed.join(', ') || 'none'})`
  );
  assert(
    !messageAllowsActions('What is a good way to wind down in the evenings?') &&
      !messageAllowsActions('Should I swap the bench press?') &&
      !messageAllowsActions('Would you recommend swapping bench press?') &&
      !messageAllowsActions('Can you explain why my weights dropped?') &&
      !messageAllowsActions('What should I eat after lifting, please?') &&
      messageAllowsActions('Swap the bench press') &&
      messageAllowsActions('Can you swap the bench press?') &&
      messageAllowsActions('I only have 30 minutes, shorten it') &&
      !messageAllowsActions('If I skip today, what happens?'),
    'Questions (including polite advice/explanation questions) never run actions; action requests do'
  );

  // Athlete vocabulary (OOUX): every object's synonyms live on the object model, and messages are read
  // through mentionsIn, so the screens' objects and the coach's words agree.
  const said = (msg: string) => {
    const m = mentionsIn(msg);
    return [...m.readings, ...m.muscles].join(',');
  };
  const vocabularyCases: Array<[string, string]> = [
    ['Am I getting leaner?', 'bodyFatPct'],
    ['Am I losing fat?', 'bodyFatPct'],
    ['Have I put on weight?', 'bodyweightKg'],
    ['How much weight have I lost?', 'bodyweightKg'],
    ['What does the scale say?', 'bodyweightKg'],
    ['Why are my weights lower?', ''],
    ['What weight should I use on bench?', ''],
    ['Am I gaining muscle?', 'leanMassKg'],
    ['Is my recomp working?', 'composition'],
    ['How is my belly measurement?', 'waistCm'],
    ['Log tummy 90 cm', 'waistCm'],
    ['Has my waistline gone down?', 'waistCm'],
    ['Chest size', 'chestCm'],
    ['Chest sets this week', 'Chest'],
    ['Left arm 38cm', 'bicepLeftCm'],
    ['How are my rear delts doing?', 'RearDelts'],
    ['Are my arms getting bigger?', 'Biceps,Triceps'],
  ];
  const vocabularyMisses = vocabularyCases.filter(([msg, want]) => said(msg) !== want).map(([msg, want]) => `"${msg}" → ${said(msg) || 'nothing'} (want ${want || 'nothing'})`);
  const tapeFields = TAPE_SITES_85.map((site) => site.field as string);
  assert(
    vocabularyMisses.length === 0 &&
      tapeFields.length === TAPE_READINGS.length &&
      tapeFields.every((f) => (TAPE_READINGS as readonly string[]).includes(f)) &&
      TAPE_READINGS.every((f) => readingCharts(f).length === 1 && (OBJECT_MODEL.BiometricReading.attributes[f]?.terms?.always.length ?? 0) + (OBJECT_MODEL.BiometricReading.attributes[f]?.terms?.whenMeasured?.length ?? 0) > 0) &&
      Object.keys(OBJECT_MODEL.Muscle.instances ?? {}).length === 12 &&
      !/MUSCLE_WORDS|TAPE_CHART_WORDS|TAPE_SITE_WORDS|siteMatchers/.test(['coachAnswers', 'aiAssistantService', 'coachTools'].map((f) => fs.readFileSync(path.join(process.cwd(), `src/services/${f}.ts`), 'utf8')).join('\n')),
    `Athlete words for weight, composition, tape sites and muscles resolve through OBJECT_MODEL terms (misses: ${vocabularyMisses.join('; ') || 'none'})`
  );

  // Morning scale weigh-in (no wearable fields) must not erase yesterday's valid recovery reading.
  const todayStr85 = localDateString();
  const yestDate85 = new Date();
  yestDate85.setDate(yestDate85.getDate() - 1);
  const yestStr85 = localDateString(yestDate85);
  const recoveredLog = currentRecoveryLog([
    { date: yestStr85, bodyweightKg: 90, hrvRmssd: 34, restingHr: 66, sleepHours: 5.0, steps: 0, activeZoneMinutes: 0, recoveryScore: 28 },
    { date: todayStr85, bodyweightKg: 90.2, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 },
  ]);
  assert(
    recoveredLog?.date === yestStr85 && recoveredLog.recoveryScore === 28,
    'currentRecoveryLog preserves yesterday’s recovery reading when today only has a scale weigh-in'
  );
  const missingOwners = Object.values(OBJECT_MODEL).flatMap((o) =>
    Object.entries(o.attributes)
      .filter(([, attr]) => attr.calculatedBy && filesDeclaring(attr.calculatedBy, files).length === 0)
      .map(([name, attr]) => `${o.type}.${name} → ${attr.calculatedBy}`)
  );
  assert(missingOwners.length === 0, `Every calculated attribute in OBJECT_MODEL names a function that exists (missing: ${missingOwners.join(', ') || 'none'})`);
  // UI exposure: every object says how screens show it, in-context ones name their host, and what
  // screens hide stays readable by the coach.
  const exposureGaps = [
    ...Object.values(OBJECT_MODEL).filter((o) => o.exposure === 'inContext' && !o.shownOn?.length).map((o) => o.type),
    ...UI_EXPOSURE_TOPICS.filter((t) => t.exposure === 'inContext' && !t.shownOn?.length).map((t) => t.id),
  ];
  assert(exposureGaps.length === 0, `Every in-context object and insight topic names the object that shows it (missing: ${exposureGaps.join(', ') || 'none'})`);
  const jointPrompt = buildCoachSystemPrompt(promptInput('Which joints am I loading most this week?') as any);
  const recoveryPrompt = buildCoachSystemPrompt(promptInput('How recovered am I today?') as any);
  assert(
    OBJECT_MODEL.Joint.exposure === 'coachOnly' && /Joint load: [a-z ]+ \d+\/100/i.test(jointPrompt) && /axial load \d+%/.test(jointPrompt),
    'Joint load has no screen but the coach can read it (joint and axial load reach its context)'
  );
  assert(
    /recovery (normal|low|good|[a-z ]+)/i.test(recoveryPrompt) && /Whoop telemetry: .*recovery 41%/.test(recoveryPrompt),
    'Recovery shows only in context on the Workout, and the coach reads the full readings when asked'
  );
  // Room for more sets is a Week line off a plan only: on a plan the plan week sets the sets.
  const headroomFor = (programType: UserProfile['programType']) => {
    clearKnowledgeGraphCache();
    const chestOnly = notedWorkouts.map((w) => ({ ...w, date: localDateString(new Date()) })).slice(-1);
    return buildAthleteKnowledgeGraph(chestOnly, [], SEED_EXERCISES, { ...privateProfile, programType } as UserProfile, { Chest: 6 }, [])
      .insights.some((i) => i.id === 'pkg-insight-1');
  };
  const offPlanHeadroom = headroomFor('ppl');
  const onPlanHeadroom = headroomFor('muscle_building_6wk');
  assert(
    offPlanHeadroom && !onPlanHeadroom,
    `On a plan the coach never suggests adding sets beyond the plan week (on plan: ${onPlanHeadroom}, off plan: ${offPlanHeadroom})`
  );
  // Coach-only topics never reach a screen: no component reads joint load, spinal load, the
  // full-stretch share, the recovery score or the science library, and no Training insights page exists.
  const componentFiles = (function walk(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(path.join(dir, d.name)) : /\.tsx?$/.test(d.name) ? [path.join(dir, d.name)] : []
    );
  })(path.join(process.cwd(), 'src/components'));
  const coachOnlyReads = componentFiles.filter((f) =>
    /systemicAxialLoadScore|lengthenedStimulusRatio|recoveryEfficiencyScore|EXERCISE_SCIENCE_KNOWLEDGE_BASE|searchExerciseScienceKnowledgeBase|knowledgeGraph\.joints|\.insights\b/.test(fs.readFileSync(f, 'utf8'))
  );
  assert(
    coachOnlyReads.length === 0,
    `Coach-only topics (joint load, full-stretch share, recovery score, science library) have no screen (read by: ${coachOnlyReads.map((f) => path.relative(process.cwd(), f)).join(', ') || 'none'})`
  );
  // One card system (ds-card-archetypes): every titled card puts its title on the .wk-card-header row,
  // every overlay dialog is a sheet, and diagnostic cards put their summary under their numbers.
  const rel = (f: string) => path.relative(process.cwd(), f);
  const tsx = componentFiles.filter((f) => f.endsWith('.tsx'));
  const untitledHeaders: string[] = [];
  for (const f of tsx) {
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/className=(?:"|\{`)wk-card[ "`]/.test(line) || line.includes('wk-sheet')) return;
      const head = lines.slice(i, i + 5).join('\n');
      if (/<h[23][^>]*className="wk-(?:h1|title)/.test(head) && !head.includes('wk-card-header')) untitledHeaders.push(`${rel(f)}:${i + 1}`);
    });
  }
  // Error states are components; their title is centred, not a header row.
  const headerExempt = ['src/components/common/ErrorBoundary.tsx'];
  const missingHeader = untitledHeaders.filter((h) => !headerExempt.some((e) => h.startsWith(e)));
  assert(missingHeader.length === 0, `Every titled card puts its title on the .wk-card-header row (missing: ${missingHeader.join(', ') || 'none'})`);
  // Full-screen pages (profile, finish screen, onboarding) and the wearable card, which also renders inline, are not dialogs.
  const fullScreen = ['GoogleAuthModal.tsx', 'WorkoutFinishScreen.tsx', 'WeekInReviewScreen.tsx', 'OnboardingModal.tsx', 'WatchSyncModal.tsx'];
  const loneDialogs = tsx.filter((f) => {
    const src = fs.readFileSync(f, 'utf8');
    return !fullScreen.some((n) => f.endsWith(n)) && src.includes('fixed inset-0') && /className=(?:"|\{`)wk-card[ "`]/.test(src) && !src.includes('wk-sheet');
  });
  assert(loneDialogs.length === 0, `Every dialog uses the sheet layout (wk-sheet, wk-sheet-header, wk-sheet-body) (not: ${loneDialogs.map(rel).join(', ') || 'none'})`);
  const summaryAfter = (file: string, evidence: string, summary: string) => {
    const src = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    const e = src.indexOf(evidence);
    const sIdx = src.indexOf(summary, e);
    return e >= 0 && sIdx > e;
  };
  const diagnosticOrder: Array<[string, string, string]> = [
    ['src/components/analytics/CompositionCard.tsx', 'overview.rows.map', '<CoachSummaryText'],
    ['src/components/analytics/MuscleProgressCard.tsx', '<TrendChart', '{view.summary}'],
    ['src/components/train/FinishedWorkoutCards.tsx', '<Stat label="Sets"', '<CoachSummaryText'],
    ['src/components/train/WorkoutFinishScreen.tsx', 'report.session.workingSets', '<CoachSummaryText'],
  ];
  const misplaced = diagnosticOrder.filter(([f, e, sm]) => !summaryAfter(f, e, sm)).map(([f]) => f);
  assert(misplaced.length === 0, `Diagnostic cards put the summary under their numbers (misplaced: ${misplaced.join(', ') || 'none'})`);
  // One row per object (ds-object-rows): Exercise and Workout rows come from ObjectRow.tsx on every
  // screen that lists them, and no other component draws its own "Up next" pill or a "•" in a row.
  const objectRowUsers: Array<[string, string]> = [
    ['src/components/program/ProgramPlanView.tsx', '<WorkoutRow'],
    ['src/components/analytics/AnalyticsTab.tsx', '<ExerciseRow'],
    ['src/components/train/TrainTab.tsx', '<ExerciseRow'],
    ['src/components/program/PastWorkoutModal.tsx', '<ExerciseRow'],
    ['src/components/program/PastWorkoutModal.tsx', '<LoggedSetRow'],
    ['src/components/train/ExerciseDetailModal.tsx', '<SessionRow'],
    ['src/components/train/ExerciseDetailModal.tsx', '<LoggedSetRow'],
  ];
  const offTemplate = objectRowUsers
    .filter(([f, tag]) => !fs.readFileSync(path.join(process.cwd(), f), 'utf8').includes(tag))
    .map(([f]) => f);
  assert(offTemplate.length === 0, `Exercise and Workout rows use the object row template (not: ${offTemplate.join(', ') || 'none'})`);
  const ownUpNext = tsx.filter((f) => !f.endsWith('ObjectRow.tsx') && /wk-pill[^>]*>\s*Up next/.test(fs.readFileSync(f, 'utf8'))).map(rel);
  assert(ownUpNext.length === 0, `Only the object row draws the current-status pill (also: ${ownUpNext.join(', ') || 'none'})`);
  const rowFiles85 = objectRowUsers.map(([f]) => f).concat('src/components/common/ObjectRow.tsx');
  const bulletRows = rowFiles85.filter((f) => /<ExerciseRow[^>]*•|<WorkoutRow[^>]*•/s.test(fs.readFileSync(path.join(process.cwd(), f), 'utf8')));
  assert(bulletRows.length === 0, `Object rows join metadata with " · ", never "•" (in: ${bulletRows.join(', ') || 'none'})`);
  // Page titles stand alone: no eyebrow above the Workout, Program or Progress title.
  const eyebrowed = ['src/components/train/WorkoutPageHeader.tsx', 'src/components/program/ProgramPlanView.tsx', 'src/components/analytics/AnalyticsTab.tsx'].filter((f) =>
    /<p className="wk-caption">[^<]*(?:<[^h][^>]*>[^<]*)*\n?\s*(?:\{[^}]*\}\s*)*<\/p>\s*<div className="flex items-center justify-between gap-3[^"]*">\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?<h1 className="wk-page-title"/.test(
      fs.readFileSync(path.join(process.cwd(), f), 'utf8')
    ) || /caption\?: string/.test(fs.readFileSync(path.join(process.cwd(), f), 'utf8'))
  );
  assert(eyebrowed.length === 0, `Page titles carry no eyebrow (in: ${eyebrowed.join(', ') || 'none'})`);
  // Every coach suggestion uses the Suggestion archetype; none draws its own pill, sparkle or quote bar.
  // The exercise view shows none (H1-11); the plan week's ways to catch up are suggestions too.
  const suggestionFiles = ['src/components/program/ProgramAdaptationCarousel.tsx', 'src/components/analytics/BalanceCard.tsx', 'src/components/program/ProgramPlanView.tsx'];
  const ownSuggestion = suggestionFiles.filter((f) => {
    const src = fs.readFileSync(path.join(process.cwd(), f), 'utf8');
    // The plan week's suggestions lead the Suggested changes carousel (H1-19), which draws them as Suggestions.
    return !(src.includes('<Suggestion') || src.includes('leads={')) || /\bmeta=\{|\bwhy=\{|item\.badgeLabel\}\n/.test(src);
  });
  assert(ownSuggestion.length === 0, `Coach suggestions use the Suggestion archetype (own layout in: ${ownSuggestion.join(', ') || 'none'})`);
  // Reps in the tank are words on every logged set, never "RIR" or "@2R" (CONTROLLED_VOCABULARY plainTerms).
  const rirShorthand = ['src/components/program/PastWorkoutModal.tsx', 'src/components/train/ExerciseDetailModal.tsx', 'src/components/common/ObjectRow.tsx'].filter((f) =>
    /@\$\{[^}]*\}R|} RIR`|\d RIR|>\s*RIR\s*</.test(fs.readFileSync(path.join(process.cwd(), f), 'utf8'))
  );
  assert(rirShorthand.length === 0, `Logged sets say reps in the tank in words (shorthand in: ${rirShorthand.join(', ') || 'none'})`);
  // Strength screen: a Standards | Exercises segment under the title. Standards is the profile shape and
  // summary, then each movement in its own card: the level, the lift it comes from, the estimated max and what
  // reaches the next level; opening it lists every lift that counts (H1-11). No method detail (index, tested/estimated).
  const analyticsSrc85 = fs.readFileSync(path.join(process.cwd(), 'src/components/analytics/AnalyticsTab.tsx'), 'utf8');
  const levelsCardSrc85 = fs.readFileSync(path.join(process.cwd(), 'src/components/analytics/StrengthLevelsCard.tsx'), 'utf8');
  const standardsBlock = analyticsSrc85.slice(analyticsSrc85.indexOf("{detail === 'standards' && ("));
  assert(
    standardsBlock.indexOf('aria-label="Strength view"') < standardsBlock.indexOf('<StrengthLevelsCard') &&
      standardsBlock.includes('liftsFor=') &&
      standardsBlock.includes('level.bestFromExerciseId') &&
      levelsCardSrc85.includes('liftsFor?.(l)') &&
      levelsCardSrc85.includes('aria-expanded={open}') &&
      levelsCardSrc85.includes('{movementCards}') &&
      !analyticsSrc85.includes("'By lift'") &&
      analyticsSrc85.includes("'Standards' : 'Exercises'") &&
      !/allometricScore|l\.tested|l\.firstLevel|l\.caveat/.test(levelsCardSrc85),
    'Strength opens on a Standards | Exercises segment; each movement has its own card, opening to the lifts that count toward its level, with no method detail'
  );
  assert(
    analyticsSrc85.includes('...exerciseCatalog.map((d) => ({ id: d.id, name: d.name }))') && analyticsSrc85.includes('a.name.localeCompare(b.name'),
    'The Exercises list on Strength holds every exercise in the library (logged or not), sorted A to Z'
  );
  // Body screen: Composition | Measurements | Muscle groups, each its own detail (so the coach knows
  // which is open); the muscle cards live only under Muscle groups and list no exercises.
  const bodyBlock85 = analyticsSrc85.slice(analyticsSrc85.indexOf("{(detail === 'weight' || detail === 'measurements' || detail === 'muscles')"));
  const muscleCardSrc85 = fs.readFileSync(path.join(process.cwd(), 'src/components/analytics/MuscleProgressCard.tsx'), 'utf8');
  assert(
    /detail: 'weight', label: 'Composition'[\s\S]*detail: 'measurements', label: 'Measurements'[\s\S]*detail: 'muscles', label: 'Muscle groups'/.test(analyticsSrc85) &&
      bodyBlock85.includes('aria-label="Body view"') &&
      bodyBlock85.indexOf('aria-label="Body view"') < bodyBlock85.indexOf('<MuscleProgressCard') &&
      bodyBlock85.includes("{detail === 'muscles' ? (") &&
      (bodyBlock85.match(/<MuscleProgressCard/g) ?? []).length === 1 &&
      !analyticsSrc85.includes('>By muscle<') &&
      !analyticsSrc85.includes('Body measurements &amp; tape') &&
      !muscleCardSrc85.includes('strengthLifts.map') &&
      !muscleCardSrc85.includes('onSelectExercise'),
    'Body has Composition | Measurements | Muscle groups segments; muscle cards show sets, strength, size and the insight, not every exercise'
  );
  // Every back button is the round HeaderActionButton, like every other navigation button.
  const backButtonFiles = ['src/components/analytics/ProgressOverviewCards.tsx', 'src/components/onboarding/OnboardingModal.tsx'];
  const squareBacks = backButtonFiles.filter((f) => {
    const src = fs.readFileSync(path.join(process.cwd(), f), 'utf8');
    return !/<HeaderActionButton icon=\{ChevronLeft\}/.test(src) || /<button[^>]*>\s*<ChevronLeft className="(?:wk-chevron|w-6)/.test(src);
  });
  assert(squareBacks.length === 0, `Back buttons use the round HeaderActionButton (${squareBacks.join(', ') || 'all do'})`);
  // One data point states what is known and never sets the athlete homework.
  const onePoint = buildCompositionCharts({
    biometrics: [{ date: localDateString(), bodyweightKg: 80.4, waistCm: 84.2, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 }],
    profile: privateProfile,
    fmt: { weight: (kg) => `${kg} kg`, length: (cm) => `${cm} cm` },
  }).filter((c) => c.points.length === 1);
  const homework = onePoint.filter((c) => /\b(?:again|each morning|keep|check back|in a week)\b/i.test(c.summary));
  assert(
    onePoint.length >= 2 && homework.length === 0,
    `One weigh-in or tape reading states what is known with no homework (${onePoint.length} charts; homework: ${homework.map((c) => `"${c.summary}"`).join('; ') || 'none'})`
  );
  const schemaKeys = Object.keys(OOUX_OBJECT_SCHEMAS);
  assert(
    schemaKeys.every((k) => k in OBJECT_MODEL),
    `Every coach context schema is an object in OBJECT_MODEL (${schemaKeys.join(', ')})`
  );
  const envWorkouts = generateSeedWorkouts();
  const envelope = buildContextEnvelope({
    profile: privateProfile,
    activeWorkout: createTodaysActiveWorkout(),
    workouts: envWorkouts,
    biometrics: bio,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    readinessState: 'Normal',
    weeklyVolume: calculateWeeklyMuscleVolume(envWorkouts, SEED_EXERCISES) as Record<string, number>,
  });
  const schemas = OOUX_OBJECT_SCHEMAS as unknown as Record<string, Record<string, unknown>>;
  const envProblems = [
    ...schemaProblems(envelope.working_state.athlete, schemas.Athlete, 'athlete'),
    ...schemaProblems(envelope.working_state.program, schemas.Program, 'program'),
    ...schemaProblems({ ...envelope.working_state.today_workout, exercises: [] }, schemas.Workout, 'workout'),
    ...envelope.working_state.today_workout.exercises.flatMap((e, i) => schemaProblems(e, schemas.Exercise, `exercise[${i}]`)),
    ...envelope.working_state.goals.flatMap((g, i) => schemaProblems(g, schemas.Goal, `goal[${i}]`)),
    ...envelope.episodic_memory.exercise_notes.flatMap((n, i) => schemaProblems(n, schemas.ExerciseNote, `note[${i}]`)),
  ];
  assert(envProblems.length === 0, `The coach's context validates against OOUX_OBJECT_SCHEMAS (problems: ${envProblems.slice(0, 6).join('; ') || 'none'})`);

  // 9. One swap action: the coach's swap tool gives the same exercise and starting weights as the sheet.
  const swapDay = createTodaysActiveWorkout();
  const swapTarget = swapDay.exercises[0];
  const swapTo = pickSafeReplacement({
    current: swapTarget,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    avoidExerciseIds: swapDay.exercises.map((e) => e.exerciseId),
  })!;
  const sheet = swapExerciseInWorkout({
    workout: swapDay,
    exerciseSessionId: swapTarget.id,
    newDef: swapTo,
    workouts: envWorkouts,
    exerciseCatalog: SEED_EXERCISES,
    profile: SAMPLE_DEMO_PROFILE,
    readinessState: 'Normal',
    bodyweightEmaKg: 82,
    unit: 'kg',
    planId: 'default',
  })!;
  const coachOutcome = await executeCoachToolCall(
    'swap_exercise',
    { old_exercise_id: swapTarget.exerciseId, new_exercise_id: swapTo.id, reason: 'test' },
    {
      profile: SAMPLE_DEMO_PROFILE,
      activeWorkout: swapDay,
      workouts: envWorkouts,
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 82,
      readinessState: 'Normal',
    }
  );
  const coachEx = coachOutcome?.updatedWorkout?.exercises.find((e) => e.exerciseId === swapTo.id);
  const weights = (ex?: { sets: Array<{ targetWeightKg: number }> }) => (ex?.sets ?? []).map((st) => st.targetWeightKg).join(',');
  assert(
    Boolean(coachEx) && weights(coachEx) === weights(sheet.replacement),
    `Coach swap and sheet swap give the same starting weights for ${swapTo.name} (coach ${weights(coachEx)}; sheet ${weights(sheet.replacement)})`
  );

  // 9b. H1-02 done-when, on the Local Test Lab's own use-case scenarios (UC3 next session, UC4 swap and
  // location, UC5 low recovery): for every loaded exercise the coach's "why" names the weight the card
  // shows, a low day never raises a weight, and the coach's swap and the swap sheet start at the same weights.
  {
    const problems: string[] = [];
    let checkedExercises = 0;
    let checkedSwaps = 0;
    for (const id of ['mid-plan-normal', 'primed-progression', 'returning-cycle-2', 'home-gym', 'travel-bodyweight', 'imperial-lb', 'amber-shield'] as const) {
      const st = buildScenarioState(id);
      const unit = st.profile.weightUnit || 'kg';
      const rs = id === 'amber-shield' ? ('Amber Shield' as const) : id === 'primed-progression' ? ('Primed' as const) : ('Normal' as const);
      const day = st.activeWorkout;
      const coach = answerWeightChange('why are my weights what they are today', day, st.workouts, rs, unit, st.exercises);
      for (const ex of day.exercises) {
        const cardKg = ex.sets.find((x) => x.setType !== 'warmup')?.targetWeightKg ?? 0;
        const d = explainExerciseLoad(ex, st.workouts, rs, unit, { blockPhase: day.blockPhase });
        if (!d) continue;
        // Bodyweight exercises show "BW" on the card; the coach never calls them "0 kg".
        if (cardKg <= 0) {
          if (/\b0 (?:kg|lb)\b/.test(d.reason)) problems.push(`${id} ${ex.name}: coach says "${d.reason}" for a bodyweight exercise`);
          continue;
        }
        checkedExercises++;
        if (!d.reason.includes(formatWeight(cardKg, unit))) problems.push(`${id} ${ex.name}: coach reason "${d.reason}" doesn't name the card's ${formatWeight(cardKg, unit)}`);
        if (!coach.includes(d.reason)) problems.push(`${id} ${ex.name}: coach answer doesn't use the engine's reason`);
        if (rs === 'Amber Shield' && ['top_of_range', 'matched_reps'].includes(d.rule)) problems.push(`${id} ${ex.name}: weight went up on a low day`);
      }
      const target = day.exercises.find((ex) => (ex.sets.find((x) => x.setType !== 'warmup')?.targetWeightKg ?? 0) > 0);
      if (!target) continue;
      const to = pickSafeReplacement({ current: target, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, location: day.location ?? 'gym', homeEquipment: st.profile.homeEquipment ?? [], workouts: st.workouts, readinessState: rs, goalPhase: st.profile.goalPhase, unit: st.profile.weightUnit || 'kg', activeOverlay: st.profile.activeEnvironmentOverlay, storedProgressionStates: st.profile.exerciseProgressionStates, athleteMemories: st.profile.athleteMemories, avoidExerciseIds: day.exercises.map((e) => e.exerciseId) });
      if (!to) continue;
      const sheetSwap = swapExerciseInWorkout({ workout: day, exerciseSessionId: target.id, newDef: to, workouts: st.workouts, exerciseCatalog: st.exercises, profile: st.profile, readinessState: rs, bodyweightEmaKg: 80, unit, planId: 'default' });
      const coachSwap = await executeCoachToolCall(
        'swap_exercise',
        { old_exercise_id: target.exerciseId, new_exercise_id: to.id, reason: 'test' },
        { profile: st.profile, activeWorkout: day, workouts: st.workouts, exerciseCatalog: st.exercises, bodyweightEmaKg: 80, readinessState: rs }
      );
      const coachSwapEx = coachSwap?.updatedWorkout?.exercises.find((e) => e.exerciseId === to.id);
      checkedSwaps++;
      if (!sheetSwap || weights(coachSwapEx) !== weights(sheetSwap.replacement)) {
        problems.push(`${id} swap ${target.name} → ${to.name}: coach ${weights(coachSwapEx)} vs sheet ${weights(sheetSwap?.replacement)}`);
      }
    }
    assert(
      problems.length === 0 && checkedExercises > 20 && checkedSwaps >= 6,
      `Use-case scenarios: card, coach and swap sheet agree on ${checkedExercises} exercises and ${checkedSwaps} swaps (problems: ${problems.slice(0, 4).join(' | ') || 'none'})`
    );
  }

  // 10. Knowledge graph (stage 4): built from data, order-independent, fresh, and never alarmist.
  const kgFor = (w = envWorkouts, b = bio, p: UserProfile = SAMPLE_DEMO_PROFILE) => {
    clearKnowledgeGraphCache();
    return buildAthleteKnowledgeGraph(w, b, SEED_EXERCISES, p, {});
  };
  const forward = kgFor();
  const reversed = kgFor([...envWorkouts].reverse());
  assert(
    JSON.stringify(forward.joints.map((j) => j.topContributors)) === JSON.stringify(reversed.joints.map((j) => j.topContributors)),
    'Reordering the same workouts gives the same joint contributors'
  );
  const shoulder = forward.joints.find((j) => j.joint === 'Shoulder Capsule')!;
  const contributorLoad = (name: string) =>
    forward.links.filter((l) => l.relation === 'INVOLVES' && l.to === 'Shoulder Capsule' && l.fromLabel === name).reduce((a, l) => a + (l.amount ?? 0), 0);
  const allShoulder = [...new Set(forward.links.filter((l) => l.relation === 'INVOLVES' && l.to === 'Shoulder Capsule').map((l) => l.fromLabel))];
  assert(
    shoulder.topContributors.every((n) => allShoulder.every((o) => shoulder.topContributors.includes(o) || contributorLoad(o) <= contributorLoad(n))),
    `Joint contributors are the biggest loaders (${shoulder.topContributors.join(', ')})`
  );
  const interventions = detectCoachInterventions({
    profile: { ...SAMPLE_DEMO_PROFILE, athleteMemories: [] },
    activeWorkout: createTodaysActiveWorkout(),
    workouts: envWorkouts,
    biometrics: bio,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    readinessState: 'Normal',
    weeklyVolume: {},
    knowledgeGraph: forward,
  } as any);
  assert(
    !interventions.some((i) => i.kind === 'contraindication_conflict'),
    `With no saved injury, joint-load estimates never produce a "Safety fit" swap (got ${interventions.filter((i) => i.kind === 'contraindication_conflict').length})`
  );
  const fresh = kgFor([], [], NEW_USER_PROFILE);
  assert(
    fresh.insights.every((i) => !['pkg-insight-1', 'pkg-insight-2', 'pkg-insight-3'].includes(i.id)) &&
      fresh.nodes.every((n) => n.category !== 'muscle') &&
      fresh.edges.length === 0 &&
      fresh.nodes.find((n) => n.id === 'node-athlete')?.metrics.Recovery === '—',
    `A new athlete gets no training insights, no muscle nodes, no edges and no made-up recovery (insights: ${fresh.insights.map((i) => i.id).join(', ') || 'none'})`
  );
  const nodeIds = new Set(forward.nodes.map((n) => n.id));
  assert(
    forward.links.length > 0 && forward.edges.every((e) => nodeIds.has(e.source) && nodeIds.has(e.target)),
    `Graph edges come from ${forward.links.length} logged links and join real nodes`
  );
  const old = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const staleOnly = kgFor([], [{ ...bio[bio.length - 1], date: localDateString(old), recoveryScore: 88, strain: 9 }]);
  assert(
    staleOnly.recoveryEfficiencyScore === 0 && !staleOnly.insights.some((i) => i.id === 'pkg-insight-whoop-strain'),
    'A 90-day-old recovery reading never describes today'
  );
  const wristCurl = SEED_EXERCISES.find((d) => /wrist curl/i.test(d.name));
  const curls = SEED_EXERCISES.filter((d) => d.primaryMuscle === 'Biceps' && /curl/i.test(d.name));
  assert(
    Boolean(wristCurl) &&
      !getExerciseBiomechanicalMeta(wristCurl!).primaryJoints.includes('Shoulder Capsule') &&
      curls.every((d) => !getExerciseBiomechanicalMeta(d).primaryJoints.includes('Shoulder Capsule')),
    `Curls and wrist curls add nothing to shoulder load (${curls.length} curls checked)`
  );
  clearKnowledgeGraphCache();
  const before = buildAthleteKnowledgeGraph(envWorkouts, bio, SEED_EXERCISES, SAMPLE_DEMO_PROFILE, {});
  const renamed = buildAthleteKnowledgeGraph(envWorkouts, bio, SEED_EXERCISES, { ...SAMPLE_DEMO_PROFILE, name: 'Zed' }, {});
  const sleepScore = buildAthleteKnowledgeGraph(
    envWorkouts,
    bio.map((b, i) => (i === bio.length - 1 ? { ...b, sleepPerformance: 61 } : b)),
    SEED_EXERCISES,
    { ...SAMPLE_DEMO_PROFILE, name: 'Zed' },
    {}
  );
  assert(
    before.nodes[0].label !== renamed.nodes[0].label && sleepScore.whoopSummary.sleepPerformance === 61,
    'Any change to the athlete or a reading refreshes the graph (no stale cache)'
  );
  const noPainWorkouts = envWorkouts.map((w, i) =>
    i === envWorkouts.length - 1 ? { ...w, exercises: w.exercises.map((e, j) => (j === 0 ? { ...e, athleteNotes: 'No pain today, felt great' } : e)) } : w
  );
  const noPainKg = kgFor(noPainWorkouts);
  assert(
    !noPainKg.exerciseNotesHistory.some((n) => n.category === 'pain_discomfort') &&
      !deriveContraindicationEdges([], SEED_EXERCISES, noPainKg).some((e) => e.relation === 'REPORTED_PAIN'),
    '"No pain today" creates no pain note and no pain link'
  );

  const renamedWorkouts = envWorkouts.map((w) => ({ ...w, exercises: w.exercises.map((e) => ({ ...e, name: `${e.name} (my gym)` })) }));
  assert(
    deriveContraindicationEdges([], SEED_EXERCISES, kgFor(renamedWorkouts)).length === deriveContraindicationEdges([], SEED_EXERCISES, forward).length,
    'Renaming an exercise keeps its joint-load caution (matched by id, not name)'
  );

  // 11. Multi-turn: "swap it" resolves to the exercise the conversation is about.
  const focusDay = createTodaysActiveWorkout();
  const first = focusDay.exercises[0];
  const turnArgs = {
    profile: SAMPLE_DEMO_PROFILE,
    activeWorkout: focusDay,
    workouts: envWorkouts,
    biometrics: bio,
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    readinessState: 'Normal' as const,
  };
  const turn1 = await processAssistantMessage({ ...turnArgs, userMessage: `Tell me about ${first.name} today`, threadMemory: createEmptyThreadMemory() });
  const turn2 = await processAssistantMessage({ ...turnArgs, userMessage: 'swap it for something else', threadMemory: turn1.updatedThreadMemory });
  assert(
    turn1.updatedThreadMemory?.focusedExerciseId === first.exerciseId &&
      turn2.message.mutationStatus === 'success' &&
      !turn2.updatedWorkout?.exercises.some((e) => e.exerciseId === first.exerciseId && e.sets.some((st) => !st.completed)),
    `"swap it" after discussing ${first.name} swaps ${first.name} (status ${turn2.message.mutationStatus}: ${turn2.message.text.slice(0, 80)})`
  );
  assert(
    resolveExerciseReference('is it normal to be sore?', turn1.updatedThreadMemory, () => false) === 'is it normal to be sore?',
    'A general "it" ("is it normal to be sore?") is left alone'
  );

  // 12. Swap science (docs/quality/swap-audit.md): every exercise × gym / home / bodyweight, checked
  //     against the same rules the app uses.
  const audit = auditAllSwaps();
  const blocks = (rows: SwapAuditRow[]) => rows.filter((r) => r.issues.some((i) => i.severity === 'block'));
  const planRows = priorityRows(audit);
  assert(
    planRows.length >= 100 && blocks(planRows).length === 0,
    `All ${planRows.length} plan swaps (exercises in the built-in plans × 3 locations) pass every blocking rule (failing: ${blocks(planRows).map((r) => `${r.location} ${r.exerciseName} → ${r.pickName}`).join('; ') || 'none'})`
  );
  const loadOrTiming = audit.filter((r) => r.issues.some((i) => ['load_too_high', 'timed_mismatch', 'no_equipment', 'more_spinal_load'].includes(i.code) && i.severity === 'block'));
  assert(
    loadOrTiming.length === 0,
    `No swap in the whole library (${audit.length}) starts heavier than today, mixes up timed and rep sets, needs missing kit, or adds heavy spinal load (failing: ${loadOrTiming.map((r) => `${r.location} ${r.exerciseName}`).join('; ') || 'none'})`
  );
  const wrongMuscle = audit.filter((r) => r.issues.some((i) => i.code === 'different_muscle' && i.severity === 'block'));
  // Avoidable = a same-muscle option exists among the movements a swap may use (same or related pattern).
  const avoidableWrongMuscle = wrongMuscle.filter((r) => {
    const src = SEED_EXERCISES.find((d) => d.id === r.exerciseId)!;
    const kit = r.location === 'home' ? AUDIT_HOME_KIT : [];
    const pool = new Set([
      ...SEED_EXERCISES.filter((d) => getMovementVectorId(d) === getMovementVectorId(src)).map((d) => d.id),
      ...getRelatedSwapAlternatives(src, SEED_EXERCISES, r.location, kit).map((d) => d.id),
    ]);
    return SEED_EXERCISES.some(
      (d) =>
        d.id !== src.id &&
        pool.has(d.id) &&
        d.primaryMuscle === src.primaryMuscle &&
        swapMovementFitIssues(src, d, r.location, kit).every((i) => i.severity !== 'block')
    );
  });
  assert(
    avoidableWrongMuscle.length === 0,
    `A different-muscle swap is only ever offered when the library has no same-muscle option there (${wrongMuscle.length} library gaps; avoidable: ${avoidableWrongMuscle.map((r) => `${r.location} ${r.exerciseName} → ${r.pickName}`).join('; ') || 'none'})`
  );
  const calf = audit.find((r) => r.exerciseId === 'ex-standing-calf-raise' && r.location === 'home');
  assert(
    Boolean(calf && /single-leg/i.test(calf.pickName ?? '') && (calf.pickWeightKg ?? 0) <= 15),
    `Single-leg swaps count bodyweight per leg (standing calf raise ${calf?.startWeightKg} kg → ${calf?.pickName} ${calf?.pickWeightKg} kg)`
  );
  const legPress = audit.find((r) => r.exerciseId === 'ex-leg-press' && r.location === 'gym');
  assert(
    Boolean(legPress && legPress.calibration === 'EFFORT_ONLY' ? (legPress.pickWeightKg ?? 0) === 0 : true) &&
      audit.every((r) => r.calibration !== 'EFFORT_ONLY' || r.usedOwnHistory || (r.pickWeightKg ?? 0) === 0),
    'A swap that calibrates on the first set never shows a converted starting weight'
  );
  const squatAtGym = audit.find((r) => r.exerciseId === 'ex-leg-press' && r.location === 'gym');
  assert(
    Boolean(squatAtGym && squatAtGym.pickId !== 'ex-barbell-squat'),
    `Leg press is never replaced by a heavier-spine lift by default (gym pick: ${squatAtGym?.pickName})`
  );

  // 13. Exercise science register (docs/EXERCISE_SCIENCE.md): every rule names code that exists, says
  //     how strong its evidence is and where it came from, and the reviewable document is current.
  const deadCode = SCIENCE_RULES.flatMap((r) =>
    r.code.filter((ref) => {
      const [file, symbol] = ref.split('#');
      const full = path.join(process.cwd(), file);
      return !symbol || !fs.existsSync(full) || filesDeclaring(symbol, [file]).length === 0;
    })
  );
  assert(deadCode.length === 0, `Every owner named in the science register declares that symbol (missing: ${deadCode.join(', ') || 'none'})`);
  const incomplete = SCIENCE_RULES.filter((r) => !r.rule || r.sources.length === 0 || r.code.length === 0 || (r.poliquin.relation !== 'not_in_book' && !r.poliquin.note));
  assert(incomplete.length === 0, `Every science rule has a description, sources, code and (when Poliquin applies) a note (incomplete: ${incomplete.map((r) => r.id).join(', ') || 'none'})`);
  assert(new Set(SCIENCE_RULES.map((r) => r.id)).size === SCIENCE_RULES.length, 'Science rule ids are unique');
  const reviewedWithoutReviewer = SCIENCE_RULES.filter((r) => r.review.status !== 'unreviewed' && (!r.review.reviewer || !r.review.date));
  assert(reviewedWithoutReviewer.length === 0, `A reviewed science rule records who reviewed it and when (missing: ${reviewedWithoutReviewer.map((r) => r.id).join(', ') || 'none'})`);
  const readDoc = (f: string) => (fs.existsSync(path.join(process.cwd(), f)) ? fs.readFileSync(path.join(process.cwd(), f), 'utf8') : '');
  assert(
    readDoc(SCIENCE_DOC_PATH) === renderScienceMarkdown() && readDoc(SCIENCE_CSV_PATH) === renderScienceCsv(),
    `${SCIENCE_DOC_PATH} and ${SCIENCE_CSV_PATH} match the code (run \`npm run docs:science\` after changing a rule or value)`
  );

  // 14. Training block (periodization.ts): every plan and session generator follows one week table,
  //     lighter weeks cut sets not load, and the starter plans' weekly volume suits a new lifter.
  const goals: GoalPhase[] = ['Lean Bulk', 'Cut / Recomp', 'Maingain'];
  const starterPlans = goals.flatMap((goal) => (['lift3_active1', 'lift4', 'lift2'] as const).map((layout) => ({ goal, layout, plan: buildStarterPlan(goal, layout) })));
  const offBlock: string[] = [];
  for (const { goal, layout, plan } of starterPlans) {
    if (plan.phases.some((ph) => !ph.blockPhase)) offBlock.push(`${goal}/${layout}: untagged phase`);
    for (const t of plan.templates.filter((x) => x.kind !== 'active')) {
      const phase = plan.phases.find((ph) => t.week >= ph.weeks[0] && t.week <= ph.weeks[1]);
      if (phase?.blockPhase !== BLOCK_WEEKS[t.week - 1].phase) offBlock.push(`${goal}/${layout} week ${t.week}: phase ${phase?.blockPhase}`);
      for (const e of t.exercises) {
        // A base of 3 sets, or 4 where a layout gives a muscle's only lift a 4th (the 2-day back lifts); the block decides the rest.
        const allowed = [3, 4].flatMap((base) => [blockSetCount(base, t.week, { goalPhase: goal }), blockSetCount(base, t.week, { goalPhase: goal, smallMuscle: true })]);
        if (!allowed.includes(e.sets)) offBlock.push(`${goal}/${layout} week ${t.week} ${e.name}: ${e.sets} sets`);
      }
    }
    const wk = (week: number) => plan.templates.find((x) => x.week === week && x.kind !== 'active')!;
    const w4 = wk(4).exercises[0];
    const w5 = wk(5).exercises[0];
    const lo = (r: string) => parseInt(r.split('-')[0], 10);
    if (!(lo(w5.reps) < lo(w4.reps) || lo(w4.reps) <= 5)) offBlock.push(`${goal}/${layout}: heavier week reps ${w5.reps} not below ${w4.reps}`);
    const s6 = generatePlanWorkout(plan, wk(6).workoutNumber);
    const lastRir = s6.exercises[0].sets[s6.exercises[0].sets.length - 1].targetRir;
    if (s6.blockPhase !== 'realisation' || lastRir !== blockRir(6, goal).finalRir) offBlock.push(`${goal}/${layout}: week 6 session ${s6.blockPhase} RIR ${lastRir}`);
  }
  const smartWeek = (week: number) => generateSmartWorkoutSession('Push', [], SEED_EXERCISES, 'Normal', week, 'gym', [], 'Lean Bulk', 80, undefined, false);
  for (const week of [1, 4, 5, 6]) {
    const smart = smartWeek(week);
    const rir = smart.exercises[0].sets[smart.exercises[0].sets.length - 1].targetRir;
    if (smart.blockPhase !== BLOCK_WEEKS[week - 1].phase || rir !== blockRir(week).finalRir) offBlock.push(`standard split week ${week}: ${smart.blockPhase} RIR ${rir}`);
  }
  const peakSets = smartWeek(5).exercises.map((e) => e.sets.length);
  const lightSets = smartWeek(6).exercises.map((e) => e.sets.length);
  if (lightSets.some((n, i) => n !== Math.max(1, Math.round(peakSets[i] / 2)))) offBlock.push(`standard split lighter week sets ${lightSets.join(',')} vs heavier week ${peakSets.join(',')}`);
  assert(offBlock.length === 0, `Starter plans and standard split sessions follow the one training block (accumulation, intensification, realisation) (off-block: ${offBlock.join('; ') || 'none'})`);
  assert(MUSCLE_BUILDING_PLAN.phases.every((ph) => ph.blockPhase), 'The muscle plan\'s phases are tagged in the shared block model');
  // The Program page's week-by-week view reads the same block: names, rules, phase labels, position.
  const pageWeeks = buildPlanWeeks(starterPlans[0].plan, buildPlanOverview([], starterPlans[0].plan));
  const musclePageWeeks = buildPlanWeeks(MUSCLE_BUILDING_PLAN, buildPlanOverview([], MUSCLE_BUILDING_PLAN));
  assert(
    pageWeeks.length === 6 &&
      // No lifting data yet: week 1 is calibration; weeks 2–6 follow the block.
      pageWeeks[0].phaseLabel === BLOCK_PHASE_LABEL.calibration &&
      pageWeeks.slice(1).every((w, i) => w.rule === BLOCK_WEEKS[i + 1].rule && w.phaseLabel === BLOCK_PHASE_LABEL[BLOCK_WEEKS[i + 1].phase]) &&
      pageWeeks[0].status === 'current' &&
      pageWeeks.slice(1).every((w) => w.status === 'upcoming') &&
      musclePageWeeks.every((w) => w.rule === undefined && w.phaseLabel === MUSCLE_BUILDING_PLAN.phases.find((p) => p.phaseNumber === w.phaseNumber)?.shortName),
    'The Program page shows each week\'s phase and rule from the shared block, with week 1 as calibration for a new lifter (the muscle plan keeps its own phase names)'
  );
  // Responsive phase timing: suggestions only when two signals agree (or performance clearly falls),
  // one extension per run, skipping realisation only for a progressing new lifter.
  const timing = (o: Partial<Parameters<typeof assessBlockTiming>[0]>) =>
    assessBlockTiming({ activeWeek: 4, activeWeekStarted: true, sustainedLowRecovery: false, mainLiftTrends: [], alreadyExtended: false, newLifter: false, ...o })?.kind ?? 'none';
  const timingCases: [string, string, string][] = [
    ['trend rising', String(liftTrend([100, 102, 104])), 'rising'],
    ['trend falling (under 97% of best)', String(liftTrend([100, 104, 99])), 'falling'],
    ['trend flat', String(liftTrend([100, 100])), 'flat'],
    ['low recovery + 2 falling, week 4', timing({ sustainedLowRecovery: true, mainLiftTrends: ['falling', 'falling', 'rising'] }), 'early_realisation'],
    ['3 falling, no wearable', timing({ mainLiftTrends: ['falling', 'falling', 'falling'] }), 'early_realisation'],
    ['low recovery + 1 falling', timing({ sustainedLowRecovery: true, mainLiftTrends: ['falling', 'rising'] }), 'none'],
    ['week 2 never moves', timing({ activeWeek: 2, sustainedLowRecovery: true, mainLiftTrends: ['falling', 'falling', 'falling'] }), 'none'],
    ['all rising before week 5', timing({ activeWeek: 5, activeWeekStarted: false, mainLiftTrends: ['rising', 'rising'] }), 'extend_accumulation'],
    ['already extended', timing({ activeWeek: 5, activeWeekStarted: false, alreadyExtended: true, mainLiftTrends: ['rising', 'rising'] }), 'none'],
    ['week 5 already started', timing({ activeWeek: 5, activeWeekStarted: true, mainLiftTrends: ['rising', 'rising'] }), 'none'],
    ['new lifter rising before week 6', timing({ activeWeek: 6, activeWeekStarted: false, newLifter: true, mainLiftTrends: ['rising', 'rising'] }), 'skip_realisation'],
    ['experienced lifter keeps the deload', timing({ activeWeek: 6, activeWeekStarted: false, mainLiftTrends: ['rising', 'rising'] }), 'none'],
    ['low recovery keeps the deload', timing({ activeWeek: 6, activeWeekStarted: false, newLifter: true, sustainedLowRecovery: true, mainLiftTrends: ['rising', 'rising'] }), 'none'],
  ];
  const timingWrong = timingCases.filter(([, got, want]) => got !== want);
  assert(timingWrong.length === 0, `Phase timing changes follow the rules (${timingWrong.map(([n, g, w]) => `${n}: ${g} ≠ ${w}`).join('; ') || `${timingCases.length} cases`})`);
  const starter = starterPlans[0].plan;
  const timingProfile = { ...SAMPLE_DEMO_PROFILE, programType: starter.id } as UserProfile;
  const applied = applyCoachInterventionToState({
    intervention: {
      id: 'block-test',
      kind: 'block_timing',
      priority: 'high',
      surface: 'program',
      badgeLabel: 'Phase timing',
      title: 'Start realisation (deload) now',
      headline: 'Take the lighter week now',
      reason: '3 main lifts have dropped over your last few workouts.',
      rationale: '',
      ctaLabel: 'Accept',
      coachPrompt: '',
      remainingAffectedCount: 3,
      totalAffectedCount: 3,
      affectedTitles: [],
      proposedChanges: [],
      blockMove: { kind: 'early_realisation', targetWeek: 6, targetWorkoutNumber: 21 },
    },
    profile: timingProfile,
    activeWorkout: generatePlanWorkout(starter, 13),
    workouts: generateSeedWorkouts(),
    biometrics: [],
    exerciseCatalog: SEED_EXERCISES,
    bodyweightEmaKg: 82,
    readinessState: 'Normal',
    trainingPlan: starter,
  });
  const movedProfile = { ...timingProfile, ...applied.updatedProfilePatch };
  assert(
    getNextProgramWorkoutNumber(generateSeedWorkouts(), starter, movedProfile.planCycleStarts, movedProfile.planStartWorkouts) === 21 &&
      applied.updatedActiveWorkout?.programWorkoutNumber === 21 &&
      'planCycleStarts' in applied.previousProfileSnapshot &&
      'planStartWorkouts' in applied.previousProfileSnapshot,
    'Accepting a phase-timing change moves the plan to that week (week 6 starts next) and keeps what undo needs'
  );

  // Onboarding setup: Home with nothing ticked is bodyweight (the swap filter and the coach already read it
  // that way); only a profile that never set its gear keeps the old bench-and-dumbbells guess.
  const homeNothing = createOverlayForTrainingLocation('home', [], 0);
  const homeLegacy = createOverlayForTrainingLocation('home', undefined, 0);
  const homeDumbbells = createOverlayForTrainingLocation('home', ['dumbbells'], 0);
  assert(
    JSON.stringify(homeNothing?.availableEquipment) === JSON.stringify(['NONE']) &&
      Boolean(homeLegacy?.availableEquipment.includes('DUMBBELLS')) &&
      Boolean(homeDumbbells?.availableEquipment.includes('DUMBBELLS')) &&
      !homeDumbbells?.availableEquipment.includes('BENCH'),
    'Home with no gear ticked gives bodyweight sessions; ticked gear is all a home session uses'
  );

  // Home gear beyond dumbbells: a barbell and rack opens the standard barbell lifts (not specialty bars or
  // Olympic lifts), kettlebell lifts need kettlebells, and a cable machine opens the cable lifts.
  const gearLift = (name: string) => {
    const def = HOME_GEAR_CATALOG.find((e) => e.name === name);
    assert(!!def, `Home gear check: ${name} is in the catalog`);
    return def!;
  };
  const canDoAtHome = (name: string, gear: Parameters<typeof canPerformExerciseInLocation>[2]) => {
    const def = gearLift(name);
    return (
      canPerformExerciseInLocation(def, 'home', gear) &&
      isExerciseCompatibleWithOverlay(def, createOverlayForTrainingLocation('home', gear, 0))
    );
  };
  assert(
    canDoAtHome('Barbell Back Squat', ['barbell']) &&
      canDoAtHome('Barbell Bench Press', ['barbell', 'bench']) &&
      !canDoAtHome('Barbell Bench Press', ['barbell']) &&
      !canDoAtHome('Barbell Back Squat', ['dumbbells', 'bench']) &&
      !canDoAtHome('Trap Bar Deadlift', ['barbell', 'bench']) &&
      !canDoAtHome('Barbell Power Clean', ['barbell', 'bench']) &&
      canDoAtHome('Kettlebell Goblet Squat', ['kettlebells']) &&
      !canDoAtHome('Kettlebell Goblet Squat', ['dumbbells']) &&
      canDoAtHome('Lat Pulldown', ['cable']) &&
      !canDoAtHome('Lat Pulldown', ['dumbbells', 'bench', 'pullup_bar']),
    'Home gear decides home lifts: barbell and rack, kettlebells and cable machine each open only their own lifts'
  );
  assert(
    canPerformExerciseInLocation(gearLift('Trap Bar Deadlift'), 'gym') &&
      isExerciseCompatibleWithOverlay(gearLift('Kettlebell Goblet Squat'), null),
    'The gym still has every lift'
  );

  // An import on onboarding screen 1 skips the setup screen, so its own dates say how long the athlete has lifted.
  const onboardNow = new Date(2026, 11, 9, 12).getTime();
  assert(
    experienceFromHistory([], onboardNow) === 'new' &&
      experienceFromHistory(['2026-11-01'], onboardNow) === 'new' &&
      experienceFromHistory(['2026-11-01', '2025-10-01'], onboardNow) === 'intermediate' &&
      experienceFromHistory(['2023-06-01', '2026-11-01'], onboardNow) === 'experienced',
    'Experience from imported history: under 26 weeks is new, 26 weeks to 3 years is 1–3 years, 3+ years is experienced'
  );

  // Imported training data (onboarding or later) means no calibration week: week 1 is accumulation
  // and its weights come from the athlete's own numbers.
  const strongCsv = [
    'Date;Workout Name;Duration;Exercise Name;Set Order;Weight (lbs);Reps;Distance;Seconds;Notes;Workout Notes;RPE',
    '2026-11-16 07:30:00;Lower Power;55m;Squat (Barbell);1;225;5;;;;;8',
    '2026-11-16 07:30:00;Lower Power;55m;Bench Press (Barbell);1;185;5;;;;;8',
  ].join('\n');
  const maxesSheet = ['Date,Exercise,Best 1RM,Weight,Reps', '2026-11-15,Barbell Bench Press,105,92.5,5'].join('\n');
  const importedFrom = (text: string) => mergeImportedWorkouts([], parseCompetitorCsv(text, { exerciseCatalog: SEED_EXERCISES, defaultWeightUnit: 'kg' }).workouts).merged;
  const sheetState = applySpreadsheetImportToState(
    { profile: NEW_USER_PROFILE, workouts: [], biometrics: [], exercises: SEED_EXERCISES },
    parseProgramSpreadsheet(PHASE_1_BT_SPREADSHEET_CSV, { exerciseCatalog: SEED_EXERCISES } as never),
    { activateProgram: true, importHistory: true }
  );
  const importSources: [string, WorkoutSession[]][] = [
    ['Strong history', importedFrom(strongCsv)],
    ['lift-maxes sheet', importedFrom(maxesSheet)],
    ['program spreadsheet with logged sets', sheetState.workouts],
  ];
  const firstWeek = (history: WorkoutSession[]) =>
    prepareSessionForAthlete(generatePlanWorkout(starter, 1), { history, bodyweightKg: 82, readinessState: 'Normal', gender: 'male', experienceLevel: 'experienced', unit: 'kg', isProgramPlan: true });
  const noData = firstWeek([]);
  const stillCalibrating = importSources.filter(([, h]) => h.length === 0 || isCalibrationWeek(h, starter) || firstWeek(h).blockPhase === 'calibration');
  const strongBench = firstWeek(importSources[0][1]).exercises.find((e) => e.exerciseId === 'ex-bench-press')?.sets.find((st) => st.setType === 'working')?.targetWeightKg;
  const guessedBench = noData.exercises.find((e) => e.exerciseId === 'ex-bench-press')?.sets.find((st) => st.setType === 'working')?.targetWeightKg;
  assert(
    noData.blockPhase === 'calibration' && stillCalibrating.length === 0 && strongBench !== undefined && strongBench !== guessedBench,
    `Importing training data skips calibration and week 1 starts from the athlete's numbers (still calibrating: ${stillCalibrating.map(([n]) => n).join(', ') || 'none'}; bench ${guessedBench} kg estimated → ${strongBench} kg from history)`
  );

  // Program → Phase → Week → Workout: on a plan, "this week" for sets per muscle is the plan week.
  // The Program page, the finish report, the knowledge graph, the coach's answer and its context agree.
  {
    const weekProfile = { ...NEW_USER_PROFILE, programType: 'starter_4day', goalPhase: 'Lean Bulk' } as UserProfile;
    const weekPlan = buildStarterPlan('Lean Bulk', 'lift4');
    const doneOn = (n: number) => {
      const s = generatePlanWorkout(weekPlan, n);
      const day = new Date(2026, 10, 2 + n * 2, 18, 0);
      return {
        ...s,
        id: `pw-${n}`,
        date: `2026-11-${String(2 + n * 2).padStart(2, '0')}`,
        completed: true,
        completedAt: day.toISOString(),
        planId: weekPlan.id,
        programWorkoutNumber: n,
        exercises: s.exercises.map((ex) => ({
          ...ex,
          sets: ex.sets.map((st) => ({ ...st, completed: true, actualReps: st.targetReps, actualRir: 2, actualWeightKg: st.targetWeightKg || 20 })),
        })),
      } as WorkoutSession;
    };
    const sixDone = [1, 2, 3, 4, 5, 6].map(doneOn);
    const pw = activePlanWeekVolume(weekProfile, sixDone, SEED_EXERCISES);
    const week2Logged = muscleVolumeBreakdownOf(sixDone.slice(4), SEED_EXERCISES);
    const week2Planned = plannedWeeklyMuscleSets(weekPlan.templates.filter((t) => t.week === 2), SEED_EXERCISES);
    const finishedWeek1 = sessionPlanWeekSets(sixDone[3], sixDone.slice(0, 3), SEED_EXERCISES);
    const week1Logged = muscleVolumeBreakdownOf(sixDone.slice(0, 4), SEED_EXERCISES);
    const weekKg = buildAthleteKnowledgeGraph(sixDone, [], SEED_EXERCISES, weekProfile, calculateWeeklyMuscleVolume(sixDone, SEED_EXERCISES) as Record<string, number>);
    const chest = weekKg.muscleProfiles.find((m) => m.muscleKey === 'Chest');
    const chestAnswer = answerWeeklySets('how many chest sets this week', weekKg);
    const weekEnvelope = buildContextEnvelope({
      profile: weekProfile,
      activeWorkout: generatePlanWorkout(weekPlan, 7),
      workouts: sixDone,
      biometrics: [],
      exerciseCatalog: SEED_EXERCISES,
      bodyweightEmaKg: 82,
      readinessState: 'Normal',
      weeklyVolume: calculateWeeklyMuscleVolume(sixDone, SEED_EXERCISES) as Record<string, number>,
    });
    const envChest = weekEnvelope.working_state.program.week_muscle_sets?.find((m) => m.startsWith('Chest '));
    assert(
      pw?.week === 2 &&
        pw.loggedSets.Chest.total === week2Logged.Chest.total &&
        pw.loggedSets.Chest.total > 0 &&
        pw.plannedSets.Chest === week2Planned.Chest &&
        finishedWeek1?.week === 1 &&
        finishedWeek1.loggedSets.Chest.total === week1Logged.Chest.total &&
        chest?.weeklySets === pw.loggedSets.Chest.total &&
        chest?.plannedSets === pw.plannedSets.Chest &&
        chest?.planWeek === 2 &&
        chestAnswer.includes(`${pw.loggedSets.Chest.total} of ${pw.plannedSets.Chest} planned sets in week 2`) &&
        envChest === `Chest ${pw.loggedSets.Chest.total}/${pw.plannedSets.Chest}` &&
        weekEnvelope.working_state.program.phase_purpose === 'adding sets' &&
        /four weeks adding sets, a heavier week, then a lighter week/.test(weekEnvelope.working_state.program.plan_shape ?? ''),
      `Sets per muscle follow the plan week everywhere: page ${pw?.loggedSets.Chest.total}/${pw?.plannedSets.Chest} in week ${pw?.week}, finish report week ${finishedWeek1?.week}, knowledge graph ${chest?.weeklySets}/${chest?.plannedSets}, coach "${chestAnswer.split('\n')[0]}", context "${envChest}"`
    );
  }

  const trainedWeeks = buildPlanWeeks(starterPlans[0].plan, buildPlanOverview(generateSeedWorkouts(), starterPlans[0].plan));
  assert(trainedWeeks[0].phaseLabel === BLOCK_PHASE_LABEL.accumulation, `An athlete with earlier training data skips calibration (week 1: ${trainedWeeks[0].phaseLabel})`);

  // A lighter week keeps last week's weights and never becomes the anchor for the next block.
  const lbPlan = buildStarterPlan('Lean Bulk', 'lift3_active1');
  const w5t = lbPlan.templates.find((t) => t.week === 5 && t.kind !== 'active')!;
  const w6t = lbPlan.templates.find((t) => t.week === 6 && t.kind !== 'active' && t.title === w5t.title)!;
  const doneSession = (wkt: typeof w5t, date: string, kg: number) => {
    const s = generatePlanWorkout(lbPlan, wkt.workoutNumber);
    return {
      ...s,
      id: `blk-${date}`,
      date,
      completed: true,
      completedAt: `${date}T10:00:00.000Z`,
      exercises: s.exercises.map((e) => ({ ...e, sets: e.sets.map((st) => ({ ...st, completed: true, actualWeightKg: kg, targetWeightKg: kg, actualReps: e.minReps, actualRir: st.targetRir })) })),
    };
  };
  const heavy = doneSession(w5t, '2026-11-20', 100);
  const light = doneSession(w6t, '2026-11-24', 100);
  const anchor = findLastCompletedExerciseSession(heavy.exercises[0].exerciseId, [light, heavy]);
  const lighter = prepareSessionForAthlete(generatePlanWorkout(lbPlan, w6t.workoutNumber), {
    history: [heavy],
    bodyweightKg: 82,
    readinessState: 'Normal',
    gender: 'male',
    experienceLevel: 'intermediate',
    unit: 'kg',
    isProgramPlan: true,
  });
  const lighterKg = lighter.exercises[0].sets.find((st) => st.setType === 'working')?.targetWeightKg;
  assert(
    anchor?.date === '2026-11-20' && lighterKg === 100,
    `A lighter week keeps the last normal week's weight (got ${lighterKg} kg) and is never the anchor for the next weights (anchor ${anchor?.date})`
  );

  // Weekly volume: the starter plans give every muscle they train the new-lifter range over the
  // A/B rotation, and no plan week passes maximum recoverable volume.
  const volumeGaps: string[] = [];
  for (const { goal, layout, plan } of starterPlans) {
    const weeks = planWeeklyVolume(plan);
    for (let w = 1; w <= 3; w++) {
      // Weeks 2–5 (accumulation and heavier week), averaged over each two-week rotation.
      for (const k of PLAN_VOLUME_MUSCLES) {
        const lm = HYPERTROPHY_VOLUME_LANDMARKS[k];
        const avg = ((weeks[w][k] ?? 0) + (weeks[w + 1][k] ?? 0)) / 2;
        if (lm.mv > 0 && avg < lm.mv) volumeGaps.push(`${goal}/${layout} weeks ${w + 1}–${w + 2} ${k} ${avg} < ${lm.mv}`);
        if (avg > lm.mrv) volumeGaps.push(`${goal}/${layout} weeks ${w + 1}–${w + 2} ${k} ${avg} > MRV ${lm.mrv}`);
      }
    }
    // Week 6 against the week with the same A/B rotation (week 4), and against the heavier week.
    for (const k of PLAN_VOLUME_MUSCLES) if ((weeks[5][k] ?? 0) > 0 && (weeks[5][k] ?? 0) >= Math.max(weeks[3][k] ?? 0, weeks[4][k] ?? 0)) volumeGaps.push(`${goal}/${layout} lighter week ${k} not lighter`);
  }
  const musclePlanVolume = planWeeklyVolume(MUSCLE_BUILDING_PLAN);
  const untrained = PLAN_VOLUME_MUSCLES.filter((k) => HYPERTROPHY_VOLUME_LANDMARKS[k].mv > 0 && musclePlanVolume.every((v) => (v[k] ?? 0) <= 1));
  const undeclaredUntrained = untrained.filter((k) => !MUSCLE_BUILDING_PLAN.volumeNotes?.muscles.includes(k));
  assert(volumeGaps.length === 0, `Starter plans meet the new-lifter weekly-set range for every muscle and stay under maximum recoverable volume (gaps: ${volumeGaps.join('; ') || 'none'})`);
  assert(undeclaredUntrained.length === 0, `The muscle plan declares every muscle it leaves untrained (undeclared: ${undeclaredUntrained.join(', ') || 'none'})`);
  const newLifterKg = buildAthleteKnowledgeGraph(generateSeedWorkouts(), generateSeedBiometrics(), SEED_EXERCISES, { ...SAMPLE_DEMO_PROFILE, programType: 'starter_6wk', experienceLevel: 'new' } as UserProfile);
  const pushyAdvice = newLifterKg.muscleProfiles.filter((m) => /Add 2–3 sets/.test(m.recommendation));
  assert(pushyAdvice.length === 0, `On a plan, weekly-volume advice follows the plan instead of telling the athlete to add sets (${pushyAdvice.map((m) => m.displayName).join(', ') || 'none'})`);
  const offPlanStatus = newLifterKg.muscleProfiles.filter((m) => m.plannedSets === undefined || m.volumeStatus === 'below' || m.volumeStatus === 'above');
  assert(offPlanStatus.length === 0, `On a plan, every muscle's weekly status is judged against the plan's week (${offPlanStatus.map((m) => `${m.displayName} ${m.volumeStatus}`).join(', ') || 'all plan-based'})`);

  // 6. H1-12: every colour has one meaning.
  // A weight trend's badge takes the goal's direction, so the badge and the line give one verdict.
  const risingWeight = Array.from({ length: 21 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (20 - i));
    return { date: localDateString(d), bodyweightKg: 80 + i * 0.08, hrvRmssd: 0, restingHr: 0, sleepHours: 0, steps: 0, activeZoneMinutes: 0 };
  });
  const weightPolarity = (goalPhase: UserProfile['goalPhase']) => {
    const chart = buildCompositionCharts({
      biometrics: risingWeight,
      profile: { ...privateProfile, goalPhase } as UserProfile,
      fmt: { weight: (kg) => `${kg} kg`, length: (cm) => `${cm} cm` },
    }).find((c) => c.id === 'bodyweight')!;
    return filterChartByTimeline(chart, '1M').delta?.polarity;
  };
  const polarities = { bulk: weightPolarity('Lean Bulk'), cut: weightPolarity('Cut / Recomp'), lean: weightPolarity('Maingain') };
  assert(
    polarities.bulk === 'positive' && polarities.cut === 'warning' && polarities.lean === 'neutral',
    `Rising weight is progress on Build Muscle, the wrong way (amber) on Get Lean and no verdict on Stay Lean (${JSON.stringify(polarities)})`
  );
  const colourFiles = files.filter((f) => f.startsWith('src/components/') && f.endsWith('.tsx'));
  const srcOf = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8');
  const mintSelection = colourFiles.filter((f) =>
    /\b(?:selected|enabled|active|on|isSelected|telemetryEnabled)\s*\?\s*'var\(--(?:wk-accent|color-accent-primary|color-status-positive)\)'/.test(srcOf(f))
  );
  assert(mintSelection.length === 0, `Selected and on states are white, never mint (mint means progress) (mint selection in: ${mintSelection.join(', ') || 'none'})`);
  const copperOutsideSignature = colourFiles.filter((f) => !f.endsWith('NavigationBar.tsx') && /coach-accent-rgb\)/.test(srcOf(f)));
  assert(
    copperOutsideSignature.length === 0,
    `Copper is the coach's signature (sparkle, wordmark dot, coach tab), never a border or fill (copper tints in: ${copperOutsideSignature.join(', ') || 'none'})`
  );
  const trendSrc = srcOf('src/components/common/TrendChart.tsx');
  assert(!/isPositiveTrend\s*\|\|\s*scrubbing/.test(trendSrc), 'Scrubbing a chart moves a white point and never recolours the line');
  const seriesSrc = srcOf('src/services/progressSeries.ts');
  assert(
    /export type DeltaPolarity = 'positive' \| 'warning' \| 'neutral';/.test(seriesSrc),
    'Training data is never red: a change badge is progress (mint), the wrong way (amber) or no verdict'
  );
  const toolSeries = srcOf('src/components/analytics/MuscleProgressCard.tsx').match(/TOOL_SEGMENTS[\s\S]*?\];/)?.[0] ?? '';
  assert(toolSeries.length > 0 && !/wk-accent|status-positive|accent-primary/.test(toolSeries), 'Breakdown series (barbell, dumbbell, bodyweight, machine) use the slate ramp, never a status hue');
  const labelColour = colourFiles.filter((f) => /--color-set-(?:warmup|failure)/.test(srcOf(f)));
  const setRowSrc85 = srcOf('src/components/train/SetRow.tsx');
  assert(
    labelColour.length === 0 && !/status-(?:warning|danger)/.test(setRowSrc85),
    `Set-type badges (W, D, +, F*) are letters in neutral ink: the letter already says what the set is (coloured in: ${labelColour.join(', ') || 'none'})`
  );
  assert(
    COLOUR_ROLES.length === 9 && new Set(COLOUR_ROLES.map((r) => r.hex)).size === COLOUR_ROLES.length && COLOUR_ROLES.every((r) => r.use && r.never),
    `The colour roles give each hue one job, with what it is for and what it is never for (${COLOUR_ROLES.map((r) => r.role).join(', ')})`
  );

  // 5. AGENTS.md only names code that exists, so neither tool follows a dead pointer.
  const agentsMd = fs.readFileSync(path.join(process.cwd(), 'AGENTS.md'), 'utf8');
  const named = [...new Set((agentsMd.match(/`([A-Za-z_][A-Za-z0-9_]{5,})`/g) || []).map((m) => m.slice(1, -1)))];
  const notCode = new Set(['bundleRelease', 'READ_EXERCISE', 'tabular', 'treise_activities_v1', 'client_secret', 'LanguageModel', 'headstrong_']);
  const missing = named.filter(
    (n) => !notCode.has(n) && /[a-z][A-Z]|^[A-Z][A-Z_]{4,}$/.test(n) && filesDeclaring(n, files).length === 0 &&
      !files.some((f) => new RegExp(`\\b${n}\\??:\\s`).test(fs.readFileSync(path.join(process.cwd(), f), 'utf8'))) &&
      !/[A-Z_]{5,}_(SECRET|KEY)$/.test(n)
  );
  assert(missing.length === 0, `Every function or constant named in AGENTS.md exists (missing: ${missing.join(', ') || 'none'})`);
}

/** Source files (not tests) under src/ and api/, repo-relative. */
export function listSourceFiles(root: string = process.cwd()): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === '__tests__' || e.name === 'node_modules') continue;
        walk(full);
      } else if (/\.(ts|tsx)$/.test(e.name)) {
        out.push(path.relative(root, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(path.join(root, 'src'));
  walk(path.join(root, 'api'));
  return out;
}

/** Files that declare `name` as a function, const, let, class, interface or type. */
export function filesDeclaring(name: string, files: string[], root: string = process.cwd()): string[] {
  const re = new RegExp(`(?:function|const|let|var|class|interface|type)\\s+${name}\\b`);
  return files.filter((f) => re.test(fs.readFileSync(path.join(root, f), 'utf8')));
}
