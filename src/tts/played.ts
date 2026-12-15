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
 * A 3-minute Short may play its ending, the next scene and the outro, at a tempo of its own (`endingTempo` in
 * config/channel.json): the owner's English voice teaches a little faster than it was recorded and ends as it was
 * recorded, slow and curious (15 December 2026). The take is then played in two pieces (`playNarration`): it is cut in
 * the pause before the next scene's first spoken character, which its alignment places, at the middle of the longest
 * quiet stretch the audio has there; the piece before is stretched at the voice's tempo and the piece after at the
 * ending's, and they are joined where both are silent, faded over a few milliseconds. Every time of the alignment is
 * mapped the same way, piece by piece (`playedAlignment`), so that the cuts of the timeline, every cue, word and
 * caption, the quiet stretches the captions wait for and the places a lesson splices are all on the take as played,
 * as they are for a take played at one tempo.
 *
 * Nothing here records a take or reaches the voice service: it reads the take's files and runs FFmpeg. The lesson
 * (src/pipeline/lesson.ts), which must never be able to record one, plays its chapters' takes through it too.
 */
import {decodeTake} from '../audio/assemble';
import {quietRuns} from '../audio/quiet';
import {stretchTake, stretchTakePieces, stretchedLength, type TempoPiece} from '../audio/stretch';
import {SAMPLE_RATE} from '../core/constants';
import {PATHS} from '../pipeline/paths';
import type {Alignment, TtsTake} from './cache';
import {alignmentLookup, speechOf, type NarrationScript} from './take';

export type PlayedTake = {
  /** Mono 48 kHz samples of the take as played: its recorded length divided by the tempo, to the sample, piece by piece. */
  samples: Float32Array;
  /** The take's alignment on the time of `samples`: every start and end of the recorded one divided by the tempo of its piece. */
  alignment: Alignment;
  /** The tempo it is played at, up to its ending when that has a tempo of its own: 1 for as recorded. */
  tempo: number;
  /**
   * The ending of a 3-minute Short played at a tempo of its own: that tempo, and where the take was cut for it, in
   * seconds of the take as recorded and as played. Absent when the whole take is played at `tempo`.
   */
  ending?: {tempo: number; cut: {recorded: number; played: number}};
};

/**
 * How a narration's take is played: at its voice's tempo, and for a 3-minute Short whose ending is played at another
 * (`endingTempo` of the narrator), from the scene its ending starts with (`endingFrom` in src/core/timing.ts) at that one.
 */
export type Playing = {tempo: number; ending?: {tempo: number; scene: number}};

/**
 * Where the pieces of a take played at more than one tempo map a time of the take as recorded, in seconds: the start of
 * each piece, as recorded and as played, and its tempo.
 */
type PlayedPiece = {recorded: number; played: number; tempo: number};

/** The pieces of a take as `TempoPiece`s cut it, with where each starts once played: each piece before it at its tempo, to the sample. */
function playedPieces(pieces: readonly TempoPiece[]): PlayedPiece[] {
  let played = 0;
  return pieces.map((piece, index) => {
    const at = {recorded: piece.from / SAMPLE_RATE, played: played / SAMPLE_RATE, tempo: piece.tempo};
    const next = pieces[index + 1];
    if (next !== undefined) played += stretchedLength(next.from - piece.from, piece.tempo);
    return at;
  });
}

/**
 * A take's alignment at a tempo: each character's start and end divided by it. The alignment itself at a tempo of 1.
 * Played in pieces (`TempoPiece`s), each time is mapped by the piece it falls in: from where that piece starts once
 * played, at its tempo.
 */
export function playedAlignment(alignment: Alignment, tempo: number | readonly TempoPiece[]): Alignment {
  if (typeof tempo === 'number' || tempo.length === 1) {
    const whole = typeof tempo === 'number' ? tempo : tempo[0]!.tempo;
    if (whole === 1) return alignment;
    return {characters: alignment.characters, starts: alignment.starts.map((start) => start / whole), ends: alignment.ends.map((end) => end / whole)};
  }
  const pieces = playedPieces(tempo);
  const at = (seconds: number): number => {
    let piece = pieces[0]!;
    for (const candidate of pieces) if (candidate.recorded <= seconds) piece = candidate;
    return piece.played + (seconds - piece.recorded) / piece.tempo;
  };
  return {characters: alignment.characters, starts: alignment.starts.map(at), ends: alignment.ends.map(at)};
}

/**
 * A recorded take as a video plays it at `tempo`. The stretched audio is kept in .cache/tempo (`cacheDir`), so a take
 * is stretched to a tempo once; at a tempo of 1 nothing is stretched, read or written beside the take.
 */
export async function playTake(take: Pick<TtsTake, 'audioFile' | 'alignment'>, tempo: number, cacheDir: string = PATHS.tempoCache): Promise<PlayedTake> {
  const recorded = await decodeTake(take.audioFile);
  return {samples: await stretchTake(take.audioFile, recorded, tempo, cacheDir), alignment: playedAlignment(take.alignment, tempo), tempo};
}

/**
 * Where a take is cut to play its ending at a tempo of its own, in seconds of the take as recorded: in the pause before
 * the first spoken character of the ending's first scene (`scene`), after the last spoken letter of the scene before,
 * as the alignment places them; at the middle of the longest quiet stretch the audio has there, as a cut of the
 * timeline between two scenes is made (`findCuts` in src/audio/quiet.ts), or in the middle of the pause when the audio
 * has none.
 */
export function endingCut(script: NarrationScript, alignment: Alignment, samples: Float32Array, scene: number): number {
  const {startAt, endAt} = alignmentLookup(script, alignment);
  const {segments} = speechOf(script, startAt, endAt);
  const from = segments[scene - 1]!.speechEnd;
  const to = Math.max(from, segments[scene]!.speechStart);
  const longest = quietRuns(samples, from, to).reduce<{start: number; end: number} | null>((best, run) => (!best || run.end - run.start > best.end - best.start ? run : best), null);
  return longest ? (longest.start + longest.end) / 2 : (from + to) / 2;
}

/**
 * A recorded take of a narration as its video plays it (`Playing`): at its voice's tempo throughout, as `playTake`
 * plays it, unless its ending is played at another tempo. Then it is cut in the pause before the ending (`endingCut`)
 * and played in two pieces, each at its tempo, kept in .cache/tempo as one (src/audio/stretch.ts), with its alignment
 * mapped piece by piece. An ending that would start with the first scene, or a cut that would leave a piece empty,
 * leaves the take played at one tempo.
 */
export async function playNarration(take: Pick<TtsTake, 'audioFile' | 'alignment'>, script: NarrationScript, playing: Playing, cacheDir: string = PATHS.tempoCache): Promise<PlayedTake> {
  const {tempo, ending} = playing;
  if (ending === undefined || ending.tempo === tempo || ending.scene < 1 || ending.scene >= script.scenes.length) return playTake(take, tempo, cacheDir);
  const recorded = await decodeTake(take.audioFile);
  const cut = Math.round(endingCut(script, take.alignment, recorded, ending.scene) * SAMPLE_RATE);
  if (cut <= 0 || cut >= recorded.length) return playTake(take, tempo, cacheDir);
  const pieces: TempoPiece[] = [
    {from: 0, tempo},
    {from: cut, tempo: ending.tempo},
  ];
  return {
    samples: await stretchTakePieces(take.audioFile, recorded, pieces, cacheDir),
    alignment: playedAlignment(take.alignment, pieces),
    tempo,
    ending: {tempo: ending.tempo, cut: {recorded: cut / SAMPLE_RATE, played: stretchedLength(cut, tempo) / SAMPLE_RATE}},
  };
}
