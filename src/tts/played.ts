/**
 * A take as its video plays it: its audio at the tempo of the voice that recorded it (`tempo` in config/channel.json),
 * and its alignment on that audio's time.
 *
 * Everything a video is planned and drawn from goes by the take as played: where it is cut (src/audio/quiet.ts, on
 * these samples), the timeline and the step of every cue, word and caption (src/tts/take.ts, from this alignment),
 * the voice track, and the pauses the captions wait for (read from that track). So the tempo is applied here, once,
 * and nothing after this has to know of it: the audio is stretched, pitch kept (src/audio/stretch.ts), and every time
 * of the alignment, each character's start and end, is divided by the tempo. A voice played as recorded is left as it
 * is: the same decoded samples and the very alignment the take has.
 *
 * Nothing here records a take or reaches the voice service: it reads the take's files and runs FFmpeg. The lesson
 * (src/pipeline/lesson.ts), which must never be able to record one, plays its chapters' takes through it too.
 */
import {decodeTake} from '../audio/assemble';
import {stretchTake} from '../audio/stretch';
import {PATHS} from '../pipeline/paths';
import type {Alignment, TtsTake} from './cache';

export type PlayedTake = {
  /** Mono 48 kHz samples of the take at the voice's tempo: its recorded length divided by the tempo, to the sample. */
  samples: Float32Array;
  /** The take's alignment on the time of `samples`: every start and end of the recorded one divided by the tempo. */
  alignment: Alignment;
  /** The tempo it is played at: 1 for as recorded. */
  tempo: number;
};

/** A take's alignment at a tempo: each character's start and end divided by it. The alignment itself at a tempo of 1. */
export function playedAlignment(alignment: Alignment, tempo: number): Alignment {
  if (tempo === 1) return alignment;
  return {characters: alignment.characters, starts: alignment.starts.map((start) => start / tempo), ends: alignment.ends.map((end) => end / tempo)};
}

/**
 * A recorded take as a video plays it at `tempo`. The stretched audio is kept in .cache/tempo (`cacheDir`), so a take
 * is stretched to a tempo once; at a tempo of 1 nothing is stretched, read or written beside the take.
 */
export async function playTake(take: Pick<TtsTake, 'audioFile' | 'alignment'>, tempo: number, cacheDir: string = PATHS.tempoCache): Promise<PlayedTake> {
  const recorded = await decodeTake(take.audioFile);
  return {samples: await stretchTake(take.audioFile, recorded, tempo, cacheDir), alignment: playedAlignment(take.alignment, tempo), tempo};
}
