import type {CaptionSetting, CastSetting, TemplateId} from '../core/brand';
import {WIDTH} from '../core/constants';
import {FORMATS, burnsCaptions, drawsCast, type FormatId, type VideoFormatId} from '../core/format';
import type {ColorName, NodeKind} from '../core/storyboard';
import {STEADY_TEMPO, TEMPLATES, type CastLook, type Fills, type Look, type Tempo} from './templates';

/**
 * The look in use. It starts as the default template and is switched, in place,
 * by `applyTemplate` before a video is drawn, so everything that reads `theme`
 * or `COLOR_HEX` while drawing follows the template the channel chose. Read them
 * when drawing, never into a constant at the top of a module: that would keep
 * the default template's value for ever.
 */
export const COLOR_HEX: Record<ColorName, string> = {...TEMPLATES.midnight.colors};

export type Theme = Look & {
  ok: string;
  fail: string;
  fontLatin: string;
  fontMono: string;
  /** How long the movements of the video being drawn take: the look's own for a 3-minute Short, the steady one otherwise. */
  tempo: Tempo;
};

/**
 * The tempo a video of a format is drawn at in a look. A 59-second Short moves the same way in every look, as it
 * always has; a 3-minute Short moves at the tempo its look names, or the same steady way when it names none.
 */
export const tempoOf = (look: Look, format: FormatId | undefined): Tempo => (format === 'short3' ? (look.motion.tempo ?? STEADY_TEMPO) : STEADY_TEMPO);

/** The cast's colours of a look, copied: drawing never changes the template's own. */
const castOf = (cast: CastLook): CastLook => ({
  contact: {...cast.contact},
  fur: {...cast.fur},
  skin: {...cast.skin},
  hand: {...cast.hand},
  eye: {...cast.eye},
  plush: {...cast.plush},
  scope: {...cast.scope},
  light: {...cast.light},
});

/** The fills of a look, copied, as the cast is. */
const fillsOf = (fills: Fills | null): Fills | null =>
  fills ? {...fills, body: {...fills.body}, step: {...fills.step}, group: {...fills.group}} : null;

const themeOf = (look: Look, format?: FormatId): Theme => ({
  ...look,
  colors: {...look.colors},
  cast: castOf(look.cast),
  fills: fillsOf(look.fills),
  card: {...look.card},
  chips: {...look.chips},
  stroke: {...look.stroke},
  motion: {...look.motion},
  ok: look.colors.green,
  fail: look.colors.red,
  fontLatin: '"Anek Latin", sans-serif',
  fontMono: '"JetBrains Mono", monospace',
  tempo: tempoOf(look, format),
});

export const theme: Theme = themeOf(TEMPLATES.midnight);

/**
 * Switch to a template, for a video of a format (a 59-second Short when none is named). Idempotent, and a name that
 * is not a template selects the default one.
 */
export function applyTemplate(id: TemplateId | undefined, format?: FormatId): void {
  const look = (id !== undefined && TEMPLATES[id]) || TEMPLATES.midnight;
  Object.assign(COLOR_HEX, look.colors);
  Object.assign(theme, themeOf(look, format));
}

/**
 * How strong something `dim` of the way dimmed is drawn (0 to 1). Each piece has its own share to lose, `steady`,
 * as it always had; on a board everything that is not being discussed drops to the same level (`BoardMotion.dim`).
 */
export const dimTo = (dim: number, steady: number): number => {
  const level = theme.tempo.board?.dim.level;
  return 1 - (level === undefined ? steady : 1 - level) * dim;
};

/** The fill of a card in the template in use: its panel gradient, a little see-through when cards are drawn as outlines. */
export const cardFill = (): string =>
  theme.card.fill === 'outline'
    ? `linear-gradient(165deg, ${hexToRgba(theme.panelTop, 0.86)} 0%, ${hexToRgba(theme.panel, 0.8)} 100%)`
    : `linear-gradient(165deg, ${theme.panelTop} 0%, ${theme.panel} 100%)`;

/** How strong the border of a card is: its resting strength, rising to full as the card gains `energy` (0 to 1). */
export const borderStrength = (energy: number): number => theme.card.rest + (1 - theme.card.rest) * energy;

/** The colour that leads in the video: the template's own, or else the channel's. */
export const accentColor = (brandAccent: ColorName): string => COLOR_HEX[theme.accent ?? brandAccent];

/** The colour of a drop shadow in the template in use, `alpha` being its strength on a dark background. */
export const shadowColor = (alpha: number): string => `rgba(${theme.shadowRgb}, ${Number((alpha * theme.shadow).toFixed(3))})`;

/** Default colour of each kind of box. */
export const KIND_COLOR: Record<NodeKind, ColorName> = {
  user: 'blue',
  client: 'blue',
  mobile: 'blue',
  server: 'cyan',
  service: 'cyan',
  worker: 'cyan',
  database: 'violet',
  storage: 'violet',
  cache: 'amber',
  queue: 'pink',
  broker: 'pink',
  loadbalancer: 'green',
  gateway: 'green',
  cdn: 'green',
  dns: 'green',
  cloud: 'blue',
  lock: 'red',
  clock: 'slate',
  llm: 'violet',
  agent: 'pink',
  mcp: 'cyan',
  tool: 'amber',
  file: 'slate',
  key: 'amber',
  tower: 'green',
  router: 'green',
  // Where the AI lives: the model's violet. Teal stays MCP's.
  datacenter: 'violet',
  gpu: 'violet',
  cpu: 'blue',
  stopwatch: 'slate',
  box: 'slate',
};

export type Rect = {x: number; y: number; width: number; height: number};

/**
 * Layout of the 1080x1920 frame.
 *
 * The Shorts player draws its own UI over the video: back/search icons at the
 * top, the like/comment/share column down the right edge of the lower half, and
 * the channel name and title across the bottom. YouTube publishes no pixel spec
 * for it, so these zones follow the conservative end of what is measured in
 * practice. Nothing that matters is drawn outside `SAFE`.
 *
 * One exception: a video that draws the cast (a 3-minute Short) lays its board out inside `SAFE` and every check is
 * made there, but draws it scaled by about 1.144 (`CAST_BOARD`), so on its frame the board runs from x 37 to 1043 and
 * down to `SHORTS_CAPTION_LINE` (1650). There the captions and the doctor's lane go below `SAFE.bottom`, into the band
 * the player leaves free above its title; the words of the captions, the lane's subscribe button and the doctor's face
 * stay left of `SAFE.right` (`CAST_SAFE_RIGHT`); and the right edge of the stage's lower boxes, the strip and the
 * doctor's coat can reach past it, near the top of the button column. tests/cast/castBoard.test.ts pins how far.
 * Once the header's title has left such a video (after its hook), the board is drawn a little larger and higher
 * still (`CAST_BOARD_OPEN`), with every one of those lines kept (tests/cast/headerExit.test.ts).
 */
export const SAFE = {top: 150, bottom: 1490, left: 48, right: 936};

/** Header block: series label, title, progress line. Sits above the button column, so it may use the full width. */
export const HEADER: Rect = {x: 56, y: 150, width: WIDTH - 112, height: 190};

/** Where scenes draw their diagram. Narrower than the frame on the right to stay clear of the button column. */
export const STAGE: Rect = {x: 56, y: 380, width: 880, height: 990};

/** Gap between the bottom of the stage and the centre line of the callout strip. */
const CALLOUT_OFFSET = 62;

/**
 * Centre of the strip under the stage where short callouts, the opening hook and
 * the end card appear. Keeping them in one fixed place means they can never land
 * on top of a box.
 */
export const calloutCentre = (stage: Rect): {x: number; y: number} => ({
  x: stage.x + stage.width / 2,
  y: stage.y + stage.height + CALLOUT_OFFSET,
});

/** Where burned-in captions go when they are enabled; the stage shrinks to make room above the callout strip. */
export const STAGE_WITH_CAPTIONS: Rect = {...STAGE, height: 800};
export const CAPTIONS: Rect = {x: 76, y: STAGE.y + 800 + 124, width: 840, height: 150};


/**
 * The line at the bottom of the frame where a design writes the channel's second mark (`brand.footer`): under the
 * strip of the hook, the notes and the end card (whose notes reach 60 px below its centre line, `calloutCentre`),
 * under the burned-in captions, above the bottom 12 percent of the frame that the Shorts player covers with the
 * channel name and the title, and as far right as `SAFE.right`, clear of the button column. It lies a little below
 * `SAFE.bottom`, where a long title of the player's can reach on some phones: it is a quiet mark, never content.
 * In a video that draws the cast the board is drawn scaled (`CAST_BOARD`) and its lane covers this line: a channel
 * with a footer would need it moved below `SHORTS_CAPTION_LINE` there (no channel draws one today, `brand.footer` null).
 */
export const FOOTER: Rect = {x: STAGE.x, y: 1502, width: SAFE.right - STAGE.x, height: 50};

/**
 * How far the strip under the stage reaches either side of its centre line (`calloutCentre`): the hook, the notes and
 * the small subscribe animation drawn in it stay inside a band 120 px high.
 */
export const STRIP_REACH = 60;

/**
 * The stage of a video that draws the channel's cast: as wide as the full one and 656 px tall (y 380 to 1036). A
 * picture of three rows keeps the size of its labels down to about this height and loses it quickly below, so this
 * is the most the stage can give the cast's lane. A picture of four rows does not keep its size on any stage that
 * leaves a lane worth having: with the cast, a picture has at most three rows (the lint says so).
 */
export const STAGE_WITH_CAST: Rect = {...STAGE, height: 656};

/**
 * Where the cast is drawn in a video that draws it: the band just under the strip of `STAGE_WITH_CAST`, as wide as
 * the stage, down to `SAFE.bottom`. 880 x 330 at (56, 1160). Nothing laid out on the stage reaches it: the strip,
 * 120 px with a pixel either side, lies between them.
 */
export const CAST_LANE: Rect = {
  x: STAGE.x,
  y: STAGE.y + STAGE_WITH_CAST.height + CALLOUT_OFFSET + STRIP_REACH + 2,
  width: STAGE.width,
  height: SAFE.bottom - (STAGE.y + STAGE_WITH_CAST.height + CALLOUT_OFFSET + STRIP_REACH + 2),
};

/** The line the cast stands and sits on: its feet and the plush's seat rest here, and only a shadow reaches below. */
export const CAST_FLOOR = SAFE.bottom - 10;

/**
 * The line burned-in captions end on in a video that draws the cast, in px of the 1080x1920 frame as it is shown:
 * 1650, 270 px (14 percent of the frame) above its bottom edge.
 *
 * The Shorts player writes the channel's name, the title and the sound over the bottom of the frame. Its block of
 * text takes the bottom 12 percent (y 1690 and below, the line `FOOTER` is kept above); its dark gradient starts a
 * little above the text, so the words end 40 px above that, on the board's own white. `SAFE.bottom` (1490) is the
 * conservative line a long title of the player's can reach on some phones when it is expanded: nothing laid out on
 * the stage goes below it. Captions do, and so does the doctor's lane: they are what is said and who says it, read
 * at a glance and gone a second later, and the band under 1490 was empty on every phone. A title the viewer opens
 * covers them, as it covers the picture. Never lower than this: the player's own text would sit on the words.
 */
export const SHORTS_CAPTION_LINE = 1650;

/**
 * How the board of a video that draws the cast (its stage, the strip under it and the cast's lane with the band of
 * captions at its bottom, all laid out in the board's own px exactly as before) is drawn on the frame: scaled by
 * `scale` about `origin` (the middle of the top of the stage), which lands on `at` (the middle of the frame, at the
 * same height). So every check of a storyboard's layout, made on `STAGE_WITH_CAST`, holds as it is, and the diagram,
 * the doctor and the captions are drawn larger into the band the player leaves free under `SAFE.bottom`.
 *
 * The scale is what puts the bottom of the band of captions (`SAFE.bottom` on the board) on `SHORTS_CAPTION_LINE`:
 * (1650 - 380) / (1490 - 380), about 1.144, so everything on the board is 14.4 percent larger across and 31 percent
 * larger in area. The board then runs from x 37 to 1043: the stage's top stays under the header (y 380), its bottom
 * comes to y 1130, the lane is y 1272 to 1650. Wider than `SAFE.left`..`SAFE.right`: the player's button column
 * covers the right edge from about y 1100 down, so what goes there is kept clear of it on the board itself: the words
 * of the captions end at `SAFE.right` (`CAST_CAPTIONS`), the lane's subscribe button stands left of it
 * (`CAST_SAFE_RIGHT`), and the doctor's face never goes past it (tests/cast/castBoard.test.ts). The right edge of the
 * stage's lower boxes, the strip and his coat can reach past it; the test pins how far.
 */
export const CAST_BOARD: {scale: number; origin: {x: number; y: number}; at: {x: number; y: number}} = {
  scale: (SHORTS_CAPTION_LINE - STAGE.y) / (SAFE.bottom - STAGE.y),
  origin: {x: STAGE.x + STAGE.width / 2, y: STAGE.y},
  at: {x: WIDTH / 2, y: STAGE.y},
};

/** Where a rectangle of the board of a video that draws the cast is on its frame (`CAST_BOARD`). */
export const onScreen = (rect: Rect, board: typeof CAST_BOARD = CAST_BOARD): Rect => ({
  x: board.at.x + (rect.x - board.origin.x) * board.scale,
  y: board.at.y + (rect.y - board.origin.y) * board.scale,
  width: rect.width * board.scale,
  height: rect.height * board.scale,
});

/** The x on the board of a video that draws the cast that is drawn at `x` of its frame. */
const boardX = (x: number): number => CAST_BOARD.origin.x + (x - CAST_BOARD.at.x) / CAST_BOARD.scale;

/**
 * Where the channel's mark is written once the title of a video that draws the cast has left the header
 * (chrome/headerExit.ts): right-aligned in this row at the top of the header, the row the title had. A design writes
 * it there, its middle on the middle of the row.
 */
export const HEADER_MARK_ROW: Rect = {x: HEADER.x, y: HEADER.y, width: HEADER.width, height: 40};

/** The least room the board keeps from the frame's edges, either side, once it has grown. */
export const BOARD_MARGIN = 32;

/**
 * The room the board of a video that draws the cast has once the title has left: from just under the mark's row
 * (`HEADER_MARK_ROW`) down to `SHORTS_CAPTION_LINE`, y 202 to 1650.
 */
export const BOARD_OPEN_ROOM = {top: HEADER_MARK_ROW.y + HEADER_MARK_ROW.height + 12, bottom: SHORTS_CAPTION_LINE};

/**
 * How the board of a video that draws the cast is drawn once its title has left the header (`CAST_BOARD` is how it
 * is drawn until then), worked out, not chosen. It grows as far as the first of these allows:
 *
 * - its height, from the top of the stage to the bottom of the band of captions, fits `BOARD_OPEN_ROOM`: 1448 / 1110,
 *   about 1.304;
 * - its width keeps `BOARD_MARGIN` from both edges of the frame: 1016 / 880, about 1.155;
 * - the x the cast's lane keeps to (`CAST_SAFE_RIGHT`, 842: the right edge of the words of the captions, the lane's
 *   subscribe button, the doctor's face) still lands on `SAFE.right` or left of it, with the board's left edge
 *   `BOARD_MARGIN` from the frame's: (936 - 32) / (842 - 56), about 1.1501.
 *
 * The last binds, so the board is drawn 1.1501 times its size (`CAST_BOARD` is 1.1441: the width of the frame and the
 * player's button column leave it no more), as far right as those keep it and centred in the room up and down: the
 * stage's top at y 288, the bottom of the band of captions at y 1564, 86 px above `SHORTS_CAPTION_LINE`. Each check
 * of `CAST_BOARD` holds of it (tests/cast/headerExit.test.ts).
 */
export const CAST_BOARD_OPEN: typeof CAST_BOARD = (() => {
  const origin = CAST_BOARD.origin;
  const tall = SAFE.bottom - STAGE.y;
  // `CAST_SAFE_RIGHT`, worked out here as it is below.
  const lane = Math.floor(boardX(SAFE.right)) - STAGE.x;
  const scale =
    Math.floor(
      Math.min(
        (BOARD_OPEN_ROOM.bottom - BOARD_OPEN_ROOM.top) / tall,
        (WIDTH - 2 * BOARD_MARGIN) / STAGE.width,
        (SAFE.right - BOARD_MARGIN) / lane,
      ) * 1e4,
    ) / 1e4;
  // As far right as centred across the frame, but no further than puts the lane's line on `SAFE.right`.
  const left = Math.min(WIDTH / 2 - (STAGE.width / 2) * scale, Math.floor((SAFE.right - lane * scale) * 100) / 100);
  const top = Math.round((BOARD_OPEN_ROOM.top + (BOARD_OPEN_ROOM.bottom - BOARD_OPEN_ROOM.top - tall * scale) / 2) * 100) / 100;
  return {scale, origin, at: {x: left + (origin.x - STAGE.x) * scale, y: top}};
})();

/**
 * Burned-in captions in a video that draws the cast: a slim band at the bottom of the cast's lane, 880 x 80 at
 * (56, 1410) on the board, down to `SAFE.bottom` (on the frame, 1007 x 92 down to `SHORTS_CAPTION_LINE`), one line of
 * large words written straight on the board, with no box or band drawn under them. The doctor stands behind it, as
 * behind a counter: with the band he is drawn `CAST_BAND_SHRINK` of his size and stands that much higher (his head
 * where it is without the band) and `CAST_BAND_LIFT` higher still, so that it covers only his coat below the top of
 * his name badge, never his collar, his tie, his stethoscope's tubes or his face (tests/cast/castCaptions.test.ts);
 * the cast's layer fades him out down the band (cast/CastLayer.tsx), so the words are written on the board, not on
 * his coat, and the cut of his picture never shows. The plush and the lane's subscribe button stand on the band
 * (`CAST_SHELF`), so the band never covers them. The words go in `CAST_CAPTIONS`, inside it.
 */
export const CAST_BAND_HEIGHT = 80;
export const CAST_CAPTION_BAND: Rect = {x: STAGE.x, y: SAFE.bottom - CAST_BAND_HEIGHT, width: STAGE.width, height: CAST_BAND_HEIGHT};
/**
 * Where the words of a caption page go inside `CAST_CAPTION_BAND`: 766 x 72 on the board, one line up to the size
 * Telugu's tall line fits. Its right edge is the x of the board drawn at `SAFE.right` (842), so that no word goes
 * under the player's button column; on the frame it is 876 x 82, from x 60 to 936.
 */
export const CAST_CAPTIONS: Rect = {
  x: CAST_CAPTION_BAND.x + 20,
  y: CAST_CAPTION_BAND.y + 4,
  width: Math.floor(boardX(SAFE.right)) - (CAST_CAPTION_BAND.x + 20),
  height: CAST_CAPTION_BAND.height - 8,
};
/**
 * The same words' box on a board drawn as it is laid out, not scaled (a lesson's board): 840 x 72, the band less 20 px
 * either side. The button column is not over it there, so the words may use the band's width.
 */
export const CAST_CAPTIONS_UNSCALED: Rect = {...CAST_CAPTIONS, width: CAST_CAPTION_BAND.width - 40};
/**
 * The x of a board drawn scaled (`CAST_BOARD`) that lands on `SAFE.right` of the frame: 842. In the cast's lane, which
 * runs under the player's button column once scaled, nothing that matters reaches past it: the words of the captions
 * (`CAST_CAPTIONS`), the lane's subscribe button with its bell (cast/acting.ts) and the doctor's face.
 */
export const CAST_SAFE_RIGHT = Math.floor(boardX(SAFE.right));
/**
 * How large the doctor is drawn when he stands behind the band, as a share of his size without it: a little smaller
 * (never by more than a tenth), and raised so his head stays where it is, so more of his coat shows above the band.
 */
export const CAST_BAND_SHRINK = 0.9;
/**
 * How much higher than that he stands behind the band, in px: enough that the top of his name badge clears it however
 * he leans. The cast engine keeps every figure under the ceiling (the strip) all the same.
 */
export const CAST_BAND_LIFT = 10;
/**
 * How far down the band of captions the cast fades out, in px of the board: from the band's top edge, where it is
 * whole, to this far below it, where nothing of it shows. The words are written on the board, not on his coat.
 */
export const CAST_BAND_FADE = 30;
/** How far above the band the plush sits and the lane's subscribe button stands: a hair, so it reads as standing on it. */
export const CAST_SHELF_GAP = 2;
/** The line the plush sits on and the lane's button stands on when the band is drawn: just above it. */
export const CAST_SHELF = CAST_CAPTION_BAND.y - CAST_SHELF_GAP;

/**
 * The stage a video of a format draws its diagrams on, for a channel's brand: shorter when the video draws the cast
 * (`drawsCast`), and shorter when it burns captions in without the cast (with the cast they go in the cast's lane,
 * `CAST_CAPTION_BAND`, and the stage is the cast's, `STAGE_WITH_CAST`, either way). The
 * renderer and every check of a storyboard's layout take it from here, so that what is checked is what is drawn.
 * Every caller names the format (`undefined` is the 59-second Short), so that none can check one stage and draw
 * another by forgetting it.
 */
export const stageFor = (brand: {burnCaptions: CaptionSetting; cast?: CastSetting}, format: VideoFormatId | undefined): Rect =>
  drawsCast(brand, format) ? STAGE_WITH_CAST : burnsCaptions(brand, format) ? STAGE_WITH_CAPTIONS : STAGE;

/** Where the cast is drawn in a video of a format, for a channel's brand, or null when that video draws none. */
export const castLaneFor = (brand: {cast?: CastSetting}, format: VideoFormatId | undefined): Rect | null => (drawsCast(brand, format) ? CAST_LANE : null);

/**
 * How the board of a video of a format is drawn on its frame, for a channel's brand: scaled (`CAST_BOARD`) when it
 * draws the cast, and null, as it is laid out, otherwise.
 */
export const castBoardFor = (brand: {cast?: CastSetting}, format: VideoFormatId | undefined): typeof CAST_BOARD | null => (drawsCast(brand, format) ? CAST_BOARD : null);

/**
 * Where a video of a format writes its burned-in captions, for a channel's brand, or null when it burns none, in px
 * of its board: `box` is where the words go, `backing` the band they are written in that the cast stands behind
 * (null: no cast). With the cast, in the band at the bottom of its lane (`CAST_CAPTION_BAND`), which a design may
 * lay a backing on (the first design does) or leave bare (the sketch design writes the words straight on the board);
 * without it, in the strip under the shortened stage (`CAPTIONS`).
 */
export const captionsFor = (
  brand: {burnCaptions: CaptionSetting; cast?: CastSetting},
  format: VideoFormatId | undefined,
  /** Whether the board is drawn scaled on its frame (`CAST_BOARD`, a Short's), or as it is laid out (a lesson's). */
  scaled = true,
): {box: Rect; backing: Rect | null} | null =>
  !burnsCaptions(brand, format)
    ? null
    : drawsCast(brand, format)
      ? {box: scaled ? CAST_CAPTIONS : CAST_CAPTIONS_UNSCALED, backing: CAST_CAPTION_BAND}
      : {box: CAPTIONS, backing: null};

/** The band of burned-in captions the cast stands behind in a video of a format, or null when it has none. */
export const castCaptionBandFor = (brand: {burnCaptions: CaptionSetting; cast?: CastSetting}, format: VideoFormatId | undefined): Rect | null =>
  captionsFor(brand, format)?.backing ?? null;

/**
 * Layout of the 1920x1080 frame of a lesson.
 *
 * On the left, the board: everything a Short draws on its stage and in the strip under it, taken as one piece
 * (`LESSON_BOARD_SOURCE`, in px of the Short's frame) and scaled down to the largest size that fits the height of the
 * frame with even margins, so that every layout check made of a Short holds in its lesson as it is, and nothing is
 * laid out twice. On the right, the rail: the lesson's title, its chapters and the part being taught (`RAIL`).
 */
export const LESSON_MARGIN = 60;

/** What of a Short's frame its board is: the stage, and the strip under it down to where what is drawn there reaches. */
export const LESSON_BOARD_SOURCE: Rect = {x: STAGE.x, y: STAGE.y, width: STAGE.width, height: STAGE.y + STAGE.height + CALLOUT_OFFSET + STRIP_REACH - STAGE.y};

/** How much smaller the board is drawn in a lesson than on a Short: about 0.86. */
export const LESSON_BOARD_SCALE = (FORMATS.lesson.height - 2 * LESSON_MARGIN) / LESSON_BOARD_SOURCE.height;

/** Where the board is in the frame of a lesson, in its px. */
export const LESSON_BOARD: Rect = {
  x: LESSON_MARGIN,
  y: LESSON_MARGIN,
  width: LESSON_BOARD_SOURCE.width * LESSON_BOARD_SCALE,
  height: LESSON_BOARD_SOURCE.height * LESSON_BOARD_SCALE,
};

/** The rail at the right of a lesson's frame, as wide as this, with the frame's margin round it. */
export const RAIL_WIDTH = 900;
export const RAIL: Rect = {x: FORMATS.lesson.width - LESSON_MARGIN - RAIL_WIDTH, y: LESSON_MARGIN, width: RAIL_WIDTH, height: FORMATS.lesson.height - 2 * LESSON_MARGIN};

/** Type sizes that stay readable on a phone. Nothing on a diagram goes below `small`. */
export const TYPE = {label: 42, callout: 44, technical: 30, small: 26} as const;

export const hexToRgba = (hex: string, alpha: number): string => {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

export const colorOf = (color: ColorName | undefined, kind: NodeKind): string =>
  COLOR_HEX[color ?? KIND_COLOR[kind]];
