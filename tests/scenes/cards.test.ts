/**
 * The cards of the agenda and the recap of a 3-minute Short (src/video/scenes/cards, drawn by `PartCard` of each
 * design): where they go, what is on them at every frame, what the lint says of them, and that the hand-drawn
 * design keeps every stroke and every letter inside the card it is handed, in the white and the dark board alike.
 */
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type RenderProps, type ResolvedAgenda, type ResolvedRecap} from '../../src/core/resolve';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {DESIGNS} from '../../src/video/design';
import {BOIL_FRAMES} from '../../src/video/design/sketch/hand';
import {CARD_OUTLINE, SWEEP, cardSetting} from '../../src/video/design/sketch/PartCard';
import type {PartCardProps} from '../../src/video/design/types';
import {easeInOut, easeOut} from '../../src/video/kit/anim';
import {textWidth} from '../../src/video/kit/text';
import {lintStoryboard} from '../../src/video/lint';
import {CardsScene} from '../../src/video/scenes/cards/CardsScene';
import {CARDS, CARDS_LEAST, layoutCards, secondOf, type CardsLayout} from '../../src/video/scenes/cards/layout';
import {QUIET, RECAP_STAGGER, SECOND_AFTER, SWEEP_FRAMES, TICK_FRAMES, WRITE_AFTER, WRITE_FRAMES, computeCardsState, type CardState} from '../../src/video/scenes/cards/state';
import {samePicture} from '../../src/video/scenes/carry';
import {STEADY_TEMPO, TEMPLATES, type Tempo} from '../../src/video/templates';
import {STAGE, STAGE_WITH_CAPTIONS, TYPE, applyTemplate, tempoOf, type Rect} from '../../src/video/theme';
import {hexColours, inkOf} from './markup';

// The pieces read the frame to boil their strokes; outside a video it is whatever the test says it is.
const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => ({...(await importOriginal<typeof import('remotion')>()), useCurrentFrame: () => clock.frame}));

afterAll(() => applyTemplate(DEFAULT_BRAND.template));
beforeEach(() => {
  clock.frame = 0;
});

const FIXTURE = 'tests/fixtures/shorts3/every-picture.json';
const fixture = (): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(FIXTURE, 'utf8')));
const props: RenderProps = resolveStoryboard(fixture(), estimateTiming(fixture(), 'en'), {brand: DEFAULT_BRAND, episode: 1});
const AGENDA = props.scenes.find((scene) => scene.id === 'agenda')!.visual as ResolvedAgenda;
const RECAP = props.scenes.find((scene) => scene.id === 'recap')!.visual as ResolvedRecap;
const STAGES: Rect[] = [STAGE, STAGE_WITH_CAPTIONS];
// A tempo at which cards are drawn in and written, as they are in every look that names no board motion: the
// numbers the first tempo of the boards had. What the boards do now is in tests/scenes/boardMotion.test.ts.
const BOARD: Tempo = {draw: 20, travel: 'linear', travelFade: 3, pulse: {rise: 16, hold: 6, fall: 16}, count: 72, change: {leave: 8, empty: 3, enter: 15}};

const PARTS = [
  {title: 'One server breaks', tag: 'under load', takeaway: 'A single point of failure'},
  {title: 'Share the load', tag: 'between copies', takeaway: 'Requests spread over copies'},
  {title: 'Skip a sick server', tag: 'health checks', takeaway: 'Sick servers get no traffic'},
  {title: 'Add servers on demand', tag: 'autoscaling', takeaway: 'Scale out before it hurts'},
];
/** An agenda of `count` cards, one drawn every 40 frames from frame 30, and the sweep at `sweep`. */
const agenda = (count: number, sweep = 30 + 40 * count, tags = true): ResolvedAgenda => ({
  type: 'agenda',
  cards: PARTS.slice(0, count).map((part, index) => ({part: `p${index}`, number: index + 1, title: part.title, ...(tags ? {tag: part.tag} : {})})),
  steps: [...PARTS.slice(0, count).map((_, index) => ({frame: 30 + 40 * index, listed: index, do: 'card' as const, card: index})), {frame: sweep, do: 'sweep' as const}],
});
/** A recap of `count` cards, one ticked every 60 frames from frame 50. */
const recap = (count: number): ResolvedRecap => ({
  type: 'recap',
  cards: PARTS.slice(0, count).map((part, index) => ({part: `p${index}`, number: index + 1, title: part.title, takeaway: part.takeaway})),
  steps: [{frame: 0, do: 'cards' as const}, ...PARTS.slice(0, count).map((_, index) => ({frame: 50 + 60 * index, listed: index, do: 'tick' as const, card: index}))],
});

const edges = (box: {cx: number; cy: number; w: number; h: number}): {left: number; right: number; top: number; bottom: number} => ({
  left: box.cx - box.w / 2,
  right: box.cx + box.w / 2,
  top: box.cy - box.h / 2,
  bottom: box.cy + box.h / 2,
});

describe('where the cards go', () => {
  it('stacks 2 to 4 cards down the middle of the stage, alike, a gap apart, none past the stage', () => {
    for (const stage of STAGES) {
      for (const visual of [agenda(2), agenda(3), agenda(4), recap(2), recap(3), recap(4)]) {
        const layout = layoutCards(visual, stage);
        const what = `${visual.type} of ${visual.cards.length} on a stage ${stage.height} high`;
        expect(layout.cards).toHaveLength(visual.cards.length);
        const boxes = layout.cards.map((card) => edges(card.box));
        for (const box of boxes) {
          expect(box.left, what).toBeGreaterThanOrEqual(stage.x);
          expect(box.right, what).toBeLessThanOrEqual(stage.x + stage.width);
          expect(box.top, what).toBeGreaterThanOrEqual(stage.y);
          expect(box.bottom, what).toBeLessThanOrEqual(stage.y + stage.height);
          // Every card is as wide and as tall as every other, and none is taller than it reads well at.
          expect(box.right - box.left).toBeCloseTo(stage.width - 2 * CARDS.marginX, 6);
          expect(box.bottom - box.top).toBeCloseTo(boxes[0]!.bottom - boxes[0]!.top, 6);
          expect(box.bottom - box.top).toBeLessThanOrEqual(CARDS.height);
          expect(box.bottom - box.top, what).toBeGreaterThanOrEqual(0.7 * CARDS.height);
        }
        for (let index = 1; index < boxes.length; index++) expect(boxes[index]!.top - boxes[index - 1]!.bottom, what).toBeCloseTo(CARDS.gap, 6);
        // The stack is in the middle of the stage, top to bottom and side to side.
        expect(boxes[0]!.top - stage.y, what).toBeCloseTo(stage.y + stage.height - boxes[boxes.length - 1]!.bottom, 6);
        expect(layout.cards[0]!.box.cx).toBeCloseTo(stage.x + stage.width / 2, 6);
      }
    }
  });

  it('puts the number in a ring at the left, the title and the second line after it, and on a recap the tick at the right, all inside the card', () => {
    for (const stage of STAGES) {
      for (const visual of [agenda(2), agenda(4), recap(2), recap(4), AGENDA, RECAP]) {
        const layout = layoutCards(visual, stage);
        layout.cards.forEach((card, index) => {
          const box = edges(card.box);
          const ring = edges(card.ring);
          expect(card.number).toBe(String(visual.cards[index]!.number));
          expect(ring.left).toBeCloseTo(box.left + CARDS.pad, 6);
          expect(ring.top).toBeGreaterThan(box.top);
          expect(ring.bottom).toBeLessThan(box.bottom);
          expect(card.ring.cy).toBeCloseTo(card.box.cy, 6);
          expect(card.ring.w).toBe(card.ring.h);
          // The text starts a gap after the ring and ends before the card's padding, or before the tick.
          expect(card.title.x).toBeCloseTo(ring.right + CARDS.ringGap, 6);
          const textEnd = card.tick ? edges(card.tick).left - CARDS.tickGap : box.right - CARDS.pad;
          expect(card.title.x + layout.room).toBeCloseTo(textEnd, 6);
          for (const line of [card.title, ...(card.second ? [card.second] : [])]) {
            expect(line.x).toBe(card.title.x);
            expect(line.x + line.width).toBeLessThanOrEqual(textEnd + 0.01);
          }
          if (visual.type === 'recap') {
            const tick = edges(card.tick!);
            expect(tick.right).toBeCloseTo(box.right - CARDS.pad, 6);
            expect(tick.top).toBeGreaterThan(box.top);
            expect(tick.bottom).toBeLessThan(box.bottom);
            expect(card.tick!.cy).toBeCloseTo(card.box.cy, 6);
          } else {
            expect(card.tick).toBeNull();
          }
        });
      }
    }
  });

  it('sets every title at one size and every second line at another, each measured with the font tables', () => {
    for (const stage of STAGES) {
      for (const visual of [agenda(3), agenda(4), recap(3), recap(4), AGENDA, RECAP]) {
        const layout = layoutCards(visual, stage);
        const height = layout.cards[0]!.box.h;
        expect(layout.titleSize).toBeLessThanOrEqual(CARDS.title);
        expect(layout.secondSize).toBeLessThanOrEqual(CARDS.second);
        expect(layout.titleSize).toBeGreaterThan(layout.secondSize);
        layout.cards.forEach((card, index) => {
          expect(card.title.text).toBe(visual.cards[index]!.title);
          expect(card.title.width).toBeCloseTo(textWidth(card.title.text, layout.titleSize), 6);
          expect(card.second!.text).toBe(secondOf(visual.cards[index]!));
          expect(card.second!.width).toBeCloseTo(textWidth(card.second!.text, layout.secondSize), 6);
          // The title is above the middle and the second line under it, and their letters keep clear of each other
          // and of the card's edges: a line of letters reaches about 0.6 em above its middle and as far below.
          expect(card.title.cy).toBeLessThan(card.box.cy);
          expect(card.second!.cy).toBeGreaterThan(card.box.cy);
          expect(card.title.cy + 0.6 * layout.titleSize).toBeLessThan(card.second!.cy - 0.6 * layout.secondSize);
          expect(card.title.cy - 0.6 * layout.titleSize).toBeGreaterThan(card.box.cy - height / 2);
          expect(card.second!.cy + 0.6 * layout.secondSize).toBeLessThan(card.box.cy + height / 2);
        });
      }
    }
    // The titles of the fixture are written as large as a card allows, and what is under them as large as a note.
    const real = layoutCards(AGENDA, STAGE);
    expect(real.titleSize).toBe(CARDS.title);
    expect(real.secondSize).toBe(CARDS.second);
    expect(layoutCards(RECAP, STAGE).secondSize).toBeGreaterThanOrEqual(TYPE.small);
  });

  it('puts the title in the middle of a card that has no second line', () => {
    const layout = layoutCards(agenda(3, 200, false), STAGE);
    for (const card of layout.cards) {
      expect(card.second).toBeNull();
      expect(card.title.cy).toBeCloseTo(card.box.cy, 6);
    }
    expect(secondOf({part: 'a', number: 1, title: 'A'})).toBeNull();
    expect(secondOf({part: 'a', number: 1, title: 'A', tag: 'tagged'})).toBe('tagged');
    expect(secondOf({part: 'a', number: 1, title: 'A', takeaway: 'kept'})).toBe('kept');
  });

  it('makes every title smaller for one long title, so that it still fits its card', () => {
    const wide = agenda(3);
    wide.cards[1]!.title = 'W'.repeat(22);
    const layout = layoutCards(wide, STAGE);
    expect(layout.titleSize).toBeLessThan(CARDS.title);
    for (const card of layout.cards) expect(card.title.width).toBeLessThanOrEqual(layout.room + 0.01);
    expect(textWidth('W'.repeat(22), layout.titleSize)).toBeLessThanOrEqual(layout.room + 0.01);
    // A recap has the tick to make room for: the same titles are set a little smaller there.
    const ticked = recap(3);
    ticked.cards[1]!.title = 'W'.repeat(22);
    expect(layoutCards(ticked, STAGE).room).toBeLessThan(layout.room);
    expect(layoutCards(ticked, STAGE).titleSize).toBeLessThan(layout.titleSize);
  });
});

describe('what the cards of an agenda show at a frame', () => {
  const visual = agenda(3, 170);
  const at = (frame: number, tempo: Tempo = BOARD): CardState[] => computeCardsState(visual, frame, {tempo});

  it('starts empty, and draws each card in on its step: its outline, then its number and title, then its tag', () => {
    expect(at(0).every((card) => card.draw === 0 && card.write === 0 && card.second === 0 && card.sweep === 0)).toBe(true);
    for (const [index, start] of [30, 70, 110].entries()) {
      // Nothing of a card before its step, and nothing of the next card while this one is drawn.
      expect(at(start)[index]).toMatchObject({draw: 0, write: 0, second: 0, sweep: 0, tick: 0, strength: 1});
      expect(at(start + 10)[index]!.draw).toBeCloseTo(easeOut(0.5), 10);
      expect(at(start + BOARD.draw)[index]!.draw).toBe(1);
      expect(at(start + WRITE_AFTER)[index]!.write).toBe(0);
      expect(at(start + WRITE_AFTER + WRITE_FRAMES / 2)[index]!.write).toBeCloseTo(0.5, 10);
      expect(at(start + WRITE_AFTER + WRITE_FRAMES)[index]!.write).toBe(1);
      // The tag follows its title.
      expect(at(start + WRITE_AFTER + SECOND_AFTER)[index]!.second).toBe(0);
      expect(at(start + WRITE_AFTER + SECOND_AFTER + WRITE_FRAMES)[index]!.second).toBe(1);
      if (index < 2) expect(at(start + 39)[index + 1]).toMatchObject({draw: 0, write: 0, second: 0});
    }
    // Once drawn, a card stays: nothing of it goes back.
    for (let frame = 1; frame < 260; frame++) {
      at(frame).forEach((card, index) => {
        const before = at(frame - 1)[index]!;
        for (const key of ['draw', 'write', 'second', 'sweep'] as const) expect(card[key], `card ${index} ${key} at ${frame}`).toBeGreaterThanOrEqual(before[key]);
      });
    }
  });

  it('draws the outline over the frames its tempo gives a line: 20 on the board, 14 at the steady tempo', () => {
    expect(at(30 + 14, STEADY_TEMPO)[0]!.draw).toBe(1);
    expect(at(30 + 14)[0]!.draw).toBeLessThan(1);
    expect(at(30 + 20)[0]!.draw).toBe(1);
    // With no tempo given it is the steady one.
    for (let frame = 0; frame < 200; frame += 7) expect(computeCardsState(visual, frame)).toEqual(computeCardsState(visual, frame, {tempo: STEADY_TEMPO}));
  });

  it('writes a tag with a cue of its own on that cue, and never before the title it is under', () => {
    const later: ResolvedAgenda = {...visual, steps: [...visual.steps, {frame: 150, listed: 3, do: 'tag', card: 2}]};
    const tag = (frame: number): number => computeCardsState(later, frame, {tempo: BOARD})[2]!.second;
    // Without the cue it would be whole 20 frames after its card started, at 130.
    expect(at(130)[2]!.second).toBe(1);
    expect(tag(130)).toBe(0);
    expect(tag(150)).toBe(0);
    expect(tag(150 + WRITE_FRAMES / 2)).toBeCloseTo(0.5, 10);
    expect(tag(150 + WRITE_FRAMES)).toBe(1);
    // The other cards are as they were.
    expect(computeCardsState(later, 140, {tempo: BOARD}).slice(0, 2)).toEqual(at(140).slice(0, 2));
    // A cue that comes before the card's own waits for the title.
    const early: ResolvedAgenda = {...visual, steps: [{frame: 100, listed: 3, do: 'tag', card: 2}, ...visual.steps]};
    for (let frame = 90; frame < 140; frame++) expect(computeCardsState(early, frame, {tempo: BOARD})[2]).toEqual(at(frame)[2]);
  });

  it('pulls the highlighter over the titles one after the other, about half a second each, once the list is there', () => {
    expect(SWEEP_FRAMES).toBe(14);
    for (const [index, start] of [170, 184, 198].entries()) {
      expect(at(start)[index]!.sweep).toBe(0);
      expect(at(start + SWEEP_FRAMES / 2)[index]!.sweep).toBeCloseTo(easeInOut(0.5), 10);
      expect(at(start + SWEEP_FRAMES)[index]!.sweep).toBe(1);
    }
    // The next card's starts as this one's ends, so all three are marked 42 frames after the sweep starts.
    expect(at(170 + 3 * SWEEP_FRAMES).map((card) => card.sweep)).toEqual([1, 1, 1]);
    // The highlighter only goes over a title that is written: cued too early, it waits for each title.
    const early = agenda(3, 0);
    const swept = (frame: number): number[] => computeCardsState(early, frame, {tempo: BOARD}).map((card) => card.sweep);
    expect(swept(30 + WRITE_AFTER + WRITE_FRAMES)).toEqual([0, 0, 0]);
    expect(swept(30 + WRITE_AFTER + WRITE_FRAMES + SWEEP_FRAMES)[0]).toBe(1);
    expect(swept(110 + WRITE_AFTER + WRITE_FRAMES + 2 * SWEEP_FRAMES)[2]).toBe(0);
    for (let frame = 0; frame < 200; frame++) {
      computeCardsState(early, frame, {tempo: BOARD}).forEach((card) => {
        if (card.sweep > 0) expect(card.write).toBe(1);
      });
    }
  });

  it('shows nothing of a card no step draws, and is a pure function of its frame', () => {
    const missing: ResolvedAgenda = {...visual, steps: visual.steps.filter((step) => !(step.do === 'card' && step.card === 1))};
    for (const frame of [0, 100, 400]) expect(computeCardsState(missing, frame, {tempo: BOARD})[1]).toEqual({draw: 0, write: 0, second: 0, sweep: 0, tick: 0, strength: 1});
    for (const frame of [0, 33, 95, 180, 500]) expect(at(frame)).toEqual(at(frame));
    expect(at(500)).toEqual(visual.cards.map(() => ({draw: 1, write: 1, second: 1, sweep: 1, tick: 0, strength: 1})));
  });

  it('draws the cards of the fixture in on their cues, between one and three seconds apart, and sweeps them before the scene ends', () => {
    const scene = props.scenes.find((entry) => entry.id === 'agenda')!;
    const drawn = AGENDA.steps.filter((step) => step.do === 'card').map((step) => step.frame);
    for (let index = 1; index < drawn.length; index++) {
      expect(drawn[index]! - drawn[index - 1]!).toBeGreaterThanOrEqual(30);
      expect(drawn[index]! - drawn[index - 1]!).toBeLessThanOrEqual(90);
    }
    const end = computeCardsState(AGENDA, scene.durationInFrames - 9, {tempo: BOARD});
    expect(end).toEqual(AGENDA.cards.map(() => ({draw: 1, write: 1, second: 1, sweep: 1, tick: 0, strength: 1})));
  });
});

describe('what the cards of a recap show at a frame', () => {
  const visual = recap(3);
  const at = (frame: number, lead = 0): CardState[] => computeCardsState(visual, frame, {tempo: BOARD, entranceLead: lead});

  it('draws every card in as the scene starts, one a few frames after the other, quiet until it is talked about', () => {
    for (const index of [0, 1, 2]) {
      const opens = index * RECAP_STAGGER;
      expect(at(opens)[index]).toMatchObject({draw: 0, write: 0, second: 0, tick: 0, sweep: 0, strength: QUIET});
      expect(at(opens + BOARD.draw)[index]!.draw).toBe(1);
      expect(at(opens + WRITE_AFTER + WRITE_FRAMES)[index]!.write).toBe(1);
    }
    // All three are there, titles written, within a second and a half, before the first tick.
    expect(at(45).map((card) => [card.draw, card.write, card.second, card.tick, card.strength])).toEqual([
      [1, 1, 0, 0, QUIET],
      [1, 1, 0, 0, QUIET],
      [1, 1, 0, 0, QUIET],
    ]);
    // A first scene starts its opening early, so its first frame is not empty.
    expect(at(0, 27)[0]).toMatchObject({draw: 1, write: 1});
    expect(at(0, 27)[2]!.draw).toBeGreaterThan(0.9);
  });

  it('ticks each card on its step, writes what to remember a moment after, and brings the card to full strength', () => {
    for (const [index, start] of [50, 110, 170].entries()) {
      expect(at(start)[index]).toMatchObject({tick: 0, second: 0, strength: QUIET});
      expect(at(start + TICK_FRAMES / 2)[index]!.tick).toBeCloseTo(0.5, 10);
      expect(at(start + TICK_FRAMES)[index]!.tick).toBe(1);
      expect(at(start + SECOND_AFTER)[index]!.second).toBe(0);
      expect(at(start + SECOND_AFTER + WRITE_FRAMES)[index]!.second).toBe(1);
      expect(at(start + WRITE_FRAMES)[index]!.strength).toBe(1);
      expect(at(start + WRITE_FRAMES / 2)[index]!.strength).toBeCloseTo(QUIET + (1 - QUIET) / 2, 10);
      // The cards not yet talked about stay quiet, and those already ticked stay as they are.
      if (index < 2) expect(at(start + 30)[index + 1]).toMatchObject({tick: 0, second: 0, strength: QUIET});
      if (index > 0) expect(at(start + 30)[index - 1]).toMatchObject({tick: 1, second: 1, strength: 1});
    }
    expect(at(600)).toEqual(visual.cards.map(() => ({draw: 1, write: 1, second: 1, sweep: 0, tick: 1, strength: 1})));
    expect(QUIET).toBeGreaterThan(0.4);
    expect(QUIET).toBeLessThan(0.75);
  });

  it('writes what to remember on a cue of its own when it has one, before its tick or after it, and wakes the card on whichever comes first', () => {
    const said: ResolvedRecap = {...visual, steps: [...visual.steps, {frame: 90, listed: 4, do: 'takeaway', card: 1}, {frame: 215, listed: 5, do: 'takeaway', card: 2}]};
    const card = (index: number, frame: number): CardState => computeCardsState(said, frame, {tempo: BOARD})[index]!;
    // Card 2: the takeaway is said at 90, and the tick closes the sentence at 110.
    expect(card(1, 90)).toMatchObject({second: 0, tick: 0, strength: QUIET});
    expect(card(1, 90 + WRITE_FRAMES)).toMatchObject({second: 1, tick: 0, strength: 1});
    expect(card(1, 110 + TICK_FRAMES)).toMatchObject({second: 1, tick: 1});
    // Card 3: ticked at 170, and what to remember only at 215.
    expect(card(2, 170 + TICK_FRAMES)).toMatchObject({tick: 1, second: 0, strength: 1});
    expect(card(2, 214)).toMatchObject({tick: 1, second: 0});
    expect(card(2, 215 + WRITE_FRAMES)).toMatchObject({tick: 1, second: 1});
    // Card 1 has no cue of its own: as before.
    for (let frame = 0; frame < 260; frame += 5) expect(card(0, frame)).toEqual(at(frame)[0]);
  });

  it('never sweeps a recap, shows nothing of a tick no step draws, and is a pure function of its frame', () => {
    for (let frame = 0; frame < 300; frame += 9) {
      expect(at(frame).every((card) => card.sweep === 0)).toBe(true);
      expect(at(frame)).toEqual(at(frame));
    }
    const unticked: ResolvedRecap = {...visual, steps: visual.steps.filter((step) => !(step.do === 'tick' && step.card === 2))};
    expect(computeCardsState(unticked, 500, {tempo: BOARD})[2]).toEqual({draw: 1, write: 1, second: 0, sweep: 0, tick: 0, strength: QUIET});
  });

  it('is never carried on from the scene before or into the next one: a list of cards is watched from its start', () => {
    for (const stage of STAGES) {
      expect(samePicture(visual, visual, stage)).toBe(false);
      expect(samePicture(agenda(3), agenda(3), stage)).toBe(false);
      expect(samePicture(agenda(3), recap(3), stage)).toBe(false);
    }
  });
});

describe('what the lint says of the cards', () => {
  const issuesOf = (change: (board: StoryboardV2) => void, stage: Rect = STAGE): Array<{level: string; path: string; message: string}> => {
    const board = fixture();
    change(board);
    return lintStoryboard(board, {stage, tempo: BOARD}).filter((issue) => /^scenes\[(1|10)\]\.visual\.cards/.test(issue.path));
  };

  it('says nothing of the fixture, on the stage and on the shorter one of burned-in captions', () => {
    for (const stage of STAGES) expect(lintStoryboard(fixture(), {stage, tempo: BOARD})).toEqual([]);
  });

  it('warns when one long title makes every title small, and says how long it may be', () => {
    const issues = issuesOf((board) => {
      board.parts[1]!.title = 'W'.repeat(22);
    });
    // The recap keeps room for its ticks, so the same title is smaller there; on the agenda it still reads.
    expect(issues.map((issue) => [issue.level, issue.path])).toEqual([['warning', 'scenes[10].visual.cards']]);
    expect(layoutCards({...AGENDA, cards: AGENDA.cards.map((card, index) => (index === 1 ? {...card, title: 'W'.repeat(22)} : card))}, STAGE).titleSize).toBeGreaterThanOrEqual(CARDS_LEAST.title);
    expect(issues[0]!.message).toMatch(/^the titles of the parts are written at \d+ px on these cards, because "W{22}" has so little room\. Shorten that part's title to about \d+ characters\.$/);
    const size = Number(/at (\d+) px/.exec(issues[0]!.message)![1]);
    expect(size).toBeLessThan(CARDS_LEAST.title);
    // A title of ordinary letters as long as a title may be is fine.
    expect(
      issuesOf((board) => {
        board.parts[1]!.title = 'Share the load equally';
      }),
    ).toEqual([]);
  });

  it('warns when what is written under a title has too little room to be read', () => {
    const takeaway = issuesOf((board) => {
      (board.scenes[10]!.visual as {cards: Array<{takeaway: string}>}).cards[2]!.takeaway = 'W'.repeat(30);
    });
    expect(takeaway.map((issue) => [issue.level, issue.path])).toEqual([['warning', 'scenes[10].visual.cards[2]']]);
    expect(takeaway[0]!.message).toMatch(/^what to remember on these cards is written at \d+ px, because "W{30}" has so little room\. Shorten it to about \d+ characters\.$/);
    const tag = issuesOf((board) => {
      (board.scenes[1]!.visual as {cards: Array<{tag?: string}>}).cards[0]!.tag = 'W'.repeat(20);
    });
    // 20 of the widest letter still fit an agenda card at a size that reads: nothing to say.
    expect(tag).toEqual([]);
    expect(layoutCards({...AGENDA, cards: AGENDA.cards.map((card, index) => (index === 0 ? {...card, tag: 'W'.repeat(20)} : card))}, STAGE).secondSize).toBeGreaterThanOrEqual(CARDS_LEAST.second);
  });

  it('fits four cards on the stage a video with burned-in captions draws on', () => {
    const layout = layoutCards(agenda(4), STAGE_WITH_CAPTIONS);
    expect(layout.cards[0]!.box.h).toBeGreaterThanOrEqual(0.7 * CARDS.height);
    expect(layout.titleSize).toBeGreaterThanOrEqual(CARDS_LEAST.title);
    expect(layout.secondSize).toBeGreaterThanOrEqual(CARDS_LEAST.second);
  });
});

describe('a card as the designs draw it', () => {
  const cardProps = (layout: CardsLayout, index: number, state: Partial<CardState> = {}): PartCardProps => {
    const card = layout.cards[index]!;
    const full: CardState = {draw: 1, write: 1, second: 1, sweep: 0, tick: 0, strength: 1, ...state};
    return {
      box: card.box,
      ring: card.ring,
      tick: card.tick,
      number: card.number,
      title: {...card.title, size: layout.titleSize},
      second: card.second ? {...card.second, size: layout.secondSize} : null,
      alike: {titles: layout.cards.map((entry) => entry.title.text), seconds: layout.cards.flatMap((entry) => (entry.second ? [entry.second.text] : []))},
      draw: full.draw,
      write: full.write,
      secondShown: full.second,
      sweep: full.sweep,
      ticked: full.tick,
      strength: full.strength,
      accent: '#1e5ed0',
      seed: 7 + index,
    };
  };
  const draw = (design: 'sketch' | 'classic', cardOf: PartCardProps): string => renderToStaticMarkup(React.createElement(DESIGNS[design].PartCard, cardOf));
  const LOOKS = ['sketch', 'blackboard'] as const;
  /** The states a card goes through: half drawn, written, swept, ticked, quiet. */
  const STATES: Array<Partial<CardState>> = [
    {draw: 0.4, write: 0, second: 0},
    {draw: 1, write: 0.5, second: 0},
    {draw: 1, write: 1, second: 0.5},
    {sweep: 0.5},
    {sweep: 1},
    {tick: 0.5, strength: 0.8},
    {tick: 1},
    {strength: QUIET, second: 0},
  ];

  it('is drawn by the hand-drawn design in a layer that is exactly its box, and not at all before its outline starts', () => {
    for (const id of LOOKS) {
      applyTemplate(id, 'short3');
      for (const visual of [AGENDA, RECAP]) {
        const layout = layoutCards(visual, STAGE);
        layout.cards.forEach((card, index) => {
          expect(draw('sketch', cardProps(layout, index, {draw: 0})), `${id} ${visual.type} ${index}`).toBe('');
          const html = draw('sketch', cardProps(layout, index));
          const root = /^<svg width="([\d.]+)" height="([\d.]+)" viewBox="0 0 ([\d.]+) ([\d.]+)" style="([^"]*)"/.exec(html);
          expect(root, `${id} ${visual.type} ${index}`).not.toBeNull();
          expect([Number(root![1]), Number(root![2]), Number(root![3]), Number(root![4])]).toEqual([card.box.w, card.box.h, card.box.w, card.box.h]);
          expect(root![5]).toContain('position:absolute');
          expect(root![5]).toContain(`left:${card.box.cx - card.box.w / 2}px`);
          expect(root![5]).toContain(`top:${card.box.cy - card.box.h / 2}px`);
        });
      }
    }
  });

  it('keeps every stroke, the highlighter and the tick inside the card, in every state, on both boards and both stages', () => {
    let checked = 0;
    for (const id of LOOKS) {
      applyTemplate(id, 'short3');
      for (const stage of STAGES) {
        for (const visual of [AGENDA, RECAP, agenda(4), recap(4)]) {
          const layout = layoutCards(visual, stage);
          layout.cards.forEach((card, index) => {
            const box = edges(card.box);
            for (const state of STATES) {
              for (const frame of [0, BOIL_FRAMES, 2 * BOIL_FRAMES]) {
                clock.frame = frame;
                const html = draw('sketch', cardProps(layout, index, state));
                for (const ink of inkOf(html)) {
                  const where = `${id} ${visual.type} card ${index} ${JSON.stringify(state)} at ${frame}: ${ink.what}`;
                  expect(ink.x0, where).toBeGreaterThanOrEqual(box.left - 0.01);
                  expect(ink.x1, where).toBeLessThanOrEqual(box.right + 0.01);
                  expect(ink.y0, where).toBeGreaterThanOrEqual(box.top - 0.01);
                  expect(ink.y1, where).toBeLessThanOrEqual(box.bottom + 0.01);
                  checked++;
                }
              }
            }
          });
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('draws the outline without cutting it: the whole of the marker line is inside the card before anything clips it', () => {
    applyTemplate('sketch', 'short3');
    const layout = layoutCards(AGENDA, STAGE);
    const html = draw('sketch', cardProps(layout, 0));
    const outline = new RegExp(`<path d="([^"]*)" fill="none" stroke="[^"]*" stroke-width="${CARD_OUTLINE.width}"`).exec(html);
    expect(outline).not.toBeNull();
    const points = (outline![1]!.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    const xs = points.filter((_, index) => index % 2 === 0);
    const ys = points.filter((_, index) => index % 2 === 1);
    const half = CARD_OUTLINE.width / 2;
    expect(Math.min(...xs) - half).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs) + half).toBeLessThanOrEqual(layout.cards[0]!.box.w);
    expect(Math.min(...ys) - half).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys) + half).toBeLessThanOrEqual(layout.cards[0]!.box.h);
    // And it goes round the card: it reaches all four sides.
    expect(Math.min(...xs)).toBeLessThan(12);
    expect(Math.max(...xs)).toBeGreaterThan(layout.cards[0]!.box.w - 12);
    expect(Math.min(...ys)).toBeLessThan(12);
    expect(Math.max(...ys)).toBeGreaterThan(layout.cards[0]!.box.h - 12);
  });

  it('writes the number, the title and the second line by hand, never wider than the layout measured them, alike on every card', () => {
    for (const id of LOOKS) {
      applyTemplate(id, 'short3');
      for (const stage of STAGES) {
        for (const visual of [AGENDA, RECAP, agenda(4), recap(4)]) {
          const layout = layoutCards(visual, stage);
          const titles = layout.cards.map((card) => card.title.text);
          const seconds = layout.cards.map((card) => card.second!.text);
          const titleSets = layout.cards.map((card) => cardSetting({...card.title, size: layout.titleSize}, titles));
          const secondSets = layout.cards.map((card) => cardSetting({...card.second!, size: layout.secondSize}, seconds));
          layout.cards.forEach((card, index) => {
            const title = titleSets[index]!;
            const second = secondSets[index]!;
            expect(title.hand, `${id}: ${card.title.text}`).toBe(true);
            expect(second.hand, `${id}: ${card.second!.text}`).toBe(true);
            expect(textWidth(card.title.text, title.size, title.metrics)).toBeLessThanOrEqual(card.title.width + 0.01);
            expect(textWidth(card.second!.text, second.size, second.metrics)).toBeLessThanOrEqual(card.second!.width + 0.01);
            expect(title.size).toBeLessThanOrEqual(layout.titleSize);
            expect(second.size).toBeLessThanOrEqual(layout.secondSize);
            // One size for every title of the stack, and one for every second line.
            expect(title.size).toBe(titleSets[0]!.size);
            expect(second.size).toBe(secondSets[0]!.size);
            expect(second.size).toBeGreaterThanOrEqual(TYPE.small);
            const html = draw('sketch', cardProps(layout, index));
            const texts = inkOf(html).filter((ink) => ink.what === 'text');
            expect(texts.map((ink) => ink.text)).toEqual([card.number, card.title.text, card.second!.text]);
            expect(html).toContain(`font-size="${title.size}"`);
            expect(html).toContain(title.family.replace(/"/g, '&quot;'));
          });
        }
      }
    }
  });

  it('shows the title only as far as it is written, the tag only once it is, and the tick only on a recap card that is ticked', () => {
    applyTemplate('sketch', 'short3');
    const layout = layoutCards(RECAP, STAGE);
    const texts = (state: Partial<CardState>): Array<string | undefined> => inkOf(draw('sketch', cardProps(layout, 0, state))).filter((ink) => ink.what === 'text').map((ink) => ink.text);
    expect(texts({write: 0, second: 0})).toEqual([]);
    expect(texts({write: 0.5, second: 0})).toEqual(['1', 'One server breaks']);
    expect(texts({write: 1, second: 0.5})).toEqual(['1', 'One server breaks', 'A single point of failure']);
    // A line being written is uncovered from its first letter: its window is as wide as the share written.
    const windowOf = (html: string, text: string): number => Number(new RegExp(`<svg x="[^"]*" y="[^"]*" width="([\\d.]+)" height="[^"]*" overflow="hidden"><text[^>]*>${text}`).exec(html)![1]);
    const half = windowOf(draw('sketch', cardProps(layout, 0, {write: 0.5})), 'One server breaks');
    const whole = windowOf(draw('sketch', cardProps(layout, 0, {write: 1})), 'One server breaks');
    expect(half).toBeGreaterThan(0.3 * whole);
    expect(half).toBeLessThan(0.6 * whole);
    // The tick is drawn in the look's green, in its square at the right of the card.
    const ticked = draw('sketch', cardProps(layout, 0, {tick: 1}));
    const unticked = draw('sketch', cardProps(layout, 0, {tick: 0}));
    expect(ticked).toContain(TEMPLATES.sketch.colors.green);
    expect(unticked).not.toContain(TEMPLATES.sketch.colors.green);
    const tick = edges(layout.cards[0]!.tick!);
    const green = inkOf(ticked).filter((ink) => ink.stroke === TEMPLATES.sketch.colors.green);
    expect(green.length).toBeGreaterThanOrEqual(3);
    for (const ink of green) {
      expect(ink.x0).toBeGreaterThanOrEqual(tick.left - 0.01);
      expect(ink.x1).toBeLessThanOrEqual(tick.right + 0.01);
      expect(ink.y0).toBeGreaterThanOrEqual(tick.top - 0.01);
      expect(ink.y1).toBeLessThanOrEqual(tick.bottom + 0.01);
    }
    // An agenda card has no tick, whatever it is told.
    const agendaLayout = layoutCards(AGENDA, STAGE);
    expect(draw('sketch', cardProps(agendaLayout, 0, {tick: 1}))).not.toContain(TEMPLATES.sketch.colors.green);
  });

  it('pulls the look\'s highlighter across the title of an agenda card, under the writing, as far as the sweep has come', () => {
    for (const id of LOOKS) {
      applyTemplate(id, 'short3');
      const look = TEMPLATES[id];
      const layout = layoutCards(AGENDA, STAGE);
      layout.cards.forEach((card, index) => {
        expect(draw('sketch', cardProps(layout, index, {sweep: 0}))).not.toContain(look.highlighter.color);
        const widths = [0.25, 0.5, 1].map((sweep) => {
          const html = draw('sketch', cardProps(layout, index, {sweep}));
          const band = inkOf(html).filter((ink) => ink.fill === look.highlighter.color);
          expect(band, `${id} card ${index} at ${sweep}`).toHaveLength(1);
          // Under the title: the highlighter comes before the title in the markup, and the title is inside its band.
          expect(html.indexOf(look.highlighter.color)).toBeLessThan(html.indexOf(`>${card.title.text}<`));
          expect(band[0]!.y0).toBeLessThan(card.title.cy);
          expect(band[0]!.y1).toBeGreaterThan(card.title.cy);
          expect(html).toContain(`opacity="${look.highlighter.strength}"`);
          return band[0]!.x1 - band[0]!.x0;
        });
        expect(widths[0]!).toBeLessThan(widths[1]!);
        expect(widths[1]!).toBeLessThan(widths[2]!);
        // Whole, it covers the title from a little before its first letter to a little after its last.
        const set = cardSetting({...card.title, size: layout.titleSize}, layout.cards.map((entry) => entry.title.text));
        expect(widths[2]!).toBeGreaterThan(textWidth(card.title.text, set.size, set.metrics));
        expect(widths[2]!).toBeLessThanOrEqual(textWidth(card.title.text, set.size, set.metrics) + 2 * SWEEP.reach + 0.01);
      });
    }
  });

  it('takes every colour from the look and the colour the video leads with, and draws a quiet card fainter as a whole', () => {
    for (const id of LOOKS) {
      applyTemplate(id, 'short3');
      const look = TEMPLATES[id];
      const allowed = new Set([...Object.values(look.colors), look.bg, look.text, look.textDim, look.onColor, look.chip, look.neutral, look.panel, look.highlighter.color, '#1e5ed0'].map((colour) => colour.toLowerCase()));
      for (const visual of [AGENDA, RECAP]) {
        const layout = layoutCards(visual, STAGE);
        for (const state of STATES) {
          const html = draw('sketch', cardProps(layout, 1, state));
          for (const hex of hexColours(html)) expect(allowed.has(hex), `${id} ${visual.type}: ${hex}`).toBe(true);
          // The number and its ring are in the colour the video leads with; the title in the board's ink.
          if ((state.write ?? 1) > 0) expect(html).toContain('stroke="#1e5ed0"');
          expect(html).toContain(`stroke="${look.line}"`);
        }
        expect(draw('sketch', cardProps(layout, 1, {strength: QUIET}))).toContain(`opacity:${QUIET}`);
        expect(draw('sketch', cardProps(layout, 1, {strength: 1}))).toContain('opacity:1');
      }
    }
  });

  it('is drawn by the first design too: a panel that is exactly the card, with the same words', () => {
    applyTemplate('midnight', 'short3');
    for (const visual of [AGENDA, RECAP]) {
      const layout = layoutCards(visual, STAGE);
      layout.cards.forEach((card, index) => {
        expect(draw('classic', cardProps(layout, index, {draw: 0}))).toBe('');
        const html = draw('classic', cardProps(layout, index, {tick: 1}));
        const root = /^<div style="([^"]*)"/.exec(html)![1]!;
        expect(root).toContain(`left:${card.box.cx - card.box.w / 2}px`);
        expect(root).toContain(`top:${card.box.cy - card.box.h / 2}px`);
        expect(root).toContain(`width:${card.box.w}px`);
        expect(root).toContain(`height:${card.box.h}px`);
        expect(root).toContain('box-sizing:border-box');
        for (const text of [card.number, card.title.text, card.second!.text]) expect(html).toContain(`>${text}<`);
        expect(html).toContain(`font-size:${layout.titleSize}px`);
        expect(html).toContain(`font-size:${layout.secondSize}px`);
      });
    }
  });

  it('is drawn by the scene where the layout puts it, with what the state says, in the design of the look in use', () => {
    for (const id of ['sketch', 'blackboard', 'midnight'] as const) {
      applyTemplate(id, 'short3');
      const scene = (visual: ResolvedAgenda | ResolvedRecap, frame: number): string => {
        clock.frame = frame;
        return renderToStaticMarkup(React.createElement(CardsScene, {visual, stage: STAGE, accent: '#1e5ed0'}));
      };
      const first = AGENDA.steps[0]!.frame;
      // Before its first cue an agenda is an empty stage.
      expect(scene(AGENDA, first - 1)).toBe('<div style="position:absolute;left:0;top:0;width:1080px;height:1920px"></div>');
      const one = scene(AGENDA, first + 30);
      expect(one).toContain('One server breaks');
      expect(one).not.toContain('Share the load');
      const all = scene(AGENDA, AGENDA.steps[AGENDA.steps.length - 1]!.frame + 60);
      for (const card of AGENDA.cards) {
        expect(all).toContain(card.title);
        expect(all).toContain(card.tag!);
      }
      // A recap has all its titles from the start, and what to remember only once it is said.
      const opening = scene(RECAP, 40);
      for (const card of RECAP.cards) {
        expect(opening).toContain(card.title);
        expect(opening).not.toContain(card.takeaway);
      }
      const closing = scene(RECAP, RECAP.steps[RECAP.steps.length - 1]!.frame + 60);
      for (const card of RECAP.cards) expect(closing).toContain(card.takeaway);
    }
  });
});
