import type {ColorName} from './storyboard';

/** The look-and-feel settings that stay the same for every video of a channel. */
export type Brand = {
  /** Small label in the header, e.g. "SYSTEM DESIGN · 59s". */
  seriesName: string;
  /** Channel handle shown on the end card, e.g. "@yourchannel". Null hides it. */
  handle: string | null;
  /** One short line on the end card. */
  endCard: string;
  accent: ColorName;
  /** Draw word-by-word subtitles over the video. Off by default: the diagram is the content. */
  burnCaptions: boolean;
};

export const DEFAULT_BRAND: Brand = {
  seriesName: 'SYSTEM DESIGN · 59s',
  handle: null,
  endCard: 'One concept a day. Follow.',
  accent: 'cyan',
  burnCaptions: false,
};
