/**
 * Weekly production with stand-ins for the writer, the voice and the render,
 * into the local storage backend. What matters: storage is reached before
 * anything is paid for, every video lands in Review with its captions and its
 * record, and a run that stops is continued without making anything twice.
 */
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import type {Language} from '../../src/core/languages';
import {NarrationTooLongError} from '../../src/core/timing';
import type {Config} from '../../src/pipeline/config';
import type {Writer} from '../../src/pipeline/daily';
import {PATHS, storyboardPath} from '../../src/pipeline/paths';
import {produceShort, type ProduceOptions} from '../../src/pipeline/produce';
import type {Curriculum} from '../../src/pipeline/topics';
import {runWeekly, type WeeklyOptions} from '../../src/pipeline/weekly';
import {loadManifest, manifestPath, overridesPath} from '../../src/schedule/manifest';
import {fakeStages, onlyLanguages, sampleStoryboard, scratchProject, type ScratchProject} from './project';

/** Friday 27 November 2026, 21:07 in Kolkata: the weekly job's time. Week 49 starts on Monday the 30th. */
const FRIDAY = new Date('2026-11-27T15:37:00Z');
const WEEK = '2026-W49';
const IDS = ['load-balancing', 'caching', 'sharding', 'queues', 'replication', 'rate-limiting', 'cdn', 'consistent-hashing', 'leader-election'];
const topic = (id: string) => ({id, title: id.split('-').map((word) => word[0]!.toUpperCase() + word.slice(1)).join(' '), kicker: 'Scaling', summary: 'A topic.', keyPoints: ['one', 'two', 'three'], visualHint: 'boxes', visuals: ['diagram' as const]});
const CURRICULUM: Curriculum = {series: 'Test', topics: IDS.map(topic)};

let project: ScratchProject;
let produced: ReturnType<typeof fakeStages>;
let runs: ProduceOptions[];
let written: string[];
let lines: string[];
/** Make produce throw for these "<topic>/<language>" once each. */
let failOnce: Set<string>;
/** Make produce report a narration that runs long for these "<topic>/<language>" once each. */
let tooLongOnce: Set<string>;

const writer: Writer = {
  generateStoryboard: async (input) => {
    written.push(`generate ${input.topic.id} ${input.languages.join(',')}`);
    return {storyboard: {...onlyLanguages(sampleStoryboard(), input.languages), topicId: input.topic.id}, attempts: 1, warnings: []};
  },
  addNarrationLanguages: async (input) => {
    written.push(`add ${input.topic.id} ${input.languages.join(',')}`);
    return {storyboard: {...sampleStoryboard(), topicId: input.topic.id}, attempts: 1, warnings: []};
  },
  shortenNarration: async (input) => {
    written.push(`shorten ${input.storyboard.topicId} ${input.language}`);
    const shorter = structuredClone(input.storyboard);
    shorter.scenes[0]!.narration[input.language] = shorter.scenes[0]!.narration[input.language]!.replace(/\s+\S+$/u, '.');
    return shorter;
  },
};

const storageRoot = (): string => path.join(PATHS.root, 'out', 'storage', 'YouTube Shorts');
const inFolder = (folder: string): string[] => {
  const dir = path.join(storageRoot(), WEEK, folder);
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
};

beforeEach(() => {
  project = scratchProject();
  project.config.audio.music = 'none';
  project.config.storage.backend = 'local';
  fs.writeFileSync(PATHS.curriculum, JSON.stringify(CURRICULUM));
  project.writeStoryboard(sampleStoryboard());
  produced = fakeStages();
  runs = [];
  written = [];
  lines = [];
  failOnce = new Set();
  tooLongOnce = new Set();
});
afterEach(() => project.remove());

function weekly(overrides: Partial<WeeklyOptions> = {}, config: Config = project.config) {
  return runWeekly({
    config,
    week: null,
    topics: [],
    languages: config.languages,
    dryRun: false,
    voice: 'tts',
    writeStoryboard: true,
    log: (line) => lines.push(line),
    now: () => FRIDAY,
    ...overrides,
    deps: {
      produceShort: async (options) => {
        runs.push(options);
        const key = `${options.topicId}/${options.language}`;
        if (failOnce.delete(key)) throw new Error(`the render of ${key} crashed`);
        if (tooLongOnce.delete(key)) throw new NarrationTooLongError(61, 57.2);
        return produceShort(options, produced.stages);
      },
      writer: async () => writer,
      env: {},
      ...overrides.deps,
    },
  });
}

const madeFor = (topicId: string, language: Language): number => runs.filter((run) => run.topicId === topicId && run.language === language).length;

describe('runWeekly', () => {
  it('plans the coming week and puts every video in Review with its captions and record', async () => {
    const summary = await weekly();
    expect(summary.failures).toEqual([]);
    expect(summary.week).toBe(WEEK);
    expect(summary.slots).toBe(21);
    expect(summary.stored).toHaveLength(21);
    const review = inFolder('Review');
    expect(review).toHaveLength(63);
    expect(review.slice(0, 3)).toEqual(['2026-11-30 Mon 1 EN Load Balancing.json', '2026-11-30 Mon 1 EN Load Balancing.mp4', '2026-11-30 Mon 1 EN Load Balancing.srt']);
    expect(review).toContain('2026-12-06 Sun 1 TE Cdn.mp4');

    const manifest = loadManifest(WEEK)!;
    expect(manifest.slots.every((slot) => slot.status === 'review' && slot.videoSha256 !== null && slot.metadata !== null && slot.hasCaptions && slot.narrated)).toBe(true);
    // The same record in storage, and a README for the phone.
    expect(JSON.parse(fs.readFileSync(path.join(storageRoot(), WEEK, 'week.json'), 'utf8')).slots).toHaveLength(21);
    const readme = fs.readFileSync(path.join(storageRoot(), WEEK, 'README.txt'), 'utf8');
    expect(readme).toContain('Anything still in Review when its time comes is NOT posted.');
    expect(readme).toContain('Mon 30 Nov 19:00  HI  Load Balancing  -  in Review');

    const record = JSON.parse(fs.readFileSync(path.join(storageRoot(), WEEK, 'Review', '2026-11-30 Mon 1 HI Load Balancing.json'), 'utf8'));
    expect(record).toMatchObject({slot: '2026-11-30-1-hi', publishAt: '2026-11-30T19:00:00+05:30', publishAtUtc: '2026-11-30T13:30:00.000Z', language: 'hi', topicId: 'load-balancing', episode: 1});
    expect(record.title).toBe(manifest.slots.find((slot) => slot.id === '2026-11-30-1-hi')!.metadata!.title);
    // Each topic's storyboard was written once, for every language of the channel.
    expect(written).toEqual(IDS.slice(1, 7).map((id) => `generate ${id} en,hi,te`));
  });

  it('reaches storage before anything is paid for, and makes nothing when it cannot', async () => {
    const onedrive = {...project.config, storage: {...project.config.storage, backend: 'onedrive' as const}};
    const summary = await weekly({}, onedrive);
    expect(runs).toEqual([]);
    expect(written).toEqual([]);
    expect(summary.failures).toHaveLength(1);
    expect(summary.failures[0]).toMatchObject({stage: 'storage'});
    expect(summary.failures[0]!.message).toMatch(/ONEDRIVE_CLIENT_ID, ONEDRIVE_REFRESH_TOKEN are not set/);
    expect(summary.failures[0]!.message).toMatch(/no voice credits were spent/);
    expect(fs.existsSync(manifestPath(WEEK))).toBe(false);
  });

  it('carries on past a video that fails, and the next run makes only that one', async () => {
    failOnce.add('caching/hi');
    const first = await weekly({days: '3'});
    expect(first.failures.map((failure) => `${failure.slotId} ${failure.stage}`)).toEqual(['2026-12-01-1-hi produce']);
    expect(first.stored).toHaveLength(8);
    expect(loadManifest(WEEK)!.slots.find((slot) => slot.id === '2026-12-01-1-hi')).toMatchObject({status: 'failed', lastError: 'the render of caching/hi crashed', attempts: 1});

    runs = [];
    const second = await weekly({days: '3'});
    expect(second.failures).toEqual([]);
    expect(runs.map((run) => `${run.topicId}/${run.language}`)).toEqual(['caching/hi']);
    expect(inFolder('Review')).toHaveLength(27);
    expect(loadManifest(WEEK)!.slots.every((slot) => slot.status === 'review')).toBe(true);
  });

  it('continues a week that was planned in part, keeping what is made', async () => {
    await weekly({days: '1'});
    expect(inFolder('Review')).toHaveLength(9);
    runs = [];
    const rest = await weekly({days: '2'});
    expect(rest.added).toBe(3);
    expect(madeFor('load-balancing', 'en')).toBe(0);
    expect(runs.map((run) => run.topicId)).toEqual(['caching', 'caching', 'caching']);
    expect(inFolder('Review')).toHaveLength(18);
  });

  it('continues from the copy in storage when the repository lost the record of a run', async () => {
    await weekly({days: '1'});
    fs.rmSync(manifestPath(WEEK));
    runs = [];
    await weekly({days: '1'});
    expect(runs).toEqual([]);
    expect(loadManifest(WEEK)!.slots).toHaveLength(3);
  });

  it('stops at the first storage failure and leaves the rest to the next run', async () => {
    let uploads = 0;
    const {LocalStorage} = await import('../../src/storage/local');
    const flaky = new LocalStorage(storageRoot());
    const upload = flaky.upload.bind(flaky);
    flaky.upload = async (...args) => {
      if (++uploads === 4) throw new (await import('../../src/storage/types')).StorageError('Could not reach OneDrive (PUT ...: HTTP 503).', {reason: 'graph-unreachable'});
      return upload(...args);
    };
    const summary = await weekly({days: '2', deps: {openStorage: () => flaky}});
    expect(summary.failures.map((failure) => failure.stage)).toEqual(['store']);
    expect(summary.failures[0]!.message).toMatch(/the next run makes what is missing/);
    expect(runs).toHaveLength(2);
    runs = [];
    await weekly({days: '2'});
    expect(runs).toHaveLength(5);
    expect(inFolder('Review')).toHaveLength(18);
  });

  it('puts everything straight into Approved when the owner asked for that', async () => {
    project.config.schedule.autoApprove = true;
    await weekly({days: '1'});
    expect(inFolder('Approved')).toHaveLength(9);
    expect(inFolder('Review')).toEqual([]);
    expect(loadManifest(WEEK)!.slots.every((slot) => slot.status === 'approved' && slot.approvedAt !== null)).toBe(true);
  });

  it('makes but stores and records nothing in a dry run, and a silent run is always a dry run', async () => {
    const dry = await weekly({days: '1', dryRun: true});
    expect(dry.produced).toHaveLength(3);
    expect(dry.stored).toEqual([]);
    expect(fs.existsSync(storageRoot())).toBe(false);
    expect(fs.existsSync(manifestPath(WEEK))).toBe(false);

    runs = [];
    const silent = await weekly({days: '1', voice: 'silent'});
    expect(silent.stored).toEqual([]);
    expect(runs.every((run) => run.voice === 'silent')).toBe(true);
    expect(fs.existsSync(manifestPath(WEEK))).toBe(false);
  });

  it('fails the slots of a topic without a storyboard when writing is off, and makes the others', async () => {
    const summary = await weekly({days: '2', writeStoryboard: false});
    expect(summary.failures.map((failure) => `${failure.slotId} ${failure.stage}`)).toEqual(['2026-12-01-1-hi storyboard', '2026-12-01-1-te storyboard', '2026-12-01-1-en storyboard']);
    expect(summary.failures[0]!.message).toMatch(/There is no storyboard for "caching"/);
    expect(summary.stored).toHaveLength(3);
  });

  it('makes a video again when its storyboard changed after it was made, and takes back its approval', async () => {
    await weekly({days: '1'});
    // The owner approves English, then edits the storyboard.
    const review = path.join(storageRoot(), WEEK, 'Review');
    const approved = path.join(storageRoot(), WEEK, 'Approved');
    fs.mkdirSync(approved, {recursive: true});
    fs.renameSync(path.join(review, '2026-11-30 Mon 1 EN Load Balancing.mp4'), path.join(approved, '2026-11-30 Mon 1 EN Load Balancing.mp4'));
    const edited = sampleStoryboard();
    edited.scenes[0]!.narration.en = `${edited.scenes[0]!.narration.en} `;
    project.writeStoryboard(edited);

    runs = [];
    await weekly({days: '1'});
    expect(runs.map((run) => run.language)).toEqual(['hi', 'te', 'en']);
    expect(inFolder('Approved')).toEqual([]);
    expect(inFolder('Review')).toHaveLength(9);
    expect(loadManifest(WEEK)!.slots.find((slot) => slot.id === '2026-11-30-1-en')!.status).toBe('review');
    expect(lines.join('\n')).toMatch(/making it again \(its storyboard or the channel look changed since; it needs your approval again\)/);
  });

  it('keeps a made video where it is when its storyboard is changed into one that does not load, and says why', async () => {
    await weekly({days: '1'});
    const broken = sampleStoryboard();
    broken.scenes[1]!.id = broken.scenes[0]!.id;
    project.writeStoryboard(broken);
    runs = [];
    const summary = await weekly({days: '1'});
    expect(runs).toEqual([]);
    expect(summary.failures.map((failure) => failure.stage)).toEqual(['storyboard', 'storyboard', 'storyboard']);
    const slots = loadManifest(WEEK)!.slots;
    expect(slots.every((slot) => slot.status === 'review' && /is invalid/.test(slot.lastError ?? ''))).toBe(true);
    expect(inFolder('Review')).toHaveLength(9);
  });

  it('clears an old copy left in Approved before it puts a video it made again', async () => {
    await weekly({days: '1'});
    // A run lost its record after storing Monday's English; the owner had already approved that file.
    const manifestFile = manifestPath(WEEK);
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    for (const slot of manifest.slots) if (slot.id === '2026-11-30-1-en') Object.assign(slot, {status: 'planned', videoSha256: null, storyboardSha256: null, metadata: null, producedAt: null});
    fs.writeFileSync(manifestFile, JSON.stringify(manifest));
    fs.rmSync(path.join(storageRoot(), WEEK, 'week.json'));
    const approved = path.join(storageRoot(), WEEK, 'Approved');
    fs.mkdirSync(approved, {recursive: true});
    fs.renameSync(path.join(storageRoot(), WEEK, 'Review', '2026-11-30 Mon 1 EN Load Balancing.mp4'), path.join(approved, '2026-11-30 Mon 1 EN Load Balancing.mp4'));
    runs = [];
    await weekly({days: '1'});
    expect(runs.map((run) => run.language)).toEqual(['en']);
    expect(inFolder('Approved')).toEqual([]);
    expect(inFolder('Review')).toContain('2026-11-30 Mon 1 EN Load Balancing.mp4');
  });

  it('makes the languages made before a script was tightened again in the same run, so none is left stale', async () => {
    tooLongOnce.add('load-balancing/en');
    const summary = await weekly({days: '1'});
    expect(summary.failures).toEqual([]);
    expect(written).toEqual(['shorten load-balancing en']);
    // Hindi and Telugu came first, then English ran long and its script was tightened: they are made again from the new storyboard.
    expect(runs.map((run) => run.language)).toEqual(['hi', 'te', 'en', 'en', 'hi', 'te']);
    const sha = (await import('../../src/pipeline/produce')).sha256File(storyboardPath('load-balancing'));
    expect(loadManifest(WEEK)!.slots.every((slot) => slot.storyboardSha256 === sha && slot.status === 'review')).toBe(true);
    expect(inFolder('Review')).toHaveLength(9);
  });

  it('places the owner\'s topics first, from the command line and from content/weeks/overrides.json', async () => {
    fs.mkdirSync(path.dirname(overridesPath()), {recursive: true});
    fs.writeFileSync(overridesPath(), JSON.stringify({[WEEK]: ['leader-election', 'cdn']}));
    await weekly({days: '3', topics: ['queues'], languages: ['en']});
    expect([...new Set(loadManifest(WEEK)!.slots.map((slot) => slot.topicId))]).toEqual(['queues', 'leader-election', 'cdn']);
  });

  it('refuses to make a week in auto mode, where the daily job posts unreviewed', async () => {
    project.config.mode = 'auto';
    const summary = await weekly();
    expect(summary.failures[0]!.message).toMatch(/"mode": "auto"/);
    expect(runs).toEqual([]);
  });

  it('makes no language of a topic whose storyboard lacks some and may not be completed, as the daily job does', async () => {
    project.writeStoryboard(onlyLanguages(sampleStoryboard(), ['en']));
    const summary = await weekly({days: '1', writeStoryboard: false});
    expect(summary.failures.map((failure) => failure.slotId)).toEqual(['2026-11-30-1-hi', '2026-11-30-1-te', '2026-11-30-1-en']);
    expect(summary.failures[0]!.message).toMatch(/no Hindi, Telugu narration/);
    expect(summary.stored).toEqual([]);
    expect(runs).toEqual([]);
    expect(fs.existsSync(storyboardPath('load-balancing'))).toBe(true);
  });
});
