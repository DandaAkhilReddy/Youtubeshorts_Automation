/**
 * The cast in the Short: a 3-minute Short whose brand has a cast draws it in its lane, over the scenes, from the
 * engine's state at the frame; one without a cast, or a 59-second Short, draws no cast at all.
 */
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardSchema, storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {Short} from '../../src/video/Short';
import {CAST_LANE, applyTemplate} from '../../src/video/theme';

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
  return {...remotion, useCurrentFrame, Sequence};
});
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

afterAll(() => applyTemplate(DEFAULT_BRAND.template));

const long = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
const short = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/what-is-mcp.json', 'utf8')));
const draw = (props: Parameters<typeof Short>[0], frame: number): string => {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement(Short, props));
};
/** The lane's layer, as CastLayer writes it. */
const LAYER = `left:${CAST_LANE.x}px;top:${CAST_LANE.y}px;width:${CAST_LANE.width}px;height:${CAST_LANE.height}px;overflow:hidden`;

describe('the cast layer', () => {
  it('draws the cast in its lane in a 3-minute Short whose channel has one, and moves it from frame to frame', () => {
    const props = resolveStoryboard(long, estimateTiming(long, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: 'placeholder'}}, episode: 1});
    const frames = [0, 170, 480, 1700];
    const drawn = frames.map((frame) => draw(props, frame));
    for (const html of drawn) {
      expect(html).toContain(LAYER);
      expect(html).toContain(`viewBox="${CAST_LANE.x} ${CAST_LANE.y} ${CAST_LANE.width} ${CAST_LANE.height}"`);
    }
    // The figures are not drawn the same at any two of these frames.
    const lanes = drawn.map((html) => html.slice(html.indexOf(LAYER)));
    expect(new Set(lanes).size).toBe(frames.length);
  });

  it('draws no cast without one, nor in a 59-second Short whose channel has one', () => {
    const plain = resolveStoryboard(long, estimateTiming(long, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
    expect(draw(plain, 480)).not.toContain(LAYER);
    const fiftyNine = resolveStoryboard(short, estimateTiming(short, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: 'placeholder'}}, episode: 1});
    expect(draw(fiftyNine, 480)).not.toContain(LAYER);
  });
});
