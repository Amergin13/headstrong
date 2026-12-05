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
  | 'rest_day'
  | 'science'
  | 'thanks'
  | 'effort'
  | 'two_a_day'
  | 'short_on_time'
  | 'workout_length'
  | 'plan_reset'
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
}

const MISSED_WORDS = /\b(missed|miss(ing)?|skip(ped|ping)?)\b/;
const REST_WORD = /\brest\b/;

export const COACH_INTENTS: CoachIntent[] = [
  // The action router (aiAssistantService) checks these before the everyday answers run.
  {
    id: 'rest_day',
    about: 'take, log or ask about a rest day today (the rest-day check or the log_rest_day action)',
    test: (m) => /\b(rest\s*day|can['’]?t\s*train|skip\s*today|shift\s*(workout|session|today)|day\s*off)\b/i.test(m),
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
      (/\b\d+ ?(min|mins|minutes)\b/.test(m) && /\b(only|just|have|got)\b/.test(m) && !REST_WORD.test(m)),
  },
  {
    id: 'workout_length',
    about: 'how long a workout takes',
    test: (m) => /\bhow long\b.*\b(take|workout|session|today|last)\b|\bhow much time\b/.test(m) && !REST_WORD.test(m),
  },
  {
    id: 'plan_reset',
    about: 'restart the plan from workout 1 (a plan action, never the missed-workout answer)',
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
  { msg: 'i missed two workouts this week', intent: 'missed' },
  { msg: 'i skipped yesterday, do i need to make it up?', intent: 'missed' },
  { msg: "i've been away for a while", intent: 'missed' },
  { msg: 'i missed my workout yesterday', intent: 'missed' },
  { msg: 'can i do two workouts today?', intent: 'two_a_day' },
  { msg: 'should i train every day?', intent: 'two_a_day' },
  { msg: 'can i do a second session tonight', intent: 'two_a_day' },
  { msg: 'i only have 30 minutes', intent: 'short_on_time' },
  { msg: "i'm in a rush today", intent: 'short_on_time' },
  { msg: 'how long will today take', intent: 'workout_length' },
  { msg: 'restart my plan from day 1', intent: 'plan_reset' },
  { msg: 'go back to week 2', intent: 'plan_reset' },
  { msg: 'should i skip today?', intent: 'rest_day' },
  { msg: 'take a rest day', intent: 'rest_day' },
  { msg: "i can't train today", intent: 'rest_day' },
  { msg: 'i am really sore from yesterday', intent: 'soreness' },
  { msg: 'i slept badly last night', intent: 'bad_sleep' },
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
];

/** Intents that need context beyond the message, so the corpus check skips them as winners. */
export const CONTEXT_ONLY_INTENTS: CoachIntentId[] = [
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
