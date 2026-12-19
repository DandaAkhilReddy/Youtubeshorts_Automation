/**
 * What text is written on in a look, as colours: the one place that turns the
 * `card.surface` of a look into something to draw with and to check contrast
 * against. A design fills its boxes from here, so the legibility tests in
 * tests/scenes/templates.test.ts test what is drawn.
 */
import type {Look} from './types';

const channels = (hex: string): [number, number, number] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];

/** The colour `t` of the way from `a` to `b`, both six-digit hex. */
export function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = channels(a);
  const [br, bg, bb] = channels(b);
  const k = Math.min(1, Math.max(0, t));
  const part = (x: number, y: number): string => Math.round(x + (y - x) * k).toString(16).padStart(2, '0');
  return `#${part(ar, br)}${part(ag, bg)}${part(ab, bb)}`.toUpperCase();
}

/** Every colour the label of a box of the colour `color` can have behind it. */
export function labelSurfaces(look: Look, color: string): string[] {
  switch (look.card.surface) {
    case 'panel':
      return [look.panel, look.panelTop];
    case 'color':
      return [color];
    case 'tint':
      return [mix(look.panel, color, look.card.tint)];
  }
}

/** The colour the label of a box is written in. */
export const labelInk = (look: Look): string => (look.card.surface === 'color' ? look.onColor : look.text);
