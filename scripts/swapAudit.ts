/**
 * Writes the swap audit for a person to review:
 *   docs/quality/swap-audit.md   summary, priority cases, every flagged swap
 *   docs/quality/swap-audit.csv  every exercise × location, with empty reviewer columns
 *
 *   npm run audit:swaps
 *
 * Uses the same rules as the app (services/swapRecommendations.ts swapMovementFitIssues /
 * swapPrescriptionFitIssues) on a demo athlete (82 kg, intermediate, demo training history).
 */
import * as fs from 'fs';
import * as path from 'path';
import { auditAllSwaps, priorityRows, SwapAuditRow, AUDIT_HOME_KIT } from '../src/engine/__tests__/swapAudit.support';
import { SWAP_MAX_SPINAL_INCREASE, SWAP_MAX_START_LOAD_RATIO } from '../src/services/swapRecommendations';

const rows = auditAllSwaps();
const out = process.env.SWAP_AUDIT_DIR || path.join(process.cwd(), 'docs/quality');
fs.mkdirSync(out, { recursive: true });

const fmtLoad = (kg?: number, reps?: number, hold?: number) =>
  hold ? `${kg ? `${kg} kg, ` : ''}${hold}s hold` : kg ? `${kg} kg × ${reps ?? '?'}` : `bodyweight or first-set calibration × ${reps ?? '?'}`;
const issuesText = (r: SwapAuditRow, severity?: 'block' | 'warn') =>
  r.issues.filter((i) => !severity || i.severity === severity).map((i) => `${i.code} (${i.detail})`).join('; ');
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

const codes = [...new Set(rows.flatMap((r) => r.issues.map((i) => i.code)))].sort();
const priority = priorityRows(rows);
const flagged = rows.filter((r) => r.issues.some((i) => i.severity === 'block'));
const lines: string[] = [];
lines.push('# Swap audit', '');
lines.push(`Generated ${new Date().toISOString().slice(0, 10)} by \`npm run audit:swaps\`. Every library exercise (${rows.length / 3}) at the gym, at home (${AUDIT_HOME_KIT.join(', ')}) and with bodyweight only: ${rows.length} swaps.`, '');
lines.push('Each swap is the app\'s recommended replacement, with the starting load the app would prescribe for a demo athlete (82 kg, intermediate, with demo training history). It is checked against the same rules the app uses:', '');
lines.push('- **Blocking:** trains a different muscle; needs kit not available there; raises the spinal-load index by more than 0.30; starts heavier than today\'s estimate without the athlete\'s own history; a timed exercise without a hold time (or the reverse).');
lines.push(`- **Warnings (a person should check):** the original muscle is only secondary; compound ↔ isolation; spinal load up by more than ${SWAP_MAX_SPINAL_INCREASE}; also loads another joint; starts below 40% of today\'s estimate; reps outside the new exercise\'s range.`);
lines.push(`- Without the athlete's own history, a swap's starting estimate is capped at ${Math.round(SWAP_MAX_START_LOAD_RATIO * 100)}% of today's planned set and rounded down to real plates.`, '');
lines.push('## Summary', '');
lines.push('| Check | Blocking | Warnings |', '|---|---|---|');
for (const c of codes) {
  lines.push(`| ${c} | ${rows.filter((r) => r.issues.some((i) => i.code === c && i.severity === 'block')).length} | ${rows.filter((r) => r.issues.some((i) => i.code === c && i.severity === 'warn')).length} |`);
}
lines.push('', `Plan swaps (exercises in the built-in 6-week plans): **${priority.length}**, with **${priority.filter((r) => r.issues.some((i) => i.severity === 'block')).length}** blocking issues. Whole library: **${flagged.length}** blocking.`, '');
lines.push('Exercise joints are inferred from names and movement patterns for all exercises; none is reviewed yet.', '');
lines.push('## Priority swaps (built-in plans, high risk first)', '');
lines.push('| Risk | Uses | Where | Exercise | Today | Swap to | Starts at | Calibration | Issues |', '|---|---|---|---|---|---|---|---|---|');
for (const r of priority) {
  lines.push(`| ${r.risk} | ${r.planUses} | ${r.location} | ${r.exerciseName} | ${fmtLoad(r.startWeightKg, r.startReps)} | ${r.pickName ?? '—'} | ${fmtLoad(r.pickWeightKg, r.pickReps, r.pickHoldSeconds)} | ${r.calibration ?? ''} | ${issuesText(r) || 'none'} |`);
}
lines.push('', '## Every blocking issue', '');
if (flagged.length === 0) lines.push('None.');
lines.push('| Where | Exercise | Swap to | Issue |', '|---|---|---|---|');
for (const r of flagged) lines.push(`| ${r.location} | ${r.exerciseName} | ${r.pickName ?? '—'} | ${issuesText(r, 'block')} |`);
lines.push('', '## How to review', '');
lines.push('Open `swap-audit.csv`, filter to your area, and fill in `reviewer_verdict` (ok / change / remove) and `reviewer_note`. Rows with verdicts can then become fixed expectations in suite 85.');
fs.writeFileSync(path.join(out, 'swap-audit.md'), `${lines.join('\n')}\n`);

const header = ['exercise_id', 'exercise', 'location', 'plan_uses', 'risk', 'today_kg', 'today_reps', 'swap_to_id', 'swap_to', 'start_kg', 'start_reps', 'start_hold_s', 'calibration', 'own_history', 'blocking', 'warnings', 'library_gaps', 'reviewer_verdict', 'reviewer_note'];
const csv = [header.join(',')];
for (const r of rows) {
  csv.push(
    [r.exerciseId, r.exerciseName, r.location, r.planUses, r.risk, r.startWeightKg, r.startReps, r.pickId, r.pickName, r.pickWeightKg, r.pickReps, r.pickHoldSeconds, r.calibration, r.usedOwnHistory ? 'yes' : 'no', issuesText(r, 'block'), issuesText(r, 'warn'), r.readiness.join('; '), '', '']
      .map(csvCell)
      .join(',')
  );
}
fs.writeFileSync(path.join(out, 'swap-audit.csv'), `${csv.join('\n')}\n`);
console.log(`Swap audit: ${rows.length} swaps, ${flagged.length} blocking (${priority.filter((r) => r.issues.some((i) => i.severity === 'block')).length} in plan swaps). Wrote ${out}/swap-audit.md and swap-audit.csv`);
