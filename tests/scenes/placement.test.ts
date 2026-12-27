/**
 * Where the small things of a diagram are drawn: the label of a travelling
 * message, the tick or cross a message leaves and the title of a group. The
 * scene draws them where the layout says, and the layout lint tests them there.
 */
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {ClassicGroupFrame} from '../../src/video/design/classic/GroupFrame';
import {MARK} from '../../src/video/kit/card';
import {pointOn, route, type Curve} from '../../src/video/kit/geometry';
import {MESSAGE_DOT_RADIUS, groupTitleBox, layoutDiagram, messageLabelBox, messageLabelShown} from '../../src/video/scenes/diagram/layout';
import {STAGE} from '../../src/video/theme';

/** Every point of a hop a frame could show, from the start to the end. */
const along = Array.from({length: 41}, (_, index) => index / 40);

/** Two rows of `count` boxes, ids a, b, c... in the top row and then on in the bottom one. */
const twoRows = (count: number): {rows: string[][]; curve: (from: string, to: string) => Curve} => {
  const ids = 'abcdefgh'.split('');
  const rows = [ids.slice(0, count), ids.slice(count, 2 * count)];
  const layout = layoutDiagram({rows}, STAGE);
  return {rows, curve: (from, to) => route(layout.boxes[from]!, layout.boxes[to]!, layout.routeStyle)};
};

describe('messageLabelBox', () => {
  const label = 'custom';
  /** Which side of its dot the label is on: 1 for the right, -1 for the left. */
  const side = (curve: Curve, t: number): number => Math.sign(messageLabelBox(curve, t, label, STAGE).cx - pointOn(curve, t).x);
  /** Whether the label is beside its dot as far as it rides from it, not held back by the edge of the stage. */
  const free = (curve: Curve, t: number): boolean => {
    const box = messageLabelBox(curve, t, label, STAGE);
    return Math.abs(Math.abs(box.cx - pointOn(curve, t).x) - (box.w / 2 + 28)) < 0.01;
  };

  it('keeps to one side of its dot for the whole of every hop between two rows', () => {
    for (const count of [2, 3, 4]) {
      const {rows, curve} = twoRows(count);
      for (const from of rows[0]!) {
        for (const to of rows[1]!) {
          for (const hop of [curve(from, to), curve(to, from)]) expect(new Set(along.map((t) => side(hop, t))).size, `${count} in a row, ${from} and ${to}`).toBe(1);
        }
      }
    }
  });

  it('takes the side on which it has room from one end of the hop to the other', () => {
    // From the first box of a row of four to the third box of the next: it arrives right of the middle of the stage,
    // where the left has more room, but at the start the left has no room for it at all.
    const hop = twoRows(4).curve('a', 'g');
    expect(hop.p1.x).toBeGreaterThan(STAGE.x + STAGE.width / 2);
    for (const t of along) {
      expect(side(hop, t), `t ${t}`).toBe(1);
      expect(free(hop, t), `t ${t}`).toBe(true);
    }
  });

  it('takes the side with more room where it arrives when both sides have room the whole way', () => {
    const hop = twoRows(2).curve('a', 'c');
    expect(along.every((t) => free(hop, t))).toBe(true);
    expect(side(hop, 1)).toBe(hop.p1.x > STAGE.x + STAGE.width / 2 ? -1 : 1);
  });

  it('is left out where the edge of the stage would push it onto its own dot, and comes in once it has room', () => {
    // "What Is MCP?", scene "mess": from Chat App at the left of the top row to Files at the right of the bottom one.
    // Neither side has room at both ends, so it takes the side it has room on where it arrives.
    const hop = twoRows(3).curve('a', 'f');
    expect(along.some((t) => !free(hop, t))).toBe(true);
    expect(free(hop, 1)).toBe(true);
    expect(messageLabelShown(hop, 0, label, STAGE)).toBe(0);
    expect(messageLabelShown(hop, 1, label, STAGE)).toBeCloseTo(1, 9);
    for (const t of along) {
      const box = messageLabelBox(hop, t, label, STAGE);
      const dot = pointOn(hop, t);
      // Wherever it is drawn at all visibly, it is clear of its dot.
      if (messageLabelShown(hop, t, label, STAGE) >= 0.6) expect(Math.abs(box.cx - dot.x) - box.w / 2, `t ${t}`).toBeGreaterThan(MESSAGE_DOT_RADIUS);
    }
  });

  it('is drawn whole wherever it rides beside its dot', () => {
    const {rows, curve} = twoRows(3);
    for (const from of rows[0]!) {
      for (const to of rows[1]!) {
        const hop = curve(from, to);
        for (const t of along) if (free(hop, t)) expect(messageLabelShown(hop, t, label, STAGE)).toBeCloseTo(1, 9);
      }
    }
  });
});

describe('layoutDiagram: the tick or cross of a card on a circle', () => {
  it('leaves the arrowhead for the other bottom corner, pulled in to stay inside the stage at its right edge', () => {
    // Five boxes on a circle. The arrow from n3 ends at the bottom left corner of n1, which stands at the right edge of the stage.
    const rows = [['n0', 'n1'], ['n2', 'n3', 'n4']];
    const layout = layoutDiagram({rows, layout: 'circle', edges: [{from: 'n3', to: 'n1'}]}, STAGE);
    const box = layout.boxes.n1!;
    const left = box.cx - box.w / 2;
    const end = route(layout.boxes.n3!, box, 'straight').p1;
    const corner = {x: left - MARK.out, y: box.cy + box.h / 2 + MARK.out};
    const reach = (MARK.size / 2) * 1.1;
    expect(Math.hypot(end.x - corner.x, end.y - corner.y)).toBeLessThan(reach);
    // The right corner would put half the mark outside the stage.
    expect(left + box.w + MARK.out + reach).toBeGreaterThan(STAGE.x + STAGE.width);

    const mark = {x: left + layout.marks.n1!.x, y: box.cy - box.h / 2 + layout.marks.n1!.y};
    expect(mark.x).toBeGreaterThan(box.cx);
    expect(mark.x + reach).toBeCloseTo(STAGE.x + STAGE.width);
    expect(Math.hypot(end.x - mark.x, end.y - mark.y)).toBeGreaterThan(reach + 10);
  });
});

describe('the title of a group', () => {
  it('is drawn by the first design where the layout says it is', () => {
    const frame = {cx: 400, cy: 700, w: 520, h: 330};
    const title = groupTitleBox(frame, 'MCP Server');
    const html = renderToStaticMarkup(React.createElement(ClassicGroupFrame, {box: frame, label: 'MCP Server', color: '#22d3ee', glow: 0, dim: 0, appear: 1, seed: 1}));
    // The frame's own box is placed at its top left corner; the title inside it.
    expect(html).toMatch(new RegExp(`left:${frame.cx - frame.w / 2}px;top:${frame.cy - frame.h / 2}px`));
    const text = /<div style="([^"]*)">MCP Server<\/div>/.exec(html);
    expect(text).not.toBeNull();
    const px = (name: string): number => Number(new RegExp(`(?:^|;)${name}:([\\d.]+)px`).exec(text![1]!)![1]);
    expect(frame.cx - frame.w / 2 + px('left')).toBeCloseTo(title.cx - title.w / 2);
    expect(frame.cy - frame.h / 2 + px('top')).toBeCloseTo(title.cy - title.h / 2);
    expect(px('height')).toBeCloseTo(title.h);
    expect(px('line-height')).toBeCloseTo(title.h);
  });
});
