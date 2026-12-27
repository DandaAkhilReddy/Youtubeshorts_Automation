// A photograph out of focus, for shots that have something else in front of it (shots/source.tsx): <public>/soft/<name>.webp, made once when a shot needs it.
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, renameSync} from 'node:fs';
import {join} from 'node:path';
import {drawMissing, KIT, photos, PUBLIC, PYTHON} from './lib.mjs';

/** Shot types that show their photograph only out of focus. */
const SOFT = new Set(['source']);
export function softFiles(shots) {
  for (const name of new Set(shots.filter((s) => SOFT.has(s.use)).map((s) => s.plate))) {
    const to = join(PUBLIC, 'soft', `${name}.webp`);
    if (existsSync(to)) continue;
    drawMissing([name]);
    const {photo} = photos.plates[name];
    const {file, size} = photos.tall[photo] ?? {file: photo, size: photos.plates[name].size};
    mkdirSync(join(PUBLIC, 'soft'), {recursive: true});
    const tmp = join(PUBLIC, 'soft', `.${process.pid}-${name}.webp`);
    const wide = 760;
    const r = spawnSync(
      PYTHON,
      [
        join(KIT, 'render/behind.py'),
        join(PUBLIC, file),
        tmp,
        JSON.stringify({box: [0, 0, ...size], size: [wide, Math.round((wide * size[1]) / size[0])], blur: 9, light: 1}),
      ],
      {encoding: 'utf8'},
    );
    if (r.status) throw new Error(`the photograph ${name} could not be put out of focus: ${r.stderr}`);
    renameSync(tmp, to);
  }
}
