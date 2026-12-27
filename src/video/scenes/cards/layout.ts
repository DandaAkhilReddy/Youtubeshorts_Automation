/**
 * Where the cards of an agenda or a recap go: one card for each part of the video, stacked down the middle of the
 * stage. A card has its number in a ring at the left, the title of the part after it and, under the title, a tag
 * (agenda) or what to remember of the part (recap); a recap also keeps room at the right for the tick.
 *
 * Every text is measured with the font tables (src/video/kit/text.ts) in the label font, and every title is set at
 * one size and every second line at another, so that four cards read as one list. A design may write them in its
 * own face, never wider than they were measured here.
 *
 * Pure: no React, and nothing of the look.
 */
import type {ResolvedAgenda, ResolvedRecap} from '../../../core/resolve';
import type {Box} from '../../kit/geometry';
import {fitFontSize, textWidth} from '../../kit/text';
import {TYPE, type Rect} from '../../theme';

export const CARDS = {
  /** Room the stack keeps to the sides of the stage, and above and below. */
  marginX: 30,
  marginY: 26,
  /** The tallest a card is, and the room between two cards. */
  height: 188,
  gap: 28,
  /** Room inside a card, left and right of what is on it. */
  pad: 26,
  /** The ring round the number, across, and the room between it and the text. */
  ring: 92,
  ringGap: 28,
  /** The tick of a recap, across, and the room between it and the text. */
  tick: 84,
  tickGap: 22,
  /** The largest a title and a second line are set, in the label font. */
  title: 60,
  second: 38,
} as const;

/** A line of text on a card: what it says, where it starts, the middle of its line, and how wide it is at the size all such lines share. */
export type CardLine = {text: string; x: number; cy: number; width: number};

export type CardPlace = {
  box: Box;
  /** The square the ring of the number is drawn in. */
  ring: Box;
  number: string;
  title: CardLine;
  /** The tag of an agenda card that has one, or what to remember on a recap card. */
  second: CardLine | null;
  /** The square the tick of a recap card is drawn in. */
  tick: Box | null;
};

export type CardsLayout = {
  cards: CardPlace[];
  /** The size every title is set at, and every second line, in the label font. */
  titleSize: number;
  secondSize: number;
  /** The width a title and a second line have room for. */
  room: number;
};

/** What a card says under its title. */
export const secondOf = (card: ResolvedAgenda['cards'][number] | ResolvedRecap['cards'][number]): string | null => ('takeaway' in card ? card.takeaway : (card.tag ?? null));

export function layoutCards(visual: ResolvedAgenda | ResolvedRecap, stage: Rect): CardsLayout {
  const count = visual.cards.length;
  const ticked = visual.type === 'recap';
  const width = stage.width - 2 * CARDS.marginX;
  const height = Math.min(CARDS.height, (stage.height - 2 * CARDS.marginY - (count - 1) * CARDS.gap) / count);
  const top = stage.y + (stage.height - (count * height + (count - 1) * CARDS.gap)) / 2;
  const left = stage.x + CARDS.marginX;

  const ring = Math.min(CARDS.ring, height - 2 * 30);
  const tick = Math.min(CARDS.tick, height - 2 * 34);
  const textX = left + CARDS.pad + ring + CARDS.ringGap;
  const room = left + width - CARDS.pad - (ticked ? tick + CARDS.tickGap : 0) - textX;

  // One size for every title and one for every second line: the size the longest of each fits its room at.
  const titleSize = Math.min(CARDS.title, 0.34 * height, ...visual.cards.map((card) => fitFontSize(card.title, room, CARDS.title)));
  const seconds = visual.cards.map(secondOf);
  const secondSize = Math.min(CARDS.second, 0.22 * height, ...seconds.flatMap((text) => (text === null ? [] : [fitFontSize(text, room, CARDS.second)])));

  const cards = visual.cards.map((card, index): CardPlace => {
    const cy = top + index * (height + CARDS.gap) + height / 2;
    const second = seconds[index] ?? null;
    return {
      box: {cx: left + width / 2, cy, w: width, h: height},
      ring: {cx: left + CARDS.pad + ring / 2, cy, w: ring, h: ring},
      number: String(card.number),
      // With a second line the two share the card's height; alone, the title sits in its middle.
      title: {text: card.title, x: textX, cy: second === null ? cy : cy - 0.17 * height, width: textWidth(card.title, titleSize)},
      second: second === null ? null : {text: second, x: textX, cy: cy + 0.22 * height, width: textWidth(second, secondSize)},
      tick: ticked ? {cx: left + width - CARDS.pad - tick / 2, cy, w: tick, h: tick} : null,
    };
  });
  return {cards, titleSize, secondSize, room};
}

/** The smallest a title and a second line may be set and still be read on a phone. */
export const CARDS_LEAST = {title: 34, second: TYPE.small} as const;
