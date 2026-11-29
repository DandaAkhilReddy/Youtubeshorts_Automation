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
  // Checked here, while the bundle is in use: by the time the parent reads this line the process may already have ended and cleaned up.
  console.log(`bundle ${serveUrl} ${fs.existsSync(path.join(serveUrl, 'bundle.js')) ? 'present' : 'missing'}`);
});

if (ending === 'exit') process.exit(3);
// Stay up until a signal arrives. Not for ever: a test that fails before it sends one must not leave this process behind.
if (ending === 'wait') setTimeout(() => process.exit(4), 120_000);
