/**
 * A real caption track (SubRip) built from the voice timing. It is uploaded to
 * YouTube as the video's subtitles, so viewers can switch captions on without
 * anything being drawn over the diagram.
 */
import {DURATION_SECONDS} from './constants';
import {captionWords} from './resolve';
import type {TimedWord, VoiceTiming} from './timing';

const MAX_CUE_CHARS = 42;
const MAX_CUE_SECONDS = 4.5;
const MIN_CUE_SECONDS = 0.7;

const stamp = (seconds: number): string => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
};

export type SrtCue = {start: number; end: number; text: string};

/**
 * Group words into subtitle cues: a sentence at a time, split when it gets long. A cue reads exactly as the narration
 * was typed. Punctuation typed as a word of its own stays in the cue of its word, as on the burned-in pages
 * (captionWords), so no cue is a lone "।" or "...", but keeps its space: "It works — until", "Reads & writes".
 */
export function buildCues(timing: VoiceTiming): SrtCue[] {
  const cues: SrtCue[] = [];
  for (const scene of timing.scenes) {
    let current: TimedWord[] = [];
    const flush = (): void => {
      if (current.length === 0) return;
      cues.push({start: current[0]!.start, end: current[current.length - 1]!.end, text: current.map((w) => w.text).join(' ')});
      current = [];
    };
    for (const word of captionWords(scene.words, ' ')) {
      const length = current.reduce((sum, w) => sum + Array.from(w.text).length + 1, 0);
      const tooLong = length + Array.from(word.text).length > MAX_CUE_CHARS;
      const tooSlow = current.length > 0 && word.end - current[0]!.start > MAX_CUE_SECONDS;
      if (tooLong || tooSlow) flush();
      current.push(word);
      if (/[.?!।]$/u.test(word.text)) flush();
    }
    flush();
  }
  // Keep cues readable and never overlapping.
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    const limit = i + 1 < cues.length ? cues[i + 1]!.start : DURATION_SECONDS;
    cue.end = Math.min(Math.max(cue.end, cue.start + MIN_CUE_SECONDS), Math.max(limit, cue.start + 0.05));
  }
  return cues;
}

export function buildSrt(timing: VoiceTiming): string {
  return buildCues(timing)
    .map((cue, index) => `${index + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}\n`)
    .join('\n');
}
