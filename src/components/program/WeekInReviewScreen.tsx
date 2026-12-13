import React from 'react';
import { formatSentenceCase } from '../../utils/typography';
import { triggerHaptic } from '../../utils/haptics';
import type { WeeklySummary } from '../../services/weeklySummary';
import { CoachSummaryText } from '../common/CoachSummaryText';
import { BigNumber } from '../train/WorkoutFinishScreen';

/**
 * The Week in review (H1-19), opened from its card on Program, the Sunday reminder (?tab=program&review=current) or
 * the coach. The workout finish screen's layout for a week: the workouts and hard sets, the week's records, the
 * weeks of the block and what comes next. Every figure is from buildWeeklySummary (src/services/weeklySummary.ts).
 */
interface WeekInReviewScreenProps {
  summary: WeeklySummary;
  onDone: () => void;
  /** Opens the coach about next week's training days. */
  onAdjustNextWeek?: () => void;
}

export const WeekInReviewScreen: React.FC<WeekInReviewScreenProps> = ({ summary, onDone, onAdjustNextWeek }) => {
  const s = summary;
  const change = s.hardSetsChange === undefined || s.hardSetsChange === 0 ? undefined : `${s.hardSetsChange > 0 ? '+' : '−'}${Math.abs(s.hardSetsChange)} on last week`;
  const most = Math.max(1, ...s.trend.map((t) => t.hardSets));
  const heroLines = [s.musclesLine, s.phaseLine].filter((l): l is string => Boolean(l));
  const kept = s.records.every((r) => r.kind === 'kept');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${s.title}, ${s.dates}`}
      className="wk fixed inset-0 z-50 overflow-y-auto"
      style={{
        backgroundColor: 'var(--color-bg-canvas)',
        backgroundImage: 'linear-gradient(180deg, rgb(var(--color-bg-surface-rgb) / 0.28) 0%, transparent 46%)',
      }}
    >
      <div className="relative mx-auto w-full max-w-md min-h-full px-4 pt-12 pb-6">
        <span className="wk-label block">{s.dates}</span>
        <h2 className="wk-page-title mt-1">{s.title}</h2>

        {/* 1. The week: workouts and hard sets, then the muscles on target and the phase. */}
        <section className="wk-card mt-5" aria-label="Your week">
          <div className="wk-card-header">
            <h3 className="wk-title">{s.headline}</h3>
          </div>
          <div className="flex gap-14">
            {/* The workouts figure only under a streak headline; otherwise the headline already says it. */}
            {/ in a row$/.test(s.headline) && (
              <div>
                <p className="wk-label" style={{ color: 'var(--wk-muted)' }}>
                  Workouts
                </p>
                <BigNumber value={`${s.workoutsDone}/${s.workoutsPlanned}`} />
              </div>
            )}
            <div>
              <p className="wk-label" style={{ color: 'var(--wk-muted)' }}>
                Hard sets
              </p>
              <BigNumber value={`${s.hardSets}`} unit={change} />
            </div>
          </div>
          {heroLines.length > 0 && (
            <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
              <CoachSummaryText text={heroLines.join('\n')} splitBy="lines" swapKey={`review-hero-${s.weekStart}`} />
            </div>
          )}
        </section>

        {/* 2. Personal bests and new strength levels; in a short week with none, the strength that was kept. */}
        {s.records.length > 0 && (
          <section className="wk-card mt-3" aria-labelledby="week-records-title">
            <div className="wk-card-header">
              <h3 id="week-records-title" className="wk-title">
                {kept ? 'Strength kept' : 'Personal bests and milestones'}
              </h3>
            </div>
            <ul className="flex flex-col">
              {s.records.map((r, i) => (
                <li
                  key={`${r.kind}-${r.name}`}
                  className={`flex items-baseline justify-between gap-3 py-3 ${i > 0 ? 'border-t' : ''}`}
                  style={{ borderColor: 'var(--color-border-subtle)' }}
                >
                  <div className="min-w-0">
                    <p className="wk-meta-title">{formatSentenceCase(r.name)}</p>
                    <p className="wk-caption">{r.detail}</p>
                  </div>
                  <span className="wk-number shrink-0 text-right">{r.value}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 3. Hard sets each week of the block, then the weight pace. */}
        {(s.trend.length > 0 || s.paceLine) && (
          <section className="wk-card mt-3" aria-labelledby="week-trend-title">
            <div className="wk-card-header">
              <h3 id="week-trend-title" className="wk-title">
                Hard sets by week
              </h3>
            </div>
            {s.trend.length > 0 && (
              <ul className="flex flex-col gap-3" aria-label="Hard sets each week">
                {s.trend.map((t) => (
                  <li key={t.label} className="flex items-center gap-3">
                    <span className="wk-caption w-20 shrink-0" style={t.current ? { color: 'var(--color-text-primary)' } : undefined}>
                      {t.label}
                    </span>
                    <div className="wk-bar flex-1" aria-hidden="true">
                      <div style={{ width: `${Math.round((t.hardSets / most) * 100)}%`, opacity: t.current ? 1 : 0.55 }} />
                    </div>
                    <span className="wk-number w-8 shrink-0 text-right">{t.hardSets}</span>
                  </li>
                ))}
              </ul>
            )}
            {s.paceLine && (
              <p className="wk-body mt-4 pt-4 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
                {s.paceLine}
              </p>
            )}
          </section>
        )}

        {/* 4. Next week: the muscles below target and the next workout. */}
        {(s.next || s.belowTargetLine) && (
          <section className="wk-card mt-3" aria-labelledby="week-next-title">
            <div className="wk-card-header">
              <h3 id="week-next-title" className="wk-title">
                Next week
              </h3>
            </div>
            <CoachSummaryText
              text={[s.next, s.belowTargetLine].filter(Boolean).join('\n')}
              splitBy="lines"
              swapKey={`review-next-${s.weekStart}`}
            />
          </section>
        )}

        <div className="flex items-stretch gap-3 mt-5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('success');
              onDone();
            }}
            className="wk-button flex-1 px-3 text-center"
            style={{ background: 'var(--color-action-primary-bg)', color: 'var(--color-action-primary-fg)' }}
          >
            Done
          </button>
          {onAdjustNextWeek && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onAdjustNextWeek();
              }}
              className="wk-btn-secondary flex-1 min-h-[48px] px-3 justify-center"
            >
              Adjust next week
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
