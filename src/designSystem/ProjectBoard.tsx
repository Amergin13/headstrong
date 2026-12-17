import React from 'react';
import { loadProjectData } from './projectData';
import { checklistProgress, needsYou, STATUS_ORDER, type UnitStatus, type WorkUnit } from './projectModel';
import { SCIENCE_RULES, type EvidenceLevel, type ScienceArea } from '../engine/scienceRegistry';
import { LOAD_DECISION_ORDER, buildPrescriptionExamples, type PrescriptionExampleArea } from '../engine/prescriptionExamples';
import { BLOCK_WEEKS } from '../engine/periodization';

/**
 * Project page of the design-system site: the state of the release and what to do next.
 * Everything here is read from docs/RELEASE_PLAN.md, qa/status.json and docs/quality/;
 * edit those, not this page.
 */

const LOCAL_TEST_URL = 'http://localhost:5174';

const STATUS_STYLE: Record<UnitStatus, { color: string; bg: string }> = {
  Doing: { color: 'var(--color-status-warning)', bg: 'var(--color-status-warning-soft)' },
  Review: { color: 'var(--color-coach-accent)', bg: 'var(--color-bg-surface-control)' },
  Blocked: { color: 'var(--color-status-danger)', bg: 'var(--color-status-danger-soft)' },
  Next: { color: 'var(--color-status-neutral)', bg: 'var(--color-bg-surface-control)' },
  Done: { color: 'var(--color-status-positive)', bg: 'var(--color-status-positive-soft)' },
};

/** Inline markdown used in the plan: `code`, **bold** and [links](url). */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g).filter(Boolean);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith('`')) return <code key={i} className="text-white/90">{p.slice(1, -1)}</code>;
        if (p.startsWith('**')) return <strong key={i} style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>{p.slice(2, -2)}</strong>;
        const link = p.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (link) {
          const href = link[2].startsWith('#') || /^https?:/.test(link[2]) ? link[2] : `docs/${link[2]}`;
          return <a key={i} href={href} style={{ color: 'var(--color-coach-accent)' }}>{link[1]}</a>;
        }
        return <React.Fragment key={i}>{p}</React.Fragment>;
      })}
    </>
  );
}

function StatusPill({ status, note }: { status: UnitStatus; note?: string }) {
  const s = STATUS_STYLE[status];
  return (
    <span className="wk-pill shrink-0" style={{ color: s.color, background: s.bg }}>
      {note ? `${status}: ${note}` : status}
    </span>
  );
}

export function Bar({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="wk-bar" role="img" aria-label={`${done} of ${total} done`}>
      <div style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Card({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="wk-card min-w-0">
      <div className="wk-card-header">
        <h2 className="wk-title">{title}</h2>
        {aside}
      </div>
      <div className="flex flex-col gap-3 min-w-0">{children}</div>
    </section>
  );
}

function when(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function UnitRow({ unit }: { unit: WorkUnit }) {
  const done = unit.checklist.filter((c) => c.done).length;
  return (
    <details className="rounded-xl" style={{ background: 'var(--color-bg-surface-control)' }}>
      <summary className="list-none cursor-pointer p-3 flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>
              {unit.id} · {unit.priority} · {unit.useCases}
            </span>
            <p className="wk-subhead">{unit.title}</p>
          </div>
          <StatusPill status={unit.status} note={unit.statusNote} />
        </div>
        {unit.checklist.length > 0 && (
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <Bar done={done} total={unit.checklist.length} />
            </div>
            <span className="wk-caption tabular-nums" style={{ color: 'var(--color-text-muted)' }}>
              {done} of {unit.checklist.length}
            </span>
          </div>
        )}
      </summary>
      <div className="px-3 pb-3 flex flex-col gap-3 wk-caption" style={{ color: 'var(--color-text-secondary)', fontSize: 16, lineHeight: '24px' }}>
        {unit.outcome && (
          <p>
            <span className="wk-label">Outcome</span>
            <br />
            <Inline text={unit.outcome} />
          </p>
        )}
        {unit.evidence && (
          <p>
            <span className="wk-label">Where it stands</span>
            <br />
            <Inline text={unit.evidence} />
          </p>
        )}
        {unit.notes.map((n, i) => (
          <p key={i}>
            <Inline text={n} />
          </p>
        ))}
        {unit.checklist.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {unit.checklist.map((c, i) => (
              <li key={i} className="flex gap-2">
                <span aria-hidden style={{ color: c.done ? 'var(--color-status-positive)' : 'var(--color-text-muted)' }}>
                  {c.done ? '✓' : '○'}
                </span>
                <span style={{ color: c.done ? 'var(--color-text-muted)' : 'var(--color-text-primary)' }}>
                  <Inline text={c.text} />
                </span>
              </li>
            ))}
          </ul>
        )}
        {unit.doneWhen && (
          <p>
            <span className="wk-label">Done when</span>
            <br />
            <Inline text={unit.doneWhen} />
          </p>
        )}
      </div>
    </details>
  );
}


const EVIDENCE_LABEL: Record<EvidenceLevel, { text: string; color: string; bg: string }> = {
  established: { text: 'Established', color: 'var(--color-status-positive)', bg: 'var(--color-status-positive-soft)' },
  framework: { text: 'Coaching framework', color: 'var(--color-coach-accent)', bg: 'var(--color-bg-surface-control)' },
  product_estimate: { text: 'Treise estimate', color: 'var(--color-status-warning)', bg: 'var(--color-status-warning-soft)' },
};

const EXAMPLE_GROUPS: Array<{ area: PrescriptionExampleArea; title: string }> = [
  { area: 'progression', title: 'Session to session' },
  { area: 'recovery', title: 'Low recovery' },
  { area: 'block', title: 'Training block' },
  { area: 'swap', title: 'Swaps and training anywhere' },
  { area: 'warmup', title: 'Warm-ups' },
];


function TrainingRules() {
  const examples = React.useMemo(() => buildPrescriptionExamples(), []);
  const areas = React.useMemo(() => {
    const byArea = new Map<ScienceArea, typeof SCIENCE_RULES>();
    for (const r of SCIENCE_RULES) byArea.set(r.area, [...(byArea.get(r.area) ?? []), r]);
    return [...byArea.entries()];
  }, []);
  const muted = { color: 'var(--color-text-muted)' };
  const body = { fontSize: 16, lineHeight: '24px' };
  return (
    <Card title="Training rules" aside={<span className="wk-caption" style={muted}>Computed by the app's own engine</span>}>
      <p style={{ ...body, color: 'var(--color-text-secondary)' }}>
        How Treise sets weights, reps, sets and warm-ups. The examples are worked out live by the same code the app runs, and suite 85 fails if any answer changes.
      </p>

      <div className="flex flex-col gap-2">
        <p className="wk-subhead">How today's numbers are decided</p>
        <ol className="flex flex-col gap-2 list-decimal pl-5" style={body}>
          {LOAD_DECISION_ORDER.map((d, i) => (
            <li key={i}>
              <Inline text={d} />
            </li>
          ))}
        </ol>
      </div>

      <div className="flex flex-col gap-2">
        <p className="wk-subhead">The training block</p>
        <div className="flex flex-col gap-1.5">
          {BLOCK_WEEKS.map((w) => (
            <div key={w.week} className="rounded-xl px-3 py-2 flex flex-col gap-0.5" style={{ background: 'var(--color-bg-surface-control)' }}>
              <span className="wk-caption" style={muted}>
                Week {w.week} · {w.name}
              </span>
              <span style={body}>{w.description}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <p className="wk-subhead">Worked examples</p>
        {EXAMPLE_GROUPS.map((g) => (
          <div key={g.area} className="flex flex-col gap-1.5">
            <span className="wk-caption" style={muted}>{g.title}</span>
            {examples
              .filter((e) => e.area === g.area)
              .map((e) => (
                <div key={e.id} className="rounded-xl px-3 py-2 grid grid-cols-1 md:grid-cols-3 gap-1 md:gap-3" style={{ background: 'var(--color-bg-surface-control)' }}>
                  <span style={body}>{e.situation}</span>
                  <span style={{ ...body, color: 'var(--color-text-secondary)' }}>{e.lastTime}</span>
                  <span style={{ ...body, fontWeight: 600 }}>{e.today}</span>
                </div>
              ))}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <p className="wk-subhead">Every rule, with its evidence</p>
        <p className="wk-caption" style={muted}>
          From the science register. Refresh the review copy with <code className="text-white/90">npm run docs:science</code>.
        </p>
        {areas.map(([area, rules]) => (
          <details key={area} className="rounded-xl" style={{ background: 'var(--color-bg-surface-control)' }}>
            <summary className="px-3 py-2 cursor-pointer flex items-center justify-between gap-2">
              <span className="wk-subhead">{area}</span>
              <span className="wk-caption tabular-nums" style={muted}>{rules.length}</span>
            </summary>
            <div className="px-3 pb-3 flex flex-col gap-3">
              {rules.map((r) => {
                const ev = EVIDENCE_LABEL[r.evidence];
                return (
                  <div key={r.id} className="flex flex-col gap-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="wk-caption" style={muted}>{r.id}</span>
                      <span className="wk-pill" style={{ color: ev.color, background: ev.bg }}>{ev.text}</span>
                    </div>
                    <p style={{ ...body, color: 'var(--color-text-secondary)' }}>{r.rule}</p>
                    {Object.keys(r.values).length > 0 && (
                      <p className="wk-caption" style={muted}>
                        {Object.entries(r.values).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                      </p>
                    )}
                    <p className="wk-caption" style={muted}>Sources: {r.sources.join('; ')}</p>
                  </div>
                );
              })}
            </div>
          </details>
        ))}
      </div>
    </Card>
  );
}

export function ProjectBoard() {
  const { plan, qa, scienceReview, swapReview, coachEvals } = loadProjectData();
  const musts = plan.units.filter((u) => u.priority === 'Must');
  const mustsDone = musts.filter((u) => u.status === 'Done').length;
  const items = checklistProgress(plan.units);
  const waiting = needsYou(plan.units);
  const doing = plan.units.filter((u) => u.status === 'Doing' || u.status === 'Review');
  const upNext = plan.units.find((u) => u.status === 'Next');
  const lastEval = coachEvals[coachEvals.length - 1];
  const horizon = plan.horizons.find((h) => /now/i.test(h.status)) ?? plan.horizons[0];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-4 min-w-0" data-ds-project="true">
      {/* Where the release stands */}
      <section className="flex flex-col gap-3">
        <span className="wk-label">Current horizon</span>
        <h1 className="wk-display">{horizon?.name ?? 'H1'}</h1>
        {horizon && (
          <p className="wk-body" style={{ color: 'var(--color-text-secondary)' }}>
            <Inline text={horizon.what} />
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="wk-card">
            <span className="wk-label">Must units done</span>
            <p className="wk-number mt-1">
              {mustsDone} of {musts.length}
            </p>
            <div className="mt-2">
              <Bar done={mustsDone} total={musts.length} />
            </div>
          </div>
          <div className="wk-card">
            <span className="wk-label">Checklist items done</span>
            <p className="wk-number mt-1">
              {items.done} of {items.total}
            </p>
            <div className="mt-2">
              <Bar done={items.done} total={items.total} />
            </div>
          </div>
          <div className="wk-card">
            <span className="wk-label">In progress · up next</span>
            <p className="wk-subhead mt-1">{doing.length ? doing.map((u) => u.id).join(', ') : 'Nothing in progress'}</p>
            <p className="wk-caption mt-1" style={{ color: 'var(--color-text-muted)' }}>
              {upNext ? `Next: ${upNext.id} ${upNext.title}` : 'No units waiting'}
            </p>
          </div>
        </div>
        <p className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>
          From <code className="text-white/90">docs/RELEASE_PLAN.md</code> (written {plan.written}, based on {plan.basedOn}). Edit the plan, not this page.
        </p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <Card title="Needs you" aside={<span className="wk-pill">{waiting.length}</span>}>
          {waiting.length === 0 ? (
            <p className="wk-caption">Nothing is waiting on you.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {waiting.map((w, i) => (
                <li key={i} className="flex flex-col">
                  <span className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>
                    {w.unit.id} {w.unit.title}
                  </span>
                  <span style={{ fontSize: 16, lineHeight: '24px' }}>
                    <Inline text={w.item} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Quality now">
          <div className="flex flex-col gap-1">
            <span className="wk-label">Automated checks · npm run qa</span>
            {qa.qa ? (
              <>
                <p className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>
                  {when(qa.qa.at)} on {qa.qa.branch} ({qa.qa.sha})
                </p>
                <ul className="flex flex-wrap gap-2 mt-1">
                  {qa.qa.steps.map((s) => (
                    <li
                      key={s.name}
                      className="wk-pill"
                      style={{
                        color: s.result === 'passed' ? 'var(--color-status-positive)' : s.result === 'failed' ? 'var(--color-status-danger)' : 'var(--color-status-neutral)',
                        background: s.result === 'passed' ? 'var(--color-status-positive-soft)' : s.result === 'failed' ? 'var(--color-status-danger-soft)' : 'var(--color-bg-surface-control)',
                      }}
                    >
                      {s.name}: {s.result}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="wk-caption">Not run on this machine yet.</p>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <span className="wk-label">Screens · npm run qa:screens</span>
            {qa.screens ? (
              <p style={{ fontSize: 16, lineHeight: '24px' }}>
                {qa.screens.flagged.length === 0
                  ? `${qa.screens.screens} screens, none flagged`
                  : `${qa.screens.flagged.length} of ${qa.screens.screens} screens flagged`}{' '}
                · {when(qa.screens.at)} on {qa.screens.branch} ·{' '}
                <a href={qa.screens.sheet} style={{ color: 'var(--color-coach-accent)' }}>
                  open the contact sheet
                </a>
              </p>
            ) : (
              <p className="wk-caption">Not run on this machine yet.</p>
            )}
            {qa.screens?.flagged.map((f) => (
              <p key={`${f.scenario}-${f.tab}`} className="wk-caption" style={{ color: 'var(--color-status-danger)' }}>
                {f.scenario} / {f.tab}: {f.problems.join('; ')}
              </p>
            ))}
          </div>
          <div className="flex flex-col gap-1">
            <span className="wk-label">Coach against the real model · npm run eval:coach</span>
            {lastEval ? (
              <p style={{ fontSize: 16, lineHeight: '24px' }}>
                {lastEval.passed} of {lastEval.total} passed on {lastEval.model} · {when(lastEval.at)} · {coachEvals.length} run{coachEvals.length === 1 ? '' : 's'} so far
              </p>
            ) : (
              <p className="wk-caption">No runs yet.</p>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <span className="wk-label">Expert review</span>
            <p style={{ fontSize: 16, lineHeight: '24px' }}>
              Science rules: {scienceReview.reviewed} of {scienceReview.total} reviewed · Swaps: {swapReview.reviewed} of {swapReview.total} reviewed
            </p>
          </div>
        </Card>
      </div>

      <Card title="Units of work" aside={<span className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>Tap a unit for its checklist</span>}>
        {plan.order && (
          <p className="wk-caption" style={{ color: 'var(--color-text-secondary)', fontSize: 16, lineHeight: '24px' }}>
            <span className="wk-label">Order</span>
            <br />
            <Inline text={plan.order} />
          </p>
        )}
        {STATUS_ORDER.map((status) => {
          const units = plan.units.filter((u) => u.status === status);
          if (!units.length) return null;
          return (
            <div key={status} className="flex flex-col gap-2">
              <span className="wk-label">
                {status} · {units.length}
              </span>
              {units.map((u) => (
                <UnitRow key={u.id} unit={u} />
              ))}
            </div>
          );
        })}
      </Card>

      <Card title="Use cases every change is checked against">
        <p className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>
          Scenario links open the Local Test Lab; start it with <code className="text-white/90">npm run local</code>.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {plan.useCases.map((uc) => (
            <div key={uc.id} className="rounded-xl p-3 flex flex-col gap-2" style={{ background: 'var(--color-bg-surface-control)' }}>
              <div>
                <span className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>{uc.id}</span>
                <p className="wk-subhead">{uc.title}</p>
              </div>
              <p style={{ fontSize: 16, lineHeight: '24px', color: 'var(--color-text-secondary)' }}>{uc.good}</p>
              <div className="flex flex-wrap gap-1.5">
                {uc.scenarios.map((s) => (
                  <a key={s} className="wk-pill" href={`${LOCAL_TEST_URL}/?scenario=${s}`} style={{ textDecoration: 'none' }}>
                    {s}
                  </a>
                ))}
              </div>
              <p className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>Automated: {uc.automated}</p>
            </div>
          ))}
        </div>
      </Card>

      <TrainingRules />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <Card title="Release bar">
          <ol className="flex flex-col gap-2 list-decimal pl-5" style={{ fontSize: 16, lineHeight: '24px' }}>
            {plan.releaseBar.map((r, i) => (
              <li key={i}>
                <Inline text={r} />
              </li>
            ))}
          </ol>
        </Card>

        <Card title="How to work">
          <ul className="flex flex-col gap-2" style={{ fontSize: 16, lineHeight: '24px' }}>
            <li>One unit per branch: <code className="text-white/90">claude/h1-02-…</code>; the pull request title starts with <code className="text-white/90">[H1-02]</code>.</li>
            <li>Every change: <code className="text-white/90">npm run qa</code>.</li>
            <li>UI, copy or numbers: <code className="text-white/90">npm run qa:screens -- UC3</code>, then look at the contact sheet.</li>
            <li>Finishing a unit: walk its use cases on a phone with <code className="text-white/90">npm run local</code>.</li>
            <li>Release candidate: <code className="text-white/90">npm run qa:release</code> and <code className="text-white/90">npm run eval:coach</code>.</li>
            <li>Tick the unit in <code className="text-white/90">docs/RELEASE_PLAN.md</code> in the same pull request; this page follows.</li>
          </ul>
        </Card>

        <Card title="Horizons">
          <ul className="flex flex-col gap-3">
            {plan.horizons.map((h) => (
              <li key={h.name} className="flex flex-col gap-1">
                <div className="flex items-start justify-between gap-3">
                  <span className="wk-subhead">{h.name}</span>
                  <span className="wk-pill shrink-0">{h.status.split('.')[0]}</span>
                </div>
                <span style={{ fontSize: 16, lineHeight: '24px', color: 'var(--color-text-secondary)' }}>
                  <Inline text={h.what} />
                </span>
              </li>
            ))}
          </ul>
          {plan.h3Criteria.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="wk-label">H3 decision</span>
              <p className="wk-caption" style={{ color: 'var(--color-text-muted)' }}>{plan.h3Intro}</p>
              <ol className="flex flex-col gap-1 list-decimal pl-5" style={{ fontSize: 16, lineHeight: '24px' }}>
                {plan.h3Criteria.map((c, i) => (
                  <li key={i}>
                    <Inline text={c} />
                  </li>
                ))}
              </ol>
            </div>
          )}
        </Card>

        <Card title="Later">
          <ul className="flex flex-col gap-2 list-disc pl-5" style={{ fontSize: 16, lineHeight: '24px' }}>
            {plan.later.map((l, i) => (
              <li key={i}>
                <Inline text={l} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </main>
  );
}
