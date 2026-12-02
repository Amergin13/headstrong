/**
 * Renders the exercise science register (engine/scienceRegistry.ts) for review:
 *   docs/EXERCISE_SCIENCE.md         every rule, grouped by area, with live values
 *   docs/quality/science-review.csv  one row per rule, with empty reviewer columns
 * Used by scripts/scienceDoc.ts (`npm run docs:science`) and by suite 85 (the files must match).
 * No dates in the output, so the check only fails when the science changes.
 */
import { LOAD_DECISION_ORDER, buildPrescriptionExamples } from '../prescriptionExamples';
import { EvidenceLevel, PoliquinRelation, SCIENCE_RULES, ScienceRule } from '../scienceRegistry';
import { HYPERTROPHY_VOLUME_LANDMARKS, getGoalAdaptedVolumeRange } from '../hypertrophyVolume';
import { buildStarterPlan } from '../starterPlan';
import { MUSCLE_BUILDING_PLAN, TrainingPlan } from '../muscleBuildingProgram';
import { BLOCK_WEEKS } from '../periodization';
import { plannedWeeklyMuscleSets } from '../../services/storage';
import { SEED_EXERCISES } from '../../services/seedData';
import { GoalPhase } from '../types';

/** Muscles shown in the plan volume tables (weekly-volume keys). */
export const PLAN_VOLUME_MUSCLES = Object.keys(HYPERTROPHY_VOLUME_LANDMARKS);

/** Built-in plans whose weekly volume is published and checked (suite 85). */
export function builtInPlansForVolume(): { label: string; plan: TrainingPlan; goal: GoalPhase }[] {
  return [
    { label: 'Starter plan, 3 lifts + 1 active day, build muscle', plan: buildStarterPlan('Lean Bulk', 'lift3_active1'), goal: 'Lean Bulk' },
    { label: 'Starter plan, 4 lifts, build muscle', plan: buildStarterPlan('Lean Bulk', 'lift4'), goal: 'Lean Bulk' },
    { label: 'Starter plan, 3 lifts + 1 active day, lose fat', plan: buildStarterPlan('Cut / Recomp', 'lift3_active1'), goal: 'Cut / Recomp' },
    { label: 'Starter plan, 3 lifts + 1 active day, stay lean', plan: buildStarterPlan('Maingain', 'lift3_active1'), goal: 'Maingain' },
    { label: '6-week muscle plan', plan: MUSCLE_BUILDING_PLAN, goal: 'Lean Bulk' },
  ];
}

/** Planned weekly hard sets per muscle, week 1–6. */
export function planWeeklyVolume(plan: TrainingPlan): Record<string, number>[] {
  return [1, 2, 3, 4, 5, 6].map((week) => plannedWeeklyMuscleSets(plan.templates.filter((t) => t.week === week), SEED_EXERCISES));
}

function planVolumeSection(): string[] {
  const out = [
    '## Plan volume by week',
    '',
    'Weekly hard sets each built-in plan prescribes per muscle, counted exactly like logged sets (1 for the main muscle, 0.5 for helpers). The last row is the new-lifter range for that muscle. Suite 85 checks that the starter plans reach that range for every muscle they train, averaged over the two-week A/B rotation, and never pass the maximum recoverable volume.',
    '',
  ];
  const header = `| Week | ${PLAN_VOLUME_MUSCLES.map((k) => HYPERTROPHY_VOLUME_LANDMARKS[k].displayName).join(' | ')} |`;
  for (const { label, plan, goal } of builtInPlansForVolume()) {
    out.push(`### ${label}`, '', header, `|---|${PLAN_VOLUME_MUSCLES.map(() => '---').join('|')}|`);
    planWeeklyVolume(plan).forEach((v, i) => {
      const phase = plan.phases.find((p) => i + 1 >= p.weeks[0] && i + 1 <= p.weeks[1])?.blockPhase ?? BLOCK_WEEKS[i].phase;
      out.push(`| ${i + 1} (${phase}) | ${PLAN_VOLUME_MUSCLES.map((k) => v[k] ?? 0).join(' | ')} |`);
    });
    out.push(`| New-lifter range | ${PLAN_VOLUME_MUSCLES.map((k) => { const r = getGoalAdaptedVolumeRange(k, goal, 'new'); return `${r.minSets}–${r.maxSets}`; }).join(' | ')} |`);
    if (plan.volumeNotes) out.push('', `Note: ${plan.volumeNotes.note}`);
    out.push('');
  }
  return out;
}

export const SCIENCE_DOC_PATH = 'docs/EXERCISE_SCIENCE.md';
export const SCIENCE_CSV_PATH = 'docs/quality/science-review.csv';

const EVIDENCE_LABEL: Record<EvidenceLevel, string> = {
  established: 'Established research or standard formula',
  framework: 'Coaching framework (sensible; exact numbers not measured per athlete)',
  product_estimate: 'Treise estimate (needs expert review)',
};

const POLIQUIN_LABEL: Record<PoliquinRelation, string> = {
  from_poliquin: 'Taken from Poliquin',
  aligned: 'Same idea as Poliquin',
  updated_since: 'Poliquin covered this; later research changed it',
  not_in_book: 'Not covered by the book',
};

const codeLink = (ref: string) => {
  const [file, symbol] = ref.split('#');
  return `[\`${symbol}\`](../${file})`;
};

function ruleSection(r: ScienceRule): string[] {
  const out = [`### ${r.id}`, '', r.rule, ''];
  const values = Object.entries(r.values);
  if (values.length) {
    out.push('| Value | Now |', '|---|---|');
    for (const [k, v] of values) out.push(`| ${k} | ${v} |`);
    out.push('');
  }
  out.push(`- **Evidence:** ${EVIDENCE_LABEL[r.evidence]}`);
  out.push(`- **Sources:** ${r.sources.join('; ')}`);
  out.push(`- **Poliquin:** ${POLIQUIN_LABEL[r.poliquin.relation]}${r.poliquin.note ? `. ${r.poliquin.note}` : ''}`);
  out.push(`- **Code:** ${r.code.map(codeLink).join(', ')}`);
  out.push(`- **Review:** ${r.review.status}${r.review.reviewer ? ` by ${r.review.reviewer}` : ''}${r.review.date ? ` (${r.review.date})` : ''}${r.review.notes ? `. ${r.review.notes}` : ''}`);
  out.push('');
  return out;
}

export function renderScienceMarkdown(rules: ScienceRule[] = SCIENCE_RULES): string {
  const count = (e: EvidenceLevel) => rules.filter((r) => r.evidence === e).length;
  const reviewed = rules.filter((r) => r.review.status === 'reviewed').length;
  const lines: string[] = [
    '# Treise exercise science',
    '',
    '<!-- Generated by `npm run docs:science` from src/engine/scienceRegistry.ts. Do not edit by hand: change the register (and the code it points to), then regenerate. Suite 85 fails if this file is stale. -->',
    '',
    'Every rule the app uses to estimate strength, set weights, count volume, judge recovery, compare lifts and choose swaps. Values are read from the code that uses them, so this page always matches the app.',
    '',
    `**${rules.length} rules.** ${count('established')} established, ${count('framework')} coaching framework, ${count('product_estimate')} Treise estimates. **${reviewed} reviewed** by a qualified person so far.`,
    '',
    'How The Poliquin Principles holds up against current research, and where Treise follows it, is in [science/poliquin-principles-assessment.md](science/poliquin-principles-assessment.md).',
    '',
    '## How to review',
    '',
    'Open [quality/science-review.csv](quality/science-review.csv), fill in `reviewer_verdict` (ok / change / remove) and `reviewer_note`, and send it back. Agreed changes go into the code and the register in one change; the rule\'s `review` field then records who reviewed it and when.',
    '',
    '| Evidence | Meaning |',
    '|---|---|',
    ...(Object.keys(EVIDENCE_LABEL) as EvidenceLevel[]).map((e) => `| ${e} | ${EVIDENCE_LABEL[e]} |`),
    '',
  ];
  if (rules === SCIENCE_RULES) lines.push(...decisionFlowSection());
  const areas = [...new Set(rules.map((r) => r.area))];
  for (const area of areas) {
    lines.push(`## ${area}`, '');
    for (const r of rules.filter((x) => x.area === area)) lines.push(...ruleSection(r));
  }
  if (rules === SCIENCE_RULES) lines.push(...planVolumeSection());
  return `${lines.join('\n').trimEnd()}\n`;
}

const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export function renderScienceCsv(rules: ScienceRule[] = SCIENCE_RULES): string {
  const header = ['id', 'area', 'rule', 'values', 'evidence', 'sources', 'poliquin', 'poliquin_note', 'code', 'review_status', 'reviewer_verdict', 'reviewer_note'];
  const rows = rules.map((r) =>
    [
      r.id,
      r.area,
      r.rule,
      Object.entries(r.values).map(([k, v]) => `${k}: ${v}`).join('; '),
      r.evidence,
      r.sources.join('; '),
      r.poliquin.relation,
      r.poliquin.note,
      r.code.join('; '),
      r.review.status,
      '',
      '',
    ]
      .map(csvCell)
      .join(',')
  );
  return `${[header.join(','), ...rows].join('\n')}\n`;
}

/** How the rules combine for one exercise, and the worked examples suite 85 checks. */
function decisionFlowSection(): string[] {
  const cell = (x: string) => x.replace(/\|/g, '\\|');
  return [
    "## How today's numbers are decided",
    '',
    ...LOAD_DECISION_ORDER.map((step, i) => `${i + 1}. ${step}`),
    '',
    '### Worked examples',
    '',
    'Computed by the app\'s own code (`src/engine/prescriptionExamples.ts`); suite 85 fails if any answer changes.',
    '',
    '| Situation | Last time | Today | Rule |',
    '|---|---|---|---|',
    ...buildPrescriptionExamples().map((e) => `| ${cell(e.situation)} | ${cell(e.lastTime)} | ${cell(e.today)} | ${e.rule} |`),
    '',
  ];
}
