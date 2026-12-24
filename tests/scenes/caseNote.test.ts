/**
 * The case note of a 3-minute Short (src/core/written.ts, src/video/chrome/caseNote.ts): its question written in
 * marker word by word as the voice says it, the summary of the recap, and the next case. What is checked here is
 * what the owner asked of it on 15 December: the writer keeps to the spoken words, nothing it draws leaves its place
 * or comes over the picture (on the full stage and on the 656 px stage low captions leave), it is drawn the same every
 * time, it is signed with the name the channel's settings give, and the 59-second Shorts draw nothing of it.
 */
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {framesFromSeconds} from '../../src/core/constants';
import {caseNotesOf, resolveStoryboard, type RenderProps} from '../../src/core/resolve';
import {storyboardSchema, storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming, type TimedWord, type VoiceTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import {UNSAID_STEP_S, keyedWords, questionSpan, writeAlong} from '../../src/core/written';
import {brandFor, configSchema, loadConfig} from '../../src/pipeline/config';
import {CASE_FRAMES, CLEAR, NEXT_CASE, NO_ZOOM, SUMMARY_DIM, SUMMARY_HOLD, caseDimAt, caseNoteAt, caseNoteLayout, caseNoteReach, casePlan, caseZoomAt, paperReach, sceneBottom, sceneTop, stripNotesFrom, stripsWritten, zoomedY, type PlannedNote} from '../../src/video/chrome/caseNote';
import {sketchNotePlacement} from '../../src/video/design/sketch/CaseNote';
import {TEMPLATES} from '../../src/video/templates';
import {CASE_TEXT_LEAST, lintStoryboard} from '../../src/video/lint';
import {Short} from '../../src/video/Short';
import {HEADER, STAGE, STAGE_WITH_CAPTIONS, STAGE_LOW_CAPTIONS, TYPE, applyTemplate, type Rect} from '../../src/video/theme';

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
  // A photo is drawn with <Img>, which waits in a composition: here a plain <img>.
  const Img = (props: Record<string, unknown>) => createElement('img', props);
  return {...remotion, useCurrentFrame, Sequence, Img};
});
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

afterAll(() => applyTemplate(DEFAULT_BRAND.template));

/** The stage low captions leave the picture, 656 px tall. */
const LOW_STAGE: Rect = STAGE_LOW_CAPTIONS;
const STAGES: Array<[string, Rect]> = [
  ['the full stage', STAGE],
  ['the stage low captions leave', LOW_STAGE],
  ['the stage burned-in captions leave', STAGE_WITH_CAPTIONS],
];

const video1 = (): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
/** Video 1 as the channel draws it, timed as its voice is heard (the owner's English voice: 0.9, played at 1.1). */
const drawn = (brand = brandFor(loadConfig(), 'en')): RenderProps => {
  const board = video1();
  return resolveStoryboard(board, estimateTiming(board, 'en', 0.99), {brand, episode: 1});
};
/** Words as a voice says them, from a list of [text, start]: each a fifth of a second long. */
const said = (words: Array<[string, number]>): TimedWord[] => words.map(([text, start]) => ({text, start, end: start + 0.2}));
const markupAt = (props: RenderProps, frame: number): string => {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement(Short, props));
};

describe('the writer', () => {
  it("writes each word of the hook line as the voice says it: video 1's question, at the times of its take", () => {
    // The words of video 1's hook as its take of 15 December says them (out/what-is-mcp/en/short3/timing.json).
    const take = said([
      ['Can', 0.3], ['an', 0.52], ['AI', 0.74], ['that', 1.1], ['only', 1.39], ['writes', 1.68], ['words', 2.05], ['find', 2.7], ['a', 2.92], ['real', 3.14], ['order', 3.5],
      ['in', 3.86], ['a', 4.01], ['real', 4.15], ['database?', 4.37], ['Want', 5.32], ['to', 5.5], ['know', 5.61], ['how?', 5.83], ["Here's", 6.41], ['how.', 6.63],
    ]);
    const span = questionSpan(take);
    expect(span).toEqual({from: 0.3, to: 4.37 + 0.2});
    expect(writeAlong('Can words find a real order?', take, span)).toEqual([
      {text: 'Can', at: 0.3},
      {text: 'words', at: 2.05},
      {text: 'find', at: 2.7},
      {text: 'a', at: 2.92},
      {text: 'real', at: 3.14},
      {text: 'order?', at: 3.5},
    ]);
  });

  it('puts a word the voice does not say between the words around it, or a word before the first or after the last said', () => {
    const next = said([['Order', 146.48], ['forty', 146.77], ['two', 147.1], ['came', 147.32], ['back', 147.5], ['in', 147.65], ['two', 147.86], ['seconds.', 148.08], ['Where', 148.88], ['did', 149.03], ['those', 149.17], ['seconds', 149.32], ['go?', 149.68]]);
    const written = writeAlong('Where did the time go?', next, {from: 148.88, to: 149.9});
    expect(written.map((word) => word.text)).toEqual(['Where', 'did', 'the', 'time', 'go?']);
    expect(written[0]!.at).toBe(148.88);
    expect(written[1]!.at).toBe(149.03);
    expect(written[4]!.at).toBe(149.68);
    // "the" and "time" are not said: a third and two thirds of the way from "did" to "go?".
    expect(written[2]!.at).toBeCloseTo(149.03 + (149.68 - 149.03) / 3, 6);
    expect(written[3]!.at).toBeCloseTo(149.03 + (2 * (149.68 - 149.03)) / 3, 6);
    // Asked back, the question's "Can" is not said: it goes a word's worth before "words".
    const why = said([['So', 133.44], ['how', 133.61], ['did', 133.83], ['an', 133.97], ['AI', 134.19], ['that', 134.48], ['only', 134.77], ['writes', 135.17], ['words', 135.43], ['find', 135.86], ['a', 136.08], ['real', 136.23], ['order?', 136.52]]);
    const asked = writeAlong('Can words find a real order?', why, {from: 133.44, to: 137.25});
    expect(asked.map((word) => word.at)).toEqual([135.43 - UNSAID_STEP_S, 135.43, 135.86, 136.08, 136.23, 136.52]);
  });

  it('spreads a line the voice says none of over its stretch, in order, and never writes a word before the one before it', () => {
    // An English line over a Telugu narration.
    const telugu = said([['ఒక', 10], ['AI', 10.4], ['ఆర్డర్', 10.9], ['ఎలా', 11.5], ['కనుక్కుంది?', 12]]);
    const spread = writeAlong('Words find orders?', telugu, {from: 10, to: 12.6});
    expect(spread.map((word) => word.text)).toEqual(['Words', 'find', 'orders?']);
    [10, 10 + 2.6 / 3, 10 + (2 * 2.6) / 3].forEach((at, index) => expect(spread[index]!.at).toBeCloseTo(at, 9));
    // A word said again earlier is not gone back to: "a" after "real" is the second "a".
    const twice = writeAlong('real a order', said([['a', 1], ['real', 2], ['a', 3], ['order', 4]]), {from: 0, to: 5});
    expect(twice.map((word) => word.at)).toEqual([2, 3, 4]);
    for (const timing of [spread, twice]) for (let i = 1; i < timing.length; i++) expect(timing[i]!.at).toBeGreaterThanOrEqual(timing[i - 1]!.at);
  });

  it('writes a line the voice says none of by the cues of its scene, where the English narration says each word between them', () => {
    // An English hook line over a Telugu narration of video 1's hook, which marks the same cues at its own words.
    const source = video1().scenes[0]!.narration.en;
    const telugu = said([['ఒక', 10], ['మాటలు', 10.5], ['మాత్రమే', 11], ['రాసే', 11.4], ['AI', 11.9], ['నిజమైన', 12.4], ['ఆర్డర్‌ని', 12.8], ['కనుక్కోగలదా?', 13.4], ['తెలుసుకోవాలా?', 14.4]]);
    const times = {writes: 11, order: 12.4, db: 12.8, want: 14.4, here: 15};
    const span = questionSpan(telugu);
    expect(span).toEqual({from: 10, to: 13.6});
    const written = writeAlong('Can words find a real order?', telugu, span, {source, times, upTo: 'question'});
    const at = Object.fromEntries(written.map((word) => [word.text, word.at]));
    // The first word as the stretch starts; "real" on the cue said at it; every word between the cues around it in English.
    expect(at['Can']).toBe(10);
    expect(at['real']).toBeCloseTo(times.order, 9);
    for (const word of ['words', 'find', 'a']) {
      expect(at[word]!, word).toBeGreaterThan(times.writes);
      expect(at[word]!, word).toBeLessThan(times.order);
    }
    expect(at['order?']).toBeGreaterThan(times.order);
    expect(at['order?']).toBeLessThan(times.db);
    for (let i = 1; i < written.length; i++) expect(written[i]!.at).toBeGreaterThan(written[i - 1]!.at);
    // With no cue said inside its stretch, or a line the English narration does not say either, it is spread evenly.
    const even = writeAlong('Can words find a real order?', telugu, span);
    expect(writeAlong('Can words find a real order?', telugu, span, {source, times: {want: 14.4}, upTo: 'question'})).toEqual(even);
    expect(writeAlong('Tools talk to servers', telugu, span, {source, times, upTo: 'question'})).toEqual(writeAlong('Tools talk to servers', telugu, span));
  });

  it('times the case notes of a narration in another language by its cues: the hook line and the question asked back', () => {
    const board = video1();
    const english = estimateTiming(board, 'en', 0.99);
    // The same take in a language that says none of the written words: the words replaced, the cues where they were.
    const other: VoiceTiming = {...english, language: 'te', scenes: english.scenes.map((scene) => ({...scene, words: scene.words.map((word, k) => ({...word, text: `w${k}`}))}))};
    const props = resolveStoryboard(board, other, {brand: DEFAULT_BRAND});
    const [hook, asked] = props.caseNotes!;
    const hookAt = board.scenes.findIndex((scene) => scene.role === 'hook');
    // "real" starts the {order} cue in English: written on the frame that cue is said.
    expect(hook!.words.find((word) => word.text === 'real')!.frame).toBe(framesFromSeconds(other.scenes[hookAt]!.cueTimes['order']!));
    const whyAt = board.scenes.findIndex((scene) => scene.role === 'why');
    expect(asked!.words.find((word) => word.text === 'find')!.frame).toBe(framesFromSeconds(other.scenes[whyAt]!.cueTimes['find']!));
    // In English the take's own words time it, as before.
    expect(resolveStoryboard(board, english, {brand: DEFAULT_BRAND}).caseNotes![0]!.words.map((word) => word.frame)).toEqual(caseNotesOf(board, english, resolveStoryboard(board, english, {brand: DEFAULT_BRAND}).scenes)[0]!.words.map((word) => word.frame));
  });

  it('times the case notes of video 1 from its voice: the hook as it is asked, the question asked back, the recap\'s notes on their cues, and the next case', () => {
    const board = video1();
    const timing: VoiceTiming = estimateTiming(board, 'en', 0.99);
    const props = resolveStoryboard(board, timing, {brand: DEFAULT_BRAND});
    const notes = caseNotesOf(board, timing, props.scenes);
    expect(props.caseNotes).toEqual(notes);
    expect(notes.map((note) => `${note.kind} ${note.size}`)).toEqual(['question headline', 'question asked', 'next headline']);
    const [hook, asked, next] = notes as [NonNullable<RenderProps['caseNotes']>[number], NonNullable<RenderProps['caseNotes']>[number], NonNullable<RenderProps['caseNotes']>[number]];
    const sceneAt = (role: string) => board.scenes.findIndex((scene) => scene.role === role);
    const wordsOf = (role: string) => timing.scenes[sceneAt(role)]!.words;
    const startOf = (role: string, text: string, after = 0): number => framesFromSeconds(wordsOf(role).filter((word) => word.start >= after).find((word) => word.text.replace(/[^\w']/g, '') === text)!.start);
    // The hook line, each word on the frame its spoken word starts, up until "Here's how." has been said.
    expect(hook.words.map((word) => word.text).join(' ')).toBe(board.hook);
    expect(hook.words.map((word) => word.frame)).toEqual(['Can', 'words', 'find', 'a', 'real', 'order'].map((word) => startOf('hook', word)));
    expect(hook.from).toBe(0);
    expect(hook.to).toBe(framesFromSeconds(wordsOf('hook').at(-1)!.end));
    // Asked back as the why scene says it, and on through the recap, whose notes are its summary.
    const why = props.scenes[sceneAt('why')]!;
    const recap = props.scenes[sceneAt('recap')]!;
    expect(asked.from).toBe(why.from);
    expect(asked.to).toBe(recap.from + recap.durationInFrames);
    expect(asked.words.slice(1).map((word) => word.frame)).toEqual(['words', 'find', 'a', 'real', 'order'].map((word) => startOf('why', word)));
    expect(asked.summary!.lines.map((line) => line.text)).toEqual(['AI writes one short request', 'Your app carries it to a server', 'Built once, used by every app', 'MCP: one shared plug']);
    const notesOfRecap = recap.visual.type === 'diagram' ? recap.visual.steps.filter((step) => step.do === 'note') : [];
    expect(asked.summary!.lines.map((line) => line.frame)).toEqual(notesOfRecap.map((step) => recap.from + step.frame));
    // The next case: the next scene's note, from its cue on, as the question is said, until the outro's card comes.
    const nextScene = props.scenes[sceneAt('next')]!;
    const outro = props.scenes[sceneAt('outro')]!;
    expect(next.words.map((word) => word.text).join(' ')).toBe('Where did those seconds go?');
    expect(next.words[0]!.frame).toBe(startOf('next', 'Where'));
    expect(next.from).toBe(nextScene.from);
    expect(next.to).toBe(outro.from + outro.speechStart);
  });

  it('times nothing for a storyboard without a hook line or notes, and a 59-second Short has no case notes at all', () => {
    const board = video1();
    const bare: StoryboardV2 = {
      ...board,
      hook: undefined,
      scenes: board.scenes.map((scene) => (scene.visual.type === 'diagram' ? {...scene, visual: {...scene.visual, steps: (scene.visual.steps ?? []).filter((step) => step.do !== 'note')}} : scene)),
    };
    delete (bare as {hook?: string}).hook;
    expect(resolveStoryboard(bare, estimateTiming(bare, 'en'), {brand: DEFAULT_BRAND})).not.toHaveProperty('caseNotes');
    const short59 = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));
    const props = resolveStoryboard(short59, estimateTiming(short59, 'en'), {brand: {...DEFAULT_BRAND, template: 'sketch', signature: 'Ann Example'}});
    expect(props).not.toHaveProperty('caseNotes');
    // Nor a signature: its props are, key for key, what they were before there was one.
    expect(props.brand).toEqual({...DEFAULT_BRAND, template: 'sketch'});
    for (const frame of [0, 40, 900, 1769]) expect(markupAt(props, frame), `frame ${frame}`).not.toContain('data-case-note');
  });
});

describe('the case note in its place', () => {
  it.each(STAGES)('sits at the top of %s, under the header and inside the stage, and never comes over the picture stepped back under it (but dimmed under a summary on the stage low captions leave), nor pushes it below the strip', (_, stage) => {
    const props = drawn();
    const plan = casePlan(props, stage);
    expect(plan.notes.map(({note}) => note.kind)).toEqual(['question', 'question', 'next']);
    const written = stripsWritten(plan.notes, props.scenes);
    expect([...written].map((index) => props.scenes[index]!.role)).toEqual(['recap', 'next']);
    let checked = 0;
    for (const planned of plan.notes) {
      const reach = caseNoteReach(planned.layout);
      expect(reach.y, 'under the header').toBeGreaterThan(HEADER.y + HEADER.height);
      expect(reach.x).toBeGreaterThanOrEqual(stage.x);
      expect(reach.x + reach.width).toBeLessThanOrEqual(stage.x + stage.width);
      for (let frame = planned.enter; frame < planned.leave + CASE_FRAMES.leave; frame++) {
        const state = caseNoteAt(planned, frame)!;
        expect(state, `frame ${frame}`).not.toBeNull();
        const bottom = paperReach(planned.layout, state.height);
        const zoom = caseZoomAt(plan, frame);
        expect(zoom.scale).toBeLessThanOrEqual(1);
        const dimmed = caseDimAt(plan, frame) > 0;
        for (const [index, scene] of props.scenes.entries()) {
          if (!(scene.from - 12 <= frame && frame < scene.from + scene.durationInFrames + 12)) continue;
          if (!dimmed) expect(zoomedY(plan, zoom, sceneTop(scene, stage)), `${scene.id} at frame ${frame}`).toBeGreaterThanOrEqual(bottom.y + bottom.height + CLEAR - 0.5);
          // Its foot, or its notes in the strip while it writes there, stay on the board: never below the foot of the strip.
          const foot = !written.has(index) && stripNotesFrom(scene) <= frame + 12 ? plan.origin.y : sceneBottom(scene, stage);
          expect(zoomedY(plan, zoom, foot), `${scene.id} at frame ${frame}`).toBeLessThanOrEqual(plan.origin.y + 0.5);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(600);
    // Away from a note the picture is drawn at its own size.
    expect(caseZoomAt(plan, plan.notes[0]!.leave + CASE_FRAMES.leave + CASE_FRAMES.zoom + 1)).toEqual(NO_ZOOM);
    expect(caseZoomAt(plan, 3000)).toEqual(NO_ZOOM);
  });

  it('dims the picture under the summary on the stage low captions leave, instead of stepping it back for it: stepped back only as far as the question asked back needs', () => {
    const plan = casePlan(drawn(), LOW_STAGE);
    const [, asked] = plan.notes as [PlannedNote, PlannedNote];
    const summary = asked.summary!;
    expect(plan.dims).toEqual([{from: summary.grow, to: asked.leave + CASE_FRAMES.leave}]);
    const alone = caseZoomAt(plan, asked.enter + CASE_FRAMES.enter);
    // Dimmed whole while the paper grows, is written and holds, and not at all before it comes or once it has gone.
    for (let frame = summary.grow; frame < asked.leave + CASE_FRAMES.leave; frame++) {
      expect(caseDimAt(plan, frame), `frame ${frame}`).toBe(1);
      expect(caseZoomAt(plan, frame).scale, `frame ${frame}`).toBeCloseTo(alone.scale, 9);
    }
    expect(caseDimAt(plan, summary.grow - CASE_FRAMES.zoom)).toBe(0);
    expect(caseDimAt(plan, asked.leave + CASE_FRAMES.leave + CASE_FRAMES.zoom)).toBe(0);
    // The scenes are drawn at SUMMARY_DIM under it.
    expect(markupAt(drawn({...brandFor(loadConfig(), 'en'), burnCaptions: 'low'}), summary.still)).toContain(`opacity:${SUMMARY_DIM}`);
    // A taller stage steps back instead, and dims nothing.
    for (const stage of [STAGE, STAGE_WITH_CAPTIONS]) expect(casePlan(drawn(), stage).dims).toEqual([]);
  });

  it.each(STAGES.filter(([, stage]) => stage !== LOW_STAGE))('steps the picture back on %s no further than each part of the note needs: moved down first, then scaled, stop by stop as the summary grows', (_, stage) => {
    const plan = casePlan(drawn(), stage);
    const [, asked] = plan.notes as [PlannedNote, PlannedNote];
    const summary = asked.summary!;
    const scaleAt = (frame: number): number => caseZoomAt(plan, frame).scale;
    // While the question asked back is alone on its note, the picture steps back less than for the summary, and
    // each line of the summary steps it back a little further than the one before: the signature and the hold
    // most, and only then.
    const atLines = summary.lines.map((line) => scaleAt(line.start + 2));
    const signed = scaleAt(summary.still);
    expect(scaleAt(asked.enter + CASE_FRAMES.enter)).toBeGreaterThan(atLines[0]!);
    for (let k = 1; k < atLines.length; k++) expect(atLines[k]!).toBeLessThanOrEqual(atLines[k - 1]!);
    expect(atLines[0]! - signed).toBeGreaterThan(0.05);
    for (let frame = summary.grow; frame < asked.leave; frame++) expect(scaleAt(frame), `frame ${frame}`).toBeGreaterThanOrEqual(signed - 1e-9);
    // On the full stage the question asked back fits over the picture moved down into the free strip: it is not scaled.
    if (stage === STAGE) expect(caseZoomAt(plan, asked.enter + CASE_FRAMES.enter)).toEqual({scale: 1, drop: expect.any(Number)});
    // As far as the most room asked for, and no further: the top of what is drawn meets the foot of the note's room, or the
    // picture is not scaled at all.
    for (const level of plan.levels) if (level.scale < 1) expect(level.drop).toBeGreaterThanOrEqual(0);
  });

  it.each(STAGES)('writes everything on its paper on %s, and the sketch keeps the paper in its room as it lands, tilts, grows and leaves', (_, stage) => {
    const plan = casePlan(drawn(), stage);
    for (const planned of plan.notes) {
      const {layout} = planned;
      const paper = layout.grown ?? layout.paper;
      const inside = (box: {cx: number; cy: number; w: number; h: number}, what: string): void => {
        expect(box.cx - box.w / 2, what).toBeGreaterThanOrEqual(paper.x);
        expect(box.cx + box.w / 2, what).toBeLessThanOrEqual(paper.x + paper.width);
        expect(box.cy - box.h / 2, what).toBeGreaterThanOrEqual(paper.y);
        expect(box.cy + box.h / 2, what).toBeLessThanOrEqual(paper.y + paper.height);
      };
      for (const line of layout.question.lines) {
        inside({cx: line.x + line.width / 2, cy: line.cy, w: line.width, h: layout.question.size}, 'a line of the question');
        // The words of a line follow one another inside it.
        for (const word of line.words) expect(word.x + word.width).toBeLessThanOrEqual(line.x + line.width + 0.01);
      }
      if (layout.question.tick) inside(layout.question.tick, 'the tick');
      if (layout.stamp) inside(layout.stamp.box, 'the stamp');
      if (layout.summary) {
        for (const line of layout.summary.lines) {
          inside({cx: line.x + line.width / 2, cy: line.cy, w: line.width, h: layout.summary.size}, line.text);
          inside(line.tick, `the tick of ${line.text}`);
        }
        if (layout.summary.signature) inside(layout.summary.signature.box, 'the signature');
        expect(layout.summary.stops.at(-1)).toBeCloseTo(paper.height, 6);
      }
      // The paper's corners, turned, scaled and lifted about the middle of its top edge, at every frame it is on.
      const reach = caseNoteReach(layout);
      for (let frame = planned.enter; frame < planned.leave + CASE_FRAMES.leave; frame++) {
        const state = caseNoteAt(planned, frame)!;
        const place = sketchNotePlacement(layout, state, 7);
        const origin = {x: place.paper.x + place.paper.width / 2, y: place.paper.y};
        const angle = (place.tilt * Math.PI) / 180;
        for (const [x, y] of [
          [place.paper.x, place.paper.y],
          [place.paper.x + place.paper.width, place.paper.y],
          [place.paper.x, place.paper.y + place.paper.height],
          [place.paper.x + place.paper.width, place.paper.y + place.paper.height],
        ] as const) {
          const dx = (x - origin.x) * place.scale;
          const dy = (y - origin.y) * place.scale;
          const turned = {x: origin.x + dx * Math.cos(angle) - dy * Math.sin(angle), y: origin.y + dx * Math.sin(angle) + dy * Math.cos(angle) - place.lift};
          expect(turned.x, `frame ${frame}`).toBeGreaterThanOrEqual(reach.x);
          expect(turned.x, `frame ${frame}`).toBeLessThanOrEqual(reach.x + reach.width);
          expect(turned.y, `frame ${frame}`).toBeGreaterThanOrEqual(reach.y);
          expect(turned.y, `frame ${frame}`).toBeLessThanOrEqual(reach.y + reach.height);
        }
      }
    }
  });

  it('writes the notes of the recap and of the next scene on the case note, and no longer in the strip under the stage', () => {
    const props = drawn();
    const plan = casePlan(props, STAGE);
    const asked = plan.notes[1]!;
    const next = plan.notes[2]!;
    // The summary complete, and the next case written: each line once, on the note.
    const summed = markupAt(props, asked.summary!.tick + 10);
    for (const line of ['AI writes one short request', 'Your app carries it to a server', 'Built once, used by every app', 'MCP: one shared plug']) expect(summed.split(line).length - 1, line).toBe(1);
    const asking = markupAt(props, next.words.at(-1)!.start + 10);
    expect(asking).toContain(NEXT_CASE);
    for (const word of ['Where', 'did', 'those', 'seconds', 'go?']) expect(asking).toContain(`>${word}</text>`);
    expect(asking).not.toContain('Where did those seconds go?');
    // The hook line is written on the note at the top of the stage, not on the sticky in the strip.
    const hook = markupAt(props, 150);
    expect(hook).not.toContain('Can words find a real order?');
    for (const word of ['Can', 'words', 'find', 'a', 'real', 'order?']) expect(hook).toContain(`>${word}</text>`);
  });

  it('lays video 1 out with nothing to say about its notes on the full stage and on the stage low captions leave, says on the one captions leave that its summary steps the picture back too far, and says so when a note would be written too small', () => {
    const board = video1();
    const aboutNotes = (stage: Rect) => lintStoryboard(board, {stage, pace: () => 0.99}).filter((issue) => /note|summary|steps back/.test(issue.message));
    expect(aboutNotes(STAGE)).toEqual([]);
    // On the stage low captions leave the picture is dimmed under the summary instead of stepped back for it.
    expect(aboutNotes(LOW_STAGE)).toEqual([]);
    // On the one captions leave, its summary of four lines steps the picture back further than its smallest words
    // can be read: said where the lines come from, the recap's notes.
    const recapAt = board.scenes.findIndex((scene) => scene.role === 'recap');
    for (const stage of [STAGE_WITH_CAPTIONS]) {
      const said = aboutNotes(stage);
      expect(said.map((issue) => `${issue.level} ${issue.path}`), `${stage.height}`).toEqual([`warning scenes[${recapAt}].visual.steps`]);
      expect(said[0]!.message).toMatch(new RegExp(`smallest words \\(${TYPE.small} px\\) are drawn at 1\\d\\.\\d px, under the ${CASE_TEXT_LEAST} px .*or write fewer lines on the summary`));
    }
    // A summary of four long lines on a short stage steps the picture far back, and writes its lines small.
    const crowded: StoryboardV2 = structuredClone(board);
    const recap = crowded.scenes.find((scene) => scene.role === 'recap')!;
    if (recap.visual.type !== 'diagram') throw new Error('the recap of video 1 is a diagram');
    recap.visual.steps = (recap.visual.steps ?? []).map((step) => (step.do === 'note' ? {...step, text: 'A very long line on the summary that goes on and on and on'} : step));
    const said = lintStoryboard(crowded, {stage: {...STAGE, height: 400}, pace: () => 0.99}).map((issue) => issue.message);
    expect(said.some((message) => /written at .* px to fit the note/.test(message))).toBe(true);
    expect(said.some((message) => /the picture steps back to \d+% of its size/.test(message))).toBe(true);
  });
});

describe('the summary and its signature', () => {
  it("is signed with the name the channel's settings give: brand.signature, else the spoken name, never one written in the code", () => {
    const config = loadConfig();
    const signed = brandFor(config, 'en').signature;
    expect(signed).toBe(config.brand.signature ?? config.brand.spokenName);
    const {signature: _signature, ...unsigned} = config.brand;
    expect(brandFor(configSchema.parse({...config, brand: unsigned}), 'en').signature).toBe(config.brand.spokenName);
    expect(brandFor(configSchema.parse({...config, brand: {...unsigned, signature: 'Ann Example'}}), 'en').signature).toBe('Ann Example');
    const {spokenName: _spokenName, ...nameless} = unsigned;
    expect(brandFor(configSchema.parse({...config, brand: nameless}), 'en')).not.toHaveProperty('signature');
    // Drawn as the settings give it, at the foot of the summary, once it is written (without the channel's mark in
    // the header, which may be the same name).
    for (const signature of [signed!, 'Ann Example']) {
      const props = drawn({...brandFor(config, 'en'), watermark: null, signature});
      const asked = casePlan(props, STAGE).notes[1]!;
      expect(asked.layout.summary!.signature!.text).toBe(signature);
      expect(markupAt(props, asked.summary!.signature! + 20).split(`>${signature}</text>`).length - 1).toBe(1);
      expect(markupAt(props, asked.summary!.signature! - 1)).not.toContain(`>${signature}</text>`);
    }
    // Unsigned, the summary has no signature row.
    const {signature: _none, ...brand} = brandFor(config, 'en');
    expect(casePlan(drawn(brand), STAGE).notes[1]!.layout.summary!.signature).toBeNull();
  });

  it('holds still for two seconds once it is written and signed, no longer, and is gone before the next case is put on', () => {
    const props = drawn();
    const plan = casePlan(props, STAGE);
    const asked = plan.notes[1]!;
    const next = plan.notes[2]!;
    // Written, signed and ticked: the last of them done.
    const complete = Math.max(asked.summary!.tick + CASE_FRAMES.enter, asked.summary!.signature! + 16, ...asked.summary!.lines.map((line) => line.tick + 6));
    expect(asked.summary!.still).toBeGreaterThanOrEqual(complete - 1);
    // Video 1's last line is said near the end of its recap, so the summary stands still into the next scene: two
    // seconds, and no more of the next scene than that takes.
    const recap = props.scenes.find((scene) => scene.role === 'recap')!;
    expect(asked.summary!.still + SUMMARY_HOLD).toBeGreaterThan(recap.from + recap.durationInFrames);
    expect(asked.leave - asked.summary!.still).toBe(SUMMARY_HOLD);
    expect(asked.leave + CASE_FRAMES.leave).toBeLessThanOrEqual(next.enter);
    // Nothing on it changes while it stands.
    const still = JSON.stringify(caseNoteAt(asked, asked.summary!.still));
    for (let frame = asked.summary!.still; frame < asked.leave; frame += 5) expect(JSON.stringify(caseNoteAt(asked, frame))).toBe(still);
    // Completed early, it stays on to the end of the recap, and leaves there.
    const early = {...props, caseNotes: props.caseNotes!.map((note) => (note.summary ? {...note, summary: {...note.summary, lines: note.summary.lines.map((line, k) => ({...line, frame: note.summary!.from + 10 + 20 * k}))}} : note))};
    const settled = casePlan(early, STAGE).notes[1]!;
    expect(settled.summary!.still + SUMMARY_HOLD).toBeLessThan(recap.from + recap.durationInFrames);
    expect(settled.leave).toBe(recap.from + recap.durationInFrames);
  });
});

describe('the case note, drawn', () => {
  it('is drawn the same every time, whatever frame was drawn before', () => {
    const props = drawn();
    const plan = casePlan(props, STAGE);
    expect(casePlan(props, STAGE)).toEqual(plan);
    const frames = [0, 3, 70, 110, 205, 230, plan.notes[1]!.enter + 3, plan.notes[1]!.summary!.grow + 4, plan.notes[1]!.summary!.tick + 3, plan.notes[2]!.enter + 2, plan.notes[2]!.words.at(-1)!.start + 2];
    const forward = frames.map((frame) => markupAt(props, frame));
    const backward = [...frames].reverse().map((frame) => markupAt(props, frame)).reverse();
    expect(backward).toEqual(forward);
    // A note is drawn exactly while the plan has one on the board: after the hook's has gone, none.
    for (const [index, html] of forward.entries()) {
      const on = plan.notes.some((planned) => caseNoteAt(planned, frames[index]!) !== null);
      expect(html.includes('data-case-note'), `frame ${frames[index]}`).toBe(on);
    }
    expect(forward[frames.indexOf(230)]).not.toContain('data-case-note');
    // On the first frame the hook line's first word is already being written.
    expect(forward[0]).toContain('>Can</text>');
  });

  it('is laid out the same by every design: the first design writes it in its own look, in the same places', () => {
    const props = drawn({...brandFor(loadConfig(), 'en'), template: 'midnight'});
    const html = markupAt(props, 110);
    expect(html).toContain('data-case-note');
    for (const word of ['Can', 'words', 'find', 'a', 'real', 'order?']) expect(html).toContain(`>${word}</text>`);
    const sketch = casePlan(drawn(), STAGE).notes[0]!.layout;
    expect(casePlan(props, STAGE).notes[0]!.layout).toEqual(sketch);
    expect(caseNoteLayout({kind: 'question', size: 'headline', words: props.caseNotes![0]!.words}, STAGE)).toEqual(sketch);
  });
});

describe('a question written whole, its key words in colour ("style 2")', () => {
  const whole = (): StoryboardV2 => ({...video1(), hookWritten: 'whole', hookKey: 'real order'});
  const timed = (board: StoryboardV2, brand = DEFAULT_BRAND): RenderProps => resolveStoryboard(board, estimateTiming(board, 'en', 0.99), {brand, episode: 1});

  it('finds the key words where the hook says them one after another, whatever their case and punctuation', () => {
    expect(keyedWords('Can words find a real order?', 'real order')).toEqual([4, 5]);
    expect(keyedWords('Can words find a real order?', 'ORDER')).toEqual([5]);
    expect(keyedWords('Can words find a real order?', 'order real')).toEqual([]);
    expect(keyedWords('Can words find a real order?', '?')).toEqual([]);
  });

  it('puts every word on the note from the first frame, and pulls a highlighter under each as the voice says it', () => {
    const props = timed(whole());
    const plain = timed(video1());
    const [hook] = props.caseNotes!;
    expect(hook!.whole).toBe(true);
    expect(plain.caseNotes![0]).not.toHaveProperty('whole');
    // The take times every word as before: each word keeps its frame, and "real order?" are the key words.
    expect(hook!.words.map((word) => word.frame)).toEqual(plain.caseNotes![0]!.words.map((word) => word.frame));
    expect(hook!.words.filter((word) => word.key).map((word) => word.text)).toEqual(['real', 'order?']);
    for (const stage of [STAGE, LOW_STAGE]) {
      const planned = casePlan(props, stage).notes[0]!;
      expect(caseNoteAt(planned, 0)!.words).toEqual(hook!.words.map(() => 1));
      expect(caseNoteAt(casePlan(plain, stage).notes[0]!, 0)!.words.filter((share) => share >= 1)).toEqual([]);
      hook!.words.forEach((word, k) => {
        expect(caseNoteAt(planned, word.frame)!.marks![k], word.text).toBe(0);
        expect(caseNoteAt(planned, word.frame + 2)!.marks![k], word.text).toBeGreaterThan(0);
        expect(caseNoteAt(planned, word.frame + 12)!.marks![k], word.text).toBe(1);
      });
    }
    // The question asked back is written as it is said, its key words in colour too.
    const asked = props.caseNotes![1]!;
    expect(asked).not.toHaveProperty('whole');
    expect(asked.words.filter((word) => word.key).map((word) => word.text)).toEqual(['real', 'order?']);
  });

  it('draws the highlighter in both designs, and the key words in their colour', () => {
    const marks = (markup: string): number => markup.split('data-note-highlight').length - 1;
    for (const brand of [brandFor(loadConfig(), 'en'), {...brandFor(loadConfig(), 'en'), template: 'midnight' as const}]) {
      const props = timed(whole(), brand);
      const words = props.caseNotes![0]!.words;
      expect(marks(markupAt(props, 0)), brand.template).toBe(0);
      expect(marks(markupAt(props, words.at(-1)!.frame + 12)), brand.template).toBe(words.length);
      if (brand.template !== 'midnight') {
        const key = TEMPLATES[brand.template].paper.mark;
        for (const word of ['real', 'order\\?']) expect(markupAt(props, 0), word).toMatch(new RegExp(`fill="${key}"[^>]*>${word}</text>`));
        expect(markupAt(props, 0)).not.toMatch(new RegExp(`fill="${key}"[^>]*>words</text>`));
      }
    }
  });

  it('asks for a hook to write, and for key words that are the hook\'s own', () => {
    const hookErrors = (board: unknown): string[] => {
      const result = validateStoryboard(board, {format: 'short3'});
      return result.issues.filter((issue) => issue.level === 'error' && issue.path.startsWith('hook')).map((issue) => issue.path);
    };
    expect(hookErrors(whole())).toEqual([]);
    expect(hookErrors({...whole(), hookKey: 'real database'})).toEqual(['hookKey']);
    const bare: Partial<StoryboardV2> = {...whole()};
    delete bare.hook;
    expect(hookErrors(bare)).toEqual(['hookWritten', 'hookKey']);
  });
});
