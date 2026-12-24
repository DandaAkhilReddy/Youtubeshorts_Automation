/**
 * The checks of the photo files of a 3-minute Short (src/pipeline/photos.ts): missing, not decodable, too small for
 * the frame, or fine; and none at all for a storyboard without photos.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {afterAll, describe, expect, it} from 'vitest';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {spawnSync} from 'node:child_process';
import type {RenderProps} from '../../src/core/resolve';
import {photoIssues, readClip, readPhoto, topicPhotoDir, withClipFrames} from '../../src/pipeline/photos';
import {PATHS} from '../../src/pipeline/paths';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-photos-'));
afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));

const chunk = (type: string, data: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])) >>> 0, 0);
  return Buffer.concat([head, data, sum]);
};
/** A grey PNG of this size, made here: the test downloads nothing. */
const png = (width: number, height: number): Buffer => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 0, 0, 0, 0], 8);
  const rows = Buffer.alloc((width + 1) * height, 0x80);
  for (let y = 0; y < height; y++) rows[y * (width + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
};

fs.writeFileSync(path.join(dir, 'big.png'), png(1080, 1920));
fs.writeFileSync(path.join(dir, 'small.png'), png(800, 1400));
fs.writeFileSync(path.join(dir, 'edge.png'), png(900, 1600));
fs.writeFileSync(path.join(dir, 'cut.png'), png(1080, 1920).subarray(0, 4000));
// The structure of a whole PNG whose image data is not what it says: only decoding it finds that out.
const broken = png(1080, 1920);
const idat = broken.indexOf('IDAT');
broken.fill(0x41, idat + 4, idat + 60);
fs.writeFileSync(path.join(dir, 'broken.png'), broken);

/** An RGBA PNG of this size, clear but for a grey square in the middle: a cut-out. */
const cutout = (width: number, height: number): Buffer => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 4 + 1) * height, 0);
  for (let y = height >> 2; y < (3 * height) >> 2; y++) for (let x = width >> 2; x < (3 * width) >> 2; x++) rows.fill(0x80, y * (width * 4 + 1) + 1 + 4 * x, y * (width * 4 + 1) + 1 + 4 * x + 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
};
fs.writeFileSync(path.join(dir, 'big-fg.png'), cutout(1080, 1920));
fs.writeFileSync(path.join(dir, 'edge-fg.png'), cutout(900, 1600));
/** A clip made here with FFmpeg's own test picture: `seconds` long, `width` x `height`, H.264. */
const clip = (name: string, width: number, height: number, seconds: number): void => {
  const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${width}x${height}:rate=30:duration=${seconds}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(dir, name)]);
  if (made.status !== 0) throw new Error(`could not make ${name}: ${made.stderr}`);
};
clip('tall.mp4', 720, 1280, 2);
clip('narrow.mp4', 480, 854, 1);
fs.writeFileSync(path.join(dir, 'cut.mp4'), fs.readFileSync(path.join(dir, 'tall.mp4')).subarray(0, 3000));

const withPhotos = (photos: Record<number, unknown>, fallback?: unknown): StoryboardV2 => {
  const board = JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')) as {scenes: Array<Record<string, unknown>>; photo?: unknown};
  for (const [index, photo] of Object.entries(photos)) board.scenes[Number(index)]!.photo = photo;
  if (fallback !== undefined) board.photo = fallback;
  return storyboardV2Schema.parse(board);
};

describe('the photo files of a storyboard', () => {
  it('are read from public/photos/<topicId>/ unless another folder is named', () => {
    expect(topicPhotoDir('what-is-mcp')).toBe(path.join(PATHS.root, 'public', 'photos', 'what-is-mcp'));
  });

  it('are not read at all for a storyboard without photos', () => {
    const story = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
    expect(photoIssues(story, path.join(dir, 'nowhere'))).toEqual([]);
  });

  it('pass when each is there, whole and large enough', () => {
    expect(photoIssues(withPhotos({0: {src: 'big.png'}, 1: {src: 'big.png', motion: 'pan-left'}}), dir)).toEqual([]);
    expect(readPhoto(path.join(dir, 'big.png'))).toEqual({ok: true, type: 'png', width: 1080, height: 1920});
  });

  it('are refused when missing, cut short, not decodable, or enlarged more than 1.25 times', () => {
    const issues = photoIssues(withPhotos({0: {src: 'nope.webp'}, 1: {src: 'cut.png'}, 2: {src: 'small.png'}, 3: {src: 'edge.png', motion: 'push'}, 4: {src: 'edge.png', motion: 'still'}}), dir);
    const at = (scene: number) => issues.filter((issue) => issue.path === `scenes[${scene}].photo.src`);
    expect(issues.every((issue) => issue.level === 'error')).toBe(true);
    expect(at(0)[0]!.message).toMatch(/"nope\.webp" is not in/);
    expect(at(1)[0]!.message).toMatch(/cut short/);
    expect(at(2)[0]!.message).toMatch(/800x1400: .* enlarged 1\.54 times, more than 1\.25/);
    // 900x1600 is 1.2 times enlarged to cover the frame: fine still, too much once a push zooms it 1.12 times more.
    expect(at(3)[0]!.message).toMatch(/enlarged 1\.34 times/);
    expect(at(4)).toEqual([]);
  });

  it('are decoded, so that a file whole in its structure but broken inside is refused', () => {
    const info = readPhoto(path.join(dir, 'broken.png'));
    expect(info.ok).toBe(false);
    if (!info.ok) expect(info.problem).toMatch(/does not decode/);
  });

  it('are checked where the storyboard names them: its default, for the scenes that take it', () => {
    const issues = photoIssues(withPhotos({2: false}, {src: 'small.png'}), dir);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((issue) => issue.path === 'photo.src')).toBe(true);
  });
});

describe('the clips of a storyboard', () => {
  it('are read with FFprobe for their size and length, and decoded', () => {
    expect(readClip(path.join(dir, 'tall.mp4'))).toEqual({ok: true, width: 720, height: 1280, seconds: 2, frames: 60});
    expect(readClip(path.join(dir, 'nope.mp4'))).toEqual({ok: false, problem: 'missing'});
    const cut = readClip(path.join(dir, 'cut.mp4'));
    expect(cut.ok).toBe(false);
  });

  it('pass when there, decodable and at least 720 px wide; a clip shorter than its scene is a warning, not with a loop', () => {
    const issues = photoIssues(withPhotos({0: {src: 'tall.mp4'}}), dir);
    expect(issues.every((issue) => issue.level === 'warning')).toBe(true);
    // The hook of the storyboard is longer than two seconds: its last frame would be held.
    expect(issues.map((issue) => issue.message).join('\n')).toMatch(/"tall\.mp4" is 2\.0 s, shorter than the [\d.]+ s it is on from scene "[^"]+"/);
    expect(issues.some((issue) => /enlarged 1\.68 times/.test(issue.message))).toBe(false);
    expect(photoIssues(withPhotos({0: {src: 'tall.mp4', loop: true}}), dir).filter((issue) => /shorter than/.test(issue.message))).toEqual([]);
  });

  it('are refused when missing, cut short, or narrower than 720 px', () => {
    const issues = photoIssues(withPhotos({0: {src: 'nope.mp4'}, 1: {src: 'cut.mp4'}, 2: {src: 'narrow.mp4'}}), dir);
    const at = (scene: number) => issues.filter((issue) => issue.path === `scenes[${scene}].photo.src` && issue.level === 'error');
    expect(at(0)[0]!.message).toMatch(/the clip "nope\.mp4" is not in/);
    expect(at(1)[0]!.message).toMatch(/the clip "cut\.mp4" is/);
    expect(at(2)[0]!.message).toMatch(/480x854: at least 720 px wide/);
  });

  it('hand their length in frames to the renderer, and leave pictures and unreadable clips as they are', () => {
    const photo = {focus: {x: 0.5, y: 0.5}, motion: 'push' as const, strength: 'medium' as const, ambient: 'none' as const};
    const props = {
      scenes: [
        {from: 0, durationInFrames: 90, photo: {...photo, src: 'tall.mp4', video: true}},
        {from: 90, durationInFrames: 90, photo: {...photo, src: 'big.png', video: false}},
        {from: 180, durationInFrames: 90, photo: {...photo, src: 'nope.mp4', video: true}},
        {from: 270, durationInFrames: 90},
      ],
    } as unknown as RenderProps;
    const measured = withClipFrames(props, dir);
    expect(measured.scenes[0]!.photo!.clipFrames).toBe(60);
    expect(measured.scenes[1]).toEqual(props.scenes[1]);
    expect(measured.scenes[2]).toEqual(props.scenes[2]);
    expect(measured.scenes[3]).toEqual(props.scenes[3]);
    // A video without clips is handed back as it is.
    const still = {scenes: [props.scenes[1], props.scenes[3]]} as unknown as RenderProps;
    expect(withClipFrames(still, dir)).toBe(still);
  });
});

describe('the foreground of a photo', () => {
  it('passes when it is a clear cut-out the size of its photo', () => {
    expect(photoIssues(withPhotos({0: {src: 'big.png', fg: 'big-fg.png'}}), dir)).toEqual([]);
  });

  it('is refused when missing, another size than its photo, or enlarged too far by its stronger move', () => {
    const issues = photoIssues(withPhotos({0: {src: 'big.png', fg: 'gone.png'}, 1: {src: 'big.png', fg: 'edge-fg.png'}, 2: {src: 'big.png', fg: 'big-fg.png', strength: 'strong'}, 3: {src: 'edge.png', fg: 'edge-fg.png', motion: 'still'}}), dir);
    const at = (scene: number) => issues.filter((issue) => issue.path === `scenes[${scene}].photo.fg`);
    expect(at(0)[0]!.message).toMatch(/the foreground "gone\.png" is not in/);
    expect(at(1)[0]!.message).toMatch(/is 900x1600 and its photo "big\.png" 1080x1920/);
    // 1080x1920 zoomed 1.18 by a strong push, its cut-out 0.08 more: 1.26, past 1.25.
    expect(at(2)[0]!.message).toMatch(/enlarged 1\.26 times/);
    expect(at(3)).toEqual([]);
  });

  it('over a clip is a warning: it lines up only with a clip whose subject keeps still', () => {
    const issues = photoIssues(withPhotos({0: {src: 'tall.mp4', fg: 'big-fg.png', loop: true}}), dir);
    expect(issues.some((issue) => issue.level === 'warning' && /drawn over a clip/.test(issue.message))).toBe(true);
  });
});
