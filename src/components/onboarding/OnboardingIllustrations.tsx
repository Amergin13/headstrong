import React from 'react';

/**
 * Onboarding illustrations using strictly Treise Slate (`--color-status-neutral` / `--color-text-primary`)
 * for structural maps and Positive Mint (`--color-accent-primary`) for progression milestones.
 * Info Blue (`--color-status-info`) remains reserved strictly for non-progress wearable telemetry.
 * Motion is in index.css (ob-draw, ob-pop, ob-glow) and collapses to the final frame with reduced motion.
 */

/** The plan's sessions: Day 1 ready to start, building across 6 weeks toward completion. */
export const SessionsIllustration: React.FC<{ weeks?: number; perWeek?: number }> = ({ weeks = 6, perWeek = 4 }) => {
  const cols = weeks;
  const rows = perWeek;
  const gapX = 44;
  const gapY = 40;
  const x0 = 160 - ((cols - 1) * gapX) / 2;
  const y0 = 112 - ((rows - 1) * gapY) / 2;
  const total = cols * rows;
  return (
    <svg viewBox="0 0 320 224" className="w-full h-full" role="img" aria-label={`${cols} weeks of ${rows} planned sessions leading to session ${total}`}>
      {Array.from({ length: cols }, (_, week) =>
        Array.from({ length: rows }, (_, session) => {
          const n = week * rows + session;
          const x = x0 + week * gapX;
          const y = y0 + session * gapY;
          const isFirst = n === 0;
          const isLast = week === cols - 1 && session === rows - 1;
          return (
            <g key={n}>
              <circle
                cx={x}
                cy={y}
                r={13}
                fill={isFirst ? 'var(--color-status-positive-soft)' : 'none'}
                stroke={isFirst ? 'var(--color-accent-primary)' : 'var(--color-border-strong)'}
                strokeOpacity={isFirst ? 0.9 : 0.45 + (n / Math.max(1, total - 1)) * 0.55}
                strokeWidth="2"
              />
              {(isFirst || isLast) && (
                <circle
                  className="ob-pop"
                  cx={x}
                  cy={y}
                  r={isLast ? 7 : 5}
                  fill="var(--color-accent-primary)"
                  fillOpacity={isFirst ? 1 : 0.9}
                  style={{ animationDelay: `${isFirst ? 120 : 120 + total * 24}ms` }}
                />
              )}
              {!isFirst && !isLast && (
                <circle
                  className="ob-pop"
                  cx={x}
                  cy={y}
                  r={3.5}
                  fill="var(--color-status-neutral)"
                  fillOpacity={0.28 + (n / Math.max(1, total - 1)) * 0.42}
                  style={{ animationDelay: `${100 + n * 24}ms` }}
                />
              )}
            </g>
          );
        })
      )}
      <circle
        className="ob-pop"
        cx={x0 + (cols - 1) * gapX}
        cy={y0 + (rows - 1) * gapY}
        r={19}
        fill="none"
        stroke="var(--color-accent-primary)"
        strokeWidth="2.5"
        style={{ animationDelay: `${140 + total * 24}ms` }}
      />
    </svg>
  );
};

/** Health Connect: on-device biometric signals (pulse, recovery, weight, history) flowing cleanly into Treise. */
export const HealthConnectIllustration: React.FC = () => (
  <svg viewBox="0 0 320 140" className="w-full h-full" role="img" aria-label="On-device health signals flowing into Treise">
    <defs>
      <radialGradient id="ob-hc-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="var(--color-accent-primary)" stopOpacity="0.22" />
        <stop offset="100%" stopColor="var(--color-bg-canvas)" stopOpacity="0" />
      </radialGradient>
    </defs>
    <circle className="ob-glow" cx="160" cy="70" r="56" fill="url(#ob-hc-glow)" />
    <circle cx="160" cy="70" r="40" fill="none" stroke="var(--color-border-strong)" strokeWidth="1.5" strokeDasharray="3 5" />
    <circle cx="160" cy="70" r="24" fill="var(--color-status-positive-soft)" stroke="var(--color-accent-primary)" strokeWidth="2" />
    <path
      className="ob-draw"
      d="M52 70 H118 L132 70 L142 46 L154 92 L166 56 L176 70 H268"
      fill="none"
      stroke="var(--color-accent-primary)"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      pathLength={1}
      style={{ animationDelay: '120ms', animationDuration: '680ms' }}
    />
    {[52, 268].map((cx, i) => (
      <circle
        key={cx}
        className="ob-pop"
        cx={cx}
        cy="70"
        r="5"
        fill={i === 1 ? 'var(--color-accent-primary)' : 'var(--color-status-neutral)'}
        style={{ animationDelay: `${200 + i * 420}ms` }}
      />
    ))}
  </svg>
);

