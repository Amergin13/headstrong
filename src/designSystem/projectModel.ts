/**
 * Project status model for the design-system site's Project page. Pure functions over the
 * text of docs/RELEASE_PLAN.md, the QA status files and the review sheets, so the page always
 * shows what those files say (they are the source; this file only reads them).
 */

export interface ChecklistItem {
  done: boolean;
  text: string;
}

export type UnitStatus = 'Doing' | 'Review' | 'Next' | 'Blocked' | 'Done';

export interface WorkUnit {
  id: string;
  title: string;
  priority: string;
  status: UnitStatus;
  statusNote: string;
  useCases: string;
  outcome?: string;
  evidence?: string;
  doneWhen?: string;
  notes: string[];
  checklist: ChecklistItem[];
}

export interface UseCase {
  id: string;
  title: string;
  scenarios: string[];
  automated: string;
  good: string;
}

export interface Horizon {
  name: string;
  what: string;
  status: string;
}

export interface ReleasePlan {
  written: string;
  basedOn: string;
  horizons: Horizon[];
  releaseBar: string[];
  units: WorkUnit[];
  order: string;
  useCases: UseCase[];
  h3Intro: string;
  h3Criteria: string[];
  later: string[];
}

interface Section {
  title: string;
  body: string;
}

function splitSections(markdown: string, marker: '## ' | '### '): Section[] {
  const sections: Section[] = [];
  let current: Section | null = null;
  for (const line of markdown.split('\n')) {
    if (line.startsWith(marker)) {
      current = { title: line.slice(marker.length).trim(), body: '' };
      sections.push(current);
    } else if (current) {
      current.body += `${line}\n`;
    }
  }
  return sections;
}

function tableRows(body: string): string[][] {
  return body
    .split('\n')
    .filter((l) => l.trim().startsWith('|'))
    .map((l) =>
      l
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => c.trim())
    )
    .filter((cells) => !cells.every((c) => /^:?-+:?$/.test(c)))
    .slice(1);
}

function listItems(body: string, numbered: boolean): string[] {
  const re = numbered ? /^\d+\.\s+(.*)$/ : /^-\s+(?!\[[ x]\])(.*)$/;
  return body
    .split('\n')
    .map((l) => l.trim().match(re)?.[1])
    .filter((x): x is string => Boolean(x));
}

function field(body: string, name: string): string | undefined {
  const m = body.match(new RegExp(`\\*\\*${name}:\\*\\*\\s*(.+)`));
  return m?.[1].trim();
}

function plainCode(text: string): string {
  return text.replace(/`/g, '');
}

export function parseStatus(raw: string): { status: UnitStatus; note: string } {
  const [head, ...rest] = raw.split(':');
  const status = (['Doing', 'Review', 'Next', 'Blocked', 'Done'] as UnitStatus[]).find((s) => head.trim() === s) ?? 'Next';
  return { status, note: rest.join(':').trim() };
}

export function parseReleasePlan(markdown: string): ReleasePlan {
  const sections = splitSections(markdown, '## ');
  const find = (prefix: string) => sections.find((s) => s.title.startsWith(prefix))?.body ?? '';

  const header = markdown.split('\n').find((l) => l.startsWith('**Written:**')) ?? '';
  const written = header.match(/\*\*Written:\*\*\s*([^·]+)/)?.[1].trim() ?? '';
  const basedOn = header.match(/\*\*Based on:\*\*\s*([^·]+)/)?.[1].trim() ?? '';

  const horizons = tableRows(find('Horizons')).map(([name, what, status]) => ({
    name: name.replace(/\*\*/g, ''),
    what,
    status: status.replace(/\*\*/g, ''),
  }));

  const boardBody = find('H1 board');
  const boardRows = tableRows(boardBody);
  const unitSections = splitSections(boardBody, '### ');
  const units: WorkUnit[] = boardRows.map(([id, title, priority, statusRaw, useCases]) => {
    const section = unitSections.find((s) => s.title.startsWith(id));
    const body = section?.body ?? '';
    const checklist = body
      .split('\n')
      .map((l) => l.trim().match(/^- \[([ x])\]\s+(.*)$/))
      .filter((m): m is RegExpMatchArray => Boolean(m))
      .map((m) => ({ done: m[1] === 'x', text: m[2] }));
    const notes = body
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p && !p.startsWith('- ') && !/^\*\*(Outcome|Evidence now|Done when):\*\*/.test(p));
    const { status, note } = parseStatus(statusRaw);
    return {
      id,
      title,
      priority,
      status,
      statusNote: note,
      useCases,
      outcome: field(body, 'Outcome'),
      evidence: field(body, 'Evidence now'),
      doneWhen: field(body, 'Done when'),
      notes,
      checklist,
    };
  });

  const order = boardBody.match(/\*\*Order:\*\*\s*(.+)/)?.[1].trim() ?? '';

  const useCases = tableRows(find('Use cases')).map(([id, title, scenarios, automated, good]) => ({
    id,
    title,
    scenarios: [...scenarios.matchAll(/`([^`]+)`/g)].map((m) => m[1]),
    automated: plainCode(automated),
    good,
  }));

  const h3Body = find('H3 decision');
  return {
    written,
    basedOn: plainCode(basedOn),
    horizons,
    releaseBar: listItems(find('What "great" means'), true),
    units,
    order,
    useCases,
    h3Intro: h3Body.trim().split('\n')[0] ?? '',
    h3Criteria: listItems(h3Body, true),
    later: listItems(find('Later'), false),
  };
}

/** Small CSV reader (quoted fields, commas and line breaks inside quotes). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [head, ...rest] = rows.filter((r) => r.some((c) => c !== ''));
  if (!head) return [];
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export interface ReviewProgress {
  reviewed: number;
  total: number;
}

export function reviewProgress(csv: string, column = 'reviewer_verdict'): ReviewProgress {
  const rows = parseCsv(csv);
  return { reviewed: rows.filter((r) => (r[column] ?? '').trim() !== '').length, total: rows.length };
}

export interface CoachEvalRun {
  at: string;
  model: string;
  passed: number;
  total: number;
  failures: number;
}

export function coachEvalRuns(jsonl: string): CoachEvalRun[] {
  return jsonl
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      try {
        const r = JSON.parse(l);
        return {
          at: String(r.at ?? ''),
          model: String(r.model ?? ''),
          passed: Number(r.scorecard?.overall?.passed ?? 0),
          total: Number(r.scorecard?.overall?.total ?? 0),
          failures: Array.isArray(r.failures) ? r.failures.length : 0,
        };
      } catch {
        return null;
      }
    })
    .filter((r): r is CoachEvalRun => r !== null);
}

/** Written by scripts/qa.mjs and scripts/qaScreens.mjs to qa/status.json (gitignored, per machine). */
export interface QaStatus {
  qa?: {
    at: string;
    branch: string;
    sha: string;
    ok: boolean;
    steps: { name: string; command: string; result: 'passed' | 'failed' | 'not run'; seconds: number }[];
  };
  screens?: {
    at: string;
    branch: string;
    sha: string;
    screens: number;
    flagged: { scenario: string; tab: string; problems: string[] }[];
    sheet: string;
  };
}

export function checklistProgress(units: WorkUnit[]): { done: number; total: number } {
  const items = units.flatMap((u) => u.checklist);
  return { done: items.filter((i) => i.done).length, total: items.length };
}

/** Everything waiting on you (the product owner) rather than on code. */
export function needsYou(units: WorkUnit[]): { unit: WorkUnit; item: string }[] {
  const out: { unit: WorkUnit; item: string }[] = [];
  for (const unit of units) {
    if (unit.status === 'Blocked') out.push({ unit, item: unit.statusNote ? `Blocked: ${unit.statusNote}` : 'Blocked' });
    for (const c of unit.checklist) {
      if (!c.done && /needs you|\(yours\)/i.test(c.text)) out.push({ unit, item: c.text });
    }
  }
  return out;
}

export const STATUS_ORDER: UnitStatus[] = ['Doing', 'Review', 'Blocked', 'Next', 'Done'];
