/**
 * The formats a video is made in: how large its frame is, and what decides how long it is.
 *
 * `short59` is the first format and the default wherever none is named: 1080x1920 and exactly 59.000 s, whatever
 * its narration. Its numbers are the constants of src/core/constants.ts, as they always were, so everything written
 * for the 59-second Short holds as it is. `short3` is the 3-minute Short: the same frame, and as long as its
 * narration (a lead-in, the take with its natural pauses, a tail), never under 150 s and never over 179.0 s, which
 * keeps it under the 3 minutes up to which YouTube treats a vertical video as a Short.
 *
 * The length of one video is a whole number of frames, worked out in one place (`videoLength`) from where its
 * narration ends. The planner, the audio, the resolver, the renderer and the verifier all take it from there, so
 * they agree to the sample: one frame is exactly 1,600 samples.
 *
 * `lesson` is the long video of a day: widescreen, 1920x1080, a regular YouTube video, the day's 3-minute Shorts played
 * one after another as its chapters, each chapter's board drawn as its Short lays it out, with a short card between two
 * of them (src/core/lesson.ts works out where each goes), and its last 20 seconds held calm for the end screen. It has no
 * storyboard of its own, so it is not among the formats a storyboard is written in (`FORMAT_IDS`), only among the
 * formats a video is made in (`VIDEO_FORMAT_IDS`). It is as long as its chapters and cards, worked out in one place
 * too (`planLesson`), to a whole number of frames, and never longer than its cap. No Node APIs: this is bundled
 * into the browser.
 */
import type {CaptionSetting, CastDesignId, CastSetting} from './brand';
import {DURATION_SECONDS, FPS, HEIGHT, MAX_SCENE_GAP_S, MIN_TAIL_S, SAMPLE_RATE, TOTAL_FRAMES, VOICE_LEAD_IN_S, WIDTH} from './constants';

/** The formats a storyboard is written in: a Short of 59 seconds (version 1) or of three minutes (version 2). */
export const FORMAT_IDS = ['short59', 'short3'] as const;
export type FormatId = (typeof FORMAT_IDS)[number];

/** Every format a video is made in: the two a storyboard is written in, and the lesson made of 3-minute Shorts. */
export const VIDEO_FORMAT_IDS = [...FORMAT_IDS, 'lesson'] as const;
export type VideoFormatId = (typeof VIDEO_FORMAT_IDS)[number];

/** The format of a video that names none: every 59-second Short. */
export const DEFAULT_FORMAT: FormatId = 'short59';

export const isFormatId = (value: string): value is FormatId => (FORMAT_IDS as readonly string[]).includes(value);
export const isVideoFormatId = (value: string): value is VideoFormatId => (VIDEO_FORMAT_IDS as readonly string[]).includes(value);

export type Format = {
  id: VideoFormatId;
  /** What the format is called where its author reads about it. */
  name: string;
  width: number;
  height: number;
  /**
   * What decides the length of a video. "exact": every video is `seconds` long, and time the narration leaves over
   * becomes pauses between scenes and a hold at the end. "fitted": a video is as long as its narration, from
   * `minSeconds` (a shorter narration holds on its last picture until then) to `maxSeconds` (a longer one is sped
   * up a little, or refused).
   */
  length: {kind: 'exact'; seconds: number} | {kind: 'fitted'; minSeconds: number; maxSeconds: number};
  /** Silence before the first spoken word. */
  leadInSeconds: number;
  /** Time after the last spoken word: at least this in an exact format, this in a fitted one. */
  tailSeconds: number;
  /** The longest pause added between two scenes to share out spare time. A fitted format has none to share. */
  maxSceneGapSeconds: number;
  /**
   * Whether a video ends on the channel's end card (`brand.endCard`), drawn from the last spoken word on. A format
   * without one closes on its outro's subscribe animation, which then holds to the last frame of the video.
   */
  endCard: boolean;
  /**
   * The series line of the format, where a design writes one over the title: its own, or null for the channel's
   * (`brand.seriesName`, which names the 59-second series).
   */
  seriesName: string | null;
  /**
   * How long, at most, a video of the format may end in silence, in seconds: the gate holds its sound to reach this
   * close to its end. A format that does not say is held to a share of its length instead (a Short's sound has to
   * reach 40 s of its 59), as every Short always was.
   */
  quietEndSeconds?: number;
  /**
   * Whether a video of the format draws the channel's cast when the channel has one (`brand.cast`): its diagrams are
   * then laid out on a shorter stage, with the cast's lane under the strip. The 59-second Short never draws it, so
   * turning the cast on never changes one of those videos, its props or its checks.
   */
  cast: boolean;
  /**
   * How long the end of a video of the format is kept calm, in seconds, with the right half of its frame clear for the
   * boxes of YouTube's end screen, which a regular video can show over its last 5 to 20 seconds. Only the lesson has one.
   */
  endScreenSeconds?: number;
};

/** The lesson's frame: widescreen, 1920x1080, a regular YouTube video. */
export const LESSON_WIDTH = 1920;
export const LESSON_HEIGHT = 1080;
/** How long the lesson ends on its outro held calm for YouTube's end screen: its longest, 20 seconds. */
export const LESSON_END_SCREEN_S = 20;

/** The format of a Short: one a storyboard is written in. */
export type ShortFormat = Format & {id: FormatId};

/** Each format by its id. A format looked up by the id of a storyboard's format is that format, typed so. */
export const FORMATS: {readonly [Id in VideoFormatId]: Format & {id: Id}} = {
  short59: {
    id: 'short59',
    name: '59-second Short',
    width: WIDTH,
    height: HEIGHT,
    length: {kind: 'exact', seconds: DURATION_SECONDS},
    leadInSeconds: VOICE_LEAD_IN_S,
    tailSeconds: MIN_TAIL_S,
    maxSceneGapSeconds: MAX_SCENE_GAP_S,
    endCard: true,
    seriesName: null,
    cast: false,
  },
  short3: {
    id: 'short3',
    name: '3-minute Short',
    width: WIDTH,
    height: HEIGHT,
    length: {kind: 'fitted', minSeconds: 150, maxSeconds: 179},
    leadInSeconds: VOICE_LEAD_IN_S,
    tailSeconds: MIN_TAIL_S,
    maxSceneGapSeconds: 0,
    endCard: false,
    seriesName: 'SYSTEM DESIGN',
    cast: true,
  },
  lesson: {
    id: 'lesson',
    name: 'lesson',
    // Widescreen: a regular YouTube video, watched on computers and TVs as much as on phones. Each chapter's board is
    // its 3-minute Short's, drawn on the left of the frame, with Dr. Punch on the right (src/video/Lesson.tsx).
    width: LESSON_WIDTH,
    height: LESSON_HEIGHT,
    // At least a minute, which any chapter alone is; at most fifteen, three 3-minute Shorts with room to spare.
    length: {kind: 'fitted', minSeconds: 60, maxSeconds: 900},
    // A chapter is laid out as its Short is: the same lead-in before its first word, the same tail after its last.
    leadInSeconds: VOICE_LEAD_IN_S,
    tailSeconds: MIN_TAIL_S,
    maxSceneGapSeconds: 0,
    endCard: false,
    seriesName: null,
    // The lesson ends on its outro's picture held calm for YouTube's end screen (`endScreenSeconds`), which starts half a
    // second after the last word (src/core/lesson.ts, `endScreenFrom`): the voice stops that long before the end and
    // half a second more, never longer, so the gate allows 21 s. The bed plays to the last frame whatever the voice does.
    quietEndSeconds: LESSON_END_SCREEN_S + 1,
    endScreenSeconds: LESSON_END_SCREEN_S,
    // Its chapters are 3-minute Shorts, and draw the cast as they do.
    cast: true,
  },
};

/** The format with an id, or the default one for a video that names none. */
export const formatFor = (id: VideoFormatId | undefined): Format => FORMATS[id ?? DEFAULT_FORMAT];

/**
 * Whether a video of `format` (the 59-second Short when none is named) draws the channel's cast: the channel has one
 * (`brand.cast`) and the format draws it (`Format.cast`).
 */
export const drawsCast = (brand: {cast?: CastSetting}, format: VideoFormatId | undefined): boolean => brand.cast !== undefined && formatFor(format).cast;

/**
 * Whether a video of `format` has the narration burned in as captions: the channel burns them in every video
 * (`brand.burnCaptions` true), or only in those that draw its cast ('cast') and this one does (`drawsCast`). What a
 * produce run records as `burnCaptions` in its report, and what upload and the publish job hold a finished video to.
 */
export const burnsCaptions = (brand: {burnCaptions: CaptionSetting; cast?: CastSetting}, format: VideoFormatId | undefined): boolean =>
  brand.burnCaptions === true || (brand.burnCaptions === 'cast' && drawsCast(brand, format));

/**
 * The design a video of `format` draws the channel's cast in, or null when it draws none (`drawsCast`). It is what a
 * produce run records as `cast` in its report, and what upload and the publish job hold a finished video to.
 */
export const castDrawnIn = (brand: {cast?: CastSetting}, format: VideoFormatId | undefined): CastDesignId | null =>
  drawsCast(brand, format) ? brand.cast!.design : null;

/** Audio samples in one frame of video: exactly 1,600, which is why a whole number of frames is sample-exact. */
export const SAMPLES_PER_FRAME = SAMPLE_RATE / FPS;

/** How long a video is: in frames, and the same length in seconds and in audio samples. */
export type VideoLength = {frames: number; seconds: number; samples: number};

/** A length of a whole number of frames, in all three units. */
export const lengthOf = (frames: number): VideoLength => ({frames, seconds: frames / FPS, samples: frames * SAMPLES_PER_FRAME});

/** The longest a video of a format can be. */
export const longestLength = (format: Format): VideoLength =>
  lengthOf(Math.round((format.length.kind === 'exact' ? format.length.seconds : format.length.maxSeconds) * FPS));

/** The shortest a video of a format can be. */
export const shortestLength = (format: Format): VideoLength =>
  lengthOf(Math.round((format.length.kind === 'exact' ? format.length.seconds : format.length.minSeconds) * FPS));

/**
 * The longest stretch of a take, from its first cut to its last, that fits a video of a format without touching
 * the tempo: the longest video less the lead-in and the tail. 57.2 s for the 59-second Short.
 */
export const maxVoiceSeconds = (format: Format): number => longestLength(format).seconds - format.leadInSeconds - format.tailSeconds;

/**
 * How long the video of a format is when the last word of its narration ends at `voiceEndSeconds` on its timeline.
 * An exact format is always its own length. A fitted one ends a tail after the last word, on a whole frame, and is
 * held to its least and its longest length.
 */
export function videoLength(format: Format, voiceEndSeconds: number): VideoLength {
  if (format.length.kind === 'exact') return longestLength(format);
  // A hair under a whole frame is that frame: sums of seconds are not exact.
  const frames = Math.ceil((voiceEndSeconds + format.tailSeconds) * FPS - 1e-6);
  return lengthOf(Math.min(longestLength(format).frames, Math.max(shortestLength(format).frames, frames)));
}

/**
 * What the props of a video say about its shape. A 59-second Short says nothing, so that its props are what they
 * were before there were formats; every other video names its format, its frame and its length in frames.
 */
export type ShapeProps = {format?: VideoFormatId; width?: number; height?: number; durationInFrames?: number};

/** The shape a video is rendered in: what its props say, and for what they leave out, the 59-second Short's. */
export const shapeOf = (props: ShapeProps): {format: VideoFormatId; width: number; height: number; fps: number; durationInFrames: number} => ({
  format: props.format ?? DEFAULT_FORMAT,
  width: props.width ?? WIDTH,
  height: props.height ?? HEIGHT,
  fps: FPS,
  durationInFrames: props.durationInFrames ?? TOTAL_FRAMES,
});
