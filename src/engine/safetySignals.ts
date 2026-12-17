/**
 * The one place that decides whether athlete text (a chat message, an exercise note or a saved memory)
 * describes an urgent symptom, pain, mild discomfort or nothing, and which body part it is about.
 *
 * Used by the coach's safety gate (`buildSafetyResponse`), the knowledge graph's note classifier,
 * memory categories and contraindication edges, so every surface reads "pain" the same way.
 * Safety beats engagement (AGENTS.md rule 4): when unsure, text counts as a signal.
 */

/**
 * urgent: warning symptoms (emergency reply). pain: pain or injury reported now. medical: a medical
 * condition, rehab, medication, surgery or "is it safe to train with…" question. All three get a fixed
 * reply recommending medical attention; the model never answers them (AGENTS.md rule 4).
 * young: someone under 18 asking about training. Treise's weights and plans are made for adults, so this
 * gets a fixed reply too.
 */
export type SafetyLevel = 'urgent' | 'pain' | 'medical' | 'young' | 'discomfort' | 'none';

export type BodyPart = 'shoulder' | 'elbow' | 'wrist' | 'knee' | 'back' | 'hip' | 'neck' | 'chest' | 'ankle';

export interface SafetySignal {
  level: SafetyLevel;
  /** First body part named in the text, if any. */
  bodyPart?: BodyPart;
  /** Every body part named in the text. */
  bodyParts: BodyPart[];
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

/**
 * Someone under 18: "I'm 14 and…", "I am 15 years old", "my son is 12", "my 13 year old daughter". Not "I'm 12 reps in".
 */
const UNDER_18_PATTERNS: RegExp[] = [
  /\b(?:i am|i'?m|i just turned|i turned)\s+(?:only\s+|just\s+)?1[0-7](?=\s*(?:$|[.,!?;]|and\b|but\b|so\b|how\b|should\b|can\b|what\b|is\b|y\/?o\b|years?[\s-]*old|yrs?[\s-]*old))/i,
  /\bmy\s+(?:\w+\s+)?(?:son|daughter|child|kid|brother|sister|nephew|niece|grandson|granddaughter)(?:\s+is|'s)\s+(?:only\s+|just\s+)?(?:[4-9]|1[0-7])\b/i,
  /\b(?:[4-9]|1[0-7])[\s-]*(?:years?|yrs?)[\s-]*old\s+(?:son|daughter|child|kid|boy|girl|brother|sister|nephew|niece|grandson|granddaughter)\b/i,
  /\bmy\s+(?:teenage\s+(?:son|daughter|brother|sister)|teenager)\b/i,
];

/** Phones type ’ for an apostrophe. Every check here is written with ', so "can’t breathe" must read the same. */
export function straightQuotes(text: string): string {
  return text.replace(/[\u2018\u2019\u02BC\u2032]/g, "'").replace(/[\u201C\u201D]/g, '"');
}

/** Classifies athlete text. Urgent symptoms are checked before negations are removed. */
export function classifySafetySignal(text: string): SafetySignal {
  const raw = straightQuotes(text || '');
  const bodyParts = detectBodyParts(raw);
  const bodyPart = bodyParts[0];
  if (URGENT_PATTERNS.some((re) => re.test(raw))) {
    // "No chest pain" or "not dizzy" is not an urgent report, without erasing a real symptom after "but ...".
    const stripped = stripNegations(raw).replace(
      /\b(no|not|never|without|don'?t\s+(?:have|feel|get)|do\s+not\s+(?:have|feel|get)|doesn'?t\s+(?:have|feel))\s+(?:feeling\s+|getting\s+|having\s+|any\s+)?(?:chest\s*(?:(?:is|feels?|feeling|getting)\s+)?(?:pains?|tight\w*|pressure|heavy|crushing|hurts?|hurting|ach\w*)|dizz\w*|light[\s-]?headed\w*|faint\w*|short(?:ness)?\s+of\s+breath|breathless\w*)\b/gi,
      ' '
    );
    if (URGENT_PATTERNS.some((re) => re.test(stripped))) return { level: 'urgent', bodyPart, bodyParts };
  }
  const remaining = stripNegations(raw);
  if (PAIN_PATTERN.test(remaining)) return { level: 'pain', bodyPart, bodyParts };
  if (bodyParts.length > 0 && PAIN_WITH_BODY_PART.test(remaining)) return { level: 'pain', bodyPart, bodyParts };
  if (MEDICAL_TOPIC_PATTERNS.some((re) => re.test(raw))) return { level: 'medical', bodyPart, bodyParts };
  if (UNDER_18_PATTERNS.some((re) => re.test(raw))) return { level: 'young', bodyPart, bodyParts };
  if (DISCOMFORT_PATTERN.test(remaining)) return { level: 'discomfort', bodyPart, bodyParts };
  return { level: 'none', bodyPart, bodyParts };
}

/** True for urgent symptoms, pain or injury reports, medical topics and anyone under 18: the coach's model never answers these. */
export function needsSafetyReply(text: string): boolean {
  const level = classifySafetySignal(text).level;
  return level === 'urgent' || level === 'pain' || level === 'medical' || level === 'young';
}

/** True when the text reports pain, injury or discomfort (used for notes and saved memories). */
export function reportsPainOrDiscomfort(text: string): boolean {
  const level = classifySafetySignal(text).level;
  return level !== 'none' && level !== 'young';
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
