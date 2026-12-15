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
 * the pause before the next scene, where the take is silent by the rule a lesson splices by (nothing over -50 dBFS
 * within 20 ms either side, `silentStretches` in src/audio/quiet.ts), at the middle of the longest such stretch; the
 * piece before is stretched at the voice's tempo and the piece after at the ending's, and they are joined there, each
 * faded over a few milliseconds, and held to the same rule once played. A take with no such place there is played at
 * the voice's tempo throughout, and says why (`warning`). Every time of the alignment is mapped the same way, piece by
 * piece (`playedAlignment`), so that the cuts of the timeline, every cue, word and caption, the quiet stretches the
 * captions wait for and the places a lesson splices are all on the take as played, as they are for a take played at
 * one tempo.
 *
 * Nothing here records a take or reaches the voice service: it reads the take's files and runs FFmpeg. The lesson
 * (src/pipeline/lesson.ts), which must never be able to record one, plays its chapters' takes through it too.
 */
import {decodeTake} from '../audio/assemble';
import {SPLICE_QUIET_DB, SPLICE_REACH_S, peakAround, silentStretches} from '../audio/quiet';
import {stretchTake, stretchTakePieces, stretchedLength, type TempoPiece} from '../audio/stretch';
import {SAMPLE_RATE} from '../core/constants';
import {splitWords} from '../core/narration';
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
  /**
   * Why a take whose ending was to be played at a tempo of its own is played at `tempo` throughout: it is not silent
   * where the two tempos would meet. Absent otherwise.
   */
  warning?: string;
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
  return playWhole(take, await decodeTake(take.audioFile), tempo, cacheDir);
}

/** `playTake` of a take already decoded (`recorded`). */
async function playWhole(take: Pick<TtsTake, 'audioFile' | 'alignment'>, recorded: Float32Array, tempo: number, cacheDir: string): Promise<PlayedTake> {
  return {samples: await stretchTake(take.audioFile, recorded, tempo, cacheDir), alignment: playedAlignment(take.alignment, tempo), tempo};
}

/**
 * How far before the end of the last letter of the scene before the ending, as the take's alignment places it, the
 * pause after that scene is looked for, at the least. ElevenLabs' alignment lags the voice at a pause: it can put the
 * last word of a scene after it was said, over the pause that follows, and the next scene's first word a little after
 * it starts. In video 3's take of 14 December, "message." is aligned from 145.64 to 146.12 s and "Order" from
 * 146.16 s, but the voice is silent from 145.71 to 146.06 s and says "Order" from 146.07 s. Of the 168 breaks
 * between scenes in the 24 takes recorded by 15 December, 9 have no silence at all between the last letter and the
 * next first character as aligned, and every one is silent somewhere between 0.6 s before that last letter's end and
 * that first character.
 */
const PAUSE_SEARCH_S = 0.6;

/**
 * Where a take is cut to play its ending at a tempo of its own, in seconds of the take as recorded, to the sample: in
 * the pause before the ending's first scene (`scene`), at the middle of the longest stretch at which the take is
 * silent by the rule a lesson splices by (`silentStretches` in src/audio/quiet.ts), between the start of the last word
 * of the scene before and the first spoken character of the ending, as the alignment places them; only when there is
 * no such place there, from `PAUSE_SEARCH_S` before the end of that last letter instead, when that is earlier. Null
 * when the take has no such place in either: a cut anywhere in it would cut a sound short.
 */
export function endingCut(script: NarrationScript, alignment: Alignment, samples: Float32Array, scene: number): number | null {
  const {startAt, endAt} = alignmentLookup(script, alignment);
  const {segments} = speechOf(script, startAt, endAt);
  const before = segments[scene - 1]!;
  const {start, parsed} = script.scenes[scene - 1]!;
  const lastWord = splitWords(parsed.text).at(-1);
  const lastWordStart = lastWord === undefined ? before.speechEnd : startAt(start + parsed.requestAt[lastWord.start]!);
  const next = segments[scene]!.speechStart;
  const cutIn = (from: number): number | null => {
    const longest = silentStretches(samples, from, Math.max(from, next)).reduce<{start: number; end: number} | null>((best, run) => (!best || run.end - run.start > best.end - best.start ? run : best), null);
    if (longest === null) return null;
    const cut = Math.round(((longest.start + longest.end) / 2) * SAMPLE_RATE) / SAMPLE_RATE;
    return peakAround(samples, cut) <= SPLICE_QUIET_DB ? cut : null;
  };
  // After the last word starts first, so that a pause before a short last word, longer than the one after it, never
  // puts the last word in the ending; and only then from a little before its end, where the alignment lags the voice.
  const after = Math.max(before.speechStart, lastWordStart);
  const wider = Math.max(before.speechStart, Math.min(lastWordStart, before.speechEnd - PAUSE_SEARCH_S));
  return cutIn(after) ?? (wider < after ? cutIn(wider) : null);
}

/** Why an ending is played at the voice's tempo after all: where the take is not silent. */
const notCut = (tempo: number, endingTempo: number, where: string): string =>
  `The ending is played at the voice's tempo of ${tempo}, not at its own of ${endingTempo}: the take is not silent ${where} ` +
  `(${SPLICE_QUIET_DB} dBFS or quieter within ${SPLICE_REACH_S * 1000} ms either side), so the two tempos cannot be joined there without cutting a sound. ` +
  'Recording the narration again, which costs credits, may give a take that pauses there.';

/**
 * A recorded take of a narration as its video plays it (`Playing`): at its voice's tempo throughout, as `playTake`
 * plays it, unless its ending is played at another tempo. Then it is cut in the pause before the ending (`endingCut`)
 * and played in two pieces, each at its tempo, kept in .cache/tempo as one (src/audio/stretch.ts), with its alignment
 * mapped piece by piece; where the pieces meet, the take as played is held to the same silence as the cut. An ending
 * that would start with the first scene leaves the take played at one tempo; so does a take with no silence to cut it
 * in, or one whose join is not silent once played, and then `warning` says so.
 */
export async function playNarration(take: Pick<TtsTake, 'audioFile' | 'alignment'>, script: NarrationScript, playing: Playing, cacheDir: string = PATHS.tempoCache): Promise<PlayedTake> {
  const {tempo, ending} = playing;
  if (ending === undefined || ending.tempo === tempo || ending.scene < 1 || ending.scene >= script.scenes.length) return playTake(take, tempo, cacheDir);
  const recorded = await decodeTake(take.audioFile);
  const at = endingCut(script, take.alignment, recorded, ending.scene);
  const cut = at === null ? 0 : Math.round(at * SAMPLE_RATE);
  if (cut <= 0 || cut >= recorded.length) {
    return {...(await playWhole(take, recorded, tempo, cacheDir)), warning: notCut(tempo, ending.tempo, `anywhere in the pause before scene ${ending.scene + 1} of ${script.scenes.length}, where the ending starts`)};
  }
  const pieces: TempoPiece[] = [
    {from: 0, tempo},
    {from: cut, tempo: ending.tempo},
  ];
  const samples = await stretchTakePieces(take.audioFile, recorded, pieces, cacheDir);
  const join = stretchedLength(cut, tempo);
  if (peakAround(samples, join / SAMPLE_RATE) > SPLICE_QUIET_DB) {
    return {...(await playWhole(take, recorded, tempo, cacheDir)), warning: notCut(tempo, ending.tempo, `where its two pieces meet once played, at ${(join / SAMPLE_RATE).toFixed(2)} s`)};
  }
  return {
    samples,
    alignment: playedAlignment(take.alignment, pieces),
    tempo,
    ending: {tempo: ending.tempo, cut: {recorded: cut / SAMPLE_RATE, played: join / SAMPLE_RATE}},
  };
}
