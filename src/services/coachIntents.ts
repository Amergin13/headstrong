/**
 * The coach's everyday intents, declared once and in the order the router tries them
 * (`answerEverydayQuestion` in coachAnswers.ts asks `is(id)`; it never writes a pattern inline).
 *
 * Order is precedence: the first intent that matches answers. Two intents may match the same message
 * only when the pair is listed in COACH_INTENT_OVERLAPS with the reason the earlier one should win.
 * Suite 85 runs COACH_INTENT_CORPUS (phrases athletes really send, labelled with the intent that should
 * answer) through `firstCoachIntent` and fails on a wrong winner or an undeclared overlap, which is how
 * "I missed two workouts" was once answered as a question about training twice a day.
 *
 * Context the message alone cannot carry (which screen is open, a plan-reset request, how short the
 * message is) stays beside `is(id)` in the router.
 */

export type CoachIntentId =
  | 'week_days_change'
  | 'training_days_change'
  | 'training_days_scope'
  | 'rest_day'
  | 'delete_workout'
  | 'connections'
  | 'your_data'
  | 'memories'
  | 'tired'
  | 'lift_trend'
  | 'goal_expectation'
  | 'plan_working'
  | 'goals_status'
  | 'program_edits'
  | 'weekly_schedule'
  | 'last_tonnage'
  | 'exercise_history'
  | 'exercise_joints'
  | 'streak'
  | 'plan_position'
  | 'should_train'
  | 'why_weight'
  | 'rest_times'
  | 'exercise_order'
  | 'science'
  | 'thanks'
  | 'effort'
  | 'two_a_day'
  | 'short_on_time'
  | 'workout_length'
  | 'plan_reset'
  | 'combine_workouts'
  | 'missed'
  | 'soreness'
  | 'bad_sleep'
  | 'sleep_need'
  | 'feeling_good'
  | 'what_counts'
  | 'steps_cardio_fit'
  | 'mentions_steps'
  | 'steps'
  | 'steps_followup'
  | 'whoop_followup'
  | 'cardio'
  | 'grow_muscle'
  | 'deload'
  | 'exercise_muscles'
  | 'exercise_how'
  | 'dislike_exercise'
  | 'last_workout'
  | 'workout_count'
  | 'weakest_strongest'
  | 'how_am_i_doing'
  | 'focus'
  | 'own_weight'
  | 'weight_trend'
  | 'calories'
  | 'supplements'
  | 'mentions_progress';

export interface CoachIntent {
  id: CoachIntentId;
  /** What the athlete is asking, in a few words. */
  about: string;
  test: (msg: string) => boolean;
  /** A request this intent carries out with a coach tool when it isn't phrased as a question ("take a rest day"). */
  acts?: string;
}

import { mentionsIn, messageAllowsActions } from '../engine/objectModel';
import { needsSafetyReply, straightQuotes } from '../engine/safetySignals';

/** "I'm pretty tired today", "slept badly": tiredness in the athlete's words. */
export const TIRED_RE =
  /\b(?:i(?:'m| am)|feel(?:ing)?|felt)\s+(?:(?:so|really|pretty|quite|a bit|a little|super|very|kind of|kinda)\s+)?(?:tired|exhausted|drained|knackered|wiped(?: out)?|shattered|flat|sluggish|run down|burnt out|burned out|low on energy)\b|\b(?:slept (?:badly|poorly|terribly|like crap)|bad sleep|no energy|low energy|didn'?t sleep(?: well| much)?|barely slept)\b/i;

/** How one lift is moving ("why is my squat going down?", "how's my bench doing"). */
export const LIFT_TREND_RE =
  /\b(?:going|gone|went|trending|moving)\s+(?:down|backwards?|up)\b|\b(?:dropp(?:ed|ing)|declin\w*|stall(?:ed|ing)?|plateau\w*|stuck|regress\w*|getting (?:weaker|stronger)|weaker|stronger|improv\w*|progress\w*)\b|\bhow(?:'s| is| are)\s+(?:my\s+)?[a-z\s-]{2,30}\s+(?:doing|going|trending|coming along)\b/i;

/** "Why is the weight up?": asks why a weight or rep target is what it is. */
export const WHY_WEIGHT_RE = /\bwhy\b.*\b(weights?|heavier|lighter|reps?|load)\b/;

const MISSED_WORDS = /\b(missed|miss(ing)?|skip(ped|ping)?)\b/;
const REST_WORD = /\brest\b/;

/** "Undo that", "put it back": the same as the Undo button under the coach's last change. */
export function isUndoRequest(message: string): boolean {
  return /^(?:please\s+|can you\s+(?:please\s+)?|oops,?\s+|no,?\s+|actually,?\s+)?(?:undo|revert|reverse|put|change|switch)(?:\s+(?:that|it|this|my|the))?(?:\s+(?:last|latest|previous))?(?:\s+(?:change|one|edit|action))?(\s+back)?(?:,?\s+please)?[\s.!?]*$/i.test(
    message.trim()
  ) && /\b(?:undo|revert|reverse|back)\b/i.test(message);
}

export const COACH_INTENTS: CoachIntent[] = [
  // Things done on a screen rather than in the chat: the coach says where.
  {
    id: 'delete_workout',
    about: 'taking a finished workout out of the history',
    test: (m) =>
      /\b(?:delete|remove|erase|get rid of)\s+(?:(?:my|the|a|an|that|one|old|last|latest|previous|past|logged|finished|completed|saved|duplicate|workout)\s+|yesterday'?s?\s+)*(?:workouts?|sessions?)\b(?!\s+(?:notes?|reminders?|days?|cards?))/.test(m) &&
      !/\b(?:today'?s?|next|tomorrow'?s?|all)\b/.test(m),
  },
  {
    id: 'connections',
    about: 'which watches and apps connect to Treise',
    test: (m) =>
      /\b(?:garmin|fitbit|apple watch|apple health|pixel watch|samsung health|galaxy watch|wear os|oura|polar|suunto|coros|strava|whoop|health connect|smart ?watch|my watch|other apps)\b/.test(m) &&
      /\b(?:sync with|sync my|sync to|connect|link|pair|works? with|support|compatible|integrat\w*|import from|use with)\b/.test(m) &&
      !/\b(?:did|last|today|yesterday|why|steps)\b/.test(m),
  },
  {
    id: 'your_data',
    about: 'where the data is, backing it up, deleting it, and using the app offline',
    test: (m) =>
      /\b(?:export|back ?up|backed up|download)\b.*\b(?:data|workouts|history|log|training)\b|\b(?:data|workouts|history) (?:is |be )?(?:backed up|safe|private|stored|saved)\b|\bwho can see my\b|\bwhere is my data\b|\bis my data\b|\b(?:work|works|use)\b.*\boffline\b|\bwithout (?:an? )?(?:internet|signal|wifi|connection)\b|\b(?:delete|erase|wipe)\s+(?:all\s+)?(?:my\s+)?(?:data|account|everything)\b/.test(m),
  },
  // The action router (aiAssistantService) checks these before the everyday answers run.
  // A day the athlete can or can't train (H1-19), read only through the object model (mentionsIn): Week
  // days, AVAILABILITY_TERMS, RELATIVE_DAY_TERMS, and how long it lasts (Athlete.weekDayChanges or trainingDays).
  {
    id: 'week_days_change',
    about: "this week only: a day the athlete can't make or can add, or tomorrow (Program > This week; the usual days stay)",
    acts: 'update_athlete_profile',
    test: (m) => {
      const x = mentionsIn(m);
      if (x.availability === null || x.scope === 'everyWeek') return false;
      return (x.scope === 'thisWeek' && x.days.length > 0) || (x.relativeDay === 'tomorrow' && x.days.length === 0);
    },
  },
  {
    id: 'training_days_change',
    about: 'the usual training days, every week ("my training days are Mon, Wed and Fri", "I can\'t train Mondays any more")',
    acts: 'update_athlete_profile',
    test: (m) => {
      const x = mentionsIn(m);
      return x.scope === 'everyWeek' && x.relativeDay === null && x.days.length > 0;
    },
  },
  {
    id: 'training_days_scope',
    about: 'a day the athlete can or can\'t train, without saying for how long (the coach asks: just this week, or every week?)',
    test: (m) => {
      const x = mentionsIn(m);
      return x.availability !== null && x.scope === null && x.relativeDay === null && x.days.length > 0;
    },
  },
  {
    id: 'rest_day',
    about: 'take, log or ask about a rest day today (the rest-day check or the log_rest_day action)',
    acts: 'log_rest_day',
    test: (m) => /\b(rest\s*day|can['’]?t\s*train|skip\s*today|shift\s*(workout|session|today)|day\s*off)\b/i.test(m),
  },
  // Questions about the athlete's own plan and data, answered from the graph before the everyday answers.
  {
    id: 'memories',
    about: 'what the coach has saved about the athlete',
    test: (m) => /\b(what do you remember|what have you saved|my (?:saved )?(?:memories|notes)|list (?:my )?memories|show (?:my )?memories)\b/i.test(m),
  },
  {
    id: 'tired',
    about: 'feeling tired today',
    test: (m) => TIRED_RE.test(m) && !/\b(why|after|during|between)\b/.test(m),
  },
  {
    id: 'lift_trend',
    about: 'how one named lift is moving, and why (needs a logged lift named)',
    test: (m) => LIFT_TREND_RE.test(m) && !/\b(should|today|how (?:much|heavy)|next (?:time|session)|weekly|this week|sets)\b/.test(m),
  },
  {
    id: 'goal_expectation',
    about: 'whether a goal or target is realistic',
    test: (m) => mentionsIn(m).hits.some((h) => h.object === 'Goal' && h.key === 'expectation') && !/\b(today|this set|next set|on the bar|warm ?up)\b/.test(m),
  },
  {
    id: 'plan_working',
    about: 'whether the plan is working for the goal',
    test: (m) =>
      /\b(is (?:my|the|this) (?:plan|program|programme|training) working|is it working|am i on track|on track (?:for|with) my goal|(?:my|the) roadmap|is (?:my|the) (?:plan|program) getting me)\b/i.test(m),
  },
  {
    id: 'goals_status',
    about: "the athlete's goals and how each is going",
    test: (m) => /\b(what (?:are|is) my goals?|show (?:me )?my goals?|my active goals?|how are my goals)\b/i.test(m),
  },
  {
    id: 'program_edits',
    about: 'the changes made to the plan',
    test: (m) => /\b(custom (?:changes?|edits?|adaptations?|overrides?)|program (?:changes?|edits?|adaptations?|overrides?)|what have i changed|what edits)\b/i.test(m),
  },
  {
    id: 'weekly_schedule',
    about: 'how the training week is laid out',
    test: (m) => /\b(how does (?:the|my) weekly schedule work|weekly schedule|schedule rest days|when do i train)\b/i.test(m),
  },
  {
    id: 'last_tonnage',
    about: "the last workout's total weight lifted",
    test: (m) =>
      /\b(my|last|previous)\b.*\b(tonnage|work capacity|wci)\b|\b(what was|how much) (?:was )?my (?:total )?(?:tonnage|volume|work capacity|wci)\b.*\b(last|previous|workout|session)\b/i.test(m),
  },
  {
    id: 'exercise_history',
    about: 'what was lifted before on a named exercise (needs an exercise named)',
    test: (m) => /\b(what did i lift|last time|history|previous(?:ly)?)\b.*\b(?:on|for)\b|\b(?:my )?history (?:on|for)\b/i.test(m),
  },
  {
    id: 'exercise_joints',
    about: 'which joints a named exercise loads (needs an exercise named)',
    test: (m) => /\b(which|what) joints?\b|\bresistance profile\b|\baxial load\b/i.test(m),
  },
  {
    id: 'streak',
    about: 'the training streak',
    test: (m) => /\bstreak\b/.test(m),
  },
  {
    id: 'science',
    about: 'how a formula or study works (answered by the science cards)',
    test: (m) => /\b(formula|citation|research|stud(y|ies)|multiplier|calculat\w*|worked out)\b/.test(m),
  },
  {
    id: 'thanks',
    about: 'thanks or an acknowledgement',
    test: (m) => /^(thanks|thank you|thankyou|thx|cheers|ta|ok thanks|great thanks|perfect|awesome|nice one|got it|ok|okay|cool)\b/.test(m),
  },
  {
    id: 'effort',
    about: 'how hard to push: reps in the tank and failure',
    test: (m) =>
      /\b(to failure|till failure|until failure|failure|rir|reps? in reserve|reps? to spare|reps? in the tank|left in the tank|how hard (should|do) i)\b/.test(
        m,
      ) && !/\be?1rm\b/.test(m),
  },
  {
    id: 'combine_workouts',
    about: 'folding, combining or merging two workouts into one (the app keeps each whole; the week forecast says what fits)',
    test: (m) =>
      /\b(fold|folding|combine|combining|merge|merging|squeeze|cram|double[- ]?up)\b/.test(m) &&
      /\b(workouts?|sessions?|into (one|a single)|together|and (abs|arms|back|legs|chest|shoulders|delts)|into (chest|legs|upper|lower|full|shoulders|delts))\b/.test(m),
  },
  {
    id: 'two_a_day',
    about: 'training twice a day or every day',
    test: (m) =>
      !MISSED_WORDS.test(m) &&
      (/\b(twice|two (workouts|sessions)|2 (workouts|sessions)|double session|(another|second|extra) (workout|session))\b/.test(m) ||
        /\b(train|lift|work ?out)\w* (every ?day|daily|7 days)\b/.test(m)),
  },
  {
    id: 'short_on_time',
    about: 'only a few minutes to train',
    test: (m) =>
      /\b(short on time|in a (rush|hurry)|not much time|pressed for time|running late|limited time|quick (workout|session)|shorter (workout|session))\b/.test(
        m,
      ) ||
      (/\b(\d+ ?(min|mins|minutes)|half an? hour)\b/.test(m) && /\b(only|just|have|got)\b/.test(m) && !REST_WORD.test(m)),
  },
  {
    id: 'workout_length',
    about: 'how long a workout takes',
    test: (m) => /\bhow long\b.*\b(take|workout|session|today|last)\b|\bhow much time\b/.test(m) && !REST_WORD.test(m),
  },
  {
    id: 'plan_reset',
    about: 'restart the plan from workout 1 (a plan action, never the missed-workout answer)',
    acts: 'reset_program',
    test: (m) =>
      /\b(reset|restart|re-start|start\s+over|go\s+back|back\s+to)\b.*\b(program|plan|cycle|day\s*(\d+|one)|workout\s*\d+|week\s*\d+|the\s+beginning|scratch)\b|\b(start|begin)\b.*\b(from\s+(day\s*(\d+|one)|workout\s*\d+|week\s*\d+|(the\s+)?(beginning|start|scratch)))\b/.test(
        m,
      ),
  },
  {
    id: 'missed',
    about: 'missed workouts, time off and restarting',
    test: (m) =>
      /\b(missed|miss(ing)?|fell off|off track|haven'?t (trained|been)|been away|been (ill|sick)|took (a|some) (week|weeks|time|break)|time off|start(ing)? again|restart\w*|get(ting)? back (into|to)|skip(ped|ping)?)\b/.test(
        m,
      ),
  },
  {
    id: 'soreness',
    about: 'normal muscle soreness',
    test: (m) => /\b(sore|soreness|doms|stiff|aching|achy)\b/.test(m),
  },
  {
    id: 'bad_sleep',
    about: 'a bad night before training',
    test: (m) =>
      /\b(slept|sleep) (badly|bad|poorly|terribly|awful)\b|\bbad(ly)? (night|sleep)\b|\b(didn'?t|did not|hardly|barely|couldn'?t) sleep\b|\bno sleep\b|\bup all night\b/.test(
        m,
      ),
  },
  {
    id: 'sleep_need',
    about: 'how much sleep to get',
    test: (m) => /\bhow (much|many hours( of)?) sleep\b/.test(m),
  },
  {
    id: 'feeling_good',
    about: 'feeling good today',
    test: (m) => /\b(feel|feeling)s? (great|good|strong|amazing|fresh|energi[sz]ed|fantastic)\b/.test(m),
  },
  {
    id: 'what_counts',
    about: 'what counts toward the weekly goal',
    test: (m) => /\bwhat counts\b|\bcounts? as (a|an) (session|active day|workout)\b|\bdoes (a |an |my )?[a-z ]+ count\b/.test(m),
  },
  {
    id: 'steps_cardio_fit',
    about: 'whether steps count as cardio or an active day (answered by the cardio reply)',
    test: (m) =>
      /\bsteps\b/.test(m) &&
      /\b(count|active day|workout|cardio|fit|instead)\b/.test(m) &&
      !/\b(goal|target|trend|progress|improv\w*|increas\w*|raise|hit|reach|more steps|average|avg)\b/.test(m),
  },
  {
    id: 'mentions_steps',
    about: 'any mention of steps (a short message about steps is a steps question)',
    test: (m) => /\bsteps?\b/.test(m),
  },
  {
    id: 'steps',
    about: "the athlete's step count, trend and goal",
    test: (m) =>
      /\bsteps?\b/.test(m) &&
      /\b(how many|what('?s| are) my|step count|steps today|today'?s steps|average|avg|trend\w*|progress\w*|over time|improv\w*|increas\w*|raise|boost|hit|reach|more|better|tips?|advice|help|doing|going)\b/.test(
        m,
      ),
  },
  {
    id: 'steps_followup',
    about: 'an open follow-up while the Steps screen is open',
    test: (m) =>
      /\b(how am i (doing|getting on|going)|how'?s (it|my|this)|trend\w*|progress\w*|over time|improv\w*|increas\w*|raise|boost|hit|reach|more|better|tips?|advice|help)\b/.test(
        m,
      ),
  },
  {
    id: 'whoop_followup',
    about: 'an open follow-up while the WHOOP screen is open',
    test: (m) => /\b(how am i (doing|looking)|how'?s (my|it)|improv\w*|tips?|advice|what do these|mean|explain)\b/.test(m),
  },
  {
    id: 'cardio',
    about: 'cardio and active days',
    test: (m) =>
      /\b(cardio|running|runs?|ran|jog\w*|cycling|cycled?|rode|bike|swim\w*|swam|walk(s|ed|ing)?|hik(e|ed|ing)|hiit|conditioning|steps|active days?)\b/.test(
        m,
      ) && !/\b(lunge|carry|treadmill desk)\b/.test(m),
  },
  {
    id: 'grow_muscle',
    about: 'growing a named muscle (needs a muscle named in the message)',
    test: (m) => /\b(bigger|grow\w*|build|size|lagging|bring up|more muscle|fill out)\b/.test(m),
  },
  {
    id: 'deload',
    about: 'an easier week',
    test: (m) => /\bdeload\w*\b|\b(easy|easier|light|lighter|recovery) week\b|\bweek off\b/.test(m),
  },
  {
    id: 'exercise_muscles',
    about: 'what an exercise trains',
    test: (m) =>
      /\b(what|which) muscles?\b|\bwhat (does|do)\b.*\b(work|train|target|hit)\b|\bwhat (is|are)\b.*\bgood for\b/.test(m) &&
      !/\b(weight|reps?|sets?|today)\b.*\btarget\b|\btarget (weight|reps?)\b/.test(m),
  },
  {
    id: 'exercise_how',
    about: 'how to do an exercise',
    test: (m) =>
      /\bhow (do|should|can) (i|you|we) (do|perform|set up)\b|\bhow to (do|perform)\b|\b(form|technique) (for|on)\b|\b(properly|correctly|right way)\b/.test(m),
  },
  {
    id: 'dislike_exercise',
    about: 'disliking an exercise',
    test: (m) => /\b(hate|don'?t like|dislike|can'?t stand|not a fan of|boring|don'?t enjoy)\b/.test(m),
  },
  {
    id: 'last_workout',
    about: 'the last workout, from the log',
    test: (m) =>
      !/\bwhy\b/.test(m) && /\bwhat did i do\b|\b(my|the) (last|previous) (workout|session)\b|\blast workout\b|\byesterday'?s (workout|session)\b/.test(m),
  },
  {
    id: 'workout_count',
    about: 'how many workouts so far',
    test: (m) =>
      /\bhow many (workouts|sessions)\b.*\b(done|finished|completed|logged|so far|did)\b|\b(workouts|sessions) (have i|i'?ve) (done|finished|completed)\b/.test(
        m,
      ),
  },
  {
    id: 'weakest_strongest',
    about: 'strongest and weakest lifts',
    test: (m) => /\b(weakest|strongest|best|worst) (lift|lifts|exercise|movement)\b|\bweak points?\b/.test(m),
  },
  {
    id: 'how_am_i_doing',
    about: 'how training is going',
    test: (m) => /\bhow am i (doing|getting on|going)\b|\bhow'?s (it|my training) going\b/.test(m),
  },
  {
    id: 'focus',
    about: 'what to focus on in training',
    test: (m) =>
      /\b(focus on|priorit\w*|most important|concentrate on|work on most)\b/.test(m) &&
      !/\b(work|hectic|busy|stress|travel|sleep|motivat\w*|habit|diet|food|mindset|plateau|technique|form|mobility|recover\w*)\b/.test(m),
  },
  {
    id: 'own_weight',
    about: "the athlete's bodyweight",
    test: (m) =>
      /\b(what'?s|what is|how much is)\b.*\b(my (body ?weight|weight|7[- ]?day average|ema|bodyweight ema)|7[- ]?day weight)\b|\b(do i|i) weigh\b/.test(m) &&
      !/\b(for|on|lift|bench|squat|press|curl|row)\b/.test(m),
  },
  {
    id: 'weight_trend',
    about: 'losing or gaining weight, fat or muscle',
    test: (m) =>
      /\b(losing|lose|lost|gaining|gain|gained|putting on|dropping)\b.*\b(fat|weight|muscle|mass|size)\b/.test(m) &&
      !/\b(scale|recomp\w*|measure\w*)\b/.test(m),
  },
  {
    id: 'calories',
    about: 'calories and how much to eat',
    test: (m) => /\b(calories?|kcal|macros?|deficit|surplus|how much (should|do) i eat)\b/.test(m),
  },
  {
    id: 'supplements',
    about: 'creatine and supplements',
    test: (m) => /\b(creatine|supplements?|bcaas?|pre-?workout (powder|drink|supplement))\b/.test(m),
  },
  // Checked after the everyday answers, in this order.
  {
    id: 'plan_position',
    about: 'where the athlete is in the plan and what comes next',
    test: (m) =>
      /\b(what|which) week\b|\bweek am i\b|\b(sessions?|workouts?) (are )?left\b|\bhow far (am i|through)\b|\bwhere am i in\b|\bwhat'?s next\b|\bwhat is next\b|\bnext workout\b|\bafter this (workout|session)\b|\bwhich phase\b|\bwhat phase\b|\bwhen(?:'s| is| do i (?:have|do))? (?:my )?next (?:workout|session|training)\b|\bwhen do i train next\b|\b(?:which|what) days? (?:do|should|will|am) i (?:train|lift|work ?out)\b/.test(m),
  },
  {
    id: 'should_train',
    about: 'whether to train today, from recovery',
    test: (m) =>
      (/\bshould i (train|work ?out|lift|go to the gym|skip)\b(?! (to|till|until) failure)/.test(m) &&
        !/\b(?:how|what way|why)\s+should\s+i\s+(?:train|lift|work ?out)\b/.test(m) &&
        !/\bshould i (?:train|lift|work ?out) (?:for|to|with|more|less|heavier|lighter|faster|after|when|while)\b/.test(m)) ||
      /\b(am i|are my muscles) (ready|recovered)\b|\b(ok|okay|fine) to train\b|\bcan i train\b/.test(m),
  },
  {
    id: 'why_weight',
    about: "why today's weight or reps changed (also when a named exercise follows WHY_WEIGHT_RE)",
    test: (m) =>
      WHY_WEIGHT_RE.test(m) &&
      (/\b(go|goes|went|gone|change[ds]?|up|down|drop(ped)?|increase[ds]?|same|heavier|lighter|more|less|higher|lower|set\s+to|prescribed|chosen|picked)\b/.test(m) ||
        /\bwhy\s+(?:are|is)\s+(?:my\s+|the\s+|today['’]?s\s+|these\s+)*(?:weights?|loads?)\b|\bwhy\b.*\b(?:weights?|loads?)\b.*\b(?:today|these|this|what they are)\b/.test(m)),
  },
  {
    id: 'exercise_order',
    about: 'whether a lift can go first or earlier in the workout (main lifts before smaller lifts)',
    test: (m) =>
      !/\bwhy\b/.test(m) &&
      !/\b(work|breakfast|eat|eating|meal|cardio|run|running|sleep|bed|class)\b/.test(m) &&
      /\b(can|could|should|may|is it (?:ok|okay|fine|better)|do i have to|what if i)\b/.test(m) &&
      /\b(curls?|raises?|extensions?|press(?:es)?|squats?|deadlifts?|rows?|pull-?ups?|chin-?ups?|lunges?|fl(?:y|ys|yes|ies)|pushdowns?|dips?|exercises?|arms|abs)\b/.test(m) &&
      /\b(first|earlier|order|start (?:with|of)|before (?:the|my) \w+)\b/.test(m),
  },
  {
    id: 'rest_times',
    about: 'rest between sets',
    test: (m) =>
      !/\b(why|explain|science|formula|research)\b/.test(m) &&
      /\b(how long|how much|how many (minutes|seconds))\b.*\brest\b|\brest (times?|between|periods?)\b/.test(m),
  },
  // Checked after the everyday answers: a loose mention of progress, answered from logged history only
  // when no model is ready (aiAssistantService).
  {
    id: 'mentions_progress',
    about: 'any mention of progress, gains or personal bests',
    test: (m) => /\b(progress|progressing|improv\w*|stronger|getting better|gains?|prs?|personal (best|record)s?)\b/i.test(m),
  },
];

const BY_ID = new Map(COACH_INTENTS.map((i) => [i.id, i]));

/** Whether a (lower-case) message carries an intent. */
export function coachIntentMatches(id: CoachIntentId, msg: string): boolean {
  return BY_ID.get(id)!.test(msg);
}

/** Every intent a message carries, in router order. */
export function coachIntentsIn(msg: string): CoachIntentId[] {
  return COACH_INTENTS.filter((i) => i.test(msg)).map((i) => i.id);
}

/**
 * Pairs that may both match one message, with why the earlier one answers. Anything else matching
 * together is a collision for suite 85.
 */
export const COACH_INTENT_OVERLAPS: {
  first: CoachIntentId;
  then: CoachIntentId;
  why: string;
}[] = [
  {
    first: 'delete_workout',
    then: 'last_workout',
    why: '"delete my last workout" asks to take it out of the history, not to read it back',
  },
  {
    first: 'last_tonnage',
    then: 'last_workout',
    why: 'asking for the tonnage wants that one figure, not the whole last workout',
  },
  {
    first: 'week_days_change',
    then: 'rest_day',
    why: '"I can\'t train tomorrow" moves a day this week; the rest day is only for today',
  },
  {
    first: 'training_days_change',
    then: 'rest_day',
    why: '"I can\'t train Mondays any more" changes the usual days; the rest day is only for today',
  },
  {
    first: 'training_days_change',
    then: 'steps_followup',
    why: '"any more" names no steps; the steps follow-up only answers while the Steps screen is open',
  },
  {
    first: 'rest_day',
    then: 'steps_followup',
    why: 'a rest day request names no steps; the steps follow-up only answers while the Steps screen is open',
  },
  {
    first: 'training_days_scope',
    then: 'rest_day',
    why: '"I can\'t train Monday" names another day, so the coach asks whether it is this week or every week; the rest day is only for today',
  },
  {
    first: 'week_days_change',
    then: 'missed',
    why: '"skip Sunday this week" changes this week\'s days; the missed-workout answer is about days already gone',
  },
  {
    first: 'training_days_scope',
    then: 'missed',
    why: '"skip Monday" names a day ahead, so the coach asks how long; the missed-workout answer is about days already gone',
  },
  {
    first: 'rest_day',
    then: 'should_train',
    why: '"should I skip today?" is answered by the rest-day check, which is the same recovery check with the rest-day choice',
  },
  {
    first: 'missed',
    then: 'should_train',
    why: 'a missed workout gets the coming-back answer; the plain recovery check comes after the everyday answers',
  },
  {
    first: 'combine_workouts',
    then: 'two_a_day',
    why: '"combine two workouts into one" asks to fold the plan\'s workouts, answered with the week forecast; two sessions in a day is a different question',
  },
  {
    first: 'two_a_day',
    then: 'should_train',
    why: '"should I train every day?" is about frequency, not about today\'s recovery',
  },
  {
    first: 'tired',
    then: 'bad_sleep',
    why: '"I slept badly" is how the athlete feels today: the tired reply reads last night\'s sleep and recovery and offers the choice',
  },
  {
    first: 'rest_day',
    then: 'missed',
    why: '"should I skip today?" is about today: the action router answers it from recovery before any missed-workout reply',
  },
  {
    first: 'plan_reset',
    then: 'missed',
    why: '"restart my plan" is a plan action; the missed answer covers coming back without resetting',
  },
  {
    first: 'what_counts',
    then: 'cardio',
    why: 'whether an activity counts is the active-day rule, not cardio advice',
  },
  {
    first: 'steps_followup',
    then: 'whoop_followup',
    why: 'each applies only on its own screen, so at most one is live',
  },
  {
    first: 'steps_cardio_fit',
    then: 'cardio',
    why: 'whether steps count is answered by the cardio reply; the router sends it there',
  },
  {
    first: 'mentions_steps',
    then: 'steps',
    why: 'every steps question mentions steps; mentions_steps only widens it for short messages',
  },
  {
    first: 'mentions_steps',
    then: 'cardio',
    why: 'context-only flag; the steps or cardio reply answers',
  },
  {
    first: 'steps_cardio_fit',
    then: 'mentions_steps',
    why: 'context-only flag',
  },
  {
    first: 'steps',
    then: 'cardio',
    why: 'a question about the step count reads the steps data first',
  },
  {
    first: 'steps',
    then: 'steps_followup',
    why: 'the follow-up only applies on the Steps screen',
  },
  {
    first: 'steps_followup',
    then: 'how_am_i_doing',
    why: 'on the Steps screen "how am i doing" is about steps; anywhere else the overall answer runs',
  },
  {
    first: 'whoop_followup',
    then: 'how_am_i_doing',
    why: 'on the WHOOP screen "how am i doing" is about recovery; anywhere else the overall answer runs',
  },
  {
    first: 'grow_muscle',
    then: 'exercise_muscles',
    why: 'growing a muscle only answers when a muscle is named and weekly sets are known; an exercise question otherwise',
  },
];

/**
 * Phrases athletes send, each with the intent that must answer it (the first in router order once
 * context-only intents are set aside). Add the phrase of every routing bug you fix here.
 */
export const COACH_INTENT_CORPUS: { msg: string; intent: CoachIntentId }[] = [
  { msg: 'delete my last workout', intent: 'delete_workout' },
  { msg: 'how do i delete a workout?', intent: 'delete_workout' },
  { msg: 'remove the workout i did yesterday', intent: 'delete_workout' },
  { msg: 'can you sync with my garmin?', intent: 'connections' },
  { msg: 'does it work with apple watch?', intent: 'connections' },
  { msg: 'do you connect to strava?', intent: 'connections' },
  { msg: 'how do i export my data?', intent: 'your_data' },
  { msg: 'is my data backed up?', intent: 'your_data' },
  { msg: 'who can see my data?', intent: 'your_data' },
  { msg: 'can i use this offline?', intent: 'your_data' },
  { msg: "i can't make sunday this week", intent: 'week_days_change' },
  { msg: "i'm busy tomorrow", intent: 'week_days_change' },
  { msg: "i can't train tomorrow", intent: 'week_days_change' },
  { msg: "i'm free saturday this week", intent: 'week_days_change' },
  { msg: 'just this week i can squeeze in thursday', intent: 'week_days_change' },
  { msg: 'skip this friday', intent: 'week_days_change' },
  { msg: "i can't train mondays any more", intent: 'training_days_change' },
  { msg: 'my training days are mon, wed and fri', intent: 'training_days_change' },
  { msg: 'i can also train saturdays from now on', intent: 'training_days_change' },
  { msg: "i can't make monday", intent: 'training_days_scope' },
  { msg: "i'm away on sunday", intent: 'training_days_scope' },
  { msg: 'i have time on saturday', intent: 'training_days_scope' },
  { msg: 'fold legs and abs into chest and back this week', intent: 'combine_workouts' },
  { msg: 'can i combine two workouts into one?', intent: 'combine_workouts' },
  { msg: 'merge my last two sessions this week', intent: 'combine_workouts' },
  { msg: 'i missed two workouts this week', intent: 'missed' },
  { msg: 'i skipped yesterday, do i need to make it up?', intent: 'missed' },
  { msg: "i've been away for a while", intent: 'missed' },
  { msg: 'i missed my workout yesterday', intent: 'missed' },
  { msg: 'can i do two workouts today?', intent: 'two_a_day' },
  { msg: 'should i train every day?', intent: 'two_a_day' },
  { msg: 'can i do a second session tonight', intent: 'two_a_day' },
  { msg: 'i only have 30 minutes', intent: 'short_on_time' },
  { msg: "i've got half an hour", intent: 'short_on_time' },
  { msg: "i'm in a rush today", intent: 'short_on_time' },
  { msg: 'how long will today take', intent: 'workout_length' },
  { msg: 'restart my plan from day 1', intent: 'plan_reset' },
  { msg: 'go back to week 2', intent: 'plan_reset' },
  { msg: 'should i skip today?', intent: 'rest_day' },
  { msg: 'take a rest day', intent: 'rest_day' },
  { msg: "i can't train today", intent: 'rest_day' },
  { msg: 'i am really sore from yesterday', intent: 'soreness' },
  { msg: 'i slept badly last night', intent: 'tired' },
  { msg: 'will one bad night of sleep ruin my workout', intent: 'bad_sleep' },
  { msg: 'how much sleep do i need', intent: 'sleep_need' },
  { msg: 'feeling great today', intent: 'feeling_good' },
  { msg: 'does a walk count as a workout', intent: 'what_counts' },
  { msg: 'how many steps did i do today', intent: 'steps' },
  { msg: 'should i do cardio on rest days', intent: 'cardio' },
  { msg: 'is a deload week coming', intent: 'deload' },
  { msg: 'what muscles does the bench press work', intent: 'exercise_muscles' },
  { msg: 'how do i do a romanian deadlift properly', intent: 'exercise_how' },
  { msg: 'i hate lunges', intent: 'dislike_exercise' },
  { msg: 'what did i do last workout', intent: 'last_workout' },
  { msg: 'how many workouts have i done so far', intent: 'workout_count' },
  { msg: "what's my weakest lift", intent: 'weakest_strongest' },
  { msg: 'how am i doing', intent: 'how_am_i_doing' },
  { msg: 'what should i focus on', intent: 'focus' },
  { msg: "what's my bodyweight", intent: 'own_weight' },
  { msg: 'am i losing fat', intent: 'weight_trend' },
  { msg: 'how many calories should i eat', intent: 'calories' },
  { msg: 'should i take creatine', intent: 'supplements' },
  { msg: 'should i train to failure', intent: 'effort' },
  { msg: 'thanks', intent: 'thanks' },
  { msg: 'how is the estimated max formula worked out', intent: 'science' },
  { msg: 'what do you remember about me', intent: 'memories' },
  { msg: "i'm pretty tired today", intent: 'tired' },
  { msg: 'can i lose 6 kg in 6 weeks?', intent: 'goal_expectation' },
  { msg: 'is my plan working?', intent: 'plan_working' },
  { msg: 'am i on track for my goal', intent: 'plan_working' },
  { msg: 'what are my goals', intent: 'goals_status' },
  { msg: 'what have i changed in my program', intent: 'program_edits' },
  { msg: 'when do i train this week', intent: 'weekly_schedule' },
  { msg: 'what was my tonnage last workout', intent: 'last_tonnage' },
  { msg: "what's my streak", intent: 'streak' },
  { msg: 'what week am i on', intent: 'plan_position' },
  { msg: "what's next after this workout", intent: 'plan_position' },
  { msg: 'when is my next workout', intent: 'plan_position' },
  { msg: 'which days do i train', intent: 'plan_position' },
  { msg: 'am i recovered enough to train', intent: 'should_train' },
  { msg: 'why did my weights go up', intent: 'why_weight' },
  { msg: 'how long should i rest between sets', intent: 'rest_times' },
  { msg: 'can i do curls first', intent: 'exercise_order' },
  { msg: 'should i do lateral raises before the press', intent: 'exercise_order' },
];

/** Intents that need context beyond the message, so the corpus check skips them as winners. */
export const CONTEXT_ONLY_INTENTS: CoachIntentId[] = [
  'lift_trend',
  'exercise_history',
  'exercise_joints',
  'steps_followup',
  'whoop_followup',
  'grow_muscle',
  'steps_cardio_fit',
  'mentions_steps',
  'mentions_progress',
];

/** The intent that answers a message on its own (no screen or muscle context). */
export function firstCoachIntent(msg: string): CoachIntentId | undefined {
  return coachIntentsIn(msg).find((id) => !CONTEXT_ONLY_INTENTS.includes(id));
}

/** A verb that asks the coach to change something ("swap", "log", "move", "remember"). */
const ACTION_REQUEST_VERB =
  /\b(swap|replace|substitute|switch|change|adjust|modify|edit|reduce|cut|drop|trim|lower|decrease|increase|shorten|deload|add|remove|delete|reset|restart|remember|forget|log|record|save|schedule|update|set|fix|rebalance|correct|adapt|prioritize|move|put|restore|clear|compensate|even\s+out|bring\s+up|unlock|override|hide|show|use)\b/i;

/** A request to change something: an action verb, and not phrased as a question (messageAllowsActions). */
export function isActionRequest(msg: string): boolean {
  return messageAllowsActions(msg) && ACTION_REQUEST_VERB.test(msg);
}

export type CoachRouteStage = 'safety' | 'action' | 'question' | 'model';

/**
 * The four stages every message passes through, in this order (processAssistantMessage):
 *   1. safety: pain, injury, warning symptoms and conditions get the fixed reply (classifySafetySignal);
 *   2. action: a request to change something runs a coach tool (ACTIONS), never a question;
 *   3. question: a declared intent above answers from the athlete's graph;
 *   4. model: anything else goes to the model with the graph's facts, or a fact-based fallback offline.
 * The router may only answer a question with an intent declared here, so its order is checked by
 * suite 85 (COACH_INTENT_CORPUS, COACH_INTENT_OVERLAPS) rather than by the position of a branch.
 */
export function coachRouteStage(msg: string): { stage: CoachRouteStage; intent?: CoachIntentId } {
  const m = straightQuotes(msg).toLowerCase();
  if (needsSafetyReply(m)) return { stage: 'safety' };
  const intent = firstCoachIntent(m);
  if (isActionRequest(m) || (intent && BY_ID.get(intent)!.acts && messageAllowsActions(m))) return { stage: 'action', intent };
  return intent ? { stage: 'question', intent } : { stage: 'model' };
}
