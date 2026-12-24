/**
 * The shape of a video on screen: the composition takes its size and its length from the props, and the line the
 * header draws under the title runs over the whole of the video, however long that is. Remotion's `Sequence` is
 * played here as in short.test.ts, so that no browser is needed.
 */
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {FORMATS, formatFor} from '../../src/core/format';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type RenderProps} from '../../src/core/resolve';
import {sectionTitle, sectionsOf} from '../../src/core/sections';
import {storyboardSchema, storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {Header} from '../../src/video/chrome/Header';
import {SketchHeader} from '../../src/video/design/sketch/Header';
import {shortMetadata} from '../../src/video/Root';
import {Short} from '../../src/video/Short';
import {accentColor, applyTemplate} from '../../src/video/theme';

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

const short = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));
const long = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));
const propsOf = (template: 'sketch' | 'midnight', which: 'short' | 'long'): RenderProps =>
  resolveStoryboard(which === 'short' ? short : long, estimateTiming(which === 'short' ? short : long, 'en'), {brand: {...DEFAULT_BRAND, template, watermark: 'Akhilreddydanda'}, episode: 1});

const draw = (props: RenderProps, frame: number): string => {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement(Short, props));
};

describe('the composition', () => {
  it('is 1080x1920 and 1770 frames for a 59-second Short, whose props say nothing of its shape', () => {
    const props = propsOf('sketch', 'short');
    expect(props.durationInFrames).toBeUndefined();
    expect(shortMetadata(props)).toEqual({width: 1080, height: 1920, durationInFrames: 1770});
  });

  it('takes the frame and the length a video of another format carries in its props', () => {
    const props = propsOf('sketch', 'long');
    expect(shortMetadata(props)).toEqual({width: 1080, height: 1920, durationInFrames: 4971});
    expect(shortMetadata({...props, width: 1920, height: 1080, durationInFrames: 18_000})).toEqual({width: 1920, height: 1080, durationInFrames: 18_000});
  });
});

describe('the line the whiteboard header draws under the title', () => {
  /** The header alone, as the design draws it for a video of `totalFrames` frames (a 59-second Short's when none is given). */
  const header = (props: RenderProps, frame: number, totalFrames?: number): string => {
    // As Short draws it: at the tempo of the video's format, and for a video with parts, with the frames each part
    // is taught in, which the header names the part from. A 59-second Short has no parts and hands none over.
    applyTemplate(props.brand.template, props.format);
    clock.frame = frame;
    const sections = sectionsOf(props.scenes, props.parts).map((section) => ({title: sectionTitle(section), from: section.from, to: section.to}));
    return renderToStaticMarkup(
      React.createElement(SketchHeader, {
        seriesName: props.brand.seriesName,
        kicker: props.kicker,
        title: props.title,
        episode: props.episode,
        accent: accentColor(props.brand.accent),
        watermark: props.brand.watermark,
        language: props.language,
        totalFrames,
        ...(sections.length > 0 ? {sections} : {}),
      }),
    );
  };
  /** How much of the line is drawn, 0 to 1: its dash pattern is the length drawn, then a gap of the whole line and 40 px. */
  const drawn = (html: string): number => {
    const line = /<path d="[^"]*" fill="none" stroke="[^"]*" stroke-width="6" stroke-linecap="round"(?: stroke-dasharray="([\d.]+) ([\d.]+)")?/.exec(html);
    if (!line) return 0;
    return line[1] === undefined ? 1 : Number(line[1]) / (Number(line[2]) - 40);
  };

  it('runs over the whole of a 3-minute Short: a third of it after 50 seconds, all of it on the last frame', () => {
    const props = propsOf('sketch', 'long');
    const total = props.durationInFrames!;
    for (const frame of [300, 1500, 1769, 3000, total - 2]) expect(drawn(header(props, frame, total)), `frame ${frame}`).toBeCloseTo(frame / (total - 1), 2);
    expect(drawn(header(props, total - 1, total))).toBe(1);
    // Drawn for 59 seconds, as a header handed no length draws it, the same line would be complete two minutes early.
    expect(drawn(header(props, 1769))).toBe(1);
    expect(drawn(header(props, 1500))).toBeCloseTo(1500 / 1769, 2);
  });

  it('is handed the length of the video by Short, and none for a 59-second Short', () => {
    const longProps = propsOf('sketch', 'long');
    for (const frame of [0, 1500, 1769, 4000, longProps.durationInFrames! - 1]) {
      expect(draw(longProps, frame).includes(header(longProps, frame, longProps.durationInFrames)), `long, frame ${frame}`).toBe(true);
    }
    expect(draw(longProps, 1769).includes(header(longProps, 1769))).toBe(false);
    const shortProps = propsOf('sketch', 'short');
    for (const frame of [0, 600, 1769]) expect(draw(shortProps, frame).includes(header(shortProps, frame)), `short, frame ${frame}`).toBe(true);
    expect(header(shortProps, 600, 1770)).toBe(header(shortProps, 600));
  });
});

describe('the progress line of the first design', () => {
  const width = (html: string): number => Number(/<div style="width:([\d.]+)%;height:100%/.exec(html)![1]);
  const header = (props: RenderProps, frame: number, totalFrames?: number): string => {
    applyTemplate(props.brand.template);
    clock.frame = frame;
    // The series line is the format's own where it has one: the channel's names the 59-second series.
    const seriesName = formatFor(props.format).seriesName ?? props.brand.seriesName;
    return renderToStaticMarkup(React.createElement(Header, {seriesName, kicker: props.kicker, title: props.title, episode: props.episode, accent: accentColor(props.brand.accent), watermark: props.brand.watermark, totalFrames}));
  };

  it('runs over the whole video too', () => {
    const props = propsOf('midnight', 'long');
    const total = props.durationInFrames!;
    expect(width(header(props, 3000, total))).toBeCloseTo((3000 / (total - 1)) * 100, 2);
    expect(width(header(props, total - 1, total))).toBe(100);
    expect(width(header(props, 885))).toBeCloseTo((885 / 1769) * 100, 2);
    expect(draw(props, 3000).includes(header(props, 3000, total))).toBe(true);
    const fixed = propsOf('midnight', 'short');
    expect(draw(fixed, 885).includes(header(fixed, 885))).toBe(true);
  });

  it('writes the series line of the format over the title: a 3-minute Short never says 59', () => {
    const long = propsOf('midnight', 'long');
    expect(long.brand.seriesName).toContain('59');
    for (const frame of [0, 3000, long.durationInFrames! - 1]) {
      const html = draw(long, frame);
      expect(html, `frame ${frame}`).toContain(FORMATS.short3.seriesName!);
      expect(html, `frame ${frame}`).not.toContain(long.brand.seriesName);
      expect(html, `frame ${frame}`).not.toMatch(/59\s?s\b/);
    }
    // A 59-second Short keeps the channel's line.
    const fixed = propsOf('midnight', 'short');
    expect(FORMATS.short59.seriesName).toBeNull();
    expect(draw(fixed, 885)).toContain(fixed.brand.seriesName);
  });
});
