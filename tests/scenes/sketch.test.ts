/**
 * The drawing code of the "sketch" design (src/video/design/sketch). A design draws what the layout hands it,
 * where it hands it: these tests render its pieces as they are drawn and hold every stroke, every patch and every
 * letter to the box the layout measured for that piece, which is the box the layout checks test.
 */
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard} from '../../src/core/resolve';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import {design} from '../../src/video/design';
import {sketchHeaderLayout} from '../../src/video/design/sketch/Header';
import {HAND_LEAST, handSetting} from '../../src/video/design/sketch/faces';
import {SketchGroupFrame, sketchGroupTitle} from '../../src/video/design/sketch/GroupFrame';
import {BOIL_FRAMES} from '../../src/video/design/sketch/hand';
import {OUTLINE_BAND, SketchShell, underlineAt} from '../../src/video/design/sketch/Shell';
import {LIT_HEAD, barbs, headLength} from '../../src/video/design/sketch/Wire';
import {labelLoop} from '../../src/video/design/sketch/Writing';
import {BADGE, CARD, ROW_SIZE, badgeBox, cardIconSize, fitCardText, markSize} from '../../src/video/kit/card';
import {arrowHeadCorners, route, type Box, type Point} from '../../src/video/kit/geometry';
import {NodeCard} from '../../src/video/kit/NodeCard';
import {unit} from '../../src/video/kit/seed';
import {CALLOUT_CHROME, calloutFontSize, calloutMaxWidth, textWidth, type FontName} from '../../src/video/kit/text';
import {ARROW_HEAD, GROUP_TITLE_SPACING, dataRowBox, edgeLabelBox, groupTitleBox, layoutDiagram, messageLabelBox, nodeTexts, noteBox} from '../../src/video/scenes/diagram/layout';
import {STAGE, TYPE, applyTemplate, theme} from '../../src/video/theme';

// The pieces read the frame to boil their strokes; outside a video it is whatever the test says it is.
const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => ({...(await importOriginal<typeof import('remotion')>()), useCurrentFrame: () => clock.frame}));

beforeAll(() => applyTemplate('sketch'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));
beforeEach(() => {
  clock.frame = 0;
});

/** One frame of each of the drawings every stroke takes turns at. */
const BOILS = [0, BOIL_FRAMES, 2 * BOIL_FRAMES];

const render = (element: React.ReactElement): string => renderToStaticMarkup(element);

// ---------------------------------------------------------------------------
// Reading what is drawn: path data, attributes and styles out of the markup.
// ---------------------------------------------------------------------------

/** Points along SVG path data made of absolute M, L, Q and C commands, as the hand writes them. */
function samplePath(d: string, steps = 10): Point[] {
  const tokens = d.match(/[MLQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [];
  const points: Point[] = [];
  let i = 0;
  let cur: Point = {x: 0, y: 0};
  let start: Point = cur;
  let cmd = '';
  const num = (): number => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/^[MLQCZ]$/i.test(tokens[i]!)) cmd = tokens[i++]!.toUpperCase();
    if (cmd === 'M') {
      cur = {x: num(), y: num()};
      start = cur;
      points.push(cur);
      cmd = 'L';
    } else if (cmd === 'L') {
      const p = {x: num(), y: num()};
      for (let k = 1; k <= steps; k++) points.push({x: cur.x + ((p.x - cur.x) * k) / steps, y: cur.y + ((p.y - cur.y) * k) / steps});
      cur = p;
    } else if (cmd === 'Q') {
      const c = {x: num(), y: num()};
      const p = {x: num(), y: num()};
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        points.push({x: u * u * cur.x + 2 * u * t * c.x + t * t * p.x, y: u * u * cur.y + 2 * u * t * c.y + t * t * p.y});
      }
      cur = p;
    } else if (cmd === 'C') {
      const a = {x: num(), y: num()};
      const b = {x: num(), y: num()};
      const p = {x: num(), y: num()};
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        points.push({x: u * u * u * cur.x + 3 * u * u * t * a.x + 3 * u * t * t * b.x + t * t * t * p.x, y: u * u * u * cur.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * p.y});
      }
      cur = p;
    } else if (cmd === 'Z') {
      points.push(start);
      cur = start;
      cmd = '';
    } else i++;
  }
  return points;
}

type Drawn = {d: string; width: number};

/** Every path in some markup, with the width of its stroke (0 for a filled shape). */
const pathsIn = (html: string): Drawn[] =>
  Array.from(html.matchAll(/<path ([^>]*?)\/?>/g), (match) => {
    const attrs = match[1]!;
    const d = /\bd="([^"]*)"/.exec(attrs)![1]!;
    const stroke = /\bstroke="([^"]*)"/.exec(attrs)?.[1];
    const width = stroke && stroke !== 'none' ? Number(/stroke-width="([\d.]+)"/.exec(attrs)?.[1] ?? 1) : 0;
    return {d, width};
  });

/** How far the ink of these paths reaches past the box 0..w x 0..h, round caps included; at most 0 when all of it is inside. */
const reachPast = (paths: readonly Drawn[], w: number, h: number): number =>
  Math.max(...paths.flatMap(({d, width}) => samplePath(d).map((p) => Math.max(-p.x, p.x - w, -p.y, p.y - h) + width / 2)));

type Written = {text: string; family: string; size: number; x: number; y: number};

/** Every line of SVG text in some markup. */
const textsIn = (html: string): Written[] =>
  Array.from(html.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g), (match) => {
    const attrs = match[1]!;
    const attr = (name: string): string => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)![1]!;
    return {text: match[2]!.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"'), family: attr('font-family').replace(/&quot;/g, '"'), size: Number(attr('font-size')), x: Number(attr('x')), y: Number(attr('y'))};
  });

/** The metrics a face is measured with. */
const metricsOf = (family: string): FontName => (family === theme.display?.family ? theme.display.metrics : family === theme.fontMono ? 'mono' : 'latin');

/** Size and place of handwriting in the display face: its capitals reach 0.70 em above the baseline, its descenders 0.32 em below. */
const CAP = 0.7;
const DESCENDER = 0.32;

/**
 * A line of text centred in a box w x h: whether all of its ink is inside the box, across and up and down, and no
 * wider than `room`.
 */
function expectInside(line: Written, w: number, h: number, room: number, what: string): void {
  const width = textWidth(line.text, line.size, metricsOf(line.family));
  expect(width, `${what}: width`).toBeLessThanOrEqual(room + 0.01);
  expect(line.x - width / 2, `${what}: left`).toBeGreaterThanOrEqual(-0.01);
  expect(line.x + width / 2, `${what}: right`).toBeLessThanOrEqual(w + 0.01);
  expect(line.y - CAP * line.size, `${what}: top`).toBeGreaterThanOrEqual(0);
  expect(line.y + DESCENDER * line.size, `${what}: bottom`).toBeLessThanOrEqual(h);
}

// ---------------------------------------------------------------------------

/** Texts of the kinds the pieces are given: short and long, lower case, capitals, digits, punctuation. */
const TEXTS = ['tools/list', 'req 1', 'MCP', 'AWS', 'prompts', 'refund #42', 'get_weather(Paris)', 'cancel_order', 'v2', '200 OK', 'WWWWWW', 'run 4 pass', 'health?', 'i'];
const COLORS = ['cyan', 'violet', 'amber', 'green', 'red', 'pink', 'blue', 'slate'] as const;

describe('the sketch box', () => {
  /** The outline's strokes, ring, wash, hatch and underline: everything but the flicks of a changed value, which are drawn off the corner. */
  const shellPaths = (html: string): Drawn[] => pathsIn(html.replace(/<g opacity="[^"]*">(?:<path [^>]*><\/path>)+<\/g>/g, ''));

  it('draws its outline, its wash, its ring, its scribble and its underline inside the box the layout measured', () => {
    for (const [w, h, scale] of [[248, 200, 1], [310, 240, 1.24], [176, 141, 0.7], [150, 96, 0.6], [206, 165, 0.85]] as const) {
      for (let seed = 0; seed < 60; seed++) {
        for (const frame of BOILS) {
          clock.frame = frame;
          const html = render(
            React.createElement(SketchShell, {
              w,
              h,
              scale,
              color: theme.colors.cyan,
              glowColor: theme.colors.green,
              glow: 1,
              pulse: 1,
              changed: 0,
              energy: 1,
              failed: seed % 3 === 0 ? 1 : 0,
              dim: 0,
              appear: 1,
              seed: Math.floor(unit(seed, 1) * 100000),
              clip: undefined,
              text: {top: h * 0.2, bottom: h * 0.6},
              children: null,
            }),
          );
          // The shell's SVG reaches 26 px past the box on every side; its paths are in the box's own coordinates.
          const paths = shellPaths(html);
          expect(paths.length, `${w}x${h} #${seed}`).toBeGreaterThanOrEqual(4);
          expect(reachPast(paths, w, h), `${w}x${h} #${seed} at ${frame}`).toBeLessThanOrEqual(0);
        }
      }
    }
  });

  it('keeps its outline and its ring out of the room the text is fitted in, corners included', () => {
    // The label is fitted 13 px in from the sides (CARD.inset), and a column of text that fills its box starts 13 px
    // from the top and ends 13 px from the bottom (CARD.chrome less the gaps). Along each side, away from the
    // corners, the outline's ink goes no deeper than OUTLINE_BAND, which is where an underline may start.
    const room = CARD.inset / 2;
    expect(room).toBe((CARD.chrome - 8) / 2);
    expect(OUTLINE_BAND).toBeLessThan(room);
    // Boxes of every size the layouts make, from the cards of a crowded scene to those of a two-row diagram.
    for (const [w, h, scale] of [[248, 200, 1], [310, 240, 1.24], [176, 141, 0.7], [150, 120, 0.6]] as const) {
      for (let seed = 0; seed < 80; seed++) {
        for (const frame of BOILS) {
          clock.frame = frame;
          const html = render(React.createElement(SketchShell, {w, h, scale, color: '#0B7A84', glowColor: '#0B7A84', glow: 0, pulse: 1, changed: 0, energy: 1, failed: 0, dim: 0, appear: 1, seed: seed * 977, clip: undefined, text: {top: 30, bottom: h - 30}, children: null}));
          for (const {d, width} of pathsIn(html).filter((path) => path.width > 0)) {
            for (const p of samplePath(d)) {
              // How deep into the room of the text the ink of this point reaches: at most 0.
              expect(Math.min(p.x - room, w - room - p.x, p.y - room, h - room - p.y) + width / 2, `${w}x${h} #${seed}`).toBeLessThanOrEqual(0);
              const keep = 40;
              if (p.x > keep && p.x < w - keep) expect(Math.min(p.y, h - p.y) + width / 2, `${w}x${h} #${seed}`).toBeLessThanOrEqual(OUTLINE_BAND);
              if (p.y > keep && p.y < h - keep) expect(Math.min(p.x, w - p.x) + width / 2, `${w}x${h} #${seed}`).toBeLessThanOrEqual(OUTLINE_BAND);
            }
          }
        }
      }
    }
  });

  it('underlines a highlighted box under its text, or not at all: never through a letter or the outline', () => {
    const files = fs.readdirSync('content/storyboards').map((file) => `content/storyboards/${file}`);
    let drawnUnder = 0;
    let left = 0;
    for (const file of files) {
      const storyboard = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8'))).storyboard!;
      for (const scene of resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: DEFAULT_BRAND, episode: 1}).scenes) {
        if (scene.visual.type !== 'diagram') continue;
        const layout = layoutDiagram(scene.visual, STAGE);
        for (const text of nodeTexts(scene.visual)) {
          const box = layout.boxes[text.id];
          if (!box) continue;
          const fitted = fitCardText(text.label, box.w, text.sub, {labelMax: layout.labelSize, height: box.h});
          const icon = cardIconSize(box.h, fitted.height, layout.scale);
          const column = fitted.height + (icon > 0 ? icon + 4 : 0) + (text.sub ? 4 : 0);
          const below = (box.h + column) / 2;
          const width = theme.card.border * 1.3;
          const y = underlineAt(box.h, below, width);
          if (y === null) {
            left++;
            continue;
          }
          drawnUnder++;
          // Its ink: up by its rise, waver, half its bend and half its width; down by its waver and half its width.
          expect(y - 1 - 0.8 - 0.8 - width / 2, `${text.label} in ${file}`).toBeGreaterThanOrEqual(below + 6 - 1e-9);
          expect(y + 0.8 + width / 2, `${text.label} in ${file}`).toBeLessThanOrEqual(box.h - OUTLINE_BAND + 1e-9);
        }
      }
    }
    // A box with a second line has no room for one; a box with a label alone has.
    expect(drawnUnder).toBeGreaterThan(20);
    expect(left).toBeGreaterThan(5);
  });

  it('is drawn from its id, so that a box whose label changes keeps its outline', () => {
    const box = {cx: 300, cy: 600, w: 248, h: 200};
    const outline = (label: string, id?: string): string[] =>
      pathsIn(render(React.createElement(NodeCard, {box, id, scale: 1, kind: 'database', label, color: '#6A3BC2', appear: 1}))).map((path) => path.d);
    expect(outline('Primary', 'backup')).toEqual(outline('Backup', 'backup'));
    expect(outline('Backup', 'backup')).not.toEqual(outline('Backup', 'other'));
    // A box drawn without an id is drawn from its label, as before.
    expect(outline('Backup')).not.toEqual(outline('Primary'));
  });

  it('comes out the same every time the same frame is drawn', () => {
    const element = React.createElement(NodeCard, {box: {cx: 300, cy: 600, w: 248, h: 200}, id: 'n', scale: 1, kind: 'server', label: 'Server', sub: 'v2', color: '#0B7A84', appear: 1, glow: 1, pulse: 0.5, badge: {text: 'leader', color: '#1D7A33', appear: 1}, rows: [{text: 'k=v', appear: 1}], mark: {type: 'ok', strength: 1}});
    clock.frame = 17;
    const once = render(element);
    clock.frame = 17;
    expect(render(element)).toBe(once);
    clock.frame = 17 + BOIL_FRAMES;
    expect(render(element)).not.toBe(once);
  });
});

describe('the title of a sketch group', () => {
  const frame = {cx: 400, cy: 700, w: 520, h: 330};
  const titleStyle = (label: string): string => {
    const html = render(React.createElement(SketchGroupFrame, {box: frame, label, color: '#5A6670', glow: 0, dim: 0, appear: 1, seed: 1}));
    return new RegExp(`<div style="([^"]*)">${label.replace(/[()]/g, '\\$&')}</div>`).exec(html)![1]!;
  };
  const px = (style: string, name: string): number => Number(new RegExp(`(?:^|;)${name}:([\\d.]+)px`).exec(style)![1]);

  it('is handwritten where the layout measured it, no smaller than TYPE.small and no wider than its room', () => {
    for (const label of ['Host: your AI app', 'Server', 'Database', 'Region B', 'Payments team']) {
      const title = groupTitleBox(frame, label);
      const setting = sketchGroupTitle(frame, label);
      expect(setting.fontFamily, label).toBe(theme.display!.family);
      expect(setting.fontSize, label).toBeGreaterThanOrEqual(TYPE.small);
      expect(textWidth(label, setting.fontSize, 'shantell'), label).toBeLessThanOrEqual(title.w + 1e-9);
      const style = titleStyle(label);
      expect(frame.cx - frame.w / 2 + px(style, 'left'), label).toBeCloseTo(title.cx - title.w / 2);
      expect(frame.cy - frame.h / 2 + px(style, 'top'), label).toBeCloseTo(title.cy - title.h / 2);
      expect(px(style, 'height'), label).toBeCloseTo(title.h);
      expect(px(style, 'font-size'), label).toBeCloseTo(setting.fontSize);
    }
  });

  it('is written as the layout measured it when the handwriting would be smaller than TYPE.small: capitals such as "AWS"', () => {
    for (const label of ['AWS', 'MCP', 'DMZ', 'EMEA', 'WAN', 'VPN', 'GCP', 'EU']) {
      const title = groupTitleBox(frame, label);
      const setting = sketchGroupTitle(frame, label);
      expect(setting, label).toEqual({fontFamily: theme.fontMono, fontWeight: 700, fontSize: TYPE.small, letterSpacing: GROUP_TITLE_SPACING, textTransform: 'uppercase'});
      // That fills the room exactly.
      expect(textWidth(label.toUpperCase(), TYPE.small, 'mono') + Array.from(label).length * GROUP_TITLE_SPACING, label).toBeCloseTo(title.w);
      const style = titleStyle(label);
      expect(style, label).toContain('text-transform:uppercase');
      expect(px(style, 'font-size'), label).toBe(TYPE.small);
      expect(px(style, 'letter-spacing'), label).toBe(GROUP_TITLE_SPACING);
    }
  });
});

describe('the sketch arrowhead', () => {
  /** Whether a point is inside a triangle, or on its edge. */
  const inTriangle = (p: Point, [a, b, c]: [Point, Point, Point]): boolean => {
    const side = (u: Point, v: Point): number => (v.x - u.x) * (p.y - u.y) - (v.y - u.y) * (p.x - u.x);
    const [s1, s2, s3] = [side(a, b), side(b, c), side(c, a)];
    const eps = 1e-6;
    return (s1 >= -eps && s2 >= -eps && s3 >= -eps) || (s1 <= eps && s2 <= eps && s3 <= eps);
  };

  it('ends every stroke, its round cap included, inside the head the layout checks measure', () => {
    const width = theme.stroke.width;
    const size = headLength(width);
    for (let seed = 0; seed < 20000; seed++) {
      const tip = {x: 100 + 800 * unit(seed, 1), y: 400 + 900 * unit(seed, 2)};
      const angle = 360 * unit(seed, 3);
      const triangle = arrowHeadCorners(tip, angle, ARROW_HEAD);
      // The black head, and the bolder one in a message's colour that goes over it while a message runs.
      for (const strokeWidth of [width, width * LIT_HEAD]) {
        for (const {end} of barbs(tip, angle, size, seed, seed % 3, strokeWidth, width)) {
          const along = Math.hypot(end.x - tip.x, end.y - tip.y);
          const cap = {x: end.x + ((end.x - tip.x) / along) * (strokeWidth / 2), y: end.y + ((end.y - tip.y) / along) * (strokeWidth / 2)};
          expect(inTriangle(cap, triangle), `seed ${seed}, ${strokeWidth} px`).toBe(true);
        }
      }
    }
  });

  it('draws the bolder head over the black one, ending where it ends', () => {
    const width = theme.stroke.width;
    for (let seed = 0; seed < 500; seed++) {
      const tip = {x: 500, y: 900};
      const black = barbs(tip, 37, headLength(width), seed, 0, width, width);
      const lit = barbs(tip, 37, headLength(width), seed, 0, width * LIT_HEAD, width);
      black.forEach(({end}, index) => {
        const reach = (p: Point, w: number): number => Math.hypot(p.x - tip.x, p.y - tip.y) + w / 2;
        expect(reach(lit[index]!.end, width * LIT_HEAD)).toBeCloseTo(reach(end, width), 9);
      });
    }
  });
});

describe('the sketch header', () => {
  /**
   * The first design holds every title of the curriculum to 56 px or more (tests/scenes/chrome.test.ts), in Anek
   * Latin 800, whose capitals are 0.639 em tall. The handwriting's capitals are 0.700 em tall (both from the OS/2
   * tables of the bundled font files), so its letters are as tall as that at 56 x 0.639 / 0.700 = 51.1 px. Sizes in
   * the header are whole pixels, rounded down: 51 px is the handwriting's equal of the first design's floor. Its
   * small letters are then 26 px tall (an x-height of 0.509 em), and the title stays the largest text on the board.
   */
  const FLOOR = Math.floor((56 * 0.639) / 0.7);
  const curriculum = JSON.parse(fs.readFileSync('content/curriculum.json', 'utf8')) as {topics: Array<{title: string; kicker: string | null}>};

  it(`writes every title of the curriculum at ${FLOOR} px or more, at its episode number`, () => {
    expect(FLOOR).toBe(51);
    expect(curriculum.topics.length).toBeGreaterThan(100);
    curriculum.topics.forEach((topic, index) => {
      for (const language of ['en', 'hi', 'te'] as const) {
        const layout = sketchHeaderLayout({title: topic.title, kicker: topic.kicker, episode: index + 1, watermark: 'agentchains.ai', language});
        expect(layout.title.size, `#${index + 1} ${topic.title}`).toBeGreaterThanOrEqual(FLOOR);
      }
    });
  });
});

describe('the written pieces of the sketch design', () => {
  it('handwrites a text only where the handwriting fits its measured room at TYPE.small or more, never larger than it was measured', () => {
    for (const text of TEXTS) {
      for (const [size, font] of [[TYPE.small, 'mono'], [TYPE.technical, 'mono'], [TYPE.callout, 'latin']] as const) {
        const set = handSetting(text, size, font, 700);
        expect(set.size, text).toBeLessThanOrEqual(size);
        expect(textWidth(text, set.size, set.metrics), text).toBeLessThanOrEqual(textWidth(text, size, font) + 0.01);
        if (set.hand) expect(set.size, text).toBeGreaterThanOrEqual(HAND_LEAST);
        else expect(set, text).toMatchObject({size, metrics: font});
      }
    }
    // Capitals are wider in the handwriting than in the technical font: those few are written as they were measured.
    expect(handSetting('MCP', TYPE.small, 'mono', 700).hand).toBe(false);
    expect(handSetting('tools/list', TYPE.small, 'mono', 700).hand).toBe(true);
    // Rows that are shown together are set alike: one that cannot be handwritten keeps all of them as they were measured.
    expect(handSetting('tools', ROW_SIZE, 'mono', 500, ['tools', 'MCP']).hand).toBe(false);
  });

  const messageBox = (text: string): Box => {
    const layout = layoutDiagram({rows: [['a'], ['b']]}, STAGE);
    return messageLabelBox(route(layout.boxes.a!, layout.boxes.b!, layout.routeStyle), 0.5, text, STAGE);
  };

  it('draws the label of a message inside its box, its words in the handwriting where it fits', () => {
    const drawing = design();
    for (const text of TEXTS) {
      const box = messageBox(text);
      for (const frame of BOILS) {
        clock.frame = frame;
        const html = render(React.createElement('svg', null, React.createElement(drawing.MessageLabel, {box, text, color: theme.colors.pink, opacity: 1, seed: 7})));
        expect(html, text).toContain(`translate(${(box.cx - box.w / 2).toFixed(1)}, ${(box.cy - box.h / 2).toFixed(1)})`);
        expect(html, text).not.toMatch(/box-shadow|filter/);
        expect(reachPast(pathsIn(html), box.w, box.h), text).toBeLessThanOrEqual(0);
        const [line] = textsIn(html);
        expect(line!.text).toBe(text);
        expect(line!.size).toBeLessThanOrEqual(TYPE.technical);
        expectInside(line!, box.w, box.h, textWidth(text, TYPE.technical, 'mono'), text);
      }
    }
  });

  it('draws the label of an arrow inside its box', () => {
    const drawing = design();
    const layout = layoutDiagram({rows: [['a', 'b']]}, STAGE);
    const curve = route(layout.boxes.a!, layout.boxes.b!, layout.routeStyle);
    for (const text of TEXTS) {
      const box = edgeLabelBox(curve, text);
      const html = render(React.createElement('svg', null, React.createElement(drawing.ArrowLabel, {box, text, seed: 3})));
      expect(reachPast(pathsIn(html), box.w, box.h), text).toBeLessThanOrEqual(0);
      const [line] = textsIn(html);
      expect(line!.size).toBeLessThanOrEqual(TYPE.small);
      expectInside(line!, box.w, box.h, textWidth(text, TYPE.small, 'mono'), text);
    }
  });

  it('draws the label of a message in a sequence inside its pill, at every size the layout sets it', () => {
    const drawing = design();
    for (const size of [TYPE.small, 28, TYPE.technical]) {
      for (const h of [size + 11, size + 18]) {
        for (const text of TEXTS) {
          const box = {cx: 500, cy: 800, w: textWidth(text, size, 'mono') + size * 1.1, h};
          for (const fresh of [0, 1]) {
            const html = render(React.createElement('svg', null, React.createElement(drawing.SequenceLabel, {box, text, color: theme.colors.violet, fontSize: size, appear: 1, fresh, seed: 5})));
            expect(reachPast(pathsIn(html), box.w, box.h), `${text} at ${size}`).toBeLessThanOrEqual(0);
            const [line] = textsIn(html);
            expectInside(line!, box.w, box.h, textWidth(text, size, 'mono'), `${text} at ${size} in ${h}`);
          }
        }
      }
    }
    // A label set close to its pill's edges gets a thinner loop, or none, rather than a loop through its letters.
    const standard = labelLoop(48, 30);
    const thin = labelLoop(41, 30);
    expect(standard).not.toBeNull();
    expect(thin).not.toBeNull();
    expect(thin!.width).toBeLessThan(standard!.width);
    expect(labelLoop(36, 30)).toBeNull();
  });

  it('draws a badge inside the box the layout gives it on its card, in white handwriting on its colour', () => {
    const drawing = design();
    const card = {cx: 400, cy: 700, w: 248, h: 200};
    for (const text of TEXTS) {
      const absolute = badgeBox(text, card);
      const box = {...absolute, cx: absolute.cx - (card.cx - card.w / 2), cy: absolute.cy - (card.cy - card.h / 2)};
      for (const appear of [0.3, 1]) {
        const html = render(React.createElement(drawing.Badge, {box, text, color: theme.colors.green, appear, dim: 0, seed: 11}));
        expect(html, text).toContain(`left:${box.cx - box.w / 2}px;top:${box.cy - box.h / 2}px`);
        expect(html, text).not.toContain('box-shadow');
        expect(reachPast(pathsIn(html), box.w, box.h), text).toBeLessThanOrEqual(0);
        // It grows into place about its middle, never past full size.
        const grow = Number(/scale\(([\d.]+)\)/.exec(html)![1]);
        expect(grow).toBeLessThanOrEqual(1);
        const [line] = textsIn(html);
        expect(line!.size).toBeLessThanOrEqual(BADGE.fontSize);
        expectInside(line!, box.w, box.h, textWidth(text, BADGE.fontSize, 'mono'), text);
      }
    }
  });

  it('draws rows of stored data inside their boxes, and sets the rows of a box alike', () => {
    const drawing = design();
    const card = {cx: 400, cy: 700, w: 248, h: 200};
    const texts = ['tools', 'resources', 'prompts'];
    const local = (b: Box): Box => ({...b, cx: b.cx - (card.cx - card.w / 2), cy: b.cy - (card.cy - card.h / 2)});
    const rows = texts.map((text, index) => ({text, appear: 1, box: local(dataRowBox(card, text, index))}));
    const html = render(React.createElement(drawing.DataRows, {rows, texts, color: theme.colors.cyan, card: {w: card.w, h: card.h}, dim: 0, seed: 4}));
    expect(html).not.toContain('box-shadow');
    const groups = Array.from(html.matchAll(/<g transform="translate\(([-\d.]+), ([-\d.]+)\)"[^>]*>(.*?)<\/g>/g));
    expect(groups.length).toBe(rows.length);
    groups.forEach((group, index) => {
      const box = rows[index]!.box;
      expect(Number(group[1])).toBeCloseTo(box.cx - box.w / 2, 1);
      expect(Number(group[2])).toBeCloseTo(box.cy - box.h / 2, 1);
      expect(reachPast(pathsIn(group[3]!), box.w, box.h), texts[index]).toBeLessThanOrEqual(0);
      const [line] = textsIn(group[3]!);
      expectInside(line!, box.w, box.h, textWidth(texts[index]!, ROW_SIZE, 'mono'), texts[index]!);
    });
    // All three in one face: "prompts" is a little wider in the handwriting, so none of them is handwritten.
    expect(new Set(textsIn(html).map((line) => line.family)).size).toBe(1);
  });

  it('draws a tick or a cross inside the square it is given at every size it lands at', () => {
    const drawing = design();
    for (const type of ['ok', 'fail'] as const) {
      for (const strength of [0.2, 0.5, 0.8, 1]) {
        const size = markSize(strength);
        const box = {cx: -8, cy: 208, w: size, h: size};
        for (const frame of BOILS) {
          clock.frame = frame;
          const html = render(React.createElement(drawing.Mark, {type, strength, box, seed: 21}));
          expect(html).toContain(`left:${box.cx - size / 2}px;top:${box.cy - size / 2}px`);
          expect(html).not.toContain('box-shadow');
          expect(reachPast(pathsIn(html), size, size), `${type} ${strength}`).toBeLessThanOrEqual(0);
        }
      }
    }
  });

  it('draws a note inside the box the layout gives it, handwritten no wider and no larger than it was measured', () => {
    const drawing = design();
    const maxWidth = calloutMaxWidth(STAGE);
    for (const text of ['Single point of failure', 'Host to LLM: not defined by MCP', 'Server only sees tools/call', 'The model stays in the host', 'WWWWWWWWWWWWWWWWWWWW', 'ok']) {
      const anchor = {cx: 500, cy: 900, w: 248, h: 200};
      for (const box of [noteBox(text, anchor, STAGE), noteBox(text, undefined, STAGE)]) {
        const html = render(React.createElement(drawing.Note, {text, box, color: theme.colors.amber, appear: 1, maxWidth, seed: 9}));
        expect(html, text).toContain(`left:${box.cx - box.w / 2}px;top:${box.cy - box.h / 2}px;width:${box.w}px;height:${box.h}px`);
        expect(html, text).not.toContain('box-shadow');
        expect(reachPast(pathsIn(html), box.w, box.h), text).toBeLessThanOrEqual(0);
        const style = /<div style="([^"]*padding:[^"]*)">/.exec(html)![1]!;
        const size = Number(/font-size:([\d.]+)px/.exec(style)![1]);
        const family = /font-family:([^;]*)/.exec(style)![1]!.replace(/&quot;/g, '"');
        const measured = calloutFontSize(text, maxWidth);
        expect(size, text).toBeLessThanOrEqual(measured);
        if (family === theme.display!.family) {
          expect(size, text).toBeGreaterThanOrEqual(HAND_LEAST);
          expect(textWidth(text, size, 'shantell'), text).toBeLessThanOrEqual(Math.min(textWidth(text, measured, 'latin'), box.w - CALLOUT_CHROME) + 0.01);
          // One line of it fits the height too.
          expect(size * 1.15, text).toBeLessThanOrEqual(box.h);
        }
      }
    }
  });

  it('keeps every text it writes legible on what it is written on', () => {
    const channels = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
    const luminance = (hex: string): number => {
      const [r, g, b] = channels(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string): number => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
      return (light + 0.05) / (dark + 0.05);
    };
    // Notes, message labels and their loops are written in their colour on clean board (`chip`), badges in white on
    // their colour, rows in ink on clean board, arrow labels in quiet grey on the board.
    for (const name of COLORS) {
      const color = theme.colors[name];
      expect(contrast(color, theme.chip), `${name} writing on clean board`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.onColor, color), `white on a ${name} badge`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(theme.text, theme.chip)).toBeGreaterThanOrEqual(7);
    expect(contrast(theme.textDim, theme.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme.textCalm, theme.chip)).toBeGreaterThanOrEqual(4.5);
    // What each piece writes in is what this checks.
    const drawing = design();
    const svg = (element: React.ReactElement): string => render(React.createElement('svg', null, element));
    expect(textsIn(svg(React.createElement(drawing.ArrowLabel, {box: {cx: 100, cy: 100, w: 120, h: 42}, text: 'hello', seed: 1})))[0]).toBeDefined();
    expect(svg(React.createElement(drawing.ArrowLabel, {box: {cx: 100, cy: 100, w: 120, h: 42}, text: 'hello', seed: 1}))).toContain(`fill="${theme.textDim}"`);
    expect(svg(React.createElement(drawing.MessageLabel, {box: {cx: 100, cy: 100, w: 160, h: 48}, text: 'hello', color: theme.colors.amber, opacity: 1, seed: 1}))).toContain(`fill="${theme.colors.amber}"`);
    expect(render(React.createElement(drawing.Badge, {box: {cx: 100, cy: 100, w: 120, h: 39}, text: 'hello', color: theme.colors.amber, appear: 1, dim: 0, seed: 1}))).toContain(`fill="${theme.onColor}"`);
  });
});
