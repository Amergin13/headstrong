import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import type { MovementLevel, MovementStandardsReport } from '../../services/movementStandards';
import { useUnits } from '../../utils/unitsContext';
import type { Gender, StrengthPillar } from '../../engine/types';
import { fadedStudyStyle, standardStatue } from '../common/Header';
import { formatSentenceCase } from '../../utils/typography';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { StandardsRadar } from './ProgressOverviewCards';

interface StrengthLevelsCardProps {
  report: MovementStandardsReport;
  /** The Strength card's summary on Progress, so this card reads as that card opened up. Omitted in calibration week. */
  insight?: string;
  /** Every lift that counts toward a movement's level, best first (object rows), shown when the card is opened. */
  liftsFor?: (level: MovementLevel) => React.ReactNode[];
  /** Only these movements, without the profile shape (the coach showing one lift's standard). */
  pillars?: StrengthPillar[];
  /** Picks the female or male statue for each movement. */
  athleteSex?: Gender;
}


/**
 * Progress → Strength → Standards: the Strength card opened up (diagnostic card, ds-card-archetypes).
 * First the profile shape and summary, as on the card on Progress; then each movement in its own card
 * (H1-11): the level as the eyebrow, the movement as the header (Squat, Deadlift…), then two lines: the lift the
 * estimated max comes from (the standard lift, else the next best stands in) and what reaches the next level.
 * Opening the card lists the related exercises. Kilgore (ExRx) tables for squat,
 * deadlift, bench and press by sex, bodyweight and age; Poliquin's chin-up ratio for pulling; rows have
 * no published standard. The method (allometric index, tested or estimated, population caveats) is
 * coach-only. Built by buildMovementStandards (services/movementStandards.ts).
 */
export const StrengthLevelsCard: React.FC<StrengthLevelsCardProps> = ({ report, insight, liftsFor, pillars, athleteSex }) => {
  const units = useUnits();
  const hairline = { borderColor: 'var(--color-border-subtle)' };
  const levels = pillars ? report.levels.filter((l) => pillars.includes(l.pillar)) : report.levels;
  const [openPillars, setOpenPillars] = useState<StrengthPillar[]>([]);

  if (!report.levels.some((l) => l.logged)) {
    return (
      <section aria-label="Strength standards" className="wk-card w-full text-left">
        <div className="wk-card-header">
          <h2 className="wk-h1">Strength standards</h2>
        </div>
        <p className="wk-body">
          No squat, deadlift, bench press, overhead press or chin-up logged yet, so no lift has a standard to compare with.
        </p>
      </section>
    );
  }

  const movementCards = levels.map((l) => {
    const lifts = liftsFor?.(l) ?? [];
    const rated = l.source !== 'none';
    // Rows have no published standard: they show only when there is a row to show.
    if (!rated && lifts.length === 0) return null;
    const level = !rated ? 'No standard' : l.logged && l.tier ? `${l.tier} ${l.subDivision}` : 'Not logged';
    const withBodyweight = l.includesBodyweight ? ' with bodyweight' : '';
    const statue = standardStatue(l.pillar, athleteSex);
    const movement = formatSentenceCase(l.name);
    // The lift the standard benchmarks (back squat, deadlift…); rows, with none, show their best row.
    // Named for the movement; line 1 names the lift the number comes from (the standard lift, else the next best).
    const header = l.standardName;
    const line1 =
      l.logged && l.e1rmKg > 0
        ? `${l.bestFrom ? `${formatSentenceCase(l.bestFrom)}: estimated` : 'Estimated'} max ${units.formatPrecise(l.e1rmKg)}${withBodyweight}.`
        : undefined;
    const line2 = !rated
      ? 'Rows have no published standard.'
      : !l.logged
      ? `Log a ${(l.standardLift ?? movement).toLowerCase()} to see your level.`
      : l.next && l.nextKg
      ? `${units.format(l.nextKg)} reaches ${l.next}, ${units.formatPrecise(Math.max(0, l.nextKg - l.e1rmKg))} more.`
      : 'Top of the standard.';
    const open = openPillars.includes(l.pillar);
    return (
      <section key={l.pillar} aria-label={`${movement} standard`} className="wk-card w-full text-left overflow-hidden">
        <div className={statue ? 'relative isolate' : undefined}>
          {/* The lift's statue faded into the right, behind the level (visual interest only, no data). */}
          {statue && (
            <img
              src={statue}
              alt=""
              aria-hidden="true"
              className="absolute object-cover pointer-events-none"
              style={fadedStudyStyle('var(--space-4)', '46%')}
            />
          )}
          <div style={statue ? { maxWidth: '62%' } : undefined}>
            <span className="wk-label block">{level}</span>
            <h3 className="wk-title mt-1">{header}</h3>
            {rated && l.logged && (
              <div
                className="wk-bar mt-3"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={l.next ? l.progress ?? 0 : 100}
                aria-label={l.next ? `${l.name}: ${l.progress ?? 0}% of the way to ${l.next}` : `${l.name}: top of the standard`}
              >
                <div style={{ width: `${l.next ? l.progress ?? 0 : 100}%` }} />
              </div>
            )}
            <div className="mt-3">
              <CoachSummaryText text={line1 ? `${line1}\n${line2}` : line2} splitBy="lines" />
            </div>
          </div>
        </div>
        {lifts.length > 0 && (
          <div className="mt-3 pt-1 border-t" style={hairline}>
            <button
              type="button"
              aria-expanded={open}
              aria-label={`${lifts.length} ${movement.toLowerCase()} ${lifts.length === 1 ? 'lift counts' : 'lifts count'} toward this level. ${open ? 'Hide' : 'Show'} them`}
              onClick={() => {
                triggerHaptic('light');
                setOpenPillars((o) => (o.includes(l.pillar) ? o.filter((p) => p !== l.pillar) : [...o, l.pillar]));
              }}
              className="w-full text-left flex items-center justify-between gap-2 min-h-[44px]"
            >
              <span className="wk-label">Related exercises</span>
              <span className="flex items-center gap-2 shrink-0">
                <span className="wk-meta-title tabular-nums" style={{ color: 'var(--color-text-primary)' }}>
                  {lifts.length}
                </span>
                {open ? (
                  <ChevronUp className="w-4 h-4" style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4" style={{ color: 'var(--color-text-secondary)' }} aria-hidden="true" />
                )}
              </span>
            </button>
            {open && (
              <ul className="wk-object-rows" aria-label={`Exercises related to your ${header.toLowerCase()} level`}>
                {lifts}
              </ul>
            )}
          </div>
        )}
      </section>
    );
  });

  if (pillars) return <>{movementCards}</>;

  return (
    <>
      <section aria-label="Strength standards" className="wk-card w-full text-left">
        <div className="wk-card-header">
          <h2 className="wk-h1">Strength standards</h2>
        </div>
        <p className="wk-caption">Compared with {report.tableLabel} at your bodyweight.</p>
        <div className="flex justify-center mt-3">
          <StandardsRadar report={report} />
        </div>
        {insight && (
          <div className="mt-4 pt-4 border-t" style={hairline}>
            <CoachSummaryText text={insight} swapKey={insight} />
          </div>
        )}
      </section>
      {movementCards}
    </>
  );
};
