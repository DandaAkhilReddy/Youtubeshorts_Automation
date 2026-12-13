/**
 * Previews of a 3-minute Short, and contact sheets (`stills --sheet`): which frames go on them, what is written
 * under each, where they are kept, and that the command asks the renderer for sheets only when told to. The renderer
 * is a stand-in; tests/scenes/sheet.test.ts draws a sheet.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import type {RenderProps} from '../../src/core/resolve';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {PATHS, ROOT, outputPaths, storyboardPath} from '../../src/pipeline/paths';
import {SHEET_FRAMES_AFTER_CUE, checkPreviewFile, checkPreviewFileOfAnyFormat, previewOf, sheetTiles, stills, type StillsRequest} from '../../src/pipeline/stills';
import {SHEET_GRID} from '../../src/render/render';
import type {SheetTile} from '../../src/video/Sheet';
import {TOPIC, sampleStoryboard, scratchProject, type ScratchProject} from './project';

const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'shorts3', `${TOPIC}.json`);
const longStoryboard = (): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(FIXTURE, 'utf8')));

let project: ScratchProject;

beforeEach(() => {
  project = scratchProject();
  project.config.audio.music = 'none';
  project.config.brand.burnCaptions = false;
  project.writeConfig(project.config);
  project.writeStoryboard(sampleStoryboard());
  fs.mkdirSync(PATHS.shorts3, {recursive: true});
  fs.copyFileSync(FIXTURE, storyboardPath(TOPIC, 'short3'));
});
afterEach(() => project.remove());

describe('a preview of a 3-minute Short', () => {
  it('is drawn from the topic\'s 3-minute storyboard, and keeps its frames and sheets in the folder of that format', () => {
    const long = previewOf(TOPIC, 'en', project.config, {episode: 4, format: 'short3'});
    expect(long.storyboard.schemaVersion).toBe(2);
    expect(long.props).toMatchObject({format: 'short3', durationInFrames: 4549, episode: 4});
    expect(long.timing.source).toBe('estimate');
    expect(long.folder).toBe(outputPaths(TOPIC, 'en', 'final', 'short3').stills);
    expect(long.sheets).toBe(outputPaths(TOPIC, 'en', 'final', 'short3').sheets);
    expect(path.relative(project.root, long.sheets)).toBe(path.join('out', TOPIC, 'en', 'short3', 'sheets'));
    const dark = previewOf(TOPIC, 'en', project.config, {episode: 4, format: 'short3', template: 'blackboard'});
    expect(dark.props.brand.template).toBe('blackboard');
    expect(path.relative(project.root, dark.sheets)).toBe(path.join('out', TOPIC, 'en', 'short3', 'templates', 'blackboard', 'sheets'));
  });

  it('leaves the preview of the 59-second storyboard what it was', () => {
    const short = previewOf(TOPIC, 'en', project.config, {episode: 4});
    expect(short.storyboard.schemaVersion).toBe(1);
    expect(short.props.durationInFrames).toBeUndefined();
    expect(short.folder).toBe(outputPaths(TOPIC, 'en').stills);
    expect(path.relative(project.root, short.sheets)).toBe(path.join('out', TOPIC, 'en', 'sheets'));
    expect(previewOf(TOPIC, 'en', project.config, {episode: 4, format: 'short59'}).props).toEqual(short.props);
  });
});

describe('the tiles of a contact sheet', () => {
  const preview = () => previewOf(TOPIC, 'en', project.config, {episode: 1, format: 'short3'});

  it('are, by default, one frame a little after every cue, each named by its scene and its cue', () => {
    const {storyboard, props} = preview();
    const tiles = sheetTiles(storyboard, props);
    expect(SHEET_FRAMES_AFTER_CUE).toBe(12);
    // The hook cues six steps on six words.
    const hook = props.scenes[0]!;
    const steps = hook.visual.type === 'diagram' ? hook.visual.steps : [];
    expect(tiles.slice(0, 6)).toEqual([
      {frame: steps[0]!.frame + 12, label: 'hook {ask}'},
      {frame: steps[1]!.frame + 12, label: 'hook {day}'},
      {frame: steps[2]!.frame + 12, label: 'hook {took}'},
      {frame: steps[3]!.frame + 12, label: 'hook {req}'},
      {frame: steps[4]!.frame + 12, label: 'hook {out}'},
      {frame: steps[5]!.frame + 12, label: 'hook {room}'},
    ]);
    // One tile for every moment a step fires: steps cued on one word share theirs.
    const moments = props.scenes.reduce((count, scene) => count + new Set((scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps).map((step) => step.frame)).size, 0);
    expect(tiles).toHaveLength(moments);
    expect(tiles.length).toBeGreaterThan(80);
    expect(tiles.map((tile) => tile.frame)).toEqual([...tiles.map((tile) => tile.frame)].sort((a, b) => a - b));
    expect(new Set(tiles.map((tile) => tile.frame)).size).toBe(tiles.length);
    // A step at the start of its scene is named as the storyboard writes it, and two on one cue are one tile.
    const ask = props.scenes[4]!;
    expect(tiles).toContainEqual({frame: ask.from + 12, label: 'ask @start'});
    const skip = props.scenes[9]!;
    const back = skip.visual.type === 'diagram' ? skip.visual.steps.filter((step) => step.do === 'recover' || step.do === 'clear') : [];
    expect(back.map((step) => step.frame)).toEqual([back[0]!.frame, back[0]!.frame]);
    expect(tiles.filter((tile) => tile.frame === skip.from + back[0]!.frame + 12)).toEqual([{frame: skip.from + back[0]!.frame + 12, label: 'health-skip {back}'}]);
  });

  it('stay inside the scene their cue belongs to, and inside the video', () => {
    const {storyboard, props} = preview();
    for (const tile of sheetTiles(storyboard, props)) {
      const scene = props.scenes.find((candidate) => tile.label.startsWith(`${candidate.id} `))!;
      expect(tile.frame, tile.label).toBeGreaterThanOrEqual(scene.from);
      expect(tile.frame, tile.label).toBeLessThan(scene.from + scene.durationInFrames);
      expect(tile.frame).toBeLessThan(props.durationInFrames!);
    }
    // A cue on the closing word of a scene is looked at on the scene's last frame, not on the next scene's first.
    const late = longStoryboard();
    late.scenes[2]!.narration.en = late.scenes[2]!.narration.en.replace('mostly {calm}idle.', 'mostly idle{calm}.');
    fs.writeFileSync(storyboardPath(TOPIC, 'short3'), JSON.stringify(late));
    const again = preview();
    const works = again.props.scenes[2]!;
    const calm = sheetTiles(again.storyboard, again.props).find((tile) => tile.label === 'one-works {calm}')!;
    expect(calm.frame).toBeLessThanOrEqual(works.from + works.durationInFrames - 1);
    expect(calm.frame).toBeGreaterThan(works.from + works.durationInFrames - 1 - 40);
  });

  it('are the frames asked for when frames are asked for, each named by its scene and the last cue fired by then', () => {
    const {storyboard, props} = preview();
    const hook = props.scenes[0]!;
    const steps = hook.visual.type === 'diagram' ? hook.visual.steps : [];
    const ask = props.scenes[4]!;
    expect(sheetTiles(storyboard, props, [0, steps[1]!.frame, steps[1]!.frame + 3, ask.from + 40, 999_999])).toEqual([
      {frame: 0, label: 'hook'},
      {frame: steps[1]!.frame, label: 'hook {day}'},
      {frame: steps[1]!.frame + 3, label: 'hook {day}'},
      {frame: ask.from + 40, label: 'ask @start'},
      {frame: props.durationInFrames! - 1, label: 'outro @start'},
    ]);
  });

  it('are cut for a 59-second storyboard as well', () => {
    const {storyboard, props} = previewOf(TOPIC, 'en', project.config, {episode: 1});
    const tiles = sheetTiles(storyboard, props);
    expect(tiles.length).toBeGreaterThan(10);
    for (const tile of tiles) expect(tile.frame).toBeLessThan(1770);
    expect(tiles[0]!.label).toMatch(/^[a-z][a-z0-9_-]* (\{[a-z][a-z0-9_-]*\}|@\S+)$/);
  });
});

describe('the stills command, asked for sheets', () => {
  const run = async (request: StillsRequest) => {
    const stillsDrawn: Array<{frames: number[]; folder: string}> = [];
    const sheetsDrawn: Array<{props: RenderProps; tiles: readonly SheetTile[]; folder: string}> = [];
    const lines: string[] = [];
    const files = await stills(TOPIC, request, project.config, 1, {
      renderStills: async (_props, frames, folder) => {
        stillsDrawn.push({frames, folder});
        return frames.map((frame) => path.join(folder, `frame-${frame}.png`));
      },
      renderSheets: async (props, tiles, folder) => {
        sheetsDrawn.push({props, tiles, folder});
        const perSheet = SHEET_GRID.columns * SHEET_GRID.rows;
        return Array.from({length: Math.ceil(tiles.length / perSheet)}, (_, index) => path.join(folder, `sheet-${index + 1}.png`));
      },
      log: (line) => lines.push(line),
    });
    return {files, stillsDrawn, sheetsDrawn, lines};
  };

  it('draws a tile after every cue, a dozen to a sheet, into the sheets folder of the format', async () => {
    const {files, stillsDrawn, sheetsDrawn, lines} = await run({language: 'en', format: 'short3', sheet: true});
    expect(stillsDrawn).toEqual([]);
    expect(sheetsDrawn).toHaveLength(1);
    const {props, tiles, folder} = sheetsDrawn[0]!;
    expect(props.format).toBe('short3');
    expect(folder).toBe(outputPaths(TOPIC, 'en', 'final', 'short3').sheets);
    expect(SHEET_GRID).toEqual({columns: 4, rows: 3});
    expect(files).toHaveLength(Math.ceil(tiles.length / 12));
    expect(lines).toContain(`${tiles.length} frames on ${files.length} sheets: one 12 frames after every cue.`);
    expect(lines.at(-1)).toMatch(/^Timing: estimate\. /);
    // Every scene is still listed with its frames, so that a frame can be asked for by number.
    expect(lines.filter((line) => /^\S+ \(diagram\): frames \d+-\d+, steps at /.test(line))).toHaveLength(13);
  });

  it('tiles the frames asked for when frames are asked for', async () => {
    const {files, sheetsDrawn, lines} = await run({language: 'en', format: 'short3', sheet: true, frames: [0, 1500, 4400]});
    expect(sheetsDrawn[0]!.tiles.map((tile) => tile.frame)).toEqual([0, 1500, 4400]);
    expect(files).toHaveLength(1);
    expect(lines).toContain('3 frames on 1 sheet.');
  });

  it('draws single frames as before when no sheet is asked for, in either format', async () => {
    const long = await run({language: 'en', format: 'short3', frames: [10, 4000]});
    expect(long.sheetsDrawn).toEqual([]);
    expect(long.stillsDrawn).toEqual([{frames: [10, 4000], folder: outputPaths(TOPIC, 'en', 'final', 'short3').stills}]);
    const short = await run({language: 'en'});
    expect(short.sheetsDrawn).toEqual([]);
    expect(short.stillsDrawn).toHaveLength(1);
    expect(short.stillsDrawn[0]!.folder).toBe(outputPaths(TOPIC, 'en').stills);
    expect(short.stillsDrawn[0]!.frames.every((frame) => frame < 1770)).toBe(true);
    // The command line names the default format when none is given: the same frames.
    expect((await run({language: 'en', format: 'short59'})).stillsDrawn).toEqual(short.stillsDrawn);
  });

  it('says so when sheets are asked of something that cannot draw them', async () => {
    await expect(stills(TOPIC, {language: 'en', sheet: true}, project.config, 1, {renderStills: async () => [], log: () => {}})).rejects.toThrow(/Contact sheets were asked for/);
  });
});

describe('checking a storyboard file to draw frames of it', () => {
  it('takes a file of either version for what it is', () => {
    const long = checkPreviewFileOfAnyFormat(JSON.parse(fs.readFileSync(FIXTURE, 'utf8')), 'en', project.config);
    expect(long.ok).toBe(true);
    expect(long.storyboard!.schemaVersion).toBe(2);
    const short = checkPreviewFileOfAnyFormat(sampleStoryboard(), 'en', project.config);
    expect(short.ok).toBe(true);
    expect(short.storyboard!.schemaVersion).toBe(1);
    expect(short.issues).toEqual(checkPreviewFile(sampleStoryboard(), 'en', project.config).issues);
    // The check of 59-second files is what it was: a 3-minute file is not one.
    expect(checkPreviewFile(JSON.parse(fs.readFileSync(FIXTURE, 'utf8')), 'en', project.config).ok).toBe(false);
  });
});
