import React from 'react';
import { MovementStandardsReport } from '../../services/movementStandards';
import type { StrengthPillar } from '../../engine/types';
import { formatSentenceCase } from '../../utils/typography';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { StandardsRadar } from './ProgressOverviewCards';

interface StrengthLevelsCardProps {
  report: MovementStandardsReport;
  /** The Strength card's summary on Progress, so this card reads as that card opened up. Omitted in calibration week. */
  insight?: string;
  /** The exercises logged for a movement (list items), shown under its standard; null when there are none. */
  exercisesFor?: (pillar: StrengthPillar) => React.ReactNode;
  /** Only these movements, without the profile shape (the coach showing one lift's standard). */
  pillars?: StrengthPillar[];
}

/**
 * Progress → Strength → Standards: the Strength card opened up (diagnostic card, ds-card-archetypes).
 * The same profile shape and summary as the card on Progress, then each movement's level against its
 * strength standard and the exercises logged for it. Kilgore (ExRx) tables for squat, deadlift, bench and
 * press by sex, bodyweight and age; Poliquin's chin-up ratio for pulling; rows have no published standard.
 * The method (allometric index, tested or estimated, population caveats) is coach-only. Built by
 * buildMovementStandards (services/movementStandards.ts).
 */
export const StrengthLevelsCard: React.FC<StrengthLevelsCardProps> = ({ report, insight, exercisesFor, pillars }) => {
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

  return (
    <section aria-label="Strength standards" className="wk-card w-full text-left">
      <div className="wk-card-header">
        <h2 className="wk-h1">Strength standards</h2>
      </div>
      <p className="wk-caption">Compared with {report.tableLabel} at your bodyweight.</p>

      {!pillars && (
        <div className="flex justify-center mt-3">
          <StandardsRadar report={report} />
        </div>
      )}

      {insight && !pillars && (
        <div className="mt-4 pt-4 border-t" style={hairline}>
          <CoachSummaryText text={insight} swapKey={insight} />
        </div>
      )}

      <ul className="flex flex-col mt-4" aria-label="Standard for each movement">
        {levels.map((l) => {
          const exercises = exercisesFor?.(l.pillar) ?? null;
          const rated = l.source !== 'none';
          // Rows have no published standard: they show only when there are rows to list.
          if (!rated && !exercises) return null;
          const level = !rated ? 'No standard' : l.logged && l.tier ? `${l.tier} ${l.subDivision}` : 'Not logged';
          return (
            <li key={l.pillar} className="border-t pt-5 pb-2" style={hairline}>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="wk-title min-w-0">{formatSentenceCase(l.name)}</h3>
                <span
                  className="wk-title tabular-nums shrink-0"
                  style={{ color: rated && l.logged ? 'var(--color-text-primary)' : 'var(--color-text-muted)' }}
                >
                  {level}
                </span>
              </div>
              {rated && l.logged && (
                <>
                  <div
                    className="wk-bar mt-2"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={l.next ? l.progress ?? 0 : 100}
                    aria-label={l.next ? `${l.name}: ${l.progress ?? 0}% of the way to ${l.next}` : `${l.name}: top of the standard`}
                  >
                    <div style={{ width: `${l.next ? l.progress ?? 0 : 100}%` }} />
                  </div>
                  <p className="wk-caption mt-2">
                    {l.next ? `${l.progress ?? 0}% of the way to ${l.next}` : 'Top of the standard'}
                  </p>
                </>
              )}
              {exercises && (
                <ul className="wk-object-rows mt-2" aria-label={`${formatSentenceCase(l.name)} exercises`}>
                  {exercises}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};
