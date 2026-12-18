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
import {photoIssues, readPhoto, topicPhotoDir} from '../../src/pipeline/photos';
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

const withPhotos = (photos: Record<number, unknown>, fallback?: unknown): StoryboardV2 => {
  const board = JSON.parse(fs.readFileSync('content/shorts3/what-is-mcp.json', 'utf8')) as {scenes: Array<Record<string, unknown>>; photo?: unknown};
  for (const [index, photo] of Object.entries(photos)) board.scenes[Number(index)]!.photo = photo;
  if (fallback !== undefined) board.photo = fallback;
  return storyboardV2Schema.parse(board);
};

describe('the photo files of a storyboard', () => {
  it('are read from public/photos/<topicId>/ unless another folder is named', () => {
    expect(topicPhotoDir('what-is-mcp')).toBe(path.join(PATHS.root, 'public', 'photos', 'what-is-mcp'));
  });

  it('are not read at all for a storyboard without photos', () => {
    const story = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('content/shorts3/what-is-mcp.json', 'utf8')));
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
    expect(at(2)[0]!.message).toMatch(/800x1400: .* enlarged 1\.48 times, more than 1\.25/);
    // 900x1600 is 1.2 times enlarged to cover the frame: fine still, too much once a push zooms it 1.08 times more.
    expect(at(3)[0]!.message).toMatch(/enlarged 1\.30 times/);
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
