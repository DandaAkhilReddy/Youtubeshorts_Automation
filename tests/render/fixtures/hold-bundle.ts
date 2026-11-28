/**
 * Run as its own process by bundle.test.ts: builds a (fake) bundle the way a
 * render does, prints where it is, then ends the way the first argument says.
 *
 *   hold-bundle.ts <tempDir> <sourceDir> return|exit|wait
 */
import fs from 'node:fs';
import path from 'node:path';
import {createBundleStore} from '../../../src/render/render';

const [tempDir, sourceDir, ending] = process.argv.slice(2);
if (!tempDir || !sourceDir || !ending) throw new Error('usage: hold-bundle.ts <tempDir> <sourceDir> return|exit|wait');

const store = createBundleStore({
  build: async (outDir) => {
    fs.mkdirSync(outDir, {recursive: true});
    fs.writeFileSync(path.join(outDir, 'bundle.js'), '// bundle');
  },
  sources: [sourceDir],
  tempDir,
});

await store.use(async (serveUrl) => {
  console.log(`bundle ${serveUrl}`);
});

if (ending === 'exit') process.exit(3);
// Stay up until a signal arrives.
if (ending === 'wait') setInterval(() => undefined, 1000);
