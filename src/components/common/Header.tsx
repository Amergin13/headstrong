import React, { useEffect, useState } from 'react';
import { formatSentenceCase } from '../../utils/typography';
import { Check, ChevronRight, Flame, MoreHorizontal, type LucideIcon } from 'lucide-react';
import { UserProfile, ReadinessState } from '../../engine/types';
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

export interface InterventionActionBarProps {
  applied: boolean;
  onAccept: () => void;
  onDismiss: () => void;
  disabled?: boolean;
  appliedLabel?: string;
  acceptLabel?: string;
  dismissLabel?: string;
  acceptAriaLabel?: string;
  dismissAriaLabel?: string;
}

/** Shared 48px Accept / Dismiss CTA pair and "Applied to your plan" receipt strip. */
export const InterventionActionBar: React.FC<InterventionActionBarProps> = ({
  applied,
  onAccept,
  onDismiss,
  disabled = false,
  appliedLabel = 'Applied to your plan',
  acceptLabel = 'Accept',
  dismissLabel = 'Dismiss',
  acceptAriaLabel,
  dismissAriaLabel,
}) => {
  if (applied) {
    return (
      <div
        className="wk-raised flex items-center gap-2 border"
        style={{
          background: 'var(--color-status-positive-soft)',
          borderColor: 'var(--color-border-accent)',
        }}
        role="status"
      >
        <Check
          className="w-4 h-4 shrink-0"
          style={{ color: 'var(--color-status-positive)' }}
          strokeWidth={2.5}
          aria-hidden="true"
        />
        <span className="wk-subhead" style={{ color: 'var(--color-status-positive)' }}>
          {appliedLabel}
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => {
          triggerHaptic('medium');
          onAccept();
        }}
        disabled={disabled}
        aria-label={acceptAriaLabel}
        className="wk-button flex-1 transition-all active:scale-[0.98] disabled:opacity-45"
        style={{
          background: 'var(--color-action-primary-bg)',
          color: 'var(--color-action-primary-fg)',
        }}
      >
        <Check className="w-4 h-4 shrink-0 mr-2" strokeWidth={2.5} aria-hidden="true" />
        <span>{acceptLabel}</span>
      </button>
      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          onDismiss();
        }}
        aria-label={dismissAriaLabel}
        className="wk-btn-secondary px-4 shrink-0 transition-all active:scale-[0.98]"
        style={{ minHeight: 48, height: 48 }}
      >
        {dismissLabel}
      </button>
    </div>
  );
};

/** A coach suggestion's words, from its intervention: the change is the title (one proposed change, said as it
 * happens), else the suggestion's own title with every change listed under it. */
export const suggestionChange = (item: {
  title: string;
  proposedChanges: { humanSummary: string }[];
}): { change: string; moreChanges: string[] } =>
  item.proposedChanges.length === 1
    ? { change: item.proposedChanges[0].humanSummary, moreChanges: [] }
    : { change: formatSentenceCase(item.title), moreChanges: item.proposedChanges.map((c) => c.humanSummary) };

export interface SuggestionProps {
  /** What changes, in plain words: "Romanian deadlift moves to the start of the workout". */
  change: string;
  /** Where it comes from and what it touches, joined with " · ": "Balance · Changes 3 workouts". */
  meta?: (string | undefined | null | false)[];
  /** One sentence of why. Leave it out where the card around it has already given the finding. */
  why?: string;
  /** Further changes when there is more than one. */
  moreChanges?: string[];
  applied: boolean;
  onAccept?: () => void;
  onDismiss?: () => void;
  disabled?: boolean;
  /** Instead of Accept / Dismiss: one button that hands the change to the coach. */
  secondaryAction?: React.ReactNode;
}

/** The Suggestion: one archetype for every coach suggestion (Program, Balance, exercise details). The change is the
 * title, then where it comes from and what it touches, one sentence of why, and the shared Accept / Dismiss bar.
 * No pills, sparkles, quote bars or nested boxes (ds-suggestion). */
export const Suggestion: React.FC<SuggestionProps> = ({
  change,
  meta,
  why,
  moreChanges = [],
  applied,
  onAccept,
  onDismiss,
  disabled,
  secondaryAction,
}) => {
  const metaText = (meta ?? []).filter((m): m is string => typeof m === 'string' && m.trim().length > 0).join(' · ');
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="wk-subhead" style={{ color: 'var(--color-text-primary)' }}>
          {change}
        </h3>
        {metaText && <p className="wk-caption">{metaText}</p>}
      </div>
      {why && (
        <p className="wk-body max-w-prose" style={{ color: 'var(--color-text-secondary)' }}>
          {why}
        </p>
      )}
      {moreChanges.length > 0 && (
        <ul className="flex flex-col gap-1">
          {moreChanges.map((c) => (
            <li key={c} className="wk-body max-w-prose" style={{ color: 'var(--color-text-primary)' }}>
              {c}
            </li>
          ))}
        </ul>
      )}
      {onAccept && onDismiss ? (
        <InterventionActionBar applied={applied} onAccept={onAccept} onDismiss={onDismiss} disabled={disabled} />
      ) : (
        secondaryAction
      )}
    </div>
  );
};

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
        <div className="flex items-center gap-2">
          {/* Streak Badge */}
          <div
            className="wk-pill gap-1"
            style={{ color: 'var(--color-text-primary)' }}
            aria-label={`${profile.streakDays} day workout streak`}
          >
            <Flame className="w-3.5 h-3.5 fill-current stroke-[2]" />
            <span className="tabular-numbers">{profile.streakDays}d</span>
          </div>

          {/* Google Account / Avatar Button */}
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
      </div>
    </header>
  );
};


