// The photographs of plates/library/ are not in this repository: only their measures are (where a screen is, where paper lies, how the
// camera may stand). Wherever such a picture is needed and nobody has put one there, a stand-in is drawn by code (stand_ins.py), once.
// So every shot type works from the first minute; your own photograph takes the stand-in's place (KIT.md, "Your own photographs").
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';

/** Every file of an entry that may be drawn, with what it is. */
const partsOf = (name, e, tall) => {
  const out = [{file: e.photo, is: 'photo'}];
  if (e.fg && e.fg !== e.photo) out.push({file: e.fg, is: 'front'});
  for (const [piece, x] of Object.entries(e.pieces ?? {}))
    out.push({file: x.file, is: 'piece', piece, box: x.box, blend: x.blend});
  if (e.float?.layer)
    out.push({file: e.float.layer.file, is: 'layer', box: e.float.layer.box, quad: e.float.screen.quad});
  if (e.wide?.room) out.push({file: e.wide.room, is: 'room'});
  for (const p of [...out]) {
    const t = tall[p.file];
    if (t && t.file !== p.file) out.push({...p, file: t.file, tall: t, is: p.is});
  }
  return out;
};
/** Draws what is missing of these photographs. */
export function standIns(names, {plates, tall}, {folder, python, script}) {
  const jobs = [];
  for (const name of new Set(names)) {
    const e = plates[name];
    if (!e || e.real || e.map) continue; // real pieces and maps are never replaced by a drawing
    const parts = partsOf(name, e, tall).filter((p) => p.file && !existsSync(join(folder, p.file)));
    if (parts.length)
      jobs.push({
        name,
        size: e.size,
        tall: tall[e.photo] ?? null,
        screens: Object.values(e.screens ?? {}).map((s) => s.quad),
        paper: Object.values(e.paper ?? {}).filter(Array.isArray),
        subject: e.subject ?? null,
        parts,
      });
  }
  if (!jobs.length) return;
  const r = spawnSync(python, [script, folder], {input: JSON.stringify(jobs), encoding: 'utf8'});
  if (r.error)
    throw new Error(
      `Python is needed for the stand-in pictures, and "${python}" does not start: npm run news -- setup`,
    );
  if (r.status)
    throw new Error(
      /No module named/.test(r.stderr)
        ? `Python has no ${r.stderr.match(/No module named '?([\w.]+)/)?.[1]}: npm run news -- setup`
        : `stand_ins.py: ${r.stderr.trim().split('\n').slice(-4).join('\n')}`,
    );
  if (!process.env.KIT_QUIET)
    console.log(`drawn by code, until you put your own photograph there: ${jobs.map((j) => j.name).join(', ')}`);
}
