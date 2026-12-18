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
  MAX_UPSCALE,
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
import {PHOTO_MOTIONS, sceneSchema, storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';

const read = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
const mcp = (): StoryboardV2 => read('content/shorts3/what-is-mcp.json');
const raw = (): Record<string, unknown> & {scenes: Array<Record<string, unknown>>} => JSON.parse(fs.readFileSync('content/shorts3/what-is-mcp.json', 'utf8'));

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
    expect(scenePhotoOf(story, 0)).toEqual({src: 'photos/what-is-mcp/sofa.webp', focus: {x: 0.2, y: 0.8}, motion: 'pull', dim: 0.1});
    expect(scenePhotoOf(story, 1)).toEqual({src: 'photos/what-is-mcp/street.webp', focus: {x: 0.5, y: 0.5}, motion: 'pull', dim: 0.1});
    expect(scenePhotoOf(story, 2)).toBeNull();
    // A default without a file only fills in what a scene's own photo leaves out.
    const noFile = raw();
    noFile.photo = {motion: 'still'};
    noFile.scenes[3]!.photo = {src: 'chip.png'};
    const second = storyboardV2Schema.parse(noFile);
    expect(scenePhotoOf(second, 0)).toBeNull();
    expect(scenePhotoOf(second, 3)).toEqual({src: 'photos/what-is-mcp/chip.png', focus: {x: 0.5, y: 0.5}, motion: 'still'});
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
  const sofa: ScenePhoto = {src: 'photos/t/sofa.webp', focus: {x: 0.5, y: 0.5}, motion: 'push'};
  const street: ScenePhoto = {src: 'photos/t/street.webp', focus: {x: 0.5, y: 0.5}, motion: 'pan-left'};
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
    expect(photoUpscale(900, 1600, 'push')).toBeLessThanOrEqual(MAX_UPSCALE + 0.05);
  });
});
