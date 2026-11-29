import type {TemplateId} from '../../core/brand';
import type {ColorName} from '../../core/storyboard';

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

  /** Colour of drop shadows, as "r, g, b". */
  shadowRgb: string;
  /** How strong drop shadows are: 1 as on a dark background, less on a light one. */
  shadow: number;
  /** The faint light edge along the top of a card. Any CSS colour. */
  cardSheen: string;
  /** How strong coloured glows are: 1 as on a dark background. On a light one a glow reads as a smudge. */
  glow: number;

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
  };
};
