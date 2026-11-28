/**
 * Writes docs/STORYBOARD_GUIDE.md from the guide in guide.ts.
 *
 *   npm run guide        (the same as: npx tsx src/llm/write-guide-doc.ts)
 *
 * Run it after any change to guide.ts, the storyboard schema, LANGUAGE_INFO or
 * the timing constants. tests/llm/guide.test.ts fails while the file is stale.
 */
import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from '../pipeline/paths';
import {storyboardGuide} from './guide';

export const GUIDE_DOC_PATH = path.join(ROOT, 'docs', 'STORYBOARD_GUIDE.md');

// Only when run as a script: the test imports GUIDE_DOC_PATH from here and must not rewrite the file it checks.
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(ROOT, 'src', 'llm', 'write-guide-doc.ts')) {
  fs.mkdirSync(path.dirname(GUIDE_DOC_PATH), {recursive: true});
  fs.writeFileSync(GUIDE_DOC_PATH, storyboardGuide());
  console.log(`Wrote ${path.relative(process.cwd(), GUIDE_DOC_PATH)}`);
}
