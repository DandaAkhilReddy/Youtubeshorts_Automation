/**
 * The checks of the photo files a 3-minute Short draws behind its scenes (src/core/photo.ts): each is there, under
 * public/photos/<topicId>/, is a whole JPEG, PNG or WebP that decodes, and is large enough to fill the frame without
 * being enlarged past `MAX_UPSCALE` at the largest its motion draws it. Run with the rest of a storyboard's checks
 * (src/pipeline/inspect.ts), before anything is rendered.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {FFMPEG} from '../audio/ffmpeg';
import {MAX_UPSCALE, photoFileInfo, photoUpscale, scenePhotoOf, type PhotoFileInfo} from '../core/photo';
import type {AnyStoryboard} from '../core/storyboard';
import type {Issue} from '../core/validate';
import {PATHS} from './paths';

/** The folder the photos of a topic are kept in: public/photos/<topicId>/. */
export const topicPhotoDir = (topicId: string): string => path.join(PATHS.root, 'public', 'photos', topicId);

/** What decoding a file found, by its path, size and time: decoding a large photo takes a moment, and a storyboard is checked often. */
const decoded = new Map<string, string | null>();

/**
 * Whether FFmpeg decodes every frame of the file: null when it does, or when FFmpeg is not installed (the structure
 * of the file is still checked, by `photoFileInfo`); else what it said.
 */
function decodeProblem(file: string, stat: fs.Stats): string | null {
  const key = `${file}:${stat.size}:${stat.mtimeMs}`;
  const known = decoded.get(key);
  if (known !== undefined) return known;
  const result = spawnSync(FFMPEG, ['-hide_banner', '-nostdin', '-v', 'error', '-i', file, '-f', 'null', '-'], {encoding: 'utf8', timeout: 60_000});
  const missing = (result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
  const problem = missing ? null : result.status === 0 && result.stderr.trim() === '' ? null : (result.stderr.trim().split('\n')[0] ?? `FFmpeg exited with ${result.status}`) || 'FFmpeg could not decode it';
  decoded.set(key, problem);
  return problem;
}

/** The file of a photo, read and checked: its info, or what is wrong with it. */
export function readPhoto(file: string): PhotoFileInfo {
  if (!fs.existsSync(file)) return {ok: false, problem: 'missing'};
  const stat = fs.statSync(file);
  if (!stat.isFile()) return {ok: false, problem: 'not a file'};
  const info = photoFileInfo(new Uint8Array(fs.readFileSync(file)));
  if (!info.ok) return info;
  const problem = decodeProblem(file, stat);
  return problem === null ? info : {ok: false, problem: `does not decode: ${problem}`};
}

/**
 * What is wrong with the photos of a storyboard's scenes, as issues of the storyboard: a file missing, not decodable,
 * or too small for the frame. `dir` is the folder its photos are in: the topic's under public/ unless a caller names
 * another (a test, with its fixtures). A storyboard without photos has none, and reads no file.
 */
export function photoIssues(storyboard: AnyStoryboard, dir: string = topicPhotoDir(storyboard.topicId)): Issue[] {
  if (storyboard.schemaVersion !== 2) return [];
  const issues: Issue[] = [];
  const seen = new Map<string, PhotoFileInfo>();
  storyboard.scenes.forEach((scene, index) => {
    const photo = scenePhotoOf(storyboard, index);
    if (photo === null) return;
    const name = path.basename(photo.src);
    const where = scene.photo ? `scenes[${index}].photo.src` : 'photo.src';
    const file = path.join(dir, name);
    const info = seen.get(file) ?? readPhoto(file);
    seen.set(file, info);
    if (!info.ok) {
      issues.push({level: 'error', path: where, message: info.problem === 'missing' ? `the photo "${name}" is not in ${path.relative(PATHS.root, dir) || dir}` : `the photo "${name}" is ${info.problem}`});
      return;
    }
    const upscale = photoUpscale(info.width, info.height, photo.motion);
    if (upscale > MAX_UPSCALE + 1e-9) {
      issues.push({
        level: 'error',
        path: where,
        message: `the photo "${name}" is ${info.width}x${info.height}: to fill the 1080x1920 frame${photo.motion === 'still' ? '' : ` with its ${photo.motion}`} it would be enlarged ${upscale.toFixed(2)} times, more than ${MAX_UPSCALE}. Use one at least ${Math.ceil((1080 * 1.08) / MAX_UPSCALE)}x${Math.ceil((1920 * 1.08) / MAX_UPSCALE)}, ideally 1080x1920 or larger`,
      });
    }
  });
  return issues;
}
