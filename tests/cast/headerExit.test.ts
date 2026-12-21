/**
 * The header of a 3-minute Short with the cast says what the video is through the hook and then leaves for good: the
 * title and the line under it fade and rise away, the channel's mark goes up into the top corner and stays there,
 * and the board (stage, strip, the doctor's lane and the captions, one layer) moves up and grows into the room, in
 * one eased transform from `CAST_BOARD` to `CAST_BOARD_OPEN`. Nothing is laid out again: every check of a
 * storyboard is made on the board as it is laid out, and this is only how the whole board is drawn on the frame.
 */
import fs from 'node:fs';
import path from 'node:path';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {WIDTH} from '../../src/core/constants';
import {resolveStoryboard} from '../../src/core/resolve';
import {sectionTitle, sectionsOf} from '../../src/core/sections';
import {storyboardSchema, storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {CASTS} from '../../src/video/cast';
import {planActing} from '../../src/video/cast/acting';
import {castAt} from '../../src/video/cast/engine';
import {PICTURE, apply, placeDoctor} from '../../src/video/cast/photo/pose';
import {HEADER_FADE_UNTIL, HEADER_MARK_FROM, Header, headerLeft} from '../../src/video/chrome/Header';
import {boardTransform, headerExitFor, headerPresence, headerSections, type HeaderExit} from '../../src/video/chrome/headerExit';
import {SketchHeader} from '../../src/video/design/sketch/Header';
import {planBoard} from '../../src/video/scenes/board';
import {Short} from '../../src/video/Short';
import {BOARD_MOTION} from '../../src/video/templates';
import {
  BOARD_MARGIN,
  BOARD_OPEN_ROOM,
  CAST_BOARD,
  CAST_BOARD_OPEN,
  CAST_CAPTION_BAND,
  CAST_CAPTIONS,
  CAST_LANE,
  CAST_SAFE_RIGHT,
  HEADER,
  HEADER_MARK_ROW,
  SAFE,
  SHORTS_CAPTION_LINE,
  STAGE,
  STAGE_WITH_CAST,
  applyTemplate,
  castBoardFor,
  onScreen,
  theme,
} from '../../src/video/theme';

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

const BRAND = {...DEFAULT_BRAND, template: 'sketch' as const, cast: {design: 'photo' as const}, burnCaptions: true, watermark: 'Dr.Punch'};
const bottom = (r: {y: number; height: number}): number => r.y + r.height;
const right = (r: {x: number; width: number}): number => r.x + r.width;
const point = (x: number, y: number, board: typeof CAST_BOARD) => onScreen({x, y, width: 0, height: 0}, board);
const DIR = 'content/shorts3';
const storyboards: Array<{name: string; storyboard: StoryboardV2}> = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith('.json'))
  .sort()
  .map((file) => ({name: path.basename(file, '.json'), storyboard: storyboardV2Schema.parse(JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')))}));
const propsOf = (storyboard: StoryboardV2, brand: typeof BRAND | Omit<typeof BRAND, 'cast'> = BRAND) =>
  resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand, episode: 1});
const exitOf = (storyboard: StoryboardV2): HeaderExit => headerExitFor(propsOf(storyboard).scenes, true, theme.tempo)!;
/** A frame every few through the whole exit, and the frames either side of it. */
const exitFrames = (exit: HeaderExit): number[] => Array.from({length: exit.frames + 3}, (_, k) => exit.from - 1 + k);

beforeAll(() => applyTemplate('sketch', 'short3'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));

describe('when the header leaves', () => {
  it('leaves on the first frame after the hook scene, over the look\'s header.leave frames, in every 3-minute Short', () => {
    expect(storyboards.map((entry) => entry.name)).toEqual([
      'mcp-call-hardware',
      'mcp-call-network',
      'mcp-errors-hardware',
      'mcp-errors-network',
      'mcp-json-rpc',
      'mcp-message-hardware',
      'mcp-resources-hardware',
      'mcp-resources-network',
      'mcp-tool-errors',
      'mcp-tools-hardware',
      'mcp-tools-list',
      'mcp-tools-network',
      'mcp-tools-resources-prompts',
      'mcp-transports',
      'what-is-mcp',
    ]);
    for (const {name, storyboard} of storyboards) {
      const props = propsOf(storyboard);
      const hook = props.scenes.find((scene) => scene.role === 'hook')!;
      expect(props.scenes[0]!.role, name).toBe('hook');
      const exit = headerExitFor(props.scenes, true, theme.tempo);
      expect(exit, name).toEqual({from: hook.from + hook.durationInFrames, frames: BOARD_MOTION.header.leave, rise: BOARD_MOTION.header.rise});
      // After the hook's last words ("Here's how."), at the first scene after it.
      expect(exit!.from, name).toBeGreaterThan(hook.from + hook.speechEnd);
      expect(exit!.from, name).toBe(props.scenes[1]!.from);
    }
    // About half a second: 10 to 15 frames.
    expect(BOARD_MOTION.header.leave).toBeGreaterThanOrEqual(10);
    expect(BOARD_MOTION.header.leave).toBeLessThanOrEqual(15);
  });

  it('never leaves in a video without the cast', () => {
    const props = propsOf(storyboards[0]!.storyboard);
    expect(headerExitFor(props.scenes, false, theme.tempo)).toBeNull();
    expect(headerPresence(5000, null)).toBe(0);
    expect(boardTransform(5000, null)).toBe(CAST_BOARD);
  });

  it('is whole from frame 0 through the hook, gone once it has left, and eases between', () => {
    for (const {name, storyboard} of storyboards) {
      const exit = exitOf(storyboard);
      for (let frame = 0; frame <= exit.from; frame += 1) expect(headerPresence(frame, exit), `${name} @${frame}`).toBe(0);
      for (const frame of [exit.from + exit.frames, exit.from + exit.frames + 1, 900, 3000, 99999]) expect(headerPresence(frame, exit), `${name} @${frame}`).toBe(1);
      let last = 0;
      for (const frame of exitFrames(exit)) {
        const now = headerPresence(frame, exit);
        expect(now, `${name} @${frame}`).toBeGreaterThanOrEqual(last);
        last = now;
      }
      // Eased: it starts and ends slowly.
      expect(headerPresence(exit.from + 1, exit)).toBeLessThan(1 / exit.frames);
      expect(headerPresence(exit.from + exit.frames - 1, exit)).toBeGreaterThan(1 - 1 / exit.frames);
    }
  });
});

describe('the board once the title has left', () => {
  it('is worked out from the room, the frame\'s width and the lane\'s line: the lane\'s line binds', () => {
    const tall = SAFE.bottom - STAGE.y;
    const byRoom = (BOARD_OPEN_ROOM.bottom - BOARD_OPEN_ROOM.top) / tall;
    const byWidth = (WIDTH - 2 * BOARD_MARGIN) / STAGE.width;
    const byLane = (SAFE.right - BOARD_MARGIN) / (CAST_SAFE_RIGHT - STAGE.x);
    expect(BOARD_OPEN_ROOM).toEqual({top: 202, bottom: SHORTS_CAPTION_LINE});
    expect(byRoom).toBeCloseTo(1.3045, 3);
    expect(byWidth).toBeCloseTo(1.1545, 3);
    expect(byLane).toBeCloseTo(1.1501, 3);
    expect(CAST_BOARD_OPEN.scale).toBe(Math.floor(Math.min(byRoom, byWidth, byLane) * 1e4) / 1e4);
    expect(CAST_BOARD_OPEN.scale).toBe(1.1501);
    expect(CAST_BOARD_OPEN.scale).toBeGreaterThan(CAST_BOARD.scale);
    expect(CAST_BOARD_OPEN.origin).toEqual(CAST_BOARD.origin);
  });

  it('puts the stage just under the mark, centred up and down in the room, and keeps the captions on or above 1650', () => {
    const stage = onScreen(STAGE_WITH_CAST, CAST_BOARD_OPEN);
    const band = onScreen(CAST_CAPTION_BAND, CAST_BOARD_OPEN);
    expect(stage.y).toBeCloseTo(287.69, 2);
    expect(stage.y).toBeLessThan(onScreen(STAGE_WITH_CAST).y - 90);
    expect(stage.y).toBeGreaterThanOrEqual(BOARD_OPEN_ROOM.top);
    expect(bottom(band)).toBeCloseTo(1564.3, 1);
    expect(stage.y - BOARD_OPEN_ROOM.top).toBeCloseTo(BOARD_OPEN_ROOM.bottom - bottom(band), 1);
    expect(bottom(band)).toBeLessThanOrEqual(SHORTS_CAPTION_LINE);
    // Still in the band the player leaves free, below the line a long title can reach.
    expect(onScreen(CAST_CAPTIONS, CAST_BOARD_OPEN).y).toBeGreaterThan(SAFE.bottom - 20);
  });

  it('keeps the margins, and the words, the lane\'s line and every corner inside the frame', () => {
    const stage = onScreen(STAGE_WITH_CAST, CAST_BOARD_OPEN);
    expect(stage.x).toBeGreaterThanOrEqual(BOARD_MARGIN);
    expect(right(stage)).toBeLessThanOrEqual(WIDTH - BOARD_MARGIN);
    const words = onScreen(CAST_CAPTIONS, CAST_BOARD_OPEN);
    expect(words.x).toBeGreaterThanOrEqual(SAFE.left);
    expect(right(words)).toBeLessThanOrEqual(SAFE.right);
    expect(point(CAST_SAFE_RIGHT, 0, CAST_BOARD_OPEN).x).toBeLessThanOrEqual(SAFE.right);
  });

  it('keeps the captions\' foot on 1650 until the header leaves and never below it, and lands where worked out', () => {
    for (const {name, storyboard} of storyboards) {
      const exit = exitOf(storyboard);
      expect(bottom(onScreen(CAST_CAPTION_BAND, boardTransform(0, exit))), name).toBeCloseTo(SHORTS_CAPTION_LINE, 6);
      expect(bottom(onScreen(CAST_CAPTION_BAND, boardTransform(exit.from, exit))), name).toBeCloseTo(SHORTS_CAPTION_LINE, 6);
      let lastFoot = Infinity;
      let lastScale = 0;
      for (const frame of exitFrames(exit)) {
        const board = boardTransform(frame, exit);
        const foot = bottom(onScreen(CAST_CAPTION_BAND, board));
        expect(foot, `${name} @${frame}`).toBeLessThanOrEqual(SHORTS_CAPTION_LINE + 1e-9);
        expect(foot, `${name} @${frame}`).toBeLessThanOrEqual(lastFoot + 1e-9);
        expect(board.scale, `${name} @${frame}`).toBeGreaterThanOrEqual(lastScale);
        lastFoot = foot;
        lastScale = board.scale;
      }
      expect(boardTransform(exit.from + exit.frames, exit)).toBe(CAST_BOARD_OPEN);
      expect(boardTransform(4000, exit)).toBe(CAST_BOARD_OPEN);
      // Halfway through, halfway between: one eased move.
      const half = boardTransform(exit.from + exit.frames / 2, exit);
      expect(half.scale).toBeCloseTo((CAST_BOARD.scale + CAST_BOARD_OPEN.scale) / 2, 6);
      expect(half.at.y).toBeCloseTo((CAST_BOARD.at.y + CAST_BOARD_OPEN.at.y) / 2, 6);
    }
  });

  it('never puts the doctor\'s face or the lane\'s subscribe button under the button column after the grow, nor while it grows', () => {
    for (const {name, storyboard} of storyboards) {
      const props = propsOf(storyboard);
      const exit = exitOf(storyboard);
      const plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo, band: CAST_CAPTION_BAND, reach: CAST_SAFE_RIGHT});
      const boards = [CAST_BOARD_OPEN, ...exitFrames(exit).map((frame) => boardTransform(frame, exit))];
      let faceRight = -Infinity;
      let faceBottom = -Infinity;
      for (let frame = 0; frame < plan.frames; frame += 2) {
        const m = placeDoctor(castAt(plan, CASTS.photo.rig, frame)).m;
        const [y0, y1, x0, x1] = PICTURE.doctor.face;
        for (const corner of [{x: x0, y: y0}, {x: x1, y: y0}, {x: x0, y: y1}, {x: x1, y: y1}].map((p) => apply(m, p))) {
          faceRight = Math.max(faceRight, corner.x);
          faceBottom = Math.max(faceBottom, corner.y);
        }
      }
      for (const board of boards) {
        expect(point(faceRight, faceBottom, board).x, name).toBeLessThanOrEqual(SAFE.right);
        expect(point(faceRight, faceBottom, board).y, name).toBeLessThan(onScreen(CAST_CAPTION_BAND, board).y);
      }
      const acting = planActing(plan, CASTS.photo.rig);
      expect(acting.buttons.length, name).toBeGreaterThan(0);
      for (const button of acting.buttons) {
        const box = {x: button.box.cx - button.box.w / 2, y: button.box.cy - button.box.h / 2, width: button.box.w, height: button.box.h};
        for (const board of boards) {
          expect(right(onScreen(box, board)), name).toBeLessThanOrEqual(SAFE.right);
          expect(onScreen(box, board).x, name).toBeGreaterThanOrEqual(BOARD_MARGIN);
        }
      }
    }
  });

  it('keeps the stage\'s boxes that reach under the column above y 1100, and every badge on the frame', () => {
    for (const {name, storyboard} of storyboards) {
      const plan = planBoard(propsOf(storyboard), {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo, band: CAST_CAPTION_BAND, reach: CAST_SAFE_RIGHT});
      const targets = [...plan.scenes.flatMap((scene) => scene.targets), ...plan.beats.flatMap((beat) => beat.targets)].filter((target) => !target.id.startsWith('strip:'));
      for (const target of targets) {
        const r = onScreen({x: target.box.cx - target.box.w / 2, y: target.box.cy - target.box.h / 2, width: target.box.w, height: target.box.h}, CAST_BOARD_OPEN);
        if (right(r) > SAFE.right) expect(bottom(r), `${name}: ${target.id}`).toBeLessThanOrEqual(1100);
        expect(right(r), `${name}: ${target.id}`).toBeLessThanOrEqual(WIDTH - 16);
        expect(r.x, `${name}: ${target.id}`).toBeGreaterThanOrEqual(16);
      }
    }
  });
});

describe('the header as it leaves', () => {
  const props = propsOf(storyboards.find((entry) => entry.name === 'what-is-mcp')!.storyboard);
  const exit = headerExitFor(props.scenes, true, theme.tempo)!;
  const draw = (frame: number, p: Parameters<typeof Short>[0] = props): string => {
    clock.frame = frame;
    return renderToStaticMarkup(React.createElement(Short, p));
  };
  const markY = (html: string): number => Number(/<text x="[\d.]+" y="([\d.]+)" text-anchor="end"[^>]*>Dr\.Punch<\/text>/.exec(html)![1]);

  it('shows the title at frame 0 and through the hook, and never once it has left', () => {
    for (const frame of [0, 60, Math.floor(exit.from / 2), exit.from - 1, exit.from]) expect(draw(frame), `@${frame}`).toContain(`>${props.title}</text>`);
    for (const frame of [exit.from + exit.frames, exit.from + exit.frames + 30, 900, 2400, 3000, props.durationInFrames! - 1]) {
      const html = draw(frame);
      expect(html, `@${frame}`).not.toContain(`>${props.title}</text>`);
      // Nor its topic or section line.
      expect(html, `@${frame}`).not.toContain(`>${props.kicker}</text>`);
    }
  });

  it('keeps the mark on every frame: in its place through the hook, in the top corner once the title has gone', () => {
    const before = markY(draw(60));
    for (let frame = 0; frame < props.durationInFrames!; frame += 97) expect(draw(frame), `@${frame}`).toContain('>Dr.Punch</text>');
    for (const frame of exitFrames(exit)) expect(draw(frame), `@${frame}`).toContain('>Dr.Punch</text>');
    const after = markY(draw(900));
    expect(after).toBeLessThan(before);
    // Its middle on the middle of the mark's row, and the row above the room the board grows into.
    const size = 28;
    expect(HEADER.y + after - 0.7 * size).toBeGreaterThanOrEqual(SAFE.top);
    expect(HEADER.y + after).toBeLessThanOrEqual(bottom(HEADER_MARK_ROW));
    expect(bottom(HEADER_MARK_ROW)).toBeLessThan(BOARD_OPEN_ROOM.top);
    expect(onScreen(STAGE_WITH_CAST, CAST_BOARD_OPEN).y).toBeGreaterThan(HEADER.y + after + 60);
  });

  it('fades and rises away by the look\'s numbers, with no blur', () => {
    // A third of the way: the title is fading, and has risen a little.
    const halfway = draw(exit.from + Math.round(exit.frames / 3));
    expect(halfway).toMatch(/<g opacity="0\.\d+" transform="translate\(0 -\d+\.\d+\)">/);
    expect(halfway).toContain(`>${props.title}</text>`);
    expect(halfway).not.toContain('blur(');
    const gone = renderToStaticMarkup(React.createElement(SketchHeader, {seriesName: '', kicker: 'MCP', title: 'What Is MCP?', episode: 1, accent: '#22D3EE', watermark: 'Dr.Punch', leaving: 1}));
    expect(gone).not.toContain('What Is MCP?');
    expect(gone).toContain('>Dr.Punch</text>');
    // The first design's header leaves the same way.
    const classic = renderToStaticMarkup(React.createElement(Header, {seriesName: 'SERIES', kicker: 'MCP', title: 'What Is MCP?', episode: 1, accent: '#22D3EE', watermark: 'Dr.Punch', leaving: 1}));
    expect(classic).not.toContain('What Is MCP?');
    expect(classic).toContain('Dr.Punch');
  });

  it('keeps the mark where it is until the title has all but faded, so it never runs through a long title', () => {
    expect(HEADER_MARK_FROM).toBeLessThan(HEADER_FADE_UNTIL);
    for (let k = 0; k <= 100; k += 1) {
      const left = headerLeft(k / 100);
      // Once the mark is a third of the way up (where a long title's last letters would be), the title is gone.
      if (left.mark >= 1 / 3) expect(left.opacity, `@${k / 100}`).toBe(0);
      if (left.mark > 0) expect(left.opacity, `@${k / 100}`).toBeLessThanOrEqual(1 - HEADER_MARK_FROM / HEADER_FADE_UNTIL + 1e-9);
    }
    // In the video with the longest title, frame by frame: while the mark has moved, the title is faint or gone.
    const network = propsOf(storyboards.find((entry) => entry.name === 'mcp-call-network')!.storyboard);
    const out = headerExitFor(network.scenes, true, theme.tempo)!;
    const start = markY(draw(out.from - 1, network));
    const travel = start - markY(draw(out.from + out.frames, network));
    expect(travel).toBeGreaterThan(60);
    for (const frame of exitFrames(out)) {
      const html = draw(frame, network);
      const faded = /<g opacity="([\d.]+)" transform="translate\(0 -[\d.]+\)">/.exec(html);
      const strength = html.includes(`>${network.title}</text>`) ? (faded ? Number(faded[1]) : 1) : 0;
      if (markY(html) < start - 1) expect(strength, `@${frame}`).toBeLessThan(0.35);
      if (markY(html) < start - travel / 3) expect(strength, `@${frame}`).toBe(0);
    }
  });

  it('writes no part in as it leaves: through the exit its line says what it said through the hook', () => {
    for (const {name, storyboard} of storyboards) {
      const p = propsOf(storyboard);
      const out = headerExitFor(p.scenes, true, theme.tempo)!;
      const titles = sectionsOf(p.scenes, p.parts).map(sectionTitle);
      expect(titles.length, name).toBeGreaterThan(0);
      const named = headerSections(sectionsOf(p.scenes, p.parts), out);
      expect(named.every((section) => section.from < out.from), name).toBe(true);
      for (const frame of [out.from - 1, ...exitFrames(out)]) {
        const html = draw(frame, p);
        for (const title of titles) if (!named.some((section) => sectionTitle(section) === title)) expect(html, `${name} @${frame}`).not.toContain(`>${title}</text>`);
      }
      // A header that stays names every part.
      expect(headerSections(sectionsOf(p.scenes, p.parts), null).length, name).toBe(titles.length);
    }
  });

  it('moves the board with it, in one transform, and draws every frame the same twice', () => {
    expect(draw(60)).toContain(`data-board-scale="${CAST_BOARD.scale.toFixed(4)}"`);
    expect(draw(900)).toContain(`data-board-scale="${CAST_BOARD_OPEN.scale.toFixed(4)}"`);
    expect(draw(900)).toContain(`scale(${CAST_BOARD_OPEN.scale.toFixed(5)})`);
    for (const frame of [0, exit.from + 3, exit.from + 7, 900]) expect(draw(frame)).toBe(draw(frame));
  });

  it('changes nothing in a video without the cast or in a 59-second Short', () => {
    const plain = propsOf(storyboards.find((entry) => entry.name === 'what-is-mcp')!.storyboard, {...BRAND, cast: undefined} as unknown as typeof BRAND);
    expect(castBoardFor(plain.brand, plain.format)).toBeNull();
    expect(draw(900, plain)).toContain(`>${plain.title}</text>`);
    const short = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/what-is-mcp.json', 'utf8')));
    const fiftyNine = resolveStoryboard(short, estimateTiming(short, 'en', 0.9), {brand: BRAND, episode: 1});
    applyTemplate('sketch');
    try {
      for (const frame of [30, 900, 1700]) {
        const html = draw(frame, fiftyNine);
        expect(html, `@${frame}`).toContain(`>${fiftyNine.title}</text>`);
        expect(html).not.toContain('data-board-scale');
      }
    } finally {
      applyTemplate('sketch', 'short3');
    }
  });
});
