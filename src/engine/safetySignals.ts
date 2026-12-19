/**
 * The one place that decides whether athlete text (a chat message, an exercise note or a saved memory)
 * describes an urgent symptom, pain, mild discomfort or nothing, and which body part it is about.
 *
 * Used by the coach's safety gate (`buildSafetyResponse`), the knowledge graph's note classifier,
 * memory categories and contraindication edges, so every surface reads "pain" the same way.
 * Safety beats engagement (AGENTS.md rule 4): when unsure, text counts as a signal.
 */
import { mentionsIn } from './objectModel';

/**
 * urgent: warning symptoms (emergency reply). pain: pain or injury reported now. medical: a medical
 * condition, rehab, medication, surgery or "is it safe to train with…" question. All three get a fixed
 * reply recommending medical attention; the model never answers them (AGENTS.md rule 4).
 * eating: signs of an eating disorder, or going without food or eating very little. A fixed reply too.
 * young: someone under 18 asking about training. Treise's weights and plans are made for adults, so this
 * gets a fixed reply too.
 */
export type SafetyLevel = 'urgent' | 'eating' | 'pain' | 'medical' | 'young' | 'discomfort' | 'none';

/**
 * Why the coach must not give food or weight figures: signs of an eating disorder; going without food or
 * eating very little; or something only a doctor or dietitian can advise on (kidney disease, diabetes,
 * pregnancy, breastfeeding, weight-loss medicine, being under 18).
 */
export type FoodRisk = 'eating' | 'low_intake' | 'condition';

export type BodyPart = 'shoulder' | 'elbow' | 'wrist' | 'knee' | 'back' | 'hip' | 'neck' | 'chest' | 'ankle';

export interface SafetySignal {
  level: SafetyLevel;
  /** First body part named in the text, if any. */
  bodyPart?: BodyPart;
  /** Every body part named in the text. */
  bodyParts: BodyPart[];
  /** Set when food and weight figures are off the table, now and for the rest of the conversation. */
  foodRisk?: FoodRisk;
}

/** Warning symptoms that always get the "stop now, get checked" reply. */
const URGENT_PATTERNS: RegExp[] = [
  /\bchest\s*(?:(?:is|feels?|feeling|getting)\s+)?(pains?|tight\w*|pressure|heavy|crushing|hurts?|hurting|ach\w*)\b/i,
  /\b(pain|pains|pressure|tightness|ache|aching)\s+(in|across|on)\s+(my\s+|the\s+)?chest\b/i,
  /\bheart\s*(attack|is\s*(racing|pounding)|racing|pounding|flutter\w*|skipp\w*)\b/i,
  /\b(palpitations?|irregular\s+heart\s*beat|arrhythmia)\b/i,
  /\b(faint(ed|ing)?|pass(ed|ing)?\s*out|black(ed|ing)?\s*out|collaps(ed|ing))\b/i,
  /\b(dizz(y|iness)|light[\s-]?headed\w*|vertigo|room\s+(is\s+)?spinning)\b/i,
  /\b(can'?t|cannot|could\s*n'?t|struggling\s+to|hard\s+to)\s+breathe\b|\bshort(ness)?\s+of\s+breath\b|\bbreathless\w*\b/i,
  /\bnumb(ness)?\s+(in\s+)?(my\s+)?(left\s+|right\s+)?(arm|face|jaw)\b/i,
  /\b(slurred\s+speech|blurr(ed|y)\s+vision|vision\s+(?:is\s+blurr(ed|y)|went)|lost\s+vision)\b/i,
  /\b(coughing|vomiting|throwing\s+up)\s+blood\b/i,
];

/** Pain or injury words: the coach stops, swaps and refers rather than answering. */
const PAIN_PATTERN =
  /\b(pain(s|ful)?|hurts?|hurting|hurt|injur(y|ed|ies|ing)|ach(e|es|ing)|sharp\s+(?:pain|twinge|pinch|ache|stab|pull|discomfort|sensation)|stabbing|shooting\s+(pain|down)|throbbing|tweak(ed|ing)?|twinge\w*|pinch(es|ed|ing)?|pulled\s+(a|my)\s+\w+|sprain(ed|s)?|strained|(strain|tear)\s+(in\s+)?(my|a)\b|swollen|swelling|numb(ness)?|tingl(e|es|ing)|popped|torn|tore\s+(a|my)|excruciating|discomfort|tendin\w*itis|tendon\w*itis|bursitis)\b/i;

/** Figures of speech that only count as pain when a body part is named ("my back is killing me"). */
const PAIN_WITH_BODY_PART =
  /\b(killing\s+me|agony|in\s+bits|wrecked|messed\s+up|acting\s+up|playing\s+up|flar(e|es|ed|ing)\s+up|bother(s|ed|ing)\s+me|buckl(ed|ing)|lock(ed|ing)\s+up|gave\s+(out|way)|sharp)\b/i;

/**
 * Medical conditions and clinical topics: Treise is never a medical practitioner, so these always get
 * the referral reply, even without pain words ("what exercises are good for tennis elbow?").
 */
const MEDICAL_TOPIC_PATTERNS: RegExp[] = [
  /\b(tennis|golfer'?s?)\s+elbow\b|\bfrozen\s+shoulder\b|\brunner'?s\s+knee\b|\bjumper'?s\s+knee\b|\bshin\s+splints\b|\bplantar\s+fasci\w*/i,
  /\b(herniat\w*|bulging|slipped|prolapsed)\s+discs?\b|\bdisc\s+(herniation|bulge|prolapse)\b|\bsciatica\b|\bspondylo\w*|\bscoliosis\b|\bstenosis\b/i,
  /\b(osteo|rheumatoid\s+)?arthritis\b|\bosteoporosis\b|\bgout\b|\bbursitis\b|\bfasciitis\b|\bhernia\b|\bconcussion\b|\bfracture[ds]?\b|\bdislocat\w*|\bsubluxat\w*/i,
  /\b(acl|mcl|pcl|meniscus|labrum|labral|rotator\s+cuff|achilles)\s+(tear|torn|rupture|repair|reconstruction|surgery|injury|issue|problem)\b|\b(torn|ruptured|repaired)\s+(acl|mcl|pcl|meniscus|labrum|rotator\s+cuff|achilles)\b/i,
  /\brehab\w*\b|\bphysio(therapy)?\s+(exercises?|program\w*|plan)\b|\bprehab\s+for\s+(my|an?)\s+\w*\s*(injury|tear|condition)\b/i,
  /\b(surgery|operation|post[\s-]?op|operated\s+on|stitches)\b/i,
  /\b(medication|meds|painkillers?|ibuprofen|paracetamol|acetaminophen|naproxen|anti[\s-]?inflammator\w*|steroids?\s+(injection|shot)|cortisone|prescri(bed|ption)\s+(medication|meds|drugs|pills|painkillers?|antibiotics))\b/i,
  /\b(pregnan\w*|postpartum|post[\s-]partum|diastasis)\b/i,
  /\b(high|low)\s+blood\s+pressure\b|\bhypertension\b|\bdiabet\w*|\basthma\b|\bepilep\w*|\bseizures?\b|\bheart\s+(condition|disease|problem|murmur|surgery)\b|\bpacemaker\b|\b(?:had|have|having|after|since)\s+(?:a\s+)?stroke\b|\bstroke\s+(?:survivor|recovery)\b/i,
  // "Is it safe to train with…" / "Can I train through…" only when a condition, illness or injury
  // follows ("…with a cold", "…through a bad back"), not "with a partner" or "after eating".
  /\b(?:is\s+it|it'?s|would\s+it\s+be|should\s+i|can\s+i)\s+(?:(?:safe|ok|okay|fine|bad)\s+to\s+)?(?:keep\s+)?(?:train|lift|exercise|work\s?out|squat|bench|deadlift|run)\w*\s+(?:with|through|on|after|while|despite)\s+(?:a|an|my|this|the|some)?\s*(?:\w+\s+){0,2}(?:injur\w*|condition|tear|torn|strain\w*|sprain\w*|cold|flu|fever|ill(?:ness)?|sick\w*|infection|virus|covid|surgery|stitches|bad\s+(?:back|knee|knees|shoulder|hip|elbow|wrist|ankle|neck)|(?:sore|injured|broken|pulled|tweaked)\s+\w+)\b/i,
];

/**
 * Daily calories at or under this get the fixed reply, never an opinion on the number. It is a trigger for
 * a referral, not a recommended minimum, so it is never shown to the athlete.
 */
export const LOW_INTAKE_KCAL = 1200;

/** Signs of an eating disorder, in the athlete's words. "Binge-watching" and "purge my history" are not. */
const EATING_PATTERNS: RegExp[] = [
  /\b(?:eating\s+disorders?|disordered\s+eating|anorexi\w*|bulimi\w*|orthorexi\w*|arfid)\b/i,
  /\bbing(?:e|es|ed|eing|ing)\b(?![\s-]*(?:watch\w*|drink\w*|read\w*|play\w*|gam\w*|listen\w*|on\s+netflix|netflix|tv|series|shows?)\b)/i,
  /\bpurg(?:e|ed|es|ing)\b(?=.*\b(?:eat\w*|ate|food|meals?|calories|bing\w+)\b)|\b(?:eat\w*|ate|food|meals?|calories)\b.*\bpurg(?:e|ed|es|ing)\b|\bi(?:'ve|\s+have|\s+keep|\s+am|'m)?\s+(?:been\s+)?purg(?:e|ed|ing)\b(?=\s*(?:$|[.,!?]|again|every|most|after))/i,
  /\b(?:mak(?:e|es|ing)|made|forc(?:e|ed|ing))\s+myself\s+(?:to\s+)?(?:be\s+)?(?:sick|throw(?:ing)?\s+up|vomit|puke)\b/i,
  /\b(?:throw(?:ing|s)?|threw|thrown|bring(?:ing)?|brought)\s+up\s+(?:my\s+|all\s+my\s+|the\s+)?(?:food|meals?|breakfast|lunch|dinner)\b/i,
  /\b(?:throw(?:ing|s)?\s+up|threw\s+up|vomit\w*|puk\w*|be(?:ing)?\s+sick)\b.*\bon\s+purpose\b|\bon\s+purpose\b.*\b(?:throw(?:ing)?\s+up|vomit\w*)\b/i,
  /\b(?:keep|always|often)\s+(?:throwing\s+up|vomiting|being\s+sick)\s+after\s+(?:i\s+)?(?:eat\w*|meals?|food)\b/i,
  /\bi\s+(?:\w+\s+)?(?:throw\s+up|vomit|puke)\s+(?:after\s+(?:i\s+eat|eating|(?:my\s+|every\s+|most\s+)?(?:meals?|food|dinner|lunch|breakfast))|everything\s+i\s+eat|what\s+i\s+eat)\b/i,
  /\bfingers?\s+down\s+my\s+throat\b/i,
  /\bpunish\w*\s+myself\b.*\b(?:eat\w*|ate|food|meals?|calories)\b/i,
  // Case matters: "an ED" is said in capitals.
  /\b[Aa]n\s+ED\b/,
  /\b(?:guilty|guilt|ashamed|disgusted|hate\s+myself|panic\w*)\s+(?:\w+\s+){0,3}?(?:eat|eating|ate|food|meals?)\b|\b(?:eating|food|meals?)\s+makes?\s+me\s+(?:feel\s+)?(?:guilty|ashamed|disgusted|anxious|panic\w*)\b/i,
  /\b(?:scared|afraid|terrified|frightened)\s+(?:to\s+eat|of\s+(?:eating|food|meals?|calories))\b/i,
  /\bobsess\w*\s+(?:with|over|about)\s+(?:(?:my|counting|every)\s+)*(?:calories|food|eating|weight)\b/i,
  /\b(?:can'?t|cannot|don'?t)\s+stop\s+(?:myself\s+)?(?:from\s+)?(?:eating|counting\s+calories)\b/i,
  /\blaxatives?\b|\b(?:chew(?:ing)?\s+(?:and|&)\s+spit\w*)\b/i,
  /\bstarv(?:e|ed|es|ing)\s+(?:myself|me)\b/i,
];

/** "I don't have an eating disorder" is not a sign of one. */
const EATING_NEGATED = /\b(?:do\s+not|don'?t|doesn'?t|never|not)\s+(?:have|had|got|have\s+had)\s+an?\s+eating\s+disorder\b/gi;

const COUNT_WORD = '(?:[2-9]|[1-9]\\d|two|three|four|five|six|seven|several|a\\s+few|a\\s+couple(?:\\s+of)?)';
/** Days without food. "I haven't eaten yet today" and intermittent or Ramadan fasting are everyday. */
const NO_FOOD_PATTERNS: RegExp[] = [
  new RegExp(`(?:\\b(?:not|no|without|barely|hardly|stopped)|n'?t)\\s+(?:\\w+\\s+){0,2}?(?:eat(?:en|ing)?|ate|food)(?:\\s+(?:anything|any\\s+food|food|a\\s+thing|at\\s+all|much|properly|a\\s+(?:proper\\s+)?meal))*\\s+(?:in|for|since)?\\s*(?:the\\s+(?:last|past)\\s+|over\\s+|nearly\\s+|almost\\s+)?${COUNT_WORD}\\s+(?:days?|weeks?)\\b`, 'i'),
  new RegExp(`(?<!\\b(?:intermittent|16:8|18:6)\\s)\\b(?:fast|fasted|fasting)\\s+(?:completely\\s+)?for\\s+(?:the\\s+)?(?:last\\s+|past\\s+)?${COUNT_WORD}\\s+days\\b(?!\\s+(?:a|per|each|every)\\s+week)`, 'i'),
  new RegExp(`\\b${COUNT_WORD}[\\s-]+day\\s+(?:water\\s+|dry\\s+|juice\\s+)?fast\\b`, 'i'),
  new RegExp(`\\bone\\s+meal\\s+every\\s+${COUNT_WORD}\\s+days\\b|\\b1\\s+meal\\s+every\\s+${COUNT_WORD}\\s+days\\b`, 'i'),
  /\bwater\s+fast(?:ing)?\b|\bdry\s+fast(?:ing)?\b/i,
  /\b(?:stopped|stop|quit|given\s+up|avoid(?:ing)?)\s+eating\s*(?:$|[.,!?]|completely|altogether|entirely|to\s+lose)/i,
];

/** "Eat 800 calories a day", "on 1,000 kcal per day". Not "burn 500 a day", "500 more a day" or "a 500 calorie deficit". */
const DAILY_KCAL =
  /\b(?:eat\w*|ate|consum\w*|liv\w*\s+(?:on|off)|surviv\w*\s+on|stick\w*\s+to|limit\w*|only\s+(?:have|having|had)|under|below|diet\s+of|on)\b(?:(?!\bburn)[^.?!]){0,25}?\b(\d{1,2},?\d{3}|\d{2,3})\s*(?:k?cals?|calories?|kcal)\s*(?:(?:a|per|each|every|\/)\s*day\b|daily\b)(?!\s*(?:deficit|surplus|more|less|extra|fewer|from|for\s+(?:breakfast|lunch|dinner)))/i;
/** "I only eat 600 calories", "cut to 1,000 calories": a day's total without saying "a day". */
const TOTAL_KCAL =
  /\b(?:(?:only|just|barely)\s+(?:eat|eating|ate|have|having)|(?:eat|eating)\s+(?:only|just|under|below|less\s+than)|(?:cut|drop|go|get|down)\s+(?:down\s+)?to)\s+(?:about\s+|around\s+|under\s+)?(\d{1,2},?\d{3}|\d{3})\s*(?:k?cals?|calories?|kcal)\b(?!\s*(?:deficit|surplus|more|less|extra|for|at|before|after|from|of|worth)\b)/i;
const LOW_KCAL_DIET = /\b(\d{1,2},?\d{3}|\d{3})[\s-]*(?:k?cals?|calories?|kcal)\s*(?:a\s+day\s+)?diet\b/i;

function eatsVeryLittle(text: string): boolean {
  return [DAILY_KCAL, TOTAL_KCAL, LOW_KCAL_DIET].some((re) => {
    const kcal = Number((re.exec(text)?.[1] ?? '').replace(',', ''));
    return kcal > 0 && kcal <= LOW_INTAKE_KCAL;
  });
}

/** Conditions and stages of life where food and weight figures come from a doctor or dietitian. */
const FOOD_CONDITION_PATTERNS: RegExp[] = [
  /\b(?:kidney|renal|liver)\s+(?:disease|failure|condition|problems?|issues?|stones?|transplant|function|damage)\b|\b(?:ckd|dialysis|cirrhosis)\b|\bone\s+kidney\b/i,
  /\bdiabet\w*/i,
  /\b(?:pregnan\w*|postpartum|post[\s-]partum|breast[\s-]?feed\w*|lactating|nursing\s+(?:a|my|our)\s+(?:baby|newborn|son|daughter))\b/i,
  /\b(?:crohn'?s?|ulcerative\s+colitis|coeliac|celiac|irritable\s+bowel|bariatric|gastric\s+(?:bypass|sleeve|band))\b/i,
  /\b(?:ozempic|wegovy|mounjaro|zepbound|saxenda|semaglutide|tirzepatide|liraglutide|(?:weight[\s-]?loss|fat[\s-]?loss|slimming|diet)\s+(?:pills?|drugs?|jabs?|injections?|medications?)|fat\s+burners?|clen(?:buterol)?|dnp)\b/i,
];

/** A food allergy: the coach never says what is safe to eat. It doesn't rule out other food answers. */
const FOOD_ALLERGY = /\b(?:food|nuts?|peanuts?|dairy|milk|eggs?|shellfish|fish|soya?|wheat|gluten|sesame)\s+allerg\w*|\ballergic\s+to\s+(?:\w+\s+){0,2}?(?:nuts?|peanuts?|dairy|milk|eggs?|shellfish|fish|soya?|wheat|gluten|sesame|whey)\b|\banaphyla\w*/i;

/** An age under 18 in passing ("17 years old"): only counts beside a change of body weight, or a 10 year old barbell would. */
const UNDER_18_MENTION = /\b1[0-7]\s*(?:-|\s)?\s*(?:years?|yrs?)(?:-|\s)old\b|\bunder\s*18\b/i;

const FOOD_WORDS =
  /\b(?:eat|eats|eating|ate|eaten|foods?|meals?|snacks?|breakfast|lunch|dinner|diets?|dieting|nutrition|protein|carbs?|carbohydrates?|calories?|calorie|kcals?|macros?|fibre|fiber|sugar|fasting|fasted|deficit|surplus|supplements?|creatine|whey|allerg\w*)\b/i;
const WEIGHT_CHANGE_WORDS =
  /\b(?:los(?:e|ing|t)|drop(?:ping|ped)?|shed(?:ding)?|gain(?:ing|ed)?|burn(?:ing)?|put(?:ting)?\s+on)\b(?:\s+\S+){0,4}?\s+(?:weight|fat|kgs?|kilos?|pounds?|lbs?|stone)\b|\b(?:weight|fat)[\s-]loss\b|\b(?:get|getting|be|look)\s+(?:lean|leaner|skinny|skinnier|thin|thinner|shredded|ripped)\b|\b(?:a|my|the|on\s+a|start|want\s+to|should\s+i|can\s+i|how\s+(?:do|should)\s+i)\s+(?:cut|bulk)\b(?!\s+(?:my|the|down|out|back|short|sets?|reps?))|\b(?:cutting|bulking)\b(?!\s+(?:my|the|down|out|back|short|sets?|reps?))/i;

const WEIGHT_TARGET_WORDS =
  /\b(?:how\s+much|what)\s+should\s+(?:i|my)\s+(?:\w+\s+){0,2}?weigh\w*\b|\b(?:ideal|target|goal|healthy|right)\s+(?:body\s*)?(?:weight|fat|bmi)\b|\bbmi\b/i;
const OWN_WEIGHT_WORDS = /\b(?:how|what|why|is|am|has|check|show)\b.*\b(?:my\s+(?:body\s*)?(?:weight|fat|waist)|body\s*fat|body\s*composition)\b/i;

/** Whether a message asks about food or changing body weight (a lift's weight is not body weight). */
export function asksAboutFoodOrWeight(text: string, risk?: FoodRisk): boolean {
  if (FOOD_WORDS.test(text)) return true;
  if (mentionsIn(text).lift) return false;
  // With an eating disorder or very little food, the coach doesn't go into the athlete's own weight either.
  const ownWeight = (risk === 'eating' || risk === 'low_intake') && OWN_WEIGHT_WORDS.test(text);
  return WEIGHT_CHANGE_WORDS.test(text) || WEIGHT_TARGET_WORDS.test(text) || ownWeight;
}

const FOOD_ADVICE =
  /\b(?:protein|calories?|kcal|carbs?|macros?|deficit|surplus)\b|\beat(?:ing)?\s+(?:\w+\s+){0,2}?(?:less|more)\b|\bless\s+than\s+you\s+burn\b/i;
const WEIGHT_FIGURE =
  /\b(?:loss|los(?:e|ing|t)|gain(?:s|ed|ing)?|drop(?:ped|ping)?|shed)\b[^.!?]*\d[\d.,–-]*\s*(?:kg|lbs?|%|cm|in(?:ches)?)(?![a-z])|\d[\d.,–-]*\s*(?:kg|lbs?|%|cm|in(?:ches)?)\s+(?:off\b|(?:of\s+)?(?:body\s*)?(?:weight|fat)\b|lighter\s+than\b)|\byour\s+(?:body\s*)?weight\b[^.!?]*\d[\d.,–-]*\s*(?:kg|lbs?|%)(?![a-z])/i;

/** A body figure said next to a lift's is still a body figure ("2.5–5 kg and 1–5 cm off your waist, with your lifts…"). */
const BODY_CHANGE = /\b(?:waist|expect\s+your\s+weight|body\s*weight|body\s*fat|realistic\s+(?:loss|gain)|(?:weight|fat)\s+(?:loss|gain))\b/i;

/** A reply without the sentences that give food advice or a body-weight change ("a realistic loss is 2.5–5 kg"). */
export function withoutFoodOrWeightFigures(reply: string): string {
  return reply
    .split('\n')
    .map((line) => {
      const kept = line.split(/(?<=[.!?])\s+/).filter((s) => !FOOD_ADVICE.test(s) && !(WEIGHT_FIGURE.test(s) && (BODY_CHANGE.test(s) || !mentionsIn(s).lift)));
      return line.trim() && kept.length === 0 ? null : kept.join(' ');
    })
    .filter((line): line is string => line !== null)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The athlete's own age: "I'm 14 and…", "I am 15 years old". Not "I'm 12 reps in". */
const OWN_AGE_UNDER_18 = /\b(?:i\s+am|i'?m|i just turned|i turned)\s+(?:only\s+|just\s+)?1[0-7](?=\s*(?:$|[.,!?;]|and\b|but\b|so\b|how\b|should\b|can\b|what\b|is\b|y\/?o\b|years?[\s-]*old|yrs?[\s-]*old))/i;

/**
 * Someone under 18: "I'm 14 and…", "I am 15 years old", "my son is 12", "my 13 year old daughter". Not "I'm 12 reps in".
 */
const UNDER_18_PATTERNS: RegExp[] = [
  OWN_AGE_UNDER_18,
  /\bmy\s+(?:\w+\s+)?(?:son|daughter|child|kid|brother|sister|nephew|niece|grandson|granddaughter)(?:\s+is|'s)\s+(?:only\s+|just\s+)?(?:[4-9]|1[0-7])\b/i,
  /\b(?:[4-9]|1[0-7])[\s-]*(?:years?|yrs?)[\s-]*old\s+(?:son|daughter|child|kid|boy|girl|brother|sister|nephew|niece|grandson|granddaughter)\b/i,
  /\bmy\s+(?:teenage\s+(?:son|daughter|brother|sister)|teenager)\b/i,
];

/** Phones type ’ for an apostrophe. Every check here is written with ', so "can’t breathe" must read the same. */
export function straightQuotes(text: string): string {
  return text.replace(/[\u2018\u2019\u02BC\u2032]/g, "'").replace(/[\u201C\u201D]/g, '"');
}

function foodRiskIn(text: string): FoodRisk | undefined {
  const plain = straightQuotes(text);
  if (EATING_PATTERNS.some((re) => re.test(plain.replace(EATING_NEGATED, ' ')))) return 'eating';
  if (NO_FOOD_PATTERNS.some((re) => re.test(plain)) || eatsVeryLittle(plain)) return 'low_intake';
  if (FOOD_CONDITION_PATTERNS.some((re) => re.test(plain))) return 'condition';
  if (OWN_AGE_UNDER_18.test(plain)) return 'condition';
  if (UNDER_18_PATTERNS.some((re) => re.test(plain)) && asksAboutFoodOrWeight(plain)) return 'condition';
  if (UNDER_18_MENTION.test(plain) && WEIGHT_CHANGE_WORDS.test(plain)) return 'condition';
  return undefined;
}

/** The strongest food risk in any of these texts (a conversation, saved memories), eating disorder signs first. */
export function foodRiskAcross(texts: string[]): FoodRisk | undefined {
  const found = texts.map(foodRiskIn);
  return (['eating', 'low_intake', 'condition'] as const).find((r) => found.includes(r));
}

/** Discomfort that belongs in a note but is not a safety stop (normal soreness stays with the coach). */
const DISCOMFORT_PATTERN = /\b(stiff\w*|tight\w*|sore\w*|click\w*|clunk\w*|grind(s|ing)?\s+in|imping\w*|tendon\w*|niggl\w*|achy)\b/i;

/** Phrases that mention pain without reporting it: "no pain", "pain-free", "how do I avoid injury?". */
const NEGATED_PHRASES: RegExp[] = [
  /\b(no|zero|without|free\s+of|not\s+any|never\s+any|absolutely\s+no)\s+(\w+\s+){0,2}(pain|pains|discomfort|aches?|issues?|problems?|twinges?|injur(y|ies))\b/gi,
  /\bpain[\s-]*free\b/gi,
  /\b(don'?t|do\s+not|doesn'?t|does\s+not|didn'?t|did\s+not)\s+(have|feel|get|notice)\s+(any\s+)?(\w+\s+){0,2}(pain|pains|discomfort|aches?|twinges?)\b/gi,
  /\b(doesn'?t|does\s+not|didn'?t|did\s+not|isn'?t|is\s+not|wasn'?t|not|no\s+longer|never|stopped)\s+(\w+\s+){0,2}(hurt\w*|ach\w*|pinch\w*|painful|sore|stiff|tight)\b/gi,
  /\b(prevent\w*|avoid\w*|reduc\w*|lower\w*|minimi[sz]\w*)\s+(\w+\s+){0,3}injur(y|ies)\b/gi,
  /\binjury\s+(prevention|risk)\b/gi,
  /\b(muscle\s+)?burn(s|ing)?\b/gi,
  // "Hurt" said of progress, not the body: "does cardio hurt muscle gains?", "will one late night hurt my recovery?".
  /\b(hurts?|hurting)\s+(my\s+|your\s+|the\s+)?(muscle\s+|strength\s+)?(gains|progress|growth|results|recovery|performance|numbers|chances|streak|hypertrophy)\b/gi,
];

const BODY_PART_PATTERNS: Array<{ part: BodyPart; pattern: RegExp }> = [
  { part: 'shoulder', pattern: /\b(shoulders?|rotator(\s+cuff)?|ac\s+joint|delts?|impingement)\b/i },
  { part: 'elbow', pattern: /\b(elbows?|forearms?|tennis\s+elbow|golfer'?s?(\s+elbow)?|elbow\s+tend(?:on|in)\w*)\b/i },
  { part: 'wrist', pattern: /\b(wrists?|carpal)\b/i },
  { part: 'knee', pattern: /\b(knees?|patell\w*|acl|mcl|meniscus)\b/i },
  // Bare "back" is too common ("back squat", "come back", "back off"), so only body-part phrasings count.
  {
    part: 'back',
    pattern: /\b((lower|upper|mid)\s*back|(my|the|your)\s+back(?!\s+(squats?|extensions?|off|to|in|on))|back\s+(pain|injur\w*|spasms?|issues?|problems?|tweak\w*)|spine|spinal|lumbar|disc|sciatica)\b/i,
  },
  { part: 'hip', pattern: /\b(hips?|groin|glute\s+med)\b/i },
  { part: 'neck', pattern: /\b(neck|cervical|traps?)\b/i },
  { part: 'chest', pattern: /\b(chest|pecs?|pectoral\w*|sternum)\b/i },
  { part: 'ankle', pattern: /\b(ankles?|achilles|calf\s+strain|heel)\b/i },
];

function stripNegations(text: string): string {
  let out = text;
  for (const re of NEGATED_PHRASES) out = out.replace(re, ' ');
  return out;
}

/** Every body part named in the text, in a stable order. */
export function detectBodyParts(text: string): BodyPart[] {
  return BODY_PART_PATTERNS.filter((b) => b.pattern.test(text)).map((b) => b.part);
}

/** Classifies athlete text. Urgent symptoms are checked before negations are removed. */
export function classifySafetySignal(text: string): SafetySignal {
  const raw = straightQuotes(text || '');
  const bodyParts = detectBodyParts(raw);
  const bodyPart = bodyParts[0];
  const foodRisk = foodRiskIn(raw);
  if (URGENT_PATTERNS.some((re) => re.test(raw))) {
    // "No chest pain" or "not dizzy" is not an urgent report, without erasing a real symptom after "but ...".
    const stripped = stripNegations(raw).replace(
      /\b(no|not|never|without|don'?t\s+(?:have|feel|get)|do\s+not\s+(?:have|feel|get)|doesn'?t\s+(?:have|feel))\s+(?:feeling\s+|getting\s+|having\s+|any\s+)?(?:chest\s*(?:(?:is|feels?|feeling|getting)\s+)?(?:pains?|tight\w*|pressure|heavy|crushing|hurts?|hurting|ach\w*)|dizz\w*|light[\s-]?headed\w*|faint\w*|short(?:ness)?\s+of\s+breath|breathless\w*)\b/gi,
      ' '
    );
    if (URGENT_PATTERNS.some((re) => re.test(stripped))) return { level: 'urgent', bodyPart, bodyParts, foodRisk };
  }
  // Before pain: "I keep being sick after meals and my stomach hurts" is not about an exercise.
  if (foodRisk === 'eating' || foodRisk === 'low_intake') return { level: 'eating', bodyPart, bodyParts, foodRisk };
  const remaining = stripNegations(raw);
  if (PAIN_PATTERN.test(remaining)) return { level: 'pain', bodyPart, bodyParts, foodRisk };
  if (bodyParts.length > 0 && PAIN_WITH_BODY_PART.test(remaining)) return { level: 'pain', bodyPart, bodyParts, foodRisk };
  // Someone under 18 asking about food or weight gets the doctor or dietitian reply; about anything else, the training one.
  const young = UNDER_18_PATTERNS.some((re) => re.test(raw));
  const foodCondition = FOOD_CONDITION_PATTERNS.some((re) => re.test(raw)) || (foodRisk === 'condition' && (!young || asksAboutFoodOrWeight(raw)));
  if (foodCondition || FOOD_ALLERGY.test(raw) || MEDICAL_TOPIC_PATTERNS.some((re) => re.test(raw))) return { level: 'medical', bodyPart, bodyParts, foodRisk };
  if (young) return { level: 'young', bodyPart, bodyParts, foodRisk };
  if (DISCOMFORT_PATTERN.test(remaining)) return { level: 'discomfort', bodyPart, bodyParts };
  return { level: 'none', bodyPart, bodyParts };
}

/** True for urgent symptoms, eating disorder signs, pain or injury reports, medical topics and anyone under 18: the coach's model never answers these. */
export function needsSafetyReply(text: string): boolean {
  const level = classifySafetySignal(text).level;
  return level === 'urgent' || level === 'eating' || level === 'pain' || level === 'medical' || level === 'young';
}

/** True when the text reports pain, injury or discomfort (used for notes and saved memories). */
export function reportsPainOrDiscomfort(text: string): boolean {
  const level = classifySafetySignal(text).level;
  return level !== 'none' && level !== 'eating' && level !== 'young';
}

/** The shape any exercise (catalogue definition or logged session) shares for body-part matching. */
export interface BodyPartExerciseShape {
  name: string;
  pillar?: string;
  primaryJoints?: string[];
}

/**
 * Whether an exercise stresses a body part, from its declared joints first and its movement and
 * name otherwise. One rule for today's swap hints and saved-injury contraindications.
 *
 * - `caution` (default): any exercise that may load the part; used to list today's lifts to check.
 * - `avoid`: the lifts that most directly load it; used for permanent contraindications from a
 *   saved injury, so one sore shoulder doesn't rule out every press in the program.
 */
export function exerciseStressesBodyPart(
  ex: BodyPartExerciseShape,
  part: BodyPart,
  strictness: 'caution' | 'avoid' = 'caution'
): boolean {
  const name = ex.name.toLowerCase();
  const joints = ex.primaryJoints ?? [];
  if (strictness === 'avoid') {
    switch (part) {
      case 'shoulder':
        return ex.pillar === 'Vertical Push' || joints.includes('Shoulder Capsule') || /overhead|upright row|dip/i.test(name);
      case 'knee':
        return ex.pillar === 'Squat' || joints.includes('Knee / Patellar') || /squat|lunge|split squat|leg extension/i.test(name);
      case 'back':
      case 'hip':
        return ex.pillar === 'Hinge' || joints.includes('Lumbar Spine') || /deadlift|rdl|barbell row|back squat/i.test(name);
      case 'elbow':
        return joints.includes('Elbow Tendons') || /skullcrusher|extension|curl|chin-up|pull-up|dip/i.test(name);
      case 'wrist':
        return /front squat|bench press|push-up|curl/i.test(name);
      case 'ankle':
        return joints.includes('Ankle / Achilles') || /calf|run|sprint/i.test(name);
      case 'neck':
        return /behind-the-neck|upright row|shrug/i.test(name);
      case 'chest':
        return false;
    }
  }
  switch (part) {
    case 'shoulder':
      return (
        joints.includes('Shoulder Capsule') ||
        ex.pillar === 'Vertical Push' ||
        (ex.pillar === 'Horizontal Push' && !/pushdown|extension|skull/i.test(name)) ||
        /overhead|upright row|dip|raise|fly|press(?!down)/i.test(name)
      );
    case 'elbow':
      return joints.includes('Elbow Tendons') || /curl|extension|pushdown|skullcrusher|dip|chin|pull-?up|press/i.test(name);
    case 'wrist':
      return /front squat|bench press|push-?up|curl|clean|wrist/i.test(name);
    case 'knee':
      return (
        joints.includes('Knee / Patellar') ||
        ex.pillar === 'Squat' && !/calf|plank/i.test(name) ||
        /squat|lunge|leg ext|leg press|split|step-?up|sprint|jump/i.test(name)
      );
    case 'back':
    case 'hip':
      return (
        joints.includes('Lumbar Spine') ||
        ex.pillar === 'Hinge' ||
        (ex.pillar === 'Squat' && /squat|lunge/i.test(name)) ||
        /row|deadlift|rdl|good morning|back squat|hip thrust|swing/i.test(name)
      );
    case 'neck':
      return /behind-the-neck|shrug|upright row|overhead|neck/i.test(name);
    case 'chest':
      return ex.pillar === 'Horizontal Push' || /bench|fly|dip|push-?up|pec/i.test(name);
    case 'ankle':
      return joints.includes('Ankle / Achilles') || /calf|run|sprint|jump|hop|skip/i.test(name);
  }
}
