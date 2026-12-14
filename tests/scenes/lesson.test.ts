/**
 * The lesson as the `Lesson` composition draws it (src/video/Lesson.tsx): its size and length, the board on the left
 * that draws each chapter exactly as its Short draws its own stage, the cards between chapters, and the rail on the
 * right (src/video/chrome/rail.ts for what it shows at a frame, the designs for how). Remotion's `Sequence` is played
 * as Remotion plays it, without a browser.
 */
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {lessonProps, planLesson, type ChapterSource} from '../../src/core/lesson';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTake} from '../../src/core/timing';
import {railAt, railChapters} from '../../src/video/chrome/rail';
import {DESIGNS} from '../../src/video/design';
import {sketchChapterCardAt, sketchChapterCardLayout} from '../../src/video/design/sketch/ChapterCard';
import {sketchRailLayout} from '../../src/video/design/sketch/Rail';
import {Lesson} from '../../src/video/Lesson';
import {lessonMetadata, shortMetadata} from '../../src/video/Root';
import {ShortBoard} from '../../src/video/Short';
import {BOARD_TEMPO, TEMPLATES} from '../../src/video/templates';
import {HEADER, LESSON_BOARD, LESSON_BOARD_SCALE, LESSON_BOARD_SOURCE, LESSON_MARGIN, RAIL, STAGE, applyTemplate, calloutCentre, theme} from '../../src/video/theme';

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
const MCP = read('content/shorts3/what-is-mcp.json');
const BALANCING = read('tests/fixtures/shorts3/load-balancing.json');
const sources: ChapterSource[] = [MCP, BALANCING, MCP].map((storyboard) => ({storyboard, ...estimateTake(storyboard, 'en', 0.9)}));
const plan = planLesson(sources);
/** The channel's look and marks, as config/channel.json has them: one mark, at the foot, and none at the top. */
const brand = {...DEFAULT_BRAND, template: 'sketch' as const, watermark: null, footer: 'agentchains.ai'};
const props = lessonProps(plan, sources, {lessonId: 'mcp-big-picture', title: 'MCP, the big picture', brand});
const [first, middle, last] = props.chapters as [(typeof props.chapters)[0], (typeof props.chapters)[0], (typeof props.chapters)[0]];

const draw = (frame: number, shown = props): string => {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement(Lesson, shown));
};

describe('the lesson composition', () => {
  it('takes its frame and its length from its props: 1920x1080, the planned frames', () => {
    expect(lessonMetadata(props)).toEqual({width: 1920, height: 1080, durationInFrames: plan.length.frames});
    // A Short's metadata is what it was.
    expect(shortMetadata(first.video)).toEqual({width: 1080, height: 1920, durationInFrames: first.durationInFrames});
  });

  it('scales a Short\'s stage and the strip under it, as one piece, into the left of the frame with even margins', () => {
    expect(LESSON_BOARD_SOURCE).toEqual({x: STAGE.x, y: STAGE.y, width: STAGE.width, height: calloutCentre(STAGE).y + 60 - STAGE.y});
    expect(LESSON_BOARD_SCALE).toBeCloseTo(0.86, 2);
    expect(LESSON_BOARD.y).toBe(LESSON_MARGIN);
    expect(LESSON_BOARD.x).toBe(LESSON_MARGIN);
    expect(LESSON_BOARD.y + LESSON_BOARD.height).toBeCloseTo(1080 - LESSON_MARGIN, 9);
    // The rail is about 900 px, at the right with the same margin, clear of the board.
    expect(RAIL).toEqual({x: 1920 - LESSON_MARGIN - 900, y: LESSON_MARGIN, width: 900, height: 1080 - 2 * LESSON_MARGIN});
    expect(RAIL.x - (LESSON_BOARD.x + LESSON_BOARD.width)).toBeGreaterThan(100);
    // The board is the Short's frame, moved and scaled: the stage lands on the board, to the pixel.
    const html = draw(first.from + 100);
    const left = (LESSON_BOARD.x - LESSON_BOARD_SOURCE.x * LESSON_BOARD_SCALE).toString();
    expect(html).toContain(`left:${left}px`);
    expect(html).toContain(`transform:scale(${LESSON_BOARD_SCALE})`);
  });

  it('draws each chapter as its Short draws its own board, at the chapter\'s own frames', () => {
    applyTemplate(brand.template, 'short3');
    let checked = 0;
    for (const chapter of props.chapters) {
      for (const at of [0, 45, 400, 1700, chapter.durationInFrames - 30]) {
        clock.frame = at;
        const board = renderToStaticMarkup(React.createElement(ShortBoard, chapter.video));
        expect(draw(chapter.from + at), `chapter ${chapter.number} at ${at}`).toContain(board);
        checked++;
      }
    }
    expect(checked).toBe(15);
  });

  it('never draws a Short\'s header: the rail carries it', () => {
    for (const frame of [0, middle.from + 200, last.from + 300]) {
      const html = draw(frame);
      expect(html).not.toContain(`left:${HEADER.x}px;top:${HEADER.y}px`);
    }
  });

  it('asks to subscribe in the first chapter and closes on the full card only at the very end', () => {
    const small = first.video.subscribe!.find((window) => window.size === 'small')!;
    expect(draw(first.from + small.from + 30)).toContain('data-subscribe');
    for (const scene of middle.video.scenes) expect(draw(middle.from + scene.from + 10)).not.toContain('data-subscribe');
    const close = last.video.subscribe!.find((window) => window.size === 'full')!;
    expect(draw(last.from + close.from + 40)).toContain('data-subscribe');
    expect(draw(plan.length.frames - 1)).toContain('data-subscribe');
  });

  it('draws a card with the next chapter\'s number and title between two chapters, and nothing of either chapter under it', () => {
    const card = middle.card!;
    // The card is drawn on the stage of the board, in the Short's own coordinates.
    const onStage = `viewBox="${STAGE.x} ${STAGE.y} ${STAGE.width} ${STAGE.height}"`;
    const during = draw(card.from + 30);
    expect(during).toContain(onStage);
    expect(during.slice(during.indexOf(onStage))).toContain('Load Balancing');
    // Neither chapter's board is drawn while the card is up: no box, no note, no subscribe button.
    applyTemplate(brand.template, 'short3');
    clock.frame = first.durationInFrames - 1;
    expect(during).not.toContain(renderToStaticMarkup(React.createElement(ShortBoard, first.video)));
    clock.frame = 0;
    expect(during).not.toContain(renderToStaticMarkup(React.createElement(ShortBoard, middle.video)));
    // The card is there for its frames only.
    expect(draw(card.from - 1)).not.toContain(onStage);
    expect(draw(card.from + card.durationInFrames)).not.toContain(onStage);
  });
});

describe('the rail', () => {
  const chapters = railChapters(props.chapters, props.durationInFrames);

  it('lists every chapter, and each one\'s parts as its Short\'s header writes them: by their titles, with no number', () => {
    expect(chapters.map((chapter) => [chapter.number, chapter.title, chapter.topic])).toEqual([
      ['1', 'What Is MCP?', 'MCP'],
      ['2', 'Load Balancing', 'Scaling'],
      ['3', 'What Is MCP?', 'MCP'],
    ]);
    // The part titles come from the storyboard, so that they may be renamed: written alone, as the Short's header writes them.
    expect(chapters[0]!.sections.map((section) => section.title)).toEqual(MCP.parts.map((part) => part.title));
    for (const section of chapters[0]!.sections) expect(section.title).not.toMatch(/^\d/u);
    expect(chapters.map((chapter) => chapter.start)).toEqual([0, middle.card!.from, last.card!.from]);
    expect(chapters.map((chapter) => chapter.end)).toEqual([middle.card!.from, last.card!.from, props.durationInFrames]);
  });

  it('marks the chapter being taught from its card on, and ticks one once it is over', () => {
    const at = (frame: number) => railAt(chapters, frame, props.durationInFrames, BOARD_TEMPO);
    expect(at(0).chapters.map((chapter) => chapter.current)).toEqual([1, 0, 0]);
    // A tick on a board: 5 frames after the chapter ends it fades in over 8 and grows from 63% over 3.
    const end = middle.card!.from;
    // It is over from the first frame of the next card: written in the board's ink from then, not grey.
    expect(at(end - 1).chapters[0]!.over).toBe(false);
    expect(at(end).chapters[0]!.over).toBe(true);
    expect(at(end).chapters[1]!.over).toBe(false);
    expect(at(end - 1).chapters[0]!.tick).toEqual({scale: 1, opacity: 0});
    expect(at(end + 4).chapters[0]!.tick!.opacity).toBe(0);
    expect(at(end + 5).chapters[0]!.tick).toEqual({scale: 0.63 + 0.37 / 3, opacity: 1 / 8});
    expect(at(end + 40).chapters[0]!.tick).toEqual({scale: 1, opacity: 1});
    // As the card comes, the next chapter is marked and the one before lets go: over the frames a highlight takes to
    // go, the first chapter as much as the others, never in one frame.
    for (const [index, ends] of [[0, end], [1, last.card!.from]] as const) {
      expect(at(ends - 1).chapters[index]!.current, `chapter ${index + 1}`).toBe(1);
      expect(at(ends).chapters[index]!.current, `chapter ${index + 1}`).toBe(1);
      const halfway = at(ends + 7).chapters[index]!.current;
      expect(halfway, `chapter ${index + 1}`).toBeGreaterThan(0);
      expect(halfway, `chapter ${index + 1}`).toBeLessThan(1);
      let before = 1;
      for (let frame = ends; frame <= ends + BOARD_TEMPO.board!.highlight.fall; frame++) {
        const now = at(frame).chapters[index]!.current;
        expect(before - now, `chapter ${index + 1} at ${frame}`).toBeLessThan(0.2);
        before = now;
      }
      expect(before, `chapter ${index + 1}`).toBe(0);
    }
    expect(at(end + 40).chapters.map((chapter) => chapter.current)).toEqual([0, 1, 0]);
    // The last chapter is never ticked while the lesson lasts.
    expect(at(props.durationInFrames - 1).chapters[2]).toMatchObject({current: 1, ticked: 0});
    expect(at(props.durationInFrames - 1).progress).toBe(1);
  });

  it('writes the part line of the chapter on the board, and none while a card is up', () => {
    const at = (frame: number) => railAt(chapters, frame, props.durationInFrames, BOARD_TEMPO);
    expect(at(0).part).toMatchObject({chapter: 0, opacity: 1});
    // While a part of the first chapter is taught, its line, as the Short's header has it at the same frame.
    const section = chapters[0]!.sections[1]!;
    expect(at(section.from + 40).part!.state.lines[1]!.opacity).toBe(1);
    expect(at(middle.card!.from + 10).part).toBeNull();
    expect(at(middle.from + 3).part).toMatchObject({chapter: 1});
    expect(at(middle.from + 3).part!.opacity).toBeCloseTo(4 / 6, 9);
    expect(at(middle.from + middle.durationInFrames - 1).part!.opacity).toBe(0);
  });

  it('is laid out once for the whole lesson, inside its box: nothing moves as the lesson goes on', () => {
    applyTemplate('sketch', 'short3');
    const layout = sketchRailLayout({box: RAIL, title: props.title, watermark: brand.watermark, footer: brand.footer, chapters});
    expect(layout.title.width).toBeLessThanOrEqual(RAIL.width);
    expect(layout.rows).toHaveLength(3);
    for (const row of layout.rows) expect(row.tick.x + 27).toBeLessThanOrEqual(RAIL.width);
    // Every chapter title at one size, and every part line of every chapter at one size.
    expect(new Set(layout.chapter.widths.map(() => layout.chapter.size)).size).toBe(1);
    expect(layout.part.size).toBeGreaterThan(20);
    expect(layout.foot!.top + 50).toBe(RAIL.height);
  });

  it('writes the part line of a chapter under its own title, as a Short\'s header does, and signs the foot from the left', () => {
    applyTemplate('sketch', 'short3');
    for (const count of [2, 3, 5]) {
      const listed = Array.from({length: count}, (_, index) => ({...chapters[index % chapters.length]!, number: String(index + 1)}));
      const layout = sketchRailLayout({box: RAIL, title: props.title, watermark: brand.watermark, footer: brand.footer, chapters: listed});
      layout.rows.forEach((row, index) => {
        const titleBaseline = row.cy + 0.36 * layout.chapter.size;
        const partMiddle = row.partBaseline - 0.36 * layout.part.size;
        // Under its own title, and nearer to it than to the title of the row after it.
        expect(row.partBaseline, `${count} chapters, row ${index + 1}`).toBeGreaterThan(titleBaseline + layout.part.size / 2);
        const next = layout.rows[index + 1];
        if (next) {
          expect(partMiddle - row.cy, `${count} chapters, row ${index + 1}`).toBeLessThan(next.cy - partMiddle);
          expect(row.partBaseline + layout.partDown, `${count} chapters, row ${index + 1}`).toBeLessThan(next.cy - 30 - 10);
        }
      });
      // The lowest part line ends well above the foot, however many chapters the lesson has.
      expect(layout.rows.at(-1)!.partBaseline + layout.partDown, `${count} chapters`).toBeLessThanOrEqual(layout.foot!.top - 40 + 1e-9);
    }
    const layout = sketchRailLayout({box: RAIL, title: props.title, watermark: brand.watermark, footer: brand.footer, chapters});
    // Its words start where the chapters' titles start, with nothing before them that counts the parts.
    expect(layout.part.textX).toBe(layout.rows[0]!.titleX);
    expect(Object.keys(layout.part)).toEqual(['size', 'textX']);
    // The foot is signed from the rail's left edge, where everything above it starts, not in the middle of the rail.
    const foot = layout.foot!.layout;
    expect(foot.dashes[0]!.from.x).toBeGreaterThanOrEqual(0);
    expect(foot.dashes[0]!.from.x).toBeLessThan(6);
    expect(foot.dashes[1]!.to.x).toBeLessThan(RAIL.width / 2);
  });

  it('turns a chapter\'s title from grey to ink as it is marked, never in one frame, and lays no highlighter on the rail', () => {
    applyTemplate('sketch', 'short3');
    const {Rail} = DESIGNS.sketch;
    const rail = (frame: number): string => {
      clock.frame = frame;
      return renderToStaticMarkup(React.createElement(Rail, {box: RAIL, title: props.title, watermark: brand.watermark, footer: brand.footer, chapters, state: railAt(chapters, frame, props.durationInFrames, BOARD_TEMPO), accent: '#1E5ED0', seed: 7}));
    };
    const titleX = sketchRailLayout({box: RAIL, title: props.title, watermark: brand.watermark, footer: brand.footer, chapters}).rows[1]!.titleX;
    const fillOf = (html: string): [number, number, number] => {
      const found = html.match(new RegExp(`<text x="${titleX}"[^>]*fill="(#[0-9A-F]{6})">Load Balancing</text>`));
      expect(found, 'the title of chapter 2 on the rail').not.toBeNull();
      const hex = found![1]!;
      return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
    };
    const start = middle.card!.from;
    expect(fillOf(rail(start - 1))).toEqual([0x4b, 0x56, 0x63]);
    let before = fillOf(rail(start - 1));
    const changed = new Set<string>();
    for (let frame = start; frame <= start + BOARD_TEMPO.board!.highlight.rise + 2; frame++) {
      const now = fillOf(rail(frame));
      for (let channel = 0; channel < 3; channel++) expect(Math.abs(now[channel]! - before[channel]!), `frame ${frame}`).toBeLessThanOrEqual(10);
      changed.add(now.join());
      before = now;
    }
    expect(before).toEqual([0x1d, 0x22, 0x28]);
    expect(changed.size).toBeGreaterThan(8);
    // The chapter being taught is marked by its ring and its ink, and its part line under it: no highlighter band
    // competes with the board for the minutes it is taught.
    for (const frame of [0, 400, start + 30, middle.from + 600, last.from + 100]) expect(rail(frame), `frame ${frame}`).not.toContain(theme.highlighter.color);
  });

  it('is drawn by every design, as is the card between chapters', () => {
    for (const id of ['midnight', 'sketch'] as const) {
      applyTemplate(id, 'short3');
      const design = DESIGNS[TEMPLATES[id].design];
      expect(typeof design.Rail, id).toBe('function');
      expect(typeof design.ChapterCard, id).toBe('function');
      for (const frame of [0, middle.card!.from + 20, last.from + 100]) {
        const html = draw(frame, {...props, brand: {...brand, template: id}});
        expect(html, `${id} at ${frame}`).toContain('MCP, the big picture');
        // The channel's one mark, at the rail's foot, and nothing written above the title.
        expect(html.split('agentchains.ai').length - 1, `${id} at ${frame}`).toBe(1);
        expect(html, `${id} at ${frame}`).not.toMatch(/AgentChains|AkhilReddyDanda|Doctor/);
        // A channel with a mark at the top as well has it written there.
        expect(draw(frame, {...props, brand: {...brand, template: id, watermark: 'example.com'}}), `${id} at ${frame}`).toContain('example.com');
      }
    }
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
