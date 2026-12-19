/**
 * A sheet of the whiteboard's symbols, for review: every kind, at the sizes the layouts make, in every state.
 *
 *   npx tsx scripts/symbols.ts <plan.json> <out.png> [frame]
 *
 * The plan is a SymbolSheetProps (scripts/sheet/SymbolSheet.tsx). Free: nothing is voiced or uploaded.
 */
import fs from 'node:fs';
import path from 'node:path';
import {bundle} from '@remotion/bundler';
import {openBrowser, renderStill, selectComposition} from '@remotion/renderer';
import {browserOptions} from '../src/render/render';

const [planFile, out, frameArg = '40'] = process.argv.slice(2);
if (!planFile || !out) {
  console.error('Usage: npx tsx scripts/symbols.ts <plan.json> <out.png> [frame,frame...]');
  process.exit(2);
}
const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
const serveUrl = await bundle({entryPoint: path.resolve('scripts/sheet/index.tsx')});
const {browserExecutable, chromeMode} = browserOptions();
const browser = await openBrowser('chrome', {browserExecutable, chromeMode});
try {
  const composition = await selectComposition({serveUrl, id: 'Symbols', inputProps: plan, puppeteerInstance: browser, logLevel: 'error'});
  const frames = frameArg.split(',').map(Number);
  for (const frame of frames) {
    const output = frames.length > 1 ? out.replace(/\.png$/, `-${String(frame).padStart(4, '0')}.png`) : out;
    await renderStill({serveUrl, composition, inputProps: plan, output, frame, imageFormat: 'png', puppeteerInstance: browser, overwrite: true, logLevel: 'error'});
    console.log(output);
  }
} finally {
  await browser.close({silent: true});
}
