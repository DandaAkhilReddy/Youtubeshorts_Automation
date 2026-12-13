import type {ColorName} from './storyboard';

/** The looks a channel can choose from. What each one is lives with the renderer, in src/video/templates. */
export const TEMPLATE_IDS = ['midnight', 'blueprint', 'paper', 'sunset', 'terminal', 'sketch', 'blackboard'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

/** The look-and-feel settings that stay the same for every video of a channel. */
export type Brand = {
  /**
   * The series label at the top of the header in the first five looks, e.g. "SYSTEM DESIGN · 59s". The `sketch`
   * look does not draw it: its header shows the episode number, the title, the topic, the language and the `watermark`.
   */
  seriesName: string;
  /** Channel handle shown on the end card, e.g. "@yourchannel". Null hides it. */
  handle: string | null;
  /** One short line on the end card. */
  endCard: string;
  accent: ColorName;
  /** Draw word-by-word subtitles over the video. Off by default: the diagram is the content. */
  burnCaptions: boolean;
  /** The look of the video: its background, colours, the shape of its boxes and how things move. */
  template: TemplateId;
  /** A short mark of the channel written on every video, such as its web address. Null draws none. */
  watermark: string | null;
  /**
   * A second short mark of the channel, written small and quiet at the bottom of every video, under the strip of the
   * hook and the end card, by a design that draws one (`sketch`). Null draws none.
   */
  footer: string | null;
};

export const DEFAULT_BRAND: Brand = {
  seriesName: 'SYSTEM DESIGN · 59s',
  handle: null,
  endCard: 'One concept a day. Follow.',
  accent: 'cyan',
  burnCaptions: false,
  template: 'midnight',
  watermark: null,
  footer: null,
};
