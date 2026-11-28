import path from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Language} from '../core/languages';

/** Repository root, wherever the code is run from. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const PATHS = {
  root: ROOT,
  config: path.join(ROOT, 'config', 'channel.json'),
  curriculum: path.join(ROOT, 'content', 'curriculum.json'),
  ledger: path.join(ROOT, 'content', 'ledger.json'),
  storyboards: path.join(ROOT, 'content', 'storyboards'),
  out: path.join(ROOT, 'out'),
  /** Cached voice takes. Never committed; deleting it only costs credits to regenerate. */
  ttsCache: path.join(ROOT, '.cache', 'tts'),
  audioCache: path.join(ROOT, '.cache', 'audio'),
} as const;

export const storyboardPath = (topicId: string): string => path.join(PATHS.storyboards, `${topicId}.json`);

/** Everything produced for one topic in one language lands in its own folder. */
export function outputPaths(topicId: string, language: Language) {
  const dir = path.join(PATHS.out, topicId, language);
  return {
    dir,
    voice: path.join(dir, 'voice.wav'),
    mix: path.join(dir, 'mix.wav'),
    timing: path.join(dir, 'timing.json'),
    props: path.join(dir, 'props.json'),
    silentVideo: path.join(dir, 'video-silent.mp4'),
    video: path.join(dir, `${topicId}-${language}.mp4`),
    captions: path.join(dir, `${topicId}-${language}.srt`),
    report: path.join(dir, 'report.json'),
    stills: path.join(dir, 'stills'),
  };
}
