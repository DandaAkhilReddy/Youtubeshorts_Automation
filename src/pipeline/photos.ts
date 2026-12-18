/**
 * The checks of the photo files a 3-minute Short draws behind its scenes (src/core/photo.ts): each is there, under
 * public/photos/<topicId>/, is a whole JPEG, PNG or WebP that decodes, and is large enough to fill the frame without
 * being enlarged past `MAX_UPSCALE` at the largest its motion draws it; or a clip (MP4 or WebM) that FFmpeg reads and
 * decodes, at least `MIN_CLIP_WIDTH` px wide, whose length is recorded (`withClipFrames` hands it to the renderer) and
 * reported when it is shorter than its scene and does not loop; and its foreground, if it has one, is a PNG or WebP
 * the size of its photo, with a clear background. Run with the rest of a storyboard's checks
 * (src/pipeline/inspect.ts), before anything is rendered.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {FFMPEG, FFPROBE} from '../audio/ffmpeg';
import {FPS, HEIGHT, WIDTH} from '../core/constants';
import {MAX_CLIP_UPSCALE, MAX_UPSCALE, MIN_CLIP_WIDTH, isClip, peakZoom, photoFileInfo, photoUpscale, scenePhotoOf, type PhotoFileInfo, type ScenePhoto} from '../core/photo';
import type {LessonProps} from '../core/lesson';
import type {RenderProps} from '../core/resolve';
import type {AnyStoryboard} from '../core/storyboard';
import {estimateTiming} from '../core/timing';
import {storyboardLanguages, type Issue} from '../core/validate';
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

/** What a clip is: its size in pixels, its length in seconds and frames of the video, or what is wrong with it. */
export type ClipInfo = {ok: true; width: number; height: number; seconds: number; frames: number} | {ok: false; problem: string};

const probed = new Map<string, ClipInfo>();

/**
 * The file of a clip, read and checked: FFprobe finds its first video stream, its size and its length, and FFmpeg
 * decodes every frame of it. Remembered by its path, size and time, as a photo's decoding is. Without FFprobe it is
 * reported as such: a clip's length cannot be guessed from its bytes.
 */
export function readClip(file: string): ClipInfo {
  if (!fs.existsSync(file)) return {ok: false, problem: 'missing'};
  const stat = fs.statSync(file);
  if (!stat.isFile()) return {ok: false, problem: 'not a file'};
  const key = `${file}:${stat.size}:${stat.mtimeMs}`;
  const known = probed.get(key);
  if (known) return known;
  const result = spawnSync(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,duration,codec_name:format=duration', '-of', 'json', file], {encoding: 'utf8', timeout: 60_000});
  let info: ClipInfo;
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') info = {ok: false, problem: 'not readable here: FFprobe is not installed'};
  else if (result.status !== 0) info = {ok: false, problem: `not a clip FFprobe reads: ${(result.stderr.trim().split('\n')[0] ?? '').trim() || `it exited with ${result.status}`}`};
  else {
    const parsed = JSON.parse(result.stdout || '{}') as {streams?: Array<{width?: number; height?: number; duration?: string}>; format?: {duration?: string}};
    const stream = parsed.streams?.[0];
    const seconds = Number(stream?.duration ?? parsed.format?.duration ?? NaN);
    if (!stream || !stream.width || !stream.height) info = {ok: false, problem: 'a file without a video stream'};
    else if (!Number.isFinite(seconds) || seconds <= 0) info = {ok: false, problem: 'a clip whose length FFprobe cannot read'};
    else {
      const problem = decodeProblem(file, stat);
      info = problem !== null ? {ok: false, problem: `does not decode: ${problem}`} : {ok: true, width: stream.width, height: stream.height, seconds, frames: Math.max(1, Math.floor(seconds * FPS + 1e-6))};
    }
  }
  probed.set(key, info);
  return info;
}

/** How long each scene of a storyboard is on, in seconds, by the estimate of its first language: what a clip is held to. */
function sceneSeconds(storyboard: AnyStoryboard): number[] {
  const language = storyboardLanguages(storyboard)[0];
  if (language === undefined) return [];
  return estimateTiming(storyboard, language).scenes.map((scene) => scene.end - scene.start);
}

/**
 * The render props with the length of every clip they play, in frames of the video (`ScenePhoto.clipFrames`), read
 * from its file under `publicDir`: what holds its last frame (or loops it) when its shot is longer. A clip that cannot
 * be read is left as it is: the checks have said so already.
 */
export function withClipFrames(props: RenderProps, publicDir: string = path.join(PATHS.root, 'public')): RenderProps {
  if (!props.scenes.some((scene) => scene.photo?.video)) return props;
  const measured = (photo: ScenePhoto): ScenePhoto => {
    if (!photo.video) return photo;
    const info = readClip(path.join(publicDir, photo.src));
    return info.ok ? {...photo, clipFrames: info.frames} : photo;
  };
  return {...props, scenes: props.scenes.map((scene) => (scene.photo ? {...scene, photo: measured(scene.photo)} : scene))};
}

/**
 * A lesson's props with the length of every clip its chapters play (`withClipFrames` for each chapter's Short): a
 * lesson draws its chapters' photos as their Shorts do, so a looping clip loops and a short one holds its last frame.
 */
export function lessonWithClipFrames(props: LessonProps, publicDir: string = path.join(PATHS.root, 'public')): LessonProps {
  if (!props.chapters.some((chapter) => chapter.video.scenes.some((scene) => scene.photo?.video))) return props;
  return {...props, chapters: props.chapters.map((chapter) => ({...chapter, video: withClipFrames(chapter.video, publicDir)}))};
}

/**
 * What is wrong with the photos of a storyboard's scenes, as issues of the storyboard: a file missing, not decodable,
 * or too small for the frame. `dir` is the folder its photos are in: the topic's under public/ unless a caller names
 * another (a test, with its fixtures). A storyboard without photos has none, and reads no file.
 */
export function photoIssues(storyboard: AnyStoryboard, dir: string = topicPhotoDir(storyboard.topicId)): Issue[] {
  if (storyboard.schemaVersion !== 2) return [];
  const issues: Issue[] = [];
  const seenPhotos = new Map<string, PhotoFileInfo>();
  const seenClips = new Map<string, ClipInfo>();
  const reported = new Set<string>();
  let seconds: number[] | null = null;
  // Consecutive scenes with the same clip are one shot: it is held to their time together.
  const shotSeconds = (index: number, src: string): number => {
    seconds ??= sceneSeconds(storyboard);
    let total = 0;
    for (let i = index; i < storyboard.scenes.length && scenePhotoOf(storyboard, i)?.src === src; i++) total += seconds[i] ?? 0;
    return total;
  };
  storyboard.scenes.forEach((scene, index) => {
    const photo = scenePhotoOf(storyboard, index);
    if (photo === null) return;
    const own = scene.photo !== undefined && scene.photo !== false;
    const name = path.basename(photo.src);
    const where = own && scene.photo && scene.photo.src ? `scenes[${index}].photo.src` : 'photo.src';
    const file = path.join(dir, name);
    const once = (issue: Issue): void => {
      const key = `${issue.path} ${issue.message}`;
      if (reported.has(key)) return;
      reported.add(key);
      issues.push(issue);
    };
    const missing = (what: string): string => `${what} is not in ${path.relative(PATHS.root, dir) || dir}`;
    let size: {width: number; height: number} | null = null;
    if (isClip(name)) {
      const info = seenClips.get(file) ?? readClip(file);
      seenClips.set(file, info);
      if (!info.ok) {
        once({level: 'error', path: where, message: info.problem === 'missing' ? missing(`the clip "${name}"`) : `the clip "${name}" is ${info.problem}`});
        return;
      }
      size = info;
      if (info.width < MIN_CLIP_WIDTH) {
        once({level: 'error', path: where, message: `the clip "${name}" is ${info.width}x${info.height}: at least ${MIN_CLIP_WIDTH} px wide, ideally 1080x1920`});
      } else {
        const upscale = photoUpscale(info.width, info.height, photo.motion, {width: WIDTH, height: HEIGHT}, photo.strength);
        if (upscale > MAX_CLIP_UPSCALE + 1e-9) once({level: 'warning', path: where, message: `the clip "${name}" is ${info.width}x${info.height}: to fill the 1080x1920 frame it is enlarged ${upscale.toFixed(2)} times and will look soft. A tall clip (9:16) fills it with the least`});
      }
      // Its first scene of a shot: the shot's time, against the clip's.
      const previous = index > 0 ? scenePhotoOf(storyboard, index - 1) : null;
      if (previous?.src !== photo.src && !photo.loop) {
        const needed = shotSeconds(index, photo.src);
        if (info.seconds + 1 / FPS < needed) {
          once({level: 'warning', path: where, message: `the clip "${name}" is ${info.seconds.toFixed(1)} s, shorter than the ${needed.toFixed(1)} s it is on from scene "${scene.id}" (by the estimate): its last frame is held for the rest. Give it "loop": true to play it again instead, or a longer clip`});
        }
      }
      if (photo.fg) once({level: 'warning', path: own && scene.photo && scene.photo.fg ? `scenes[${index}].photo.fg` : 'photo.fg', message: `the foreground "${path.basename(photo.fg)}" is drawn over a clip: it stays where it is while the clip moves under it, so it only lines up with a clip whose subject keeps still`});
    } else {
      const info = seenPhotos.get(file) ?? readPhoto(file);
      seenPhotos.set(file, info);
      if (!info.ok) {
        once({level: 'error', path: where, message: info.problem === 'missing' ? missing(`the photo "${name}"`) : `the photo "${name}" is ${info.problem}`});
        return;
      }
      size = info;
      const upscale = photoUpscale(info.width, info.height, photo.motion, {width: WIDTH, height: HEIGHT}, photo.strength);
      if (upscale > MAX_UPSCALE + 1e-9) {
        const zoom = peakZoom(photo.motion, photo.strength);
        once({
          level: 'error',
          path: where,
          message: `the photo "${name}" is ${info.width}x${info.height}: to fill the 1080x1920 frame${photo.motion === 'still' ? '' : ` with its ${photo.motion}`} it would be enlarged ${upscale.toFixed(2)} times, more than ${MAX_UPSCALE}. Use one at least ${Math.ceil((1080 * zoom) / MAX_UPSCALE)}x${Math.ceil((1920 * zoom) / MAX_UPSCALE)}, ideally 1080x1920 or larger`,
        });
      }
    }
    if (photo.fg) {
      const fgName = path.basename(photo.fg);
      const fgWhere = own && scene.photo && scene.photo.fg ? `scenes[${index}].photo.fg` : 'photo.fg';
      const fgFile = path.join(dir, fgName);
      const info = seenPhotos.get(fgFile) ?? readPhoto(fgFile);
      seenPhotos.set(fgFile, info);
      if (!info.ok) {
        once({level: 'error', path: fgWhere, message: info.problem === 'missing' ? missing(`the foreground "${fgName}"`) : `the foreground "${fgName}" is ${info.problem}`});
        return;
      }
      if (info.type === 'jpeg') once({level: 'error', path: fgWhere, message: `the foreground "${fgName}" is a JPEG: it needs a clear background, a PNG or WebP with alpha`});
      if (size && (info.width !== size.width || info.height !== size.height)) {
        once({level: 'error', path: fgWhere, message: `the foreground "${fgName}" is ${info.width}x${info.height} and its photo "${name}" ${size.width}x${size.height}: a cut-out has to be the size of its photo, so that it lies on it`});
        return;
      }
      const upscale = photoUpscale(info.width, info.height, photo.motion, {width: WIDTH, height: HEIGHT}, photo.strength, true);
      if (upscale > MAX_UPSCALE + 1e-9) {
        once({level: 'error', path: fgWhere, message: `the foreground "${fgName}" is ${info.width}x${info.height}: moved further than its photo with its ${photo.motion}, it would be enlarged ${upscale.toFixed(2)} times, more than ${MAX_UPSCALE}. Use a larger photo and cut-out, or a softer "strength"`});
      }
    }
  });
  return issues;
}
