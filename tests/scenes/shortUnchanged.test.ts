/**
 * The widescreen lesson draws each chapter's board and captions in places of its own, through a switch the Short never
 * turns (`OnShort` in src/video/Short.tsx). None of it may change a Short: these are the hashes of the markup of every
 * Short here, at frames through the whole of it (the header leaving, the subscribe button, the captions, the close), for
 * the 3-minute Shorts with the channel's low captions and for a 59-second Short. The markup is the picture: what the
 * browser draws from it is fixed by it, the fonts and the pictures.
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

/** The channel's brand as config/channel.json has it: the sketch look, captions low on the frame, the mark. */
const BRAND = {...DEFAULT_BRAND, template: 'sketch' as const, burnCaptions: 'low' as const, watermark: 'Akhilreddydanda', footer: null};

const hashOf = (props: Parameters<typeof Short>[0], frames: readonly number[]): string => {
  const hash = crypto.createHash('sha256');
  for (const frame of frames) {
    clock.frame = frame;
    hash.update(`${frame}\n${renderToStaticMarkup(React.createElement(Short, props))}\n`);
  }
  return hash.digest('hex');
};

/**
 * The storyboards the hashes are of, copied from content/ (three 3-minute Shorts and a 59-second one), so that a later
 * edit of a storyboard changes no hash: only a change to the code that draws a Short does.
 */
const FIXTURES = 'tests/fixtures/short-unchanged';

/**
 * The markup hashes, taken on 24 December 2026, when the channel took its name of now and no figure was drawn beside the
 * 3-minute boards any more. Of the 59-second Short only the mark changed: with the mark of before it still hashed to what
 * it had since the lesson went widescreen (commit f5e94f8). Of the 3-minute Shorts the last line and the mark changed,
 * and the small subscribe button moved into the strip; their boards were compared with the ones of before, frame by frame.
 */
const BEFORE: Record<string, string> = {
  'mcp-call-hardware': 'cb646d27311a77823048e5fcd3fc30225aead826b53cfb57558d106f5dfda44f',
  'mcp-call-network': '8303cff3bb30b8cadb6853bd3ded213cbcb841641def5f9cc8221cc049524dc2',
  'what-is-mcp': '1b5a0464e1c5562767b06c90751f324fb27cf56e02134d3064259a4495444604',
  'load-balancing (59 s)': '92d73cef22600c3eae097331432f2268a3144265093092c292133ea625bb8b57',
};

describe('a Short, beside the widescreen lesson', () => {
  it('draws every frame exactly as it did before: the 3-minute Shorts with low captions, and a 59-second Short', () => {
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
    const props = resolveStoryboard(short, estimateTiming(short, 'en'), {brand: {...BRAND, burnCaptions: false}, episode: 1});
    applyTemplate(BRAND.template, props.format);
    now['load-balancing (59 s)'] = hashOf(props, [0, 300, 900, 1500, 1769]);
    if (process.env.PRINT_SHORT_HASHES) console.log(JSON.stringify(now, null, 2));
    expect(now).toEqual(BEFORE);
  });
});
