import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, Minus } from 'lucide-react';
import { MovementStandardsReport, LIFT_SHORT_NAME } from '../../services/movementStandards';
import {
  GoalRing,
  GoalsSummary,
  PersonalBest,
  SingleGoalSummary,
  buildGoalCardSummaries,
  cacheGoalsSummary,
  generateGoalsSummary,
  getCachedGoalsSummary,
} from '../../services/progressOverview';
import { AthleteGoal, repsAt } from '../../services/athleteGoals';
import { ProgressPoint } from '../../services/progressSeries';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { CardDrillInButton, HeaderActionButton } from '../common/Header';
import { triggerHaptic } from '../../utils/haptics';
import { formatSentenceCase } from '../../utils/typography';
import { useUnits } from '../../utils/unitsContext';
import { isOnDeviceModelReady } from '../../services/onDeviceModel';

const shortLiftName = (name: string) => name.replace(/\s*\([^)]*\)/g, '').replace(/^(Barbell|Dumbbell|DB|Cable|Machine)\s+/i, '').trim();

/** A governed summary's text: the checked model version when ready, otherwise its fact-based fallback. */
export function useGoalSummaryText(summary: GoalsSummary, active: boolean): string {
  const key = `${summary.systemPrompt ?? ''}|${summary.facts.join('|')}`;
  const [written, setWritten] = useState<string | null>(() => getCachedGoalsSummary(summary));
  useEffect(() => {
    const cached = getCachedGoalsSummary(summary);
    setWritten(cached);
    if (cached || !active || summary.sparse) return;
    let cancelled = false;
    // Settle debounce prevents burning model calls while swiping past intermediate goal slides.
    const timer = setTimeout(() => {
      (async () => {
        if (cancelled || !(await isOnDeviceModelReady())) return;
        const answer = await generateGoalsSummary(summary);
        if (!answer || cancelled) return;
        cacheGoalsSummary(summary, answer);
        setWritten(answer);
      })().catch(() => undefined);
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active]);
  return written ?? summary.fallback;
}

/** The first sentence of a summary: each goal card carries one line of text; the drill-in says the rest. */
const firstSentence = (text: string) => text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text;

/** Done-so-far dots (sessions this week, reps at a weight). */
const GoalDots: React.FC<{ filled: number; total: number; label: string }> = ({ filled, total, label }) => (
  <div className="flex flex-wrap gap-2 mt-3" role="img" aria-label={label}>
    {Array.from({ length: total }, (_, i) => (
      <span key={i} className="w-4 h-4 rounded-full" style={{ background: i < filled ? 'var(--wk-accent)' : 'var(--wk-pill)' }} />
    ))}
  </div>
);

const GoalFigure: React.FC<{ value: string; unit: string }> = ({ value, unit }) => (
  <p className="wk-display">
    {value}
    <span className="wk-caption ml-2">{unit}</span>
  </p>
);

/** Each goal shows its own data: the week in dots and 12 weeks of bars, the signs, reps toward a level, or a target. */
const GoalData: React.FC<{ goal?: AthleteGoal; ring: GoalRing }> = ({ goal, ring }) => {
  const units = useUnits();
  const m = goal?.measure;
  if (!goal || !m) {
    return <p className="wk-body" style={{ color: 'var(--wk-muted)' }}>{ring.detail}</p>;
  }
  if (m.type === 'frequency') {
    const left = Math.max(0, m.perWeek - m.thisWeek);
    const tallest = Math.max(m.perWeek, ...m.weeks.map((w) => w.sessions));
    return (
      <>
        <GoalFigure value={`${m.thisWeek}/${m.perWeek}`} unit={left > 0 ? `this week · ${left} to go by Sunday` : 'this week · done'} />
        <GoalDots filled={Math.min(m.thisWeek, m.perWeek)} total={m.perWeek} label={`${m.thisWeek} of ${m.perWeek} sessions done this week`} />
        {/* Sessions in each of the last weeks against the target line. */}
        <div
          className="relative flex items-end gap-1 mt-5"
          style={{ height: 56 }}
          role="img"
          aria-label={`Sessions in each of the last ${m.weeks.length} weeks: ${m.weeks.map((w) => w.sessions).join(', ')}. The target is ${m.perWeek}.`}
        >
          <div
            className="absolute left-0 right-0"
            style={{ bottom: `${(m.perWeek / tallest) * 100}%`, borderTop: '1px dashed var(--color-border-strong)' }}
            aria-hidden="true"
          />
          {m.weeks.map((w) => (
            <div key={w.start} className="flex-1 flex flex-col justify-end h-full" aria-hidden="true">
              <div
                className="rounded"
                style={{
                  height: `${Math.max(w.sessions > 0 ? 8 : 3, (w.sessions / tallest) * 100)}%`,
                  background: w.hit ? 'var(--wk-accent)' : w.current ? 'var(--color-text-primary)' : 'var(--wk-pill)',
                }}
              />
            </div>
          ))}
        </div>
        <p className="wk-caption mt-2">
          {m.streakWeeks} {m.streakWeeks === 1 ? 'week' : 'weeks'} in a row · {m.weeksHit} {m.weeksHit === 1 ? 'week' : 'weeks'} at {m.perWeek}
        </p>
      </>
    );
  }
  if (m.type === 'body') {
    return (
      <>
        <ul className="flex flex-col" aria-label="The signs this goal is judged on">
          {m.signs.map((sign, i) => (
            <li
              key={sign.id}
              className="flex items-center gap-3 py-2"
              style={{ borderTop: i === 0 ? undefined : '1px solid var(--color-border-subtle)' }}
            >
              <span
                className="w-5 h-5 rounded-full inline-flex items-center justify-center shrink-0"
                style={{
                  background: sign.met === true ? 'var(--color-status-positive)' : sign.met === false ? 'var(--color-bg-surface-control)' : 'transparent',
                  border: sign.met === null ? '1px solid var(--color-border-strong)' : '1px solid transparent',
                }}
                aria-hidden="true"
              >
                {sign.met === true ? (
                  <Check className="w-3 h-3" style={{ color: 'var(--color-text-on-accent)' }} strokeWidth={3} />
                ) : sign.met === false ? (
                  <Minus className="w-3 h-3" style={{ color: 'var(--color-text-secondary)' }} strokeWidth={3} />
                ) : null}
              </span>
              <span className="min-w-0 flex-1 flex flex-col">
                <span className="wk-subhead">{sign.label}</span>
                <span className="wk-caption" style={{ color: sign.met === null ? 'var(--color-text-muted)' : undefined }}>
                  {sign.met === null ? 'Not measured' : sign.short}
                </span>
              </span>
            </li>
          ))}
        </ul>
        {m.expectation && <p className="wk-caption mt-2">{m.expectation}</p>}
      </>
    );
  }
  if (m.type === 'reps') {
    const at = repsAt(m, (kg) => units.format(kg));
    return (
      <>
        <GoalFigure value={`${m.currentReps}/${m.targetReps}`} unit={`reps ${at}`} />
        <GoalDots filled={Math.min(m.currentReps, m.targetReps)} total={m.targetReps} label={`${m.currentReps} of ${m.targetReps} reps ${at}`} />
        <p className="wk-caption mt-3">
          {m.currentLevel} → {m.level} · estimated max {units.formatPrecise(m.e1rmKg)}
        </p>
      </>
    );
  }
  if (m.type === 'load') {
    return (
      <>
        <GoalFigure value={units.formatPrecise(Math.max(0, m.targetE1rmKg - m.e1rmKg)).split(' ')[0]} unit={`${units.unit} to go on your estimated max`} />
        <div className="wk-bar mt-4" role="progressbar" aria-valuemin={0} aria-valuemax={m.targetE1rmKg} aria-valuenow={m.e1rmKg} aria-label={`Estimated max ${units.formatPrecise(m.e1rmKg)} of ${units.formatPrecise(m.targetE1rmKg)}`}>
          <div style={{ width: `${Math.min(100, (m.e1rmKg / Math.max(1, m.targetE1rmKg)) * 100)}%` }} />
        </div>
        <p className="wk-caption mt-3">
          {m.currentLevel} → {m.level} · estimated max {units.formatPrecise(m.e1rmKg)} of {units.formatPrecise(m.targetE1rmKg)}
        </p>
      </>
    );
  }
  // A target the athlete set: current against target.
  const byWeight = m.metric === 'weight';
  const show = (n: number) => (byWeight ? units.format(n).split(' ')[0] : n.toLocaleString());
  const unit = byWeight ? units.unit : m.metric === 'steps' ? 'steps today' : 'reps in one set';
  return (
    <>
      <GoalFigure value={`${show(m.best)}/${show(m.target)}`} unit={unit} />
      {m.metric === 'reps' && m.target <= 30 ? (
        <GoalDots filled={Math.min(m.best, m.target)} total={m.target} label={`${m.best} of ${m.target} reps`} />
      ) : (
        <div className="wk-bar mt-4" role="progressbar" aria-valuemin={0} aria-valuemax={m.target} aria-valuenow={m.best} aria-label={`${show(m.best)} of ${show(m.target)} ${unit}`}>
          <div style={{ width: `${Math.min(100, (m.best / Math.max(1, m.target)) * 100)}%` }} />
        </div>
      )}
    </>
  );
};

const GoalSlideCard: React.FC<{
  ring: GoalRing;
  goal?: AthleteGoal;
  cardSummary: SingleGoalSummary;
  active: boolean;
  index: number;
  total: number;
  onOpenGoal: (id: string) => void;
}> = ({ ring, goal, cardSummary, active, index, total, onOpenGoal }) => {
  const summaryText = firstSentence(useGoalSummaryText(cardSummary, active));
  // Gradient clue: a mint wash from the top that reaches further the closer the goal is to done.
  const share = goal ? Math.min(1, Math.max(0, goal.progressPct / 100)) : 0;
  const wash = goal?.achieved ? 70 : Math.round(12 + share * 48);
  return (
    <article
      role="group"
      aria-roledescription="slide"
      aria-label={`Goal ${index + 1} of ${total}: ${ring.title}`}
      className="wk-card shrink-0 snap-center flex flex-col gap-4 text-left"
      style={{
        width: '100%',
        background: `linear-gradient(180deg, var(--color-status-positive-soft) 0%, var(--wk-card) ${wash}%)`,
        willChange: 'transform',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="wk-label block" style={{ color: 'var(--wk-muted)' }}>
            {cardSummary.categoryLabel}
          </span>
          {/* The page title already names the main goal, so its card asks what the Program page asks. */}
          <h3 className="wk-title mt-1">{goal?.measure.type === 'body' ? 'Is it working?' : ring.title}</h3>
        </div>
        <CardDrillInButton onClick={() => onOpenGoal(ring.id)} label={`${ring.title}. Open this goal`} />
      </div>
      <div>
        <GoalData goal={goal} ring={ring} />
      </div>
      <CoachSummaryText text={summaryText} swapKey={`${ring.id}:${summaryText}`} splitBy="sentences" />
    </article>
  );
};

/** Neighbouring cards turn away and shrink, like a 3D carousel; reduced motion keeps them flat. */
const DEPTH_ROTATE_DEG = 32;
const DEPTH_SCALE = 0.06;
const DEPTH_FADE = 0.45;
/** Vertical room in the track for the cards' turn (px, each side). */
const TRACK_PAD_Y = 8;

export const GoalsHero: React.FC<{
  rings: GoalRing[];
  summary: GoalsSummary;
  goals?: AthleteGoal[];
  cardSummaries?: SingleGoalSummary[];
  onOpenGoal: (id: string) => void;
}> = ({ rings, goals, cardSummaries, onOpenGoal }) => {
  const slides = useMemo(
    () => cardSummaries ?? buildGoalCardSummaries(goals ?? [], rings),
    [cardSummaries, goals, rings]
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useMemo(
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    []
  );

  useEffect(() => {
    if (activeIndex >= rings.length) {
      setActiveIndex(Math.max(0, rings.length - 1));
    }
  }, [activeIndex, rings.length]);

  /** Turns each card by its distance from the centre and returns the card nearest it. */
  const applyDepth = (): number => {
    const track = trackRef.current;
    if (!track) return 0;
    const mid = track.scrollLeft + track.clientWidth / 2;
    let nearest = 0;
    let best = Infinity;
    Array.from(track.children).forEach((el, i) => {
      const card = el as HTMLElement;
      const d = (card.offsetLeft + card.offsetWidth / 2 - mid) / Math.max(1, card.offsetWidth);
      if (Math.abs(d) < best) {
        best = Math.abs(d);
        nearest = i;
      }
      if (reduceMotion) return;
      const k = Math.max(-1, Math.min(1, d));
      // Hinged on the edge nearest the centre, so a neighbour turns away but still peeks in.
      card.style.transformOrigin = k > 0 ? 'left center' : 'right center';
      card.style.transform = `rotateY(${(-k * DEPTH_ROTATE_DEG).toFixed(2)}deg) scale(${(1 - Math.abs(k) * DEPTH_SCALE).toFixed(3)})`;
      card.style.opacity = `${(1 - Math.abs(k) * DEPTH_FADE).toFixed(3)}`;
    });
    // The track is as tall as the card in front, so a taller neighbour leaves no gap below a short one.
    const front = track.children[nearest] as HTMLElement | undefined;
    if (front) track.style.height = `${front.offsetHeight + TRACK_PAD_Y * 2}px`;
    return nearest;
  };

  useLayoutEffect(() => {
    applyDepth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rings.length]);

  // A card's text can change after it renders (the checked model line replaces the fallback).
  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => applyDepth());
    Array.from(track.children).forEach((card) => observer.observe(card));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rings.length]);


  const goTo = (index: number) => {
    const clamped = Math.max(0, Math.min(rings.length - 1, index));
    const track = trackRef.current;
    const card = track?.children[clamped] as HTMLElement | undefined;
    if (track && card) {
      track.scrollTo({ left: card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
    setActiveIndex(clamped);
    triggerHaptic('light');
  };

  const handleScroll = () => {
    const nearest = applyDepth();
    if (nearest !== activeIndex) setActiveIndex(nearest);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' && activeIndex < rings.length - 1) {
      e.preventDefault();
      goTo(activeIndex + 1);
    } else if (e.key === 'ArrowLeft' && activeIndex > 0) {
      e.preventDefault();
      goTo(activeIndex - 1);
    }
  };

  if (rings.length === 0) return null;
  const goalById = new Map((goals ?? []).map((g) => [g.id, g]));

  return (
    <section
      aria-labelledby="goals-title"
      aria-roledescription="carousel"
      className="pt-4 -mx-4"
      onKeyDown={handleKeyDown}
    >
      <h2 id="goals-title" className="sr-only">
        Goals
      </h2>

      <div
        ref={trackRef}
        onScroll={handleScroll}
        tabIndex={0}
        className="relative flex items-start gap-3 overflow-x-auto snap-x snap-mandatory no-scrollbar focus:outline-none"
        style={{
          paddingLeft: '9%',
          paddingRight: '9%',
          paddingTop: TRACK_PAD_Y,
          paddingBottom: TRACK_PAD_Y,
          scrollPaddingInline: '9%',
          perspective: 1100,
          boxSizing: 'border-box',
          transition: reduceMotion ? undefined : 'height 240ms ease-out',
        }}
      >
        {rings.map((ring, idx) => (
          <GoalSlideCard
            key={ring.id}
            ring={ring}
            goal={goalById.get(ring.id)}
            cardSummary={slides[idx]}
            active={idx === activeIndex}
            index={idx}
            total={rings.length}
            onOpenGoal={onOpenGoal}
          />
        ))}
      </div>

      {rings.length > 1 && (
        <div className="flex items-center justify-center gap-1 mt-1" role="tablist" aria-label="Choose a goal">
          {rings.map((ring, idx) => {
            const isSelected = idx === activeIndex;
            const isAchieved = Boolean(goalById.get(ring.id)?.achieved);
            return (
              <button
                key={ring.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-label={`Goal ${idx + 1}: ${ring.title}`}
                onClick={() => goTo(idx)}
                className="min-w-[28px] min-h-[44px] flex items-center justify-center focus:outline-none"
              >
                <span
                  aria-hidden="true"
                  className="transition-all"
                  style={{
                    width: isSelected ? 20 : 6,
                    height: 6,
                    borderRadius: 9999,
                    background: isSelected
                      ? isAchieved
                        ? 'var(--color-status-positive)'
                        : 'var(--color-text-primary)'
                      : 'var(--color-border-track)',
                  }}
                />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};

export const OverviewCard: React.FC<{
  title: string;
  opens: string;
  onOpen: () => void;
  children?: React.ReactNode;
}> = ({ title, opens, onOpen, children }) => (
  <section aria-label={title} className="wk-card w-full text-left">
    <div className="wk-card-header">
      <h2 className="wk-title">
        {title}
      </h2>
      <CardDrillInButton
        onClick={onOpen}
        label={`${title}. Open ${opens}`}
      />
    </div>
    {children}
  </section>
);

interface StatFigure {
  value: string;
  unit?: string;
  note?: string;
}

interface Stat extends StatFigure {
  label: string;
  /** A change flag that belongs to this figure, shown right under it. */
  flag?: React.ReactNode;
  /** A second figure a tap turns the first over to, with what each side says aloud. */
  flip?: StatFigure & { frontSpoken: string; backSpoken: string };
}

const statValueClass = (value: string) => (value.length > 6 ? 'wk-subhead tabular-numbers' : 'wk-number');

const statValue = (figure: StatFigure) => (
  <>
    {figure.value}
    {figure.unit && <span className="wk-caption ml-1">{figure.unit}</span>}
  </>
);

export const StatRow: React.FC<{
  stats: Stat[];
  sentenceLabels?: boolean;
  /** Without the usual space above, when the row sits in a container that spaces its own children. */
  flush?: boolean;
}> = ({ stats, sentenceLabels = false, flush = false }) => {
  const [turned, setTurned] = useState<Record<string, boolean>>({});
  // A flag under one figure makes its column taller; the figures then line up from the top, not the bottom.
  const valueTop = stats.some((s) => s.flag) ? 'pt-1' : 'mt-auto pt-1';
  return (
    <dl
      className={`grid gap-3 ${flush ? '' : 'mt-4'}`}
      style={{ gridTemplateColumns: `repeat(${Math.min(3, Math.max(1, stats.length))}, minmax(0, 1fr))` }}
    >
      {stats.map((s) => (
        <div key={s.label} className="relative min-w-0 flex flex-col">
          <dt className={sentenceLabels ? 'wk-meta-title' : 'wk-label'} style={{ overflowWrap: 'anywhere' }}>
            {s.label}
          </dt>
          {/* Value and note sit together at the bottom, so a wrapped label never knocks a column out of line. */}
          {s.flip ? (
            <dd className="mt-auto pt-1">
              <button
                type="button"
                data-flip
                data-turned={Boolean(turned[s.label])}
                className="wk-flip"
                aria-label={turned[s.label] ? s.flip.backSpoken : s.flip.frontSpoken}
                onClick={() => {
                  triggerHaptic('light');
                  setTurned((prev) => ({ ...prev, [s.label]: !prev[s.label] }));
                }}
              >
                {/* Both sides share one cell, so turning never changes the card's height. */}
                <span className="wk-flip-turn">
                  {[s, s.flip].map((side, i) => (
                    <span key={i} className={`wk-flip-side${i ? ' wk-flip-back' : ''}`}>
                      <span className={`${statValueClass(side.value)} block`}>{statValue(side)}</span>
                      {side.note && <span className="wk-caption block mt-1">{side.note}</span>}
                    </span>
                  ))}
                </span>
              </button>
            </dd>
          ) : (
            <>
              <dd
                className={`${statValueClass(s.value)} ${valueTop}`}
              >
                {statValue(s)}
              </dd>
              {s.flag ? (
                <>
                  {s.note && s.note.trim() && <dd className="wk-caption mt-1">{s.note}</dd>}
                  <dd className="mt-1">{s.flag}</dd>
                </>
              ) : (
                s.note && <dd className="wk-caption mt-1">{s.note}</dd>
              )}
            </>
          )}
        </div>
      ))}
    </dl>
  );
};

export const Sparkline: React.FC<{
  points: ProgressPoint[];
  label: string;
  positiveProgress?: boolean;
  tone?: 'progress' | 'telemetry';
}> = ({
  points,
  label,
  positiveProgress = false,
  tone = 'progress',
}) => {
  if (points.length < 2) return null;
  const W = 300;
  const H = 110;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => 6 + (i / (points.length - 1)) * (W - 18);
  const y = (v: number) => H - 12 - ((v - min) / span) * (H - 24);
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${(max === min ? H / 2 : y(p.value)).toFixed(1)}`).join(' ');
  const lastX = x(points.length - 1);
  const lastY = max === min ? H / 2 : y(values[values.length - 1]);
  const strokeColor = positiveProgress
    ? 'var(--color-accent-primary)'
    : tone === 'telemetry'
    ? 'var(--color-status-info)'
    : 'var(--color-text-primary)';
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} style={{ width: 136, height: 48 }} className="shrink-0">
      <line x1={lastX} x2={lastX} y1={4} y2={H - 4} stroke="var(--color-border-strong)" strokeWidth={1.5} strokeDasharray="3 5" />
      <path d={d} fill="none" stroke={strokeColor} strokeOpacity={0.85} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lastX} cy={lastY} r={6} fill="var(--color-text-primary)" />
    </svg>
  );
};

/** Short lift names (movementStandards.ts LIFT_SHORT_NAME). */
export const RADAR_SHORT_NAME = LIFT_SHORT_NAME;

export const StandardsRadar: React.FC<{
  report: MovementStandardsReport;
  variant?: 'overview' | 'detail';
}> = ({ report, variant = 'overview' }) => {
  const rated = report.levels.filter((l) => l.source !== 'none');
  if (rated.length < 3) return null;
  const size = variant === 'detail' ? 340 : 320;
  const centre = size / 2;
  const radius = variant === 'detail' ? 104 : 96;
  const score = (l: (typeof rated)[number]) => (l.logged && l.step !== undefined ? Math.min(100, l.step * 5 + ((l.progress ?? 0) / 100) * 5) : 0);
  const point = (i: number, r: number) => {
    const angle = -Math.PI / 2 + (i / rated.length) * Math.PI * 2;
    return [centre + Math.cos(angle) * r, centre + Math.sin(angle) * r] as const;
  };
  const polygon = (r: (i: number) => number) => rated.map((_, i) => point(i, r(i)).map((n) => n.toFixed(1)).join(',')).join(' ');
  const described = rated
    .map((l) => `${RADAR_SHORT_NAME[l.pillar] ?? l.name}: ${l.logged && l.tier ? `${l.tier} ${l.subDivision}` : 'not logged yet'}`)
    .join('. ');
  return (
    <svg
      viewBox={`0 16 ${size} ${size - 40}`}
      role="img"
      aria-label={`Strength standards. ${described}`}
      style={{ width: variant === 'detail' ? 280 : 248, height: variant === 'detail' ? 240 : 220, maxWidth: '100%' }}
      className="shrink-0 mx-auto"
    >
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <polygon
          key={f}
          points={polygon(() => radius * f)}
          fill="none"
          stroke={variant === 'detail' ? 'var(--color-border-strong)' : 'var(--color-border-track)'}
          strokeDasharray={variant === 'detail' ? '2 3' : undefined}
          strokeWidth={1}
        />
      ))}
      {rated.map((_, i) => {
        const [px, py] = point(i, radius);
        return <line key={i} x1={centre} y1={centre} x2={px} y2={py} stroke="var(--color-border-subtle)" strokeWidth={1} />;
      })}
      <polygon
        points={polygon((i) => (score(rated[i]) / 100) * radius)}
        fill="rgb(var(--color-accent-primary-rgb) / 0.2)"
        stroke="var(--color-accent-primary)"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      {rated.map((l, i) => {
        const [px, py] = point(i, (score(l) / 100) * radius);
        const [lx, ly] = point(i, radius + 30);
        return (
          <g key={l.pillar}>
            {l.logged && <circle cx={px} cy={py} r={3.5} fill="var(--color-accent-primary)" />}
            <text
              x={lx}
              y={ly}
              textAnchor="middle"
              dominantBaseline="middle"
              fill="var(--color-text-secondary)"
              className="wk-meta-title"
            >
              {RADAR_SHORT_NAME[l.pillar] ?? l.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

/**
 * Progress → Strength: the levels chart, personal bests and the strength insight. Shown on the
 * Progress overview and framed by the website embed (src/embed/main.tsx).
 */
export const StrengthOverviewCard: React.FC<{
  onOpen: () => void;
  /** Week 1 of a plan: levels and the insight wait for logged weights. */
  calibrating: boolean;
  hasBodyweight: boolean;
  report: MovementStandardsReport;
  trophies: PersonalBest[];
  insight: string;
}> = ({ onOpen, calibrating, hasBodyweight, report, trophies, insight }) => {
  const units = useUnits();
  return (
    <OverviewCard title="Strength" opens="your strength standards, balance and personal bests" onOpen={onOpen}>
      {calibrating && (
        <p className="wk-body mt-2 max-w-prose">
          Calibration week: you are finding your starting weights. Your strength standards start from what you log this week.
        </p>
      )}
      {/* Your level on each main lift as one shape; each lift's level is on the Strength screen. */}
      {calibrating ? null : hasBodyweight && report.levels.some((l) => l.logged && l.source !== 'none') ? (
        <div className="flex justify-center mt-3">
          <StandardsRadar report={report} />
        </div>
      ) : (
        <p className="wk-body mt-3 max-w-prose">
          {hasBodyweight
            ? 'No squat, deadlift, bench press, overhead press or chin-up logged yet, so no lift has a standard to compare with.'
            : 'Strength standards compare what you lift with your bodyweight, and no weigh-in is logged yet.'}
        </p>
      )}
      {trophies.length > 0 && (
        <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
          <span className="wk-label">Personal bests</span>
          <StatRow
            sentenceLabels
            stats={trophies.map((b) => {
              // Three across: the weight on one line and the reps under it, so the columns line up.
              const label = formatSentenceCase(shortLiftName(b.exerciseName));
              const best = b.isBodyweight
                ? { label, value: `${b.reps}`, unit: 'reps' }
                : { label, value: units.format(b.weightKg, false), unit: units.unit, note: `${b.reps} reps` };
              if (b.e1rmKg <= 0) return best;
              // A tap turns the best set over to the estimated max.
              const max = `${units.toDisplayPrecise(b.e1rmKg)}`;
              const counted = b.includesBodyweight ? ', with bodyweight' : '';
              return {
                ...best,
                flip: {
                  value: max,
                  unit: units.unit,
                  note: 'Estimated max',
                  frontSpoken: `${label} personal best: ${best.value} ${best.unit}${best.note ? `, ${best.note}` : ''}. Show estimated max`,
                  backSpoken: `${label} estimated max: ${max} ${units.unit}${counted}. Show personal best`,
                },
              };
            })}
          />
        </div>
      )}
      {!calibrating && (
        <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
          <CoachSummaryText text={insight} swapKey={insight} />
        </div>
      )}
    </OverviewCard>
  );
};

/** A drill-in page's header: the round back button (HeaderActionButton, like every nav button) and a centred title. */
export const DetailHeader: React.FC<{ title: string; onBack: () => void }> = ({ title, onBack }) => (
  <header className="relative flex items-center justify-center pt-2 min-h-[44px]">
    <HeaderActionButton icon={ChevronLeft} label="Back to Progress" onClick={onBack} className="absolute left-0" />
    <h1 className="wk-nav-title">{title}</h1>
  </header>
);
