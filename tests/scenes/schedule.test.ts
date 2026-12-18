/**
 * The board's schedule (src/video/scenes/schedule.ts) is what ShortBoard worked out inline before it was moved out
 * for the cast to read: the same runs, subscribe windows, strip windows, covers and part openings, for videos of
 * both formats, with and without a hook; and the case notes of a 3-minute Short, as ShortBoard planned them inline
 * when they came (the hook line written on the note instead of in the strip, and the strips of the scenes whose
 * notes the case notes write).
 */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {formatFor} from '../../src/core/format';
import {resolveStoryboard, type RenderProps} from '../../src/core/resolve';
import {anyStoryboardSchema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {casePlan, stripsWritten} from '../../src/video/chrome/caseNote';
import {END_CARD_DELAY} from '../../src/video/chrome/EndCard';
import {HOOK_FRAMES} from '../../src/video/chrome/Hook';
import {subscribeWindows} from '../../src/video/chrome/Subscribe';
import {sceneRuns} from '../../src/video/scenes/runs';
import {partOpenings, shortSchedule} from '../../src/video/scenes/schedule';
import {STAGE, STAGE_WITH_CAST, stageFor} from '../../src/video/theme';

/** What ShortBoard computed inline, as it read before the move. */
function inline(props: RenderProps) {
  const stage = stageFor(props.brand, props.format);
  const runs = sceneRuns(
    props.scenes.map((scene) => scene.visual),
    stage,
  );
  const {caseNotes, scenes, subscribe: windows, durationInFrames} = props;
  const cases = caseNotes && caseNotes.length > 0 ? casePlan({caseNotes, scenes, subscribe: windows, durationInFrames, brand: {signature: props.brand.signature}}, stage) : null;
  const written = cases?.notes.some(({note}) => note.kind === 'question' && note.size === 'headline') ?? false;
  const hook = props.hook && !written ? props.hook : null;
  const format = formatFor(props.format);
  const stripEnd = format.endCard ? props.voiceEndFrame + END_CARD_DELAY : Infinity;
  const subscribe = subscribeWindows(props.subscribe ?? [], {from: hook ? HOOK_FRAMES : 0, to: stripEnd});
  const taken: Array<[number, number]> = [
    ...(hook ? [[0, HOOK_FRAMES] as [number, number]] : []),
    ...subscribe.filter((window) => window.size === 'small').map((window) => [window.from, window.from + window.durationInFrames] as [number, number]),
    ...(format.endCard ? [[stripEnd, Infinity] as [number, number]] : []),
    ...(cases ? [...stripsWritten(cases.notes, scenes)].map((index) => [scenes[index]!.from, scenes[index]!.from + scenes[index]!.durationInFrames] as [number, number]) : []),
  ];
  return {runs, subscribe, stripTaken: taken, covers: subscribe.filter((window) => window.size === 'full'), opens: partOpenings(props.scenes), cases, hook};
}

const files = [
  ...fs.readdirSync('content/shorts3').map((name) => path.join('content/shorts3', name)),
  ...['load-balancing', 'what-is-mcp', 'mcp-tool-call-flow'].map((topic) => path.join('content/storyboards', `${topic}.json`)),
];

describe('shortSchedule', () => {
  it.each(files)('is what ShortBoard worked out for %s', (file) => {
    const storyboard = anyStoryboardSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    for (const hook of [true, false]) {
      const props = resolveStoryboard({...storyboard, ...(hook ? {} : {hook: undefined})}, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
      expect(shortSchedule(props, stageFor(props.brand, props.format))).toEqual(inline(props));
    }
  });

  it('reads the stage it is handed: a picture carried on is decided where it is drawn', () => {
    const storyboard = anyStoryboardSchema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
    for (const stage of [STAGE, STAGE_WITH_CAST]) {
      expect(shortSchedule(props, stage).runs).toEqual(sceneRuns(props.scenes.map((scene) => scene.visual), stage));
    }
  });
});
