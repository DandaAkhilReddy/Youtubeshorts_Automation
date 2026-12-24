import type {ColorName} from './storyboard';

/** The looks a channel can choose from. What each one is lives with the renderer, in src/video/templates. */
export const TEMPLATE_IDS = ['midnight', 'blueprint', 'paper', 'sunset', 'terminal', 'sketch', 'blackboard'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

/**
 * Where a channel burns its captions in: true in every video; 'low' only in the formats that write them low on the frame,
 * in one line at the foot of a larger board (`Format.lowCaptions`: the 3-minute Short and the lesson; the 59-second Short
 * keeps its full stage and has none); false in none.
 */
export type CaptionSetting = boolean | 'low';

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
  /**
   * Draw word-by-word subtitles over the video (`CaptionSetting`): true in every video, 'low' only in the
   * formats that write them low on the frame, false in none. Off by default: the diagram is the content.
   * Whether a video of a format has them is `burnsCaptions` (src/core/format.ts).
   */
  burnCaptions: CaptionSetting;
  /** The look of the video: its background, colours, the shape of its boxes and how things move. */
  template: TemplateId;
  /** A short mark of the channel written on every video, such as its web address. Null draws none. */
  watermark: string | null;
  /**
   * A second short mark of the channel, written small and quiet at the bottom of every video, under the strip of the
   * hook and the end card, by a design that draws one (`sketch`). Null draws none.
   */
  footer: string | null;
  /**
   * The name the summary of a 3-minute Short's recap is signed with, written as it is drawn
   * (src/video/chrome/caseNote.ts): `brand.signature` in config/channel.json, or the channel's spoken name when it has
   * none. Left out, the summary is not signed. Plain Latin characters.
   */
  signature?: string;
};

/**
 * What the narration of a channel's 3-minute Shorts says the same way in every video, so that the videos of a day read
 * as one series: the channel's name as the voice says it, the line every hook ends on, the line that asks to subscribe
 * mid-way, and the line every outro opens with. All are optional (`brand.spokenName`, `brand.hookLine`,
 * `brand.subscribeLine` and `brand.outroAsk` in config/channel.json). A channel with any of them is a series, whose
 * videos open and end the same way, and src/core/validate.ts holds its storyboards to that; a channel with none is held
 * to the template of a 3-minute Short alone. Nothing here is drawn, so the renderer is not handed it: it is no part of
 * `Brand`.
 */
export type SpokenBrand = {
  /**
   * The channel's name written out as the voice says it: "Akhil Reddy Danda" for Akhilreddydanda, which a voice
   * could misread as one word. Every outro asks to subscribe to it, and no hook names it.
   */
  spokenName?: string;
  /**
   * The line every hook says, word for word, right after its question: "Want to know how? Here's how." It names the
   * gap the question opens and promises the answer, which starts on the next word.
   */
  hookLine?: string;
  /** The line the subscribe scene of every video says, word for word: "If this is helping, tap subscribe." */
  subscribeLine?: string;
  /**
   * The line every outro opens with, word for word, right after the open question the next scene ends on: "Want to
   * know?". It turns that question into a promise of the next video, which the outro then names, before it asks to
   * subscribe to the channel by its spoken name.
   */
  outroAsk?: string;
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
