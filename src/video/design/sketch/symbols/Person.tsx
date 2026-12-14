import React from 'react';
import {clamp01} from '../../../kit/anim';
import type {Point} from '../../../kit/geometry';
import {unit} from '../../../kit/seed';
import {COLOR_HEX, theme} from '../../../theme';
import {handRim, smooth} from '../hand';
import {CLEAR, tone} from '../Shell';
import {circleRim} from './rim';
import type {PersonPlace, SymbolContext} from './kinds';
import type {Palette} from './Symbol';

/*
 * A person on the whiteboard: a head on the shoulders the shell drew (its torso is the symbol's outline, the label
 * written across its chest), drawn with the same markers. It is alive: it breathes and sways a little while nothing
 * happens, leans in and talks with a hand when it sends, frowns beside a running hourglass while it waits for an answer, looks up
 * with a hand raised when a message reaches it, throws both hands up when the answer it waited for arrives, and holds
 * its face when something it asked for fails or it is down. All of it is drawn from the frame and what the box is
 * doing (`Activity`), counted on twos as a hand-drawn character moves, and none of it leaves the box or comes near
 * the text: the head sits in the room above the label, the hands in the corners beside it.
 */

const f = (n: number): string => n.toFixed(1);
const signed = (seed: number, index: number): number => unit(seed, index) * 2 - 1;
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const mixPoint = (a: Point, b: Point, t: number): Point => ({x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t});

/** What a person is doing, as weights that add up to at most 1 (the rest is standing at ease), and which way it faces. */
export type Pose = {talk: number; wait: number; notice: number; cheer: number; worry: number; way: 1 | -1};

export function poseOf(c: SymbolContext): Pose {
  const a = c.activity;
  const worry = clamp01(a.worried);
  const cheer = clamp01(a.happy) * (1 - worry);
  const notice = clamp01(a.receiving) * (1 - cheer) * (1 - worry);
  const talk = clamp01(a.sending) * (1 - worry) * (1 - cheer) * (1 - notice * 0.5);
  const wait = clamp01(a.waiting) * (1 - talk) * (1 - cheer) * (1 - worry) * (1 - notice);
  // It faces the other end of what it is busy with; at rest, the way its seed says.
  const way = a.toward && Math.abs(a.toward.x) > 0.05 ? (a.toward.x > 0 ? 1 : -1) : unit(c.seed, 41) < 0.5 ? -1 : 1;
  return {talk, wait, notice, cheer, worry, way};
}

/** The face it pulls: the strongest of what it is doing, or its resting smile. */
type Face = 'rest' | 'talk' | 'wait' | 'notice' | 'cheer' | 'worry';
const faceOf = (pose: Pose): Face => {
  const ranked: Array<[Face, number]> = [['worry', pose.worry * 1.2], ['cheer', pose.cheer * 1.1], ['notice', pose.notice], ['talk', pose.talk], ['wait', pose.wait * 0.9]];
  const [face, strength] = ranked.reduce((best, entry) => (entry[1] > best[1] ? entry : best), ['rest', 0.3] as [Face, number]);
  return strength > 0.3 ? face : 'rest';
};

/** A hand drawn where an arm ends: where it is, where its elbow is, and how far it is raised (0: at the shoulder, not drawn). */
type Arm = {shoulder: Point; elbow: Point; hand: Point; raised: number};

/**
 * Where its arms are. Each pose puts the hands in the corners of the box beside the head, above the shoulders; an
 * arm comes out of the shoulder as the pose comes in and goes back into it as it goes.
 */
function armsOf(c: SymbolContext, p: PersonPlace, pose: Pose): Arm[] {
  const i = c.inset;
  const hand = handSize(p);
  const gap = Math.max(4, c.w / 2 - p.r - (i + hand + 3));
  const top = i + hand + 2;
  const wiggle = Math.sin((c.t / 12) * Math.PI * 2);
  return [-1, 1].map((side) => {
    // An arm comes out of the line of the shoulders, over the label, never beside it.
    const shoulder = {x: c.w / 2 + side * (p.r + 0.55 * (c.w / 2 - p.r - p.side)), y: Math.min(p.shoulders + p.drop * 0.6, c.top - CLEAR - c.border - 1)};
    const poses: Array<{weight: number; hand: Point; elbow: Point}> = [];
    // Talking: the hand on the side it sends to comes up beside its face, open.
    if (side === pose.way && pose.talk > 0) poses.push({weight: pose.talk, hand: {x: p.hx + side * (p.r + 0.5 * gap), y: p.hy + 0.05 * p.r}, elbow: {x: shoulder.x + side * 2, y: (shoulder.y + p.hy) / 2 + 0.25 * p.r}});
    // A message reaches it: a hand up on the side it came from.
    if (side === pose.way && pose.notice > 0) poses.push({weight: pose.notice, hand: {x: p.hx + side * (p.r + 0.38 * gap), y: p.hy - 0.25 * p.r}, elbow: {x: shoulder.x + side * 1, y: (shoulder.y + p.hy) / 2 + 0.2 * p.r}});
    // The answer it waited for: both hands up.
    if (pose.cheer > 0) poses.push({weight: pose.cheer, hand: {x: p.hx + side * (p.r + 0.62 * gap) + side * wiggle * 1.2, y: Math.max(top, p.hy - 0.95 * p.r)}, elbow: {x: shoulder.x + side * 1.5, y: (shoulder.y + p.hy) / 2}});
    // Worried: both hands to its cheeks.
    if (pose.worry > 0) poses.push({weight: pose.worry, hand: {x: p.hx + side * (p.r * 1.02 + hand), y: p.hy + 0.28 * p.r}, elbow: {x: p.hx + side * (p.r + 0.62 * gap), y: p.shoulders - 0.05 * (p.shoulders - p.hy)}});
    const raised = clamp01(poses.reduce((sum, entry) => sum + entry.weight, 0));
    if (raised < 0.02) return {shoulder, elbow: shoulder, hand: shoulder, raised: 0};
    const total = poses.reduce((sum, entry) => sum + entry.weight, 0);
    const blend = (pick: (entry: (typeof poses)[number]) => Point): Point => ({x: poses.reduce((s, e) => s + pick(e).x * e.weight, 0) / total, y: poses.reduce((s, e) => s + pick(e).y * e.weight, 0) / total});
    const handAt = blend((e) => e.hand);
    const elbowAt = blend((e) => e.elbow);
    // It comes out of the shoulder as the pose comes in, and never leaves the box or reaches the text.
    const keepIn = (q: Point): Point => ({x: clamp(q.x, i + hand + 2, c.w - i - hand - 2), y: clamp(q.y, top, Math.min(c.top - CLEAR - hand - 2, shoulder.y))});
    return {shoulder, elbow: keepIn(mixPoint(shoulder, elbowAt, raised)), hand: keepIn(mixPoint(shoulder, handAt, raised)), raised};
  });
}

/** How large a hand is. */
const handSize = (p: PersonPlace): number => clamp(0.24 * p.r, 2.6, 8.5);

/** Its hair, in one of four styles, drawn from its seed: points of a filled shape over the top of its head. */
function hairOf(seed: number, hx: number, hy: number, r: number): {shapes: Point[][]; dark: boolean} {
  const style = Math.floor(unit(seed, 43) * 4);
  const dark = unit(seed, 44) < 0.5;
  const on = (deg: number, k = 1): Point => ({x: hx + r * k * Math.cos((deg * Math.PI) / 180), y: hy + r * k * Math.sin((deg * Math.PI) / 180)});
  const cap = (fringe: Point[]): Point[] => [...Array.from({length: 9}, (_, k) => on(195 + (150 * k) / 8, 1.08)), ...fringe];
  if (style === 0) {
    // Short, with a parting: the fringe sweeps up from one side.
    return {dark, shapes: [cap([on(352, 0.95), {x: hx + 0.35 * r, y: hy - 0.42 * r}, {x: hx - 0.2 * r, y: hy - 0.62 * r}, on(188, 0.97)])]};
  }
  if (style === 1) {
    // Curls round the top of the head.
    return {dark, shapes: Array.from({length: 6}, (_, k) => {
      const c = on(200 + 28 * k, 0.97);
      return Array.from({length: 8}, (_, j) => ({x: c.x + 0.24 * r * Math.cos((j / 8) * 2 * Math.PI), y: c.y + 0.24 * r * Math.sin((j / 8) * 2 * Math.PI)}));
    })};
  }
  if (style === 2) {
    // Pulled back into a bun.
    const bun = {x: hx, y: hy - 1.02 * r};
    return {dark, shapes: [cap([on(345, 0.98), {x: hx + 0.4 * r, y: hy - 0.6 * r}, {x: hx - 0.4 * r, y: hy - 0.6 * r}, on(195, 0.98)]), Array.from({length: 8}, (_, j) => ({x: bun.x + 0.26 * r * Math.cos((j / 8) * 2 * Math.PI), y: bun.y + 0.2 * r * Math.sin((j / 8) * 2 * Math.PI)}))]};
  }
  // Spiky.
  return {dark, shapes: [[...Array.from({length: 11}, (_, k) => on(196 + (148 * k) / 10, k % 2 === 0 ? 1.0 : 1.22)), on(342, 0.86), {x: hx, y: hy - 0.58 * r}, on(198, 0.86)]]};
}

/** How many frames the sand of a waiting person's hourglass takes to run through, and to turn it over. */
const SAND = {run: 60, turn: 8} as const;

/**
 * The hourglass beside the head of a person who waits: `height` tall, centred on `at`. Its sand runs from the top
 * bulb into the bottom one over `SAND.run` frames, and then it is turned over, and runs again.
 */
const Hourglass: React.FC<{at: Point; height: number; ink: string; sand: string; width: number; t: number; strength: number}> = ({at, height, ink, sand, width, t, strength}) => {
  const cycle = SAND.run + SAND.turn;
  const phase = t % cycle;
  const run = clamp01(phase / SAND.run);
  // Turned over in place: it is squeezed flat and opens again upside down, never reaching past its own height.
  const turn = phase < SAND.run ? 0 : (phase - SAND.run) / SAND.turn;
  const h = height / 2;
  const w = height * 0.32;
  const neck = w * 0.18;
  // The glass: two bulbs meeting at a narrow neck, with a bar over and under it.
  const glass = `M ${f(-w)} ${f(-h)} C ${f(-w)} ${f(-h * 0.35)}, ${f(-neck)} ${f(-h * 0.12)}, ${f(-neck)} 0 C ${f(-neck)} ${f(h * 0.12)}, ${f(-w)} ${f(h * 0.35)}, ${f(-w)} ${f(h)} M ${f(w)} ${f(-h)} C ${f(w)} ${f(-h * 0.35)}, ${f(neck)} ${f(-h * 0.12)}, ${f(neck)} 0 C ${f(neck)} ${f(h * 0.12)}, ${f(w)} ${f(h * 0.35)}, ${f(w)} ${f(h)}`;
  // The sand: what is left in the top bulb, the heap in the bottom one, and the thread falling between them.
  const top = (1 - run) * h * 0.78;
  const heap = run * h * 0.7;
  return (
    <g transform={`translate(${f(at.x)} ${f(at.y)}) scale(1 ${Math.cos(turn * Math.PI).toFixed(3)})`} opacity={strength}>
      {top > 0.5 ? <path d={`M ${f(-w * 0.78 * (top / (h * 0.78)))} ${f(-top - h * 0.08)} L ${f(w * 0.78 * (top / (h * 0.78)))} ${f(-top - h * 0.08)} L 0 ${f(-h * 0.06)} Z`} fill={sand} /> : null}
      {heap > 0.5 ? <path d={`M ${f(-w * 0.85)} ${f(h * 0.94)} Q 0 ${f(h * 0.94 - heap * 1.6)} ${f(w * 0.85)} ${f(h * 0.94)} Z`} fill={sand} /> : null}
      {run > 0 && run < 1 && phase < SAND.run ? <path d={`M 0 ${f(-h * 0.05)} L 0 ${f(h * 0.9 - heap)}`} stroke={sand} strokeWidth={width * 0.35} /> : null}
      <path d={glass} fill="none" stroke={ink} strokeWidth={width * 0.75} strokeLinecap="round" />
      <path d={`M ${f(-w * 1.25)} ${f(-h)} L ${f(w * 1.25)} ${f(-h)} M ${f(-w * 1.25)} ${f(h)} L ${f(w * 1.25)} ${f(h)}`} stroke={ink} strokeWidth={width * 1.1} strokeLinecap="round" />
    </g>
  );
};

/** A person's head, face, hair and hands, over the torso its shell drew. */
export const PersonFigure: React.FC<{c: SymbolContext; place: PersonPlace; palette: Palette; opacity: number}> = ({c, place, palette, opacity}) => {
  const p = place;
  const pose = poseOf(c);
  const face = faceOf(pose);
  const {t, seed, boil, border} = c;
  const ink = palette.box;
  const pen = theme.text;

  // At ease it breathes and sways; it leans to the side it talks to, tips its head while it waits, bobs with joy, shakes when worried.
  const breath = 0.6 * Math.sin((t / 96) * 2 * Math.PI + unit(seed, 45) * 6);
  const sway = 2.2 * Math.sin((t / 170) * 2 * Math.PI + unit(seed, 46) * 6) * (1 - 0.6 * pose.talk);
  const tilt = sway + pose.way * 5 * pose.talk - pose.way * 7 * pose.wait + pose.way * 3 * pose.notice;
  const dx = pose.way * 2.2 * pose.talk + 1.1 * pose.worry * Math.sin((t / 6) * 2 * Math.PI);
  const dy = -breath + 1.2 * pose.wait - 1.2 * pose.notice - 1.2 * pose.cheer * Math.abs(Math.sin((t / 20) * 2 * Math.PI));

  const arms = armsOf(c, p, pose);
  const hand = handSize(p);
  const head = handRim(circleRim({x: p.hx, y: p.hy}, p.r, p.r, 14), {seed: seed + 51, boil, start: 0.62 + 0.1 * unit(seed, 47), overshoot: 12, drift: -1.2, bow: 0.7, jitter: 0.45});
  const hair = hairOf(seed, p.hx, p.hy, p.r);
  const hairInk = hair.dark ? theme.text : palette.own;
  const hairFill = hair.dark ? tone(theme.panel, theme.text, 0.82) : tone(theme.panel, palette.own, 0.7);
  const width = border * 0.95;
  const wobble = (k: number): number => signed(seed + 71 * (boil + 1), k) * 0.35;

  // Where it looks: at what it talks to, aside at its hourglass while it waits, up to what reached it.
  const look = face === 'talk' ? {x: pose.way, y: 0} : face === 'wait' ? {x: -pose.way * 0.9, y: -0.35} : face === 'notice' ? {x: pose.way * 0.6, y: -0.6} : {x: 0.25 * Math.sin(t / 53), y: 0};
  const eye = {rx: Math.max(1.3, 0.085 * p.r), ry: Math.max(1.7, 0.115 * p.r)};
  const eyeY = p.hy - 0.02 * p.r + look.y * 0.08 * p.r;
  const eyes = [-1, 1].map((side) => ({x: p.hx + side * 0.36 * p.r + look.x * 0.1 * p.r, y: eyeY}));
  const blink = face !== 'cheer' && face !== 'worry' && (c.frame + Math.floor(unit(seed, 48) * 130)) % 131 < 3;
  const mouthY = p.hy + 0.4 * p.r;
  const talking = face === 'talk' && Math.floor(t / 4) % 2 === 0;

  const mouth = (): React.ReactNode => {
    const m = 0.27 * p.r;
    if (face === 'cheer') return <path d={`M ${f(p.hx - 0.32 * p.r)} ${f(mouthY - 0.06 * p.r)} Q ${f(p.hx)} ${f(mouthY + 0.5 * p.r)} ${f(p.hx + 0.32 * p.r)} ${f(mouthY - 0.06 * p.r)} Z`} fill={pen} />;
    if (talking) return <ellipse cx={f(p.hx + pose.way * 0.05 * p.r)} cy={f(mouthY + 0.05 * p.r)} rx={f(0.14 * p.r)} ry={f(0.12 * p.r)} fill={pen} />;
    if (face === 'notice') return <ellipse cx={f(p.hx)} cy={f(mouthY + 0.04 * p.r)} rx={f(0.09 * p.r)} ry={f(0.11 * p.r)} fill="none" stroke={pen} strokeWidth={width * 0.7} />;
    if (face === 'worry') {
      const pts = Array.from({length: 5}, (_, k) => ({x: p.hx - m + (2 * m * k) / 4, y: mouthY + 0.08 * p.r + (k % 2 === 0 ? 0.05 : -0.05) * p.r}));
      return <path d={smooth(pts)} fill="none" stroke={pen} strokeWidth={width * 0.75} strokeLinecap="round" />;
    }
    if (face === 'wait') return <path d={`M ${f(p.hx - 0.2 * m - pose.way * 0.2 * m)} ${f(mouthY + 0.07 * p.r)} L ${f(p.hx + 0.9 * m - pose.way * 0.2 * m)} ${f(mouthY + 0.03 * p.r)}`} fill="none" stroke={pen} strokeWidth={width * 0.75} strokeLinecap="round" />;
    return <path d={`M ${f(p.hx - m)} ${f(mouthY)} Q ${f(p.hx)} ${f(mouthY + 0.24 * p.r)} ${f(p.hx + m)} ${f(mouthY)}`} fill="none" stroke={pen} strokeWidth={width * 0.75} strokeLinecap="round" />;
  };

  const brows = (): React.ReactNode => {
    if (face === 'rest' || face === 'talk' || face === 'cheer') return null;
    return [-1, 1].map((side) => {
      const x = p.hx + side * 0.36 * p.r;
      const y = p.hy - 0.34 * p.r - (face === 'notice' ? 0.08 * p.r : 0);
      // Worried brows rise in the middle; waiting ones sit low and flat.
      const inner = face === 'worry' ? -0.12 * p.r : face === 'wait' ? 0.03 * p.r : 0;
      return <path key={side} d={`M ${f(x - side * 0.15 * p.r)} ${f(y + inner)} L ${f(x + side * 0.15 * p.r)} ${f(y)}`} stroke={pen} strokeWidth={width * 0.7} strokeLinecap="round" fill="none" />;
    });
  };

  const eyesOf = (): React.ReactNode =>
    eyes.map((e, k) =>
      face === 'cheer' ? (
        <path key={k} d={`M ${f(e.x - eye.rx * 1.6)} ${f(e.y + eye.ry * 0.5)} Q ${f(e.x)} ${f(e.y - eye.ry * 1.6)} ${f(e.x + eye.rx * 1.6)} ${f(e.y + eye.ry * 0.5)}`} stroke={pen} strokeWidth={width * 0.75} fill="none" strokeLinecap="round" />
      ) : blink ? (
        <path key={k} d={`M ${f(e.x - eye.rx * 1.3)} ${f(e.y)} L ${f(e.x + eye.rx * 1.3)} ${f(e.y)}`} stroke={pen} strokeWidth={width * 0.7} strokeLinecap="round" />
      ) : (
        <ellipse key={k} cx={f(e.x)} cy={f(e.y)} rx={f(eye.rx * (face === 'notice' ? 1.2 : 1))} ry={f(eye.ry * (face === 'notice' ? 1.25 : 1))} fill={pen} />
      ),
    );

  const armPath = (arm: Arm): string => {
    // A smooth arm from the shoulder through the elbow to the hand.
    const control = {x: 2 * arm.elbow.x - (arm.shoulder.x + arm.hand.x) / 2, y: 2 * arm.elbow.y - (arm.shoulder.y + arm.hand.y) / 2};
    return `M ${f(arm.shoulder.x + wobble(1))} ${f(arm.shoulder.y + wobble(2))} Q ${f(control.x)} ${f(control.y)} ${f(arm.hand.x)} ${f(arm.hand.y)}`;
  };

  // Waiting: an hourglass in the corner above the shoulder that faces away from what it waits for.
  const glassRoom = {height: Math.min(1.7 * p.r, p.shoulders - c.inset - width - 5, 64), x: p.hx - pose.way * (p.r + Math.max(10, 0.5 * (c.w / 2 - p.r - c.inset)))};
  const hourglass =
    pose.wait > 0.05 && glassRoom.height >= 12 ? (
      <Hourglass at={{x: glassRoom.x, y: c.inset + width + 1 + glassRoom.height / 2}} height={glassRoom.height} ink={ink} sand={tone(theme.panel, palette.own, 0.55)} width={width} t={t} strength={clamp01(pose.wait * 1.5)} />
    ) : null;

  return (
    <g opacity={opacity}>
      {hourglass}
      {arms.map((arm, k) =>
        arm.raised > 0 ? (
          <g key={`arm${k}`}>
            <path d={armPath(arm)} fill="none" stroke={ink} strokeWidth={width * 1.05} strokeLinecap="round" />
            <circle cx={f(arm.hand.x)} cy={f(arm.hand.y)} r={f(hand)} fill={theme.panel} stroke={ink} strokeWidth={width * 0.85} />
          </g>
        ) : null,
      )}
      <g transform={`translate(${f(dx)} ${f(dy)}) rotate(${tilt.toFixed(2)} ${f(p.hx)} ${f(p.shoulders)})`}>
        <circle cx={f(p.hx)} cy={f(p.hy)} r={f(p.r)} fill={theme.panel} />
        {hair.shapes.map((shape, k) => (
          <path key={`hair${k}`} d={smooth(shape, true)} fill={hairFill} stroke={hairInk} strokeWidth={width * 0.7} strokeLinejoin="round" />
        ))}
        <path d={head.d} fill="none" stroke={ink} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
        {face === 'cheer' ? [-1, 1].map((side) => <ellipse key={`blush${side}`} cx={f(p.hx + side * 0.56 * p.r)} cy={f(p.hy + 0.2 * p.r)} rx={f(0.16 * p.r)} ry={f(0.09 * p.r)} fill={tone(theme.panel, COLOR_HEX.pink, 0.35)} />) : null}
        {eyesOf()}
        {brows()}
        {mouth()}
        {face === 'worry' ? (
          // A drop of sweat on its brow.
          <path d={`M ${f(p.hx + 0.95 * p.r)} ${f(p.hy - 0.62 * p.r)} Q ${f(p.hx + 1.12 * p.r)} ${f(p.hy - 0.3 * p.r)} ${f(p.hx + 0.97 * p.r)} ${f(p.hy - 0.22 * p.r)} Q ${f(p.hx + 0.82 * p.r)} ${f(p.hy - 0.3 * p.r)} ${f(p.hx + 0.95 * p.r)} ${f(p.hy - 0.62 * p.r)} Z`} fill={tone(theme.panel, COLOR_HEX.blue, 0.4)} stroke={COLOR_HEX.blue} strokeWidth={width * 0.5} />
        ) : null}
        {face === 'cheer'
          ? // Two strokes of joy over its head.
            [-1, 1].map((side) => <path key={`joy${side}`} d={`M ${f(p.hx + side * 1.08 * p.r)} ${f(p.hy - 0.7 * p.r)} L ${f(p.hx + side * 1.3 * p.r)} ${f(Math.max(c.inset + width, p.hy - 0.95 * p.r))}`} stroke={palette.glow} strokeWidth={width * 0.8} strokeLinecap="round" />)
          : null}
      </g>
    </g>
  );
};
