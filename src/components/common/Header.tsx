import React, { useEffect, useState } from 'react';
import { Check, ChevronRight, MoreHorizontal, X, type LucideIcon } from 'lucide-react';
import { Gender, UserProfile, ReadinessState, StrengthPillar } from '../../engine/types';
import { triggerHaptic } from '../../utils/haptics';

export interface HeaderActionButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'onClick' | 'aria-label'> {
  icon: LucideIcon;
  /** The spoken name, and the tooltip unless `title` is given. */
  label: string;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  /** Keeps the tap from reaching a card that is itself tappable. */
  stopPropagation?: boolean;
}

/**
 * The one circular icon button for the top right of every card and sheet (open `>`, more `...`,
 * close `X`): a 36px circle, an 18px icon at a 1.75 stroke, and a 44px tap target (`.wk-icon-button`).
 */
export const HeaderActionButton = React.forwardRef<HTMLButtonElement, HeaderActionButtonProps>(
  ({ icon: Icon, label, title, onClick, stopPropagation = false, className = '', ...rest }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={title ?? label}
      className={`wk-icon-button ${className}`.trim()}
      {...rest}
      onClick={(e) => {
        if (stopPropagation) e.stopPropagation();
        triggerHaptic('light');
        onClick?.(e);
      }}
    >
      <span className="wk-icon-button-face">
        <Icon className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />
      </span>
    </button>
  )
);
HeaderActionButton.displayName = 'HeaderActionButton';

/** A HeaderActionButton that takes a photo, or picks one, and hands over the file (a food photo). */
export const PhotoInputButton: React.FC<{ icon: LucideIcon; label: string; onFile: (file: File) => void }> = ({ icon, label, onFile }) => {
  const input = React.useRef<HTMLInputElement>(null);
  return (
    <>
      <HeaderActionButton icon={icon} label={label} onClick={() => input.current?.click()} />
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </>
  );
};

/**
 * A Forged Bronze study faded into the right of a surface (H1-18): edge to edge through the surface's padding
 * (`bleed`), fading out to the left and the bottom, behind the text. The parent sets `relative isolate`, and
 * the surface clips it (`overflow-hidden`). Used by suggestions and the strength standard cards.
 */
export const fadedStudyStyle = (bleed: string, width = '44%'): React.CSSProperties => ({
  zIndex: -1,
  top: `calc(-1 * ${bleed})`,
  right: `calc(-1 * ${bleed})`,
  height: `calc(100% + 2 * ${bleed})`,
  width,
  objectPosition: '40% 30%',
  WebkitMaskImage: 'linear-gradient(to right, transparent, black 55%), linear-gradient(to top, transparent, black 35%)',
  WebkitMaskComposite: 'source-in',
  maskImage: 'linear-gradient(to right, transparent, black 55%), linear-gradient(to top, transparent, black 35%)',
  maskComposite: 'intersect',
});

export interface CardDrillInButtonProps {
  onClick: () => void;
  label: string;
  title?: string;
  stopPropagation?: boolean;
}

/** The `>` that opens a card's detail: a HeaderActionButton. */
export const CardDrillInButton: React.FC<CardDrillInButtonProps> = ({
  onClick,
  label,
  title,
  stopPropagation = false,
}) => (
  <HeaderActionButton icon={ChevronRight} label={label} title={title} onClick={onClick} stopPropagation={stopPropagation} />
);

export interface OverflowMenuItem {
  id: string;
  label: string;
  detail?: string;
  trailing?: string;
  icon?: React.ReactNode;
  role?: 'menuitem' | 'menuitemradio';
  checked?: boolean;
  title?: string;
  ariaLabel?: string;
  sectionLabel?: string;
  sectionBorderTop?: boolean;
  onSelect: () => void;
}

export interface OverflowMenuProps {
  items: OverflowMenuItem[];
  triggerAriaLabel: string;
  menuAriaLabel: string;
  triggerTitle?: string;
}

/** Unified 44x44 overflow button + role="menu" popover shared across page & card headers. */
export const OverflowMenu: React.FC<OverflowMenuProps> = ({
  items,
  triggerAriaLabel,
  menuAriaLabel,
  triggerTitle,
}) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div className="relative inline-flex items-center shrink-0">
      <HeaderActionButton
        icon={MoreHorizontal}
        label={triggerAriaLabel}
        title={triggerTitle}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      />

      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="absolute right-0 top-full mt-2 z-30">
            <div
              role="menu"
              aria-label={menuAriaLabel}
              className="w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-surface-card border shadow-2xl p-2 space-y-1 text-left"
              style={{ borderColor: 'var(--color-border-subtle)' }}
            >
              {items.map((item) => {
                const isSelected = Boolean(item.checked);
                const buttonEl = (
                  <button
                    key={item.id}
                    type="button"
                    role={item.role ?? 'menuitem'}
                    aria-checked={item.role === 'menuitemradio' ? isSelected : undefined}
                    aria-label={item.ariaLabel}
                    title={item.title}
                    onClick={() => {
                      setOpen(false);
                      item.onSelect();
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl min-h-[44px] flex items-center justify-between gap-2 transition-colors hover:bg-[var(--wk-raised)]"
                    style={{
                      background: isSelected ? 'var(--wk-raised)' : undefined,
                      color:
                        item.role === 'menuitemradio' && !isSelected
                          ? 'var(--color-text-secondary)'
                          : 'var(--color-text-primary)',
                    }}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {item.icon && <span className="shrink-0 inline-flex items-center">{item.icon}</span>}
                      <span className="min-w-0">
                        <span className="wk-subhead block truncate" style={{ color: 'inherit' }}>
                          {item.label}
                        </span>
                        {item.detail && (
                          <span className="wk-caption block truncate" style={{ color: 'var(--color-text-muted)' }}>
                            {item.detail}
                          </span>
                        )}
                      </span>
                    </span>
                    {item.trailing && (
                      <span className="wk-caption tabular-numbers shrink-0" style={{ color: 'var(--color-text-muted)' }}>
                        {item.trailing}
                      </span>
                    )}
                    {item.role === 'menuitemradio' && isSelected && (
                      <Check
                        className="w-4 h-4 stroke-[2.5] shrink-0"
                        style={{ color: 'var(--color-text-primary)' }}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );

                if (item.sectionLabel || item.sectionBorderTop) {
                  return (
                    <div
                      key={item.id}
                      className={item.sectionBorderTop ? 'pt-2 space-y-1' : 'space-y-1'}
                      style={
                        item.sectionBorderTop
                          ? { borderTop: '1px solid var(--color-border-subtle)' }
                          : undefined
                      }
                    >
                      {item.sectionLabel && <div className="px-3 py-2 wk-label">{item.sectionLabel}</div>}
                      {buttonEl}
                    </div>
                  );
                }
                return buttonEl;
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

/** The Forged Bronze study shown faded on a suggestion's right (H1-18), in a male and a female version so it shows
 * someone like the athlete. Every kind of change uses the default pair until it has its own study. */
type SuggestionStudy = { male: string; female?: string };
const SUGGESTION_ILLUSTRATION_DEFAULT = { male: '/illustrations/suggestions/swap.jpg', female: '/illustrations/suggestions/swap-female.jpg' };
/** A swap onto dumbbells or a barbell: a standing figure holding the new equipment. */
const SUGGESTION_ILLUSTRATION_BY_EQUIPMENT: Partial<Record<string, SuggestionStudy>> = {
  dumbbell: { male: '/illustrations/suggestions/dumbbells.jpg', female: '/illustrations/suggestions/dumbbells-female.jpg' },
  barbell: { male: '/illustrations/suggestions/barbell.jpg', female: '/illustrations/suggestions/barbell-female.jpg' },
};
const SUGGESTION_ILLUSTRATION: Partial<Record<string, SuggestionStudy>> = {};
/** Suggestions about the week's sets (H1-19): the planning study, never a figure doing another lift (a calf
 * suggestion showed the split squat). */
const SUGGESTION_ILLUSTRATION_BY_KIND: Partial<Record<string, string>> = { volume_gap: '/illustrations/suggestions/brain.jpg' };
const suggestionStudy = (change?: { kind: string; replacementEquipment?: string }): SuggestionStudy =>
  (change?.kind === 'swap_exercise' ? SUGGESTION_ILLUSTRATION_BY_EQUIPMENT[change.replacementEquipment ?? ''] : undefined) ??
  SUGGESTION_ILLUSTRATION[change?.kind ?? ''] ??
  SUGGESTION_ILLUSTRATION_DEFAULT;

/** Each strength standard movement's Forged Bronze statue (H1-18), female and male: the standard cards and the
 * suggestions about a lift in that movement show it. Rows have no standard, so they show the figure holding a bar. */
const STANDARD_STATUE: Partial<Record<StrengthPillar, string>> = {
  Squat: 'squat',
  Hinge: 'deadlift',
  'Horizontal Push': 'bench',
  'Vertical Push': 'press',
  'Vertical Pull': 'chin-up',
};
export const standardStatue = (pillar: StrengthPillar | undefined, sex?: Gender): string | undefined => {
  const name = pillar ? STANDARD_STATUE[pillar] : undefined;
  if (name) return `/illustrations/standards/${name}${sex === 'female' ? '-female' : ''}.jpg`;
  return pillar === 'Horizontal Pull' ? `/illustrations/suggestions/barbell${sex === 'female' ? '-female' : ''}.jpg` : undefined;
};

/** Suggestions about the athlete's strength standards, which show that movement's statue. Others (volume, plateaus,
 * swaps) can be about an isolation lift filed under a movement (a calf raise under squat), so they don't. */
const STANDARD_SUGGESTION_KINDS = new Set(['strength_level_gap', 'pull_push_imbalance', 'unilateral_asymmetry']);

/** A coach suggestion's two lines and image, from its intervention (coachInterventions.ts headline / reason).
 * The image: a suggestion about a strength standard shows that movement's statue (STANDARD_SUGGESTION_KINDS);
 * a swap onto dumbbells or a barbell shows a figure holding it; else the default study. Always female or male
 * like the athlete. */
export const suggestionChange = (item: {
  headline: string;
  reason: string;
  kind?: string;
  pillar?: StrengthPillar;
  proposedChanges?: { kind: string; replacementEquipment?: string }[];
  athleteSex?: Gender;
}): { headline: string; reason: string; illustration?: string } => {
  const change = item.proposedChanges?.[0];
  const female = item.athleteSex === 'female';
  const statue = STANDARD_SUGGESTION_KINDS.has(item.kind ?? '') ? standardStatue(item.pillar, item.athleteSex) : undefined;
  const study = suggestionStudy(change);
  return {
    headline: item.headline,
    reason: item.reason,
    illustration: statue ?? SUGGESTION_ILLUSTRATION_BY_KIND[item.kind ?? ''] ?? (female ? study.female ?? SUGGESTION_ILLUSTRATION_DEFAULT.female : study.male),
  };
};

export interface SuggestionProps {
  /** Line 1: the change as an instruction, in a few words: "Start with Romanian deadlift". */
  headline: string;
  /** Line 2: why, in one short sentence: "Train it first to balance your strength profile." */
  reason: string;
  applied: boolean;
  onAccept?: () => void;
  onDismiss?: () => void;
  disabled?: boolean;
  /** Instead of Accept: one button that hands the change to the coach. */
  secondaryAction?: React.ReactNode;
  /** A bronze study for this kind of change, faded in on the right (suggestionChange picks it). */
  illustration?: string;
  /** The padding of the surface the suggestion sits in, so the image reaches its edges (a wk-card's by default;
   * the surface clips it with overflow-hidden). */
  bleed?: string;
}

/** The Suggestion: one archetype for every coach suggestion (Program, Balance, exercise details). Two lines (the
 * change, then why), an X in the corner to dismiss, and a small secondary Accept. Never a
 * primary button, a badge, pills, sparkles or nested boxes (ds-suggestion). */
export const Suggestion: React.FC<SuggestionProps> = ({
  headline,
  reason,
  applied,
  onAccept,
  onDismiss,
  disabled,
  secondaryAction,
  illustration,
  bleed = 'var(--space-4)',
}) => (
  <div className={`flex flex-col gap-3 ${illustration ? 'relative isolate' : ''}`}>
    {illustration && (
      /* Visual interest only: the study fills the right of the surface, edge to edge, and fades into it on the
         left, so the two lines keep their place on the grid. */
      <img
        src={illustration}
        alt=""
        aria-hidden="true"
        className="absolute object-cover pointer-events-none"
        style={fadedStudyStyle(bleed)}
      />
    )}
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1 flex flex-col gap-1" style={illustration ? { maxWidth: '64%' } : undefined}>
        <h3 className="wk-subhead" style={{ color: 'var(--color-text-primary)' }}>
          {headline}
        </h3>
        <p className="wk-body max-w-prose" style={{ color: 'var(--color-text-secondary)' }}>
          {reason}
        </p>
      </div>
      {onDismiss && !applied && (
        <HeaderActionButton
          style={illustration ? { marginLeft: 'auto' } : undefined}
          icon={X} label={`Dismiss: ${headline}`} onClick={onDismiss} disabled={disabled} className="-mt-1 -mr-1 shrink-0" />
      )}
    </div>
    {applied ? (
      <p role="status" className="wk-subhead flex items-center gap-2" style={{ color: 'var(--color-status-positive)' }}>
        <Check className="w-4 h-4 shrink-0" strokeWidth={2.5} aria-hidden="true" />
        Applied to your program
      </p>
    ) : onAccept ? (
      <button
        type="button"
        onClick={() => {
          triggerHaptic('medium');
          onAccept();
        }}
        disabled={disabled}
        aria-label={`Accept: ${headline}`}
        className="wk-btn-secondary self-start transition-all active:scale-[0.98] disabled:opacity-45"
      >
        Accept
      </button>
    ) : (
      secondaryAction
    )}
  </div>
);

interface HeaderProps {
  profile: UserProfile;
  readinessState?: ReadinessState;
  onOpenWatchSync?: () => void;
  onOpenAuth?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  profile,
  onOpenAuth,
}) => {
  return (
    <header
      className="relative py-3"
      style={{ borderBottom: '1px solid var(--color-border-subtle)' }}
    >
      <div
        className="max-w-md mx-auto flex items-center justify-between"
        style={{ paddingLeft: 'var(--space-4)', paddingRight: 'var(--space-4)' }}
      >
        <span
          className="wk-h1"
          style={{ color: 'var(--color-coach-surface)' }}
        >
          Treise<span style={{ color: 'var(--color-coach-accent)' }}>.</span>
        </span>

        {/* Right Status Actions */}
        {onOpenAuth && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="relative w-11 h-11 rounded-full flex items-center justify-center transition-colors min-h-[44px] min-w-[44px]"
            style={{ background: 'var(--wk-card)' }}
            aria-label={profile.email ? `Profile and settings (${profile.email})` : 'Profile and settings'}
          >
            {profile.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.name}
                className="w-8 h-8 rounded-full object-cover"
                style={{ border: '1px solid var(--color-border-strong)' }}
              />
            ) : (
              <span className="wk-label">
                {profile.name !== 'Athlete' ? profile.name.charAt(0) : 'G'}
              </span>
            )}
            {profile.email && (
              <span
                className="absolute bottom-1 right-1 w-2 h-2 rounded-full ring-2 ring-surface-canvas"
                style={{ background: 'var(--color-text-primary)' }}
              />
            )}
          </button>
        )}
      </div>
    </header>
  );
};


