import { GoalPhase } from '../engine/types';

/** The goal names athletes see everywhere (internal phase names stay out of the UI). */
export const GOAL_DISPLAY_NAME: Record<GoalPhase, string> = {
  'Lean Bulk': 'Build Muscle',
  'Cut / Recomp': 'Get Lean',
  Maingain: 'Stay Lean',
};

/** What working toward each goal is, as a verb phrase for prose ("on pace for building muscle").
 *  Goal names are titles, so sentences use this rather than "Build Muscle is after". */
export const GOAL_AIM: Record<GoalPhase, string> = {
  'Lean Bulk': 'building muscle',
  'Cut / Recomp': 'getting lean',
  Maingain: 'staying lean',
};
