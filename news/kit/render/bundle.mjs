// Builds the browser program in a process of its own (about 1 GB while it runs, all of it free again afterwards): node bundle.mjs '{"out", "public", "files": {"shots": [], "screens": []}}'
import {bundle, webpack} from '@remotion/bundler';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const {out, public: publicDir, files} = JSON.parse(process.argv[2]);
const none = join(KIT, 'video/none.ts');
await bundle({
  entryPoint: join(KIT, 'index.tsx'),
  outDir: out,
  publicDir,
  symlinkPublicDir: true,
  enableCaching: false, // its cache writes 2 GB into node_modules each time
  webpackOverride: (c) => ({
    ...c,
    plugins: [
      ...(c.plugins ?? []),
      new webpack.NormalModuleReplacementPlugin(/^\.\/[\w-]+$/, (r) => {
        const from = r.contextInfo.issuer?.match(/[\\/](shots|screens)[\\/]index\.ts$/);
        if (from && !files[from[1]].includes(r.request.slice(2))) r.request = none;
      }),
    ],
  }),
});
