/**
 * The widescreen lesson draws each chapter's board, cast and captions in places of its own, through a switch the Short
 * never turns (`BoardParts` in src/video/Short.tsx) and a lane the Short never has (the cast's ceiling and its lane
 * button in src/video/cast/acting.ts). None of it may change a Short: these are the hashes of the markup every Short
 * drew before the lesson went widescreen, at frames through the whole of it (the header leaving, the lane's subscribe
 * button, the captions, the close), for the 3-minute Shorts with the channel's cast and captions and for a 59-second
 * Short. The markup is the picture: what the browser draws from it is fixed by it, the fonts and the pictures.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardSchema, storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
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
  return {...remotion, useCurrentFrame, Sequence, Img: (props: Record<string, unknown>) => createElement('img', props), staticFile: (name: string) => `/${name}`};
});
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

afterAll(() => applyTemplate(DEFAULT_BRAND.template));

/** The channel's brand as config/channel.json has it: the sketch look, the photo cast, captions with the cast, the mark. */
const BRAND = {...DEFAULT_BRAND, template: 'sketch' as const, cast: {design: 'photo' as const}, burnCaptions: 'cast' as const, watermark: 'Dr.Punch', footer: null};

const hashOf = (props: Parameters<typeof Short>[0], frames: readonly number[]): string => {
  const hash = crypto.createHash('sha256');
  for (const frame of frames) {
    clock.frame = frame;
    hash.update(`${frame}\n${renderToStaticMarkup(React.createElement(Short, props))}\n`);
  }
  return hash.digest('hex');
};

/**
 * The storyboards the hashes were taken of, copied from content/ as they were at f5e94f8 (three 3-minute Shorts and a
 * 59-second one), so that a later edit of a storyboard changes no hash: only a change to the code that draws a Short does.
 */
const FIXTURES = 'tests/fixtures/short-unchanged';

/** The markup hashes every Short drew before the lesson went widescreen (commit f5e94f8). */
const BEFORE: Record<string, string> = {
  'mcp-call-hardware': 'e3b723304234177f06c5daae7d5b4158b7ae61bbef880763c5864b157c6f361a',
  'mcp-call-network': '1b00e3325c347519bdcf8170d42acfec46c640edcd3b0b3d1ea1dfe1c094299e',
  'what-is-mcp': '2b09787724559502cc8145ce29460a14c93df0fd73327cd669f34cd71b08adbc',
  'load-balancing (59 s)': '067c4361d50df7c10312c04cd9f823ec98f8295c8eaeaf4bb082d299c274e945',
};

describe('a Short, after the lesson went widescreen', () => {
  it('draws every frame exactly as it did before: the 3-minute Shorts with the cast and captions, and a 59-second Short', () => {
    const now: Record<string, string> = {};
    for (const name of ['mcp-call-hardware', 'mcp-call-network', 'what-is-mcp']) {
      const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync(`${FIXTURES}/${name}.json`, 'utf8')));
      const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: BRAND, episode: 1});
      applyTemplate(BRAND.template, props.format);
      const small = props.subscribe?.find((window) => window.size === 'small');
      const end = props.durationInFrames ?? 0;
      const frames = [0, 60, 240, 400, 900, ...(small ? [small.from + 20, small.from + 40] : []), 2500, 4000, end - 200, end - 1];
      now[name] = hashOf(props, frames);
    }
    const short = storyboardSchema.parse(JSON.parse(fs.readFileSync(`${FIXTURES}/load-balancing.json`, 'utf8')));
    const props = resolveStoryboard(short, estimateTiming(short, 'en'), {brand: {...BRAND, cast: undefined, burnCaptions: false}, episode: 1});
    applyTemplate(BRAND.template, props.format);
    now['load-balancing (59 s)'] = hashOf(props, [0, 300, 900, 1500, 1769]);
    if (process.env.PRINT_SHORT_HASHES) console.log(JSON.stringify(now, null, 2));
    expect(now).toEqual(BEFORE);
  });
});
