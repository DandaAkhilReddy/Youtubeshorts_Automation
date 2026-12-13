/**
 * The header of a video with parts (a 3-minute Short): which frames each part has, what the section line and the
 * progress marks look like at a frame, and where the Sketch header puts them. A video without parts is handed no
 * sections, and its header is laid out and drawn as it always was.
 */
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {LANGUAGES} from '../../src/core/languages';
import {resolveStoryboard} from '../../src/core/resolve';
import {sectionTitle, sectionsOf} from '../../src/core/sections';
import {storyboardSchema, storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {MARK_FILL, SECTION_UNDER_AFTER, SECTION_WRITE, sectionsAt, type HeaderSection} from '../../src/video/chrome/sections';
import {PART_MARK, SketchHeader, sketchHeaderLayout} from '../../src/video/design/sketch/Header';
import {STEADY_TEMPO, TEMPLATES, type Tempo} from '../../src/video/templates';
import {textWidth} from '../../src/video/kit/text';
import {HEADER, accentColor, applyTemplate, tempoOf} from '../../src/video/theme';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => ({...(await importOriginal<typeof import('remotion')>()), useCurrentFrame: () => clock.frame}));

const long = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/every-picture.json', 'utf8')));
const short = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));
const props = resolveStoryboard(long, estimateTiming(long, 'en'), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
const sceneOf = (id: string) => props.scenes.find((scene) => scene.id === id)!;
// A tempo at which a section line is written and wiped, as in every look that names no board motion: the numbers
// the first tempo of the boards had. What the boards do now is in tests/scenes/boardMotion.test.ts.
const TEMPO: Tempo = {draw: 20, travel: 'linear', travelFade: 3, pulse: {rise: 16, hold: 6, fall: 16}, count: 72, change: {leave: 8, empty: 3, enter: 15}};

beforeAll(() => applyTemplate('sketch', 'short3'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));

describe('the sections of a video', () => {
  const sections = sectionsOf(props.scenes, props.parts);

  it('gives each part the video from its first teach scene to the next part, and the last part until the recap', () => {
    expect(sections.map((section) => [section.part, section.number, section.title])).toEqual([
      ['one', 1, 'One server breaks'],
      ['share', 2, 'Share the load'],
      ['health', 3, 'Skip a sick server'],
    ]);
    expect(sections[0]!.from).toBe(sceneOf('one-works').from);
    expect(sections[0]!.to).toBe(sceneOf('share-copies').from);
    expect(sections[1]!.from).toBe(sceneOf('share-copies').from);
    expect(sections[1]!.to).toBe(sceneOf('health-checks').from);
    expect(sections[2]!.to).toBe(sceneOf('recap').from);
  });

  it('does not end a part at the subscribe scene, whether it names the part or not', () => {
    const ask = sceneOf('ask');
    expect(ask.role).toBe('subscribe');
    expect(sections[0]!.from).toBeLessThan(ask.from);
    expect(sections[0]!.to).toBeGreaterThan(ask.from + ask.durationInFrames - 1);
    // Named by no part, and last before the recap: the part before it still has the video until the recap.
    const scenes = [
      {from: 0, durationInFrames: 100, role: 'hook' as const},
      {from: 100, durationInFrames: 100, role: 'teach' as const, part: 'a'},
      {from: 200, durationInFrames: 100, role: 'teach' as const, part: 'b'},
      {from: 300, durationInFrames: 50, role: 'subscribe' as const},
      {from: 350, durationInFrames: 100, role: 'recap' as const},
    ];
    expect(sectionsOf(scenes, [{id: 'a', title: 'First'}, {id: 'b', title: 'Second'}])).toEqual([
      {part: 'a', number: 1, title: 'First', from: 100, to: 200},
      {part: 'b', number: 2, title: 'Second', from: 200, to: 350},
    ]);
  });

  it('has the last part until the end of a video nothing follows it in, and skips a part nothing teaches', () => {
    const scenes = [
      {from: 0, durationInFrames: 100, role: 'teach' as const, part: 'a'},
      {from: 100, durationInFrames: 60, role: 'teach' as const, part: 'c'},
    ];
    expect(sectionsOf(scenes, [{id: 'a', title: 'First'}, {id: 'b', title: 'Second'}, {id: 'c', title: 'Third'}])).toEqual([
      {part: 'a', number: 1, title: 'First', from: 0, to: 100},
      {part: 'c', number: 3, title: 'Third', from: 100, to: 160},
    ]);
  });

  it('is empty for a 59-second Short, which has no parts', () => {
    const plain = resolveStoryboard(short, estimateTiming(short, 'en'), {brand: DEFAULT_BRAND});
    expect(plain.parts).toBeUndefined();
    expect(sectionsOf(plain.scenes, plain.parts)).toEqual([]);
    expect(sectionsOf(plain.scenes, [])).toEqual([]);
  });

  it('writes a section as the number of its part and its title', () => {
    expect(sectionTitle({number: 2, title: 'Share the load'})).toBe('2 · Share the load');
  });
});

describe('the section line at a frame', () => {
  const sections: HeaderSection[] = [
    {title: '1 · First', from: 300, to: 900},
    {title: '2 · Second', from: 900, to: 1500},
  ];
  const {leave, empty} = TEMPO.change;

  it('has the topic on the board from the first frame, wipes it before the first part and writes it back after the last', () => {
    expect(sectionsAt(sections, 0, TEMPO).topic).toEqual({opacity: 1, written: 1, under: 1});
    expect(sectionsAt(sections, 300 - leave, TEMPO).topic.opacity).toBe(1);
    expect(sectionsAt(sections, 300 - leave / 2, TEMPO).topic.opacity).toBeCloseTo(0.5, 5);
    expect(sectionsAt(sections, 300, TEMPO).topic.opacity).toBe(0);
    expect(sectionsAt(sections, 1200, TEMPO).topic.opacity).toBe(0);
    // Back once the last part is done: written in again, from its first letter.
    expect(sectionsAt(sections, 1500 + empty, TEMPO).topic).toMatchObject({opacity: 1, written: 0});
    expect(sectionsAt(sections, 1500 + empty + SECTION_WRITE / 2, TEMPO).topic.written).toBeCloseTo(0.5, 5);
    expect(sectionsAt(sections, 1500 + empty + SECTION_WRITE, TEMPO).topic.written).toBe(1);
  });

  it('writes a section line when its part starts, after the board stood empty, and draws its underline at the draw-on of the tempo', () => {
    const at = (frame: number) => sectionsAt(sections, frame, TEMPO).lines[0]!;
    expect(at(299)).toEqual({opacity: 0, written: 0, under: 0});
    expect(at(300 + empty)).toMatchObject({opacity: 1, written: 0, under: 0});
    expect(at(300 + empty + SECTION_WRITE)).toMatchObject({opacity: 1, written: 1});
    const underFrom = 300 + empty + SECTION_UNDER_AFTER;
    expect(at(underFrom).under).toBe(0);
    // Eased out: more than half of the line is drawn when half of its frames have passed.
    expect(at(underFrom + TEMPO.draw / 2).under).toBeGreaterThan(0.8);
    expect(at(underFrom + TEMPO.draw).under).toBe(1);
    expect(at(600)).toEqual({opacity: 1, written: 1, under: 1});
  });

  it('wipes a section line over the frames a scene leaves in, and never shows two lines at their full strength', () => {
    const at = (frame: number) => sectionsAt(sections, frame, TEMPO);
    expect(at(900 - leave).lines[0]!.opacity).toBe(1);
    expect(at(900 - 1).lines[0]!.opacity).toBeCloseTo(1 / leave, 5);
    expect(at(900).lines[0]!.opacity).toBe(0);
    for (let frame = 0; frame < 1700; frame++) {
      const state = at(frame);
      const strong = [state.topic, ...state.lines].filter((line) => line.opacity * line.written > 0.01);
      expect(strong.length, `frame ${frame}`).toBeLessThanOrEqual(1);
    }
  });

  it('fills the mark of a part when the part is done, and marks the one being taught', () => {
    const at = (frame: number) => sectionsAt(sections, frame, TEMPO).marks;
    expect(at(0)).toEqual([{fill: 0, current: false}, {fill: 0, current: false}]);
    expect(at(600)).toEqual([{fill: 0, current: true}, {fill: 0, current: false}]);
    expect(at(900)[0]).toEqual({fill: 0, current: false});
    expect(at(900)[1]).toEqual({fill: 0, current: true});
    expect(at(900 + MARK_FILL / 2)[0]!.fill).toBeGreaterThan(0.5);
    expect(at(900 + MARK_FILL)[0]!.fill).toBe(1);
    expect(at(1700)).toEqual([{fill: 1, current: false}, {fill: 1, current: false}]);
  });

  it('is a pure function of the frame, at any tempo', () => {
    for (const tempo of [TEMPO, STEADY_TEMPO]) {
      for (const frame of [0, 299, 305, 640, 899, 905, 1499, 1510]) expect(sectionsAt(sections, frame, tempo)).toEqual(sectionsAt(sections, frame, tempo));
    }
    // A steady tempo has no empty moment: the new line starts on the frame its part does.
    expect(sectionsAt(sections, 300 + SECTION_WRITE, STEADY_TEMPO).lines[0]!.written).toBe(1);
  });
});

type Topic = {title: string; kicker: string | null};
const curriculum = JSON.parse(fs.readFileSync('content/curriculum.json', 'utf8')) as {topics: Topic[]};
const MARK = 'AkhilReddyDanda';
/** Part titles as long as the schema lets them be (22 characters), and short ones. */
const PART_TITLES = ['WWWWWWWWWWWWWWWWWWWWWW', 'Why one server breaks', 'Tools', 'Skip a sick server now'];
const sectionsFor = (count: number): HeaderSection[] => PART_TITLES.slice(0, count).map((title, index) => ({title: sectionTitle({number: index + 1, title}), from: 300 * (index + 1), to: 300 * (index + 2)}));
const CASES: Array<{title: string; kicker: string | null; episode: number | null}> = [
  ...curriculum.topics.map((topic, index) => ({title: topic.title, kicker: topic.kicker, episode: index + 1})),
  // A title of a 3-minute Short is at most 28 characters long, and its topic 24.
  {title: 'WWWWWWWWWWWWWWWWWWWWWWWWWWWW', kicker: 'WWWWWWWWWWWWWWWWWWWWWWWW', episode: 1000},
  {title: 'What is MCP?', kicker: null, episode: null},
  {title: 'MCP', kicker: 'Agents', episode: null},
];

describe('the Sketch header of a video with parts', () => {
  it('keeps the marks, the section lines, the language tag and the mark apart and on the board, whatever the titles', () => {
    for (const c of CASES) {
      for (const language of LANGUAGES) {
        for (const count of [2, 3, 4]) {
          const what = `${c.title} / ${c.kicker} / ${language} / ${count} parts`;
          const sections = sectionsFor(count);
          const layout = sketchHeaderLayout({...c, watermark: MARK, language, sections});
          expect(layout.sections).toHaveLength(count);
          expect(layout.marks).toHaveLength(count);
          expect(layout.mark, what).not.toBeNull();
          const markLeft = layout.mark!.right - layout.mark!.width;
          const rightOfLines = layout.tag ? layout.tag.x - 8 : markLeft - 12;

          // The marks: inside the header, in a row, clear of the ring over them and of what is written after them.
          const first = layout.marks[0]!;
          const last = layout.marks[count - 1]!;
          expect(first.cx - first.r, what).toBeGreaterThanOrEqual(0);
          for (let index = 1; index < count; index++) expect(layout.marks[index]!.cx - layout.marks[index - 1]!.cx, what).toBeGreaterThan(PART_MARK);
          if (layout.number) expect(first.cy - first.r, what).toBeGreaterThanOrEqual(layout.number.cy + 42 + 6);
          expect(first.cy + first.r, what).toBeLessThanOrEqual(HEADER.height);

          for (const section of layout.sections) {
            // Written where the topic is, at its size, and no wider than it was measured.
            expect(section.x, what).toBeGreaterThanOrEqual(last.cx + last.r + 10);
            expect(section.width, what).toBeCloseTo(textWidth(section.text, layout.line.size, section.face.metrics), 5);
            expect(section.x + section.width, what).toBeLessThan(rightOfLines);
            // The marker underline: under the words, inside the header, and short of the tag or the mark.
            expect(section.under.from.y, what).toBeGreaterThan(layout.line.baseline);
            expect(Math.max(section.under.from.y, section.under.to.y) + 6, what).toBeLessThanOrEqual(HEADER.height);
            expect(section.under.to.x, what).toBeLessThan(layout.tag ? layout.tag.x : markLeft);
            expect(section.under.from.x, what).toBeGreaterThan(last.cx + last.r);
          }
          if (layout.topic) {
            expect(layout.topic.x, what).toBe(layout.sections[0]!.x);
            expect(layout.topic.x + layout.topic.width, what).toBeLessThan(rightOfLines);
          }
          // Read on a phone: the longest line the schema allows still leaves the section line and the mark their least.
          expect(layout.line.size, what).toBeGreaterThanOrEqual(c.title.startsWith('WWWW') || PART_TITLES.slice(0, count).some((title) => title.startsWith('WWWW')) ? 14 : 24);
          expect(layout.line.baseline, what).toBeLessThanOrEqual(HEADER.height);
          if (layout.tag) expect(layout.tag.y + layout.tag.h + 8, what).toBeLessThanOrEqual(HEADER.height);
        }
      }
    }
  });

  it('fits ordinary part titles at the full size of the topic line', () => {
    const sections = ['One server breaks', 'Share the load', 'Skip a sick server'].map((title, index) => ({title: sectionTitle({number: index + 1, title}), from: 300 * (index + 1), to: 300 * (index + 2)}));
    const layout = sketchHeaderLayout({title: 'Load Balancing', kicker: 'Scaling', episode: 1, watermark: MARK, language: 'en', sections});
    expect(layout.line.size).toBe(34);
    expect(layout.mark!.size).toBe(28);
  });

  it('moves nothing when the part changes: one size, one start, and the tag and the mark after the longest line', () => {
    const sections = sectionsFor(3);
    const layout = sketchHeaderLayout({title: 'Load Balancing', kicker: 'Scaling', episode: 7, watermark: MARK, language: 'hi', sections});
    const widest = Math.max(layout.topic!.width, ...layout.sections.map((section) => section.width));
    expect(new Set(layout.sections.map((section) => section.x)).size).toBe(1);
    expect(layout.tag!.x).toBeGreaterThan(layout.sections[0]!.x + widest);
    // Every section line is as high as the topic it takes turns with.
    expect(layout.sections.every((section) => section.under.from.y > layout.line.baseline)).toBe(true);
  });

  it('puts the marks under the ring of the episode number, and at the start of the line when there is none', () => {
    const sections = sectionsFor(3);
    const numbered = sketchHeaderLayout({title: 'Load Balancing', kicker: 'Scaling', episode: 1, watermark: MARK, language: 'en', sections});
    const middle = (numbered.marks[0]!.cx + numbered.marks[2]!.cx) / 2;
    expect(middle).toBeCloseTo(numbered.number!.cx, 5);
    // The line still starts where the title does: the marks have the room under the ring.
    expect(numbered.sections[0]!.x).toBe(numbered.title.x + 2);

    const bare = sketchHeaderLayout({title: 'Load Balancing', kicker: 'Scaling', episode: null, watermark: MARK, language: 'en', sections});
    expect(bare.number).toBeNull();
    expect(bare.marks[0]!.cx - bare.marks[0]!.r).toBeCloseTo(4, 5);
    expect(bare.sections[0]!.x).toBeGreaterThan(bare.marks[2]!.cx + bare.marks[2]!.r + 10);
  });

  it('lays out a video without parts exactly as before', () => {
    for (const c of CASES) {
      for (const language of LANGUAGES) {
        const plain = sketchHeaderLayout({...c, watermark: MARK, language});
        expect(plain.sections).toEqual([]);
        expect(plain.marks).toEqual([]);
        expect(sketchHeaderLayout({...c, watermark: MARK, language, sections: []})).toEqual(plain);
      }
    }
    // What the header of a 59-second Short has always been given: the topic at the title's start, at its full size.
    const layout = sketchHeaderLayout({title: 'Load Balancing', kicker: 'Scalability', episode: 1, watermark: 'agentchains.ai', language: 'en'});
    expect(layout.topic).toMatchObject({x: layout.title.x + 2, size: 34});
  });
});

describe('the Sketch header as it is drawn', () => {
  const sections = sectionsOf(props.scenes, props.parts).map((section) => ({title: sectionTitle(section), from: section.from, to: section.to}));
  const draw = (frame: number, given: readonly HeaderSection[] | undefined, template: 'sketch' | 'blackboard' = 'sketch'): string => {
    applyTemplate(template, 'short3');
    clock.frame = frame;
    return renderToStaticMarkup(
      React.createElement(SketchHeader, {seriesName: 'x', kicker: props.kicker, title: props.title, episode: 1, accent: accentColor('cyan'), watermark: MARK, language: 'en', totalFrames: props.durationInFrames, ...(given ? {sections: given} : {})}),
    );
  };
  /** The texts of a header, in the order they are drawn. */
  const texts = (html: string): string[] => [...html.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]!);

  it('writes the topic while no part is taught, and the part while one is', () => {
    for (const template of ['sketch', 'blackboard'] as const) {
      expect(texts(draw(0, sections, template))).toEqual(['1', 'Load Balancing', 'Scaling', MARK]);
      const inFirst = sections[0]!.from + 200;
      expect(texts(draw(inFirst, sections, template))).toEqual(['1', 'Load Balancing', '1 · One server breaks', MARK]);
      const inSecond = sections[1]!.from + 200;
      expect(texts(draw(inSecond, sections, template))).toEqual(['1', 'Load Balancing', '2 · Share the load', MARK]);
      expect(texts(draw(sections[2]!.to + 200, sections, template))).toEqual(['1', 'Load Balancing', 'Scaling', MARK]);
    }
  });

  it('draws a ring for each part, fills the ones that are done, and underlines the section line', () => {
    const count = (html: string, pattern: RegExp): number => [...html.matchAll(pattern)].length;
    const rings = /stroke-width="3" stroke-linecap="round"/g;
    const fills = /<circle /g;
    const underline = /stroke-width="4" stroke-linecap="round"/g;
    const start = draw(0, sections);
    expect(count(start, rings)).toBe(3);
    expect(count(start, fills)).toBe(0);
    expect(count(start, underline)).toBe(0);
    const second = draw(sections[1]!.from + 200, sections);
    expect(count(second, rings)).toBe(3);
    expect(count(second, fills)).toBe(1);
    expect(count(second, underline)).toBe(1);
    const end = draw(sections[2]!.to + 200, sections);
    expect(count(end, fills)).toBe(3);
    expect(count(end, underline)).toBe(0);
  });

  it('draws the header of a video without parts as it always did, whatever the frame', () => {
    for (const frame of [0, 700, 3000]) {
      const plain = draw(frame, undefined);
      expect(draw(frame, [])).toBe(plain);
      expect(plain).not.toContain('<circle');
      expect(texts(plain)).toEqual(['1', 'Load Balancing', 'Scaling', MARK]);
    }
  });
});
