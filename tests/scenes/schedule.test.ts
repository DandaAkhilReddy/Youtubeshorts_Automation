/**
 * The board's schedule (src/video/scenes/schedule.ts) is what ShortBoard worked out inline before it was moved out
 * for the cast to read: the same runs, subscribe windows, strip windows, covers and part openings, for videos of
 * both formats, with and without a hook; and the case notes of a 3-minute Short, as ShortBoard planned them inline
 * when they came (the hook line written on the note instead of in the strip, and the strips of the scenes whose
 * notes the case notes write).
 *
 * Style 2 was added to the schedule itself, after the move: what it adds is worked out here from the same pieces, as
 * the board would have had to (the case notes planned in that style, a picture that waits for a prescription to go
 * while the one before holds, the closing card under the next case's note, and how high a camera may show its
 * picture under a note), so that a storyboard of style 2 is held to the same comparison as any other.
 */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {formatFor} from '../../src/core/format';
import {resolveStoryboard, type RenderProps} from '../../src/core/resolve';
import {anyStoryboardSchema, storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {CASE_FRAMES, RX_HOLD_MOST, casePlan, sceneTop, stripsWritten} from '../../src/video/chrome/caseNote';
import {END_CARD_DELAY} from '../../src/video/chrome/EndCard';
import {HOOK_FRAMES} from '../../src/video/chrome/Hook';
import {subscribeWindows} from '../../src/video/chrome/Subscribe';
import {hasCamera} from '../../src/video/scenes/diagram/camera';
import {sceneRuns} from '../../src/video/scenes/runs';
import {partOpenings, shortSchedule} from '../../src/video/scenes/schedule';
import {CARRY_FRAMES, DISSOLVE_FRAMES} from '../../src/video/scenes/transition';
import {STAGE, STAGE_WITH_CAST, stageFor} from '../../src/video/theme';

/** What ShortBoard computed inline, as it read before the move, and what style 2 has added to it since. */
function inline(props: RenderProps) {
  const stage = stageFor(props.brand, props.format);
  const runs = sceneRuns(
    props.scenes.map((scene) => scene.visual),
    stage,
  );
  const {caseNotes, scenes, subscribe: windows, durationInFrames} = props;
  // The case notes are planned in the video's style: style 2 lets a prescription go sooner and may lower the closing card.
  const cases = caseNotes && caseNotes.length > 0 ? casePlan({caseNotes, scenes, subscribe: windows, durationInFrames, brand: {signature: props.brand.signature}, style: props.style}, stage) : null;
  // Style 2: a scene that dissolves in over the one before it, while a prescription written there is still up and goes
  // within the longest one holds into the next scene, comes in as the paper goes; the scene before stays on that long.
  scenes.forEach((scene, index) => {
    if (!runs[index]!.dissolveIn) return;
    const paper = cases?.notes.find(({note, rx, enter, leave}) => rx !== null && note.rx !== undefined && note.rx.from < scene.from && enter < scene.from && leave > scene.from && leave - scene.from <= RX_HOLD_MOST + CASE_FRAMES.leave);
    const wait = paper ? Math.min(paper.leave - scene.from, scene.durationInFrames - DISSOLVE_FRAMES) : 0;
    if (wait <= 0) return;
    runs[index] = {...runs[index]!, wait};
    runs[index - 1] = {...runs[index - 1]!, holds: wait};
  });
  const written = cases?.notes.some(({note}) => note.kind === 'question' && note.size === 'headline') ?? false;
  const hook = props.hook && !written ? props.hook : null;
  const format = formatFor(props.format);
  const stripEnd = format.endCard ? props.voiceEndFrame + END_CARD_DELAY : Infinity;
  // Style 2: the closing card sits under the next case's note, where the plan of the notes says.
  const below = cases?.cardBelow;
  const subscribe = subscribeWindows(props.subscribe ?? [], {from: hook ? HOOK_FRAMES : 0, to: stripEnd}).map((window) => (below !== undefined && window.size === 'full' ? {...window, below} : window));
  const taken: Array<[number, number]> = [
    ...(hook ? [[0, HOOK_FRAMES] as [number, number]] : []),
    ...subscribe.filter((window) => window.size === 'small').map((window) => [window.from, window.from + window.durationInFrames] as [number, number]),
    ...(format.endCard ? [[stripEnd, Infinity] as [number, number]] : []),
    ...(cases ? [...stripsWritten(cases.notes, scenes)].map((index) => [scenes[index]!.from, scenes[index]!.from + scenes[index]!.durationInFrames] as [number, number]) : []),
  ];
  // Style 2: a diagram whose camera moves shows its picture no higher than the top of what it draws while a case note
  // is on the board with it (one still leaving as the scene comes in does not count). Left out when no scene has one.
  const ceilings = scenes.map((scene) => {
    if (!cases || scene.visual.type !== 'diagram' || !hasCamera(scene.visual)) return undefined;
    const under = cases.notes.some((note) => note.enter < scene.from + scene.durationInFrames && note.leave + CASE_FRAMES.leave > scene.from + CARRY_FRAMES);
    return under ? sceneTop(scene, stage) : undefined;
  });
  return {
    runs,
    subscribe,
    stripTaken: taken,
    covers: subscribe.filter((window) => window.size === 'full'),
    opens: partOpenings(props.scenes),
    cases,
    ...(ceilings.some((ceiling) => ceiling !== undefined) ? {ceilings} : {}),
    hook,
  };
}

const files = [
  ...fs.readdirSync('content/shorts3').map((name) => path.join('content/shorts3', name)),
  ...['load-balancing', 'what-is-mcp', 'mcp-tool-call-flow'].map((topic) => path.join('content/storyboards', `${topic}.json`)),
];

/**
 * Video 3 as it was handed over (a fixture), asked for in style 2 here, with a zoom put in its hook: a storyboard of
 * the tests' own that has everything the style adds to the schedule, whatever is in content/shorts3.
 */
const styled = (() => {
  const written = JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/mcp-call-hardware.json', 'utf8')) as {scenes: Array<{id: string; visual: {steps: unknown[]}}>};
  written.scenes.find((scene) => scene.id === 'hook')!.visual.steps.push({at: 'math', do: 'zoom', ids: ['gpu']});
  return storyboardV2Schema.parse({...written, style: 2});
})();

describe('shortSchedule', () => {
  it.each(files)('is what ShortBoard worked out for %s', (file) => {
    const storyboard = anyStoryboardSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    for (const hook of [true, false]) {
      const props = resolveStoryboard({...storyboard, ...(hook ? {} : {hook: undefined})}, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
      expect(shortSchedule(props, stageFor(props.brand, props.format))).toEqual(inline(props));
    }
  });

  it('is what the board works out in style 2 for a fixture handed the style, with a camera in its hook', () => {
    for (const cast of [false, true]) {
      const props = resolveStoryboard(styled, estimateTiming(styled, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', ...(cast ? {cast: {design: 'placeholder' as const}} : {})}, episode: 1});
      const stage = stageFor(props.brand, props.format);
      const schedule = shortSchedule(props, stage);
      expect(schedule).toEqual(inline(props));
      // Everything the style adds is there to be compared, on either stage: the pictures cross-dissolve, one waits for
      // the recap's prescription while the recap holds, the closing card is lowered, and the hook's camera has a ceiling.
      const at = (id: string): number => props.scenes.findIndex((scene) => scene.id === id);
      expect(schedule.runs.filter((run) => run.dissolveIn).length, String(stage.height)).toBeGreaterThan(5);
      expect(schedule.runs[at('next')]!.wait, String(stage.height)).toBeGreaterThan(0);
      expect(schedule.runs[at('recap')]!.holds, String(stage.height)).toBe(schedule.runs[at('next')]!.wait);
      expect(schedule.cases!.cardBelow, String(stage.height)).toBeGreaterThan(stage.y);
      expect(schedule.covers.map((cover) => cover.below)).toEqual([schedule.cases!.cardBelow]);
      expect(schedule.ceilings![at('hook')], String(stage.height)).toBeGreaterThan(stage.y);
      expect(schedule.ceilings!.filter((ceiling) => ceiling !== undefined)).toHaveLength(1);
    }
    // Without the style the same storyboard has none of it.
    const plain = resolveStoryboard({...styled, style: undefined}, estimateTiming(styled, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
    const schedule = shortSchedule(plain, stageFor(plain.brand, plain.format));
    expect(schedule.runs.some((run) => run.dissolveIn || run.dissolveOut || run.wait !== undefined || run.holds !== undefined)).toBe(false);
    expect(schedule.cases!.cardBelow).toBeUndefined();
    expect(schedule.covers.every((cover) => cover.below === undefined)).toBe(true);
  });

  it('pairs every wait of style 2 with a hold: a picture comes in as late as the one before it stays on, and only at a dissolve', () => {
    let waits = 0;
    for (const storyboard of [...files.map((file) => anyStoryboardSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))), styled]) {
      const file = storyboard.topicId;
      const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
      const {runs, subscribe, covers, cases} = shortSchedule(props, stageFor(props.brand, props.format));
      runs.forEach((run, index) => {
        const before = runs[index - 1];
        expect(run.wait ?? 0, `${file} scene ${index}`).toBe(before?.holds ?? 0);
        if (run.wait === undefined) return;
        waits++;
        expect(run.dissolveIn && before!.dissolveOut, `${file} scene ${index}`).toBe(true);
        expect(run.wait, `${file} scene ${index}`).toBeGreaterThan(0);
        // It still has its dissolve to come in over.
        expect(run.wait, `${file} scene ${index}`).toBeLessThanOrEqual(props.scenes[index]!.durationInFrames - DISSOLVE_FRAMES);
        // Only style 2 dissolves, so only style 2 waits.
        expect(props.style, file).toBe(2);
      });
      expect(runs[runs.length - 1]!.holds, file).toBeUndefined();
      // The card over the stage is every full-size window, lowered under the next case's note where the notes' plan says.
      expect(covers).toEqual(subscribe.filter((window) => window.size === 'full'));
      for (const cover of covers) expect(cover.below, file).toBe(cases?.cardBelow);
      if (props.style !== 2) expect(cases?.cardBelow, file).toBeUndefined();
    }
    // The fixture of style 2 makes a picture wait, whatever the storyboards in content/shorts3 do: the rule is exercised.
    expect(waits).toBeGreaterThan(0);
  });

  it('reads the stage it is handed: a picture carried on is decided where it is drawn', () => {
    const storyboard = anyStoryboardSchema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
    for (const stage of [STAGE, STAGE_WITH_CAST]) {
      expect(shortSchedule(props, stage).runs).toEqual(sceneRuns(props.scenes.map((scene) => scene.visual), stage));
    }
  });
});
