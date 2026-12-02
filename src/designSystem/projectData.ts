/**
 * Loads the files the Project page reads. Vite inlines them at build/SSR time and reloads them
 * in dev, so the page follows the plan file and the latest QA runs without a copy of either.
 */
import releasePlanMd from '../../docs/RELEASE_PLAN.md?raw';
import scienceReviewCsv from '../../docs/quality/science-review.csv?raw';
import swapAuditCsv from '../../docs/quality/swap-audit.csv?raw';
import coachEvalJsonl from '../../docs/quality/coach-eval-history.jsonl?raw';
import {
  coachEvalRuns,
  parseReleasePlan,
  reviewProgress,
  type CoachEvalRun,
  type QaStatus,
  type ReleasePlan,
  type ReviewProgress,
} from './projectModel';

// qa/status.json only exists after `npm run qa` or `npm run qa:screens` on this machine.
const qaStatusFiles = import.meta.glob('../../qa/status.json', { eager: true, import: 'default' }) as Record<string, QaStatus>;

export interface ProjectData {
  plan: ReleasePlan;
  qa: QaStatus;
  scienceReview: ReviewProgress;
  swapReview: ReviewProgress;
  coachEvals: CoachEvalRun[];
}

export function loadProjectData(): ProjectData {
  return {
    plan: parseReleasePlan(releasePlanMd),
    qa: Object.values(qaStatusFiles)[0] ?? {},
    scienceReview: reviewProgress(scienceReviewCsv),
    swapReview: reviewProgress(swapAuditCsv),
    coachEvals: coachEvalRuns(coachEvalJsonl),
  };
}
