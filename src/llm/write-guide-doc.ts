/**
 * Writes docs/STORYBOARD_GUIDE.md from the guide in guide.ts, and docs/STORYBOARD_GUIDE_3MIN.md, the chapter for
 * the storyboard of a 3-minute Short, from guide3.ts.
 *
 *   npm run guide        (the same as: npx tsx src/llm/write-guide-doc.ts)
 *
 * Run it after any change to guide.ts, the storyboard schema, LANGUAGE_INFO or
 * the timing constants, and after any change to guide3.ts, the version 2 schema or the template's rules.
 * tests/llm/guide.test.ts and tests/llm/guide3.test.ts fail while a file is stale.
 */
import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from '../pipeline/paths';
import {storyboardGuide} from './guide';
import {short3Guide} from './guide3';

export const GUIDE_DOC_PATH = path.join(ROOT, 'docs', 'STORYBOARD_GUIDE.md');
export const GUIDE3_DOC_PATH = path.join(ROOT, 'docs', 'STORYBOARD_GUIDE_3MIN.md');

// Only when run as a script: the test imports GUIDE_DOC_PATH from here and must not rewrite the file it checks.
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(ROOT, 'src', 'llm', 'write-guide-doc.ts')) {
  fs.mkdirSync(path.dirname(GUIDE_DOC_PATH), {recursive: true});
  fs.writeFileSync(GUIDE_DOC_PATH, storyboardGuide());
  fs.writeFileSync(GUIDE3_DOC_PATH, short3Guide());
  console.log(`Wrote ${path.relative(process.cwd(), GUIDE_DOC_PATH)}`);
  console.log(`Wrote ${path.relative(process.cwd(), GUIDE3_DOC_PATH)}`);
}
