/**
 * The lesson as the `Lesson` composition draws it (src/video/Lesson.tsx): widescreen, 1920x1080, each chapter's board
 * drawn as its Short lays it out on the left, Dr. Punch larger on the right, the captions at the bottom, the title at
 * the top left through the hook, the cards between chapters over the whole frame, the end screen's calm last 20
 * seconds, and no rail or panel anywhere.
 * Remotion's `Sequence` is played as Remotion plays it, without a browser.
 */
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {FORMATS} from '../../src/core/format';
import {END_SCREEN_FRAMES, lessonProps, planLesson, type ChapterSource} from '../../src/core/lesson';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTake} from '../../src/core/timing';
import {DESIGNS} from '../../src/video/design';
import {sketchChapterCardAt, sketchChapterCardLayout} from '../../src/video/design/sketch/ChapterCard';
import {Lesson} from '../../src/video/Lesson';
import {lessonMetadata, shortMetadata} from '../../src/video/Root';
import {LESSON_BOARD_GROW, headerExitFor, lessonBoardTransform} from '../../src/video/chrome/headerExit';
import {BoardParts, ShortBoard} from '../../src/video/Short';
import {TEMPLATES} from '../../src/video/templates';
import {
  CAST_LANE,
  LESSON_WIDE_BOARD,
  LESSON_WIDE_BOARD_AREA,
  LESSON_WIDE_BOARD_END,
  LESSON_WIDE_BOARD_OPEN,
  LESSON_WIDE_CAPTIONS,
  LESSON_WIDE_CARD,
  LESSON_WIDE_CAST_SCALE,
  LESSON_WIDE_FRAME,
  LESSON_WIDE_HEADER_SCALE,
  LESSON_WIDE_LANE,
  STAGE,
  applyTemplate,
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
  return {...remotion, useCurrentFrame, Sequence};
});
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

afterAll(() => applyTemplate(DEFAULT_BRAND.template));

const read = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
const MCP = read('tests/fixtures/shorts3/handed-over/what-is-mcp.json');
const BALANCING = read('tests/fixtures/shorts3/load-balancing.json');
const sources: ChapterSource[] = [MCP, BALANCING, MCP].map((storyboard) => ({storyboard, ...estimateTake(storyboard, 'en', 0.9)}));
const plan = planLesson(sources);
/** The channel's look and marks, as config/channel.json has them: the mark at the top, none at the foot, the cast (drawn here in the placeholder design, which needs no browser) with captions. */
const brand = {...DEFAULT_BRAND, template: 'sketch' as const, watermark: 'Dr.Punch', footer: null, cast: {design: 'placeholder' as const}, burnCaptions: 'cast' as const};
const props = lessonProps(plan, sources, {lessonId: 'mcp-end-to-end', title: 'MCP, end to end', brand});
const [first, middle, last] = props.chapters as [(typeof props.chapters)[0], (typeof props.chapters)[0], (typeof props.chapters)[0]];

const draw = (frame: number, shown = props): string => {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement(Lesson, shown));
};

const exitOf = (chapter: (typeof props.chapters)[0]) => headerExitFor(chapter.video.scenes, true, theme.tempo)!;
/** The board of a chapter as the lesson draws it at a frame of the chapter: its Short's board, without the cast and the captions. */
const boardAt = (chapter: (typeof props.chapters)[0], at: number): string => {
  clock.frame = at;
  return renderToStaticMarkup(
    React.createElement(BoardParts.Provider, {value: {cast: false, captions: false}}, React.createElement(ShortBoard, chapter.video)),
  );
};
const scaleOf = (board: {scale: number}): string => `data-board-scale="${board.scale.toFixed(4)}"`;
const endFrom = plan.length.frames - END_SCREEN_FRAMES;

describe('the lesson composition', () => {
  it('is widescreen, 1920x1080, and its planned frames; each chapter is still its 3-minute Short, laid out in a Short\'s px', () => {
    expect(lessonMetadata(props)).toEqual({width: 1920, height: 1080, durationInFrames: plan.length.frames});
    expect({width: FORMATS.lesson.width, height: FORMATS.lesson.height}).toEqual(LESSON_WIDE_FRAME);
    for (const chapter of props.chapters) expect(shortMetadata(chapter.video)).toEqual({width: 1080, height: 1920, durationInFrames: chapter.durationInFrames});
  });

  it('draws each chapter\'s board as its Short lays it out, on the left, without the cast and the captions, which go elsewhere', () => {
    applyTemplate(brand.template, 'short3');
    let checked = 0;
    for (const chapter of props.chapters) {
      for (const at of [400, 1700, Math.floor(chapter.durationInFrames / 2)]) {
        const html = draw(chapter.from + at);
        expect(html, `chapter ${chapter.number} at ${at}`).toContain(boardAt(chapter, at));
        // The open board, as large as the frame's height lets it be, at the margins.
        expect(html, `chapter ${chapter.number} at ${at}`).toContain(scaleOf(LESSON_WIDE_BOARD_OPEN));
        // The cast, in its own lane on the right, drawn larger; the captions in the band at the bottom.
        expect(html, `chapter ${chapter.number} at ${at}`).toContain(`data-cast-scale="${LESSON_WIDE_CAST_SCALE}"`);
        expect(html, `chapter ${chapter.number} at ${at}`).toContain(`left:${LESSON_WIDE_LANE.x}px;top:${LESSON_WIDE_LANE.y}px;width:${LESSON_WIDE_LANE.width}px;height:${LESSON_WIDE_LANE.height}px`);
        // The cast's lane of a Short is never drawn: he is not under the strip.
        expect(html, `chapter ${chapter.number} at ${at}`).not.toContain(`left:${CAST_LANE.x}px;top:${CAST_LANE.y}px`);
        expect(html, `chapter ${chapter.number} at ${at}`).toContain('Dr.Punch');
        checked++;
      }
    }
    expect(checked).toBe(9);
  });

  it('draws no rail and no panel: nothing but the board, the doctor, the captions, the title and the mark', () => {
    expect(Object.keys(DESIGNS.sketch)).not.toContain('Rail');
    for (const frame of [0, first.from + 400, middle.card!.from + 30, middle.from + 600, last.from + 300, plan.length.frames - 1]) {
      const html = draw(frame);
      expect(html, `frame ${frame}`).not.toContain('MCP, end to end');
      expect(html, `frame ${frame}`).not.toMatch(/rail|panel/iu);
    }
  });

  it('shows each chapter\'s title at the top left from its start through its hook, then lets it leave and grows the board', () => {
    applyTemplate(brand.template, 'short3');
    for (const chapter of props.chapters) {
      const exit = exitOf(chapter);
      const title = `>${chapter.video.title}</text>`;
      for (const at of [0, Math.min(120, exit.from - 1), exit.from - 1]) {
        const html = draw(chapter.from + at);
        expect(html, `chapter ${chapter.number} at ${at}`).toContain(title);
        expect(html, `chapter ${chapter.number} at ${at}`).toContain(`scale(${LESSON_WIDE_HEADER_SCALE})`);
        expect(html, `chapter ${chapter.number} at ${at}`).toContain(scaleOf(LESSON_WIDE_BOARD));
        expect(lessonBoardTransform(at, exit, null)).toEqual(LESSON_WIDE_BOARD);
      }
      for (const at of [exit.from + exit.frames + LESSON_BOARD_GROW, exit.from + exit.frames + 300, 900]) {
        const html = draw(chapter.from + at);
        expect(html, `chapter ${chapter.number} at ${at}`).not.toContain(title);
        expect(html, `chapter ${chapter.number} at ${at}`).toContain(scaleOf(LESSON_WIDE_BOARD_OPEN));
        expect(lessonBoardTransform(at, exit, null)).toEqual(LESSON_WIDE_BOARD_OPEN);
      }
    }
  });

  it('asks to subscribe in the first chapter, in the strip under the stage, and closes on the full card only at the very end', () => {
    const small = first.video.subscribe!.find((window) => window.size === 'small')!;
    applyTemplate(brand.template, 'short3');
    // His lane has no room for the button beside him, so the board draws the small one in its strip, as a Short without the cast does.
    expect(draw(first.from + small.from + 30)).toContain('data-subscribe');
    for (const scene of middle.video.scenes) expect(draw(middle.from + scene.from + 10)).not.toContain('data-subscribe');
    const close = last.video.subscribe!.find((window) => window.size === 'full')!;
    expect(draw(last.from + close.from + 40)).toContain('data-subscribe');
    expect(draw(plan.length.frames - 1)).toContain('data-subscribe');
  });

  it('draws a card with the next chapter\'s number and title over the whole frame between two chapters, and nothing of either under it', () => {
    const card = middle.card!;
    const during = draw(card.from + 30);
    expect(during).toContain('Load Balancing');
    expect(during).toContain(`viewBox="${LESSON_WIDE_CARD.x} ${LESSON_WIDE_CARD.y} ${LESSON_WIDE_CARD.width} ${LESSON_WIDE_CARD.height}"`);
    expect(during).not.toContain('data-board-scale');
    expect(during).not.toContain('data-cast-scale');
    expect(draw(card.from - 1)).not.toContain(`viewBox="${LESSON_WIDE_CARD.x} ${LESSON_WIDE_CARD.y}`);
    expect(draw(card.from + card.durationInFrames)).not.toContain(`viewBox="${LESSON_WIDE_CARD.x} ${LESSON_WIDE_CARD.y}`);
  });

  it('keeps its last 20 seconds calm, over its outro, with the right half clear for YouTube\'s end screen', () => {
    applyTemplate(brand.template, 'short3');
    expect(END_SCREEN_FRAMES).toBe(20 * 30);
    // The end screen goes over the outro and nothing before it.
    const outro = last.video.scenes.at(-1)!;
    expect(outro.role).toBe('outro');
    expect(endFrom).toBeGreaterThanOrEqual(last.from + outro.from);
    // Before it, the doctor and the mark; once it has started, the board moves into the left half and they leave.
    expect(draw(endFrom - 1)).toContain('data-cast-scale');
    for (const frame of [endFrom + 30, endFrom + 300, plan.length.frames - 1]) {
      const html = draw(frame);
      expect(html, `frame ${frame}`).not.toContain('data-cast-scale');
      expect(html, `frame ${frame}`).not.toContain('Dr.Punch</text>');
      expect(html, `frame ${frame}`).toContain(scaleOf(LESSON_WIDE_BOARD_END));
    }
    const board = onScreen(LESSON_WIDE_BOARD_AREA, LESSON_WIDE_BOARD_END);
    expect(board.x + board.width).toBeLessThanOrEqual(LESSON_WIDE_FRAME.width / 2);
    expect(LESSON_WIDE_CAPTIONS.x + LESSON_WIDE_CAPTIONS.width).toBeLessThanOrEqual(LESSON_WIDE_FRAME.width / 2);
  });

  it('is drawn by every design, the card between chapters as well', () => {
    for (const id of ['midnight', 'sketch'] as const) {
      applyTemplate(id, 'short3');
      const design = DESIGNS[TEMPLATES[id].design];
      expect(typeof design.ChapterCard, id).toBe('function');
      for (const frame of [0, middle.card!.from + 20, last.from + 100, plan.length.frames - 1]) {
        const html = draw(frame, {...props, brand: {...brand, template: id}});
        expect(html.length, `${id} at ${frame}`).toBeGreaterThan(100);
        expect(html, `${id} at ${frame}`).not.toContain('MCP, end to end');
      }
    }
  });

  it('draws the same frame the same way every time', () => {
    for (const frame of [0, first.from + 777, middle.card!.from + 12, last.from + 999, plan.length.frames - 3]) expect(draw(frame)).toBe(draw(frame));
  });
});

describe('the card between two chapters', () => {
  it('sits on the stage of the board, and is drawn in at the board\'s tempo and taken off before the chapter starts', () => {
    applyTemplate('sketch', 'short3');
    const layout = sketchChapterCardLayout(STAGE, 'Host, Client, Server');
    expect(layout.ring.y - 115).toBeGreaterThan(STAGE.y);
    expect(layout.under.to.y).toBeLessThan(STAGE.y + STAGE.height);
    expect(layout.width).toBeLessThanOrEqual(STAGE.width - 80);
    const {ChapterCard} = DESIGNS.sketch;
    const at = (frame: number): string => renderToStaticMarkup(React.createElement(ChapterCard, {box: STAGE, number: '2', title: 'Host, Client, Server', frame, durationInFrames: 60, accent: '#1E5ED0', seed: 3}));
    expect(at(-1)).toBe('');
    expect(at(60)).toBe('');
    // Its last frame is wiped clean: the chapter after it starts on an empty board.
    expect(at(59)).toBe('');
    expect(at(30)).toContain('Host, Client, Server');
    expect(theme.tempo.change.leave).toBe(11);
  });

  it('stands whole for most of a second of its two before it is wiped, its title clear of the ring', () => {
    applyTemplate('sketch', 'short3');
    const tempo = theme.tempo;
    const frames = Array.from({length: 60}, (_, frame) => ({frame, ...sketchChapterCardAt(frame, 60, tempo)}));
    const whole = frames.filter((at) => at.ring >= 0.999 && at.number >= 0.999 && at.title >= 0.999 && at.line >= 0.999 && at.shown >= 0.999);
    // Every part of it is drawn by frame 26, and it stands whole until the wipe that clears the board for the chapter.
    expect(whole[0]!.frame).toBeLessThanOrEqual(26);
    expect(whole.at(-1)!.frame).toBe(60 - tempo.change.leave);
    expect(whole.length).toBeGreaterThanOrEqual(22);
    // The title is written whole sooner still, and stands a second before the wipe.
    const written = frames.filter((at) => at.title >= 0.999 && at.shown >= 0.999);
    expect(written.length).toBeGreaterThanOrEqual(30);
    // Nothing is drawn before the card starts, and the number and the title come in while the ring is drawn.
    expect(frames[0]).toMatchObject({ring: 0, number: 0, title: 0, line: 0, shown: 1});
    expect(frames.find((at) => at.title > 0)!.frame).toBeLessThan(frames.find((at) => at.ring >= 0.999)!.frame);
    // The ring's foot stands clear of the title's capitals: about four tenths of an em between them.
    for (const title of ['Host, Client, Server', 'How a Tool Call Flows', 'MCP']) {
      const layout = sketchChapterCardLayout(STAGE, title);
      expect(layout.baseline - (layout.ring.y + 115), title).toBeGreaterThanOrEqual(1.1 * layout.size);
      expect(layout.under.to.y + 6, title).toBeLessThan(STAGE.y + STAGE.height);
    }
  });
});
