/**
 * A made week in a scratch project, without making anything: slots that look
 * as the weekly run leaves them, with small files in the local storage folders
 * where the owner would have put them. For the tests of publishing and review.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {Language} from '../../src/core/languages';
import type {Config} from '../../src/pipeline/config';
import {currentStoryboard} from '../../src/pipeline/madeFrom';
import {PATHS, storyboardPath} from '../../src/pipeline/paths';
import {sha256File} from '../../src/pipeline/produce';
import {saveManifest, slotFile, sortSlots, type Folder, type Manifest, type Slot} from '../../src/schedule/manifest';
import {newSlot} from '../../src/schedule/plan';
import {buildVideoMetadata} from '../../src/youtube/metadata';
import {CURRICULUM, sampleStoryboard} from './project';

export const WEEK = '2026-W49';

export const storageRoot = (): string => path.join(PATHS.root, 'out', 'storage', 'YouTube Shorts');
export const folderPath = (folder: Folder, week = WEEK): string => path.join(storageRoot(), week, folder);
export const filesIn = (folder: Folder, week = WEEK): string[] => (fs.existsSync(folderPath(folder, week)) ? fs.readdirSync(folderPath(folder, week)).sort() : []);

/** The scratch project's config set up for weeks: review mode, local storage, every channel named. */
export function weekConfig(config: Config, channelId: string): Config {
  config.audio.music = 'none';
  config.mode = 'review';
  config.storage.backend = 'local';
  for (const language of ['en', 'hi', 'te'] as const) config.youtube.channels[language].channelId = channelId;
  return config;
}

export type FixtureSlot = {topicId: string; date: string; language: Language; folder: Folder | null; patch?: Partial<Slot>};

/** Write the storyboard of a topic (the sample, under the topic's id) if there is none. */
export function ensureSampleStoryboard(topicId: string): void {
  if (fs.existsSync(storyboardPath(topicId))) return;
  fs.writeFileSync(storyboardPath(topicId), `${JSON.stringify({...sampleStoryboard(), topicId}, null, 2)}\n`);
}

/** Make a week with these slots, put their files in the given folders, and save its manifest. */
export function makeWeek(config: Config, slots: readonly FixtureSlot[], week = WEEK): Manifest {
  const built = slots.map(({topicId, date, language, folder, patch}) => {
    ensureSampleStoryboard(topicId);
    const topic = CURRICULUM.topics.find((entry) => entry.id === topicId)!;
    const episode = CURRICULUM.topics.indexOf(topic) + 1;
    const slot = newSlot({date, index: 1, language, topic, episode, schedule: config.schedule});
    const video = Buffer.from(`video of ${slot.id}`);
    const storyboard = {...sampleStoryboard(), topicId};
    const made: Slot = {
      ...slot,
      status: folder === 'Approved' ? 'approved' : folder === 'Skipped' ? 'skipped' : 'review',
      metadata: buildVideoMetadata(storyboard, language, {episode}),
      videoSha256: crypto.createHash('sha256').update(video).digest('hex'),
      storyboardSha256: sha256File(storyboardPath(topicId)),
      // As the weekly run records it now: what this language's video is made from.
      storyboardLanguageSha256: currentStoryboard(topicId)!.fingerprint(language),
      template: config.brand.template,
      narrated: true,
      hasCaptions: true,
      producedAt: '2026-11-27T16:00:00.000Z',
      attempts: 1,
      ...patch,
    };
    if (folder !== null) {
      fs.mkdirSync(folderPath(folder, week), {recursive: true});
      fs.writeFileSync(path.join(folderPath(folder, week), slotFile(made, 'mp4')), video);
      fs.writeFileSync(path.join(folderPath(folder, week), slotFile(made, 'srt')), '1\n00:00:00,300 --> 00:00:02,000\nOne server is not enough.\n');
      fs.writeFileSync(path.join(folderPath(folder, week), slotFile(made, 'json')), JSON.stringify({slot: made.id}));
    }
    return made;
  });
  const manifest: Manifest = {
    version: 1,
    week,
    timezone: config.schedule.timezone,
    weekStartsOn: config.schedule.weekStartsOn,
    firstDay: '2026-11-30',
    lastDay: '2026-12-06',
    createdAt: '2026-11-27T15:40:00.000Z',
    updatedAt: '2026-11-27T16:00:00.000Z',
    slots: sortSlots(built),
    replaced: [],
  };
  saveManifest(manifest);
  return manifest;
}

/** Move a file of the week as the owner would on a phone. */
export function moveByHand(name: string, from: Folder, to: Folder, week = WEEK): void {
  fs.mkdirSync(folderPath(to, week), {recursive: true});
  fs.renameSync(path.join(folderPath(from, week), name), path.join(folderPath(to, week), name));
}
