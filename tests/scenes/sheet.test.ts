/**
 * A contact sheet as `Sheet` draws it (src/video/Sheet.tsx): every tile is the video itself, held at the tile's
 * frame, at its place in the grid, with its label and its frame number under it. Remotion's `Freeze` and `Sequence`
 * are played here as Remotion plays them, as in short.test.ts, so that no browser is needed.
 */
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardSchema, storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {sheetMetadata, shortMetadata} from '../../src/video/Root';
import {SHEET, Sheet, sheetLayout, tilePlace, type SheetProps} from '../../src/video/Sheet';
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
  // What is in a `Freeze` is drawn at its frame, whatever frame is drawn around it.
  const Freeze = ({frame, children}: {frame: number; children?: ReactNode}): ReactNode => createElement(Frame.Provider, {value: frame}, children);
  return {...remotion, useCurrentFrame, Sequence, Freeze};
});
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

afterAll(() => applyTemplate(DEFAULT_BRAND.template));

const long = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));
const video = resolveStoryboard(long, estimateTiming(long, 'en'), {brand: {...DEFAULT_BRAND, template: 'sketch', footer: 'agentchains.ai'}, episode: 1});
const short = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));

const drawShort = (frame: number): string => {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement(Short, video));
};
const drawSheet = (props: SheetProps, at = 0): string => {
  clock.frame = at;
  return renderToStaticMarkup(React.createElement(Sheet, props));
};

describe('the layout of a contact sheet', () => {
  it('is four tiles across and three down, each a third of the video\'s width, with a strip for its label', () => {
    const layout = sheetLayout({video, columns: 4, rows: 3});
    expect(layout.tile).toEqual({width: 360, height: 640});
    expect(layout.scale).toBeCloseTo(1 / 3, 9);
    expect(layout.width).toBe(2 * SHEET.margin + 4 * 360 + 3 * SHEET.gap);
    expect(layout.height).toBe(2 * SHEET.margin + 3 * (640 + SHEET.label) + 2 * SHEET.gap);
    expect([layout.width, layout.height]).toEqual([1490, 2062]);
    // A sheet of fewer rows is only as tall as they are.
    expect(sheetLayout({video, columns: 4, rows: 1}).height).toBe(2 * SHEET.margin + 640 + SHEET.label);
  });

  it('places the tiles in reading order, none over another', () => {
    const sheet = {video, columns: 4, rows: 3};
    const {tile} = sheetLayout(sheet);
    const places = Array.from({length: 12}, (_, index) => tilePlace(index, sheet));
    expect(places[0]).toEqual({left: SHEET.margin, top: SHEET.margin});
    expect(places[3]!.left + tile.width).toBe(sheetLayout(sheet).width - SHEET.margin);
    expect(places[4]).toEqual({left: SHEET.margin, top: SHEET.margin + tile.height + SHEET.label + SHEET.gap});
    expect(places[11]!.top + tile.height + SHEET.label).toBe(sheetLayout(sheet).height - SHEET.margin);
    for (let a = 0; a < 12; a++) {
      for (let b = a + 1; b < 12; b++) {
        const apart = Math.abs(places[a]!.left - places[b]!.left) >= tile.width + SHEET.gap || Math.abs(places[a]!.top - places[b]!.top) >= tile.height + SHEET.label + SHEET.gap;
        expect(apart, `${a} and ${b}`).toBe(true);
      }
    }
  });
});

describe('the compositions', () => {
  it('take the shape of the video from its props: a 59-second Short says none and is 1080x1920 and 1770 frames', () => {
    const fixed = resolveStoryboard(short, estimateTiming(short, 'en'), {brand: DEFAULT_BRAND, episode: 1});
    expect(shortMetadata(fixed)).toEqual({width: 1080, height: 1920, durationInFrames: 1770});
    expect(shortMetadata(video)).toEqual({width: 1080, height: 1920, durationInFrames: video.durationInFrames});
    expect(video.durationInFrames).toBeGreaterThan(4500);
  });

  it('give a sheet the length of its video, so that a tile can be held at any frame of it', () => {
    // Remotion holds a frame to the length of its composition: a sheet of one frame would show frame 0 in every tile.
    expect(sheetMetadata({video, tiles: [], columns: 4, rows: 3})).toEqual({width: 1490, height: 2062, durationInFrames: video.durationInFrames});
    const fixed = resolveStoryboard(short, estimateTiming(short, 'en'), {brand: DEFAULT_BRAND, episode: 1});
    expect(sheetMetadata({video: fixed, tiles: [], columns: 4, rows: 2})).toEqual({width: 1490, height: 2 * SHEET.margin + 2 * (640 + SHEET.label) + SHEET.gap, durationInFrames: 1770});
  });
});

describe('the tiles of a contact sheet', () => {
  const ask = video.scenes[4]!;
  const outro = video.scenes[12]!;
  /** Frames in six different scenes, the fifth inside the small subscribe animation, the last inside the closing one. */
  const frames = [0, video.scenes[1]!.from + 200, video.scenes[3]!.from + 300, video.scenes[6]!.from + 250, ask.from + ask.speechStart + 70, outro.from + outro.speechStart + 80];
  const tiles = frames.map((frame, index) => ({frame, label: `tile-${index} {cue}`}));
  const html = drawSheet({video, tiles, columns: 4, rows: 3}, 0);

  it('each show the video exactly as that frame of it is drawn', () => {
    for (const frame of frames) {
      const whole = drawShort(frame);
      expect(whole.length).toBeGreaterThan(2000);
      expect(html.includes(whole), `frame ${frame}`).toBe(true);
    }
    // Six frames, six pictures: no two tiles show the same one.
    expect(new Set(frames.map(drawShort)).size).toBe(6);
    // Whatever frame the sheet itself is drawn at.
    expect(drawSheet({video, tiles, columns: 4, rows: 3}, 777)).toBe(html);
  });

  it('show frames far past the end of a 59-second video, and the subscribe animations of the 3-minute one', () => {
    expect(frames.at(-1)).toBeGreaterThan(1770);
    expect(drawShort(frames[4]!)).toContain('data-subscribe');
    expect(drawShort(frames[5]!)).toContain('data-subscribe');
    expect(html.match(/data-subscribe/g)).toHaveLength(2);
  });

  it('each stand at their place, scaled to a third, with their label and frame number under them', () => {
    const sheet = {video, columns: 4, rows: 3};
    tiles.forEach((tile, index) => {
      const {left, top} = tilePlace(index, sheet);
      expect(html).toContain(`<div data-tile="${tile.frame}" style="position:absolute;left:${left}px;top:${top}px;width:360px;height:${640 + SHEET.label}px">`);
      expect(html).toContain(`>tile-${index} {cue}</span>`);
      expect(html).toMatch(new RegExp(`<span style="[^"]*">${tile.frame}</span>`));
    });
    expect(html.match(/transform:scale\(0\.3333333333333333\)/g)).toHaveLength(6);
    expect(html.match(/data-tile=/g)).toHaveLength(6);
  });

  it('are no more than the grid holds', () => {
    const many = Array.from({length: 15}, (_, index) => ({frame: index * 10, label: `t${index}`}));
    expect(drawSheet({video, tiles: many, columns: 4, rows: 3}).match(/data-tile=/g)).toHaveLength(12);
    expect(drawSheet({video, tiles: many, columns: 4, rows: 1}).match(/data-tile=/g)).toHaveLength(4);
  });

  it('are drawn in the template of the video, for a 59-second video as well', () => {
    const dark = resolveStoryboard(short, estimateTiming(short, 'en'), {brand: {...DEFAULT_BRAND, template: 'blackboard'}, episode: 1});
    const sheet = drawSheet({video: dark, tiles: [{frame: 0, label: 'scene'}, {frame: 900, label: 'scene {cue}'}], columns: 4, rows: 1});
    expect(sheetLayout({video: dark, columns: 4, rows: 1}).tile).toEqual({width: 360, height: 640});
    clock.frame = 900;
    expect(sheet.includes(renderToStaticMarkup(React.createElement(Short, dark)))).toBe(true);
    // The sheet takes its ground from the blackboard, not from the whiteboard drawn before it.
    const light = drawSheet({video, tiles: [{frame: 0, label: 'scene'}], columns: 4, rows: 1});
    expect(/^<div style="[^"]*background-color:([^;"]+)/.exec(sheet)![1]).not.toBe(/^<div style="[^"]*background-color:([^;"]+)/.exec(light)![1]);
  });
});
