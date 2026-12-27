import React from 'react';
import {clamp01} from '../../../kit/anim';
import type {Point} from '../../../kit/geometry';
import {unit} from '../../../kit/seed';
import {COLOR_HEX, theme} from '../../../theme';
import {ROOM_SLACK, handRim, smooth} from '../hand';
import {CLEAR, tone} from '../marker';
import {circleRim} from './rim';
import {torsoTop, type PersonPlace, type SymbolContext} from './kinds';
import type {Palette} from './Symbol';

/*
 * A person on the whiteboard: a head on the shoulders the shell drew (its torso is the symbol's outline, the label
 * written across its chest), drawn with the same markers, and two arms that come up from behind its shoulders. It is
 * alive: it breathes and sways a little while nothing happens, leans in and talks with a hand up when it sends,
 * frowns beside a running hourglass while it waits for an answer, looks up with a hand raised when a message reaches
 * it, throws both arms up when a message brings it a tick (as the answer it waited for may), and holds its face when
 * something it asked for fails or it is down. All of it is drawn from the video's clock and what the box is doing
 * (`Activity`), counted on twos as a hand-drawn character moves, and none of it leaves the box or comes near the text:
 * the head sits in the room above the label, the arms and hands in the corners beside it.
 *
 * It is drawn in two layers. Its arms go behind its body (`PersonArms`, under the wash, so the body hides where they
 * start, and an arm that is coming up shows only as much of itself as has come out from behind the shoulder); its
 * head, its face and what floats by it go in front (`PersonFigure`). The shell fades the whole person as one drawing,
 * and draws its body clipped clear of its head (`bodyRegion`), so the line of its neck never shows through its face
 * and the white of its head fades in and out with the rest of it.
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
export type Face = 'rest' | 'talk' | 'wait' | 'notice' | 'cheer' | 'worry';
export const faceOf = (pose: Pose): Face => {
  const ranked: Array<[Face, number]> = [['worry', pose.worry * 1.2], ['cheer', pose.cheer * 1.1], ['notice', pose.notice], ['talk', pose.talk], ['wait', pose.wait * 0.9]];
  const [face, strength] = ranked.reduce((best, entry) => (entry[1] > best[1] ? entry : best), ['rest', 0.3] as [Face, number]);
  return strength > 0.3 ? face : 'rest';
};

/** How thick a person's arms are drawn and how large its hands, in proportion to its head, and how wide the marker's line round them is. */
export function armSize(c: SymbolContext, p: PersonPlace): {sleeve: number; hand: number; line: number} {
  const line = c.border * 0.95 * 0.85;
  return {sleeve: clamp(0.26 * p.r, 2.4, 12), hand: clamp(0.27 * p.r, 2.6, 12), line};
}

/**
 * One arm: where it starts behind the shoulder (`root`), the point its curve bends towards (`elbow`), where its hand
 * is, and how far it is raised (0: down behind the body, where nothing of it shows and it is not drawn).
 */
export type Arm = {root: Point; elbow: Point; hand: Point; raised: number};

/**
 * Where its arms are. Each pose puts the hands in the corners of the box beside the head, above the shoulders; an arm
 * comes up from behind the shoulder as the pose comes in and goes back behind it as it goes. Everything of an arm,
 * its whole width and its hand, stays inside the box and `CLEAR` px above the text: its curve bends towards its elbow
 * without passing it, so it stays between its root, its elbow and its hand, which are each held there.
 */
export function armsOf(c: SymbolContext, p: PersonPlace, pose: Pose): Arm[] {
  const {sleeve, hand, line} = armSize(c, p);
  const outer = sleeve / 2 + line;
  const reach = hand + line / 2;
  // Nothing of an arm comes lower than this: `CLEAR` px of clean board over the text, and the board's slack.
  const roof = c.top - CLEAR - ROOM_SLACK - 0.4;
  const within = (q: Point, half: number): Point => ({x: clamp(q.x, half + 0.8, c.w - half - 0.8), y: clamp(q.y, half + 0.8, Math.max(half + 0.8, roof - half))});
  const t = c.t;
  // The hand that talks moves with the words; the hands of joy wave.
  const gesture = Math.sin((t / 16) * Math.PI * 2);
  const wave = Math.sin((t / 12) * Math.PI * 2);
  return [-1, 1].map((side) => {
    const x = p.hx + side * (p.r + 0.55 * (c.w / 2 - p.r - p.side));
    // It starts under the outline of the shoulder, where the body hides it.
    const root = within({x, y: torsoTop(c, p, x) + outer + 3}, outer);
    const poses: Array<{weight: number; hand: Point; elbow: Point}> = [];
    const out = (k: number): number => root.x + side * k;
    // Talking: the hand on the side it sends to is raised beside its head, open, and moves as it speaks.
    if (side === pose.way && pose.talk > 0) poses.push({weight: pose.talk, hand: {x: p.hx + side * (p.r + 2.1 * hand + 7), y: p.hy - 0.42 * p.r + 0.06 * p.r * gesture}, elbow: {x: out(1.3 * hand + 8), y: (root.y + p.hy) / 2 + 0.15 * p.r}});
    // A message reaches it: a hand up on the side it came from.
    if (side === pose.way && pose.notice > 0) poses.push({weight: pose.notice, hand: {x: p.hx + side * (p.r + 1.45 * hand + 3), y: p.hy - 0.4 * p.r}, elbow: {x: out(0.9 * hand + 4), y: (root.y + p.hy) / 2}});
    // A tick, as on the answer it waited for: both arms up, the hands waving.
    if (pose.cheer > 0) poses.push({weight: pose.cheer, hand: {x: p.hx + side * (p.r + 1.7 * hand + 4 + 1.5 * wave), y: reach + 1}, elbow: {x: out(hand + 6), y: (root.y + reach) / 2 + 0.1 * p.r}});
    // Worried: both hands to the sides of its face.
    if (pose.worry > 0) poses.push({weight: pose.worry, hand: {x: p.hx + side * (p.r + 0.55 * hand), y: p.hy + 0.22 * p.r}, elbow: {x: out(0.6 * hand + 2), y: root.y - 0.45 * (root.y - p.hy)}});
    const total = poses.reduce((sum, entry) => sum + entry.weight, 0);
    const raised = clamp01(total);
    if (raised < 0.02) return {root, elbow: root, hand: root, raised: 0};
    const blend = (pick: (entry: (typeof poses)[number]) => Point): Point => ({x: poses.reduce((s, e) => s + pick(e).x * e.weight, 0) / total, y: poses.reduce((s, e) => s + pick(e).y * e.weight, 0) / total});
    const handAt = within(blend((e) => e.hand), reach);
    const elbowAt = within(blend((e) => e.elbow), outer);
    // It comes up from behind the shoulder as the pose comes in.
    return {root, elbow: within(mixPoint(root, elbowAt, raised), outer), hand: within(mixPoint(root, handAt, raised), reach), raised};
  });
}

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
/** Which side of its head a person keeps its hourglass: the left, as the badges and counts of a box sit at its top right. */
const GLASS_SIDE = -1;

/** How far a box `hw` x `hh` (half its width and height) turned `angle` radians is to be shrunk to stay inside its own place. */
const fitTurned = (hw: number, hh: number, angle: number): number => {
  const [c, s] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  return Math.min(1, hw / (hw * c + hh * s), hh / (hw * s + hh * c));
};

/**
 * The hourglass beside the head of a person who waits: `height` tall, centred on `at`. Its sand runs from the top
 * bulb into the bottom one over `SAND.run` frames; then it is turned over, end over end in its own place (a little
 * smaller while it turns, so that its corners stay where its sides were), and runs again. It never vanishes. It keeps
 * time by the video's clock, each person's from a moment of its own (`phase`, frames on twos): two people who wait
 * side by side do not turn theirs over together, and a wait that goes on into the next scene goes on with its sand
 * where it was.
 */
const Hourglass: React.FC<{at: Point; height: number; ink: string; sand: string; width: number; t: number; phase: number; strength: number}> = ({at, height, ink, sand, width, t, phase, strength}) => {
  const cycle = SAND.run + SAND.turn;
  const now = (((t + phase) % cycle) + cycle) % cycle;
  const run = clamp01(now / SAND.run);
  const turn = now < SAND.run ? 0 : (now - SAND.run) / SAND.turn;
  const h = height / 2;
  const w = height * 0.32;
  const neck = w * 0.18;
  const angle = turn * Math.PI;
  const shrink = fitTurned(w * 1.25, h, angle);
  // The glass: two bulbs meeting at a narrow neck, with a bar over and under it.
  const glass = `M ${f(-w)} ${f(-h)} C ${f(-w)} ${f(-h * 0.35)}, ${f(-neck)} ${f(-h * 0.12)}, ${f(-neck)} 0 C ${f(-neck)} ${f(h * 0.12)}, ${f(-w)} ${f(h * 0.35)}, ${f(-w)} ${f(h)} M ${f(w)} ${f(-h)} C ${f(w)} ${f(-h * 0.35)}, ${f(neck)} ${f(-h * 0.12)}, ${f(neck)} 0 C ${f(neck)} ${f(h * 0.12)}, ${f(w)} ${f(h * 0.35)}, ${f(w)} ${f(h)}`;
  // The sand: what is left in the top bulb, the heap in the bottom one, and the thread falling between them.
  const top = (1 - run) * h * 0.78;
  const heap = run * h * 0.7;
  return (
    <g transform={`translate(${f(at.x)} ${f(at.y)}) rotate(${((angle * 180) / Math.PI).toFixed(2)}) scale(${shrink.toFixed(3)})`} opacity={strength}>
      {top > 0.5 ? <path d={`M ${f(-w * 0.78 * (top / (h * 0.78)))} ${f(-top - h * 0.08)} L ${f(w * 0.78 * (top / (h * 0.78)))} ${f(-top - h * 0.08)} L 0 ${f(-h * 0.06)} Z`} fill={sand} /> : null}
      {heap > 0.5 ? <path d={`M ${f(-w * 0.85)} ${f(h * 0.94)} Q 0 ${f(h * 0.94 - heap * 1.6)} ${f(w * 0.85)} ${f(h * 0.94)} Z`} fill={sand} /> : null}
      {run > 0 && run < 1 && now < SAND.run ? <path d={`M 0 ${f(-h * 0.05)} L 0 ${f(h * 0.9 - heap)}`} stroke={sand} strokeWidth={width * 0.35} /> : null}
      <path d={glass} fill="none" stroke={ink} strokeWidth={width * 0.75} strokeLinecap="round" />
      <path d={`M ${f(-w * 1.25)} ${f(-h)} L ${f(w * 1.25)} ${f(-h)} M ${f(-w * 1.25)} ${f(h)} L ${f(w * 1.25)} ${f(h)}`} stroke={ink} strokeWidth={width * 1.1} strokeLinecap="round" />
    </g>
  );
};

/**
 * A person's arms, drawn behind its body: each a sleeve of its shirt (`sleeve`, the wash of its box a shade deeper,
 * as a sleeve behind the body is) outlined in its box's marker, from behind the shoulder to a round hand. Only an arm
 * that is raised is drawn.
 */
export const PersonArms: React.FC<{c: SymbolContext; place: PersonPlace; palette: Palette; sleeve: string; opacity: number}> = ({c, place, palette, sleeve, opacity}) => {
  const arms = armsOf(c, place, poseOf(c));
  if (arms.every((arm) => arm.raised <= 0)) return null;
  const size = armSize(c, place);
  const wobble = (k: number): number => signed(c.seed + 71 * (c.boil + 1), k) * 0.3;
  return (
    <g opacity={opacity}>
      {arms.map((arm, k) => {
        if (arm.raised <= 0) return null;
        // Bent towards its elbow, from behind the shoulder to the hand.
        const d = `M ${f(arm.root.x)} ${f(arm.root.y)} Q ${f(arm.elbow.x + wobble(2 * k))} ${f(arm.elbow.y + wobble(2 * k + 1))} ${f(arm.hand.x)} ${f(arm.hand.y)}`;
        return (
          <g key={k}>
            <path d={d} fill="none" stroke={palette.box} strokeWidth={(size.sleeve + 2 * size.line).toFixed(2)} strokeLinecap="round" />
            <path d={d} fill="none" stroke={sleeve} strokeWidth={size.sleeve.toFixed(2)} strokeLinecap="round" />
            <circle cx={f(arm.hand.x)} cy={f(arm.hand.y)} r={f(size.hand)} fill={theme.panel} stroke={palette.box} strokeWidth={size.line.toFixed(2)} />
          </g>
        );
      })}
    </g>
  );
};

/** How a person's head moves: shifted by `dx`, `dy` and tipped by `tilt` degrees about the middle of its shoulders. */
export function headMotion(c: SymbolContext): {dx: number; dy: number; tilt: number} {
  const pose = poseOf(c);
  const {t, seed} = c;
  // At ease it breathes and sways; it leans to the side it talks to, tips its head while it waits, bobs with joy, shakes when worried.
  const breath = 0.6 * Math.sin((t / 96) * 2 * Math.PI + unit(seed, 45) * 6);
  const sway = 2.2 * Math.sin((t / 170) * 2 * Math.PI + unit(seed, 46) * 6) * (1 - 0.6 * pose.talk);
  const tilt = sway + pose.way * 5 * pose.talk + GLASS_SIDE * 7 * pose.wait + pose.way * 3 * pose.notice;
  const dx = pose.way * 2.2 * pose.talk + 1.1 * pose.worry * Math.sin((t / 6) * 2 * Math.PI);
  const dy = -breath + 1.2 * pose.wait - 1.2 * pose.notice - 1.2 * pose.cheer * Math.abs(Math.sin((t / 20) * 2 * Math.PI));
  return {dx, dy, tilt};
}

/**
 * The region a person's body is drawn in: everything in `area` but its head, where the head has moved to. The body is
 * clipped to it, so the line of its neck, which runs inside the head, never shows through the face, however faint the
 * head is drawn as it comes in or goes, and the white of the head can fade with the rest of its drawing.
 */
export function bodyRegion(c: SymbolContext, p: PersonPlace, area: {x: number; y: number; w: number; h: number}): string {
  // As the head's transform writes it, so the hole sits exactly under the head.
  const motion = headMotion(c);
  const [dx, dy, tilt] = [Number(f(motion.dx)), Number(f(motion.dy)), Number(motion.tilt.toFixed(2))];
  const angle = (tilt * Math.PI) / 180;
  const reach = p.hy - p.shoulders;
  const cx = p.hx - reach * Math.sin(angle) + dx;
  const cy = p.shoulders + reach * Math.cos(angle) + dy;
  const r = p.r;
  const box = `M ${f(area.x)} ${f(area.y)} H ${f(area.x + area.w)} V ${f(area.y + area.h)} H ${f(area.x)} Z`;
  const hole = `M ${f(cx - r)} ${f(cy)} A ${f(r)} ${f(r)} 0 1 0 ${f(cx + r)} ${f(cy)} A ${f(r)} ${f(r)} 0 1 0 ${f(cx - r)} ${f(cy)} Z`;
  return `${box} ${hole}`;
}

/** A person's head, face and hair, and the hourglass or the strokes of joy by it, over the body its shell drew. */
export const PersonFigure: React.FC<{c: SymbolContext; place: PersonPlace; palette: Palette; opacity: number}> = ({c, place, palette, opacity}) => {
  const p = place;
  const pose = poseOf(c);
  const face = faceOf(pose);
  const {t, seed, boil, border} = c;
  const ink = palette.box;
  const pen = theme.text;

  const {dx, dy, tilt} = headMotion(c);

  const head = handRim(circleRim({x: p.hx, y: p.hy}, p.r, p.r, 14), {seed: seed + 51, boil, start: 0.62 + 0.1 * unit(seed, 47), overshoot: 12, drift: -1.2, bow: 0.7, jitter: 0.45});
  const hair = hairOf(seed, p.hx, p.hy, p.r);
  const hairInk = hair.dark ? theme.text : palette.own;
  const hairFill = hair.dark ? tone(theme.panel, theme.text, 0.82) : tone(theme.panel, palette.own, 0.7);
  const width = border * 0.95;

  // Where it looks: at what it talks to, aside at its hourglass while it waits, up to what reached it.
  const look = face === 'talk' ? {x: pose.way, y: 0} : face === 'wait' ? {x: GLASS_SIDE * 0.9, y: -0.35} : face === 'notice' ? {x: pose.way * 0.6, y: -0.6} : {x: 0.25 * Math.sin(t / 53), y: 0};
  const eye = {rx: Math.max(1.3, 0.095 * p.r), ry: Math.max(1.7, 0.125 * p.r)};
  const eyeY = p.hy - 0.02 * p.r + look.y * 0.08 * p.r;
  const eyes = [-1, 1].map((side) => ({x: p.hx + side * 0.36 * p.r + look.x * 0.1 * p.r, y: eyeY}));
  // It blinks for two drawings every 132 frames, as it does everything, on twos.
  const blink = face !== 'cheer' && face !== 'worry' && (t + 2 * Math.floor(unit(seed, 48) * 65)) % 132 < 4;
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
    if (face === 'wait') return <path d={`M ${f(p.hx - 0.2 * m + GLASS_SIDE * 0.2 * m)} ${f(mouthY + 0.07 * p.r)} L ${f(p.hx + 0.9 * m + GLASS_SIDE * 0.2 * m)} ${f(mouthY + 0.03 * p.r)}`} fill="none" stroke={pen} strokeWidth={width * 0.75} strokeLinecap="round" />;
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
        <g key={k}>
          <ellipse cx={f(e.x)} cy={f(e.y)} rx={f(eye.rx * (face === 'notice' ? 1.2 : 1))} ry={f(eye.ry * (face === 'notice' ? 1.25 : 1))} fill={pen} />
          {/* A glint of the board's white in each eye, where it is large enough to hold one. */}
          {eye.rx >= 2.4 ? <circle cx={f(e.x + eye.rx * 0.32)} cy={f(e.y - eye.ry * 0.36)} r={f(eye.rx * 0.34)} fill={theme.panel} /> : null}
        </g>
      ),
    );

  // Waiting: an hourglass in the top left corner, above its shoulder, clear of a badge or a count at the top right.
  const glassRoom = {height: Math.min(1.7 * p.r, p.shoulders - c.inset - width - 5, 64), x: p.hx + GLASS_SIDE * (p.r + Math.max(10, 0.5 * (c.w / 2 - p.r - c.inset)))};
  const hourglass =
    pose.wait > 0.05 && glassRoom.height >= 12 ? (
      <Hourglass at={{x: glassRoom.x, y: c.inset + width + 1 + glassRoom.height / 2}} height={glassRoom.height} ink={ink} sand={tone(theme.panel, palette.own, 0.55)} width={width} t={t} phase={2 * Math.floor(unit(seed, 49) * 34)} strength={clamp01(pose.wait * 1.5)} />
    ) : null;

  return (
    <g>
      <g opacity={opacity}>{hourglass}</g>
      <g transform={`translate(${f(dx)} ${f(dy)}) rotate(${tilt.toFixed(2)} ${f(p.hx)} ${f(p.shoulders)})`}>
        <g opacity={opacity}>
          {/* The white of its head fades with its drawing: the body under it is clipped clear of it (`bodyRegion`). */}
          <circle cx={f(p.hx)} cy={f(p.hy)} r={f(p.r)} fill={theme.panel} />
          {hair.shapes.map((shape, k) => (
            <path key={`hair${k}`} d={smooth(shape, true)} fill={hairFill} stroke={hairInk} strokeWidth={width * 0.7} strokeLinejoin="round" />
          ))}
          <path d={head.d} fill="none" stroke={ink} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
          {face === 'cheer' || face === 'rest' || face === 'talk' ? [-1, 1].map((side) => <ellipse key={`blush${side}`} cx={f(p.hx + side * 0.56 * p.r)} cy={f(p.hy + 0.22 * p.r)} rx={f(0.15 * p.r)} ry={f(0.085 * p.r)} fill={tone(theme.panel, COLOR_HEX.pink, face === 'cheer' ? 0.35 : 0.18)} />) : null}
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
    </g>
  );
};
