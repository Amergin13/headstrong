/**
 * Prints, as JSON, the engine's prescribed sets for each Local Test Lab scenario's workout:
 * { scenarioId: { "Exercise name": ["26x8@2", ...] } }, weights in the athlete's unit ("BW" for
 * bodyweight). scripts/verifyLocalTestCopy.mjs compares the rendered Workout tab against it, so a
 * screen that worked out its own weight, reps or reps in the tank fails `npm run qa` (H1-02).
 */
import { buildScenarioState, type LocalScenarioId } from '../src/localTest/testScenarios';
import { LB_PER_KG } from '../src/utils/units';

const ids = (process.argv.slice(2) as LocalScenarioId[]);
const out: Record<string, Record<string, string[]>> = {};
for (const id of ids) {
  const st = buildScenarioState(id);
  const lb = st.profile.weightUnit === 'lb';
  out[id] = Object.fromEntries(
    st.activeWorkout.exercises.map((ex) => [
      ex.name,
      ex.sets.map((s) => {
        const kg = s.targetWeightKg;
        const shown = kg > 0 ? String(Math.round((lb ? kg * LB_PER_KG : kg) * 10) / 10) : 'BW';
        return `${shown}x${s.targetReps ?? s.targetDurationSeconds}@${s.targetRir}`;
      }),
    ])
  );
}
process.stdout.write(JSON.stringify(out));
