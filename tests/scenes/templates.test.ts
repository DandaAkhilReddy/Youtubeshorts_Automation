/**
 * Templates: that each one is complete and legible, and that switching between
 * them changes what the drawing code reads.
 */
import fs from 'node:fs';
import {afterEach, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND, TEMPLATE_IDS} from '../../src/core/brand';
import type {ColorName} from '../../src/core/storyboard';
import {pop} from '../../src/video/kit/anim';
import {entrance} from '../../src/video/kit/entrance';
import {TEMPLATES} from '../../src/video/templates';
import {midnight} from '../../src/video/templates/midnight';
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
        // Labels on cards, the title on the background, notes and stored rows on chips.
        for (const surface of [look.panel, look.panelTop, look.bg, look.bgSoft, look.chip]) {
          expect(contrast(look.text, surface), `text on ${surface}`).toBeGreaterThanOrEqual(7);
          expect(contrast(look.textCalm, surface), `calm text on ${surface}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(look.textDim, surface), `dim text on ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      });

      it('keeps every colour visible as a border, an icon and an arrow, and readable as the text of a label', () => {
        for (const name of NAMES) {
          const color = look.colors[name];
          // Borders and icons on a card, arrows and dots on the background: graphics need 3 to 1.
          for (const surface of [look.panel, look.panelTop, look.bg, look.bgSoft]) expect(contrast(color, surface), `${name} on ${surface}`).toBeGreaterThanOrEqual(3);
          // The label of a travelling message is written in the message's colour on a chip.
          expect(contrast(color, look.chip), `${name} as text on a chip`).toBeGreaterThanOrEqual(4.5);
          // A badge is the other way round: text on a chip filled with the colour.
          expect(contrast(look.onColor, color), `text on a ${name} badge`).toBeGreaterThanOrEqual(4.5);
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
        expect(look.card.border).toBeGreaterThanOrEqual(2);
        expect(look.card.border).toBeLessThanOrEqual(5);
        expect(['gradient', 'outline']).toContain(look.card.fill);
        expect(['pop', 'rise', 'fade', 'wipe', 'snap']).toContain(look.motion.entrance);
        expect(look.card.rest).toBeGreaterThanOrEqual(0.5);
        expect(look.card.rest).toBeLessThanOrEqual(1);
        if (look.accent !== null) expect(NAMES).toContain(look.accent);
        expect(['dot', 'ring', 'square']).toContain(look.motion.packet);
        expect(look.shadow).toBeGreaterThanOrEqual(0);
        expect(look.shadow).toBeLessThanOrEqual(1);
        expect(look.glow).toBeGreaterThan(0);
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
    expect(entrance(0.5)).toEqual({opacity: 0.5, scale: 0.55 + 0.45 * 0.5, rise: 0, clip: undefined});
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
    expect(entrance(1)).toEqual({opacity: 1, scale: 1, rise: 0, clip: undefined});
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
