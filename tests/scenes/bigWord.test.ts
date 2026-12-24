/**
 * A big keyword or number ("style 2", `big` on a note of a 3-minute Short's diagram), drawn: written large in the
 * middle of the stage over the picture dimmed to a quarter, by either design, and only for as long as it is up.
 */
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type RenderProps} from '../../src/core/resolve';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {brandFor, loadConfig} from '../../src/pipeline/config';
import {Short} from '../../src/video/Short';
import {applyTemplate} from '../../src/video/theme';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => {
  const remotion = await importOriginal<typeof import('remotion')>();
  const {createContext, createElement, useContext} = await import('react');
  const Frame = createContext<number | null>(null);
  const useCurrentFrame = (): number => useContext(Frame) ?? clock.frame;
  const Sequence = ({from = 0, durationInFrames = Infinity, children}: {from?: number; durationInFrames?: number; children?: ReactNode}): ReactNode => {
    const frame = useCurrentFrame() - from;
    return frame < 0 || frame >= durationInFrames ? null : createElement(Frame.Provider, {value: frame}, children);
  };
  const Img = (props: Record<string, unknown>) => createElement('img', props);
  return {...remotion, useCurrentFrame, Sequence, Img};
});
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

afterAll(() => applyTemplate(DEFAULT_BRAND.template));

const mcp = (): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
/** Video 1 with a big word cued half way through its second scene. */
const withBigWord = (): StoryboardV2 => {
  const board = mcp();
  const scene = board.scenes[1]!;
  if (scene.visual.type !== 'diagram') throw new Error('the second scene is a diagram');
  scene.visual.steps = [...(scene.visual.steps ?? []), {at: '@50%', do: 'note', text: '50,000', big: true}];
  return board;
};
const drawn = (board: StoryboardV2, template?: 'midnight'): RenderProps =>
  resolveStoryboard(board, estimateTiming(board, 'en', 0.99), {brand: {...brandFor(loadConfig(), 'en'), ...(template ? {template} : {})}, episode: 1});
const markupAt = (props: RenderProps, frame: number): string => {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement(Short, props));
};

describe('a big word, drawn', () => {
  for (const template of [undefined, 'midnight' as const]) {
    it(`is written over the dimmed picture, and gone 1.2 s later (${template ?? 'the channel'})`, () => {
      const props = drawn(withBigWord(), template);
      const scene = props.scenes[1]!;
      if (scene.visual.type !== 'diagram') throw new Error('a diagram');
      const step = scene.visual.steps.find((each) => each.do === 'note' && each.big)!;
      const cue = scene.from + step.frame;
      expect(markupAt(props, cue - 1)).not.toContain('data-big-word');
      const up = markupAt(props, cue + 12);
      expect(up).toContain('data-big-word="true"');
      expect(up).toContain('>50,000</text>');
      expect(up).toMatch(/data-picture="true" style="[^"]*opacity:0\.25"/);
      expect(markupAt(props, cue + 36 + 8)).not.toContain('data-big-word');
    });
  }

  it('leaves a scene without one drawn as it was', () => {
    const plain = drawn(mcp());
    for (const frame of [0, 200, 700]) expect(markupAt(plain, frame)).not.toContain('data-picture');
  });
});
