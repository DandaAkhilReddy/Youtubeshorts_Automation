import path from 'node:path';
import {fileURLToPath} from 'node:url';
import type {CastDesignId, TemplateId} from '../core/brand';
import type {FormatId} from '../core/format';
import type {Language} from '../core/languages';

/** Repository root, wherever the code is run from. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Where everything lives in a project folder. */
export const projectPaths = (root: string) => ({
  root,
  config: path.join(root, 'config', 'channel.json'),
  curriculum: path.join(root, 'content', 'curriculum.json'),
  /** The days of the 3-minute series in order, three topics each: a 3-minute Short takes its episode number from here. */
  lessons: path.join(root, 'content', 'lessons.json'),
  ledger: path.join(root, 'content', 'ledger.json'),
  /** Videos the owner posted on a topic themselves (such as an on-camera Sunday video): the series never makes that topic for that channel. */
  ownVideos: path.join(root, 'content', 'own-videos.json'),
  /** Videos of the series handed to the owner to upload by hand: each counts as published in its language. */
  manualPosts: path.join(root, 'content', 'manual-posts.json'),
  storyboards: path.join(root, 'content', 'storyboards'),
  /** The storyboards of the 3-minute Shorts (version 2), kept apart from the 59-second ones: a topic can have one of each. */
  shorts3: path.join(root, 'content', 'shorts3'),
  out: path.join(root, 'out'),
  /** Cached voice takes. Never committed; deleting it only costs credits to regenerate. */
  ttsCache: path.join(root, '.cache', 'tts'),
  audioCache: path.join(root, '.cache', 'audio'),
  /**
   * Takes played at a voice's tempo (src/audio/stretch.ts), by the hash of the take's audio, the tempo and the filter.
   * Never inside .cache/tts, whose takes it only reads; deleting it costs a few seconds of FFmpeg to make again.
   */
  tempoCache: path.join(root, '.cache', 'tempo'),
});

export const PATHS: Readonly<ReturnType<typeof projectPaths>> = projectPaths(ROOT);

/** The folder the storyboards of a format are kept in: content/storyboards for the 59-second Short, content/shorts3 for the 3-minute one. */
export const storyboardDir = (format: FormatId = 'short59'): string => (format === 'short3' ? PATHS.shorts3 : PATHS.storyboards);

/** Where the storyboard of a topic is kept: the 59-second one unless another format is named. */
export const storyboardPath = (topicId: string, format: FormatId = 'short59'): string => path.join(storyboardDir(format), `${topicId}.json`);

/**
 * "final" is the narrated video and everything made on the way to it: the only
 * files that may ever be uploaded. "preview" is a run without a voice. A sample
 * is the same video drawn in one template, made to compare templates; with
 * `captions` it has burned-in captions, and a folder of its own; with `cast`
 * it draws the channel's cast in that design, in a folder of its own too.
 */
export type OutputKind = 'final' | 'preview' | {sample: TemplateId; captions?: boolean; cast?: CastDesignId};

/**
 * Everything produced for one topic in one language lands in its own folder.
 *
 * A preview, and each template sample, gets a folder of its own inside it, with
 * every file a run writes, so that looking at the visuals can never replace or
 * invalidate a finished video, its captions or the record of how it was made.
 *
 * So does every format but the 59-second Short, whose files stay where they
 * always were: a topic can have a 59-second video and a 3-minute one, and the
 * 3-minute one is made in out/<topic>/<lang>/short3/, its files named after
 * the format too, so that neither can be taken for the other.
 */
export function outputPaths(topicId: string, language: Language, kind: OutputKind = 'final', format: FormatId = 'short59') {
  const base = format === 'short59' ? path.join(PATHS.out, topicId, language) : path.join(PATHS.out, topicId, language, format);
  const stem = format === 'short59' ? `${topicId}-${language}` : `${topicId}-${language}-${format}`;
  const sample = typeof kind === 'object' ? `${kind.sample}${kind.captions ? '-captions' : ''}${kind.cast ? `-cast-${kind.cast}` : ''}` : null;
  const dir = sample !== null ? path.join(base, 'templates', sample) : kind === 'preview' ? path.join(base, 'preview') : base;
  const name = sample !== null ? `${stem}.${sample}` : kind === 'preview' ? `${stem}.preview` : stem;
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
    /** Contact sheets: preview frames tiled a dozen to an image (`stills --sheet`). */
    sheets: path.join(dir, 'sheets'),
  };
}
