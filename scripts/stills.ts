/**
 * Preview frames of any storyboard file, using estimated timing (no voice needed).
 *
 *   npx tsx scripts/stills.ts <storyboard.json> [language] [frames] [outDir] [--captions]
 *   npx tsx scripts/stills.ts content/storyboards/load-balancing.json en 0,150,700 out/stills
 *
 * --captions renders with burned-in subtitles on, which also shortens the stage.
 *
 * Prints each scene's first frame and the frames its steps fire at, so you know
 * which frames are worth looking at.
 */
import fs from 'node:fs';
import path from 'node:path';
import {DEFAULT_BRAND} from '../src/core/brand';
import {isLanguage} from '../src/core/languages';
import {resolveStoryboard} from '../src/core/resolve';
import {estimateTiming} from '../src/core/timing';
import {formatIssues, validateStoryboard} from '../src/core/validate';
import {renderStills} from '../src/render/render';
import {lintStoryboard} from '../src/video/lint';

const captions = process.argv.includes('--captions');
const [file, language = 'en', framesArg = '', outDir = 'out/stills'] = process.argv.slice(2).filter((arg) => arg !== '--captions');
if (!file) {
  console.error('Usage: npx tsx scripts/stills.ts <storyboard.json> [language] [frames] [outDir] [--captions]');
  process.exit(2);
}
if (!isLanguage(language)) {
  console.error(`Unknown language "${language}". Use en, hi or te.`);
  process.exit(2);
}

const result = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8')));
if (result.issues.length > 0) console.log(formatIssues(result.issues));
if (!result.ok) process.exit(1);
// Whatever does not fit its place is worth knowing before looking at the frames, but does not stop them being drawn.
const layoutIssues = lintStoryboard(result.storyboard);
if (layoutIssues.length > 0) console.log(formatIssues(layoutIssues));

const props = resolveStoryboard(result.storyboard, estimateTiming(result.storyboard, language), {brand: {...DEFAULT_BRAND, burnCaptions: captions}, episode: 1});
for (const scene of props.scenes) {
  const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
  console.log(`${scene.id} (${scene.visual.type}): frames ${scene.from}-${scene.from + scene.durationInFrames - 1}, steps at ${steps.map((s) => scene.from + s.frame).join(', ') || 'none'}`);
}

const frames = framesArg ? framesArg.split(',').map(Number) : props.scenes.map((scene) => scene.from + Math.floor(scene.durationInFrames / 2));
const started = Date.now();
const files = await renderStills(props, frames, path.resolve(outDir), `${path.basename(file, '.json')}-${language}`);
console.log(`Rendered ${files.length} stills in ${((Date.now() - started) / 1000).toFixed(1)} s`);
for (const output of files) console.log(output);
