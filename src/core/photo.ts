/**
 * The photos behind the scenes of a 3-minute Short: which scene has which (`scenePhotoOf`), how a photo moves while
 * it is on (`photoMotionAt`), how the photos of consecutive scenes follow one another (`photoShots`, `photoLayersAt`),
 * and what a file of one has to be (`photoFileInfo`, `photoUpscale`).
 *
 * A photo fills the whole 1080x1920 frame, cropped to cover it about its focus, and moves only by scaling about that
 * point (never below 1) or by sliding within what scaling it up gave it, so no edge of it ever shows. Everything here
 * is a pure function of its arguments: the frames of a video are drawn from it and nothing else.
 *
 * No Node APIs: it is bundled into the browser as well as imported by the pipeline.
 */
import {HEIGHT, WIDTH} from './constants';
import type {AnyStoryboard, Photo, PhotoAmbient, PhotoMotion, PhotoStrength} from './storyboard';

/**
 * A photo as a scene draws it: its path under public/ (a picture, or a clip when `video`), where its subject is, how it
 * moves and how far, how far it is dimmed (the look's when left out), the cut-out of its subject drawn over it (`fg`,
 * its path under public/), what floats between them, and for a clip whether it starts again when it runs out (`loop`)
 * and how many frames it has (`clipFrames`, when the pipeline has measured the file; src/pipeline/photos.ts).
 */
export type ScenePhoto = {
  src: string;
  focus: {x: number; y: number};
  motion: PhotoMotion;
  strength: PhotoStrength;
  ambient: PhotoAmbient;
  video: boolean;
  dim?: number;
  fg?: string;
  loop?: boolean;
  clipFrames?: number;
};

/** Where a photo's subject is when the storyboard says nothing: the middle. */
export const DEFAULT_FOCUS = {x: 0.5, y: 0.5} as const;
/** How a photo moves when the storyboard says nothing: slowly in. */
export const DEFAULT_MOTION: PhotoMotion = 'push';
/** How far a photo moves when the storyboard says nothing. */
export const DEFAULT_STRENGTH: PhotoStrength = 'medium';

/**
 * How much larger a moving photo is drawn at its largest than the crop that just covers the frame, by its strength:
 * the most a push reaches, a pull starts from, and a pan or a drift is drawn at.
 */
export const STRENGTH_ZOOM: Record<PhotoStrength, number> = {soft: 1.06, medium: 1.12, strong: 1.18};
/** The zoom of the default strength. */
export const PHOTO_ZOOM = STRENGTH_ZOOM[DEFAULT_STRENGTH];
/**
 * How much more the foreground of a photo (its subject cut out, `fg`) is zoomed at its largest than the photo itself:
 * moved further by the same motion, about the same point, it reads as nearer, and the picture as deep.
 */
export const FG_EXTRA = 0.08;
/** The most a drifting photo rolls either way, in degrees: a camera held by hand, never a tilt anyone notices as one. */
export const DRIFT_ROLL = 0.8;
/** How much of the room the zoom gives a pan uses: a little is kept, so that rounding never shows an edge. */
const PAN_REACH = 0.9;
/** How far from the edges of the frame a drift zooms about, as a share of it: room for the roll at every corner. */
const DRIFT_ORIGIN: readonly [number, number] = [0.3, 0.7];
/** Frames over which the photo of a scene fades in over the one before it, or out to the board after it. */
export const PHOTO_CROSSFADE = 12;
/**
 * How much a photo may be enlarged beyond its own pixels, at the largest it is drawn (its crop to cover the frame
 * times its motion's zoom): beyond this it shows its pixels on a phone.
 */
export const MAX_UPSCALE = 1.25;
/**
 * A clip is held to less: it is drawn moving, as video is watched, and an AI clip is 720 px wide. It has to be at least
 * `MIN_CLIP_WIDTH` px wide, and it is reported when it is enlarged more than `MAX_CLIP_UPSCALE` times.
 */
export const MIN_CLIP_WIDTH = 720;
export const MAX_CLIP_UPSCALE = 2;

/** Whether a photo's file is a clip (an MP4 or WebM) rather than a picture. */
export const isClip = (file: string): boolean => /\.(mp4|webm)$/i.test(file);

/** The folder of a topic's photos under public/, and the path of one of them there (what `staticFile` is handed). */
export const photoDir = (topicId: string): string => `photos/${topicId}`;
export const photoPath = (topicId: string, file: string): string => `${photoDir(topicId)}/${file}`;

/**
 * The photo behind scene `index` of a storyboard, or null for the board. A storyboard of version 1 has none. A scene
 * names its own, or `false` for none; else it has the storyboard's default when that names a file. What a scene's
 * photo does not say, the default says, else `DEFAULT_FOCUS`, `DEFAULT_MOTION`, `DEFAULT_STRENGTH` and no ambient.
 * A scene that names its own file takes the default's foreground only if it names none: a foreground belongs to its photo.
 */
export function scenePhotoOf(storyboard: AnyStoryboard, index: number): ScenePhoto | null {
  if (storyboard.schemaVersion !== 2) return null;
  const scene = storyboard.scenes[index];
  if (scene === undefined || scene.photo === false) return null;
  const fallback = storyboard.photo;
  const own: Partial<Photo> = scene.photo ?? {};
  const src = own.src ?? fallback?.src;
  if (src === undefined) return null;
  const dim = own.dim ?? fallback?.dim;
  const fg = own.fg ?? (own.src === undefined || own.src === fallback?.src ? fallback?.fg : undefined);
  const loop = own.loop ?? fallback?.loop;
  const video = isClip(src);
  return {
    src: photoPath(storyboard.topicId, src),
    focus: {...(own.focus ?? fallback?.focus ?? DEFAULT_FOCUS)},
    motion: own.motion ?? fallback?.motion ?? DEFAULT_MOTION,
    strength: own.strength ?? fallback?.strength ?? DEFAULT_STRENGTH,
    ambient: own.ambient ?? fallback?.ambient ?? 'none',
    video,
    ...(dim !== undefined ? {dim} : {}),
    ...(fg !== undefined ? {fg: photoPath(storyboard.topicId, fg)} : {}),
    ...(video && loop !== undefined ? {loop} : {}),
  };
}

/** The largest a photo moving this way is drawn, relative to the crop that just covers the frame; its foreground's when `fg`. */
export const peakZoom = (motion: PhotoMotion, strength: PhotoStrength = DEFAULT_STRENGTH, fg = false): number =>
  motion === 'still' ? 1 : STRENGTH_ZOOM[strength] + (fg ? FG_EXTRA : 0);

/**
 * How the frame-sized layer a photo is drawn in is placed `t` of the way through its time on screen (0 to 1): scaled
 * by `scale` about its focus point (`origin`, in px of the frame), moved `dx`, `dy` px, then turned `roll` degrees
 * about the middle of the frame. The photo is cropped to cover the layer, so the layer covering the frame is the photo
 * covering it.
 */
export type PhotoPlacement = {scale: number; dx: number; dy: number; origin: {x: number; y: number}; roll: number};

/** Eased both ways, so that a photo starts and ends its move without a jolt. */
const ease = (t: number): number => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Where the photo (or with `fg`, its foreground) is `t` of the way through its time on screen. The foreground moves the
 * same way about the same point, further: its zoom is the photo's stretched so that it peaks `FG_EXTRA` higher, its
 * roll the same. In a pan it slides exactly as far as its photo (its subject is still in the photo under it, so any
 * other slide would show that copy beside it) and grows from the photo's zoom to `FG_EXTRA` past it. Both cover the
 * frame at every `t` (tests/core/photo.test.ts).
 */
export function photoMotionAt(
  motion: PhotoMotion,
  t: number,
  focus: {x: number; y: number} = DEFAULT_FOCUS,
  frame: {width: number; height: number} = {width: WIDTH, height: HEIGHT},
  options: {strength?: PhotoStrength; fg?: boolean} = {},
): PhotoPlacement {
  const strength = options.strength ?? DEFAULT_STRENGTH;
  const peak = STRENGTH_ZOOM[strength];
  // The foreground's zoom and pan are the photo's, stretched by this much.
  const stretch = options.fg ? (peak - 1 + FG_EXTRA) / (peak - 1) : 1;
  const zoom = (s: number): number => 1 + (s - 1) * stretch;
  const origin = {x: focus.x * frame.width, y: focus.y * frame.height};
  const k = ease(t);
  switch (motion) {
    case 'still':
      return {scale: 1, dx: 0, dy: 0, origin, roll: 0};
    case 'push':
      return {scale: zoom(1 + (peak - 1) * k), dx: 0, dy: 0, origin, roll: 0};
    case 'pull':
      return {scale: zoom(peak - (peak - 1) * k), dx: 0, dy: 0, origin, roll: 0};
    case 'pan-left':
    case 'pan-right': {
      // Scaled about its focus, the layer reaches (s - 1) * origin.x past the left edge of the frame and
      // (s - 1) * (width - origin.x) past the right: it may slide that far either way and still cover it.
      const s = peak;
      const left = (s - 1) * origin.x * PAN_REACH;
      const right = (s - 1) * (frame.width - origin.x) * PAN_REACH;
      // The camera turning left shows more of the left of the photo: the photo slides right, and the other way round.
      const dx = motion === 'pan-left' ? -right + (left + right) * k : left - (left + right) * k;
      // The foreground slides exactly as its photo does, so that its subject never leaves the copy of itself the photo
      // still holds (a cut-out carried further would show that copy beside it), and only grows about the focus as the
      // camera goes: from lying on its photo to FG_EXTRA past it, which a cut-out larger than its copy always covers.
      if (options.fg) return {scale: s + FG_EXTRA * k, dx, dy: 0, origin, roll: 0};
      return {scale: s, dx, dy: 0, origin, roll: 0};
    }
    case 'drift': {
      // In from a little over half the zoom to all of it, about a point kept off the edges, turning slowly from one
      // side to the other: the roll is held to what the zoom has room for at its smallest, so no corner ever shows.
      const least = 1 + (peak - 1) * 0.55;
      const s = 1 + (peak - 1) * (0.55 + 0.45 * k);
      const roll = Math.min(DRIFT_ROLL, ((0.25 * (least - 1)) * 180) / Math.PI) * (2 * k - 1);
      const kept = {x: clamp(origin.x, DRIFT_ORIGIN[0] * frame.width, DRIFT_ORIGIN[1] * frame.width), y: clamp(origin.y, DRIFT_ORIGIN[0] * frame.height, DRIFT_ORIGIN[1] * frame.height)};
      return {scale: zoom(s), dx: 0, dy: 0, origin: kept, roll: Number(roll.toFixed(6))};
    }
  }
}

/** A 2D affine matrix as CSS writes it (`matrix(a, b, c, d, e, f)`, about the layer's top left corner): x' = a x + c y + e, y' = b x + d y + f. */
export type PhotoMatrix = [a: number, b: number, c: number, d: number, e: number, f: number];

/** The matrix that takes a point of the frame-sized layer to where it is drawn in the frame. */
export function placementMatrix(placement: PhotoPlacement, frame: {width: number; height: number} = {width: WIDTH, height: HEIGHT}): PhotoMatrix {
  const {scale: s, dx, dy, origin: o, roll} = placement;
  const r = (roll * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const cx = frame.width / 2;
  const cy = frame.height / 2;
  // Scaled about o and moved: o (1 - s) + d + s p; then turned about the middle c: c + R (that - c).
  const tx = o.x * (1 - s) + dx - cx;
  const ty = o.y * (1 - s) + dy - cy;
  return [s * cos, s * sin, -s * sin, s * cos, cx + cos * tx - sin * ty, cy + sin * tx + cos * ty];
}

/**
 * How far inside the layer placed like this the frame's corners lie, in px of the layer: the least distance from any
 * of them to the layer's edge (below 0: an edge of the photo shows). What every motion is held to.
 */
export function coverMargin(placement: PhotoPlacement, frame: {width: number; height: number} = {width: WIDTH, height: HEIGHT}): number {
  const [a, b, c, d, e, f] = placementMatrix(placement, frame);
  const det = a * d - b * c;
  let least = Infinity;
  for (const [x, y] of [[0, 0], [frame.width, 0], [0, frame.height], [frame.width, frame.height]] as const) {
    const u = (d * (x - e) - c * (y - f)) / det;
    const v = (-b * (x - e) + a * (y - f)) / det;
    least = Math.min(least, u, v, frame.width - u, frame.height - v);
  }
  return least;
}

/** Where the layer of a photo placed like this lies in the frame, in px, before its roll (`coverMargin` counts that too). */
export function placedRect(placement: PhotoPlacement, frame: {width: number; height: number} = {width: WIDTH, height: HEIGHT}): {left: number; top: number; right: number; bottom: number} {
  const {scale, dx, dy, origin} = placement;
  return {
    left: origin.x - scale * origin.x + dx,
    top: origin.y - scale * origin.y + dy,
    right: origin.x + scale * (frame.width - origin.x) + dx,
    bottom: origin.y + scale * (frame.height - origin.y) + dy,
  };
}

/** A run of consecutive scenes with the same photo: it is on from `from` to `to` (frames of the video, `to` excluded). */
export type PhotoShot = {photo: ScenePhoto; from: number; to: number};

const samePhoto = (a: ScenePhoto, b: ScenePhoto): boolean =>
  a.src === b.src &&
  a.motion === b.motion &&
  a.strength === b.strength &&
  a.focus.x === b.focus.x &&
  a.focus.y === b.focus.y &&
  a.dim === b.dim &&
  a.fg === b.fg &&
  a.ambient === b.ambient &&
  a.loop === b.loop;

/**
 * The shots of a video's scenes: consecutive scenes with the same photo are one shot, which goes on moving across
 * them without a cut; a scene without a photo ends the shot before it.
 */
export function photoShots(scenes: ReadonlyArray<{from: number; durationInFrames: number; photo?: ScenePhoto}>): PhotoShot[] {
  const shots: PhotoShot[] = [];
  for (const scene of scenes) {
    if (!scene.photo) continue;
    const last = shots[shots.length - 1];
    const to = scene.from + scene.durationInFrames;
    if (last && last.to === scene.from && samePhoto(last.photo, scene.photo)) last.to = to;
    else shots.push({photo: scene.photo, from: scene.from, to});
  }
  return shots;
}

/**
 * A photo on screen at a frame: how strong it is (0 to 1), how far through its move (0 to 1), and how many frames
 * since its shot started (`since`: the frame of a clip it shows is counted from it). Later ones are drawn over earlier ones.
 */
export type PhotoLayer = {photo: ScenePhoto; opacity: number; t: number; since: number; key: number};

/**
 * The photos on screen at `frame`, bottom first. A shot fades in over its first `PHOTO_CROSSFADE` frames, over the
 * shot before it or the board (the very first frame of the video is never faded), and is held for as long again past
 * its end: under the shot after it while that one fades in, or fading out to the board. It moves over the whole of
 * that time, so it never stops while it can be seen.
 */
export function photoLayersAt(shots: readonly PhotoShot[], frame: number, crossfade = PHOTO_CROSSFADE): PhotoLayer[] {
  const layers: PhotoLayer[] = [];
  shots.forEach((shot, index) => {
    const next = shots[index + 1];
    const followed = next !== undefined && next.from === shot.to;
    const end = shot.to + crossfade;
    if (frame < shot.from || frame >= end) return;
    const into = shot.from === 0 ? 1 : Math.min(1, (frame - shot.from + 1) / crossfade);
    const out = frame < shot.to || followed ? 1 : Math.max(0, 1 - (frame - shot.to + 1) / crossfade);
    const opacity = Math.min(into, out);
    if (opacity <= 0) return;
    layers.push({photo: shot.photo, opacity: Number(opacity.toFixed(4)), t: (frame - shot.from) / Math.max(1, end - 1 - shot.from), since: frame - shot.from, key: index});
  });
  return layers;
}

/** How much of the frame the photos cover at a frame, 0 to 1: how strong what is drawn for them over all of them (the scrim) is. */
export const photoCover = (layers: readonly PhotoLayer[]): number => Number((1 - layers.reduce((left, layer) => left * (1 - layer.opacity), 1)).toFixed(4));

// ---------------------------------------------------------------------------
// The file of a photo
// ---------------------------------------------------------------------------

export type PhotoFileInfo = {ok: true; type: 'jpeg' | 'png' | 'webp'; width: number; height: number} | {ok: false; problem: string};

const ascii = (bytes: Uint8Array, at: number, length: number): string => String.fromCharCode(...bytes.subarray(at, at + length));
const u16be = (b: Uint8Array, at: number): number => (b[at]! << 8) | b[at + 1]!;
const u32be = (b: Uint8Array, at: number): number => ((b[at]! << 24) >>> 0) + (b[at + 1]! << 16) + (b[at + 2]! << 8) + b[at + 3]!;
const u32le = (b: Uint8Array, at: number): number => b[at]! + (b[at + 1]! << 8) + (b[at + 2]! << 16) + ((b[at + 3]! << 24) >>> 0);
const u24le = (b: Uint8Array, at: number): number => b[at]! + (b[at + 1]! << 8) + (b[at + 2]! << 16);

function pngInfo(b: Uint8Array): PhotoFileInfo {
  if (b.length < 33 || ascii(b, 12, 4) !== 'IHDR') return {ok: false, problem: 'a PNG without its header chunk'};
  const width = u32be(b, 16);
  const height = u32be(b, 20);
  // Every chunk is whole, and the last is IEND.
  let at = 8;
  let ended = false;
  let data = false;
  while (at + 12 <= b.length) {
    const length = u32be(b, at);
    const type = ascii(b, at + 4, 4);
    if (at + 12 + length > b.length) return {ok: false, problem: `a PNG cut short in its ${type} chunk`};
    if (type === 'IDAT') data = true;
    at += 12 + length;
    if (type === 'IEND') {
      ended = true;
      break;
    }
  }
  if (!data || !ended) return {ok: false, problem: 'a PNG cut short (no image data, or no end)'};
  return {ok: true, type: 'png', width, height};
}

function jpegInfo(b: Uint8Array): PhotoFileInfo {
  let at = 2;
  let size: {width: number; height: number} | null = null;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return {ok: false, problem: 'a JPEG whose segments do not follow one another'};
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at += 2;
      continue;
    }
    const length = u16be(b, at + 2);
    if (length < 2 || at + 2 + length > b.length) return {ok: false, problem: 'a JPEG cut short in a segment'};
    // Start of frame: any of C0 to CF but the tables C4, C8 and CC.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      size = {height: u16be(b, at + 5), width: u16be(b, at + 7)};
    }
    // Start of scan: the image data follows, to the end marker.
    if (marker === 0xda) break;
    at += 2 + length;
  }
  if (size === null) return {ok: false, problem: 'a JPEG without a frame header'};
  // The end of the image, give or take a few bytes some writers add after it.
  const tail = b.subarray(Math.max(0, b.length - 64));
  let ended = false;
  for (let i = 0; i + 1 < tail.length; i++) if (tail[i] === 0xff && tail[i + 1] === 0xd9) ended = true;
  if (!ended) return {ok: false, problem: 'a JPEG cut short (no end of image)'};
  return {ok: true, type: 'jpeg', ...size};
}

function webpInfo(b: Uint8Array): PhotoFileInfo {
  if (b.length < 30) return {ok: false, problem: 'a WebP cut short'};
  if (u32le(b, 4) + 8 > b.length) return {ok: false, problem: 'a WebP cut short (its RIFF size is larger than the file)'};
  const chunk = ascii(b, 12, 4);
  const length = u32le(b, 16);
  if (20 + length > b.length) return {ok: false, problem: `a WebP cut short in its ${chunk.trim()} chunk`};
  if (chunk === 'VP8 ') {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return {ok: false, problem: 'a lossy WebP without its frame start code'};
    return {ok: true, type: 'webp', width: (b[26]! | (b[27]! << 8)) & 0x3fff, height: (b[28]! | (b[29]! << 8)) & 0x3fff};
  }
  if (chunk === 'VP8L') {
    if (b[20] !== 0x2f) return {ok: false, problem: 'a lossless WebP without its signature'};
    const bits = u32le(b, 21);
    return {ok: true, type: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1};
  }
  if (chunk === 'VP8X') return {ok: true, type: 'webp', width: u24le(b, 24) + 1, height: u24le(b, 27) + 1};
  return {ok: false, problem: `a WebP with an unknown first chunk "${chunk}"`};
}

/**
 * What a photo file is, read from its bytes: a whole JPEG, PNG or WebP and its size in pixels, or what is wrong with
 * it. It reads the structure of the file (each segment or chunk is whole, and the file ends where it says), not every
 * pixel; the pipeline decodes it fully besides where it can (src/pipeline/photos.ts).
 */
export function photoFileInfo(bytes: Uint8Array): PhotoFileInfo {
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return pngInfo(bytes);
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) return jpegInfo(bytes);
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return webpInfo(bytes);
  return {ok: false, problem: 'not a JPEG, PNG or WebP'};
}

/**
 * How much a photo `width` x `height` px is enlarged at the largest it is drawn: cropped to cover the frame, then
 * zoomed as far as its motion takes it. Over `MAX_UPSCALE` it is too small.
 */
export const photoUpscale = (
  width: number,
  height: number,
  motion: PhotoMotion,
  frame: {width: number; height: number} = {width: WIDTH, height: HEIGHT},
  strength: PhotoStrength = DEFAULT_STRENGTH,
  fg = false,
): number => Math.max(frame.width / width, frame.height / height) * peakZoom(motion, strength, fg);

/**
 * The frame of a clip shown `since` frames into its shot: frame for frame from its first, then its last held for as
 * long as the shot goes on (or, with `loop`, from its first again). Without its length (`clipFrames` unknown, as in a
 * preview nothing measured) it is the frame the shot has reached, and the player holds the clip's last.
 */
export function clipFrameAt(since: number, clipFrames: number | undefined, loop = false): number {
  const at = Math.max(0, Math.floor(since));
  if (clipFrames === undefined || clipFrames <= 0) return at;
  return loop ? at % clipFrames : Math.min(at, clipFrames - 1);
}
