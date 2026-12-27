/**
 * What carries a message on the board of a 3-minute Short: an arrow that is a medium (`edges[].medium`), the air a
 * radio wave crosses or a glass fiber, and a message that travels locked (`"lock": true` on `send` and `broadcast`).
 *
 *  - The schema of version 2 takes them, and version 1 does not.
 *  - A radio link is drawn as dots along the air its waves cross, with no line and no heads; a fiber as a cable, two
 *    lines `FIBER.apart` px apart round a glass core, with no heads.
 *  - A message over a medium takes its look, decided by the arrow it crosses (arcs of radio waves and a ripple where it
 *    sets off; streaks of light), and a locked one is a padlock whatever it crosses, all of it within `LOCK_REACH`
 *    radii of its head, under the offset its label rides at.
 *  - None of it changes when a message goes or where: the state's messages are the same with and without them.
 *  - Every colour is a token of the look or the colour of what travels; each frame is a pure function of the frame.
 */
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import type {ResolvedDiagram} from '../../src/core/resolve';
import {diagramEdgeSchema, diagramEdgeV2Schema, diagramStepSchema, diagramStepV2Schema, diagramVisualSchema, diagramVisualV2Schema} from '../../src/core/storyboard';
import {validateStoryboard} from '../../src/core/validate';
import {inspectStoryboard} from '../../src/pipeline/inspect';
import {ClassicPacket} from '../../src/video/design/classic/Packet';
import {ClassicWire} from '../../src/video/design/classic/Wire';
import {LIGHT_STREAKS, LOCK_HEAD, LOCK_REACH, RADIO_ARCS, RIPPLE, SketchPacket} from '../../src/video/design/sketch/Packet';
import {FIBER, RADIO_DOT, SketchWire} from '../../src/video/design/sketch/Wire';
import type {PacketProps, WireProps} from '../../src/video/design/types';
import {pointOn, route, type Point} from '../../src/video/kit/geometry';
import {MESSAGE_DOT_RADIUS, MESSAGE_LABEL_OFFSET} from '../../src/video/scenes/diagram/layout';
import {computeDiagramState, type PacketState} from '../../src/video/scenes/diagram/state';
import {BOARD_TEMPO} from '../../src/video/templates/tempo';
import {COLOR_HEX, applyTemplate, theme} from '../../src/video/theme';
import {inkedIn, samplePath} from './inked';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => ({...(await importOriginal<typeof import('remotion')>()), useCurrentFrame: () => clock.frame}));

beforeAll(() => applyTemplate('sketch', 'short3'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));

const svg = (element: React.ReactElement, frame = 40): string => {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement('svg', {width: 880, height: 990}, element));
};
/** A long arrow down and across the stage, as one between two rows. */
const CURVE = route({cx: 220, cy: 200, w: 270, h: 212}, {cx: 640, cy: 640, w: 270, h: 212});
const wire = (more: Partial<WireProps> = {}): string => svg(React.createElement(SketchWire, {curve: CURVE, draw: 1, lit: 0, color: COLOR_HEX.amber, dashed: false, heads: 'end', seed: 7, ...more}));
const packet = (t: number, more: Partial<PacketProps> = {}, frame = 40): string =>
  svg(React.createElement(SketchPacket, {at: (back: number) => pointOn(CURVE, Math.max(0, t - back)), r: MESSAGE_DOT_RADIUS, color: COLOR_HEX.amber, ...more}), frame);
const attrs = (html: string, name: string): string[] => [...html.matchAll(new RegExp(`\\b${name}="([^"]*)"`, 'g'))].map((match) => match[1]!);

describe('the schema of a medium and of a locked message', () => {
  it('takes them in version 2 and refuses them in version 1', () => {
    const radio = {from: 'phone', to: 'tower', medium: 'radio'};
    expect(diagramEdgeV2Schema.safeParse(radio).success).toBe(true);
    expect(diagramEdgeV2Schema.safeParse({...radio, medium: 'fiber'}).success).toBe(true);
    expect(diagramEdgeV2Schema.safeParse({...radio, medium: 'copper'}).success).toBe(false);
    expect(diagramEdgeSchema.safeParse(radio).success).toBe(false);
    const send = {at: '@start', do: 'send', path: ['phone', 'tower'], lock: true};
    const broadcast = {at: '@start', do: 'broadcast', from: 'phone', to: ['tower', 'stranger'], lock: true};
    for (const step of [send, broadcast]) {
      expect(diagramStepV2Schema.safeParse(step).success, step.do).toBe(true);
      expect(diagramStepSchema.safeParse(step).success, step.do).toBe(false);
      expect(diagramStepV2Schema.safeParse({...step, lock: 'yes'}).success, step.do).toBe(false);
    }
    const visual = {type: 'diagram', rows: [['phone', 'tower']], nodes: [{id: 'phone', kind: 'mobile', label: 'Phone'}, {id: 'tower', kind: 'tower', label: 'Cell Tower'}], edges: [radio], steps: [send]};
    expect(diagramVisualV2Schema.safeParse(visual).success).toBe(true);
    expect(diagramVisualSchema.safeParse(visual).success).toBe(false);
  });

  it('tells a 59-second storyboard that uses one of them, or a stamp or a count, that it belongs to a 3-minute Short', () => {
    type Edit = (diagram: {edges: Array<Record<string, unknown>>; steps: Array<Record<string, unknown>>; nodes: Array<{id: string}>}) => void;
    const refused = (edit: Edit): string[] => {
      const story = JSON.parse(fs.readFileSync('content/storyboards/dns-resolution.json', 'utf8'));
      edit(story.scenes[1].visual);
      const result = validateStoryboard(story);
      expect(result.ok).toBe(false);
      return result.issues.map((issue) => issue.message);
    };
    expect(refused((diagram) => (diagram.edges[0]!.medium = 'radio'))).toEqual([expect.stringMatching(/^Unrecognized key: "medium" \("medium" on an arrow is a field of a 3-minute Short \(schemaVersion 2\), not of a 59-second one\)$/)]);
    expect(refused((diagram) => (diagram.steps.find((step) => step.do === 'send')!.lock = true))).toEqual([expect.stringContaining('"lock" on a send or a broadcast is a field of a 3-minute Short')]);
    for (const step of [{do: 'stamp', stamp: 'ok'}, {do: 'count', to: 2}]) {
      expect(refused((diagram) => diagram.steps.push({at: diagram.steps[0]!.at, id: diagram.nodes[0]!.id, ...step}))).toEqual([expect.stringContaining(`("${step.do}" is a step of a 3-minute Short (schemaVersion 2), not of a 59-second one)`)]);
    }
    // Any other refusal reads as it did.
    expect(refused((diagram) => (diagram.edges[0]!.weight = 2))).toEqual(['Unrecognized key: "weight"']);
  });

  it('warns of "both" or "dashed" on a medium, which is drawn both ways without heads or dashes', () => {
    const warned = (fields: Record<string, boolean>): string[] => {
      const story = JSON.parse(fs.readFileSync('tests/fixtures/shorts3/hardware.json', 'utf8'));
      const hook = story.scenes.find((scene: {id: string}) => scene.id === 'hook').visual;
      Object.assign(hook.edges.find((edge: {medium?: string}) => edge.medium === 'radio'), fields);
      return inspectStoryboard(story, ['en'], {format: 'short3', voiced: () => false}).issues.map((issue) => `${issue.level} ${issue.message}`);
    };
    expect(warned({both: true})).toEqual(['warning a radio link carries messages both ways and is drawn without heads or dashes, so "both" does nothing on it: leave it out.']);
    expect(warned({both: true, dashed: true})).toEqual(['warning a radio link carries messages both ways and is drawn without heads or dashes, so "both" and "dashed" do nothing on it: leave them out.']);
    expect(warned({both: false, dashed: false})).toEqual([]);
  });
});

describe('a medium, drawn', () => {
  it('as radio: dots along the air, every RADIO_DOT.every px, revealed as it is drawn, with no line and no heads', () => {
    const html = wire({medium: 'radio'});
    expect(html).not.toContain('<path');
    const dots = attrs(html, 'cx').length;
    const length = samplePath(CURVE.d).reduce((sum, p, index, all) => (index === 0 ? 0 : sum + Math.hypot(p.x - all[index - 1]!.x, p.y - all[index - 1]!.y)), 0);
    expect(dots).toBeGreaterThan(length / RADIO_DOT.every - 3);
    expect(dots).toBeLessThan(length / RADIO_DOT.every + 3);
    expect(new Set(attrs(html, 'fill'))).toEqual(new Set([theme.line]));
    // Half drawn, half the dots; lit, the dots in the colour of what lights it.
    expect(attrs(wire({medium: 'radio', draw: 0.5}), 'cx').length).toBeCloseTo(dots / 2, -0.5);
    expect(attrs(wire({medium: 'radio', lit: 1}), 'fill')).toContain(COLOR_HEX.amber);
  });

  it('as a fiber: two lines FIBER.apart px apart, the board white between them and a glass core, with no heads', () => {
    const html = wire({medium: 'fiber'});
    const strokes = inkedIn(html).filter((shape) => shape.stroked);
    const sides = strokes.filter((shape) => shape.stroke === theme.line && Math.abs(2 * shape.half - theme.stroke.width * FIBER.edge) < 0.01);
    expect(sides).toHaveLength(2);
    // Every point of one side is FIBER.apart from the other, but where the hand bends it at its ends.
    const [one, other] = sides as [(typeof sides)[number], (typeof sides)[number]];
    const apart = one.points.slice(8, -8).map((p) => Math.min(...other.points.map((q) => Math.hypot(p.x - q.x, p.y - q.y))));
    expect(Math.min(...apart)).toBeGreaterThan(FIBER.apart - 1.5);
    expect(Math.max(...apart)).toBeLessThan(FIBER.apart + 1.5);
    // Between them the board, as wide as they are apart; in the middle the core, faint at rest and in colour when lit.
    expect(strokes.some((shape) => shape.stroke === theme.panel && Math.abs(2 * shape.half - FIBER.apart) < 0.01)).toBe(true);
    expect(strokes.filter((shape) => Math.abs(2 * shape.half - FIBER.core) < 0.01)).toHaveLength(1);
    expect(html).not.toContain(COLOR_HEX.amber);
    expect(inkedIn(wire({medium: 'fiber', lit: 1})).some((shape) => shape.stroke === COLOR_HEX.amber && Math.abs(2 * shape.half - FIBER.lit) < 0.01)).toBe(true);
    // No more strokes than those: no heads.
    expect(strokes).toHaveLength(4);
  });

  it('with the heads a plain arrow has, unlike a medium', () => {
    const plain = inkedIn(wire()).filter((shape) => shape.stroked).length;
    expect(plain).toBeGreaterThan(1);
    expect(inkedIn(wire({heads: 'both'})).filter((shape) => shape.stroked).length).toBeGreaterThan(plain);
    expect(wire({medium: 'fiber', heads: 'both'})).toBe(wire({medium: 'fiber'}));
    expect(wire({medium: 'radio', heads: 'both'})).toBe(wire({medium: 'radio'}));
  });
});

describe('a message over a medium, and a locked one', () => {
  const head = (t: number): Point => pointOn(CURVE, t);
  const reachOf = (html: string, from: Point): number => Math.max(...inkedIn(html).flatMap((shape) => shape.points.map((p) => Math.hypot(p.x - from.x, p.y - from.y) + shape.half)));

  it('flies as three arcs of radio waves round its head, with a ripple where it sets off for its first frames', () => {
    const start = head(0);
    const flying = packet(0.4, {medium: 'radio', hop: {from: start, elapsed: 5}});
    const arcs = inkedIn(flying).filter((shape) => shape.stroked && shape.points.every((p) => Math.hypot(p.x - head(0.4).x, p.y - head(0.4).y) < 2 * MESSAGE_DOT_RADIUS));
    expect(arcs).toHaveLength(RADIO_ARCS.length);
    const ripple = inkedIn(flying).filter((shape) => shape.stroked && shape.points.every((p) => Math.hypot(p.x - start.x, p.y - start.y) <= RIPPLE.to + 1));
    expect(ripple).toHaveLength(2);
    // Once the ripple has spread, only the arcs and the dot are left.
    expect(inkedIn(packet(0.4, {medium: 'radio', hop: {from: start, elapsed: RIPPLE.frames}})).filter((shape) => shape.stroked)).toHaveLength(RADIO_ARCS.length);
    expect(reachOf(packet(0.4, {medium: 'radio', hop: {from: start, elapsed: RIPPLE.frames}}), head(0.4))).toBeLessThan(MESSAGE_LABEL_OFFSET);
  });

  it('runs down a fiber as streaks of light behind its head, each with a thin core of the board', () => {
    const html = packet(0.5, {medium: 'fiber', hop: {from: head(0), elapsed: 30}});
    const streaks = inkedIn(html).filter((shape) => shape.stroked && shape.stroke === COLOR_HEX.amber);
    expect(streaks).toHaveLength(LIGHT_STREAKS.length);
    expect(inkedIn(html).filter((shape) => shape.stroked && shape.stroke === theme.panel)).toHaveLength(LIGHT_STREAKS.length);
    // No blur, no filter: drawn, not lit.
    expect(html).not.toContain('filter');
  });

  it('travels as a padlock when it is locked, whatever it crosses, all of it within LOCK_REACH radii of its head', () => {
    const r = MESSAGE_DOT_RADIUS;
    for (const medium of [undefined, 'radio', 'fiber'] as const) {
      const html = packet(0.5, {lock: true, ...(medium ? {medium, hop: {from: head(0), elapsed: RIPPLE.frames}} : {})});
      expect(html, medium).toContain('<rect');
      expect(attrs(html, 'width').map(Number)).toContain(Number((LOCK_HEAD.body.w * r).toFixed(1)));
      // The padlock: its body, shackle and keyhole.
      const lock = inkedIn(html).filter((shape) => shape.points.every((p) => Math.hypot(p.x - head(0.5).x, p.y - head(0.5).y) < 3 * r) && (shape.stroke === COLOR_HEX.amber || shape.stroke === undefined));
      expect(lock.length, medium).toBeGreaterThanOrEqual(3);
      expect(reachOf(svg(React.createElement(SketchPacket, {at: () => head(0.5), r, color: COLOR_HEX.amber, lock: true})), head(0.5))).toBeLessThanOrEqual(LOCK_REACH * r + 0.05);
    }
    expect(LOCK_REACH * r).toBeLessThan(MESSAGE_LABEL_OFFSET);
  });

  it('is drawn the same at a frame whatever was drawn before it, in colours of the look and of what travels only', () => {
    const drawings = (): string[] => [
      wire({medium: 'radio'}),
      wire({medium: 'fiber', lit: 0.6}),
      packet(0.3, {medium: 'radio', hop: {from: head(0), elapsed: 4}}),
      packet(0.6, {medium: 'fiber', hop: {from: head(0), elapsed: 20}, lock: true}),
      packet(0.6, {lock: true}),
    ];
    const once = drawings();
    for (const frame of [3, 77, 1001]) packet(0.9, {medium: 'radio', hop: {from: head(0), elapsed: 2}}, frame);
    expect(drawings()).toEqual(once);
    const allowed = new Set([theme.line, theme.panel, COLOR_HEX.amber, 'none']);
    for (const html of once) for (const colour of [...attrs(html, 'fill'), ...attrs(html, 'stroke')]) expect(allowed, colour).toContain(colour);
  });

  it('draws plainly in the classic design, a padlock for a locked one, without failing on what it does not draw', () => {
    applyTemplate('blueprint');
    try {
      for (const medium of ['radio', 'fiber'] as const) {
        const html = svg(React.createElement(ClassicWire, {curve: CURVE, draw: 1, lit: 0.5, color: COLOR_HEX.amber, dashed: false, heads: 'end', seed: 7, medium}));
        expect(html, medium).toContain('<path');
      }
      const locked = svg(React.createElement(ClassicPacket, {at: (back: number) => pointOn(CURVE, Math.max(0, 0.5 - back)), r: MESSAGE_DOT_RADIUS, color: COLOR_HEX.amber, lock: true, medium: 'radio', hop: {from: head(0), elapsed: 3}}));
      expect(locked).toContain('<rect');
    } finally {
      applyTemplate('sketch', 'short3');
    }
  });
});

describe('when a message goes, and where', () => {
  /** A board of three boxes, the arrows between them media or not, and messages along them, locked or not. */
  const board = (media: boolean, locked: boolean): ResolvedDiagram => ({
    type: 'diagram',
    rows: [['phone', 'watch'], ['tower'], ['dc']],
    nodes: [
      {id: 'phone', kind: 'mobile', label: 'Phone'},
      {id: 'watch', kind: 'stopwatch', label: 'Clock', sub: '0.00 s'},
      {id: 'tower', kind: 'tower', label: 'Cell Tower'},
      {id: 'dc', kind: 'datacenter', label: 'Data Center'},
    ],
    edges: [
      {from: 'phone', to: 'tower', ...(media ? {medium: 'radio' as const} : {})},
      {from: 'tower', to: 'dc', ...(media ? {medium: 'fiber' as const} : {})},
    ],
    steps: [
      {frame: 10, do: 'send', path: ['phone', 'tower', 'dc'], label: 'order 42?', color: 'amber', ...(locked ? {lock: true} : {})},
      {frame: 40, do: 'send', path: ['dc', 'tower'], count: 3, color: 'green', ...(locked ? {lock: true} : {})},
      {frame: 90, do: 'broadcast', from: 'tower', to: ['phone', 'dc'], color: 'amber', ...(locked ? {lock: true} : {})},
      {frame: 150, do: 'fail', ids: ['dc']},
      {frame: 160, do: 'send', path: ['phone', 'tower', 'dc'], color: 'amber', outcome: 'fail', ...(locked ? {lock: true} : {})},
    ],
    build: true,
  });
  const strip = ({medium: _medium, elapsed: _elapsed, lock: _lock, ...rest}: PacketState): Omit<PacketState, 'medium' | 'elapsed' | 'lock'> => rest;

  it('is the same with and without a medium and a lock: only how each message looks changes', () => {
    const hopLength = (): number => 300;
    for (let frame = 0; frame < 320; frame++) {
      const plain = computeDiagramState(board(false, false), frame, {sceneFrames: 400, tempo: BOARD_TEMPO, hopLength});
      for (const [media, locked] of [[true, false], [false, true], [true, true]] as const) {
        const other = computeDiagramState(board(media, locked), frame, {sceneFrames: 400, tempo: BOARD_TEMPO, hopLength});
        expect(other.packets.map(strip), `${frame} ${media} ${locked}`).toEqual(plain.packets);
        expect(other.nodes, `${frame}`).toEqual(plain.nodes);
        expect(other.edges.map(({medium: _medium, ...rest}) => rest)).toEqual(plain.edges);
      }
    }
  });

  it('takes the look of the arrow it crosses on each hop, and says how long ago it set off along it', () => {
    const hopLength = (): number => 300;
    const seen = new Map<string, Set<string>>();
    for (let frame = 0; frame < 320; frame++) {
      for (const packet of computeDiagramState(board(true, true), frame, {sceneFrames: 400, tempo: BOARD_TEMPO, hopLength}).packets) {
        const pair = [packet.from, packet.to].sort().join('-');
        seen.set(pair, (seen.get(pair) ?? new Set()).add(packet.medium ?? 'none'));
        expect(packet.lock).toBe(true);
        expect(packet.elapsed).toBeGreaterThanOrEqual(0);
      }
    }
    expect(Object.fromEntries([...seen].map(([pair, media]) => [pair, [...media]]))).toEqual({'phone-tower': ['radio'], 'dc-tower': ['fiber']});
    expect(computeDiagramState(board(true, false), 60, {sceneFrames: 400, tempo: BOARD_TEMPO, hopLength}).edges.map((edge) => edge.medium)).toEqual(['radio', 'fiber']);
  });
});
