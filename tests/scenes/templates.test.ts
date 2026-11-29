/**
 * Templates: that each one is complete and legible, and that switching between
 * them changes what the drawing code reads.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND, TEMPLATE_IDS} from '../../src/core/brand';
import type {ColorName} from '../../src/core/storyboard';
import {DESIGNS, design} from '../../src/video/design';
import {labelSetting} from '../../src/video/kit/NodeCard';
import {pop} from '../../src/video/kit/anim';
import {entrance} from '../../src/video/kit/entrance';
import {canDraw, textWidth} from '../../src/video/kit/text';
import {TEMPLATES} from '../../src/video/templates';
import {midnight} from '../../src/video/templates/midnight';
import {labelInk, labelSurfaces} from '../../src/video/templates/surfaces';
import {COLOR_HEX, accentColor, applyTemplate, borderStrength, cardFill, shadowColor, theme} from '../../src/video/theme';

afterEach(() => applyTemplate(DEFAULT_BRAND.template));

const HEX = /^#[0-9A-Fa-f]{6}$/;
const channels = (hex: string): [number, number, number] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number];

/** Relative luminance and contrast ratio as WCAG defines them. */
const luminance = (hex: string): number => {
  const [r, g, b] = channels(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

/** Hue in degrees, 0 = red, 120 = green. */
const hue = (hex: string): number => {
  const [r, g, b] = channels(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

const NAMES: ColorName[] = ['cyan', 'violet', 'amber', 'green', 'red', 'pink', 'blue', 'slate'];

describe('templates', () => {
  it('has one for every name a channel can choose, and the default is one of them', () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual([...TEMPLATE_IDS].sort());
    for (const id of TEMPLATE_IDS) expect(TEMPLATES[id].id).toBe(id);
    expect(TEMPLATE_IDS).toContain(DEFAULT_BRAND.template);
    expect(new Set(TEMPLATE_IDS.map((id) => TEMPLATES[id].title)).size).toBe(TEMPLATE_IDS.length);
  });

  it('is described in the README the way it describes itself', () => {
    // The owner chooses from that table, so it has to say what the template does now.
    const readme = fs.readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
    for (const id of TEMPLATE_IDS) expect(readme, id).toContain(`| \`${id}\` | ${TEMPLATES[id].about.replace(/\.$/, '')}`);
  });

  for (const id of TEMPLATE_IDS) {
    const look = TEMPLATES[id];
    describe(look.title, () => {
      it('gives every colour as six-digit hex, since they are mixed and faded by channel', () => {
        for (const name of NAMES) expect(look.colors[name], name).toMatch(HEX);
        for (const key of ['bg', 'bgSoft', 'panel', 'panelTop', 'chip', 'neutral', 'text', 'textDim', 'textCalm', 'onColor', 'spark'] as const) expect(look[key], key).toMatch(HEX);
        expect(look.shadowRgb).toMatch(/^\d{1,3}, \d{1,3}, \d{1,3}$/);
        expect(look.title.length).toBeGreaterThan(2);
        expect(look.about.length).toBeGreaterThan(20);
      });

      it('keeps text readable on everything it is written on', () => {
        // The title on the background, notes and stored rows on chips.
        for (const surface of [look.bg, look.bgSoft, look.chip]) {
          expect(contrast(look.text, surface), `text on ${surface}`).toBeGreaterThanOrEqual(7);
          expect(contrast(look.textCalm, surface), `calm text on ${surface}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(look.textDim, surface), `dim text on ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
        // The label of a box, on whatever this look writes it on, for a box of every colour.
        for (const name of NAMES) {
          for (const surface of labelSurfaces(look, look.colors[name])) {
            // On a panel the label is ordinary text; on a colour it is large bold type, which needs less.
            expect(contrast(labelInk(look), surface), `label of a ${name} box on ${surface}`).toBeGreaterThanOrEqual(look.card.surface === 'panel' ? 7 : 4.5);
            if (look.card.surface !== 'color') expect(contrast(look.textDim, surface), `second line of a ${name} box on ${surface}`).toBeGreaterThanOrEqual(4.5);
          }
        }
      });

      it('keeps every colour visible as a border, an icon and an arrow, and readable as the text of a label', () => {
        for (const name of NAMES) {
          const color = look.colors[name];
          if (look.outline === null) {
            // Arrows and dots on the background, borders and icons on a card: graphics need 3 to 1.
            for (const surface of [look.bg, look.bgSoft, ...(look.card.surface === 'panel' ? [look.panel, look.panelTop] : [])]) {
              expect(contrast(color, surface), `${name} on ${surface}`).toBeGreaterThanOrEqual(3);
            }
          } else {
            // Every shape is outlined: it is the outline that has to stand out, from the shape and from the background.
            expect(contrast(look.outline, color), `the outline around ${name}`).toBeGreaterThanOrEqual(3);
          }
          // The label of a travelling message: in the message's colour on a chip, or in `onColor` on a chip of that colour.
          if (look.chips.fill === 'plain') expect(contrast(color, look.chip), `${name} as text on a chip`).toBeGreaterThanOrEqual(4.5);
          // A badge is text on a chip filled with the colour, in every look.
          expect(contrast(look.onColor, color), `text on a ${name} badge`).toBeGreaterThanOrEqual(4.5);
        }
        if (look.outline !== null) {
          expect(look.outline).toMatch(HEX);
          for (const surface of [look.bg, look.bgSoft, look.chip]) expect(contrast(look.outline, surface), `the outline on ${surface}`).toBeGreaterThanOrEqual(3);
        }
      });

      it('keeps red for failure and green for success, and no two colours alike', () => {
        const red = hue(look.colors.red);
        expect(red >= 335 || red <= 25, `red is at ${red.toFixed(0)} degrees`).toBe(true);
        const green = hue(look.colors.green);
        expect(green >= 90 && green <= 170, `green is at ${green.toFixed(0)} degrees`).toBe(true);
        // Far enough apart, in at least one channel, to be told from one another at a glance.
        for (let i = 0; i < NAMES.length; i++) {
          for (let j = i + 1; j < NAMES.length; j++) {
            const a = channels(look.colors[NAMES[i]!]);
            const b = channels(look.colors[NAMES[j]!]);
            const apart = Math.max(...a.map((c, k) => Math.abs(c - b[k]!)));
            expect(apart, `${NAMES[i]} and ${NAMES[j]}`).toBeGreaterThan(0.12);
          }
        }
      });

      it('has a shape and a motion the drawing code knows', () => {
        expect(look.card.radius).toBeGreaterThanOrEqual(0);
        expect(look.card.radius).toBeLessThanOrEqual(40);
        expect(look.card.border).toBeGreaterThanOrEqual(0);
        expect(look.card.border).toBeLessThanOrEqual(6);
        expect(['gradient', 'outline']).toContain(look.card.fill);
        expect(['panel', 'color', 'tint']).toContain(look.card.surface);
        expect(look.card.tint).toBeGreaterThanOrEqual(0);
        expect(look.card.tint).toBeLessThanOrEqual(1);
        expect(look.chips.round).toBeGreaterThanOrEqual(0);
        expect(look.chips.round).toBeLessThanOrEqual(2);
        expect(look.chips.border).toBeGreaterThan(0);
        expect(look.chips.drop).toBeGreaterThanOrEqual(0);
        expect(look.chips.drop).toBeLessThanOrEqual(8);
        // Lines thick enough to see on a phone and thin enough not to swallow the labels that ride on them.
        expect(look.stroke.width).toBeGreaterThanOrEqual(2.5);
        expect(look.stroke.width).toBeLessThanOrEqual(8);
        expect(look.stroke.head).toBeGreaterThanOrEqual(0.8);
        expect(look.stroke.head).toBeLessThanOrEqual(1.6);
        expect(['pop', 'rise', 'fade', 'wipe', 'snap']).toContain(look.motion.entrance);
        expect(look.card.rest).toBeGreaterThanOrEqual(0.5);
        expect(look.card.rest).toBeLessThanOrEqual(1);
        if (look.accent !== null) expect(NAMES).toContain(look.accent);
        expect(['dot', 'ring', 'square']).toContain(look.motion.packet);
        expect(look.shadow).toBeGreaterThanOrEqual(0);
        expect(look.shadow).toBeLessThanOrEqual(1);
        expect(look.glow).toBeGreaterThanOrEqual(0);
        expect(look.glow).toBeLessThanOrEqual(1.2);
      });
    });
  }
});

describe('applyTemplate', () => {
  it('starts on the default template, which is the look the project began with', () => {
    expect(theme.id).toBe('midnight');
    expect(theme.bg).toBe(midnight.bg);
    expect(COLOR_HEX).toEqual(midnight.colors);
    expect(theme.ok).toBe(midnight.colors.green);
    expect(theme.fail).toBe(midnight.colors.red);
    expect(shadowColor(0.55)).toBe('rgba(0, 0, 0, 0.55)');
  });

  it('switches the theme and the colour names in place, so code that imported them sees the change', () => {
    const colours = COLOR_HEX;
    const before = theme;
    applyTemplate('paper');
    expect(theme).toBe(before);
    expect(COLOR_HEX).toBe(colours);
    expect(theme.id).toBe('paper');
    expect(theme.bg).toBe(TEMPLATES.paper.bg);
    expect(COLOR_HEX.red).toBe(TEMPLATES.paper.colors.red);
    expect(theme.fail).toBe(TEMPLATES.paper.colors.red);
    expect(theme.card).toEqual(TEMPLATES.paper.card);
    // The fonts are the same in every template: every label was fitted with their widths.
    expect(theme.fontLatin).toContain('Anek Latin');
  });

  it('never alters the templates themselves, and falls back to the default for a name it does not know', () => {
    applyTemplate('terminal');
    theme.card.radius = 99;
    COLOR_HEX.red = '#000000';
    expect(TEMPLATES.terminal.card.radius).not.toBe(99);
    expect(TEMPLATES.terminal.colors.red).not.toBe('#000000');
    applyTemplate('nonsense' as never);
    expect(theme.id).toBe('midnight');
    applyTemplate(undefined);
    expect(theme.id).toBe('midnight');
  });

  it('changes how things arrive', () => {
    // A bouncy template overshoots on the way in; a calm one never passes 1.
    const peak = (): number => Math.max(...Array.from({length: 40}, (_, frame) => pop(frame, 0)));
    applyTemplate('midnight');
    expect(peak()).toBeGreaterThan(1.02);
    expect(entrance(0.5)).toEqual({opacity: 0.5, scale: 0.55 + 0.45 * 0.5, rise: 0, rotate: 0, clip: undefined});
    // Slides up into place.
    applyTemplate('paper');
    expect(peak()).toBeLessThanOrEqual(1.0001);
    expect(pop(40, 0)).toBeCloseTo(1, 2);
    expect(entrance(0.5).scale).toBe(1);
    expect(entrance(0.5).rise).toBeGreaterThan(0);
    expect(entrance(1).rise).toBe(0);
    // Is drawn from left to right, at full size and strength, and is left unclipped once it is whole.
    applyTemplate('blueprint');
    expect(entrance(0)).toMatchObject({opacity: 0, scale: 1, rise: 0});
    expect(entrance(0.5)).toMatchObject({opacity: 1, scale: 1});
    expect(entrance(0.5).clip).toMatch(/^inset\(-40px \d+(\.\d+)?% -40px -40px\)$/);
    expect(entrance(1)).toEqual({opacity: 1, scale: 1, rise: 0, rotate: 0, clip: undefined});
    // Comes on in two steps, never at an in-between size.
    applyTemplate('terminal');
    expect([0, 0.1, 0.3, 0.6, 1].map((a) => entrance(a).opacity)).toEqual([0, 0, 0.5, 1, 1]);
    expect(entrance(0.3).scale).toBe(1);
  });

  it('lets a template lead with a colour of its own, and leaves it to the channel otherwise', () => {
    applyTemplate('midnight');
    expect(accentColor('pink')).toBe(midnight.colors.pink);
    applyTemplate('terminal');
    expect(accentColor('pink')).toBe(TEMPLATES.terminal.colors.green);
  });

  it('draws the border of a resting card as strong as the template says, and at full strength when it glows', () => {
    applyTemplate('midnight');
    expect(borderStrength(0)).toBe(0.55);
    expect(borderStrength(1)).toBeCloseTo(1, 10);
    applyTemplate('blueprint');
    expect(borderStrength(0)).toBe(TEMPLATES.blueprint.card.rest);
    expect(borderStrength(1)).toBeCloseTo(1, 10);
  });

  it('draws cards filled or as outlines', () => {
    applyTemplate('midnight');
    expect(cardFill()).toBe(`linear-gradient(165deg, ${midnight.panelTop} 0%, ${midnight.panel} 100%)`);
    applyTemplate('blueprint');
    expect(cardFill()).toContain('rgba(');
  });
});

describe('designs', () => {
  const PIECES = [
    'Backdrop',
    'Header',
    'Hook',
    'EndCard',
    'CardShell',
    'CardIcon',
    'cardInk',
    'Wire',
    'Packet',
    'SequenceArrow',
    'GroupFrame',
    'lineLayer',
    'entrance',
    'Note',
    'ArrowLabel',
    'MessageLabel',
    'SequenceLabel',
    'Badge',
    'DataRows',
    'Mark',
  ] as const;

  it('has drawing code for every look, complete', () => {
    for (const id of TEMPLATE_IDS) {
      const drawing = DESIGNS[TEMPLATES[id].design];
      expect(drawing, id).toBeDefined();
      for (const piece of PIECES) expect(typeof drawing[piece], `${id}.${piece}`).toBe('function');
    }
  });

  it('follows the template in use', () => {
    applyTemplate('midnight');
    expect(design()).toBe(DESIGNS.classic);
    applyTemplate('paper');
    expect(design()).toBe(DESIGNS.classic);
    for (const id of TEMPLATE_IDS) {
      applyTemplate(id);
      expect(design()).toBe(DESIGNS[TEMPLATES[id].design]);
    }
  });

  it('draws the first design\'s notes, labels, badges, rows and marks exactly as before they were pieces of a design', () => {
    // Fingerprints of the markup of each piece in each look of the first design, with the props below. They were
    // taken when the pieces were moved out of the scenes and NodeCard, after checking that every scene type, at
    // every seventh frame of the storyboards and fixtures, drew the same markup before and after the move. A change
    // to how the first design draws one of these pieces changes its fingerprint: update it only on purpose.
    const FINGERPRINTS: Record<string, string> = {
      midnight: 'f2d49dc12551abd5',
      paper: '6cae10c96df28ab6',
      blueprint: 'f08aa537c24a99a4',
      sunset: '80a31fac471305e8',
      terminal: 'ab573f703107808e',
    };
    const classic = DESIGNS.classic;
    for (const id of TEMPLATE_IDS.filter((name) => TEMPLATES[name].design === 'classic')) {
      applyTemplate(id);
      const svg = (element: React.ReactElement): string => renderToStaticMarkup(React.createElement('svg', null, element));
      const html = [
        renderToStaticMarkup(React.createElement(classic.Note, {text: 'Single point of failure', box: {cx: 496, cy: 1432, w: 520, h: 75.6}, color: '#ff5d73', appear: 0.7, maxWidth: 856, seed: 1})),
        svg(React.createElement(classic.ArrowLabel, {box: {cx: 400, cy: 900, w: 70.8, h: 42}, text: 'MCP', seed: 2})),
        svg(React.createElement(classic.MessageLabel, {box: {cx: 336, cy: 1078.3, w: 208, h: 48}, text: 'tools/list', color: '#e879f9', opacity: 0.8, seed: 3})),
        svg(React.createElement(classic.SequenceLabel, {box: {cx: 496, cy: 645, w: 357, h: 47}, text: 'get_weather(Paris)', color: '#a78bfa', fontSize: 30, appear: 1.04, fresh: 0.4, seed: 4})),
        renderToStaticMarkup(React.createElement(classic.Badge, {box: {cx: 200, cy: -2, w: 132, h: 39.2}, text: 'host only', color: '#4ade80', appear: 0.9, dim: 0.3, seed: 5})),
        renderToStaticMarkup(
          React.createElement(classic.DataRows, {
            rows: [
              {text: 'tools', appear: 1, box: {cx: 124, cy: 228.5, w: 106, h: 41}},
              {text: 'prompts', appear: 0.5, box: {cx: 124, cy: 273.5, w: 137.2, h: 41}},
            ],
            texts: ['tools', 'prompts'],
            color: '#22d3ee',
            card: {w: 248, h: 200},
            dim: 0.2,
            seed: 6,
          }),
        ),
        renderToStaticMarkup(React.createElement(classic.Mark, {type: 'fail', strength: 0.7, box: {cx: -8, cy: 208, w: 61, h: 61}, seed: 7})),
        renderToStaticMarkup(React.createElement(classic.Mark, {type: 'ok', strength: 1, box: {cx: 240, cy: 208, w: 66, h: 66}, seed: 8})),
      ].join('\n');
      expect(crypto.createHash('sha1').update(html).digest('hex').slice(0, 16), id).toBe(FINGERPRINTS[id]);
    }
  });

  it('brings a box in whole: at the end of its entrance nothing is left of the way in', () => {
    for (const id of TEMPLATE_IDS) {
      applyTemplate(id);
      const {opacity, scale, rise, rotate, clip} = design().entrance(1);
      expect({opacity, scale, rise, rotate, clip}, id).toEqual({opacity: 1, scale: 1, rise: 0, rotate: 0, clip: undefined});
      expect(design().entrance(0).opacity, id).toBe(0);
    }
  });

  it('gives a box ink for every state', () => {
    for (const id of TEMPLATE_IDS) {
      applyTemplate(id);
      for (const failed of [0, 1]) {
        const ink = design().cardInk({color: TEMPLATES[id].colors.cyan, failed, energy: 0});
        for (const key of ['label', 'sub', 'icon'] as const) expect(ink[key].length, `${id}.${key}`).toBeGreaterThan(3);
      }
    }
  });

  it('can set the usual titles in its display face, and measures them', () => {
    for (const id of TEMPLATE_IDS) {
      const face = TEMPLATES[id].display;
      if (!face) continue;
      for (const title of ['Load Balancing', 'What Is MCP?', 'Host, Client, Server', 'How a Tool Call Flows', 'Evals for Tool Calls', 'Consistent Hashing 101']) {
        expect(canDraw(title, face.metrics), `${id}: ${title}`).toBe(true);
        expect(textWidth(title, 80, face.metrics)).toBeGreaterThan(100);
      }
      expect(face.family).toContain('"Anek Latin"');
    }
  });

  it('never draws a label wider in its own face than the label was fitted', () => {
    const labels = ['Load Balancer', 'Server 1', 'MCP Server', 'Users', 'cancel_order', 'Eval Tasks', 'WWWW MMMM', 'iiii llll', 'Chat App', 'Host', 'A', '0123456789'];
    for (const id of TEMPLATE_IDS) {
      applyTemplate(id);
      const face = TEMPLATES[id].labelFace;
      for (const label of labels) {
        const lines = label.split(' ');
        const drawn = labelSetting(lines, 40);
        if (!face) {
          expect(drawn).toEqual({fontFamily: '"Anek Latin", sans-serif', fontWeight: 700, fontSize: 40});
          continue;
        }
        expect(drawn.fontSize, `${id}: ${label}`).toBeLessThanOrEqual(40 * face.max + 1e-9);
        for (const line of lines) expect(textWidth(line, drawn.fontSize, face.metrics), `${id}: ${line}`).toBeLessThanOrEqual(textWidth(line, 40, 'latin') + 0.01);
      }
      if (face) {
        // A label the face cannot draw whole stays in the label font, so no line mixes two faces.
        expect(labelSetting(['a\u2215b'], 40).fontFamily === face.family).toBe(canDraw('a\u2215b', face.metrics));
      }
    }
  });
});
