/*
 * Reads what a piece of a design draws out of its static markup, for the tests of the pictures of a 3-minute
 * Short; not a test file of its own.
 *
 * `inkOf` walks the markup the way a browser lays it out, as far as these pieces need: absolutely placed <div>s
 * and <svg>s, <g> and <path> moved by `translate`, and an <svg> nested in another, which has a place of its own
 * and shows only what is inside it. It returns a box for everything that puts ink on the frame, in px of the
 * frame, already cut to the nested <svg>s it is drawn in. Anything it does not know (another transform, a path
 * command it cannot follow) throws, so that a piece drawn another way is noticed rather than passed.
 */

export type Ink = {
  /** What drew it: the element's name, and for a path the start of its data. */
  what: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  fill: string | undefined;
  stroke: string | undefined;
  text: string | undefined;
};

type Frame = {name: string; dx: number; dy: number; clip: {x0: number; y0: number; x1: number; y1: number} | null; ink: Ink | null};

const numbers = (text: string): number[] => (text.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);

/** The points of SVG path data made of absolute M, L, Q, C and Z: their ends and their control points, which bound the curve. */
export function pathPoints(d: string): Array<{x: number; y: number}> {
  const points: Array<{x: number; y: number}> = [];
  for (const [, command, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    if (command === 'Z' || command === 'z') continue;
    if (!'MLQC'.includes(command!)) throw new Error(`path command "${command}" in "${d.slice(0, 60)}" is not one this reader follows`);
    const values = numbers(rest!);
    if (values.length % 2 !== 0) throw new Error(`odd number of coordinates after "${command}" in "${d.slice(0, 60)}"`);
    for (let i = 0; i < values.length; i += 2) points.push({x: values[i]!, y: values[i + 1]!});
  }
  return points;
}

const attrsOf = (source: string): Record<string, string> => Object.fromEntries(Array.from(source.matchAll(/([a-zA-Z_:-]+)="([^"]*)"/g), (match) => [match[1]!, match[2]!]));
const styleOf = (style: string | undefined): Record<string, string> =>
  Object.fromEntries(
    (style ?? '')
      .split(';')
      .filter((entry) => entry.includes(':'))
      .map((entry) => [entry.slice(0, entry.indexOf(':')).trim(), entry.slice(entry.indexOf(':') + 1).trim()]),
  );
const px = (value: string | undefined): number => (value === undefined ? 0 : Number(value.replace(/px$/, '')));

const translateOf = (transform: string | undefined): {x: number; y: number} => {
  if (transform === undefined) return {x: 0, y: 0};
  const match = /^translate\((-?[\d.e-]+)[ ,]+(-?[\d.e-]+)\)$/.exec(transform.trim());
  if (!match) throw new Error(`transform "${transform}" is not one this reader follows`);
  return {x: Number(match[1]), y: Number(match[2])};
};

/** Everything `html` draws, each as the box of its ink in px of the frame. */
export function inkOf(html: string): Ink[] {
  const inks: Ink[] = [];
  const stack: Frame[] = [{name: '', dx: 0, dy: 0, clip: null, ink: null}];
  const cut = (ink: Ink, clip: Frame['clip']): Ink | null => {
    if (!clip) return ink;
    const out = {...ink, x0: Math.max(ink.x0, clip.x0), y0: Math.max(ink.y0, clip.y0), x1: Math.min(ink.x1, clip.x1), y1: Math.min(ink.y1, clip.y1)};
    // A line of text is given no width here (its words are the caller's to measure): it is kept when where it starts is shown.
    const empty = ink.x1 === ink.x0 ? out.x1 < out.x0 : out.x1 <= out.x0;
    return empty || out.y1 <= out.y0 ? null : out;
  };
  const within = (a: Frame['clip'], b: Frame['clip']): Frame['clip'] => (a && b ? {x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1)} : (a ?? b));

  for (const token of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z_:-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g)) {
    const top = stack[stack.length - 1]!;
    if (token[5] !== undefined) {
      // Text: it belongs to the <text> or <div> it is in.
      if (top.ink) top.ink.text = (top.ink.text ?? '') + token[5];
      continue;
    }
    const [, closing, name, source, selfClosing] = token;
    if (closing) {
      stack.pop();
      continue;
    }
    const attrs = attrsOf(source ?? '');
    const style = styleOf(attrs.style);
    const frame: Frame = {name: name!, dx: top.dx, dy: top.dy, clip: top.clip, ink: null};
    const add = (what: string, x0: number, y0: number, x1: number, y1: number): void => {
      const ink = cut({what, x0: frame.dx + x0, y0: frame.dy + y0, x1: frame.dx + x1, y1: frame.dy + y1, fill: attrs.fill, stroke: attrs.stroke, text: undefined}, frame.clip);
      if (ink) {
        inks.push(ink);
        frame.ink = ink;
      }
    };
    switch (name) {
      case 'div': {
        if (style.position === 'absolute') {
          frame.dx += px(style.left);
          frame.dy += px(style.top);
        }
        if (style.width !== undefined && style.height !== undefined) {
          const box = {x0: frame.dx, y0: frame.dy, x1: frame.dx + px(style.width), y1: frame.dy + px(style.height)};
          if (style.overflow === 'hidden') frame.clip = within(frame.clip, box);
          if (style.background !== undefined || style.border !== undefined) add('div', 0, 0, px(style.width), px(style.height));
        } else if (style['font-size'] !== undefined) {
          // A line of text: as tall as its line, and as wide as its words, which the caller measures.
          add('div', 0, 0, 0, px(style.height ?? style['line-height']));
        }
        break;
      }
      case 'svg': {
        const nested = top.name === 'svg' || top.name === 'g';
        const x = nested ? Number(attrs.x ?? 0) : style.position === 'absolute' ? px(style.left) : 0;
        const y = nested ? Number(attrs.y ?? 0) : style.position === 'absolute' ? px(style.top) : 0;
        const width = Number(attrs.width);
        const height = Number(attrs.height);
        frame.dx += x;
        frame.dy += y;
        // It shows what is inside it and nothing else.
        if (attrs.overflow !== 'visible' && style.overflow !== 'visible') frame.clip = within(frame.clip, {x0: frame.dx, y0: frame.dy, x1: frame.dx + width, y1: frame.dy + height});
        if (attrs.viewBox !== undefined) {
          const [minX, minY, w, h] = numbers(attrs.viewBox);
          if (Math.abs(w! - width) > 0.01 || Math.abs(h! - height) > 0.01) throw new Error(`viewBox "${attrs.viewBox}" scales its <svg> of ${width} x ${height}: this reader follows none that does`);
          frame.dx -= minX!;
          frame.dy -= minY!;
        }
        break;
      }
      case 'g': {
        const move = translateOf(attrs.transform);
        frame.dx += move.x;
        frame.dy += move.y;
        break;
      }
      case 'path': {
        const move = translateOf(attrs.transform);
        const points = pathPoints(attrs.d ?? '');
        if (points.length === 0) break;
        const half = attrs.stroke !== undefined && attrs.stroke !== 'none' ? Number(attrs['stroke-width'] ?? 1) / 2 : 0;
        const xs = points.map((p) => p.x + move.x);
        const ys = points.map((p) => p.y + move.y);
        add(`path ${(attrs.d ?? '').slice(0, 24)}`, Math.min(...xs) - half, Math.min(...ys) - half, Math.max(...xs) + half, Math.max(...ys) + half);
        break;
      }
      case 'circle': {
        const r = Number(attrs.r) + (attrs.stroke !== undefined && attrs.stroke !== 'none' ? Number(attrs['stroke-width'] ?? 1) / 2 : 0);
        add('circle', Number(attrs.cx) - r, Number(attrs.cy) - r, Number(attrs.cx) + r, Number(attrs.cy) + r);
        break;
      }
      case 'rect':
        add('rect', Number(attrs.x ?? 0), Number(attrs.y ?? 0), Number(attrs.x ?? 0) + Number(attrs.width), Number(attrs.y ?? 0) + Number(attrs.height));
        break;
      case 'text': {
        // Where it is anchored, and the height of its letters above its baseline: its width is the caller's to measure.
        const size = Number(attrs['font-size']);
        add('text', Number(attrs.x ?? 0), Number(attrs.y ?? 0) - 0.75 * size, Number(attrs.x ?? 0), Number(attrs.y ?? 0));
        break;
      }
      default:
        throw new Error(`<${name}> is not an element this reader follows`);
    }
    if (!selfClosing) stack.push(frame);
  }
  return inks;
}

/** Every colour written into `html` as six-digit hex. */
export const hexColours = (html: string): string[] => [...new Set((html.match(/#[0-9a-fA-F]{6}\b/g) ?? []).map((hex) => hex.toLowerCase()))];
