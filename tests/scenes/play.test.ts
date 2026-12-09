import {describe, expect, it} from 'vitest';
import type {ResolvedDiagram} from '../../src/core/resolve';
import {CARRY_PRE_ROLL} from '../../src/video/scenes/carry';
import {FIRST_SCENE_LEAD, playScene} from '../../src/video/scenes/play';

const visual: ResolvedDiagram = {
  type: 'diagram',
  rows: [['a'], ['b']],
  nodes: [
    {id: 'a', kind: 'server', label: 'A'},
    {id: 'b', kind: 'server', label: 'B'},
  ],
  edges: [{from: 'a', to: 'b'}],
  steps: [
    {frame: 0, do: 'badge', id: 'b', text: 'busy'},
    {frame: 0, do: 'send', path: ['a', 'b'], label: 'sync'},
    {frame: 90, do: 'pulse', ids: ['a']},
  ],
};

describe('playScene', () => {
  it('starts the opening of the first scene early, so that its first frame is not empty', () => {
    const play = playScene(visual, 300, {isFirst: true, isLast: false, carried: false});
    expect(play).toEqual({visual, early: 0, entranceLead: FIRST_SCENE_LEAD, sceneFrames: 300});
  });

  it('runs a carried scene from before its first frame, with what it sets up at the start already in place', () => {
    const play = playScene(visual, 300, {isFirst: false, isLast: false, carried: true});
    expect(play.early).toBe(CARRY_PRE_ROLL);
    expect(play.entranceLead).toBe(0);
    expect(play.sceneFrames).toBe(300 + CARRY_PRE_ROLL);
    // The badge is in place; the message is still seen leaving, on the scene's first frame.
    expect(play.visual.steps.map((step) => step.frame)).toEqual([0, CARRY_PRE_ROLL, 90 + CARRY_PRE_ROLL]);
  });

  it('gives the last scene no length to hurry its messages into', () => {
    expect(playScene(visual, 300, {isFirst: false, isLast: true, carried: false}).sceneFrames).toBeUndefined();
  });
});
