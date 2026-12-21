/**
 * Making a lesson (src/pipeline/lesson.ts): it refuses before anything is rendered when a chapter has no take for its
 * words, it cannot reach the voice service at all, and from recorded takes it makes the voice, the caption track, the
 * post text and the report a lesson is delivered with, every stage handed the one length its plan gave it. Takes are
 * generated tones with a made-up alignment, as in tests/tts/long-take.test.ts; the mix, the render, the mux and the
 * gate are stand-ins (tests/render/lesson-verify.test.ts runs the real ones).
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {readWavMono, writeWav} from '../../src/audio/pcm';
import {FPS, SAMPLE_RATE} from '../../src/core/constants';
import type {LessonProps} from '../../src/core/lesson';
import {clipFrameAt} from '../../src/core/photo';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {LessonCutError, LessonTakeError, lessonPaths, produceLesson, type LessonReport, type LessonStages} from '../../src/pipeline/lesson';
import {PATHS, ROOT} from '../../src/pipeline/paths';
import {narrationRequest, takeCacheKey, type Alignment} from '../../src/tts/cache';
import {storyboardNarrator} from '../../src/tts/persona';
import {buildNarrationScript} from '../../src/tts/take';
import {scratchProject, testConfig, type ScratchProject} from './project';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const fixture = (name: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'shorts3', `${name}.json`), 'utf8')));
/**
 * The three Shorts of the test lesson: the two version 2 fixtures, and the first again under a topic of its own,
 * its close said a little differently so that it is a narration, and a take, of its own.
 */
const again = fixture('load-balancing');
again.scenes.at(-1)!.narration.en = `${again.scenes.at(-1)!.narration.en} See you again.`;
const SHORTS = [fixture('load-balancing'), fixture('every-picture'), {...again, topicId: 'load-balancing-again', title: 'Balancing Again'}];
const LESSON = {id: 'test-lesson', title: 'Load balancing, the big picture', topics: SHORTS.map((short) => short.topicId)};

let project: ScratchProject;

/** A project of its own, with the three storyboards and the lesson. With no bed: generating one is slow, and one test does. */
function setUp(music: 'pad' | 'none' = 'none'): void {
  project = scratchProject();
  project.config.audio.music = music;
  fs.mkdirSync(PATHS.shorts3, {recursive: true});
  for (const short of SHORTS) fs.writeFileSync(path.join(PATHS.shorts3, `${short.topicId}.json`), `${JSON.stringify(short, null, 2)}\n`);
  fs.writeFileSync(PATHS.lessons, JSON.stringify({lessons: [LESSON]}));
}

/** Stand-ins for the stages, which record what each was handed. The render, mix and mux write small files. */
function stagesFor(): {stages: LessonStages; calls: string[]; handed: {mix: unknown[]; render: LessonProps[]; mux: unknown[][]; verify: unknown[][]; stills: unknown[][]}} {
  const calls: string[] = [];
  const handed = {mix: [] as unknown[], render: [] as LessonProps[], mux: [] as unknown[][], verify: [] as unknown[][], stills: [] as unknown[][]};
  return {
    calls,
    handed,
    stages: {
      checkMusic: async () => {
        calls.push('music');
      },
      mixTrack: async (options) => {
        calls.push('mix');
        handed.mix.push(options);
        fs.writeFileSync(options.output, 'mix');
        return {integratedLufs: -14, truePeakDb: -1.5, normalization: 'linear', samples: options.totalSamples ?? 0};
      },
      renderLesson: async (props, output) => {
        calls.push('render');
        handed.render.push(props);
        fs.writeFileSync(output, 'frames');
      },
      renderLessonStills: async (props, frames, dir) => {
        calls.push('stills');
        handed.stills.push([props, frames, dir]);
        return frames.map((frame) => path.join(dir, `frame-${frame}.png`));
      },
      renderLessonThumbnail: async (_props, output) => {
        calls.push('thumbnail');
        fs.mkdirSync(path.dirname(output), {recursive: true});
        fs.writeFileSync(output, 'png');
        return output;
      },
      muxShort: async (...args) => {
        calls.push('mux');
        handed.mux.push(args);
        fs.writeFileSync(args[2], 'video');
      },
      verifyShort: async (file, options) => {
        calls.push('verify');
        handed.verify.push([file, options]);
        return {ok: true, file, checks: [], durationSeconds: 0, frames: options?.frames ?? 0, integratedLufs: -14, truePeakDb: -1.5};
      },
    },
  };
}

/**
 * Leave in the take cache what a produce run of a Short leaves there: its narration, said at `cps` characters a
 * second with a pause between scenes, as a tone while it speaks, with its alignment and the request it was made for.
 * `words` records the take as made for other words; `runOn` names a scene whose voice runs on into the next one,
 * through the pause the alignment still has between them. `lags` names a scene after which the alignment lags the
 * voice, as ElevenLabs' does at a pause: the scene is silent for its last `seconds` as aligned, and the next one is
 * heard from where the scene's last letter ends as aligned, through the whole pause the alignment has before it.
 */
function record(short: StoryboardV2, cps: number, {words, runOn, lags}: {words?: string; runOn?: string; lags?: {scene: string; seconds: number}} = {}): string {
  const config = project.config;
  const script = buildNarrationScript(short, 'en');
  const request = narrationRequest(script.text, 'en', storyboardNarrator(config, short, 'en'), config);
  const characters = Array.from(script.text);
  const starts: number[] = [];
  const ends: number[] = [];
  let clock = 0.15;
  characters.forEach((char, index) => {
    const length = char === '\n' ? (characters[index - 1] === '\n' ? 0 : 0.5) : 1 / cps;
    starts.push(clock);
    clock += length;
    ends.push(clock);
  });
  const track = new Float32Array(Math.round((clock + 0.4) * SAMPLE_RATE));
  script.scenes.forEach((scene, index) => {
    const next = script.scenes[index + 1];
    const id = short.scenes[index]!.id;
    const lagged = lags !== undefined && index > 0 && short.scenes[index - 1]!.id === lags.scene;
    // Heard from the end of the last letter of the scene before as aligned: through the whole gap its Short is cut in.
    const lastLetter = (end: number): number => {
      let at = end - 1;
      while (at > 0 && !/[\p{L}\p{N}]/u.test(characters[at]!)) at--;
      return at;
    };
    const from = lagged ? ends[lastLetter(script.scenes[index - 1]!.end)]! : starts[scene.start]!;
    const until = id === runOn && next ? starts[next.start]! : ends[scene.end - 1]! - (id === lags?.scene ? lags.seconds : 0);
    for (let i = Math.round(from * SAMPLE_RATE); i < Math.round(until * SAMPLE_RATE); i++) track[i] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE);
  });
  const folder = path.join(PATHS.ttsCache, takeCacheKey(request));
  // A WAV is read as a take as an MP3 is: ffmpeg reads what the bytes are.
  writeWav(path.join(folder, 'take.mp3'), [track]);
  fs.writeFileSync(path.join(folder, 'alignment.json'), JSON.stringify({characters, starts, ends} satisfies Alignment));
  fs.writeFileSync(path.join(folder, 'request.json'), JSON.stringify({...request, text: words ?? request.text}));
  return folder;
}

const made = (voice: 'cached' | 'silent', stages: LessonStages, extra: {topics?: string[]; frames?: number[]} = {}) =>
  produceLesson({lessonId: LESSON.id, language: 'en', config: project.config, voice, ...extra}, stages);

/**
 * The project's channel read in English by the owner's voice as config/channel.json plays it (0.98 as recorded, 1.05
 * while it teaches, its ending as recorded), which video 1 remade (tests/fixtures/shorts3/the-template.json) is written
 * for: its budget is held by how that voice's takes played (21 December 2026), and the stock voice of the tests says it
 * in too long a video. The older fixtures are written for the stock voice.
 */
function readByTheOwner(): void {
  project.config.voice.voices.en = {...project.config.voice.voices.en!, pace: 0.98, tempo: 1.05, endingTempo: 1};
  project.writeConfig(project.config);
}

describe('a lesson and the takes it is cut from', () => {
  beforeEach(() => setUp());
  afterEach(() => project.remove());

  it('refuses before anything is decoded, written or rendered when a chapter has no take, naming every such chapter', async () => {
    record(SHORTS[0]!, 14);
    const {stages, calls} = stagesFor();
    let thrown: unknown;
    try {
      await made('cached', stages);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(LessonTakeError);
    const message = (thrown as Error).message;
    expect(message).toMatch(/never records one\. 2 chapters have no take/);
    expect(message).toContain('chapter 2 (every-picture): no take is recorded for its English narration as it is now');
    expect(message).toContain('chapter 3 (load-balancing-again)');
    expect(message).toContain('npm run yts -- produce every-picture --format short3 -l en');
    expect(message).not.toContain('chapter 1');
    expect(message).toContain('Nothing was rendered');
    expect(calls).toEqual([]);
    expect(fs.existsSync(path.join(PATHS.out, 'lessons'))).toBe(false);
  });

  it('refuses a take that was recorded for other words', async () => {
    for (const short of SHORTS) record(short, 14);
    record(SHORTS[1]!, 14, {words: 'Other words than the narration has now.'});
    const {stages, calls} = stagesFor();
    await expect(made('cached', stages)).rejects.toThrow(/chapter 2 \(every-picture\): the take in .* was recorded for other words/);
    expect(calls).toEqual([]);
  });

  it('refuses a take of a narration edited since: the edited words have no take', async () => {
    for (const short of SHORTS) record(short, 14);
    const edited = structuredClone(SHORTS[2]!);
    edited.scenes[3]!.narration.en = `${edited.scenes[3]!.narration.en} Really.`;
    fs.writeFileSync(path.join(PATHS.shorts3, `${edited.topicId}.json`), JSON.stringify(edited));
    const {stages, calls} = stagesFor();
    await expect(made('cached', stages)).rejects.toThrow(/chapter 3 \(load-balancing-again\): no take is recorded/);
    expect(calls).toEqual([]);
  });

  it('refuses, before anything is written or rendered, a take that still sounds where a scene it leaves out is cut', async () => {
    for (const short of SHORTS.slice(0, 2)) record(short, 14);
    // The third chapter leaves its subscribe line out, and in its take that line runs on into the next scene.
    record(SHORTS[2]!, 14, {runOn: 'ask'});
    const {stages, calls} = stagesFor();
    let thrown: unknown;
    try {
      await made('cached', stages);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(LessonCutError);
    const message = (thrown as Error).message;
    expect(message).toMatch(/only where they are silent, and one cut would fall where a take still sounds/);
    expect(message).toMatch(/chapter 3 \(load-balancing-again\), where it leaves out "ask": its take is at -\d+ dBFS within 20 ms of \d+\.\d\d s, and nowhere in the pause round it, from \d+\.\d\d s \(the start of the last word before it\) to \d+\.\d\d s \(the first word after it\), is it silent\./);
    expect(message).not.toContain('chapter 1');
    expect(message).toContain('Nothing was rendered');
    expect(calls).toEqual([]);
    expect(fs.existsSync(path.join(PATHS.out, 'lessons'))).toBe(false);
    // The same Short as the first chapter, where it keeps the line, is no trouble: its take plays through there.
    const {stages: again} = stagesFor();
    await expect(made('cached', again, {topics: ['load-balancing-again']})).resolves.toMatchObject({plan: {chapters: [{dropped: []}]}});
  }, 60_000);

  it('moves a cut its Short puts on a sound into the silence of the same pause, and keeps every word on its audio', async () => {
    for (const short of SHORTS.slice(0, 2)) record(short, 14);
    // The third chapter leaves its subscribe line out, and in its take the alignment lags the voice after that line:
    // the line falls silent a quarter of a second before its alignment ends, and the next scene is heard through the
    // whole pause the alignment has before it, so its Short's plan cuts on the start of the next scene's voice.
    const ask = SHORTS[2]!.scenes.findIndex((scene) => scene.id === 'ask');
    record(SHORTS[2]!, 14, {lags: {scene: 'ask', seconds: 0.25}});
    const {stages, calls} = stagesFor();
    const result = await made('cached', stages);
    expect(calls).toEqual(['mix', 'render', 'mux', 'verify', 'thumbnail']);
    const report = JSON.parse(fs.readFileSync(lessonPaths(LESSON.id, 'final').report, 'utf8')) as LessonReport;
    const [before, after] = report.chapters[2]!.splices;
    // The cut before the line was silent and stays; the one after it is moved back into the quarter second of silence.
    expect(before!.moved).toBeUndefined();
    expect(after!.moved).toBeDefined();
    expect(after!.moved!.peakDb).toBeGreaterThan(-50);
    expect(after!.peakDb).toBeLessThanOrEqual(-50);
    expect(after!.take).toBeLessThan(after!.moved!.from);
    // Moved within the pause: the alignment's half-second gap and the quarter second of silence before it.
    expect(after!.moved!.from - after!.take).toBeLessThan(0.75);
    expect(result.warnings.some((warning) => /load-balancing-again: the cut where it leaves out "ask" is at \d+\.\d\d s of its take, not at \d+\.\d\d s/.test(warning))).toBe(true);
    // The lesson plays the take from the moved cut, and the voice track is silent where it joins the stretches.
    const chapter = result.plan.chapters[2]!;
    expect(chapter.placements[ask]!.sourceStart).toBeCloseTo(after!.take, 3);
    const voice = readWavMono(lessonPaths(LESSON.id, 'final').voice)!;
    const join = Math.round((chapter.placements[ask]!.timelineStart + chapter.from / FPS) * SAMPLE_RATE);
    expect(Math.max(...voice.subarray(join - 960, join + 960).map(Math.abs))).toBeLessThan(10 ** (-50 / 20));
    // Every word the chapter keeps after the cut is said over its own audio: the take under its start is the tone of
    // the scene it belongs to, as it is in its Short.
    const placement = chapter.placements[ask]!;
    const first = chapter.timing.scenes[ask]!.words[0]!;
    const heard = Math.round((first.start + chapter.from / FPS + 0.05) * SAMPLE_RATE);
    expect(Math.max(...voice.subarray(heard, heard + 960).map(Math.abs))).toBeGreaterThan(0.1);
    expect(placement.sourceStart + (first.start - placement.timelineStart)).toBeGreaterThan(after!.take);
  }, 60_000);

  it('cannot reach the voice service: nothing it loads is the code that records a take', () => {
    // Every module the lesson's code loads, followed through its imports. A type-only import loads nothing.
    const reached = new Set<string>();
    const packages = new Set<string>();
    const visit = (file: string): void => {
      if (reached.has(file)) return;
      reached.add(file);
      const source = fs.readFileSync(file, 'utf8');
      const specifiers = [
        ...Array.from(source.matchAll(/^\s*(?:import|export)\s+(?!type\s)[^'";]*?\sfrom\s+['"]([^'"]+)['"]/gms), (match) => match[1]!),
        ...Array.from(source.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm), (match) => match[1]!),
        ...Array.from(source.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g), (match) => match[1]!),
      ];
      for (const specifier of specifiers) {
        if (!specifier.startsWith('.')) {
          packages.add(specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/'));
          continue;
        }
        const base = path.resolve(path.dirname(file), specifier);
        const found = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
        if (!found) throw new Error(`${file} imports ${specifier}, which was not found`);
        if (/\.tsx?$/.test(found)) visit(found);
      }
    };
    visit(path.join(ROOT, 'src', 'pipeline', 'lesson.ts'));
    visit(path.join(ROOT, 'src', 'pipeline', 'config.ts'));
    // What the lesson command of the command line loads, beyond those.
    const cli = fs.readFileSync(path.join(ROOT, 'src', 'cli.ts'), 'utf8');
    const command = cli.slice(cli.indexOf(".command('lesson')"), cli.indexOf('program', cli.indexOf(".command('lesson')")));
    const loads = Array.from(command.matchAll(/import\(\s*'([^']+)'\s*\)/g), (match) => match[1]!);
    expect(loads.sort()).toEqual(['./pipeline/config', './pipeline/lesson', './render/verify']);
    for (const load of loads) visit(path.join(ROOT, 'src', `${load}.ts`));

    const modules = [...reached].map((file) => path.relative(ROOT, file));
    expect(modules).toContain(path.join('src', 'tts', 'cache.ts'));
    expect(modules).toContain(path.join('src', 'render', 'render.ts'));
    expect(modules).not.toContain(path.join('src', 'tts', 'elevenlabs.ts'));
    expect(modules).not.toContain(path.join('src', 'tts', 'narrate.ts'));
    expect([...packages]).not.toContain('@elevenlabs/elevenlabs-js');
    // And the module that does record takes is the one that loads the voice service's SDK.
    expect(fs.readFileSync(path.join(ROOT, 'src', 'tts', 'elevenlabs.ts'), 'utf8')).toContain("from '@elevenlabs/elevenlabs-js'");
  });
});

describe.skipIf(!hasFfmpeg)('a lesson made from its recorded takes', () => {
  // One lesson, made once from three recorded takes, in a channel whose English voice is a clone, with its bed.
  let result: Awaited<ReturnType<typeof produceLesson>>;
  let recorded: ReturnType<typeof stagesFor>;
  let folders: string[];
  beforeAll(async () => {
    setUp('pad');
    project.config.voice.voices.en = {...project.config.voice.voices.en, clone: true};
    // Faster than a person speaks, so the lesson, and its bed, are quick to make.
    folders = SHORTS.map((short) => record(short, 20));
    recorded = stagesFor();
    result = await made('cached', recorded.stages);
  }, 300_000);
  afterAll(() => project.remove());

  it('lays each chapter\'s take into one voice track, and hands every stage the length its plan gave it', () => {
    const {calls, handed} = recorded;
    const out = lessonPaths(LESSON.id, 'final');
    expect(calls).toEqual(['mix', 'render', 'mux', 'verify', 'thumbnail']);
    const frames = result.plan.length.frames;
    expect(result.plan.length.samples).toBe(frames * 1600);

    // The voice: exactly the lesson's samples, each chapter's take laid where its plan put it, silent under every card.
    const voice = readWavMono(out.voice)!;
    expect(voice.length).toBe(frames * 1600);
    for (const chapter of result.plan.chapters.slice(1)) {
      const card = chapter.card!;
      expect(Math.max(...voice.subarray(card.from * 1600, (card.from + card.durationInFrames) * 1600).map(Math.abs))).toBe(0);
    }
    // No splice clicks: where two stretches of the take meet, the track does not jump, whether they followed each
    // other in the take or a scene left out was between them (the subscribe line of the second and third chapters).
    let joins = 0;
    let splices = 0;
    for (const chapter of result.plan.chapters) {
      chapter.placements.forEach((placement, index) => {
        if (index === 0) return;
        const at = Math.round((placement.timelineStart + chapter.from / FPS) * SAMPLE_RATE);
        for (let i = at - 3; i <= at + 3; i++) expect(Math.abs(voice[i]! - voice[i - 1]!)).toBeLessThan(0.02);
        joins++;
        if (Math.abs(placement.sourceStart - chapter.placements[index - 1]!.sourceEnd) > 1e-9) splices++;
      });
    }
    expect(joins).toBe(result.plan.chapters.reduce((count, chapter) => count + chapter.placements.length - 1, 0));
    expect(splices).toBe(2);

    // The bed is the lesson's own, exactly as long; the mix, the picture, the mux and the gate all take the one length.
    expect(handed.mix).toEqual([expect.objectContaining({voice: out.voice, music: out.music, output: out.mix, totalSamples: frames * 1600})]);
    expect(readWavMono(out.music)!.length).toBe(frames * 1600);
    expect(handed.render).toHaveLength(1);
    expect(handed.render[0]).toMatchObject({format: 'lesson', width: 1920, height: 1080, durationInFrames: frames, title: LESSON.title});
    expect(handed.mux).toEqual([[out.silentVideo, out.mix, out.video, {frames, seconds: frames / FPS, samples: frames * 1600}]]);
    expect(handed.verify).toEqual([[out.video, {deep: true, format: 'lesson', frames}]]);
  });

  it('records which scenes each chapter kept and left out, and the take it was cut from', () => {
    const report = JSON.parse(fs.readFileSync(lessonPaths(LESSON.id, 'final').report, 'utf8')) as LessonReport;
    expect(report).toMatchObject({lessonId: LESSON.id, title: LESSON.title, format: 'lesson', voice: 'cached', topics: LESSON.topics, ownTopics: true, frames: result.plan.length.frames, template: 'sketch'});
    expect(report.chapters.map((chapter) => [chapter.number, chapter.topicId, chapter.dropped])).toEqual([
      [1, 'load-balancing', ['next', 'outro']],
      [2, 'every-picture', ['ask', 'next', 'outro']],
      [3, 'load-balancing-again', ['ask']],
    ]);
    // Where each chapter joins its take to something else than the take has there, the take is silent: after the
    // recap where the first leaves its close out, round the subscribe line the second and third leave out, and after
    // the second's recap.
    expect(report.chapters.map((chapter) => chapter.splices.map((splice) => splice.why))).toEqual([
      ['where it leaves out "next", "outro"'],
      ['where it leaves out "ask"', 'where it leaves out "ask"', 'where it leaves out "next", "outro"'],
      ['where it leaves out "ask"', 'where it leaves out "ask"'],
    ]);
    for (const chapter of report.chapters) for (const splice of chapter.splices) expect(splice.peakDb).toBeLessThanOrEqual(-50);
    report.chapters.forEach((chapter, index) => {
      expect(chapter.take!.folder).toBe(path.relative(PATHS.root, folders[index]!));
      expect(chapter.take!.key).toBe(path.basename(folders[index]!));
      expect(chapter.take!.tempo).toBe(1);
      expect(chapter.storyboard).toBe(path.join('content', 'shorts3', `${LESSON.topics[index]}.json`));
      expect(chapter.frames).toBe(result.plan.chapters[index]!.durationInFrames);
      expect(chapter.startSeconds).toBe(index === 0 ? 0 : chapter.card!.from / FPS);
    });
    expect(report.captions).toBe(`${LESSON.id}.srt`);
    expect(report.post).toBe(`${LESSON.id}.txt`);
  });

  it('writes one caption track of the kept scenes, each at its chapter\'s place', () => {
    const srt = fs.readFileSync(result.captions!, 'utf8');
    const lines = srt.split('\n');
    // The subscribe line of the fixtures is said once, in the first chapter; the close once, at the very end.
    expect(srt.match(/subscribe/gi)).toHaveLength(2);
    expect(srt).toContain('See you again.');
    const numbers = lines.filter((line) => /^\d+$/.test(line)).map(Number);
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
    const stamp = (text: string): number => {
      const [h, m, rest] = text.split(':');
      return Number(h) * 3600 + Number(m) * 60 + Number(rest!.replace(',', '.'));
    };
    const cues = lines.filter((line) => line.includes(' --> ')).map((line) => line.split(' --> ').map(stamp) as [number, number]);
    for (let i = 1; i < cues.length; i++) expect(cues[i]![0]).toBeGreaterThanOrEqual(cues[i - 1]![1]);
    // Nothing is captioned while a card is up.
    for (const chapter of result.plan.chapters.slice(1)) {
      const from = chapter.card!.from / FPS;
      const to = chapter.from / FPS;
      expect(cues.filter(([start, end]) => end > from + 1e-3 && start < to - 1e-3)).toEqual([]);
    }
  });

  it('writes a post text with the chapter list at each chapter\'s true start, and the altered content label of a cloned voice', () => {
    const text = fs.readFileSync(result.post!, 'utf8');
    const [first, second, third] = result.plan.chapters;
    const stamp = (frame: number): string => `${Math.floor(frame / FPS / 60)}:${String(Math.floor(frame / FPS) % 60).padStart(2, '0')}`;
    expect(first!.card).toBeNull();
    expect(second!.card!.from % FPS).toBe(0);
    expect(text).toContain(`Chapters\n0:00 Load Balancing\n${stamp(second!.card!.from)} Load Balancing\n${stamp(third!.card!.from)} Balancing Again\n`);
    expect(text).toMatch(/^TITLE\nLoad balancing, the big picture: 3 topics in one lesson\n/);
    expect(text).toContain('- Altered content: Yes (the voice is an AI clone of yours).');
    // Widescreen, a regular YouTube video, never vertical.
    expect(text).toContain('widescreen (1920x1080), a regular YouTube video, not a Short');
    expect(text).not.toContain('1080x1920');
    expect(text).not.toContain('vertical');
    // Its thumbnail beside it, and the end screen over the seconds the lesson keeps calm for it, in the right half.
    expect(text).toContain('- Thumbnail: upload thumbnail.png (1280x720)');
    expect(text).toMatch(/- End screen: .* over the last 20 seconds, and place the boxes in the right half of the frame/);
    expect(result.thumbnail).toBe(path.join(path.dirname(result.post!), 'thumbnail.png'));
    expect(fs.existsSync(result.thumbnail)).toBe(true);
    expect(text).not.toContain('a trial');
  });
});

describe('a lesson without a voice, or of other topics', () => {
  beforeEach(() => setUp());
  afterEach(() => project.remove());

  it('makes a free preview from the text alone, in a folder of its own, with nothing to upload', async () => {
    const {stages, calls, handed} = stagesFor();
    const result = await made('silent', stages);
    const out = lessonPaths(LESSON.id, 'preview');
    expect(result.video).toBe(out.video);
    expect(path.relative(PATHS.root, out.dir)).toBe(path.join('out', 'lessons', LESSON.id, 'preview'));
    expect(result.captions).toBeNull();
    // With no bed, nothing is mixed: the track is silence of the lesson's length. The gate is the structural one.
    expect(calls).toEqual(['render', 'mux', 'verify', 'thumbnail']);
    expect(readWavMono(out.mix)!.length).toBe(result.plan.length.samples);
    expect(handed.verify).toEqual([[out.video, {deep: false, format: 'lesson', frames: result.plan.length.frames}]]);
    expect(fs.readFileSync(out.post, 'utf8')).toContain('This is a preview without a voice. It is not for upload.');
    expect((JSON.parse(fs.readFileSync(out.report, 'utf8')) as LessonReport).chapters.map((chapter) => chapter.take)).toEqual([null, null, null]);
    expect(fs.existsSync(lessonPaths(LESSON.id, 'final').report)).toBe(false);
  });

  it('can be made of other topics, or storyboard files, to try it before all of its storyboards exist', async () => {
    fs.rmSync(path.join(PATHS.shorts3, 'every-picture.json'));
    const {stages} = stagesFor();
    await expect(made('silent', stages)).rejects.toThrow(/No 3-minute Short storyboard for "every-picture".*name the ones to make it of with --topics/);
    const file = path.join(ROOT, 'tests', 'fixtures', 'shorts3', 'every-picture.json');
    const result = await made('silent', stages, {topics: ['load-balancing', file]});
    expect(result.plan.chapters.map((chapter) => chapter.topicId)).toEqual(['load-balancing', 'every-picture']);
    const report = JSON.parse(fs.readFileSync(result.report ? lessonPaths(LESSON.id, 'preview').report : '', 'utf8')) as LessonReport;
    expect(report.ownTopics).toBe(false);
    // A file outside the project is recorded where it is.
    expect(report.chapters[1]!.storyboard).toBe(file);
  });

  it('can be made of Shorts on the template of 14 December, with a why scene and no agenda', async () => {
    const {stages, handed} = stagesFor();
    readByTheOwner();
    const file = path.join(ROOT, 'tests', 'fixtures', 'shorts3', 'the-template.json');
    // Two of them, video 1 remade and a copy of it under a topic of its own, both read by the owner's voice.
    const again = path.join(PATHS.root, 'what-is-mcp-again.json');
    fs.writeFileSync(again, JSON.stringify({...JSON.parse(fs.readFileSync(file, 'utf8')), topicId: 'what-is-mcp-again'}));
    const result = await made('silent', stages, {topics: [file, again]});
    expect(result.plan.chapters.map((chapter) => chapter.topicId)).toEqual(['what-is-mcp', 'what-is-mcp-again']);
    const why = fixture('the-template').scenes.find((scene) => scene.role === 'why')!.id;
    expect(result.plan.chapters[0]!.kept).toContain(why);
    expect(handed.render[0]!.chapters[0]!.video.scenes.some((scene) => scene.role === 'why')).toBe(true);
  });

  it('names no command that records a chapter made from a storyboard file, which no command records', async () => {
    const {stages, calls} = stagesFor();
    // A file of the same topic as a storyboard of content/shorts3: making that Short would record the other file.
    const file = path.join(ROOT, 'tests', 'fixtures', 'shorts3', 'every-picture.json');
    let thrown: unknown;
    try {
      await made('cached', stages, {topics: [file, 'load-balancing']});
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(LessonTakeError);
    const message = (thrown as Error).message;
    expect(message).toContain(`chapter 1 (every-picture): no take is recorded for its English narration as it is now`);
    expect(message).toContain(`It was made from ${file}, which is not a storyboard of content/shorts3`);
    expect(message).toContain('Try the lesson without a voice (--silent)');
    expect(message).not.toContain('produce every-picture');
    // The topic of content/shorts3 is still told how its take is recorded.
    expect(message).toContain('chapter 2 (load-balancing)');
    expect(message).toContain('npm run yts -- produce load-balancing --format short3 -l en');
    // So is a chapter named by the path of its own storyboard in content/shorts3, which is the one produce records.
    await expect(made('cached', stages, {topics: [path.join(PATHS.shorts3, 'every-picture.json')]})).rejects.toThrow(/npm run yts -- produce every-picture --format short3 -l en/);
    expect(calls).toEqual([]);
  });

  it('puts a voiced lesson of other topics in a folder of its own, where it never stands for the lesson', async () => {
    record(SHORTS[0]!, 16);
    const {stages} = stagesFor();
    const result = await made('cached', stages, {topics: ['load-balancing', 'load-balancing']});
    expect(path.relative(PATHS.root, result.video!)).toBe(path.join('out', 'lessons', LESSON.id, 'trial', `${LESSON.id}.trial.mp4`));
    expect(fs.readFileSync(result.post!, 'utf8')).toContain('a trial, not the lesson to post');
    // The same Short twice: the subscribe line in the first chapter only, the close in the second only.
    expect(result.plan.chapters.map((chapter) => chapter.dropped)).toEqual([['next', 'outro'], ['ask']]);
  }, 60_000);

  it('makes a lesson of one Short, that Short whole, and says YouTube makes no chapter list of it', async () => {
    const {stages, handed} = stagesFor();
    const result = await made('silent', stages, {topics: ['every-picture']});
    expect(result.plan.chapters.map((chapter) => [chapter.topicId, chapter.card, chapter.dropped])).toEqual([['every-picture', null, []]]);
    expect(handed.render[0]!.durationInFrames).toBe(result.plan.length.frames);
    expect(handed.render[0]!.chapters).toHaveLength(1);
    const post = fs.readFileSync(result.post!, 'utf8');
    expect(post).toContain('Chapters\n0:00 ');
    expect(result.warnings).toContain('YouTube will make no chapters of this video: YouTube makes a chapter list of 3 chapters or more; this has 1.');
  });

  it('only draws the frames asked for, and writes nothing else', async () => {
    const {stages, calls, handed} = stagesFor();
    const result = await made('silent', stages, {frames: [0, 120, 999_999]});
    expect(calls).toEqual(['stills', 'thumbnail']);
    expect(handed.stills[0]![1]).toEqual([0, 120, result.plan.length.frames - 1]);
    expect(result.video).toBeNull();
    expect(fs.existsSync(lessonPaths(LESSON.id, 'preview').report)).toBe(false);
  });

  it.skipIf(!hasFfmpeg)('measures the clips its chapters play, so that a looping clip loops and a short one holds its last frame', async () => {
    // The first chapter opens on a 1 s looping clip; the lesson draws it as its Short does.
    const short = structuredClone(SHORTS[0]!);
    short.scenes[0]!.photo = {src: 'loop.mp4', loop: true};
    fs.writeFileSync(path.join(PATHS.shorts3, `${short.topicId}.json`), `${JSON.stringify(short, null, 2)}\n`);
    const photos = path.join(PATHS.root, 'public', 'photos', short.topicId);
    fs.mkdirSync(photos, {recursive: true});
    const madeClip = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30:duration=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(photos, 'loop.mp4')]);
    expect(madeClip.status).toBe(0);
    const {stages, handed} = stagesFor();
    await made('silent', stages, {frames: [0, 45]});
    const props = handed.stills[0]![0] as LessonProps;
    const photo = props.chapters[0]!.video.scenes[0]!.photo!;
    expect(photo).toMatchObject({video: true, loop: true, clipFrames: 30});
    // Half a second past its end it is half a second in again, not asked for a frame it does not have.
    expect(clipFrameAt(45, photo.clipFrames, photo.loop)).toBe(15);
  });
});

describe('the MCP day as content/lessons.json plans it, before its videos 2 and 3 are written', () => {
  beforeEach(() => {
    project = scratchProject();
    project.config.audio.music = 'none';
    fs.mkdirSync(PATHS.shorts3, {recursive: true});
    fs.copyFileSync(path.join(ROOT, 'content', 'lessons.json'), PATHS.lessons);
    // Video 1, the only one of the day written yet, as the template's model has it, read by the owner's voice.
    fs.copyFileSync(path.join(ROOT, 'tests', 'fixtures', 'shorts3', 'the-template.json'), path.join(PATHS.shorts3, 'what-is-mcp.json'));
    readByTheOwner();
  });
  afterEach(() => project.remove());

  const day = (stages: LessonStages, extra: {topics?: string[]; frames?: number[]} = {}) =>
    produceLesson({lessonId: 'mcp-end-to-end', language: 'en', config: project.config, voice: 'silent', ...extra}, stages);

  it('refuses before anything is written or rendered, naming the first video with no storyboard and how to try the day without it', async () => {
    const {stages, calls} = stagesFor();
    await expect(day(stages)).rejects.toThrow(
      'No 3-minute Short storyboard for "mcp-call-network" at content/shorts3/mcp-call-network.json. To try the lesson before all of its storyboards exist, name the ones to make it of with --topics.',
    );
    expect(calls).toEqual([]);
    expect(fs.existsSync(path.join(PATHS.out, 'lessons'))).toBe(false);
  });

  it('is tried with the Shorts that are written, and keeps no other day from being made', async () => {
    const {stages, calls} = stagesFor();
    const result = await day(stages, {topics: ['what-is-mcp'], frames: [0]});
    expect(result.plan.chapters.map((chapter) => chapter.topicId)).toEqual(['what-is-mcp']);
    expect(calls).toEqual(['stills', 'thumbnail']);
    // A day whose Shorts are all written is made beside it, as it would be without it.
    const plan = JSON.parse(fs.readFileSync(PATHS.lessons, 'utf8')) as {lessons: unknown[]};
    fs.writeFileSync(PATHS.lessons, JSON.stringify({...plan, lessons: [...plan.lessons, LESSON]}));
    for (const short of SHORTS) fs.writeFileSync(path.join(PATHS.shorts3, `${short.topicId}.json`), JSON.stringify(short));
    // Its Shorts are written for the stock voice of the tests.
    project.config.voice.voices.en = testConfig().voice.voices.en;
    project.writeConfig(project.config);
    const other = await made('silent', stagesFor().stages, {frames: [0]});
    expect(other.plan.chapters.map((chapter) => chapter.topicId)).toEqual(LESSON.topics);
  });
});

describe.skipIf(!hasFfmpeg)('a lesson of a voice played faster than it was recorded', () => {
  afterEach(() => project.remove());

  it("plays each chapter's take at the tempo of its narrator's voice, as its Short does, and records it", async () => {
    setUp();
    // The takes are recorded once: a tempo changes no request, so they are the takes found at any tempo.
    SHORTS.forEach((short) => record(short, 20));
    const before = await made('cached', stagesFor().stages);
    const asRecorded = JSON.parse(fs.readFileSync(lessonPaths(LESSON.id, 'final').report, 'utf8')) as LessonReport;
    expect(asRecorded.chapters.map((chapter) => chapter.take)).toEqual(asRecorded.chapters.map(() => expect.not.objectContaining({voiceTempo: expect.anything()})));
    expect(fs.existsSync(PATHS.tempoCache)).toBe(false);

    project.config.voice.voices.en = {...project.config.voice.voices.en, tempo: 1.1};
    const after = await made('cached', stagesFor().stages);
    const report = JSON.parse(fs.readFileSync(lessonPaths(LESSON.id, 'final').report, 'utf8')) as LessonReport;
    expect(report.chapters.map((chapter) => chapter.take?.voiceTempo)).toEqual([1.1, 1.1, 1.1]);
    expect(report.chapters.map((chapter) => chapter.take?.key)).toEqual(asRecorded.chapters.map((chapter) => chapter.take?.key));
    // Each chapter's voice, from its first word to its last, a tenth sooner over; the lesson shorter for it.
    const spoken = (chapter: (typeof after.plan.chapters)[number]): number => chapter.timing.scenes.at(-1)!.end - chapter.timing.scenes[0]!.start;
    after.plan.chapters.forEach((chapter, index) => expect(spoken(chapter), chapter.topicId).toBeCloseTo(spoken(before.plan.chapters[index]!) / 1.1, 1));
    expect(after.plan.length.frames).toBeLessThan(before.plan.length.frames);
    // Stretched once each, beside the take cache and never in it.
    expect(fs.readdirSync(PATHS.tempoCache).filter((file) => file.endsWith('.f32'))).toHaveLength(3);
    expect(fs.readdirSync(PATHS.ttsCache)).toHaveLength(3);
  }, 300_000);
});
