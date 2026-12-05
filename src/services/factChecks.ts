/**
 * Checks shared by the AI-written texts. A small model keeps the right numbers but sometimes hangs
 * the wrong thing on them ("11 of 21 lifts" becomes "21 repetitions"), which a number check alone
 * can't see.
 */
import { stripThousandsCommas } from '../utils/typography';
import { WEIGHT_WITH_UNIT } from '../utils/units';

const COUNTED = '(lifts?|sets?|reps?|repetitions?|sessions?|workouts?|personal bests?|exercises?|days?|weeks?|steps?)';
const stem = (noun: string) =>
  noun
    .toLowerCase()
    .replace(/^repetitions?$/, 'rep')
    .replace(/s$/, '');

/**
 * The first figure the text counts in a unit the facts don't use for that figure, e.g. "21
 * repetitions" when the facts say "21 lifts". Undefined when every counted figure matches a fact.
 */
export function mislabelledFigure(text: string, facts: string[]): string | undefined {
  const cleanFacts = facts.map(stripThousandsCommas);
  const pattern = new RegExp(`\\b(\\d+(?:\\.\\d+)?)\\s+(?:working\\s+|hard\\s+|repeated\\s+|planned\\s+|training\\s+|daily\\s+)?${COUNTED}\\b`, 'gi');
  for (const match of stripThousandsCommas(text).matchAll(pattern)) {
    const [whole, number, noun] = match;
    const unit = stem(noun);
    const supported = cleanFacts.some((fact) => {
      const lower = fact.toLowerCase();
      return new RegExp(`(?<![\\d.])${number.replace('.', '\\.')}(?!\\d|\\.\\d)`).test(lower) && new RegExp(`\\b${unit}`).test(lower.replace(/repetitions?/g, 'rep'));
    });
    if (!supported) return whole;
  }
  return undefined;
}

/**
 * The first weight in the text whose unit (kg vs lb) does not match how that figure appears in the facts.
 */
export function mismatchedWeightUnit(text: string, facts: string[]): string | undefined {
  const joined = stripThousandsCommas(facts.join(' '));
  for (const match of stripThousandsCommas(text).matchAll(new RegExp(WEIGHT_WITH_UNIT.source, 'gi'))) {
    const [, value, rawUnit] = match;
    const unit = rawUnit.toLowerCase().startsWith('k') ? 'kg' : 'lb';
    const unitPattern = unit === 'kg' ? '(?:kg|kilos?)' : '(?:lbs?|pounds?)';
    if (!new RegExp(`(?<![\\d.])${value.replace('.', '\\.')}\\s*${unitPattern}\\b`, 'i').test(joined)) {
      return `${value} ${unit}`;
    }
  }
  return undefined;
}

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/**
 * The first number written as a word ("four", "twenty-four") that isn't a figure in the facts.
 * "One" is skipped: it is usually a pronoun ("this one"). Undefined when every spelled number matches.
 */
export function spelledNumberNotInFacts(text: string, facts: string[]): string | undefined {
  const known = new Set((stripThousandsCommas(facts.join(' ')).match(/\d+(?:\.\d+)?/g) || []).map(Number));
  const words = `(${TENS.filter(Boolean).join('|')})(?:[\\s-](${UNITS.slice(1, 10).join('|')}))?|(${UNITS.slice(2).join('|')})`;
  for (const match of text.toLowerCase().matchAll(new RegExp(`\\b(?:${words})\\b`, 'g'))) {
    const [whole, tens, unit, small] = match;
    const value = small ? UNITS.indexOf(small) : TENS.indexOf(tens) * 10 + (unit ? UNITS.indexOf(unit) : 0);
    if (!known.has(value)) return whole;
  }
  return undefined;
}

/**
 * Remembers fact keys whose model output failed validation checks twice so switching tabs or
 * reopening the app does not repeatedly burn API calls on the same prompt. Network/offline misses
 * are never recorded here so they can retry once connectivity returns.
 */
const REJECTED_CACHE_KEY = 'treise_ai_rejected_v1';
const MAX_REJECTED_KEYS = 120;

function readRejectedKeys(): string[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(REJECTED_CACHE_KEY) : null;
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function wasPromptRejected(key: string): boolean {
  return readRejectedKeys().includes(key);
}

export function markPromptRejected(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const next = readRejectedKeys().filter((k) => k !== key);
    next.push(key);
    localStorage.setItem(REJECTED_CACHE_KEY, JSON.stringify(next.slice(-MAX_REJECTED_KEYS)));
  } catch {
    // Storage unavailable: safe to ignore.
  }
}

export function clearRejectedPromptCache(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(REJECTED_CACHE_KEY);
  } catch {
    // ignore
  }
}

/**
 * The first clinical phrase in a model answer: a diagnosis, treatment, rehab, medication, or a claim
 * that training with pain or an injury is safe. Treise is never a medical practitioner
 * (contentStrategy.ts MEDICAL_BOUNDARY), so any answer containing one is rejected. Recommending a
 * doctor or physiotherapist is allowed.
 */
export function clinicalAdviceIn(text: string): string | undefined {
  const patterns: RegExp[] = [
    /\bdiagnos\w*/i,
    /\byou(?:'ve| have| may have| might have| probably have| likely have)\s+(?:a |an |some )?(?:\w+\s){0,2}(?:tear|strain|sprain|tendin\w*|tendon\w*\s+issue|impingement|bursitis|arthritis|hernia\w*|injury)\b/i,
    /\brehab\w*\b/i,
    /\bphysio(?:therapy)?[\s-]+(?:exercises?|routine|protocol)\b/i,
    /\b(?:it'?s|it is|that'?s|that is|should be|is)\s+(?:safe|fine|ok|okay)\s+to\s+(?:keep\s+)?(?:train|lift|exercise|work\s?out|squat|bench|press)\w*\s+(?:with|through|on|despite)\b/i,
    /\b(?:ibuprofen|paracetamol|acetaminophen|naproxen|painkillers?|anti[\s-]?inflammator\w*|cortisone)\b/i,
    /\b(?:ice|heat|compress|elevate)\s+(?:it|the\s+area|the\s+joint|your\s+\w+)\b|\bR\.?I\.?C\.?E\.?\b/,
    /\b(?:treat|treatment|heal|healing|cure)\s+(?:for\s+|of\s+)?(?:your|the|this|that|a)\s+(?:injury|pain|tendon\w*|joint|strain|sprain|condition)\b/i,
    /\b(?:strengthen|exercises?|stretch(?:es)?)\s+(?:to|that)\s+(?:fix|heal|treat|rehab\w*|cure|help\s+(?:your|the)\s+(?:injury|pain))\b/i,
  ];
  // Disclaimers ("I can't diagnose…", "never take painkillers without…") are allowed; a clause after
  // ", but" is still checked ("I can't diagnose, but you probably have a strain").
  const checked = text.replace(
    /\b(?:i\s+)?(?:can'?t|cannot|can\s+not|(?:am|'m)\s+not\s+able\s+to|not\s+able\s+to|won'?t|never|not\s+a\s+medical)\b.*?(?=,\s*but\b|[.!?;]|$)/gi,
    ' '
  );
  for (const re of patterns) {
    const m = re.exec(checked);
    if (m) return m[0];
  }
  return undefined;
}
