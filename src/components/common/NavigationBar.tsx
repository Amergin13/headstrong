import React, { useEffect, useRef, useState } from 'react';
import { Dumbbell, CalendarDays, TrendingUp } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';

import type { TabId } from '../../engine/types';
export type { TabId };

interface NavigationBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  isChatOpen?: boolean;
  onOpenAICoach?: () => void;
}

const EASE_SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const TOP_EXPAND_PX = 20;
const SCROLL_HYSTERESIS_PX = 12;
const BOTTOM_BOUNCE_GUARD_PX = 28;

/**
 * Shift Nudge unified optical-grammar Treise "T" icon (20x20 on 24x24 Lucide keyline grid,
 * matching the 1.85–2.1px rounded stroke weight of the nav tabs) with a crisp 4-point
 * copper AI spark tucked cleanly into the lower-right negative space.
 */
const TreiseCoachMark: React.FC<{ active: boolean }> = ({ active }) => (
  <svg
    viewBox="0 0 24 24"
    className="w-5 h-5 transition-transform duration-200 group-active:scale-90"
    fill="none"
    aria-hidden="true"
  >
    {/* Geometric Treise "T" aligned to Lucide 24x24 keyline grid */}
    <path
      d="M5 5.5H19M12 5.5V19"
      stroke={active ? 'var(--color-text-primary)' : 'var(--color-coach-surface)'}
      strokeWidth={active ? 2.15 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Crisp 4-point AI spark in the bottom-right negative space (no blurry filter) */}
    <path
      d="M17.5 12.75L18.35 15.15L20.75 16L18.35 16.85L17.5 19.25L16.65 16.85L14.25 16L16.65 15.15L17.5 12.75Z"
      fill="var(--color-coach-accent)"
    />
  </svg>
);

export const NavigationBar: React.FC<NavigationBarProps> = ({
  activeTab,
  onTabChange,
  isChatOpen = false,
  onOpenAICoach,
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

  const tabs = [
    { id: 'train', label: 'Workout', icon: Dumbbell },
    { id: 'program', label: 'Program', icon: CalendarDays },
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
      className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none px-3 pt-2"
      style={{
        paddingBottom: contracted
          ? 'calc(14px + env(safe-area-inset-bottom, 0px))'
          : 'calc(20px + env(safe-area-inset-bottom, 0px))',
        transition: `padding-bottom 320ms ${EASE_SPRING}`,
        background: 'linear-gradient(to top, rgb(var(--color-bg-canvas-rgb) / 0.94) 0%, rgb(var(--color-bg-canvas-rgb) / 0.72) 55%, rgb(var(--color-bg-canvas-rgb) / 0) 100%)',
      }}
    >
      <div
        className="mx-auto flex items-center pointer-events-auto"
        style={{
          maxWidth: contracted ? '284px' : '448px',
          gap: contracted ? '6px' : '8px',
          transition: `max-width 320ms ${EASE_SPRING}, gap 320ms ${EASE_SPRING}`,
        }}
      >
        {/* Connected segmented menu for primary app destinations */}
        <div
          className="flex-1 grid grid-cols-3 px-1 rounded-full overflow-hidden backdrop-blur-2xl"
          style={{
            height: contracted ? '48px' : '64px',
            transition: `height 300ms ${EASE_SPRING}`,
            background: 'linear-gradient(180deg, rgb(var(--color-bg-surface-rgb) / 0.92) 0%, rgb(var(--color-bg-canvas-rgb) / 0.96) 100%)',
            border: '1px solid var(--color-border-strong)',
            boxShadow: 'inset 0 1px 0 var(--color-glass-rim), var(--shadow-floating-bar)',
          }}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = !isChatOpen && activeTab === tab.id;

            return (
              <button
                key={tab.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                aria-label={`${tab.label} tab`}
                onClick={() => {
                  triggerHaptic('light');
                  onTabChange(tab.id);
                }}
                className="relative flex flex-col items-center justify-center h-full min-h-[44px] rounded-full transition-colors group"
                style={
                  isActive
                    ? {
                        background:
                          'radial-gradient(ellipse 78% 64% at 50% 104%, var(--color-glass-glow-strong) 0%, var(--color-glass-glow-soft) 55%, transparent 78%)',
                      }
                    : undefined
                }
              >
                <Icon
                  className={`w-5 h-5 transition-all duration-200 group-active:scale-90 ${
                    isActive ? 'stroke-[2.1]' : 'stroke-[1.85]'
                  }`}
                  style={{
                    color: isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                  }}
                />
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

        {/* Separate right-aligned pill button for Treise AI coach — balanced pill radius & baseline with nav bank */}
        <button
          type="button"
          onClick={handleOpenTreise}
          aria-label={isChatOpen ? 'Close Treise AI coach' : 'Open Treise AI coach'}
          aria-haspopup="dialog"
          aria-expanded={isChatOpen}
          title="Treise AI coach"
          className="relative shrink-0 min-h-[44px] flex flex-col items-center justify-center rounded-full backdrop-blur-2xl group active:scale-95 overflow-hidden"
          style={{
            height: contracted ? '48px' : '64px',
            minWidth: contracted ? '52px' : '80px',
            paddingLeft: contracted ? '12px' : '16px',
            paddingRight: contracted ? '12px' : '16px',
            transition: `height 300ms ${EASE_SPRING}, min-width 320ms ${EASE_SPRING}, padding 320ms ${EASE_SPRING}, transform 200ms ease, box-shadow 200ms ease, border-color 200ms ease`,
            background: isChatOpen
              ? 'radial-gradient(circle at 50% 50%, rgb(var(--color-coach-accent-rgb) / 0.28) 0%, rgb(var(--color-bg-canvas-rgb) / 0.96) 72%)'
              : 'radial-gradient(circle at 55% 40%, rgb(var(--color-coach-accent-rgb) / 0.14) 0%, rgb(var(--color-bg-surface-rgb) / 0.92) 60%, rgb(var(--color-bg-canvas-rgb) / 0.96) 100%)',
            border: isChatOpen
              ? '1px solid var(--color-coach-accent)'
              : '1px solid var(--color-border-strong)',
            boxShadow: isChatOpen
              ? 'inset 0 1px 0 rgb(var(--color-coach-surface-rgb) / 0.24), 0 0 24px rgb(var(--color-coach-accent-rgb) / 0.30), var(--shadow-floating-bar)'
              : 'inset 0 1px 0 var(--color-glass-rim), var(--shadow-floating-bar)',
          }}
        >
          <TreiseCoachMark active={isChatOpen} />
          <span
            aria-hidden={contracted}
            className={`${isChatOpen ? 'wk-meta-title' : 'wk-caption'} overflow-hidden whitespace-nowrap`}
            style={{
              color: isChatOpen ? 'var(--color-text-primary)' : 'var(--color-coach-accent)',
              maxHeight: contracted ? '0px' : '18px',
              marginTop: contracted ? '0px' : '4px',
              opacity: contracted ? 0 : 1,
              transform: contracted ? 'translateY(3px)' : 'translateY(0)',
              transition: `opacity 180ms ease, max-height 280ms ${EASE_SPRING}, margin-top 280ms ${EASE_SPRING}, transform 280ms ${EASE_SPRING}, color 200ms ease`,
            }}
          >
            AI coach
          </span>
        </button>
      </div>
    </nav>
  );
};
