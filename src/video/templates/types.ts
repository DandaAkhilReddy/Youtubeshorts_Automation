import type {TemplateId} from '../../core/brand';
import type {ColorName} from '../../core/storyboard';
import type {FontName} from '../kit/text';

/**
 * Who draws the boxes, the lines, the messages and the header. The first five looks share the "classic" drawing
 * code and differ in colours and motion; "sketch" has drawing code of its own in src/video/design/sketch.
 */
export type DesignId = 'classic' | 'sketch';

/** A typeface a design sets text in. */
export type Face = {
  /** CSS font-family, ending in the label font as a fallback. */
  family: string;
  weight: number;
  /** Its table of character widths in src/video/kit/text.ts. */
  metrics: FontName;
};

/**
 * Everything that makes one template look and move the way it does. A template
 * changes how a video is drawn, never what is drawn or when: the storyboard,
 * the layout and the timing are the same in all of them.
 */
export type Look = {
  id: TemplateId;
  /** Name shown to the person choosing a template. */
  title: string;
  /** One line on what it looks like. */
  about: string;
  /** The drawing code this look uses. */
  design: DesignId;

  /** The face of the title, the hook and the end card. Null for the label font at its heaviest. */
  display: Face | null;
  /**
   * A face for the labels of boxes. Null for the label font. A label is always fitted to its box with the label
   * font's widths; in another face it is then drawn at the largest size that is no wider, so it still fits.
   */
  labelFace: (Face & {/** Largest size relative to the fitted one. */ max: number}) | null;

  /**
   * What the storyboard's colour names look like on this background. Red stays
   * the colour of failure and green of success in every template.
   */
  colors: Record<ColorName, string>;

  /** The flat colour behind everything. */
  bg: string;
  /** A second background tone, for gradients. */
  bgSoft: string;
  /** Fill of a card, bottom and top of its gradient. */
  panel: string;
  panelTop: string;
  /** Fill of the small things drawn over the diagram: labels, notes, stored rows, the end card. */
  chip: string;
  /** An arrow nothing is travelling on. Any CSS colour. */
  line: string;
  /** The template's mid grey, as a hex colour: arrowheads at rest, borders of small labels, the empty progress line. */
  neutral: string;
  text: string;
  /** Second lines and other quiet text. */
  textDim: string;
  /** Between the two: the label of a message that is no longer the newest. */
  textCalm: string;
  /** Text on a chip filled with one of the colours: a badge, the hook, the episode number. */
  onColor: string;
  /** The bright centre of a travelling dot. */
  spark: string;
  /**
   * One colour that every coloured shape is outlined in, when that outline is what sets shapes off from the
   * background. Null when shapes stand out by their own colour.
   */
  outline: string | null;

  /** Colour of drop shadows, as "r, g, b". */
  shadowRgb: string;
  /** How strong drop shadows are: 1 as on a dark background, less on a light one. */
  shadow: number;
  /** The faint light edge along the top of a card. Any CSS colour. */
  cardSheen: string;
  /** How strong coloured glows are: 1 as on a dark background. On a light one a glow reads as a smudge. */
  glow: number;

  /**
   * Paper pressed onto the picture, in a design that draws it (the sticky notes of the "sketch" hook, end card and
   * language tag): its colour, the ink written on it, the coloured marker written on it (the end card's handle), and
   * the colour of the shadow under its lifted edge, as "r, g, b". All hex but the shadow. On a light board the paper
   * can lift off with a soft shadow; on a dark one the shadow is black and barely there. `highlight` is the marker
   * pulled across the words of a question written whole on a note (`hookWritten: "whole"`) as they are said, and how
   * strong it is laid on (0 to 1): the ink, and the coloured marker, have to read through it.
   */
  paper: {fill: string; ink: string; mark: string; shadowRgb: string; shadow: number; highlight: {color: string; strength: number}};
  /**
   * The highlighter pulled across the word being said in burned-in captions, as hex, and how strong it is laid on
   * (0 to 1). `text` is read through it, so `text` has to stay readable on it mixed into the background.
   */
  highlighter: {color: string; strength: number};
  /**
   * The band burned-in captions are written on in a video that draws the cast (`CAST_CAPTION_BAND` in theme.ts), as
   * the first design draws it (the sketch design draws none, and rings the words in `captionInk` instead): the
   * cast stands behind it, as behind a counter, and it covers the doctor's lower coat. Its fill as hex, laid on solid
   * so that nothing of his coat shows through beside the words; the colour of its edge; its corner radius in px; and
   * the colour of the soft shadow it lays on what is behind it, as "r, g, b", with its strength (0 to 1). `text` and
   * the highlighter are read on it.
   */
  captionDesk: {fill: string; edge: string; radius: number; shadowRgb: string; shadow: number};
  /**
   * How the words of burned-in captions are set off from what is behind them when a design writes them straight on
   * the board, with no band or box under them (the sketch design with the cast): a crisp ring of `halo` (hex) round
   * each letter, `width` px wide (as px of the board the words are laid out on), as strong as `alpha` (0 to 1), and a
   * soft glow of the same colour `soft` px wide under it, so that a word reads over a line of the diagram or the
   * doctor's coat as on the bare board. Drawn as text shadows, never as a CSS blur.
   */
  captionInk: {halo: string; width: number; alpha: number; soft: number};
  /**
   * The ground of a design that draws one: how strong its printed dot grid is (0 to 1, of `neutral`), and the grey,
   * as hex, of the eraser marks it shows faintly, with how strong the strongest of them is.
   */
  ground: {grain: number; residue: string; smudge: number};
  /**
   * A scene drawn over a photo (src/core/photo.ts), in a design that draws one. `scrim` is the colour, as hex, laid
   * over the top and the bottom of the frame so that the header, the strip and the footer written there stay
   * readable on any photo: as strong as `top` (0 to 1) over the header, fading out above the stage, and as strong as
   * `bottom` under the strip. `veil`, as hex, darkens (or lightens) the whole photo by `dim` (0 to 0.6) unless the
   * storyboard says how far. `ambient` is what floats over a photo whose storyboard asks for it (src/core/ambient.ts):
   * the colour of the rain, the lights, the screen's glow and the dust, each as "r, g, b", and `strength` (0 to 1), how
   * strong the strongest of them is laid on.
   */
  photo: {scrim: string; top: number; bottom: number; veil: string; dim: number; ambient: {rain: string; light: string; glow: string; dust: string; strength: number}};
  /**
   * How the pieces of a scene drawn over a photo are set off from it: each box on a card of `card` (hex) as strong as
   * `alpha`, with corners `radius` px round and a soft shadow of `shadowRgb` ("r, g, b") as strong as `shadow`; the
   * text written over the photo in `ink` (hex); and every line and travelling message with a halo of `halo` (hex)
   * `haloWidth` px wider than it, as strong as `haloAlpha`. The colours of what is drawn are the look's own.
   */
  overlay: {card: string; alpha: number; radius: number; shadowRgb: string; shadow: number; ink: string; halo: string; haloAlpha: number; haloWidth: number};
  /**
   * The channel's cast as this look draws it (src/video/cast), in a design that draws it from the look: the colours
   * of the characters and the light and shade laid over them. See `CastLook`.
   */
  cast: CastLook;

  /**
   * Colour laid into the pictures, in a design that fills them (the "sketch" design): what the body of each kind of
   * box is filled with, the dark ink its outline is then drawn in, the numbered badges that say in which order
   * messages go, the title tab of a group and the round status marks. Null: pictures are outlines on a wash of their
   * own colour, as the first whiteboard drew them. See `Fills`.
   */
  fills: Fills | null;

  /**
   * The colour that leads in this look: the series label, the hook, the progress line, the end card.
   * Null leaves it to the channel's own accent (`brand.accent`).
   */
  accent: ColorName | null;

  card: {
    /** Corner radius of a full-size card, in px. */
    radius: number;
    /** Border width in px. */
    border: number;
    /** How strong the border of a card is while nothing is happening to it, 0 to 1. It reaches 1 when the card glows. */
    rest: number;
    /** "gradient" fills the card with `panelTop` to `panel`; "outline" leaves it almost see-through, like a drawing. */
    fill: 'gradient' | 'outline';
    /**
     * What the label of a box is written on, which is what it has to be readable against: "panel" is the card
     * fill above, in `text`; "color" is the box's own colour, in `onColor`; "tint" is `panel` with `tint` of the
     * box's colour mixed in, in `text`. src/video/templates/surfaces.ts turns this into colours.
     */
    surface: 'panel' | 'color' | 'tint';
    /** For "tint": the share of the box's colour, 0 to 1. */
    tint: number;
  };

  /** The small boxes of text drawn over the picture: message labels, arrow labels, stored rows, notes, badges. */
  chips: {
    /** Corners: 1 as the first design draws them, 0 square. */
    round: number;
    /** Border width relative to the first design. */
    border: number;
    /** One colour for every border, or null for each chip's own colour. */
    borderColor: string | null;
    /** A hard shadow under each chip, in px down and to the right. 0 for none. */
    drop: number;
    /** "plain": filled with `chip`, text in the chip's own colour. "solid": filled with its own colour, text in `onColor`. */
    fill: 'plain' | 'solid';
  };

  /** The lines of a diagram. */
  stroke: {
    /** Width of an arrow in px. */
    width: number;
    /** Size of arrowheads relative to the first design. */
    head: number;
  };

  motion: {
    /** Whether things overshoot a little as they arrive. */
    bounce: boolean;
    /**
     * How a card comes in: "pop" grows from small, "rise" slides up into place, "fade" simply appears,
     * "wipe" is drawn from left to right like a plotter, "snap" comes on in two flickers like a screen.
     */
    entrance: 'pop' | 'rise' | 'fade' | 'wipe' | 'snap';
    /** The shape of a travelling message. */
    packet: 'dot' | 'ring' | 'square';
    /**
     * How long the movements of a 3-minute Short take in this look. A look that names none moves as a 59-second
     * Short does (`STEADY_TEMPO` in tempo.ts), and a 59-second Short moves that way in every look: its storyboards
     * were written, timed and checked against those numbers.
     */
    tempo?: Tempo;
  };
};

/**
 * What a box is, as far as its fill goes (`FILL_ROLE` in fills.ts maps every kind to one): something that holds data,
 * an app, a person, a service, a model or the hardware it runs on, a piece of the network, or anything else.
 */
export type FillRole = 'data' | 'app' | 'person' | 'service' | 'model' | 'network' | 'plain';

/**
 * The colours of a look whose pictures are filled, all hex. A box drawn in its kind's own colour is filled with its
 * role's `body`; one the storyboard gives a colour of its own is filled with a pale share (`own`) of that colour, so
 * that a colour the storyboard chose still says what it said. Labels are written on these fills in `text`, and
 * second lines in `textDim`: every fill, lit by any colour as far as `lit` takes it, keeps them readable.
 */
export type Fills = {
  body: Record<FillRole, string>;
  /** The share of a box's own colour in the fill of a box the storyboard coloured. */
  own: number;
  /** How far a highlight, or a value that just changed, takes a fill towards a stronger shade of its own colour (or, on a nearly grey fill, a pale share of the highlight's colour), at most. */
  lit: number;
  /** The lighter top of a database, the light face of a drawn part. */
  lid: string;
  /** The dark ink every filled picture is outlined in, and how wide its first pass is, against the look's border. */
  outline: string;
  weight: number;
  /**
   * The numbered badge a message carries, in the order the messages of a scene go: a filled disc with its number
   * written in it. A message going on its way is `fill` with its number in `number`; one coming back along an arrow a
   * message went out by (a reply) is `reply` with its number in `replyNumber`. Both are ringed in `outline`.
   */
  step: {fill: string; number: string; reply: string; replyNumber: string};
  /** A group: its dashed frame, in this ink, and its title written in `ink` on a pill of `fill` set on the frame's top edge. */
  group: {frame: string; fill: string; ink: string};
};

/**
 * How long movements take, in frames at 30 a second, and how they are eased. A tempo changes how a thing moves
 * between two moments, never the moments: a message still sets off on its cue and lands when it always did, so
 * the layout checks and the timeline hold in every tempo.
 */
export type Tempo = {
  /** Frames a line takes to be drawn in, easing out: an arrow, the outline of a card or a panel, a line of code. */
  draw: number;
  /** How a message crosses an arrow: "eased" sets off and lands softly, "linear" keeps one speed all the way. */
  travel: 'eased' | 'linear';
  /**
   * Frames a message fades in over as it sets off, and out over as it lands. 0 is the first design's way: it comes
   * in over the first sixth of its way and lands whole.
   */
  travelFade: number;
  /** A pulse step: frames its ring rises over, holds, and falls over. With no hold and equal sides it is one swell. */
  pulse: {rise: number; hold: number; fall: number};
  /** Frames a number takes to count up. */
  count: number;
  /** A scene change: frames the old picture takes to leave, frames the stage is empty, frames the new one takes to come in. */
  change: {leave: number; empty: number; enter: number};
  /**
   * The motion of a board, measured from the hand-drawn explainers the 3-minute Short was studied from
   * (docs/DESIGN_3MIN.md has the table). A tempo that names it moves by these numbers wherever they say more than
   * the fields above; one that does not (the steady tempo of every 59-second Short) moves as it always did.
   */
  board?: BoardMotion;
};

/** Every number is in frames at 30 a second unless it says otherwise. */
export type BoardMotion = {
  travel: {
    /** A message keeps one speed, in px a frame: the time it takes follows the length of its arrow, held between `least` and `most` frames. */
    speed: number;
    least: number;
    most: number;
    /** It stops this many px short of the end of its arrow, about its own length, where it fades out. */
    short: number;
    /** A message that turns back along the arrow it came by (a reply) sets off this long after it landed. */
    replyGap: number;
    /** Messages of one burst follow each other this far apart. */
    burstGap: number;
  };
  /** The box a message reaches answers with its ring: so long after the message has gone, rising, holding, falling. */
  arrival: {delay: number; rise: number; hold: number; fall: number};
  /**
   * The ring of a `pulse` step: it starts `from` times its size at rest and `faint` strong, closes to rest over
   * `close` frames easing out while it brightens, holds, and opens to `to` times over `open` frames easing in
   * while it fades. Its centre does not move.
   */
  ping: {from: number; faint: number; close: number; hold: number; open: number; to: number};
  /** A highlight comes over `rise` frames easing out and goes over `fall`. Nothing it marks changes size. */
  highlight: {rise: number; fall: number};
  /** A line is drawn in along the curve browsers call "ease"; its label fades in over `label` frames from frame `labelFrom`. */
  line: {labelFrom: number; label: number};
  /** A box comes in without changing size: its outline is drawn over `outline` frames easing out, its icon and label fade in over `ink` frames from frame `inkFrom`. */
  enter: {outline: number; inkFrom: number; ink: number};
  /** A chip or a badge pops in from its middle over seven frames (`popAt` in kit/anim.ts), passing its size by this share. */
  pop: {overshoot: number};
  /** A number that counts fades in over `fade` frames where it stands, then counts over the tempo's `count` frames. */
  count: {fade: number};
  /** A card of the agenda: its opacity over `fade` frames, a rise of `rise` of its own height over `riseFrames`. */
  card: {fade: number; rise: number; riseFrames: number};
  /** The highlighter over a title: frames a stroke takes, easing in and out, and how long after one stroke the next starts. */
  sweep: {frames: number; gap: number};
  /**
   * A tick of the recap: it starts `delay` frames after its cue, fades in over `fade` and grows from `from` of its
   * size to all of it over `grow`. The card before it settles to `settle` of its strength over `settleFrames`, and
   * what to remember fades in whole over `takeaway`.
   */
  tick: {delay: number; fade: number; from: number; grow: number; settle: number; settleFrames: number; takeaway: number};
  /** What is not being discussed drops to `level` of its strength over `frames`, easing out, and comes back the same way. */
  dim: {level: number; frames: number};
  /** A change of scene at the start of a new part leaves the board empty this long; a picture never slides. */
  change: {emptyAtPart: number};
  /** The section line of the header: its words cross-fade over `fade` frames, its underline is drawn over `underline`, easing out. */
  section: {fade: number; underline: number};
  /**
   * A panel of code appears over `panel` frames. A line fades in whole over `line` frames easing out; several
   * shown at once take `each` frames each, `apart` frames apart. The band comes, moves and goes in one frame, and
   * while it is on, every other line is `others` strong. A note fades in whole over `note` frames.
   */
  code: {panel: number; line: number; each: number; apart: number; others: number; note: number};
  /** An underline under words is drawn over this many frames, easing out. */
  underline: number;
  /**
   * The header of a video that draws the cast, once its hook is over: the title and the line under it leave over
   * `leave` frames, rising `rise` px as they fade, while the channel's mark goes up to the top corner and the board
   * moves up and grows into the room they leave, along the same eased curve (chrome/headerExit.ts).
   */
  header: {leave: number; rise: number};
};

/**
 * The colours of the channel's cast, all hex: a baby macaque in his winter coat and the big plush orangutan he keeps
 * beside him, and the light that models them. A cast design draws every part of both in these, read while it draws,
 * so a look could light its cast otherwise; the looks today share one set (`CAST_LOOK` in cast.ts), since the
 * characters are the same on every board.
 */
export type CastLook = {
  /**
   * The soft shadow the cast lays on what it stands on (its contact shadow), so that over a photo it stands in the
   * picture rather than on it: its colour as "r, g, b", and how strong it is under the middle of him (0 to 1).
   */
  contact: {rgb: string; strength: number};
  /**
   * His long, wispy coat: the dark fringe that circles his bare face, the deep brown-grey of his crown, back and
   * shoulders, its middle, a lighter grey-brown, the light grey of his chest, belly and inner arms, and the silver
   * its tips take in the light.
   */
  fur: {fringe: string; deep: string; mid: string; light: string; chest: string; tip: string};
  /**
   * His bare skin: the face, its edge where the fur begins, its lit middle, the greyer skin round his eyes, the pinker
   * nose (its light, its nostrils) and muzzle, the blush low on his cheeks, his ears and their inside, his lips, the
   * inside of his mouth and its tongue, and the faint lines of the skin.
   */
  skin: {
    face: string;
    faceEdge: string;
    faceLight: string;
    socket: string;
    nose: string;
    noseLight: string;
    nostril: string;
    muzzle: string;
    blush: string;
    ear: string;
    earIn: string;
    lip: string;
    mouth: string;
    tongue: string;
    crease: string;
  };
  /** His hands and feet, bare and grey: their skin, its light and its deep, the palms and soles, the nails, the outline. */
  hand: {base: string; light: string; deep: string; palm: string; nail: string; line: string};
  /** His eyes: the warm brown iris, the amber light in it, its dark rim, the pupil, the dark of the eye round the iris, the lid's edge and its fold. */
  eye: {iris: string; amber: string; rim: string; pupil: string; ball: string; lid: string; fold: string};
  /**
   * The plush: its shaggy coat from the roots to the tips, its cream face and muzzle (their light, their deep, their
   * edge), its small ears, its round eyes (the white rim, the line round it, the blue iris, its light and its deep,
   * the pupil), its palms and soles, the stitches of its seams and fingers, and its stitched mouth.
   */
  plush: {
    root: string;
    deep: string;
    mid: string;
    light: string;
    tip: string;
    cream: string;
    creamLight: string;
    creamDeep: string;
    creamLine: string;
    ear: string;
    earIn: string;
    eyeWhite: string;
    eyeRim: string;
    iris: string;
    irisLight: string;
    irisDeep: string;
    pupil: string;
    palm: string;
    palmLight: string;
    palmDeep: string;
    stitch: string;
    mouth: string;
  };
  /** The doctor's small stethoscope: its tube, the tube's shade and its light, and the steel of its chest piece. */
  scope: {tube: string; tubeDeep: string; tubeLight: string; steel: string; steelLight: string; steelDeep: string};
  /** The light on both: its warm key, which the lit tips and highlights take, and the shade it leaves under and behind. */
  light: {key: string; shade: string};
};
