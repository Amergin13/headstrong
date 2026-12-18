/**
 * Semantic token map for dynamic React styling (non-CSS-class contexts and Chart/SVG props).
 * Mirrors `src/styles/tokens.css` Tier 2 semantic variables.
 */

export const SEMANTIC_COLOR = {
  bgCanvas: 'var(--color-bg-canvas)',
  bgSurface: 'var(--color-bg-surface)',
  bgSurfaceRaised: 'var(--color-bg-surface-raised)',
  bgSurfaceControl: 'var(--color-bg-surface-control)',
  bgScrim: 'var(--color-bg-scrim)',

  textPrimary: 'var(--color-text-primary)',
  textSecondary: 'var(--color-text-secondary)',
  textMuted: 'var(--color-text-muted)',
  textOnAccent: 'var(--color-text-on-accent)',
  textOnDanger: 'var(--color-text-on-danger)',

  borderSubtle: 'var(--color-border-subtle)',
  borderStrong: 'var(--color-border-strong)',
  borderAccent: 'var(--color-border-accent)',
  borderTrack: 'var(--color-border-track)',
  borderFocus: 'var(--color-border-focus)',
  rimHighlight: 'var(--color-rim-highlight)',

  glassRim: 'var(--color-glass-rim)',
  glassGlowStrong: 'var(--color-glass-glow-strong)',
  glassGlowSoft: 'var(--color-glass-glow-soft)',
  handleBar: 'var(--color-handle-bar)',
  shadowFloatingBar: 'var(--shadow-floating-bar)',
  shadowSheet: 'var(--shadow-sheet)',

  accentPrimary: 'var(--color-accent-primary)',

  stateSelected: 'var(--color-state-selected)',
  stateSelectedFg: 'var(--color-state-selected-fg)',
  stateSelectedSoft: 'var(--color-state-selected-soft)',

  actionPrimaryBg: 'var(--color-action-primary-bg)',
  actionPrimaryFg: 'var(--color-action-primary-fg)',
  actionSecondaryBg: 'var(--color-action-secondary-bg)',
  actionSecondaryBgRgb: 'var(--color-action-secondary-bg-rgb)',
  actionSecondaryFg: 'var(--color-action-secondary-fg)',
  actionDestructiveBg: 'var(--color-action-destructive-bg)',
  actionDestructiveFg: 'var(--color-action-destructive-fg)',
  actionDisabledBg: 'var(--color-action-disabled-bg)',
  actionDisabledFg: 'var(--color-action-disabled-fg)',

  statusPositive: 'var(--color-status-positive)',
  statusPositiveSoft: 'var(--color-status-positive-soft)',
  statusInfo: 'var(--color-status-info)',
  statusInfoSoft: 'var(--color-status-info-soft)',
  statusWarning: 'var(--color-status-warning)',
  statusWarningSoft: 'var(--color-status-warning-soft)',
  statusDanger: 'var(--color-status-danger)',
  statusDangerFill: 'var(--color-status-danger-fill)',
  statusDangerSoft: 'var(--color-status-danger-soft)',
  statusDangerFg: 'var(--color-status-danger-fg)',
  statusNeutral: 'var(--color-status-neutral)',

  iconButtonBg: 'var(--color-icon-button-bg)',
  iconButtonBgHover: 'var(--color-icon-button-bg-hover)',
  iconButtonBorder: 'var(--color-icon-button-border)',
  iconButtonFg: 'var(--color-icon-button-fg)',
  iconButtonFgHover: 'var(--color-icon-button-fg-hover)',

  macroProtein: 'var(--color-macro-protein)',
  macroCarbs: 'var(--color-macro-carbs)',
  macroFat: 'var(--color-macro-fat)',

  coachAccent: 'var(--color-coach-accent)',
  coachSurface: 'var(--color-coach-surface)',

} as const;

/**
 * The colour roles: each hue does one job, so an athlete reads a screen at a glance.
 * Status hues always travel with an arrow, icon or word, never colour alone.
 * Checked on the card surface (#2C3034) with the data-vis validator (OKLab ΔE ×100,
 * Machado 2009 colour-blind simulation): mint vs amber 10.3 for colour-blind readers, so progress and
 * the wrong way can sit side by side. Mint vs red is only 3.9 for deuteranopes, and no red that also
 * passes 4.5:1 on raised surfaces does better, so red never shares a chart or badge with mint.
 */
export const COLOUR_ROLES = [
  {
    role: 'Act and select',
    token: '--color-action-primary-bg / --color-state-selected',
    hex: '#FFFFFF',
    use: 'Primary action fill (one per view), selected option ring and check, toggles on, the chart scrub point.',
    never: 'Never mint for selection: mint means progress.',
  },
  {
    role: 'Secondary action',
    token: '--color-action-secondary-bg',
    hex: '#4B5156',
    use: 'Secondary buttons, chips and segmented controls, with white text.',
    never: 'Never coloured text on a secondary button, except the first tap of a delete (red text).',
  },
  {
    role: 'Progress',
    token: '--color-status-positive',
    hex: '#1AE3A0',
    use: 'Done sets and workouts, goal met, favourable change (▲/▼ with the amount), personal bests, a trend line that agrees with the goal, the completed share of a target.',
    never: 'Never selection, decoration, a brand flourish or a chart series that carries no verdict.',
  },
  {
    role: 'The wrong way, or take care',
    token: '--color-status-warning',
    hex: '#F5B94A',
    use: 'Unfavourable change on a badge, a trend line going the wrong way for the goal (a falling estimated max or best set), behind target, imbalance, a flagged swap, confirmations.',
    never: 'Never a label that already says what it is (a W warm-up badge, an optional lighter weight) or a whole line of text, card fill or paragraph.',
  },
  {
    role: 'Stop or error',
    token: '--color-status-danger / --color-action-destructive-bg',
    hex: '#FF8A94',
    use: 'Invalid input, failed sync, safety stops, delete (red text first, then the #B91C2E confirm fill).',
    never: 'Never training data: a falling lift is amber, not red.',
  },
  {
    role: 'Information',
    token: '--color-status-info',
    hex: '#5CB8FF',
    use: 'Where the athlete is now (the Up next pill), wearable and scale lines, steps, sleep, heart rate, a device connecting.',
    never: 'Never progress, a verdict or anything that can be pressed.',
  },
  {
    role: "The coach's signature",
    token: '--color-coach-accent',
    hex: '#F29468',
    use: "The wordmark dot, the coach tab and the sparkle on anything the coach wrote.",
    never: 'Never a border, fill or status: copper sits within ΔE 15 of amber and red.',
  },
  {
    role: 'Protein, carbs and fat',
    token: '--color-macro-protein / --color-macro-carbs / --color-macro-fat',
    hex: '#7B6EF2 / #15969E / #EE7BF5',
    use: 'A dot beside the word and the bar under it, on Nutrition only. They say which macro it is, never how it is going.',
    never: 'Never on text, or without the word beside it. Never a verdict: past a target is said in words.',
  },
  {
    role: 'Neutral data',
    token: '--color-text-primary / --color-status-neutral / --color-border-strong',
    hex: '#F5F8FB / #BCC3C8 / #4B5156',
    use: 'Flat lines or lines with no verdict, breakdown series (equipment), Example shapes, tracks.',
    never: 'Never a status hue for a series that is only an identity.',
  },
] as const;

