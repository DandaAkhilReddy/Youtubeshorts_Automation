import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type ResolvedSequence} from '../../src/core/resolve';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import {pointOn} from '../../src/video/kit/geometry';
import {MARK_RADIUS, MAX_FONT, layoutSequence, orderMessages} from '../../src/video/scenes/sequence/layout';
import {
  ENTRANCE_STAGGER,
  HOP_FRAMES,
  LATE_RESERVE,
  MIN_HOP_FRAMES,
  SETTLE_FRAMES,
  computeSequenceState,
  firstMessageFrame,
  messageTimings,
} from '../../src/video/scenes/sequence/state';
import {COLOR_HEX, STAGE, STAGE_WITH_CAPTIONS, TYPE, theme, type Rect} from '../../src/video/theme';

type Message = ResolvedSequence['messages'][number];

const actors: ResolvedSequence['actors'] = [
  {id: 'user', kind: 'user', label: 'User'},
  {id: 'api', kind: 'gateway', label: 'API', color: 'amber'},
  {id: 'db', kind: 'database', label: 'Database'},
];

const visual = (messages: Message[], who = actors): ResolvedSequence => ({type: 'sequence', actors: who, messages});

const basic = visual([
  {frame: 30, from: 'user', to: 'api', label: 'GET /cart'},
  {frame: 90, from: 'api', to: 'db', label: 'SELECT', kind: 'fail'},
  {frame: 150, from: 'api', to: 'api', label: 'retry'},
  {frame: 210, from: 'api', to: 'user', label: '200 OK', kind: 'reply'},
]);

/** The largest sequence the schema allows, with every label at its maximum length. */
const largest = visual(
  [
    {frame: 20, from: 'a', to: 'b', label: 'POST /oauth/token v2'},
    {frame: 60, from: 'b', to: 'b', label: 'verify client secret'},
    {frame: 100, from: 'b', to: 'c', label: 'INCR quota:client:42'},
    {frame: 140, from: 'c', to: 'b', label: 'allowed: 58 requests', kind: 'reply'},
    {frame: 180, from: 'a', to: 'd', label: 'publish audit events', kind: 'fail'},
    {frame: 220, from: 'd', to: 'd', label: 'flush buffer to disk', kind: 'fail'},
    {frame: 260, from: 'd', to: 'a', label: 'event: bus degraded!', kind: 'async'},
    {frame: 300, from: 'c', to: 'c', label: 'sign JWT, exp 3600 s', kind: 'reply'},
    {frame: 340, from: 'b', to: 'a', label: '200 access_token JWT', kind: 'reply'},
  ],
  [
    {id: 'a', kind: 'agent', label: 'Orchestrator'},
    {id: 'b', kind: 'lock', label: 'Auth Service'},
    {id: 'c', kind: 'cache', label: 'Rate Limiter'},
    {id: 'd', kind: 'queue', label: 'Notification'},
  ],
);

const smallest = visual(
  [{frame: 12, from: 'a', to: 'b', label: 'ping'}],
  [
    {id: 'a', kind: 'client', label: 'A'},
    {id: 'b', kind: 'server', label: 'B'},
  ],
);

const messageAt = (v: ResolvedSequence, frame: number, index: number) => computeSequenceState(v, frame).messages[index]!;
const actorAt = (v: ResolvedSequence, frame: number, id: string) => computeSequenceState(v, frame).actors.find((a) => a.id === id)!;

describe('computeSequenceState: one message over time', () => {
  it('shows nothing of a message before it fires', () => {
    for (const frame of [0, 15, 29]) {
      const m = messageAt(basic, frame, 0);
      expect(m).toMatchObject({appear: 0, progress: 0, head: 0, dot: 0, impact: 0, shake: 0});
    }
  });

  it('starts from zero on the firing frame and is visibly under way one frame later', () => {
    expect(messageAt(basic, 30, 0)).toMatchObject({appear: 0, progress: 0, dot: 0});
    const next = messageAt(basic, 31, 0);
    expect(next.appear).toBeGreaterThan(0);
    expect(next.progress).toBeGreaterThan(0);
    expect(next.dot).toBeGreaterThan(0);
  });

  it('is half way along the arrow half way through the hop, with the dot fully visible', () => {
    const m = messageAt(basic, 30 + HOP_FRAMES / 2, 0);
    expect(m.progress).toBeCloseTo(0.5, 5);
    expect(m.dot).toBe(1);
    expect(m.head).toBe(0);
  });

  it('never moves backwards along the arrow', () => {
    let previous = 0;
    for (let frame = 30; frame <= 30 + HOP_FRAMES; frame++) {
      const {progress} = messageAt(basic, frame, 0);
      expect(progress).toBeGreaterThanOrEqual(previous);
      previous = progress;
    }
    expect(previous).toBe(1);
  });

  it('has arrived after the hop: full arrow, arrowhead in, dot gone', () => {
    const arrival = 30 + HOP_FRAMES;
    expect(messageAt(basic, arrival, 0).progress).toBe(1);
    expect(messageAt(basic, arrival, 0).head).toBeGreaterThan(0);
    const later = messageAt(basic, arrival + 40, 0);
    expect(later.progress).toBe(1);
    expect(later.dot).toBe(0);
    expect(later.impact).toBe(0);
    expect(later.appear).toBeCloseTo(1, 2);
    expect(later.head).toBeCloseTo(1, 2);
  });

  it('defaults to a call in the colour of the sender', () => {
    const m = messageAt(basic, 300, 0);
    expect(m.kind).toBe('call');
    expect(m.color).toBe(COLOR_HEX.blue); // user
    expect(messageAt(basic, 300, 3)).toMatchObject({kind: 'reply', color: COLOR_HEX.amber}); // explicit actor colour
  });

  it('marks a message from an actor to itself', () => {
    expect(messageAt(basic, 300, 2).self).toBe(true);
    expect(messageAt(basic, 300, 0).self).toBe(false);
  });
});

describe('computeSequenceState: newest message stays bright, older ones settle', () => {
  it('keeps a message fresh until a later one fires, then calms it over SETTLE_FRAMES', () => {
    expect(messageAt(basic, 89, 0).fresh).toBe(1);
    expect(messageAt(basic, 90, 0).fresh).toBe(1);
    const during = messageAt(basic, 90 + SETTLE_FRAMES / 2, 0).fresh;
    expect(during).toBeGreaterThan(0);
    expect(during).toBeLessThan(1);
    expect(messageAt(basic, 90 + SETTLE_FRAMES, 0).fresh).toBe(0);
    expect(messageAt(basic, 500, 0).fresh).toBe(0);
  });

  it('leaves the last message fresh for the rest of the scene', () => {
    expect(messageAt(basic, 5000, 3).fresh).toBe(1);
  });

  it('has exactly one fresh message once everything has settled', () => {
    for (const frame of [80, 140, 200, 400]) {
      const fresh = computeSequenceState(basic, frame)
        .messages.filter((m) => m.appear > 0)
        .filter((m) => m.fresh === 1);
      expect(fresh).toHaveLength(1);
    }
  });
});

describe('computeSequenceState: failed messages', () => {
  it('is red, shakes on impact and never pings the receiver', () => {
    const arrival = 90 + HOP_FRAMES;
    expect(messageAt(basic, arrival + 3, 1).color).toBe(theme.fail);
    expect(Math.abs(messageAt(basic, arrival + 3, 1).shake)).toBeGreaterThan(0);
    expect(messageAt(basic, arrival + 3, 1).head).toBeGreaterThan(0);
    for (let frame = 90; frame < 150; frame++) expect(actorAt(basic, frame, 'db').pulse).toBe(0);
  });

  it('does not shake messages that arrive', () => {
    for (let frame = 30; frame < 90; frame++) expect(messageAt(basic, frame, 0).shake).toBe(0);
  });
});

describe('computeSequenceState: actors', () => {
  it('pings the receiver as the message arrives, and nobody else', () => {
    const frame = 30 + HOP_FRAMES + 6;
    expect(actorAt(basic, frame, 'api').pulse).toBeGreaterThan(0.9);
    expect(actorAt(basic, frame, 'user').pulse).toBe(0);
    expect(actorAt(basic, frame, 'db').pulse).toBe(0);
    expect(actorAt(basic, 30 + HOP_FRAMES + 30, 'api').pulse).toBe(0);
  });

  it('pings an actor when its own loop closes', () => {
    expect(actorAt(basic, 150 + HOP_FRAMES + 6, 'api').pulse).toBeGreaterThan(0.9);
  });

  it('lights the sender while its message is on the way', () => {
    expect(actorAt(basic, 30 + HOP_FRAMES / 2, 'user').glow).toBeGreaterThan(0.3);
    expect(actorAt(basic, 30 + HOP_FRAMES / 2, 'api').glow).toBe(0);
    expect(actorAt(basic, 30 + HOP_FRAMES + 10, 'user').glow).toBe(0);
  });

  it('pops actors in one after another and draws each lifeline after its card', () => {
    const at0 = computeSequenceState(basic, 0).actors;
    expect(at0.every((a) => a.appear === 0 && a.lifeline === 0)).toBe(true);

    const early = computeSequenceState(basic, ENTRANCE_STAGGER + 1).actors;
    expect(early[0]!.appear).toBeGreaterThan(early[1]!.appear);
    expect(early[1]!.appear).toBeGreaterThan(0);
    expect(early[2]!.appear).toBe(0);
    expect(early[0]!.lifeline).toBe(0);

    const settled = computeSequenceState(basic, 60).actors;
    for (const a of settled) {
      expect(a.appear).toBeCloseTo(1, 2);
      expect(a.lifeline).toBe(1);
    }
  });

  it('starts the entrance early with entranceLead, so frame 0 already shows the actors', () => {
    const led = computeSequenceState(basic, 0, {entranceLead: 9}).actors;
    expect(led[0]!.appear).toBeGreaterThan(0.5);
    expect(led[2]!.appear).toBeGreaterThan(0);
    expect(led[0]!.lifeline).toBeGreaterThan(0);
    // The lead shifts the entrance only; messages keep their cue frames.
    expect(computeSequenceState(basic, 31, {entranceLead: 9}).messages).toEqual(computeSequenceState(basic, 31).messages);
  });

  it('resolves colours from the actor, falling back to its kind', () => {
    const state = computeSequenceState(basic, 60);
    expect(state.actors.map((a) => a.color)).toEqual([COLOR_HEX.blue, COLOR_HEX.amber, COLOR_HEX.violet]);
  });
});

describe('computeSequenceState: messages on the same frame', () => {
  const fanOut = visual([
    {frame: 40, from: 'api', to: 'user', label: 'first'},
    {frame: 40, from: 'api', to: 'db', label: 'second'},
    {frame: 40, from: 'api', to: 'api', label: 'third'},
    {frame: 100, from: 'db', to: 'api', label: 'later', kind: 'reply'},
  ]);

  it('keeps storyboard order for rows', () => {
    expect(computeSequenceState(fanOut, 60).messages.map((m) => m.label)).toEqual(['first', 'second', 'third', 'later']);
    expect(computeSequenceState(fanOut, 60).messages.map((m) => m.index)).toEqual([0, 1, 2, 3]);
  });

  it('animates them together and treats them as equally new', () => {
    const [a, b, c] = computeSequenceState(fanOut, 48).messages;
    expect(a!.progress).toBe(b!.progress);
    expect(b!.progress).toBe(c!.progress);
    expect([a!.fresh, b!.fresh, c!.fresh]).toEqual([1, 1, 1]);
    const settled = computeSequenceState(fanOut, 100 + SETTLE_FRAMES).messages;
    expect(settled.map((m) => m.fresh)).toEqual([0, 0, 0, 1]);
  });

  it('sorts messages by frame, ties by position, whatever order they are given in', () => {
    const shuffled = visual([fanOut.messages[3]!, fanOut.messages[0]!, fanOut.messages[1]!, fanOut.messages[2]!]);
    expect(orderMessages(shuffled.messages).map((m) => m.label)).toEqual(['first', 'second', 'third', 'later']);
    expect(computeSequenceState(shuffled, 60)).toEqual(computeSequenceState(fanOut, 60));
    expect(layoutSequence(shuffled, STAGE)).toEqual(layoutSequence(fanOut, STAGE));
  });
});

describe('computeSequenceState: cues at the two ends of a scene', () => {
  const eager = visual([
    {frame: 0, from: 'db', to: 'user', label: 'first'},
    {frame: 5, from: 'user', to: 'api', label: 'second'},
    {frame: 60, from: 'api', to: 'db', label: 'third'},
  ]);

  it('holds a message cued on the first frame until every actor is on screen', () => {
    const ready = firstMessageFrame(3);
    expect(ready).toBe(2 * ENTRANCE_STAGGER + 8);
    for (let frame = 0; frame <= ready; frame++) {
      expect(messageAt(eager, frame, 0)).toMatchObject({appear: 0, progress: 0, dot: 0});
    }
    const after = computeSequenceState(eager, ready + 1);
    expect(after.messages[0]!.appear).toBeGreaterThan(0);
    expect(after.messages[0]!.progress).toBeGreaterThan(0);
    for (const actor of after.actors) {
      expect(actor.appear).toBeGreaterThan(0.9);
      expect(actor.lifeline).toBeGreaterThan(0.5);
    }
  });

  it('fires cues that fall inside the entrance together, in storyboard order, and leaves later cues alone', () => {
    expect(messageTimings(eager)).toEqual([
      {start: firstMessageFrame(3), hop: HOP_FRAMES},
      {start: firstMessageFrame(3), hop: HOP_FRAMES},
      {start: 60, hop: HOP_FRAMES},
    ]);
    const state = computeSequenceState(eager, firstMessageFrame(3) + 6);
    expect(state.messages.map((m) => m.label)).toEqual(['first', 'second', 'third']);
    expect(state.messages[0]!.progress).toBe(state.messages[1]!.progress);
    expect([state.messages[0]!.fresh, state.messages[1]!.fresh]).toEqual([1, 1]);
  });

  it('waits less when the entrance itself started early', () => {
    expect(firstMessageFrame(2, 9)).toBe(2);
    expect(firstMessageFrame(4, 9)).toBe(8);
    expect(firstMessageFrame(2, 40)).toBe(0);
    const led = computeSequenceState(eager, 6, {entranceLead: 9});
    expect(led.messages[0]!.appear).toBeGreaterThan(0);
  });

  const sceneFrames = 300;
  const deadline = sceneFrames - LATE_RESERVE;
  const late = visual([
    {frame: 100, from: 'user', to: 'api', label: 'on time'},
    {frame: deadline - 11, from: 'api', to: 'db', label: 'late'},
    {frame: deadline - 3, from: 'db', to: 'api', label: 'later', kind: 'reply'},
    {frame: sceneFrames - 1, from: 'api', to: 'user', label: 'last frame', kind: 'reply'},
  ]);

  it('hurries a message cued in the last moments so it lands before the scene leaves', () => {
    const timings = messageTimings(late, {sceneFrames});
    expect(timings[0]).toEqual({start: 100, hop: HOP_FRAMES});
    // Late, but there is still room for a shorter crossing from its own cue.
    expect(timings[1]).toEqual({start: deadline - 11, hop: 11});
    // Too late even for the fastest crossing: these start early instead.
    expect(timings[2]).toEqual({start: deadline - MIN_HOP_FRAMES, hop: MIN_HOP_FRAMES});
    expect(timings[3]).toEqual({start: deadline - MIN_HOP_FRAMES, hop: MIN_HOP_FRAMES});
    for (const timing of timings) expect(timing.start + timing.hop).toBeLessThanOrEqual(deadline);

    const landed = computeSequenceState(late, deadline, {sceneFrames});
    for (const m of landed.messages) expect(m.progress).toBe(1);
    expect(landed.messages[3]!.head).toBeGreaterThan(0);
  });

  it('never lets a hurried message overtake an earlier one', () => {
    const starts = messageTimings(late, {sceneFrames}).map((t) => t.start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    expect(computeSequenceState(late, deadline, {sceneFrames}).messages.map((m) => m.label)).toEqual(['on time', 'late', 'later', 'last frame']);
  });

  it('keeps cue frames when the length of the scene is unknown', () => {
    expect(messageTimings(late).map((t) => t.start)).toEqual([100, deadline - 11, deadline - 3, sceneFrames - 1]);
    expect(messageTimings(late).every((t) => t.hop === HOP_FRAMES)).toBe(true);
    expect(computeSequenceState(late, 150, {sceneFrames})).toEqual(computeSequenceState(late, 150));
  });

  it('pings the receiver when a hurried message lands, not when a full crossing would have', () => {
    const arrival = deadline - 11 + 11;
    expect(computeSequenceState(late, arrival + 5, {sceneFrames}).actors.find((a) => a.id === 'db')!.pulse).toBeGreaterThan(0.8);
  });

  it('prefers the entrance over the deadline in a scene too short for both', () => {
    const cramped = visual([{frame: 0, from: 'user', to: 'db', label: 'x'}]);
    const [timing] = messageTimings(cramped, {sceneFrames: 30});
    expect(timing).toEqual({start: firstMessageFrame(3), hop: MIN_HOP_FRAMES});
  });
});

describe('computeSequenceState: determinism', () => {
  it('returns the same state for the same frame, whatever was computed before', () => {
    const first = computeSequenceState(largest, 187, {entranceLead: 9});
    computeSequenceState(largest, 12);
    computeSequenceState(largest, 400);
    expect(computeSequenceState(largest, 187, {entranceLead: 9})).toEqual(first);
  });

  it('does not modify its input', () => {
    const before = JSON.stringify(largest);
    for (let frame = 0; frame < 400; frame += 7) computeSequenceState(largest, frame);
    expect(JSON.stringify(largest)).toBe(before);
  });
});

describe('computeSequenceState: limits of the schema', () => {
  it('handles 4 actors and 9 messages with every value in range on every frame', () => {
    for (let frame = 0; frame <= 420; frame++) {
      const state = computeSequenceState(largest, frame, {entranceLead: 9});
      expect(state.actors).toHaveLength(4);
      expect(state.messages).toHaveLength(9);
      for (const a of state.actors) {
        for (const value of [a.appear, a.lifeline, a.glow, a.pulse]) expect(Number.isFinite(value)).toBe(true);
        expect(a.appear).toBeGreaterThanOrEqual(0);
        expect(a.appear).toBeLessThan(1.25);
        for (const value of [a.lifeline, a.glow, a.pulse]) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
      }
      for (const m of state.messages) {
        for (const value of [m.progress, m.dot, m.impact, m.fresh]) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
        expect(Math.abs(m.shake)).toBeLessThanOrEqual(1);
        expect(m.appear).toBeLessThan(1.25);
        expect(m.head).toBeLessThan(1.25);
      }
    }
  });

  it('fires the nine messages one at a time, top to bottom', () => {
    const shown = (frame: number): number => computeSequenceState(largest, frame).messages.filter((m) => m.appear > 0).length;
    expect(shown(20)).toBe(0);
    largest.messages.forEach((message, index) => expect(shown(message.frame + 1)).toBe(index + 1));
  });

  it('handles 2 actors and 1 message', () => {
    const state = computeSequenceState(smallest, 12 + HOP_FRAMES + 20);
    expect(state.actors).toHaveLength(2);
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]).toMatchObject({progress: 1, fresh: 1, dot: 0});
  });

  it('survives a message that names an unknown actor', () => {
    const broken = visual([{frame: 10, from: 'ghost', to: 'api', label: 'boo'}]);
    expect(() => computeSequenceState(broken, 40)).not.toThrow();
    expect(layoutSequence(broken, STAGE).messages).toEqual([null]);
  });
});

describe('layoutSequence', () => {
  const right = (stage: Rect): number => stage.x + stage.width;
  const bottom = (stage: Rect): number => stage.y + stage.height;
  const cases: Array<[string, ResolvedSequence, Rect]> = [
    ['largest, full stage', largest, STAGE],
    ['largest, stage with captions', largest, STAGE_WITH_CAPTIONS],
    ['smallest, full stage', smallest, STAGE],
    ['basic, full stage', basic, STAGE],
  ];

  it.each(cases)('keeps everything inside the stage: %s', (_name, v, stage) => {
    const layout = layoutSequence(v, stage);
    const inside = (x: number, y: number): void => {
      expect(x).toBeGreaterThanOrEqual(stage.x - 0.01);
      expect(x).toBeLessThanOrEqual(right(stage) + 0.01);
      expect(y).toBeGreaterThanOrEqual(stage.y - 0.01);
      expect(y).toBeLessThanOrEqual(bottom(stage) + 0.01);
    };
    for (const box of Object.values(layout.boxes)) {
      inside(box.cx - box.w / 2, box.cy - box.h / 2);
      inside(box.cx + box.w / 2, box.cy + box.h / 2);
    }
    for (const lifeline of layout.lifelines) {
      inside(lifeline.x, lifeline.top);
      inside(lifeline.x, lifeline.bottom);
    }
    for (const geometry of layout.messages) {
      expect(geometry).not.toBeNull();
      const {pill, path: arrow, ghost} = geometry!;
      inside(pill.cx - pill.w / 2, pill.cy - pill.h / 2);
      inside(pill.cx + pill.w / 2, pill.cy + pill.h / 2);
      for (const curve of ghost ? [arrow, ghost] : [arrow]) {
        for (let i = 0; i <= 10; i++) {
          const p = pointOn(curve, i / 10);
          inside(p.x, p.y);
        }
      }
    }
  });

  it.each(cases)('keeps labels at a readable size and cards apart: %s', (_name, v, stage) => {
    const layout = layoutSequence(v, stage);
    expect(layout.fontSize).toBeGreaterThanOrEqual(TYPE.small);
    expect(layout.fontSize).toBeLessThanOrEqual(MAX_FONT);
    const boxes = Object.values(layout.boxes).sort((a, b) => a.cx - b.cx);
    for (let i = 1; i < boxes.length; i++) {
      const gap = boxes[i]!.cx - boxes[i]!.w / 2 - (boxes[i - 1]!.cx + boxes[i - 1]!.w / 2);
      // A card grows by 5% while it pulses; two neighbours must still not touch.
      expect(gap).toBeGreaterThan(boxes[i]!.w * 0.05);
    }
  });

  it.each(cases)('stacks messages top to bottom without overlap: %s', (_name, v, stage) => {
    const layout = layoutSequence(v, stage);
    const cardBottom = Math.max(...Object.values(layout.boxes).map((box) => box.cy + box.h / 2));
    /** Vertical extent of a row: its label and its arrow. */
    const extent = (index: number): {top: number; bottom: number} => {
      const {pill, path: arrow} = layout.messages[index]!;
      const ys = [pill.cy - pill.h / 2, pill.cy + pill.h / 2, arrow.p0.y, arrow.p1.y];
      return {top: Math.min(...ys), bottom: Math.max(...ys)};
    };
    expect(extent(0).top).toBeGreaterThan(cardBottom);
    for (let i = 1; i < layout.messages.length; i++) {
      expect(extent(i).top).toBeGreaterThan(extent(i - 1).bottom);
    }
  });

  it.each(cases)('leaves room for a card to swell and a label to overshoot: %s', (_name, v, stage) => {
    const layout = layoutSequence(v, stage);
    for (const box of Object.values(layout.boxes)) {
      // NodeCard grows 5% as it pulses.
      expect(box.cy - (box.h / 2) * 1.05).toBeGreaterThanOrEqual(stage.y);
      expect(box.cx - (box.w / 2) * 1.05).toBeGreaterThanOrEqual(stage.x);
      expect(box.cx + (box.w / 2) * 1.05).toBeLessThanOrEqual(right(stage));
    }
    for (const geometry of layout.messages) {
      const {pill} = geometry!;
      // A label pops in through about 102% of its size.
      expect(pill.cx - (pill.w / 2) * 1.02).toBeGreaterThanOrEqual(stage.x);
      expect(pill.cx + (pill.w / 2) * 1.02).toBeLessThanOrEqual(right(stage));
    }
  });

  it.each(cases)('keeps each label closer to its own arrow than to the arrow above: %s', (_name, v, stage) => {
    const layout = layoutSequence(v, stage);
    const rows = layout.messages.map((geometry) => geometry!);
    rows.forEach((row, index) => {
      if (row.self) return;
      const own = row.path.p0.y - (row.pill.cy + row.pill.h / 2);
      expect(own).toBeGreaterThanOrEqual(10);
      // The cross of a failed message fits between the label and the line.
      expect(MARK_RADIUS * layout.weight).toBeLessThanOrEqual(own + 0.5);
      const above = rows[index - 1];
      if (!above) return;
      const aboveBottom = Math.max(above.path.p0.y, above.path.p1.y);
      expect(row.pill.cy - row.pill.h / 2 - aboveBottom).toBeGreaterThan(own);
    });
  });

  it('gives a short conversation larger cards and labels, as sparse diagrams get', () => {
    const sparse = layoutSequence(smallest, STAGE);
    const dense = layoutSequence(largest, STAGE);
    const card = (layout: ReturnType<typeof layoutSequence>) => Object.values(layout.boxes)[0]!;
    expect(card(sparse).w).toBeGreaterThan(280);
    expect(card(sparse).h).toBeGreaterThan(220);
    expect(sparse.cardScale).toBeGreaterThan(1);
    expect(sparse.fontSize).toBe(MAX_FONT);
    expect(dense.cardScale).toBeLessThan(1);
    expect(card(dense).h).toBeLessThan(card(sparse).h);
    // The block of a one-message scene covers more than half the stage.
    const top = Math.min(...Object.values(sparse.boxes).map((box) => box.cy - box.h / 2));
    const end = Math.max(...sparse.lifelines.map((l) => l.bottom));
    expect(end - top).toBeGreaterThan(STAGE.height * 0.5);
  });

  it('keeps full-size cards once messages need the room', () => {
    const six = visual(Array.from({length: 6}, (_, i) => ({frame: 20 + i * 30, from: 'user', to: 'api', label: `m${i}`})));
    expect(layoutSequence(six, STAGE).cardScale).toBe(1);
  });

  it('never sizes a card icon for more width than the card has', () => {
    const fewAmongFour = visual(largest.messages.slice(0, 2), largest.actors);
    const layout = layoutSequence(fewAmongFour, STAGE);
    const box = Object.values(layout.boxes)[0]!;
    expect(layout.cardScale).toBeLessThanOrEqual(box.w / 250 + 1e-9);
  });

  it('shrinks the labels of a scene whose loop label would otherwise leave the stage', () => {
    const wide = visual([
      {frame: 20, from: 'api', to: 'api', label: 'is 35 > 34 ? accept!'},
      {frame: 60, from: 'api', to: 'db', label: 'ok'},
    ]);
    const layout = layoutSequence(wide, STAGE);
    expect(layout.fontSize).toBeLessThan(MAX_FONT);
    expect(layout.fontSize).toBeGreaterThanOrEqual(TYPE.small);
    const {pill, path: loop} = layout.messages[0]!;
    expect(pill.cx + pill.w / 2).toBeLessThanOrEqual(right(STAGE));
    const reach = Math.max(...[0.25, 0.5, 0.75].map((t) => pointOn(loop, t).x));
    expect(pill.cx - pill.w / 2).toBeGreaterThan(reach);
  });

  it('spreads few messages out and packs many in', () => {
    const few = layoutSequence(visual(basic.messages.slice(0, 2)), STAGE);
    const many = layoutSequence(largest, STAGE);
    expect(few.pitch).toBeGreaterThan(many.pitch * 1.8);
    expect(few.fontSize).toBeGreaterThan(many.fontSize);
    expect(many.pitch).toBeGreaterThanOrEqual(80);
  });

  it('centres a short conversation in the stage', () => {
    const layout = layoutSequence(smallest, STAGE);
    const top = Math.min(...Object.values(layout.boxes).map((box) => box.cy - box.h / 2));
    const end = Math.max(...layout.lifelines.map((l) => l.bottom));
    expect(top - STAGE.y).toBeGreaterThan(150);
    expect(Math.abs(top - STAGE.y - (bottom(STAGE) - end))).toBeLessThan(12);
  });

  it('draws a normal message from the sender lifeline to the receiver lifeline', () => {
    const layout = layoutSequence(basic, STAGE);
    const x = (id: string): number => layout.lifelines.find((l) => l.id === id)!.x;
    const first = layout.messages[0]!;
    expect(first.self).toBe(false);
    expect(first.ghost).toBeNull();
    expect(first.path.p0.x).toBeCloseTo(x('user'));
    expect(first.path.p1.x).toBeCloseTo(x('api'));
    expect(first.path.p0.y).toBeCloseTo(first.path.p1.y);
    // The label sits above its arrow.
    expect(first.pill.cy + first.pill.h / 2).toBeLessThan(first.path.p0.y);
  });

  it('stops a failed message short of the receiver and keeps the missing stretch', () => {
    const layout = layoutSequence(basic, STAGE);
    const x = (id: string): number => layout.lifelines.find((l) => l.id === id)!.x;
    const failed = layout.messages[1]!;
    expect(failed.path.p0.x).toBeCloseTo(x('api'));
    expect(failed.path.p1.x).toBeLessThan(x('db') - 50);
    expect(failed.path.p1.x).toBeGreaterThan(x('api'));
    expect(failed.ghost!.p0.x).toBeCloseTo(failed.path.p1.x);
    expect(failed.ghost!.p1.x).toBeCloseTo(x('db'));
  });

  it('draws a self message as a loop on one lifeline with the label beside it', () => {
    const layout = layoutSequence(basic, STAGE);
    const x = layout.lifelines.find((l) => l.id === 'api')!.x;
    const loop = layout.messages[2]!;
    expect(loop.self).toBe(true);
    expect(loop.path.p0.x).toBeCloseTo(x);
    expect(loop.path.p1.x).toBeCloseTo(x);
    expect(loop.path.p1.y).toBeGreaterThan(loop.path.p0.y);
    const reach = Math.max(...[0.25, 0.5, 0.75].map((t) => Math.abs(pointOn(loop.path, t).x - x)));
    expect(reach).toBeGreaterThan(30);
    // The label starts beyond the widest point of the loop.
    expect(Math.abs(loop.pill.cx - x) - loop.pill.w / 2).toBeGreaterThan(reach);
  });

  it('opens a loop towards the side with more room', () => {
    const layout = layoutSequence(largest, STAGE);
    const onLeft = layout.messages[1]!; // second of four lifelines
    const onRight = layout.messages[5]!; // last lifeline
    expect(onLeft.pill.cx).toBeGreaterThan(onLeft.path.p0.x);
    expect(onRight.pill.cx).toBeLessThan(onRight.path.p0.x);
  });
});

describe('sequence fixtures', () => {
  const fixtures = ['sequence-mcp-tool-call.json', 'sequence-token-exchange.json', 'sequence-review.json'];

  it.each(fixtures)('%s is a valid storyboard that resolves and lays out inside the stage', (name) => {
    const file = path.join(import.meta.dirname, '..', 'fixtures', name);
    const result = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8')));
    expect(result.issues.filter((issue) => issue.level === 'error')).toEqual([]);
    if (!result.ok) throw new Error('fixture is not a valid storyboard');
    const props = resolveStoryboard(result.storyboard, estimateTiming(result.storyboard, 'en'), {brand: DEFAULT_BRAND});
    for (const scene of props.scenes) {
      if (scene.visual.type !== 'sequence') throw new Error('fixture scene is not a sequence');
      const layout = layoutSequence(scene.visual, STAGE);
      expect(layout.messages.every((geometry) => geometry !== null)).toBe(true);
      const end = computeSequenceState(scene.visual, scene.durationInFrames - 1);
      // Every cue lands inside its scene, so by the last frame every message has fired.
      expect(end.messages.every((m) => m.appear > 0)).toBe(true);
      // Told how long the scene is, every message has also landed before the scene starts to leave.
      const options = {sceneFrames: scene.durationInFrames};
      for (const timing of messageTimings(scene.visual, options)) {
        expect(timing.start + timing.hop).toBeLessThanOrEqual(scene.durationInFrames - LATE_RESERVE);
        expect(timing.start).toBeGreaterThanOrEqual(firstMessageFrame(scene.visual.actors.length));
      }
      const leaving = computeSequenceState(scene.visual, scene.durationInFrames - LATE_RESERVE, options);
      expect(leaving.messages.every((m) => m.progress === 1)).toBe(true);
    }
  });
});
