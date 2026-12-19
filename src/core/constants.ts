/**
 * The fixed shape of every Short. These numbers are the contract between the
 * storyboard resolver, the renderer, the audio assembler and the final verifier.
 */
export const FPS = 30;
export const WIDTH = 1080;
export const HEIGHT = 1920;

/** Every video is exactly this long. */
export const DURATION_SECONDS = 59;
export const TOTAL_FRAMES = FPS * DURATION_SECONDS; // 1770

/** Audio is assembled sample-exactly at this rate. */
export const SAMPLE_RATE = 48_000;
export const TOTAL_SAMPLES = SAMPLE_RATE * DURATION_SECONDS; // 2_832_000

/** Silence before the first spoken word. */
export const VOICE_LEAD_IN_S = 0.3;
/** Minimum time left after the last spoken word (the end card holds here). */
export const MIN_TAIL_S = 1.5;
/** Longest narration that fits without touching the tempo. */
export const MAX_VOICE_S = DURATION_SECONDS - VOICE_LEAD_IN_S - MIN_TAIL_S; // 57.2

/** Narration shorter than this leaves the video feeling empty; the pipeline warns. */
export const MIN_VOICE_S = 46;
/** What script length budgets aim for. */
export const IDEAL_VOICE_S = 54;

/** Largest speed-up applied to a take that runs long, before asking for a shorter script. */
export const MAX_TEMPO = 1.07;

/** Extra pause that may be inserted between two scenes when a take runs short. */
export const MAX_SCENE_GAP_S = 0.6;

/**
 * A scene's picture replaces the previous one up to this long before its first
 * word, so the new diagram builds itself in the pause and is there when the
 * voice starts to describe it.
 */
export const SCENE_PRE_ROLL_S = 0.6;
/** The previous scene stays at least this long after its last word, so it is not cut off mid-thought. */
export const SCENE_HOLD_S = 0.25;
/** Whatever the pause, a scene is on screen at least this long before its first word. */
export const MIN_SCENE_PRE_ROLL_S = 0.1;

export const framesFromSeconds = (seconds: number): number => Math.round(seconds * FPS);
export const secondsFromFrames = (frames: number): number => frames / FPS;
