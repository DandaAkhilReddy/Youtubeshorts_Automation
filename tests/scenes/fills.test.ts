/**
 * The filled pictures of a look with `fills` (src/video/templates/fills.ts, src/video/design/sketch/fill.ts): every kind
 * has a role, every fill keeps the label and the second line readable however it is lit, the numbered badges a message
 * carries count the messages of a scene in the order they go (src/video/scenes/order.ts), and a group's title sits on
 * a tab. A look without fills draws exactly as before.
 */
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {NODE_KINDS, type ColorName} from '../../src/core/storyboard';
import {shellInk} from '../../src/video/design/sketch/fill';
import {SketchGroupFrame, groupTab} from '../../src/video/design/sketch/GroupFrame';
import {STEP_BADGE, STEP_REACH, SketchPacket, stepInk} from '../../src/video/design/sketch/Packet';
import {groupTitleBox} from '../../src/video/scenes/diagram/layout';
import {LEAST_NUMBERED, againstArrow, pathHops, stepOrder} from '../../src/video/scenes/order';
import {FILL_ROLE, litFill, restFill, vivid} from '../../src/video/templates/fills';
import {TEMPLATES} from '../../src/video/templates';
import {mix} from '../../src/video/templates/surfaces';
import {COLOR_HEX, KIND_COLOR, applyTemplate, theme} from '../../src/video/theme';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => ({...(await importOriginal<typeof import('remotion')>()), useCurrentFrame: () => clock.frame}));

beforeAll(() => applyTemplate('sketch'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));

const COLOR_NAMES = Object.keys(TEMPLATES.sketch.colors) as ColorName[];
const channels = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
const luminance = (hex: string): number => {
  const [r, g, b] = channels(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

describe('the fill tokens', () => {
  it('belong to the Sketch look only: the first design and the dark board keep outlines on a wash', () => {
    for (const [id, look] of Object.entries(TEMPLATES)) {
      if (id === 'sketch') expect(look.fills, id).not.toBeNull();
      else expect(look.fills, id).toBeNull();
    }
  });

  it('are hex colours and shares from 0 to 1, with a database warm yellow and its top lighter', () => {
    const fills = TEMPLATES.sketch.fills!;
    const colours = [...Object.values(fills.body), fills.lid, fills.outline, ...Object.values(fills.step), ...Object.values(fills.group)];
    for (const colour of colours) expect(colour).toMatch(/^#[0-9A-Fa-f]{6}$/);
    for (const share of [fills.own, fills.lit]) expect(share >= 0 && share <= 1, String(share)).toBe(true);
    expect(fills.weight).toBeGreaterThanOrEqual(1);
    const [r, g, b] = channels(fills.body.data) as [number, number, number];
    expect(r > b && g > b && r >= g, 'data is a warm yellow').toBe(true);
    expect(luminance(fills.lid)).toBeGreaterThan(luminance(fills.body.data));
  });

  it('give every kind a role', () => {
    for (const kind of NODE_KINDS) expect(Object.keys(TEMPLATES.sketch.fills!.body), kind).toContain(FILL_ROLE[kind]);
  });

  it('keep the label and the second line readable on every fill, at rest, in a colour of its own and lit by any colour', () => {
    const look = TEMPLATES.sketch;
    const fills = look.fills!;
    const kindColor = (kind: (typeof NODE_KINDS)[number]): string => look.colors[KIND_COLOR[kind]];
    const rests = [...NODE_KINDS.map((kind) => restFill(fills, kind, kindColor(kind), kindColor, look.panel)), ...COLOR_NAMES.map((name: ColorName) => restFill(fills, null, look.colors[name], kindColor, look.panel))];
    for (const rest of rests) {
      for (const lit of [0, 0.5, 1]) {
        for (const name of COLOR_NAMES) {
          const surface = litFill(fills, rest, look.colors[name], lit, look.panel);
          expect(contrast(look.text, surface), `label on ${surface}`).toBeGreaterThanOrEqual(7);
          expect(contrast(look.textDim, surface), `second line on ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('keep the number of a step badge, the title on its tab and the outline against the board readable', () => {
    const look = TEMPLATES.sketch;
    const fills = look.fills!;
    expect(contrast(fills.step.number, fills.step.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(fills.step.replyNumber, fills.step.reply)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(fills.group.ink, fills.group.fill)).toBeGreaterThanOrEqual(7);
    expect(contrast(fills.outline, look.bg)).toBeGreaterThanOrEqual(7);
    for (const body of Object.values(fills.body)) expect(contrast(fills.outline, body), body).toBeGreaterThanOrEqual(7);
  });
});

describe('the ink of a filled box', () => {
  it('fills a box in its kind colour by its role, outlines it in the dark ink, and fills a coloured one with a pale share of its colour', () => {
    const fills = theme.fills!;
    const db = shellInk({kind: 'database', color: COLOR_HEX[KIND_COLOR.database], glowColor: COLOR_HEX.blue, glow: 0, changed: 0, failed: 0});
    expect(db).toEqual({filled: true, body: fills.body.data, line: fills.outline});
    const own = shellInk({kind: 'cloud', color: COLOR_HEX.violet, glowColor: COLOR_HEX.violet, glow: 0, changed: 0, failed: 0});
    expect(own.body).toBe(mix(theme.panel, COLOR_HEX.violet, fills.own));
    const lit = shellInk({kind: 'database', color: COLOR_HEX[KIND_COLOR.database], glowColor: COLOR_HEX.green, glow: 1, changed: 0, failed: 0});
    expect(lit.body).toBe(mix(fills.body.data, vivid(fills.body.data), fills.lit));
    const down = shellInk({kind: 'database', color: COLOR_HEX[KIND_COLOR.database], glowColor: COLOR_HEX.blue, glow: 0, changed: 0, failed: 1});
    expect(down.line).not.toBe(fills.outline);
  });

  it('is the wash and marker of its own colour in a look without fills', () => {
    applyTemplate('blackboard');
    try {
      const ink = shellInk({kind: 'database', color: COLOR_HEX.violet, glowColor: COLOR_HEX.violet, glow: 0, changed: 0, failed: 0});
      expect(ink.filled).toBe(false);
      expect(ink.line).toBe(COLOR_HEX.violet);
    } finally {
      applyTemplate('sketch');
    }
  });
});

describe('the order of the messages of a scene', () => {
  const send = (frame: number, ...path: string[]) => ({frame, hops: pathHops(path)});
  const quiet = (frame: number) => ({frame, hops: []});

  it('numbers the steps that send, in the order they go, skipping those that send nothing', () => {
    const order = stepOrder([quiet(0), send(30, 'a', 'b'), quiet(40), send(90, 'b', 'c', 'd'), send(60, 'c', 'd')]);
    expect([...order.entries()].sort((x, y) => x[0] - y[0])).toEqual([
      [1, {n: 1, reply: false}],
      [3, {n: 3, reply: false}],
      [4, {n: 2, reply: false}],
    ]);
  });

  it('gives steps that go on one cue one number: they go together', () => {
    const order = stepOrder([send(10, 'x', 'y'), send(30, 'a', 'b'), send(30, 'c', 'd'), send(50, 'e', 'f')]);
    expect([0, 1, 2, 3].map((index) => order.get(index)!.n)).toEqual([1, 2, 2, 3]);
  });

  it('makes nothing a reply by a message of the same moment', () => {
    const order = stepOrder([send(30, 'a', 'b'), send(30, 'b', 'a')]);
    expect(order.get(1)).toEqual({n: 1, reply: false});
  });

  it('takes a reply as the caller says it is, whatever went before it in the scene', () => {
    const order = stepOrder([{...send(0, 'srv', 'chat'), reply: true}, {...send(20, 'chat', 'srv'), reply: false}]);
    expect(order.get(0)).toEqual({n: 1, reply: true});
    expect(order.get(1)).toEqual({n: 2, reply: false});
  });

  it('calls a hop against the way its arrow was drawn a reply, in any scene, and leaves an arrow drawn both ways to the scene', () => {
    const edges = [{from: 'chat', to: 'srv'}, {from: 'you', to: 'chat'}];
    expect(againstArrow(['srv', 'chat'], edges)).toBe(true);
    expect(againstArrow(['chat', 'srv'], edges)).toBe(false);
    expect(againstArrow(['chat', 'you'], edges)).toBe(true);
    expect(againstArrow(['srv', 'db'], edges)).toBeUndefined();
    expect(againstArrow(['a', 'b'], [{from: 'a', to: 'b'}, {from: 'b', to: 'a'}])).toBeUndefined();
  });

  it('marks a message that comes back along an arrow an earlier one went out by as a reply', () => {
    const order = stepOrder([send(0, 'you', 'app', 'server'), send(50, 'server', 'app'), send(80, 'app', 'db')]);
    expect(order.get(1)).toEqual({n: 2, reply: true});
    expect(order.get(2)).toEqual({n: 3, reply: false});
  });

  it(`numbers nothing in a scene of fewer than ${LEAST_NUMBERED} messages`, () => {
    expect(stepOrder([send(0, 'a', 'b'), quiet(10)]).size).toBe(0);
    expect(stepOrder([]).size).toBe(0);
  });

  it('is the same on every call: worked out from the steps alone', () => {
    const steps = [send(30, 'a', 'b'), send(10, 'b', 'a'), send(20, 'c', 'a')];
    expect([...stepOrder(steps)]).toEqual([...stepOrder(steps)]);
  });
});

describe('the step badge on a message', () => {
  const at = () => ({x: 200, y: 300});

  it('writes the number on a disc that stays within the reach of a message', () => {
    const html = renderToStaticMarkup(React.createElement('svg', null, React.createElement(SketchPacket, {at, r: 13, color: COLOR_HEX.amber, step: {n: 3, reply: false}})));
    expect(html).toContain('>3</text>');
    expect(html).toContain(`fill="${theme.fills!.step.fill}"`);
    expect(STEP_REACH).toBeLessThanOrEqual(2);
    // As large as a message may be, and clear of the label riding beside it (MESSAGE_LABEL_OFFSET 28 on a radius of 13).
    expect(STEP_BADGE.radius).toBeGreaterThanOrEqual(1.75);
    expect(STEP_REACH * 13).toBeLessThan(28);
  });

  it('is a reply in its own colour, and no badge is drawn without a number or in a look without fills', () => {
    expect(stepInk({n: 2, reply: true})!.fill).toBe(theme.fills!.step.reply);
    const plain = renderToStaticMarkup(React.createElement('svg', null, React.createElement(SketchPacket, {at, r: 13, color: COLOR_HEX.amber})));
    expect(plain).not.toContain('<text');
    applyTemplate('blackboard');
    try {
      const html = renderToStaticMarkup(React.createElement('svg', null, React.createElement(SketchPacket, {at, r: 13, color: COLOR_HEX.amber, step: {n: 1, reply: false}})));
      expect(html).not.toContain('<text');
      expect(stepInk({n: 1, reply: false})).toBeNull();
    } finally {
      applyTemplate('sketch');
    }
  });
});

describe('the title tab of a group', () => {
  const box = {cx: 400, cy: 700, w: 520, h: 330};
  const tabOf = (label: string) => {
    const html = renderToStaticMarkup(React.createElement(SketchGroupFrame, {box, label, color: COLOR_HEX.slate, glow: 0, dim: 0, appear: 1, seed: 1}));
    const rect = /<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)" rx="([\d.]+)" fill="([^"]+)"/.exec(html);
    return {html, rect};
  };

  it('is a pill of the tab colour that is exactly the room the layout gives the title, so the lint sees all it covers', () => {
    for (const label of ['MCP Tools', 'AWS', 'Your laptop']) {
      const {html, rect} = tabOf(label);
      expect(rect, `a tab for ${label}`).not.toBeNull();
      const [x, y, w, h] = rect!.slice(1, 5).map(Number) as [number, number, number, number];
      const title = groupTitleBox(box, label);
      const left = box.cx - box.w / 2;
      const top = box.cy - box.h / 2;
      expect(rect![6]).toBe(theme.fills!.group.fill);
      expect(x).toBeCloseTo(title.cx - title.w / 2 - left, 0);
      expect(y).toBeCloseTo(title.cy - title.h / 2 - top, 0);
      expect(w).toBeCloseTo(title.w, 0);
      expect(h).toBeCloseTo(title.h, 0);
      expect(html).toContain(`color:${theme.fills!.group.ink}`);
    }
  });

  it('leaves the dashed frame where it is drawn without a tab', () => {
    const {html} = tabOf('MCP Tools');
    expect(html).not.toContain('translate(0 ');
  });

  it('writes the title no smaller than the smallest type, centred on the tab', () => {
    for (const label of ['MCP Tools', 'AWS']) {
      const {setting} = groupTab(box, label);
      expect(setting.fontSize).toBeGreaterThanOrEqual(26);
    }
    expect(tabOf('MCP Tools').html).toContain('justify-content:center');
  });
});
