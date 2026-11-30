import path from 'node:path';
import {fileURLToPath} from 'node:url';
import type {TemplateId} from '../core/brand';
import type {Language} from '../core/languages';

/** Repository root, wherever the code is run from. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Where everything lives in a project folder. */
export const projectPaths = (root: string) => ({
  root,
  config: path.join(root, 'config', 'channel.json'),
  curriculum: path.join(root, 'content', 'curriculum.json'),
  ledger: path.join(root, 'content', 'ledger.json'),
  /** Videos the owner posted on a topic themselves (such as an on-camera Sunday video): the series never makes that topic for that channel. */
  ownVideos: path.join(root, 'content', 'own-videos.json'),
  /** Videos of the series handed to the owner to upload by hand: each counts as published in its language. */
  manualPosts: path.join(root, 'content', 'manual-posts.json'),
  storyboards: path.join(root, 'content', 'storyboards'),
  out: path.join(root, 'out'),
  /** Cached voice takes. Never committed; deleting it only costs credits to regenerate. */
  ttsCache: path.join(root, '.cache', 'tts'),
  audioCache: path.join(root, '.cache', 'audio'),
});

export const PATHS: Readonly<ReturnType<typeof projectPaths>> = projectPaths(ROOT);

export const storyboardPath = (topicId: string): string => path.join(PATHS.storyboards, `${topicId}.json`);

/**
 * "final" is the narrated video and everything made on the way to it: the only
 * files that may ever be uploaded. "preview" is a run without a voice. A sample
 * is the same video drawn in one template, made to compare templates; with
 * `captions` it has burned-in captions, and a folder of its own.
 */
export type OutputKind = 'final' | 'preview' | {sample: TemplateId; captions?: boolean};

/**
 * Everything produced for one topic in one language lands in its own folder.
 *
 * A preview, and each template sample, gets a folder of its own inside it, with
 * every file a run writes, so that looking at the visuals can never replace or
 * invalidate a finished video, its captions or the record of how it was made.
 */
export function outputPaths(topicId: string, language: Language, kind: OutputKind = 'final') {
  const base = path.join(PATHS.out, topicId, language);
  const sample = typeof kind === 'object' ? (kind.captions ? `${kind.sample}-captions` : kind.sample) : null;
  const dir = sample !== null ? path.join(base, 'templates', sample) : kind === 'preview' ? path.join(base, 'preview') : base;
  const name = sample !== null ? `${topicId}-${language}.${sample}` : kind === 'preview' ? `${topicId}-${language}.preview` : `${topicId}-${language}`;
  return {
    dir,
    voice: path.join(dir, 'voice.wav'),
    mix: path.join(dir, 'mix.wav'),
    timing: path.join(dir, 'timing.json'),
    props: path.join(dir, 'props.json'),
    silentVideo: path.join(dir, 'video-silent.mp4'),
    video: path.join(dir, `${name}.mp4`),
    captions: path.join(dir, `${name}.srt`),
    report: path.join(dir, 'report.json'),
    stills: path.join(dir, 'stills'),
  };
}
