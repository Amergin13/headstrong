# Card inventory (H1-03)

Every `.wk-card` surface in `src/components`, sorted by the routing in `ds-card-archetypes` (`src/engine/knowledgeGraph.ts`): component, action card, diagnostic card or sheet. "Gap" is what differs from the archetype's slot order. Taken 2026-12-02 after H1-11; line numbers are a snapshot. The first migration pass (same day) put every titled card on the header row, moved the dialogs below onto the sheet layout, moved the finish and Muscle summaries under their numbers and retired `ReadinessBanner`; what is left is the H1-03 second-pass box in `docs/RELEASE_PLAN.md`.

Header archetype today: 8 surfaces use `.wk-card-header` (ExerciseCard, ProgramProgressCard, ExerciseDetailModal, FinishedWorkoutCards exercise card, ProgressOverviewCards stat card, BalanceCard, ProgressChartCard, CompositionCard). The header row now aligns its button to the top, so a "Superset A1" eyebrow no longer moves it.

## Workout

| Surface | File | Kind | Gap |
| --- | --- | --- | --- |
| Exercise card | `train/ExerciseCard.tsx:248` | Action | None. |
| Week hub | `train/ProgramProgressCard.tsx:74` | Action | None. |
| Current session progress | `train/ProgramProgressCard.tsx:101` | Component | None. |
| Daily steps | `train/TrainTab.tsx:1319` | Component | Icon inside the title. |
| Inspected upcoming day | `train/TrainTab.tsx:1401` | Action | No header row; actions sit in the body. |
| Planned rest day | `train/TrainTab.tsx:1462` | Action | No header row; caption under the title instead of a summary. |
| Rest day logged | `train/TrainTab.tsx:1496` | Action | No header row. |
| Completed training day | `train/TrainTab.tsx:1605` | Action | No header row. |
| Recovery advisory | `train/TrainTab.tsx:1534` | Component | None (one signal with a 1-tap action). |
| Active day | `train/ActiveDayCard.tsx:20` | Action | No header row; status pill beside the title. |
| Today's workout finished | `train/FinishedWorkoutCards.tsx:28` | Diagnostic | No header row; summary sits above the KPI strip instead of under it. |
| Whoop strain | `train/FinishedWorkoutCards.tsx:87` | Component | None. |
| Finished exercise | `train/FinishedWorkoutCards.tsx:162` | Diagnostic | None. |
| Finish screen summary | `train/WorkoutFinishScreen.tsx:190` | Diagnostic | No header row. |
| Training continuity | `train/WorkoutFinishScreen.tsx:214` | Component | None. |
| Personal best and goal tiles | `train/WorkoutFinishScreen.tsx:282`, `:290` | Component | None. |
| Readiness banner (design-system page only) | `train/ReadinessBanner.tsx:82` | Component | Unused in the app since H1-11; remove from the catalog. |

## Program

| Surface | File | Kind | Gap |
| --- | --- | --- | --- |
| This week (plan now) | `program/ProgramPlanView.tsx:319` | Action | No header row. |
| Phase change applied | `program/ProgramPlanView.tsx:342` | Component | None. |
| Changes to your plan | `program/ProgramPlanView.tsx:385` | Action | No header row. |
| Adaptation cards | `program/ProgramAdaptationCarousel.tsx:219` | Action | No header row. |
| The whole plan | `program/ProgramPlanView.tsx:448` | Action | No header row. |
| Sets per muscle | `program/WeeklyVolumeCard.tsx:214` | Diagnostic | No header row; one-line caption under the title instead of the two-line summary under the canvas; raised sub-cards per muscle. |

## Progress

| Surface | File | Kind | Gap |
| --- | --- | --- | --- |
| Goals ring | `analytics/ProgressOverviewCards.tsx:147` | Diagnostic | None. |
| Overview stat cards | `analytics/ProgressOverviewCards.tsx:388` | Diagnostic | Title is `.wk-title`; others use `.wk-h1` (same size, pick one). |
| Composition | `analytics/CompositionCard.tsx:191` | Diagnostic | Sparse state is a dashed raised sub-card. |
| Measurement and lift charts | `analytics/ProgressChartCard.tsx:72` | Diagnostic | No two-line summary. Single point says "Log it again in a week or two" (`services/progressSeries.ts:418`): homework. |
| Muscle | `analytics/MuscleProgressCard.tsx:203` | Diagnostic | No header row; summary under the title instead of under the charts; `.wk-subhead` section titles. |
| Strength levels | `analytics/StrengthLevelsCard.tsx:31`, `:48` | Diagnostic (profile) | No header row; pill beside the title; KPIs in raised sub-cards instead of a borderless strip. |
| Balance | `analytics/BalanceCard.tsx:82` | Diagnostic | Findings in raised sub-cards. |
| Strength levels (empty) | `analytics/AnalyticsTab.tsx:422` | Diagnostic | No header row. |
| Daily steps, recent days, Whoop | `analytics/AnalyticsTab.tsx:508`, `:546`, `:569` | Diagnostic | No header row; no summary. |
| Lift group lists | `analytics/AnalyticsTab.tsx:747` | Diagnostic | No header row; pill beside the title. |
| Personal bests by date | `analytics/AnalyticsTab.tsx:761` | Diagnostic | No title; description instead of a summary. |
| Empty states | `analytics/AnalyticsTab.tsx:792`, `:1038`, `:1281` | Component | None. |
| Composition, symmetry, measurement sites | `analytics/AnalyticsTab.tsx:855`, `:879`, `:948` | Diagnostic | No header row. |
| Goal detail (13 cards) | `analytics/GoalDetailScreen.tsx:36`–`:403` | Diagnostic | No header row; `.wk-title`. |

## Sheets and dialogs

The spec defines one sheet shell (`.wk-card.wk-sheet`, `.wk-sheet-header` with the title and the close button, a hairline and a scrolling `.wk-sheet-body`). Only `ExerciseDetailModal` uses it. Every other dialog draws its own header with a close `HeaderActionButton` and scrolls the whole card.

| Surface | File |
| --- | --- |
| Exercise detail (drill-in, uses the shell) | `train/ExerciseDetailModal.tsx:332` |
| Swap exercise | `train/ExerciseSwapModal.tsx:318` |
| Plate calculator | `train/PlateCalculatorModal.tsx:96` |
| Workout page defaults | `train/TrainTab.tsx:1831` |
| Add exercise | `train/TrainTab.tsx:2134` |
| Change program | `program/ProgramPickerModal.tsx:84` |
| Import program or history | `program/ImportProgramModal.tsx:179` |
| Custom exercise | `program/CustomExerciseModal.tsx:106` |
| Past workout | `program/PastWorkoutModal.tsx:161` |
| Wearable sync | `program/WatchSyncModal.tsx:363` |
| Weight and measurement log | `analytics/WeightLogModal.tsx:1079` |
| Log activity | `activity/LogActivityModal.tsx:41` |
| Activity apps | `activity/ActivityConnectionsModal.tsx:69` |
| Account | `auth/GoogleAuthModal.tsx:161` |

## Settings and forms (not in the spec)

Profile settings sections (`auth/ProfileSettingsSections.tsx`, 5 cards), goal settings (`analytics/GoalSettingsScreen.tsx`, 4), Progress widgets (`analytics/ProgressWidgetsScreen.tsx`, 3) and onboarding steps (`onboarding/OnboardingModal.tsx:923`, `:1234`). They hold form controls, not a job with a summary. Profile sections use `.wk-subhead` titles; the rest use `.wk-title`.

## Components that are not cards

Chat bubbles (`assistant/AICoachChatModal.tsx`), rest timer (`common/RestTimerModal.tsx`), toast (`common/Toast.tsx`), error boundary (`common/ErrorBoundary.tsx`) and the loading fallback (`App.tsx:1948`).
