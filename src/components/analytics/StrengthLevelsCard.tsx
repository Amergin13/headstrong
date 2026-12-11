import React from 'react';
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
  /** The one lift a movement's level comes from (an object row); null when there is none. */
  liftFor?: (level: MovementLevel) => React.ReactNode;
  /** Only these movements, without the profile shape (the coach showing one lift's standard). */
  pillars?: StrengthPillar[];
  /** Picks the female or male statue for each movement. */
  athleteSex?: Gender;
}


/**
 * Progress → Strength → Standards: the Strength card opened up (diagnostic card, ds-card-archetypes).
 * First the profile shape and summary, as on the card on Progress; then each movement in its own card:
 * its level against its strength standard, the estimated max that reaches the next level, and the one
 * lift the level comes from. Every exercise is on the Exercises view. Kilgore (ExRx) tables for squat,
 * deadlift, bench and press by sex, bodyweight and age; Poliquin's chin-up ratio for pulling; rows have
 * no published standard. The method (allometric index, tested or estimated, population caveats) is
 * coach-only. Built by buildMovementStandards (services/movementStandards.ts).
 */
export const StrengthLevelsCard: React.FC<StrengthLevelsCardProps> = ({ report, insight, liftFor, pillars, athleteSex }) => {
  const units = useUnits();
  const hairline = { borderColor: 'var(--color-border-subtle)' };
  const levels = pillars ? report.levels.filter((l) => pillars.includes(l.pillar)) : report.levels;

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
    const lift = liftFor?.(l) ?? null;
    const rated = l.source !== 'none';
    // Rows have no published standard: they show only when there is a row to show.
    if (!rated && !lift) return null;
    const level = !rated ? 'No standard' : l.logged && l.tier ? `${l.tier} ${l.subDivision}` : 'Not logged';
    const withBodyweight = l.pillar === 'Vertical Pull' ? ' with bodyweight' : '';
    const statue = rated ? standardStatue(l.pillar, athleteSex) : undefined;
    return (
      <section key={l.pillar} aria-label={`${formatSentenceCase(l.name)} standard`} className="wk-card w-full text-left overflow-hidden">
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
            <h3 className="wk-label">{formatSentenceCase(l.name)}</h3>
            <p
              className="wk-title tabular-nums mt-1"
              style={{ color: rated && l.logged ? 'var(--color-text-primary)' : 'var(--color-text-muted)' }}
            >
              {level}
            </p>
            {rated && l.logged && (
              <>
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
                <p className="wk-caption mt-2">
                  {l.next && l.nextKg
                    ? `An estimated max of ${units.format(l.nextKg)}${withBodyweight} reaches ${l.next}.`
                    : 'Top of the standard.'}
                </p>
              </>
            )}
          </div>
        </div>
        {lift && (
          <ul className="wk-object-rows mt-2 border-t" style={hairline} aria-label={`Where your ${formatSentenceCase(l.name).toLowerCase()} level comes from`}>
            {lift}
          </ul>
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
