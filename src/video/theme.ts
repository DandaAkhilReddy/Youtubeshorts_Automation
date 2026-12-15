import type {TemplateId} from '../core/brand';
import {WIDTH} from '../core/constants';
import {FORMATS, type FormatId} from '../core/format';
import type {ColorName, NodeKind} from '../core/storyboard';
import {STEADY_TEMPO, TEMPLATES, type Look, type Tempo} from './templates';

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

const themeOf = (look: Look, format?: FormatId): Theme => ({
  ...look,
  colors: {...look.colors},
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
 * The stage a channel's videos draw their diagrams on: shorter when it burns captions in. The renderer and every
 * check of a storyboard's layout take it from here, so that what is checked is what is drawn.
 */
export const stageFor = (brand: {burnCaptions: boolean}): Rect => (brand.burnCaptions ? STAGE_WITH_CAPTIONS : STAGE);

/**
 * The line at the bottom of the frame where a design writes the channel's second mark (`brand.footer`): under the
 * strip of the hook, the notes and the end card (whose notes reach 60 px below its centre line, `calloutCentre`),
 * under the burned-in captions, above the bottom 12 percent of the frame that the Shorts player covers with the
 * channel name and the title, and as far right as `SAFE.right`, clear of the button column. It lies a little below
 * `SAFE.bottom`, where a long title of the player's can reach on some phones: it is a quiet mark, never content.
 */
export const FOOTER: Rect = {x: STAGE.x, y: 1502, width: SAFE.right - STAGE.x, height: 50};

/**
 * How far the strip under the stage reaches either side of its centre line (`calloutCentre`): the hook, the notes and
 * the small subscribe animation drawn in it stay inside a band 120 px high.
 */
export const STRIP_REACH = 60;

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
