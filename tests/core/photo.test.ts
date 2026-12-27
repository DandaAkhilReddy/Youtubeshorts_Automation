/**
 * The photos behind the scenes of a 3-minute Short (src/core/photo.ts): what a storyboard may say about them, which
 * scene has which, how a photo moves (always covering the frame), how the photos of consecutive scenes follow one
 * another, and what a file of one has to be.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import {describe, expect, it} from 'vitest';
import {HEIGHT, WIDTH} from '../../src/core/constants';
import {
  DRIFT_ROLL,
  FG_EXTRA,
  MAX_UPSCALE,
  STRENGTH_ZOOM,
  clipFrameAt,
  coverMargin,
  isClip,
  placementMatrix,
  PHOTO_CROSSFADE,
  PHOTO_ZOOM,
  photoCover,
  photoFileInfo,
  photoLayersAt,
  photoMotionAt,
  photoShots,
  photoUpscale,
  placedRect,
  scenePhotoOf,
  type ScenePhoto,
} from '../../src/core/photo';
import {PHOTO_AMBIENTS, PHOTO_MOTIONS, PHOTO_STRENGTHS, sceneSchema, storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';

const read = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
const mcp = (): StoryboardV2 => read('tests/fixtures/shorts3/handed-over/what-is-mcp.json');
const raw = (): Record<string, unknown> & {scenes: Array<Record<string, unknown>>} => JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8'));

describe('the photo of a scene in a storyboard', () => {
  it('is optional, and a scene of version 2 may name one with its focus, motion and dim', () => {
    const board = raw();
    board.scenes[0]!.photo = {src: 'sofa.webp', focus: {x: 0.3, y: 0.6}, motion: 'pan-left', dim: 0.3};
    board.scenes[1]!.photo = {src: 'street.JPG'};
    board.scenes[2]!.photo = false;
    expect(storyboardV2Schema.safeParse(board).success).toBe(true);
    for (const motion of PHOTO_MOTIONS) {
      board.scenes[0]!.photo = {src: 'a.png', motion};
      expect(storyboardV2Schema.safeParse(board).success, motion).toBe(true);
    }
  });

  it('refuses a focus outside 0 to 1, a dim over 0.6, an unknown motion, a path or another kind of file', () => {
    const bad: unknown[] = [
      {src: 'a.webp', focus: {x: 1.2, y: 0.5}},
      {src: 'a.webp', focus: {x: 0.5, y: -0.1}},
      {src: 'a.webp', dim: 0.7},
      {src: 'a.webp', motion: 'zoom'},
      {src: '../secret.webp'},
      {src: 'photos/a.webp'},
      {src: 'a.gif'},
      {src: 'a.webp', extra: 1},
      {focus: {x: 0.5, y: 0.5}},
      true,
    ];
    for (const photo of bad) {
      const board = raw();
      board.scenes[0]!.photo = photo;
      expect(storyboardV2Schema.safeParse(board).success, JSON.stringify(photo)).toBe(false);
    }
  });

  it('is not a field of a 59-second storyboard, which stays as it was', () => {
    const v1 = JSON.parse(fs.readFileSync('content/storyboards/' + fs.readdirSync('content/storyboards').find((name) => name.endsWith('.json'))!, 'utf8'));
    expect(sceneSchema.safeParse(v1.scenes[0]).success).toBe(true);
    expect(sceneSchema.safeParse({...v1.scenes[0], photo: {src: 'a.webp'}}).success).toBe(false);
  });

  it('is the scene\'s own, else the storyboard\'s default, and none for a scene that says false', () => {
    const board = raw();
    board.photo = {src: 'street.webp', motion: 'pull', dim: 0.1};
    board.scenes[0]!.photo = {src: 'sofa.webp', focus: {x: 0.2, y: 0.8}};
    board.scenes[2]!.photo = false;
    const story = storyboardV2Schema.parse(board);
    const plain = {strength: 'medium', ambient: 'none', video: false};
    expect(scenePhotoOf(story, 0)).toEqual({src: 'photos/what-is-mcp/sofa.webp', focus: {x: 0.2, y: 0.8}, motion: 'pull', dim: 0.1, ...plain});
    expect(scenePhotoOf(story, 1)).toEqual({src: 'photos/what-is-mcp/street.webp', focus: {x: 0.5, y: 0.5}, motion: 'pull', dim: 0.1, ...plain});
    expect(scenePhotoOf(story, 2)).toBeNull();
    // A default without a file only fills in what a scene's own photo leaves out.
    const noFile = raw();
    noFile.photo = {motion: 'still'};
    noFile.scenes[3]!.photo = {src: 'chip.png'};
    const second = storyboardV2Schema.parse(noFile);
    expect(scenePhotoOf(second, 0)).toBeNull();
    expect(scenePhotoOf(second, 3)).toEqual({src: 'photos/what-is-mcp/chip.png', focus: {x: 0.5, y: 0.5}, motion: 'still', strength: 'medium', ambient: 'none', video: false});
  });

  it('is none in any storyboard that names none', () => {
    const story = mcp();
    for (let index = 0; index < story.scenes.length; index++) expect(scenePhotoOf(story, index)).toBeNull();
  });
});

describe('how a photo moves', () => {
  const focuses = [
    {x: 0.5, y: 0.5},
    {x: 0, y: 0},
    {x: 1, y: 1},
    {x: 0.13, y: 0.87},
    {x: 0.92, y: 0.2},
  ];

  it('covers the whole frame at every frame of every motion, whatever its focus: no edge of the photo ever shows', () => {
    const frames = 600;
    for (const motion of PHOTO_MOTIONS) {
      for (const focus of focuses) {
        for (let frame = 0; frame <= frames; frame++) {
          const rect = placedRect(photoMotionAt(motion, frame / frames, focus));
          const where = `${motion} at ${JSON.stringify(focus)}, frame ${frame}`;
          expect(rect.left, where).toBeLessThanOrEqual(1e-9);
          expect(rect.top, where).toBeLessThanOrEqual(1e-9);
          expect(rect.right, where).toBeGreaterThanOrEqual(WIDTH - 1e-9);
          expect(rect.bottom, where).toBeGreaterThanOrEqual(HEIGHT - 1e-9);
        }
      }
    }
  });

  it('is a pure function of how far through its time it is: the same frame is the same placement', () => {
    for (const motion of PHOTO_MOTIONS) {
      for (const t of [0, 0.1, 0.5, 0.77, 1]) expect(photoMotionAt(motion, t, {x: 0.3, y: 0.7})).toEqual(photoMotionAt(motion, t, {x: 0.3, y: 0.7}));
    }
  });

  it('pushes in from the crop to the zoom, pulls out the other way, pans across, or stays still, easing at both ends', () => {
    expect(photoMotionAt('push', 0).scale).toBe(1);
    expect(photoMotionAt('push', 1).scale).toBeCloseTo(PHOTO_ZOOM, 9);
    expect(photoMotionAt('pull', 0).scale).toBeCloseTo(PHOTO_ZOOM, 9);
    expect(photoMotionAt('pull', 1).scale).toBeCloseTo(1, 9);
    expect(photoMotionAt('still', 0.4)).toMatchObject({scale: 1, dx: 0, dy: 0});
    // A pan to the left slides the photo right, and the other way round.
    expect(photoMotionAt('pan-left', 1).dx).toBeGreaterThan(photoMotionAt('pan-left', 0).dx);
    expect(photoMotionAt('pan-right', 1).dx).toBeLessThan(photoMotionAt('pan-right', 0).dx);
    // Slow: from one frame to the next of a ten-second scene it never moves by more than a pixel at the frame's edge.
    for (const motion of PHOTO_MOTIONS) {
      for (let frame = 0; frame < 300; frame++) {
        const [a, b] = [placedRect(photoMotionAt(motion, frame / 300)), placedRect(photoMotionAt(motion, (frame + 1) / 300))];
        for (const side of ['left', 'top', 'right', 'bottom'] as const) expect(Math.abs(a[side] - b[side]), `${motion} ${frame} ${side}`).toBeLessThan(1);
      }
      // Eased: hardly moving at its start and its end.
      const start = placedRect(photoMotionAt(motion, 0));
      const next = placedRect(photoMotionAt(motion, 1 / 300));
      expect(Math.abs(next.left - start.left) + Math.abs(next.top - start.top)).toBeLessThan(0.01);
    }
  });
});

describe('the photos of consecutive scenes', () => {
  const sofa: ScenePhoto = {src: 'photos/t/sofa.webp', focus: {x: 0.5, y: 0.5}, motion: 'push', strength: 'medium', ambient: 'none', video: false};
  const street: ScenePhoto = {src: 'photos/t/street.webp', focus: {x: 0.5, y: 0.5}, motion: 'pan-left', strength: 'medium', ambient: 'none', video: false};
  const scenes = [
    {from: 0, durationInFrames: 100, photo: sofa},
    {from: 100, durationInFrames: 80, photo: {...sofa, focus: {...sofa.focus}}},
    {from: 180, durationInFrames: 120, photo: street},
    {from: 300, durationInFrames: 90},
    {from: 390, durationInFrames: 60, photo: sofa},
  ];

  it('are one shot while they are the same photo, moving on across the scenes without a cut', () => {
    expect(photoShots(scenes)).toEqual([
      {photo: sofa, from: 0, to: 180},
      {photo: street, from: 180, to: 300},
      {photo: sofa, from: 390, to: 450},
    ]);
    const shots = photoShots(scenes);
    const t = (frame: number): number => photoLayersAt(shots, frame).find((layer) => layer.key === 0)!.t;
    for (let frame = 1; frame < 180 + PHOTO_CROSSFADE; frame++) expect(t(frame)).toBeGreaterThan(t(frame - 1));
  });

  it('crossfade over twelve frames: the next fades in over the one before, which is held under it, then gone', () => {
    const shots = photoShots(scenes);
    // The first frame of the video is never faded.
    expect(photoLayersAt(shots, 0)).toEqual([expect.objectContaining({key: 0, opacity: 1})]);
    expect(photoLayersAt(shots, 179).map((layer) => layer.key)).toEqual([0]);
    for (let k = 0; k < PHOTO_CROSSFADE; k++) {
      const layers = photoLayersAt(shots, 180 + k);
      expect(layers.map((layer) => layer.key), `frame ${180 + k}`).toEqual([0, 1]);
      expect(layers[0]!.opacity).toBe(1);
      expect(layers[1]!.opacity).toBeCloseTo((k + 1) / PHOTO_CROSSFADE, 4);
    }
    expect(photoLayersAt(shots, 180 + PHOTO_CROSSFADE).map((layer) => layer.key)).toEqual([1]);
  });

  it('fade out to the board when no photo follows, and in from it again', () => {
    const shots = photoShots(scenes);
    const out = Array.from({length: PHOTO_CROSSFADE}, (_, k) => photoLayersAt(shots, 300 + k)[0]?.opacity ?? 0);
    for (let k = 1; k < out.length; k++) expect(out[k]!).toBeLessThan(out[k - 1]!);
    expect(photoLayersAt(shots, 300 + PHOTO_CROSSFADE)).toEqual([]);
    expect(photoLayersAt(shots, 389)).toEqual([]);
    expect(photoLayersAt(shots, 390)[0]!.opacity).toBeCloseTo(1 / PHOTO_CROSSFADE, 4);
    expect(photoCover([])).toBe(0);
    expect(photoCover(photoLayersAt(shots, 200))).toBe(1);
  });
});

describe('a photo file', () => {
  const crc = (bytes: Buffer): number => zlib.crc32(bytes);
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'ascii');
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(Buffer.concat([Buffer.from(type, 'ascii'), data])) >>> 0, 0);
    return Buffer.concat([head, data, sum]);
  };
  const png = (width: number, height: number): Buffer => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr.set([8, 2, 0, 0, 0], 8);
    const rows = Buffer.alloc((width * 3 + 1) * height);
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
  };

  it('is read for its kind and size, and refused when cut short or not an image', () => {
    expect(photoFileInfo(new Uint8Array(png(40, 70)))).toEqual({ok: true, type: 'png', width: 40, height: 70});
    const whole = png(40, 70);
    expect(photoFileInfo(new Uint8Array(whole.subarray(0, whole.length - 20))).ok).toBe(false);
    expect(photoFileInfo(new TextEncoder().encode('<html>not a photo</html>'))).toEqual({ok: false, problem: 'not a JPEG, PNG or WebP'});
  });

  it('reads the WebP photos of the fixtures, and refuses one cut short', () => {
    const dir = 'tests/fixtures/photos';
    const files = fs.readdirSync(dir).filter((name) => name.endsWith('.webp'));
    expect(files.length).toBeGreaterThanOrEqual(3);
    for (const name of files) {
      const bytes = new Uint8Array(fs.readFileSync(`${dir}/${name}`));
      const info = photoFileInfo(bytes);
      expect(info, name).toMatchObject({ok: true, type: 'webp'});
      if (info.ok) expect(photoUpscale(info.width, info.height, 'push'), name).toBeLessThanOrEqual(MAX_UPSCALE);
      expect(photoFileInfo(bytes.subarray(0, Math.floor(bytes.length / 2))).ok, name).toBe(false);
    }
  });

  it('may be enlarged at most 1.25 times at the largest its motion draws it', () => {
    expect(photoUpscale(1080, 1920, 'still')).toBe(1);
    expect(photoUpscale(1080, 1920, 'push')).toBeCloseTo(PHOTO_ZOOM, 9);
    // A landscape photo is cropped to the frame's height.
    expect(photoUpscale(3000, 1920, 'push')).toBeCloseTo(PHOTO_ZOOM, 9);
    expect(photoUpscale(832, 1472, 'push')).toBeGreaterThan(MAX_UPSCALE);
    expect(photoUpscale(900, 1600, 'still')).toBeLessThanOrEqual(MAX_UPSCALE);
    // 900x1600 is 1.2 times enlarged to cover the frame: fine still or with a soft push, too much once a medium one zooms it 1.12 times more.
    expect(photoUpscale(900, 1600, 'push', undefined, 'soft')).toBeLessThanOrEqual(MAX_UPSCALE + 0.03);
    expect(photoUpscale(900, 1600, 'push')).toBeCloseTo(1.2 * PHOTO_ZOOM, 9);
    // Its foreground moves further than it, so it is enlarged more: FG_EXTRA past the photo's own zoom.
    expect(photoUpscale(1080, 1920, 'push', undefined, 'strong', true)).toBeCloseTo(STRENGTH_ZOOM.strong + FG_EXTRA, 9);
    expect(photoUpscale(1080, 1920, 'still', undefined, 'strong', true)).toBe(1);
  });
});

describe('a living photo in a storyboard', () => {
  it('may be a clip, have a foreground cut-out, an ambient, a strength and a loop', () => {
    const board = raw();
    board.scenes[0]!.photo = {src: 'rain.mp4', loop: true, ambient: 'rain', strength: 'strong', motion: 'drift'};
    board.scenes[1]!.photo = {src: 'desk.webp', fg: 'desk-fg.png', ambient: 'glow'};
    board.scenes[2]!.photo = {src: 'clip.WEBM'};
    board.photo = {fg: 'cut.webp', ambient: 'dust', strength: 'soft'};
    expect(storyboardV2Schema.safeParse(board).success).toBe(true);
    for (const ambient of PHOTO_AMBIENTS) {
      board.scenes[0]!.photo = {src: 'a.png', ambient};
      expect(storyboardV2Schema.safeParse(board).success, ambient).toBe(true);
    }
    for (const strength of PHOTO_STRENGTHS) {
      board.scenes[0]!.photo = {src: 'a.png', strength};
      expect(storyboardV2Schema.safeParse(board).success, strength).toBe(true);
    }
  });

  it('refuses a foreground that cannot be clear (a JPEG or a clip), an unknown ambient or strength, and a loop that is not a yes or no', () => {
    for (const photo of [
      {src: 'a.webp', fg: 'cut.jpg'},
      {src: 'a.webp', fg: 'cut.mp4'},
      {src: 'a.webp', fg: '../cut.png'},
      {src: 'a.webp', ambient: 'snow'},
      {src: 'a.webp', strength: 'wild'},
      {src: 'a.mp4', loop: 'yes'},
      {src: 'a.mov'},
    ]) {
      const board = raw();
      board.scenes[0]!.photo = photo;
      expect(storyboardV2Schema.safeParse(board).success, JSON.stringify(photo)).toBe(false);
    }
  });

  it('is told apart as a clip by its file, takes the default\'s foreground only with the default\'s file, and keeps a loop only for a clip', () => {
    expect(isClip('a.mp4')).toBe(true);
    expect(isClip('a.WebM')).toBe(true);
    expect(isClip('a.webp')).toBe(false);
    const board = raw();
    board.photo = {src: 'room.webp', fg: 'room-fg.png', ambient: 'lights', strength: 'strong', loop: true};
    board.scenes[1]!.photo = {src: 'rain.mp4'};
    board.scenes[2]!.photo = {src: 'room.webp', motion: 'drift'};
    const story = storyboardV2Schema.parse(board);
    expect(scenePhotoOf(story, 0)).toEqual({src: 'photos/what-is-mcp/room.webp', focus: {x: 0.5, y: 0.5}, motion: 'push', strength: 'strong', ambient: 'lights', video: false, fg: 'photos/what-is-mcp/room-fg.png'});
    expect(scenePhotoOf(story, 1)).toEqual({src: 'photos/what-is-mcp/rain.mp4', focus: {x: 0.5, y: 0.5}, motion: 'push', strength: 'strong', ambient: 'lights', video: true, loop: true});
    expect(scenePhotoOf(story, 2)!.fg).toBe('photos/what-is-mcp/room-fg.png');
  });
});

describe('how a photo and its foreground move, at every strength', () => {
  const focuses = [
    {x: 0.5, y: 0.5},
    {x: 0, y: 0},
    {x: 1, y: 1},
    {x: 0.13, y: 0.87},
    {x: 0.92, y: 0.2},
    {x: 0, y: 1},
  ];

  it('covers the whole frame, photo and foreground alike, at every frame of every motion and strength, whatever its focus', () => {
    const frames = 240;
    let least = Infinity;
    for (const motion of PHOTO_MOTIONS) {
      for (const strength of PHOTO_STRENGTHS) {
        for (const fg of [false, true]) {
          for (const focus of focuses) {
            for (let frame = 0; frame <= frames; frame++) {
              const placement = photoMotionAt(motion, frame / frames, focus, undefined, {strength, fg});
              const margin = coverMargin(placement);
              least = Math.min(least, margin);
              expect(margin, `${motion} ${strength}${fg ? ' fg' : ''} at ${JSON.stringify(focus)}, frame ${frame}`).toBeGreaterThanOrEqual(-1e-6);
            }
          }
        }
      }
    }
    // Tight where it may be (a still photo just covers the frame), never short.
    expect(least).toBeGreaterThanOrEqual(-1e-6);
  });

  it('reaches the zoom of its strength, up to 1.18, and its foreground FG_EXTRA past it, about the same point', () => {
    expect(STRENGTH_ZOOM).toEqual({soft: 1.06, medium: 1.12, strong: 1.18});
    expect(PHOTO_ZOOM).toBe(STRENGTH_ZOOM.medium);
    for (const strength of PHOTO_STRENGTHS) {
      const bg = photoMotionAt('push', 1, {x: 0.4, y: 0.6}, undefined, {strength});
      const fg = photoMotionAt('push', 1, {x: 0.4, y: 0.6}, undefined, {strength, fg: true});
      expect(bg.scale).toBeCloseTo(STRENGTH_ZOOM[strength], 9);
      expect(fg.scale).toBeCloseTo(STRENGTH_ZOOM[strength] + FG_EXTRA, 9);
      expect(fg.origin).toEqual(bg.origin);
      // Together at the start of a push: the cut-out lies on its photo, and comes off it as the camera moves in.
      expect(photoMotionAt('push', 0, {x: 0.4, y: 0.6}, undefined, {strength, fg: true}).scale).toBe(1);
      // A pan carries the foreground exactly as far as its photo: the photo still holds the subject, and a cut-out
      // slid further would show that copy beside it (a double image). It only grows about the focus, from lying on
      // its photo to FG_EXTRA past it, so it always covers its copy.
      for (const motion of ['pan-left', 'pan-right'] as const) {
        for (let k = 0; k <= 10; k++) {
          const focus = {x: 0.66, y: 0.62};
          const bg = photoMotionAt(motion, k / 10, focus, undefined, {strength});
          const fg = photoMotionAt(motion, k / 10, focus, undefined, {strength, fg: true});
          expect(fg.dx).toBe(bg.dx);
          expect(fg.origin).toEqual(bg.origin);
          expect(fg.scale).toBeGreaterThanOrEqual(bg.scale);
          expect(fg.scale - bg.scale).toBeCloseTo(FG_EXTRA * (0.5 - 0.5 * Math.cos((Math.PI * k) / 10)), 9);
          // Any point of the subject: the cut-out's copy is drawn where the photo's is, give or take its growth.
          const at = (p: typeof bg, x: number): number => p.origin.x + p.scale * (x - p.origin.x) + p.dx;
          expect(Math.abs(at(fg, 400) - at(bg, 400))).toBeLessThanOrEqual(FG_EXTRA * Math.abs(400 - fg.origin.x) + 1e-9);
        }
      }
    }
    // The soft push and its foreground: the 1.06 and 1.14 of a classic 2.5D move.
    expect(photoMotionAt('push', 1, undefined, undefined, {strength: 'soft', fg: true}).scale).toBeCloseTo(1.14, 9);
  });

  it('rolls only in a drift, never past DRIFT_ROLL (under a degree), turning from one side to the other', () => {
    expect(DRIFT_ROLL).toBeLessThanOrEqual(1);
    for (const motion of PHOTO_MOTIONS) {
      for (const strength of PHOTO_STRENGTHS) {
        for (let k = 0; k <= 20; k++) {
          const {roll} = photoMotionAt(motion, k / 20, {x: 0.1, y: 0.9}, undefined, {strength});
          if (motion !== 'drift') expect(roll).toBe(0);
          expect(Math.abs(roll)).toBeLessThanOrEqual(DRIFT_ROLL);
        }
      }
    }
    expect(photoMotionAt('drift', 0, undefined, undefined, {strength: 'strong'}).roll).toBeCloseTo(-DRIFT_ROLL, 6);
    expect(photoMotionAt('drift', 1, undefined, undefined, {strength: 'strong'}).roll).toBeCloseTo(DRIFT_ROLL, 6);
    expect(photoMotionAt('drift', 0.5).roll).toBeCloseTo(0, 6);
  });

  it('is drawn with the matrix of its placement: unturned, it is the scale about the focus and the move', () => {
    const placement = photoMotionAt('pan-right', 0.3, {x: 0.2, y: 0.7});
    const [a, b, c, d, e, f] = placementMatrix(placement);
    const rect = placedRect(placement);
    expect(b).toBeCloseTo(0, 12);
    expect(c).toBeCloseTo(0, 12);
    expect(a).toBeCloseTo(placement.scale, 12);
    expect(d).toBeCloseTo(placement.scale, 12);
    expect(e).toBeCloseTo(rect.left, 9);
    expect(f).toBeCloseTo(rect.top, 9);
  });

  it('moves slowly at every strength: from one frame to the next of a ten-second scene, under a pixel and a half at any corner', () => {
    const corner = (m: readonly number[], x: number, y: number) => ({x: m[0]! * x + m[2]! * y + m[4]!, y: m[1]! * x + m[3]! * y + m[5]!});
    for (const motion of PHOTO_MOTIONS) {
      for (const strength of PHOTO_STRENGTHS) {
        for (const fg of [false, true]) {
          let fastest = 0;
          for (let frame = 0; frame < 300; frame++) {
            const a = placementMatrix(photoMotionAt(motion, frame / 300, undefined, undefined, {strength, fg}));
            const b = placementMatrix(photoMotionAt(motion, (frame + 1) / 300, undefined, undefined, {strength, fg}));
            for (const [x, y] of [[0, 0], [WIDTH, 0], [0, HEIGHT], [WIDTH, HEIGHT]] as const) {
              const p = corner(a, x, y);
              const q = corner(b, x, y);
              fastest = Math.max(fastest, Math.hypot(p.x - q.x, p.y - q.y));
            }
          }
          expect(fastest, `${motion} ${strength}${fg ? ' fg' : ''}`).toBeLessThan(1.5);
        }
      }
    }
  });
});

describe('the frame of a clip', () => {
  it('follows its shot frame for frame, then holds its last, or loops', () => {
    expect(clipFrameAt(0, 90)).toBe(0);
    expect(clipFrameAt(45, 90)).toBe(45);
    expect(clipFrameAt(89, 90)).toBe(89);
    expect(clipFrameAt(90, 90)).toBe(89);
    expect(clipFrameAt(400, 90)).toBe(89);
    expect(clipFrameAt(90, 90, true)).toBe(0);
    expect(clipFrameAt(200, 90, true)).toBe(20);
    // Not measured: the shot's own frame, which the player holds at the clip's end.
    expect(clipFrameAt(400, undefined)).toBe(400);
    expect(clipFrameAt(-3, 90)).toBe(0);
  });

  it('is counted from its shot: the layers of a shot say how far into it they are', () => {
    const clip: ScenePhoto = {src: 'photos/t/rain.mp4', focus: {x: 0.5, y: 0.5}, motion: 'drift', strength: 'medium', ambient: 'rain', video: true, clipFrames: 60};
    const shots = photoShots([
      {from: 0, durationInFrames: 50},
      {from: 50, durationInFrames: 100, photo: clip},
    ]);
    expect(photoLayersAt(shots, 50)[0]!.since).toBe(0);
    expect(photoLayersAt(shots, 120)[0]!.since).toBe(70);
    expect(clipFrameAt(photoLayersAt(shots, 120)[0]!.since, clip.clipFrames, clip.loop)).toBe(59);
  });
});
