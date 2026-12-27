/**
 * Where `verify --format short3` gets the frames a video was planned to have when it is told none: the report.json
 * its run wrote beside it (src/render/verify.ts). Without one the count is not held to a plan, and the command says so.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {plannedFramesBeside} from '../../src/render/verify';

const dirs: string[] = [];
function folder(report?: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'planned-frames-'));
  dirs.push(dir);
  if (report !== undefined) fs.writeFileSync(path.join(dir, 'report.json'), typeof report === 'string' ? report : JSON.stringify(report));
  return path.join(dir, 'topic-en-short3.mp4');
}
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, {recursive: true, force: true});
});

describe('the frames a run planned, read from the record beside its video', () => {
  it('are the "frames" of a report of the same format', () => {
    expect(plannedFramesBeside(folder({format: 'short3', frames: 5039}), 'short3')).toBe(5039);
  });

  it('are not taken from a report of another format, or one written before there were formats', () => {
    expect(plannedFramesBeside(folder({format: 'short59', frames: 1770}), 'short3')).toBeNull();
    expect(plannedFramesBeside(folder({frames: 1770}), 'short3')).toBeNull();
  });

  it('are not taken from a record that names no whole number of frames, cannot be read, or is not there', () => {
    for (const frames of [undefined, '5039', 5039.5, 0, -3]) expect(plannedFramesBeside(folder({format: 'short3', frames}), 'short3'), String(frames)).toBeNull();
    expect(plannedFramesBeside(folder('{not json'), 'short3')).toBeNull();
    expect(plannedFramesBeside(folder(), 'short3')).toBeNull();
  });
});
