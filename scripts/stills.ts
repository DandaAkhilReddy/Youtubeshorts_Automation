/**
 * Preview frames of any storyboard file, using estimated timing (no voice needed).
 *
 *   npx tsx scripts/stills.ts <storyboard.json> [language] [frames] [outDir] [--captions] [--template=<name>] [--cast=<design>] [--sheet]
 *   npx tsx scripts/stills.ts content/storyboards/load-balancing.json en 0,150,700 out/stills
 *   npx tsx scripts/stills.ts tests/fixtures/shorts3/load-balancing.json en 300,1500,4400 out/stills --sheet
 *
 * The file may be a storyboard of either version: one with "schemaVersion": 2
 * is checked and drawn as a 3-minute Short.
 *
 * The frames are drawn as the channel's videos are: in its template, with its
 * mark and end card (config/channel.json). --template=<name> draws them in
 * another template. --captions turns burned-in subtitles on, which also
 * shortens the stage. --cast=<design> draws the channel's cast in that design
 * (a 3-minute storyboard only, never with --captions), which shortens the
 * stage too. --sheet tiles them, a dozen to a picture, each with its
 * scene, its cue and its frame number; without frames, one frame 12 frames
 * after every cue (of a 3-minute storyboard that is several sheets).
 *
 * Prints each scene's first frame and the frames its steps fire at, so you know
 * which frames are worth looking at.
 */
import fs from 'node:fs';
import path from 'node:path';
import {CAST_DESIGN_IDS, TEMPLATE_IDS} from '../src/core/brand';
import {isLanguage} from '../src/core/languages';
import {resolveStoryboard} from '../src/core/resolve';
import {estimateTiming, formatOf} from '../src/core/timing';
import {formatIssues} from '../src/core/validate';
import {brandFor, loadConfig} from '../src/pipeline/config';
import {withClipFrames} from '../src/pipeline/photos';
import {checkPreviewFileOfAnyFormat, sheetTiles} from '../src/pipeline/stills';
import {renderSheets, renderStills} from '../src/render/render';
import {lintStoryboard} from '../src/video/lint';
import {narrationPacing, pacingOf} from '../src/tts/persona';
import {TEMPLATES} from '../src/video/templates';
import {stageFor, tempoOf} from '../src/video/theme';

const captions = process.argv.includes('--captions');
const sheet = process.argv.includes('--sheet');
// --template=<name> draws the frames in that template instead of the channel's.
const templateArg = process.argv.find((arg) => arg.startsWith('--template='))?.slice('--template='.length);
const template = TEMPLATE_IDS.find((id) => id === templateArg);
if (templateArg !== undefined && template === undefined) {
  console.error(`Unknown template "${templateArg}". Use one of: ${TEMPLATE_IDS.join(', ')}`);
  process.exit(2);
}
// --cast=<design> draws the channel's cast in that design, whatever the channel says.
const castArg = process.argv.find((arg) => arg.startsWith('--cast='))?.slice('--cast='.length);
const cast = CAST_DESIGN_IDS.find((id) => id === castArg);
if (castArg !== undefined && cast === undefined) {
  console.error(`Unknown cast design "${castArg}". Use one of: ${CAST_DESIGN_IDS.join(', ')}`);
  process.exit(2);
}
const [file, language = 'en', framesArg = '', outDir = 'out/stills'] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
if (!file) {
  console.error('Usage: npx tsx scripts/stills.ts <storyboard.json> [language] [frames] [outDir] [--captions] [--template=<name>] [--cast=<design>] [--sheet]');
  process.exit(2);
}
if (!isLanguage(language)) {
  console.error(`Unknown language "${language}". Use en, hi or te.`);
  process.exit(2);
}

const config = loadConfig();
// Estimated at the pace of each narrator's voice, as validate and the previews estimate it, and a narration with a
// recorded take held to that take, as the previews hold it: nothing is voiced here.
const result = checkPreviewFileOfAnyFormat(JSON.parse(fs.readFileSync(file, 'utf8')), language, config);
if (result.issues.length > 0) console.log(formatIssues(result.issues));
if (!result.ok) process.exit(1);
if (cast !== undefined && result.storyboard.schemaVersion !== 2) {
  console.error('The cast plays in 3-minute Shorts only: draw a storyboard with "schemaVersion": 2.');
  process.exit(2);
}
const channel = brandFor(config, language);
const brand = {...channel, burnCaptions: captions ? true : channel.burnCaptions, template: template ?? channel.template, ...(cast !== undefined ? {cast: {design: cast}} : {})};
console.log(`Template: ${brand.template}${template ? '' : ", the channel's (config/channel.json)"}`);
// Whatever does not fit its place is worth knowing before looking at the frames, but does not stop them being drawn.
// It is laid out on the stage these frames are drawn on, the shorter one when captions are burned in, and played at
// the tempo they are drawn at.
const layoutIssues = lintStoryboard(result.storyboard, {stage: stageFor(brand, formatOf(result.storyboard).id), pace: pacingOf(config), tempo: tempoOf(TEMPLATES[brand.template], formatOf(result.storyboard).id)});
if (layoutIssues.length > 0) console.log(formatIssues(layoutIssues));
// A clip behind a scene is held to its file's length (src/pipeline/photos.ts).
const props = withClipFrames(resolveStoryboard(result.storyboard, estimateTiming(result.storyboard, language, narrationPacing(config, result.storyboard, language)), {brand, episode: 1}));
for (const scene of props.scenes) {
  const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
  console.log(`${scene.id} (${scene.visual.type}): frames ${scene.from}-${scene.from + scene.durationInFrames - 1}, steps at ${steps.map((s) => scene.from + s.frame).join(', ') || 'none'}`);
}

const asked = framesArg ? framesArg.split(',').map(Number) : undefined;
const frames = asked ?? props.scenes.map((scene) => scene.from + Math.floor(scene.durationInFrames / 2));
const started = Date.now();
const name = `${path.basename(file, '.json')}-${language}`;
const files = sheet ? await renderSheets(props, sheetTiles(result.storyboard, props, asked), path.resolve(outDir), `${name}-sheet`) : await renderStills(props, frames, path.resolve(outDir), name);
console.log(`Rendered ${files.length} ${sheet ? 'sheets' : 'stills'} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
for (const output of files) console.log(output);
