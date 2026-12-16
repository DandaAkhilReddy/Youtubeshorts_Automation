/**
 * The colour a look that fills its pictures (`Look.fills`) lays into a box of the whiteboard: the body filled by what
 * the box is, the outline drawn in one dark ink, and both a little greyed once the box is down. A look without fills
 * draws the first whiteboard's box: its own colour's marker round a highlighter wash of it. Read while drawing, never
 * kept: the look is switched in place when a video starts.
 */
import {clamp01} from '../../kit/anim';
import {litFill, restFill} from '../../templates/fills';
import {COLOR_HEX, KIND_COLOR, theme} from '../../theme';
import type {CardShellProps} from '../types';
import {WASH_REST, tone} from './marker';

/** How far inside the line of the first pass a filled body starts, in px: under the marker, never outside it. */
export const FILL_INSET = 1.5;

export type ShellInk = {
  /** Whether the body is filled (the look has fills), rather than washed. */
  filled: boolean;
  /** The body: the fill, or the wash. */
  body: string;
  /** The ink of the outline and of the marks drawn in the box's marker: dark when filled, the box's own colour otherwise; red as it goes down. */
  line: string;
};

/** The ink of a box of this kind and colour, at this moment of its highlight, change and failure. */
export function shellInk(p: Pick<CardShellProps, 'kind' | 'color' | 'glowColor' | 'glow' | 'changed' | 'failed'>): ShellInk {
  const down = clamp01(p.failed);
  const lit = clamp01(p.glow + 0.5 * p.changed);
  const grey = tone(theme.panel, theme.neutral, 0.08);
  const fills = theme.fills;
  if (fills) {
    const rest = restFill(fills, p.kind ?? null, p.color, (kind) => COLOR_HEX[KIND_COLOR[kind]], theme.panel);
    const body = tone(litFill(fills, rest, p.glowColor, lit, theme.panel), grey, 0.6 * down);
    return {filled: true, body, line: down > 0.01 ? tone(fills.outline, theme.fail, 0.85 * down) : fills.outline};
  }
  // A wash that is stronger while highlighted, and a little while a value has just changed; greyed out once the box is down.
  const share = Math.min(theme.card.tint, WASH_REST + (theme.card.tint - WASH_REST) * lit);
  const body = tone(tone(theme.panel, p.color, share), grey, 0.6 * down);
  return {filled: false, body, line: down > 0.01 ? tone(p.color, theme.fail, 0.85 * down) : p.color};
}

/** How wide the first pass of the marker is drawn, as a share of the look's border: bolder round a filled picture. */
export const firstWeight = (): number => theme.fills?.weight ?? 1;
