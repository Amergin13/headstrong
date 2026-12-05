const PRESERVED_PROPER_WORDS = new Set([
  'Romanian',
  'Bulgarian',
  'Russian',
  'Arnold',
  'Pendlay',
  'Zercher',
  'Jefferson',
  'Hack',
  'Smith',
  'Zottman',
  'Nordic',
  'Whoop',
  'Fitbit',
  'Strava',
  'Google',
]);

function lowercaseWordPart(part: string): string {
  const clean = part.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
  if (!clean) return part;
  // Keep single uppercase letters (e.g. "Full body A") and all-caps acronyms (e.g. "RDL", "TRX", "DB", "EZ", "HRV", "PR", "BW").
  if (/^[A-Z]$/.test(clean) || (/^[A-Z0-9]{2,}$/.test(clean) && /[A-Z]/.test(clean))) {
    return part;
  }
  if (PRESERVED_PROPER_WORDS.has(clean)) {
    return part;
  }
  return part.toLowerCase();
}

function sentenceCaseClause(clause: string): string {
  const trimmed = clause.trim();
  if (!trimmed) return clause;
  const tokens = trimmed.split(/(\s+)/);
  let seenFirstWord = false;
  return tokens
    .map((tok) => {
      if (/^\s+$/.test(tok) || tok === '/' || tok === '•' || tok === '—' || tok === '-') {
        return tok;
      }
      const subParts = tok.split('-');
      const formattedParts = subParts.map((part, idx) => {
        if (!seenFirstWord && idx === 0 && /[A-Za-z]/.test(part)) {
          seenFirstWord = true;
          const clean = part.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
          if (/^[A-Z0-9]{2,}$/.test(clean) || PRESERVED_PROPER_WORDS.has(clean)) {
            return part;
          }
          return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
        }
        if (!seenFirstWord && idx === 0 && /^\d+$/.test(part)) {
          seenFirstWord = true;
          return part;
        }
        return lowercaseWordPart(part);
      });
      return formattedParts.join('-');
    })
    .join('');
}

/**
 * Formats a title or exercise name in sentence case (e.g. "Barbell Back Squat" -> "Barbell back squat",
 * "Full Body A" -> "Full body A", "Today: Full Body A" -> "Today: Full body A") while preserving
 * single-letter identifiers ("A", "B"), acronyms ("RDL", "TRX", "DB"), and proper nouns ("Romanian", "Whoop").
 */
export function formatSentenceCase(text: string): string {
  if (!text) return text;
  return text
    .split(': ')
    .map((segment) => sentenceCaseClause(segment))
    .join(': ');
}

/** Joins words for a sentence: "a", "a and b", "a, b and c". */
export function listAnd(items: string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * Exercise and workout names inside a sentence, as people write them: "Swapped incline dumbbell press
 * for flat dumbbell press." A name that starts a sentence or line keeps its capital; acronyms
 * ("RDL"), single letters ("Full body A") and proper nouns ("Romanian") are kept.
 */
export function sentenceCaseNamesInProse(text: string, names: string[]): string {
  if (!text) return text;
  const unique = [...new Set(names.filter((n) => n && /\s/.test(n.trim()) && /^[A-Z]/.test(n)))].sort((a, b) => b.length - a.length);
  let out = text;
  for (const name of unique) {
    if (!out.includes(name)) continue;
    const cased = formatSentenceCase(name);
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(^|[\\s\\S])(\\*\\*)?${escaped}`, 'g'), (match, before: string, bold = '', offset: number) => {
      const preceding = out.slice(0, offset + before.length).replace(/\*+$/, '');
      const startsSentence = preceding.trim() === '' || /(?:[.!?:]\s*|\n\s*|•\s*|^\s*)$/.test(preceding) || /\n[-•]\s*$/.test(preceding);
      const first = cased.charAt(0);
      const keepCapital = startsSentence || PRESERVED_PROPER_WORDS.has(cased.split(/\s/)[0]) || /^[A-Z0-9]{2,}\b/.test(cased);
      return `${before}${bold}${keepCapital ? first.toUpperCase() : first.toLowerCase()}${cased.slice(1)}`;
    });
  }
  return out;
}

/** "1 workout", "3 workouts": a count with its noun in the right number. */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** Drops thousands separators ("1,250" -> "1250") so read-aloud checks and the model see plain numbers. */
export function stripThousandsCommas(s: string): string {
  return s.replace(/(\d),(?=\d{3}\b)/g, '$1');
}
