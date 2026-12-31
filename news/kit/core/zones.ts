/** The phone screen and its zones. One system of px everywhere in the kit: the stage, 1080 x 1920. [x0, y0, x1, y1]. */
export const FPS = 30;
export let W = 1080;
export let H = 1920;
export type Zone = [number, number, number, number];
/** Where the thing the words are about has to be. */
export let SUBJECT: Zone = [56, 550, 1024, 1320];
/** The same while the presenter is in front: above their head. */
export let ABOVE: Zone = [60, 190, 1020, 1005];
export let CAPTION: Zone = [56, 1330, 936, 1490];
/** The caption on the presenter's chest. */
export let CAPTION_PRESENTER: Zone = [56, 1440, 936, 1584];
export let NAME: Zone = [380, 1530, 700, 1576];
export let NAME_PRESENTER: Zone = [380, 1584, 700, 1630];
/** YouTube's own buttons and rows: nothing that matters. */
export let BLOCKED: Zone[] = [
  [0, 1600, 1080, 1920],
  [940, 950, 1080, 1600],
];
/** The presenter's picture (its canvas 1080 wide) on the stage, and the frames they take to come and go. */
export let PRESENTER = {k: 0.75, left: 130, top: 1015, slideIn: 8, slideOut: 6};
/** Captions: usual size, the widest line, and a sentence of one word. */
export let TYPE = {
  size: 78,
  max: 880,
  /** Two short lines are joined up to this width. */ join: 760,
  alone: 120,
  /** Highest with its pill: the lower band, on the presenter's chest, decides. */ high: 138,
};

// ---- the layouts with the presenter beside the layer: "split" (the picture above, they below it) and "alone" (they fill the screen)
export type Style = 'split' | 'alone';
/** Split: where the picture ends, and where its subject and the caption (on the seam) have their place. */
export let SEAM = 1000;
export let ABOVE_SEAM: Zone = [60, 170, 1020, 905];
export let CAPTION_SEAM: Zone = [56, 918, 936, 1062];
export const NAME_SPLIT: Zone = [380, 1746, 700, 1792];
/** Size (stage px per px of their canvas) and the height at which their hair begins. */
export let PLACE: Record<Style, {k: number; head: number}> = {
  split: {k: 0.86, head: 1086},
  alone: {k: 1.12, head: 600},
};
/** From the hair down to the eyes, share of their canvas' height: what stays where it is when the picture jumps nearer. */
export const EYES = 0.227;
/** Alone: the big line stands here, its last row on the lower edge; `then` on the darkened chest. */
export const BIG: Zone = [70, 150, 1010, 552];
/** Line height of the big line, em. */
export const ROW = 1.13;
export const THEN: Zone = [140, 1444, 940, 1576];
/** Where things have their place in a shot: the subject area, above the presenter's head, or above the seam. */
export const placeOf = (x: {moment: string | null; style?: Style}): Zone =>
  x.style === 'split' ? ABOVE_SEAM : x.moment !== null ? ABOVE : SUBJECT;

// ---- the stage is a property of the format: "wide" (a full video, 1920 x 1080) or the upright one above
export type Format = 'tall' | 'wide';
export type Side = 'left' | 'right';
/** Everything above that is `let`, for each format. The upright one is what the Shorts have always had. */
const STAGES = {
  tall: {W, H, SUBJECT, ABOVE, CAPTION, CAPTION_PRESENTER, NAME, NAME_PRESENTER, BLOCKED, PRESENTER, TYPE},
  wide: {
    W: 1920,
    H: 1080,
    SUBJECT: [96, 44, 1824, 896] as Zone,
    ABOVE: [96, 44, 1824, 896] as Zone,
    CAPTION: [260, 938, 1660, 1042] as Zone,
    CAPTION_PRESENTER: [260, 938, 1660, 1042] as Zone,
    // small, bottom left, beside the longest caption; bottom right while the presenter stands left (Overlays.tsx)
    NAME: [48, 1002, 330, 1040] as Zone,
    NAME_PRESENTER: [48, 1002, 330, 1040] as Zone,
    BLOCKED: [] as Zone[],
    PRESENTER: {k: 0.62, left: 1384, top: 390, slideIn: 8, slideOut: 6},
    TYPE: {size: 66, max: 1380, join: 1190, alone: 84, high: 124},
  },
};
/** The upright place of the subject: a wide film reads from it what an upright framing was meant to show. */
export const TALL = STAGES.tall;
/** The wide stage as a whole: also inside a pane, where W is the pane's. */
export const FULL_W = 1920;
export let WIDE = false;
/** Wide: the place that is free beside the presenter, by the side they stand on. */
export const BESIDE: Record<Side, Zone> = {right: [60, 44, 1490, 896], left: [440, 44, 1860, 896]};
/** The last picture: the presenter left, the phone with Subscribe beside them, right of it nothing: there lie YouTube's two videos. */
export const END: Zone = [590, 60, 1050, 920];
export const END_SCREEN: Zone[] = [
  [1180, 100, 1836, 469],
  [1180, 505, 1836, 874],
];
/** What they cover: head and shoulders, stage px, measured on their pictures. */
export const PRESENTER_LEFT: Record<Side, number> = {right: 1384, left: -62};
export const covers = (side: Side): Zone[] => {
  const x = PRESENTER_LEFT[side];
  return [
    [x + 150, 394, x + 410, 700],
    [x + 46, 735, x + 588, 1080],
  ];
};
/** The caption beside the presenter: it stays in the middle of the picture unless it would lie on them (their face goes through its band when they come and go) or on the channel's name. */
export const LINE_BESIDE: Record<Side, [number, number]> = {right: [340, 1440], left: [540, 1640]};
export const LINE_MAX = 1100;
/** A phone that stands whole in its room (look B): where its middle is, alone, beside the presenter (who stands right), and in the last picture. */
export const STAND = {alone: 1262, presenter: 800, end: 805};
const apply = (s: (typeof STAGES)['tall']) =>
  ({W, H, SUBJECT, ABOVE, CAPTION, CAPTION_PRESENTER, NAME, NAME_PRESENTER, BLOCKED, PRESENTER, TYPE} = s);
/** The daily forms (film.json "form"). "split": the presenter below from the first frame to the last. "reel": two layouts take turns, "split" in the presenter's moments, the picture on the whole screen between them. Large captions in the middle, they end left of YouTube's buttons. */
export type Form = 'split' | 'reel';
export let FORM: Form | undefined;
const USUAL = {CAPTION_SEAM, PLACE};
const FORMS = {
  CAPTION_SEAM: [136, 902, 944, 1066] as Zone,
  PLACE: {...PLACE, split: {k: 0.86, head: 1100}},
  TYPE: {size: 98, max: 800, join: 800, alone: 128, high: 152},
};
/** A "reel" while the picture has the whole screen: the caption a little below the middle (looked at with posts, wide and upright videos, maps, photographs at 1214, 1270 and 1330: lower, the pictures over it are larger and whole figures fit; higher, it lies across the middle of what fills the screen; the eye goes 316 px from the seam), the subject over it, the name where it is on the presenter's shirt. */
const LINE = 1300;
const REEL = {
  SUBJECT: [60, 166, 1020, LINE - 96] as Zone,
  CAPTION: [136, LINE - 82, 944, LINE + 82] as Zone,
  NAME: NAME_SPLIT,
};
/** film.json "upper": 60, how every new film begins: while the presenter is there, the story has the upper 60 percent of the screen and they the lower 40. The caption stands on the seam and not on the story's picture (there it would take 8 of the 60 percent away, and nobody would see the 60 to 40); their hair begins right under it, they stand smaller, the chin above YouTube's rows (their picture reaches below the screen from k 0.66 on). Without it: about half and half. */
const SIXTY = {
  SEAM: 1152,
  ABOVE_SEAM: [60, 170, 1020, 1070] as Zone,
  CAPTION_SEAM: [136, 1082, 944, 1246] as Zone,
  PLACE: {...PLACE, split: {k: 0.67, head: 1246}},
};
const HALF = {SEAM, ABOVE_SEAM};
export let UPPER: 60 | undefined;
/** Where the row with label and source begins, in both layouts. */
export const HEAD = 104;
/** Every second moment is this much nearer; all the while the picture comes nearer by `drift`. */
export const JUMP = {near: 1.11, drift: 0.012};
/** Which stage is drawn on or planned for: "wide", anything else is upright. Said at the start of a film (Film.tsx, index.tsx, the wide planner); it goes both ways. */
export const setStage = (format?: string, form?: string, upper?: number): void => {
  WIDE = format === 'wide';
  apply(WIDE ? STAGES.wide : STAGES.tall);
  FORM = (form === 'split' || form === 'reel') && !WIDE ? form : undefined;
  ({CAPTION_SEAM, PLACE} = FORM ? FORMS : USUAL);
  UPPER = upper === 60 && FORM === 'reel' ? 60 : undefined;
  ({SEAM, ABOVE_SEAM} = UPPER ? SIXTY : HALF);
  if (UPPER) ({CAPTION_SEAM, PLACE} = SIXTY);
  if (FORM) TYPE = FORMS.TYPE;
  if (FORM === 'reel') ({SUBJECT, CAPTION, NAME} = REEL);
};
/** Where the subject stands in a pane of width w: clear of the caption, 44 px (a narrow one 30) from the edge. */
export const paneZone = (w: number): Zone => [w > 1000 ? 44 : 30, 44, w - (w > 1000 ? 44 : 30), 896];
/**
 * While a pane is drawn (a crossing: two photographs side by side) W is the pane's width; everything else stays the wide
 * stage. null: the whole stage again. Use <OnPane w={...}> of video/Stage.tsx, which gives it back by itself.
 */
export const paneStage = (w: number | null): void => {
  if (!WIDE) throw new Error('a pane is only cut out of the wide stage: setStage("wide") first');
  W = w ?? FULL_W;
  SUBJECT = ABOVE = w === null ? STAGES.wide.SUBJECT : paneZone(w);
};
