/**
 * Writes the exercise science register for review:
 *   docs/EXERCISE_SCIENCE.md, docs/quality/science-review.csv
 *
 *   npm run docs:science
 */
import * as fs from 'fs';
import * as path from 'path';
import { SCIENCE_CSV_PATH, SCIENCE_DOC_PATH, renderScienceCsv, renderScienceMarkdown } from '../src/engine/__tests__/scienceDoc.support';
import { SCIENCE_RULES } from '../src/engine/scienceRegistry';

const root = process.cwd();
for (const [file, text] of [
  [SCIENCE_DOC_PATH, renderScienceMarkdown()],
  [SCIENCE_CSV_PATH, renderScienceCsv()],
] as const) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}
console.log(`Exercise science: ${SCIENCE_RULES.length} rules. Wrote ${SCIENCE_DOC_PATH} and ${SCIENCE_CSV_PATH}`);
