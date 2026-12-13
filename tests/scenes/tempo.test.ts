/**
 * The tempo of a video: how long its movements take and how they are eased. A 59-second Short moves in every look
 * as it always has (`STEADY_TEMPO`, the constants the drawing code had before a look could name a tempo); a
 * 3-minute Short moves at the tempo of its look. The whiteboard and the blackboard name the one measured from the
 * hand-drawn explainers (`BOARD_TEMPO`, with the motion of a board: tests/scenes/boardMotion.test.ts). What a tempo
 * without that motion changes is tested here with one: a line drawn over 20 frames easing out, a message at one
 * speed with a 3-frame fade at each end, a pulse of 16, 6 and 16 frames, a number counted over 72.
 */
import fs from 'node:fs';
import {afterEach, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND, TEMPLATE_IDS} from '../../src/core/brand';
import {resolveStoryboard, type ResolvedDiagram} from '../../src/core/resolve';
import {storyboardSchema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {bell, cssEase, easeInOut, easeOut, swell} from '../../src/video/kit/anim';
import {HOP_FRAMES, computeDiagramState, countText} from '../../src/video/scenes/diagram/state';
import {CARRY_FRAMES, ENTER_FRAMES, EXIT_FRAMES, sceneFade, type SceneRole} from '../../src/video/scenes/transition';
import {BOARD_MOTION, BOARD_TEMPO, STEADY_TEMPO, TEMPLATES, changeFrames, type Tempo} from '../../src/video/templates';
import {applyTemplate, tempoOf, theme} from '../../src/video/theme';

afterEach(() => applyTemplate(DEFAULT_BRAND.template));

/** A tempo of its own, with no motion of a board: the first tempo the boards had. */
const BOARD: Tempo = {draw: 20, travel: 'linear', travelFade: 3, pulse: {rise: 16, hold: 6, fall: 16}, count: 72, change: {leave: 8, empty: 3, enter: 15}};

describe('the steady tempo', () => {
  it('is the numbers every 59-second Short was written, timed and checked against', () => {
    expect(STEADY_TEMPO).toEqual({draw: 14, travel: 'eased', travelFade: 0, pulse: {rise: 13, hold: 0, fall: 13}, count: 72, change: {leave: 8, empty: 0, enter: 10}});
    expect(STEADY_TEMPO.change.leave).toBe(EXIT_FRAMES);
    expect(STEADY_TEMPO.change.enter).toBe(ENTER_FRAMES);
    expect(changeFrames(STEADY_TEMPO)).toBe(18);
  });

  it('is the tempo of a 59-second Short in every look, and of a video that names no format', () => {
    for (const id of TEMPLATE_IDS) {
      expect(tempoOf(TEMPLATES[id], undefined), id).toBe(STEADY_TEMPO);
      expect(tempoOf(TEMPLATES[id], 'short59'), id).toBe(STEADY_TEMPO);
      applyTemplate(id);
      expect(theme.tempo, id).toBe(STEADY_TEMPO);
      applyTemplate(id, 'short59');
      expect(theme.tempo, id).toBe(STEADY_TEMPO);
    }
  });
});

describe('the tempo of a 3-minute Short', () => {
  it('is the one its look names, and the steady one in a look that names none', () => {
    for (const id of TEMPLATE_IDS) {
      const named = TEMPLATES[id].motion.tempo;
      expect(tempoOf(TEMPLATES[id], 'short3'), id).toBe(named ?? STEADY_TEMPO);
      applyTemplate(id, 'short3');
      expect(theme.tempo, id).toBe(named ?? STEADY_TEMPO);
      // Switching back to a 59-second Short switches the tempo back.
      applyTemplate(id);
      expect(theme.tempo, id).toBe(STEADY_TEMPO);
    }
    // Only the looks of the hand-drawn design name one today.
    expect(TEMPLATE_IDS.filter((id) => TEMPLATES[id].motion.tempo !== undefined)).toEqual(TEMPLATE_IDS.filter((id) => TEMPLATES[id].design === 'sketch'));
  });

  it('on the whiteboard and the blackboard is the tempo the hand-drawn explainers were measured at', () => {
    for (const id of ['sketch', 'blackboard'] as const) {
      // The board moves alike in both colours, by the numbers of the motion table (tests/scenes/boardMotion.test.ts).
      expect(TEMPLATES[id].motion.tempo, id).toBe(BOARD_TEMPO);
    }
    expect(BOARD_TEMPO).toMatchObject({draw: 17, travel: 'linear', travelFade: 5, pulse: {rise: 10, hold: 2, fall: 10}, count: 66, change: {leave: 11, empty: 4, enter: 14}});
    expect(BOARD_TEMPO.board).toBe(BOARD_MOTION);
    // A change of scene inside a part is over within a second.
    expect(changeFrames(BOARD_TEMPO)).toBe(29);
    // The steady tempo of the 59-second Short has no motion of a board.
    expect(STEADY_TEMPO.board).toBeUndefined();
  });

  it('names frames the drawing code can play, in every look that names a tempo', () => {
    for (const id of TEMPLATE_IDS) {
      const tempo = TEMPLATES[id].motion.tempo;
      if (!tempo) continue;
      for (const frames of [tempo.draw, tempo.pulse.rise, tempo.pulse.fall, tempo.count, tempo.change.leave, tempo.change.enter]) {
        expect(Number.isInteger(frames), id).toBe(true);
        expect(frames, id).toBeGreaterThan(0);
      }
      for (const frames of [tempo.travelFade, tempo.pulse.hold, tempo.change.empty]) {
        expect(Number.isInteger(frames), id).toBe(true);
        expect(frames, id).toBeGreaterThanOrEqual(0);
      }
      expect(['eased', 'linear']).toContain(tempo.travel);
      // A message crosses an arrow in 16 frames, 6 when it is hurried, and on a board in no fewer than its shortest arrow takes: its two fades fit.
      expect(2 * tempo.travelFade).toBeLessThanOrEqual(tempo.board ? tempo.board.travel.least : 6);
      // Something new comes about every two seconds: nothing takes longer than that to draw, and a count ends well within three.
      expect(tempo.draw).toBeLessThanOrEqual(30);
      expect(tempo.pulse.rise + tempo.pulse.hold + tempo.pulse.fall).toBeLessThanOrEqual(45);
      expect(tempo.count).toBeLessThanOrEqual(90);
      expect(changeFrames(tempo)).toBeLessThanOrEqual(30);
    }
  });
});

describe('a pulse that holds', () => {
  it('is one swell up and down when it has no hold and equal sides, exactly as a pulse always was', () => {
    for (let frame = -3; frame < 40; frame++) {
      expect(swell(frame, 5, STEADY_TEMPO.pulse)).toBe(bell(frame, 5, 26));
      expect(swell(frame, 0, {rise: 9, hold: 0, fall: 9})).toBe(bell(frame, 0, 18));
    }
  });

  it('rises for 16 frames, holds for 6 and falls for 16', () => {
    const at = (frame: number): number => swell(frame, 100, BOARD.pulse);
    expect(at(99)).toBe(0);
    expect(at(100)).toBe(0);
    expect(at(116)).toBe(1);
    for (let frame = 116; frame <= 122; frame++) expect(at(frame)).toBe(1);
    expect(at(138)).toBe(0);
    expect(at(200)).toBe(0);
    for (let frame = 101; frame <= 116; frame++) expect(at(frame)).toBeGreaterThan(at(frame - 1));
    for (let frame = 123; frame <= 138; frame++) expect(at(frame)).toBeLessThan(at(frame - 1));
    // It eases out as it rises and in as it falls: more than half way after half the frames, either side.
    expect(at(108)).toBeCloseTo(easeOut(0.5), 10);
    expect(at(108)).toBeGreaterThan(0.8);
    expect(at(130)).toBeGreaterThan(0.8);
    for (let frame = 90; frame < 150; frame++) {
      expect(at(frame)).toBeGreaterThanOrEqual(0);
      expect(at(frame)).toBeLessThanOrEqual(1);
    }
  });

  it('also when its sides are unequal or it only holds', () => {
    expect(swell(4, 0, {rise: 4, hold: 0, fall: 8})).toBe(1);
    expect(swell(12, 0, {rise: 4, hold: 0, fall: 8})).toBe(0);
    expect(swell(8, 0, {rise: 4, hold: 0, fall: 8})).toBeCloseTo(1 - 0.5 ** 3, 10);
  });
});

describe('the curve a number counts along', () => {
  it('is the curve browsers call "ease": quick off the mark and long in coming to rest', () => {
    expect(cssEase(0)).toBe(0);
    expect(cssEase(1)).toBe(1);
    // cubic-bezier(0.25, 0.1, 0.25, 1) at a quarter, a half and three quarters of the time.
    expect(cssEase(0.25)).toBeCloseTo(0.40851, 4);
    expect(cssEase(0.5)).toBeCloseTo(0.8024, 4);
    expect(cssEase(0.75)).toBeCloseTo(0.96046, 4);
    for (let step = 1; step <= 100; step++) expect(cssEase(step / 100)).toBeGreaterThan(cssEase((step - 1) / 100));
    // Outside the time it has, it stays at its ends.
    expect(cssEase(-2)).toBe(0);
    expect(cssEase(5)).toBe(1);
    expect(cssEase(0.37)).toBe(cssEase(0.37));
  });

  it('runs a count from where it starts to where it ends over its frames, never back, the text as long as what it ends on', () => {
    const count = {from: 100, to: 10000, unit: '/s'};
    expect(countText(count, 0, 72)).toBe('  100/s');
    expect(countText(count, -5, 72)).toBe('  100/s');
    expect(countText(count, 72, 72)).toBe('10000/s');
    expect(countText(count, 500, 72)).toBe('10000/s');
    let before = 100;
    for (let elapsed = 0; elapsed <= 72; elapsed++) {
      const text = countText(count, elapsed, 72);
      expect(text).toHaveLength('10000/s'.length);
      expect(text).toMatch(/^ *\d+\/s$/);
      const value = Number(text.trim().slice(0, -2));
      expect(value).toBeGreaterThanOrEqual(before);
      before = value;
    }
    // Most of the way after a third of the time: the last figures come slowly.
    expect(Number(countText(count, 24, 72).trim().slice(0, -2))).toBeGreaterThan(100 + 0.5 * 9900);
    expect(Number(countText(count, 36, 72).trim().slice(0, -2))).toBe(Math.round(100 + 9900 * cssEase(0.5)));
    // Without a unit and from nothing.
    expect(countText({from: 0, to: 33, unit: ''}, 0, 72)).toBe(' 0');
    expect(countText({from: 0, to: 33, unit: '%'}, 72, 72)).toBe('33%');
    // A count given no frames is at its end at once.
    expect(countText(count, 1, 0)).toBe('10000/s');
  });
});

describe('a change of scene', () => {
  const LENGTH = 120;
  const plain: SceneRole = {isFirst: false, isLast: false, carried: false, continues: false};

  it('is what it always was when no tempo is given: 8 frames out, 10 in, nothing between', () => {
    for (const role of [plain, {...plain, isFirst: true}, {...plain, isLast: true}, {...plain, carried: true}, {...plain, continues: true}, {...plain, carried: true, continues: true}]) {
      for (let frame = 0; frame < LENGTH + CARRY_FRAMES; frame++) expect(sceneFade(frame, LENGTH, role)).toEqual(sceneFade(frame, LENGTH, role, STEADY_TEMPO.change));
    }
    expect(sceneFade(0, LENGTH, plain).opacity).toBe(0);
    expect(sceneFade(ENTER_FRAMES, LENGTH, plain).opacity).toBe(1);
    expect(sceneFade(LENGTH - EXIT_FRAMES, LENGTH, plain).opacity).toBe(1);
    expect(sceneFade(LENGTH - 1, LENGTH, plain).opacity).toBeLessThan(0.01);
  });

  it('on the board wipes the old picture in 8 frames, leaves the board empty for 3, and brings the new one in over 15', () => {
    const fade = (frame: number, role: SceneRole = plain): ReturnType<typeof sceneFade> => sceneFade(frame, LENGTH, role, BOARD.change);
    // The new picture: nothing for the 3 frames the board is empty, whole 15 frames later.
    for (const frame of [0, 1, 2, 3]) expect(fade(frame).opacity).toBe(0);
    expect(fade(4).opacity).toBeGreaterThan(0);
    for (let frame = 4; frame <= 18; frame++) expect(fade(frame).opacity).toBeGreaterThan(fade(frame - 1).opacity);
    expect(fade(18).opacity).toBe(1);
    expect(fade(60)).toEqual({opacity: 1, slide: 0, additive: false});
    // It rises into place as it comes, as it always did.
    expect(fade(0).slide).toBe(26);
    expect(fade(18).slide).toBe(0);
    // The old picture: whole until its last 8 frames, gone on its last.
    expect(fade(LENGTH - 8).opacity).toBe(1);
    expect(fade(LENGTH - 7).opacity).toBeLessThan(1);
    expect(fade(LENGTH - 1).opacity).toBeLessThan(0.01);
    expect(fade(LENGTH).opacity).toBe(0);
    // From the first frame the old one fades to the last the new one comes in: 8 + 3 + 15.
    expect(8 + 3 + 15).toBe(changeFrames(BOARD));
  });

  it('never takes a picture longer to leave than it always did, whatever a tempo says: the last moves of a scene are timed to that', () => {
    const slow = {leave: 30, empty: 0, enter: 10};
    for (let frame = 0; frame < LENGTH; frame++) expect(sceneFade(frame, LENGTH, plain, slow)).toEqual(sceneFade(frame, LENGTH, plain));
    const quick = {leave: 4, empty: 0, enter: 10};
    expect(sceneFade(LENGTH - 5, LENGTH, plain, quick).opacity).toBe(1);
    expect(sceneFade(LENGTH - 2, LENGTH, plain, quick).opacity).toBeLessThan(1);
  });

  it('leaves the first scene, the last scene and a picture that is carried on as they were', () => {
    for (let frame = 0; frame < LENGTH + CARRY_FRAMES; frame++) {
      // The first scene is whole from its first frame, and the last never leaves.
      expect(sceneFade(frame, LENGTH, {...plain, isFirst: true, isLast: true}, BOARD.change).opacity).toBe(1);
      // A carried picture cross-fades over the same 8 frames in every tempo.
      for (const role of [{...plain, carried: true, isLast: true}, {...plain, continues: true, isFirst: true}]) {
        expect(sceneFade(frame, LENGTH, role, BOARD.change)).toEqual(sceneFade(frame, LENGTH, role));
      }
    }
  });
});

describe('a diagram drawn at a tempo', () => {
  const diagram = (steps: ResolvedDiagram['steps'], more: Partial<ResolvedDiagram> = {}): ResolvedDiagram => ({
    type: 'diagram',
    rows: [['a'], ['b']],
    nodes: [
      {id: 'a', kind: 'client', label: 'A'},
      {id: 'b', kind: 'server', label: 'B'},
    ],
    edges: [{from: 'a', to: 'b', hidden: true}],
    steps,
    ...more,
  });
  const edge = (visual: ResolvedDiagram, frame: number, tempo?: Tempo) => computeDiagramState(visual, frame, tempo ? {tempo} : {}).edges[0]!;
  const node = (visual: ResolvedDiagram, id: string, frame: number, tempo?: Tempo) => computeDiagramState(visual, frame, tempo ? {tempo} : {}).nodes.find((entry) => entry.id === id)!;
  const packet = (visual: ResolvedDiagram, frame: number, tempo?: Tempo) => computeDiagramState(visual, frame, tempo ? {tempo} : {}).packets[0];

  it('draws an arrow in over 14 frames at the steady tempo and over 20, easing out, on the board', () => {
    const visual = diagram([{frame: 30, listed: 0, do: 'show', ids: ['a>b']}]);
    expect(edge(visual, 30).draw).toBe(0);
    expect(edge(visual, 37).draw).toBeCloseTo(easeOut(0.5), 10);
    expect(edge(visual, 44).draw).toBe(1);
    expect(edge(visual, 30, BOARD).draw).toBe(0);
    expect(edge(visual, 40, BOARD).draw).toBeCloseTo(easeOut(0.5), 10);
    expect(edge(visual, 44, BOARD).draw).toBeLessThan(1);
    expect(edge(visual, 50, BOARD).draw).toBe(1);
    for (let frame = 31; frame <= 50; frame++) expect(edge(visual, frame, BOARD).draw).toBeGreaterThan(edge(visual, frame - 1, BOARD).draw);
    // Easing out: most of the line is there after half its frames.
    expect(edge(visual, 40, BOARD).draw).toBeGreaterThan(0.85);
  });

  it('sends a message at one speed with a 3-frame fade at each end on the board, and eased as before at the steady tempo', () => {
    const visual = diagram([{frame: 40, listed: 0, do: 'send', path: ['a', 'b']}], {edges: [{from: 'a', to: 'b'}]});
    const arrival = 40 + HOP_FRAMES;
    for (let frame = 40; frame < arrival; frame++) {
      const raw = (frame - 40) / HOP_FRAMES;
      const steady = packet(visual, frame)!;
      expect(steady.t).toBeCloseTo(easeInOut(raw), 10);
      expect(steady.opacity).toBeCloseTo(Math.min(1, raw * 6), 10);
      const board = packet(visual, frame, BOARD)!;
      expect(board.t).toBeCloseTo(raw, 10);
      // The same message, on the same arrow, set off on the same frame.
      expect({key: board.key, from: board.from, to: board.to}).toEqual({key: steady.key, from: steady.from, to: steady.to});
    }
    const shown = (frame: number): number => packet(visual, frame, BOARD)?.opacity ?? 0;
    expect([39, 40, 41, 42, 43].map(shown)).toEqual([0, 1 / 3, 2 / 3, 1, 1]);
    expect([arrival - 4, arrival - 3, arrival - 2, arrival - 1, arrival].map(shown)).toEqual([1, 1, 2 / 3, 1 / 3, 0]);
    // It lands when it always did: the box it reaches reacts on the same frame in both tempos.
    for (let frame = 30; frame < arrival + 30; frame++) {
      expect(packet(visual, frame, BOARD) === undefined, `frame ${frame}`).toBe(packet(visual, frame) === undefined);
      expect(node(visual, 'b', frame, BOARD).glow, `frame ${frame}`).toBe(node(visual, 'b', frame).glow);
      expect(edge(visual, frame, BOARD).active, `frame ${frame}`).toBe(edge(visual, frame).active);
    }
  });

  it('fades a message over two arrows in as it sets off and out as it lands, and keeps it whole where it passes a box', () => {
    const visual: ResolvedDiagram = {
      type: 'diagram',
      rows: [['a'], ['b'], ['c']],
      nodes: [
        {id: 'a', kind: 'client', label: 'A'},
        {id: 'b', kind: 'server', label: 'B'},
        {id: 'c', kind: 'database', label: 'C'},
      ],
      edges: [
        {from: 'a', to: 'b'},
        {from: 'b', to: 'c'},
      ],
      steps: [{frame: 40, listed: 0, do: 'send', path: ['a', 'b', 'c']}],
    };
    const shown = (frame: number): number => computeDiagramState(visual, frame, {tempo: BOARD}).packets[0]?.opacity ?? 0;
    const middle = 40 + HOP_FRAMES;
    expect([40, 41, 42].map(shown)).toEqual([1 / 3, 2 / 3, 1]);
    expect([middle - 2, middle - 1, middle, middle + 1].map(shown)).toEqual([1, 1, 1, 1]);
    expect([middle + HOP_FRAMES - 2, middle + HOP_FRAMES - 1, middle + HOP_FRAMES].map(shown)).toEqual([2 / 3, 1 / 3, 0]);
  });

  it('pulses a box for 26 frames at the steady tempo, and for 16, 6 and 16 on the board', () => {
    const visual = diagram([{frame: 20, listed: 0, do: 'pulse', ids: ['a']}]);
    for (let frame = 15; frame < 70; frame++) {
      expect(node(visual, 'a', frame).pulse).toBeCloseTo(bell(frame, 20, 26), 10);
      expect(node(visual, 'a', frame, BOARD).pulse).toBeCloseTo(swell(frame, 20, BOARD.pulse), 10);
    }
    expect(node(visual, 'a', 46).pulse).toBe(0);
    expect(node(visual, 'a', 36, BOARD).pulse).toBe(1);
    expect(node(visual, 'a', 42, BOARD).pulse).toBe(1);
    expect(node(visual, 'a', 57, BOARD).pulse).toBeGreaterThan(0);
    expect(node(visual, 'a', 58, BOARD).pulse).toBe(0);
  });

  it('counts a number up on a badge over 72 frames: the badge is placed for what it ends on, and says where the count is', () => {
    const visual = diagram([{frame: 10, listed: 0, do: 'badge', id: 'a', text: '10000/s', count: {from: 100, to: 10000, unit: '/s'}}]);
    expect(node(visual, 'a', 9).badge).toBeNull();
    for (const tempo of [undefined, BOARD]) {
      expect(node(visual, 'a', 10, tempo).badge).toMatchObject({text: '10000/s', says: '  100/s'});
      expect(node(visual, 'a', 46, tempo).badge).toMatchObject({text: '10000/s', says: countText({from: 100, to: 10000, unit: '/s'}, 36, 72)});
      expect(node(visual, 'a', 82, tempo).badge).toMatchObject({text: '10000/s', says: '10000/s'});
      expect(node(visual, 'a', 300, tempo).badge).toMatchObject({text: '10000/s', says: '10000/s'});
    }
    // A tempo may count faster.
    expect(node(visual, 'a', 46, {...BOARD, count: 36}).badge!.says).toBe('10000/s');
    // A badge that does not count says nothing but its text.
    const plain = diagram([{frame: 10, listed: 0, do: 'badge', id: 'a', text: 'busy'}]);
    expect(node(plain, 'a', 40).badge).toEqual({text: 'busy', color: expect.any(String), appear: expect.any(Number)});
  });

  it('draws every scene of a 59-second storyboard the same with no tempo given as at the steady one', () => {
    const board = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));
    const props = resolveStoryboard(board, estimateTiming(board, 'en'), {brand: DEFAULT_BRAND, episode: 1});
    let scenes = 0;
    for (const scene of props.scenes) {
      if (scene.visual.type !== 'diagram') continue;
      scenes++;
      for (let frame = 0; frame < scene.durationInFrames; frame += 3) {
        const options = {entranceLead: 0, sceneFrames: scene.durationInFrames};
        expect(computeDiagramState(scene.visual, frame, {...options, tempo: STEADY_TEMPO})).toEqual(computeDiagramState(scene.visual, frame, options));
      }
    }
    expect(scenes).toBeGreaterThan(0);
  });
});
