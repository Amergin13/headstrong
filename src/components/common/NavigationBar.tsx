import React, { useEffect, useRef, useState } from 'react';
import { Dumbbell, CalendarDays, TrendingUp, Utensils } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import { RestTimerNavPanel, RestTimerRing, formatRestTime, useRestSecondsLeft } from './RestTimerModal';
import type { RestTimerContext } from '../../services/setCompletion';

import type { TabId } from '../../engine/types';
export type { TabId };

interface NavigationBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  isChatOpen?: boolean;
  onOpenAICoach?: () => void;
  /** Nutrition shows only on a phone it's unlocked for (nutritionAccess.ts). */
  showNutrition?: boolean;
  /**
   * A rest running now. On the Workout screen it takes the tabs' place at full size (the Treise button stays);
   * minimised, or on any other screen, it is a ring in place of the Workout tab's icon.
   */
  rest?: {
    endsAt: number;
    startedAt?: number;
    context?: RestTimerContext;
    minimised: boolean;
    onMinimise: () => void;
    onExpand: () => void;
    onDismiss: () => void;
    /** Scrolls the workout to the exercise the timer names. */
    onShowNext?: (exerciseId: string) => void;
  };
}

const EASE_SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const TOP_EXPAND_PX = 20;
const SCROLL_HYSTERESIS_PX = 12;
const BOTTOM_BOUNCE_GUARD_PX = 28;

/**
 * The Treise "T" with its spark, drawn on the 24x24 Lucide keyline grid in the tabs' own ink and stroke weight, so the
 * Treise item reads like the other nav items.
 */
const TreiseCoachMark: React.FC<{ active: boolean }> = ({ active }) => (
  <svg
    viewBox="0 0 24 24"
    className="w-5 h-5 transition-transform duration-200 group-active:scale-90"
    fill="none"
    aria-hidden="true"
    style={{ color: active ? 'var(--color-text-primary)' : 'var(--color-text-secondary)' }}
  >
    <path d="M5 5.5H19M12 5.5V19" stroke="currentColor" strokeWidth={active ? 2.1 : 1.85} strokeLinecap="round" strokeLinejoin="round" />
    <path
      d="M17.5 12.75L18.35 15.15L20.75 16L18.35 16.85L17.5 19.25L16.65 16.85L14.25 16L16.65 15.15L17.5 12.75Z"
      fill="currentColor"
    />
  </svg>
);

export const NavigationBar: React.FC<NavigationBarProps> = ({
  activeTab,
  onTabChange,
  isChatOpen = false,
  onOpenAICoach,
  showNutrition = false,
  rest,
}) => {
  const [isContracted, setIsContracted] = useState(false);
  const lastScrollYRef = useRef(0);
  const anchorScrollYRef = useRef(0);
  const directionRef = useRef<'up' | 'down'>('up');

  useEffect(() => {
    setIsContracted(false);
    const y = typeof window !== 'undefined' ? Math.max(0, window.scrollY || 0) : 0;
    lastScrollYRef.current = y;
    anchorScrollYRef.current = y;
    directionRef.current = 'up';
  }, [activeTab, isChatOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;

    const update = () => {
      rafId = 0;
      if (isChatOpen) {
        setIsContracted(false);
        return;
      }

      const y = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

      if (y <= TOP_EXPAND_PX) {
        setIsContracted(false);
        lastScrollYRef.current = y;
        anchorScrollYRef.current = y;
        directionRef.current = 'up';
        return;
      }

      // Ignore iOS rubber-band overscroll bounce at the bottom edge
      if (maxScroll > 0 && y >= maxScroll - BOTTOM_BOUNCE_GUARD_PX) {
        lastScrollYRef.current = y;
        return;
      }

      const prevY = lastScrollYRef.current;
      const stepDelta = y - prevY;
      lastScrollYRef.current = y;
      if (Math.abs(stepDelta) < 1) return;

      const nextDir = stepDelta > 0 ? 'down' : 'up';
      if (nextDir !== directionRef.current) {
        directionRef.current = nextDir;
        anchorScrollYRef.current = prevY;
      }

      const travel = y - anchorScrollYRef.current;
      if (nextDir === 'down' && travel >= SCROLL_HYSTERESIS_PX) {
        setIsContracted(true);
      } else if (nextDir === 'up' && travel <= -SCROLL_HYSTERESIS_PX) {
        setIsContracted(false);
      }
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(update);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isChatOpen]);

  const contracted = isContracted && !isChatOpen;
  const restPanel = Boolean(rest && !rest.minimised && !isChatOpen && activeTab === 'train');
  const restRing = Boolean(rest && !restPanel);
  const restLeft = useRestSecondsLeft(rest?.endsAt ?? 0);

  const tabs = [
    { id: 'train', label: 'Workout', icon: Dumbbell },
    { id: 'program', label: 'Program', icon: CalendarDays },
    ...(showNutrition ? [{ id: 'nutrition', label: 'Nutrition', icon: Utensils } as const] : []),
    { id: 'analytics', label: 'Progress', icon: TrendingUp },
  ] as const;

  const handleOpenTreise = () => {
    triggerHaptic('light');
    if (onOpenAICoach) {
      onOpenAICoach();
    } else {
      onTabChange('chat');
    }
  };

  return (
    <nav
      aria-label="Primary Bottom Navigation"
      data-contracted={contracted ? 'true' : 'false'}
      className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none pt-2"
      style={{
        paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
        background: 'linear-gradient(to top, rgb(var(--color-bg-canvas-rgb) / 0.94) 0%, rgb(var(--color-bg-canvas-rgb) / 0.72) 55%, rgb(var(--color-bg-canvas-rgb) / 0) 100%)',
      }}
    >
      <div className="max-w-md mx-auto w-full px-4 flex justify-center pointer-events-none">
        <div
          className="flex items-center pointer-events-auto"
          style={{
            width: contracted ? '91%' : '100%',
            gap: '8px',
            transition: `width 320ms ${EASE_SPRING}`,
          }}
        >
        {rest && restPanel ? (
          <RestTimerNavPanel
            endsAt={rest.endsAt}
            startedAt={rest.startedAt}
            context={rest.context}
            height={contracted ? 56 : 64}
            onMinimise={rest.onMinimise}
            onDismiss={rest.onDismiss}
            onShowNext={rest.onShowNext}
          />
        ) : (
        /* Connected segmented menu for primary app destinations */
        <div
          className="flex-1 min-w-0 flex px-1 rounded-full overflow-hidden backdrop-blur-2xl"
          style={{
            height: contracted ? '56px' : '64px',
            transition: `height 300ms ${EASE_SPRING}`,
            background: 'linear-gradient(180deg, rgb(var(--color-bg-surface-rgb) / 0.92) 0%, rgb(var(--color-bg-canvas-rgb) / 0.96) 100%)',
            border: '1px solid var(--color-border-strong)',
            boxShadow: 'inset 0 1px 0 var(--color-glass-rim), var(--shadow-floating-bar)',
          }}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = !isChatOpen && activeTab === tab.id;
            // The rest timer's ring stands in for the Workout icon: on the Workout screen it opens the timer, elsewhere it goes back to the workout.
            const ring = tab.id === 'train' && restRing && rest;

            return (
              <button
                key={tab.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                aria-label={ring ? `${tab.label} tab, rest ${formatRestTime(restLeft)} left` : `${tab.label} tab`}
                onClick={() => {
                  triggerHaptic('light');
                  if (ring && isActive) ring.onExpand();
                  else onTabChange(tab.id);
                }}
                className="relative flex-1 min-w-0 flex flex-col items-center justify-center h-full min-h-[44px] rounded-full transition-colors group"
                style={
                  isActive
                    ? {
                        background:
                          'radial-gradient(ellipse 78% 64% at 50% 104%, var(--color-glass-glow-strong) 0%, var(--color-glass-glow-soft) 55%, transparent 78%)',
                      }
                    : undefined
                }
              >
                {ring ? (
                  // The ring overflows the icon's 20px slot, so the label lines up with the other tabs'.
                  <span
                    className="h-5 flex items-center justify-center transition-transform duration-200 group-active:scale-90"
                    style={{ transform: contracted ? undefined : 'translateY(-3px)' }}
                  >
                    <RestTimerRing endsAt={ring.endsAt} startedAt={ring.startedAt} size={contracted ? 40 : 34} />
                  </span>
                ) : (
                  <Icon
                    className={`w-5 h-5 transition-all duration-200 group-active:scale-90 ${
                      isActive ? 'stroke-[2.1]' : 'stroke-[1.85]'
                    }`}
                    style={{
                      color: isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                    }}
                  />
                )}
                <span
                  aria-hidden={contracted}
                  className={`${isActive ? 'wk-meta-title' : 'wk-caption'} overflow-hidden whitespace-nowrap`}
                  style={{
                    color: isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                    maxHeight: contracted ? '0px' : '18px',
                    marginTop: contracted ? '0px' : '4px',
                    opacity: contracted ? 0 : 1,
                    transform: contracted ? 'translateY(3px)' : 'translateY(0)',
                    transition: `opacity 180ms ease, max-height 280ms ${EASE_SPRING}, margin-top 280ms ${EASE_SPRING}, transform 280ms ${EASE_SPRING}, color 200ms ease`,
                  }}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
        )}

        {/* Treise opens the coach over the current screen. Its own pill, styled like the tabs: same surface, ink, label
            type and active glow. The accessible name keeps "Open Treise AI coach" (it contains the visible "Treise"). */}
        <button
          type="button"
          onClick={handleOpenTreise}
          aria-label={isChatOpen ? 'Close Treise AI coach' : 'Open Treise AI coach'}
          aria-haspopup="dialog"
          aria-expanded={isChatOpen}
          title="Treise"
          className="relative shrink-0 min-h-[44px] flex flex-col items-center justify-center rounded-full backdrop-blur-2xl group active:scale-95 overflow-hidden"
          style={{
            height: contracted ? '56px' : '64px',
            minWidth: contracted ? '74px' : '80px',
            paddingLeft: contracted ? '14px' : '16px',
            paddingRight: contracted ? '14px' : '16px',
            transition: `height 300ms ${EASE_SPRING}, min-width 320ms ${EASE_SPRING}, padding 320ms ${EASE_SPRING}, transform 200ms ease, box-shadow 200ms ease, border-color 200ms ease`,
            background: isChatOpen
              ? 'radial-gradient(ellipse 78% 64% at 50% 104%, var(--color-glass-glow-strong) 0%, var(--color-glass-glow-soft) 55%, transparent 78%), linear-gradient(180deg, rgb(var(--color-bg-surface-rgb) / 0.92) 0%, rgb(var(--color-bg-canvas-rgb) / 0.96) 100%)'
              : 'linear-gradient(180deg, rgb(var(--color-bg-surface-rgb) / 0.92) 0%, rgb(var(--color-bg-canvas-rgb) / 0.96) 100%)',
            border: '1px solid var(--color-border-strong)',
            boxShadow: 'inset 0 1px 0 var(--color-glass-rim), var(--shadow-floating-bar)',
          }}
        >
          <TreiseCoachMark active={isChatOpen} />
          <span
            aria-hidden={contracted}
            className={`${isChatOpen ? 'wk-meta-title' : 'wk-caption'} overflow-hidden whitespace-nowrap`}
            style={{
              color: isChatOpen ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
              maxHeight: contracted ? '0px' : '18px',
              marginTop: contracted ? '0px' : '4px',
              opacity: contracted ? 0 : 1,
              transform: contracted ? 'translateY(3px)' : 'translateY(0)',
              transition: `opacity 180ms ease, max-height 280ms ${EASE_SPRING}, margin-top 280ms ${EASE_SPRING}, transform 280ms ${EASE_SPRING}, color 200ms ease`,
            }}
          >
            Treise
          </span>
        </button>
        </div>
      </div>
    </nav>
  );
};
