/**
 * Writing a week's record: the copy in storage is merged in first, so a run
 * working from what it read earlier never drops what another run recorded
 * since, above all an upload.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import type {Config} from '../../src/pipeline/config';
import {saveWeek} from '../../src/pipeline/weekStore';
import {loadManifest, parseManifest, serializeManifest, type Manifest} from '../../src/schedule/manifest';
import {LocalStorage} from '../../src/storage/local';
import {scratchProject, type ScratchProject} from './project';
import {WEEK, makeWeek, storageRoot, weekConfig} from './weekFixture';

let project: ScratchProject;
let config: Config;

beforeEach(() => {
  project = scratchProject();
  config = weekConfig(project.config, 'UC_channel');
});
afterEach(() => project.remove());

const storedFile = (): string => path.join(storageRoot(), WEEK, 'week.json');
const states = (manifest: Manifest): string[] => manifest.slots.map((slot) => `${slot.language} ${slot.status} ${slot.videoId}`);

function twoVideos(): Manifest {
  return makeWeek(config, [
    {topicId: 'load-balancing', date: '2026-11-30', language: 'en', folder: 'Approved'},
    {topicId: 'load-balancing', date: '2026-11-30', language: 'hi', folder: 'Review'},
  ]);
}

describe('saveWeek', () => {
  it('keeps an upload that only the copy in storage records, and this run\'s own decision, in both copies', async () => {
    const week = twoVideos();
    // Another run uploaded the English video after this one read the week; its clock is a minute ahead.
    const uploaded: Manifest = {
      ...week,
      updatedAt: '2026-11-29T06:42:00.000Z',
      slots: week.slots.map((slot) => (slot.language === 'en' ? {...slot, status: 'scheduled', videoId: 'v1', url: 'https://www.youtube.com/shorts/v1', channelId: 'UC_channel', uploadedAt: '2026-11-29T06:42:00.000Z'} : slot)),
    };
    fs.mkdirSync(path.dirname(storedFile()), {recursive: true});
    fs.writeFileSync(storedFile(), serializeManifest(uploaded));
    // This run, from what it read before, records the owner's skip of the Hindi video.
    const mine: Manifest = {...week, slots: week.slots.map((slot) => (slot.language === 'hi' ? {...slot, status: 'skipped'} : slot))};
    const written = await saveWeek(mine, new LocalStorage(storageRoot()), {now: new Date('2026-11-29T06:41:00Z'), log: () => undefined});
    const expected = ['hi skipped null', 'en scheduled v1'];
    expect(states(written)).toEqual(expected);
    expect(states(loadManifest(WEEK)!)).toEqual(expected);
    expect(states(parseManifest(fs.readFileSync(storedFile(), 'utf8'), 'week.json'))).toEqual(expected);
  });

  it('keeps the repository copy and leaves storage alone when the copy there cannot be read', async () => {
    const week = twoVideos();
    class Unreachable extends LocalStorage {
      override async readText(): Promise<string | null> {
        throw new Error('Graph is not answering');
      }
    }
    const lines: string[] = [];
    const mine: Manifest = {...week, slots: week.slots.map((slot) => (slot.language === 'hi' ? {...slot, status: 'skipped'} : slot))};
    await saveWeek(mine, new Unreachable(storageRoot()), {now: new Date('2026-11-29T06:41:00Z'), log: (line) => lines.push(line)});
    expect(states(loadManifest(WEEK)!)).toEqual(['hi skipped null', 'en approved null']);
    expect(fs.existsSync(storedFile())).toBe(false);
    expect(lines.join('\n')).toMatch(/could not read the week's record in .*, so it was not written there: Graph is not answering/);
  });

  it('writes over a copy in storage that is not a week record', async () => {
    const week = twoVideos();
    fs.mkdirSync(path.dirname(storedFile()), {recursive: true});
    fs.writeFileSync(storedFile(), '{"not": "a week"}');
    await saveWeek(week, new LocalStorage(storageRoot()), {now: new Date('2026-11-29T06:41:00Z'), log: () => undefined});
    expect(states(parseManifest(fs.readFileSync(storedFile(), 'utf8'), 'week.json'))).toEqual(['hi review null', 'en approved null']);
  });
});
