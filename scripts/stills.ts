/**
 * Preview frames of any storyboard file, using estimated timing (no voice needed).
 *
 *   npx tsx scripts/stills.ts <storyboard.json> [language] [frames] [outDir] [--captions] [--template=<name>]
 *   npx tsx scripts/stills.ts content/storyboards/load-balancing.json en 0,150,700 out/stills
 *
 * The frames are drawn as the channel's videos are: in its template, with its
 * mark and end card (config/channel.json). --template=<name> draws them in
 * another template. --captions turns burned-in subtitles on, which also
 * shortens the stage.
 *
 * Prints each scene's first frame and the frames its steps fire at, so you know
 * which frames are worth looking at.
 */
import fs from 'node:fs';
import path from 'node:path';
import {TEMPLATE_IDS} from '../src/core/brand';
import {isLanguage} from '../src/core/languages';
import {resolveStoryboard} from '../src/core/resolve';
import {estimateTiming} from '../src/core/timing';
import {formatIssues} from '../src/core/validate';
import {brandFor, loadConfig} from '../src/pipeline/config';
import {checkPreviewFile} from '../src/pipeline/stills';
import {renderStills} from '../src/render/render';
import {lintStoryboard} from '../src/video/lint';
import {narrationPace, paceOf} from '../src/tts/persona';
import {stageFor} from '../src/video/theme';

const captions = process.argv.includes('--captions');
// --template=<name> draws the frames in that template instead of the channel's.
const templateArg = process.argv.find((arg) => arg.startsWith('--template='))?.slice('--template='.length);
const template = TEMPLATE_IDS.find((id) => id === templateArg);
if (templateArg !== undefined && template === undefined) {
  console.error(`Unknown template "${templateArg}". Use one of: ${TEMPLATE_IDS.join(', ')}`);
  process.exit(2);
}
const [file, language = 'en', framesArg = '', outDir = 'out/stills'] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
if (!file) {
  console.error('Usage: npx tsx scripts/stills.ts <storyboard.json> [language] [frames] [outDir] [--captions] [--template=<name>]');
  process.exit(2);
}
if (!isLanguage(language)) {
  console.error(`Unknown language "${language}". Use en, hi or te.`);
  process.exit(2);
}

const config = loadConfig();
// Estimated at the pace of each narrator's voice, as validate and the previews estimate it, and a narration with a
// recorded take held to that take, as the previews hold it: nothing is voiced here.
const result = checkPreviewFile(JSON.parse(fs.readFileSync(file, 'utf8')), language, config);
if (result.issues.length > 0) console.log(formatIssues(result.issues));
if (!result.ok) process.exit(1);
const channel = brandFor(config, language);
const brand = {...channel, burnCaptions: captions || channel.burnCaptions, template: template ?? channel.template};
console.log(`Template: ${brand.template}${template ? '' : ", the channel's (config/channel.json)"}`);
// Whatever does not fit its place is worth knowing before looking at the frames, but does not stop them being drawn.
// It is laid out on the stage these frames are drawn on: the shorter one when captions are burned in.
const layoutIssues = lintStoryboard(result.storyboard, {stage: stageFor(brand), pace: paceOf(config)});
if (layoutIssues.length > 0) console.log(formatIssues(layoutIssues));
const props = resolveStoryboard(result.storyboard, estimateTiming(result.storyboard, language, narrationPace(config, result.storyboard, language)), {brand, episode: 1});
for (const scene of props.scenes) {
  const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
  console.log(`${scene.id} (${scene.visual.type}): frames ${scene.from}-${scene.from + scene.durationInFrames - 1}, steps at ${steps.map((s) => scene.from + s.frame).join(', ') || 'none'}`);
}

const frames = framesArg ? framesArg.split(',').map(Number) : props.scenes.map((scene) => scene.from + Math.floor(scene.durationInFrames / 2));
const started = Date.now();
const files = await renderStills(props, frames, path.resolve(outDir), `${path.basename(file, '.json')}-${language}`);
console.log(`Rendered ${files.length} stills in ${((Date.now() - started) / 1000).toFixed(1)} s`);
for (const output of files) console.log(output);
