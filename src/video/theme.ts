import type {CaptionSetting, TemplateId} from '../core/brand';
import {WIDTH} from '../core/constants';
import {LESSON_HEIGHT, LESSON_WIDTH, burnsCaptions, lowCaptions, type FormatId, type VideoFormatId} from '../core/format';
import type {ColorName, NodeKind} from '../core/storyboard';
import {STEADY_TEMPO, TEMPLATES, type Fills, type Look, type Tempo} from './templates';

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

/** The fills of a look, copied: drawing never changes the template's own. */
const fillsOf = (fills: Fills | null): Fills | null =>
  fills ? {...fills, body: {...fills.body}, step: {...fills.step}, group: {...fills.group}} : null;

const themeOf = (look: Look, format?: FormatId): Theme => ({
  ...look,
  colors: {...look.colors},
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
 * One exception: a video with low captions (a 3-minute Short) lays its board out inside `SAFE` and every check is
 * made there, but draws it scaled by about 1.144 (`GROWN_BOARD`), so on its frame the board runs from x 37 to 1043 and
 * down to `SHORTS_CAPTION_LINE` (1650). There the captions go below `SAFE.bottom`, into the band the player leaves free
 * above its title; their words stay left of `SAFE.right` (`GROWN_SAFE_RIGHT`); and the right edge of the stage's lower
 * boxes and the strip can reach past it, near the top of the button column.
 * Once the header's title has left such a video (after its hook), the board is drawn a little larger and higher
 * still (`GROWN_BOARD_OPEN`), with every one of those lines kept.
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
 * In a video with low captions the board is drawn scaled (`GROWN_BOARD`) and the captions cover this line: a channel
 * with a footer would need it moved below `SHORTS_CAPTION_LINE` there (no channel draws one today, `brand.footer` null).
 */
export const FOOTER: Rect = {x: STAGE.x, y: 1502, width: SAFE.right - STAGE.x, height: 50};

/**
 * How far the strip under the stage reaches either side of its centre line (`calloutCentre`): the hook, the notes and
 * the small subscribe animation drawn in it stay inside a band 120 px high.
 */
export const STRIP_REACH = 60;

/**
 * The stage of a video with low captions (`lowCaptions` in src/core/format.ts): as wide as the full one and 656 px tall
 * (y 380 to 1036). A picture of three rows keeps the size of its labels down to about this height, and a picture of
 * four does not: on this stage a picture has at most three rows (the lint says so).
 */
export const STAGE_LOW_CAPTIONS: Rect = {...STAGE, height: 656};

/**
 * The line low captions end on, in px of the 1080x1920 frame as it is shown:
 * 1650, 270 px (14 percent of the frame) above its bottom edge.
 *
 * The Shorts player writes the channel's name, the title and the sound over the bottom of the frame. Its block of
 * text takes the bottom 12 percent (y 1690 and below, the line `FOOTER` is kept above); its dark gradient starts a
 * little above the text, so the words end 40 px above that, on the board's own white. `SAFE.bottom` (1490) is the
 * conservative line a long title of the player's can reach on some phones when it is expanded: nothing laid out on
 * the stage goes below it. Captions do: they are what is said, read at a glance and gone a second later. A title
 * the viewer opens covers them, as it covers the picture. Never lower than this: the player's own text would sit on the words.
 */
export const SHORTS_CAPTION_LINE = 1650;

/**
 * How the board of a video with low captions (its stage, the strip under it and the line of captions at its foot, all
 * laid out in the board's own px) is drawn on the frame: scaled by
 * `scale` about `origin` (the middle of the top of the stage), which lands on `at` (the middle of the frame, at the
 * same height). So every check of a storyboard's layout, made on `STAGE_LOW_CAPTIONS`, holds as it is, and the diagram
 * and the captions are drawn larger into the band the player leaves free under `SAFE.bottom`.
 *
 * The scale is what puts the bottom of the band of captions (`SAFE.bottom` on the board) on `SHORTS_CAPTION_LINE`:
 * (1650 - 380) / (1490 - 380), about 1.144, so everything on the board is 14.4 percent larger across and 31 percent
 * larger in area. The board then runs from x 37 to 1043: the stage's top stays under the header (y 380), its bottom
 * comes to y 1130, the captions end at y 1650. Wider than `SAFE.left`..`SAFE.right`: the player's button column
 * covers the right edge from about y 1100 down, so the words of the captions, which go there, end
 * at `SAFE.right` (`LOW_CAPTIONS`). The right edge of the stage's lower boxes and the strip can reach past it.
 */
export const GROWN_BOARD: {scale: number; origin: {x: number; y: number}; at: {x: number; y: number}} = {
  scale: (SHORTS_CAPTION_LINE - STAGE.y) / (SAFE.bottom - STAGE.y),
  origin: {x: STAGE.x + STAGE.width / 2, y: STAGE.y},
  at: {x: WIDTH / 2, y: STAGE.y},
};

/** Where a rectangle of the board of a video with low captions is on its frame (`GROWN_BOARD`). */
export const onScreen = (rect: Rect, board: typeof GROWN_BOARD = GROWN_BOARD): Rect => ({
  x: board.at.x + (rect.x - board.origin.x) * board.scale,
  y: board.at.y + (rect.y - board.origin.y) * board.scale,
  width: rect.width * board.scale,
  height: rect.height * board.scale,
});

/** The x on the board of a video with low captions that is drawn at `x` of its frame. */
const boardX = (x: number): number => GROWN_BOARD.origin.x + (x - GROWN_BOARD.at.x) / GROWN_BOARD.scale;

/**
 * Where the channel's mark is written once the title of a video with low captions has left the header
 * (chrome/headerExit.ts): right-aligned in this row at the top of the header, the row the title had. A design writes
 * it there, its middle on the middle of the row.
 */
export const HEADER_MARK_ROW: Rect = {x: HEADER.x, y: HEADER.y, width: HEADER.width, height: 40};

/** The least room the board keeps from the frame's edges, either side, once it has grown. */
export const BOARD_MARGIN = 32;

/**
 * The room the board of a video with low captions has once the title has left: from just under the mark's row
 * (`HEADER_MARK_ROW`) down to `SHORTS_CAPTION_LINE`, y 202 to 1650.
 */
export const BOARD_OPEN_ROOM = {top: HEADER_MARK_ROW.y + HEADER_MARK_ROW.height + 12, bottom: SHORTS_CAPTION_LINE};

/**
 * How the board of a video with low captions is drawn once its title has left the header (`GROWN_BOARD` is how it
 * is drawn until then), worked out, not chosen. It grows as far as the first of these allows:
 *
 * - its height, from the top of the stage to the bottom of the band of captions, fits `BOARD_OPEN_ROOM`: 1448 / 1110,
 *   about 1.304;
 * - its width keeps `BOARD_MARGIN` from both edges of the frame: 1016 / 880, about 1.155;
 * - the right edge of the words of the captions (`GROWN_SAFE_RIGHT`, 842) still lands on `SAFE.right` or left of it, with the board's left edge
 *   `BOARD_MARGIN` from the frame's: (936 - 32) / (842 - 56), about 1.1501.
 *
 * The last binds, so the board is drawn 1.1501 times its size (`GROWN_BOARD` is 1.1441: the width of the frame and the
 * player's button column leave it no more), as far right as those keep it and centred in the room up and down: the
 * stage's top at y 288, the bottom of the band of captions at y 1564, 86 px above `SHORTS_CAPTION_LINE`. Each check
 * of `GROWN_BOARD` holds of it.
 */
export const GROWN_BOARD_OPEN: typeof GROWN_BOARD = (() => {
  const origin = GROWN_BOARD.origin;
  const tall = SAFE.bottom - STAGE.y;
  // `GROWN_SAFE_RIGHT`, worked out here as it is below.
  const words = Math.floor(boardX(SAFE.right)) - STAGE.x;
  const scale =
    Math.floor(
      Math.min(
        (BOARD_OPEN_ROOM.bottom - BOARD_OPEN_ROOM.top) / tall,
        (WIDTH - 2 * BOARD_MARGIN) / STAGE.width,
        (SAFE.right - BOARD_MARGIN) / words,
      ) * 1e4,
    ) / 1e4;
  // As far right as centred across the frame, but no further than puts the captions' right edge on `SAFE.right`.
  const left = Math.min(WIDTH / 2 - (STAGE.width / 2) * scale, Math.floor((SAFE.right - words * scale) * 100) / 100);
  const top = Math.round((BOARD_OPEN_ROOM.top + (BOARD_OPEN_ROOM.bottom - BOARD_OPEN_ROOM.top - tall * scale) / 2) * 100) / 100;
  return {scale, origin, at: {x: left + (origin.x - STAGE.x) * scale, y: top}};
})();

/**
 * Low captions: a slim band at the foot of the board, 880 x 80 at (56, 1410), down to `SAFE.bottom` (on the frame,
 * 1007 x 92 down to `SHORTS_CAPTION_LINE`), one line of large words with no box or band drawn under them. The words go
 * in `LOW_CAPTIONS`, inside it.
 */
export const LOW_CAPTION_HEIGHT = 80;
export const LOW_CAPTION_BAND: Rect = {x: STAGE.x, y: SAFE.bottom - LOW_CAPTION_HEIGHT, width: STAGE.width, height: LOW_CAPTION_HEIGHT};
/**
 * Where the words of a caption page go inside `LOW_CAPTION_BAND`: 766 x 72 on the board, one line up to the size
 * Telugu's tall line fits. Its right edge is the x of the board drawn at `SAFE.right` (842), so that no word goes
 * under the player's button column; on the frame it is 876 x 82, from x 60 to 936.
 */
export const LOW_CAPTIONS: Rect = {
  x: LOW_CAPTION_BAND.x + 20,
  y: LOW_CAPTION_BAND.y + 4,
  width: Math.floor(boardX(SAFE.right)) - (LOW_CAPTION_BAND.x + 20),
  height: LOW_CAPTION_BAND.height - 8,
};
/**
 * The x of a board drawn scaled (`GROWN_BOARD`) that lands on `SAFE.right` of the frame: 842. The words of the captions
 * (`LOW_CAPTIONS`), which run beside the player's button column once scaled, never reach past it.
 */
export const GROWN_SAFE_RIGHT = Math.floor(boardX(SAFE.right));
/** Where the player's button column starts on the frame, about where its first button is. */
const BUTTON_COLUMN_TOP = 1100;
/**
 * The corner of a board drawn scaled (`GROWN_BOARD`) that lies under the player's button column: right of `x`
 * (`GROWN_SAFE_RIGHT`) and below `y`. A picture zoomed by the camera of style 2 is kept out of it while the header is
 * up; once it has left, the board stands higher and nothing on its stage reaches the column.
 */
export const GROWN_COLUMN: {x: number; y: number} = {x: GROWN_SAFE_RIGHT, y: Math.floor(STAGE.y + (BUTTON_COLUMN_TOP - STAGE.y) / GROWN_BOARD.scale)};
/**
 * The stage a video of a format draws its diagrams on, for a channel's brand: shorter when it burns captions in, and how
 * much depends on where they go: low on the board (`lowCaptions`) or in the strip under the stage. The
 * renderer and every check of a storyboard's layout take it from here, so that what is checked is what is drawn.
 * Every caller names the format (`undefined` is the 59-second Short), so that none can check one stage and draw
 * another by forgetting it.
 */
export const stageFor = (brand: {burnCaptions: CaptionSetting}, format: VideoFormatId | undefined): Rect =>
  lowCaptions(brand, format) ? STAGE_LOW_CAPTIONS : burnsCaptions(brand, format) ? STAGE_WITH_CAPTIONS : STAGE;

/**
 * How the board of a video of a format is drawn on its frame, for a channel's brand: scaled (`GROWN_BOARD`) when it
 * has low captions, and null, as it is laid out, otherwise.
 */
export const grownBoardFor = (brand: {burnCaptions: CaptionSetting}, format: VideoFormatId | undefined): typeof GROWN_BOARD | null => (lowCaptions(brand, format) ? GROWN_BOARD : null);

/**
 * Where a video of a format writes its burned-in captions, for a channel's brand, in px of its board, or null when it
 * burns none: low on the board (`LOW_CAPTIONS`), or in the strip under the shortened stage (`CAPTIONS`).
 */
export const captionsFor = (brand: {burnCaptions: CaptionSetting}, format: VideoFormatId | undefined): Rect | null =>
  lowCaptions(brand, format) ? LOW_CAPTIONS : burnsCaptions(brand, format) ? CAPTIONS : null;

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

// ------------------------------------------------------------------------------------------- the widescreen lesson

/**
 * The lesson is a regular YouTube video, 1920x1080 (`FORMATS.lesson`), not a Short: nothing of the Shorts player is
 * over it, so the frame keeps `LESSON_WIDE_MARGIN` clear on every side (a TV's overscan and the player's own controls,
 * which fade in at the bottom while a viewer moves the mouse) and nothing else is kept out of.
 *
 * Each chapter is still its 3-minute Short's board, laid out and checked exactly as the Short lays it out (the stage
 * `STAGE_LOW_CAPTIONS` and the strip under it, in the board's own px): only where it is drawn changes. It goes in the
 * middle, as large as the frame's height lets it be; the burned-in captions are written in a band at the bottom, under
 * the board; the chapter's title is
 * written at the top left while its hook is on and leaves after it (chrome/headerExit.ts), and the channel's mark stays
 * at the top right. No panel or rail is drawn round any of it: everything is on the one whiteboard.
 *
 * Every number below is worked out from the margin, the gap and the board's own size, and
 * tests/scenes/lessonWide.test.ts holds them apart: board, captions, header and mark never overlap, and each keeps
 * the margin from the frame's edges.
 */
export const LESSON_WIDE_FRAME = {width: LESSON_WIDTH, height: LESSON_HEIGHT} as const;
/** The room every side of the frame that nothing is drawn in. */
export const LESSON_WIDE_MARGIN = 48;
/** The least room between two things on the frame: the board and the captions, the header and the board. */
export const LESSON_WIDE_GAP = 24;

/** The part of a chapter's board that is drawn: the stage and the strip under it, down to the strip's lower reach. */
export const LESSON_WIDE_BOARD_AREA: Rect = {
  x: STAGE_LOW_CAPTIONS.x,
  y: STAGE_LOW_CAPTIONS.y,
  width: STAGE_LOW_CAPTIONS.width,
  height: STAGE_LOW_CAPTIONS.height + CALLOUT_OFFSET + STRIP_REACH,
};

/**
 * The band of burned-in captions: at the bottom of the frame, in the middle under the board, as wide as the board is at its
 * smallest, as tall as one line of the largest captions (62 px, 1.22 of it a line).
 */
export const LESSON_WIDE_CAPTIONS: Rect = {
  x: LESSON_WIDE_FRAME.width / 2 - 444,
  y: LESSON_WIDE_FRAME.height - LESSON_WIDE_MARGIN - 80,
  width: 888,
  height: 80,
};

/** How large the header of a chapter (a Short's `HEADER`, laid out as there) is drawn at the top left. */
export const LESSON_WIDE_HEADER_SCALE = 0.72;
/** Where the header of a chapter is drawn: `HEADER` scaled by `LESSON_WIDE_HEADER_SCALE`, its top left on the margins. */
export const LESSON_WIDE_HEADER: Rect = {
  x: LESSON_WIDE_MARGIN,
  y: LESSON_WIDE_MARGIN,
  width: Math.round(HEADER.width * LESSON_WIDE_HEADER_SCALE),
  height: Math.round(HEADER.height * LESSON_WIDE_HEADER_SCALE),
};

/** How large the channel's mark is drawn at the top right: the mark of a header that has left (`HEADER_MARK_ROW`), scaled. */
export const LESSON_WIDE_MARK_SCALE = 1.5;
/**
 * Where the channel's mark is written: right-aligned on the right margin, in the row at the top of the frame. As wide
 * as a mark of the header's largest size (28 px) and up to 15 letters of the handwriting can be, scaled.
 */
export const LESSON_WIDE_MARK: Rect = {
  x: LESSON_WIDE_FRAME.width - LESSON_WIDE_MARGIN - Math.ceil(28 * 0.63 * 15 * LESSON_WIDE_MARK_SCALE),
  y: LESSON_WIDE_MARGIN,
  width: Math.ceil(28 * 0.63 * 15 * LESSON_WIDE_MARK_SCALE),
  height: Math.round(HEADER_MARK_ROW.height * LESSON_WIDE_MARK_SCALE),
};

/** A board placed on the lesson's frame: scaled by `scale`, the top left of its area at (`x`, `y`). */
type WidePlace = {scale: number; x: number; y: number};

/** The same placement as `GROWN_BOARD` gives one: the middle of the top of the stage, and where it lands. */
const boardOf = ({scale, x, y}: WidePlace): typeof GROWN_BOARD => ({
  scale,
  origin: {x: STAGE.x + STAGE.width / 2, y: STAGE.y},
  at: {x: Math.ceil((x + (STAGE.width / 2) * scale) * 100) / 100, y},
});

const floorTo = (value: number, places: number): number => Math.floor(value * 10 ** places) / 10 ** places;

/** The left edge of a board drawn at `scale` in the middle of the frame. */
const centredX = (scale: number): number => (LESSON_WIDE_FRAME.width - LESSON_WIDE_BOARD_AREA.width * scale) / 2;

/** The lowest the board may reach: the gap above the band of captions. */
const BOARD_FLOOR = LESSON_WIDE_CAPTIONS.y - LESSON_WIDE_GAP;

/**
 * How a chapter's board is drawn while its title is in the header (through its hook): under the header, down to the
 * gap above the captions, in the middle of the frame. About 0.91 of its size: 804 x 711 at (558, 209).
 */
export const LESSON_WIDE_BOARD: typeof GROWN_BOARD = (() => {
  const top = LESSON_WIDE_HEADER.y + LESSON_WIDE_HEADER.height + LESSON_WIDE_GAP;
  const scale = floorTo((BOARD_FLOOR - top) / LESSON_WIDE_BOARD_AREA.height, 4);
  return boardOf({scale, x: centredX(scale), y: top});
})();

/**
 * How it is drawn once the title has left: from the top margin down to the gap above the captions, as large as that
 * height lets it be (the board is taller than it is wide for this frame, so its height binds). About 1.12 of its size:
 * 986 x 872 at (467, 48), clear of the mark at the top right.
 */
export const LESSON_WIDE_BOARD_OPEN: typeof GROWN_BOARD = (() => {
  const scale = floorTo((BOARD_FLOOR - LESSON_WIDE_MARGIN) / LESSON_WIDE_BOARD_AREA.height, 4);
  return boardOf({scale, x: centredX(scale), y: LESSON_WIDE_MARGIN});
})();

/**
 * How it is drawn over the last `LESSON_END_SCREEN_S` of the lesson (src/core/format.ts): inside the left half of the frame, the gap
 * short of its middle, centred up and down in the same room, so that the right half is clear for YouTube's end screen.
 * About 1.01 of its size: 888 x 785.
 */
export const LESSON_WIDE_BOARD_END: typeof GROWN_BOARD = (() => {
  const scale = floorTo((LESSON_WIDE_FRAME.width / 2 - LESSON_WIDE_GAP - LESSON_WIDE_MARGIN) / LESSON_WIDE_BOARD_AREA.width, 4);
  const room = BOARD_FLOOR - LESSON_WIDE_MARGIN;
  return boardOf({scale, x: LESSON_WIDE_MARGIN, y: Math.round(LESSON_WIDE_MARGIN + (room - LESSON_WIDE_BOARD_AREA.height * scale) / 2)});
})();

/** The card between two chapters fills the frame inside its margins. */
export const LESSON_WIDE_CARD: Rect = {
  x: LESSON_WIDE_MARGIN,
  y: LESSON_WIDE_MARGIN,
  width: LESSON_WIDE_FRAME.width - 2 * LESSON_WIDE_MARGIN,
  height: LESSON_WIDE_FRAME.height - 2 * LESSON_WIDE_MARGIN,
};
