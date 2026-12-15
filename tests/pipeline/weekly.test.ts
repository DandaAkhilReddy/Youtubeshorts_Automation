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
import type {Storyboard} from '../../src/core/storyboard';
import {NarrationTooLongError} from '../../src/core/timing';
import {formatIssues} from '../../src/core/validate';
import type {Config} from '../../src/pipeline/config';
import type {Writer} from '../../src/pipeline/daily';
import {inspectStoryboard} from '../../src/pipeline/inspect';
import {currentStoryboard, matchesStoryboard, withWaitingVideos} from '../../src/pipeline/madeFrom';
import {PATHS, storyboardPath} from '../../src/pipeline/paths';
import {produceShort, type ProduceOptions} from '../../src/pipeline/produce';
import {runPublish} from '../../src/pipeline/publisher';
import {loadCurriculum, saveLedger, saveOwnVideos, type Curriculum} from '../../src/pipeline/topics';
import {runWeekly, type WeeklyOptions} from '../../src/pipeline/weekly';
import {loadAllManifests, loadManifest, manifestPath, overridesPath, saveManifest, type Slot} from '../../src/schedule/manifest';
import {planWeek} from '../../src/schedule/plan';
import {LocalStorage} from '../../src/storage/local';
import {castPersona, castPersonas, withPersonas, type PublishDay} from '../../src/tts/persona';
import {fakeClient, storyboard as draftFromModel} from '../llm/fixtures';
import {CHANNEL, fakeYoutube} from '../youtube/fake';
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
/** The YouTube secrets of the three channels, and the channel their tokens belong to. */
const YT_ENV = {YT_CLIENT_ID: 'id', YT_CLIENT_SECRET: 'secret', YT_REFRESH_TOKEN_EN: 'en', YT_REFRESH_TOKEN_HI: 'hi', YT_REFRESH_TOKEN_TE: 'te'};
const CHANNEL_ID = 'UC_week_test';
let whoAmICalls: string[];
const inFolder = (folder: string): string[] => {
  const dir = path.join(storageRoot(), WEEK, folder);
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
};

beforeEach(() => {
  project = scratchProject();
  project.config.audio.music = 'none';
  project.config.storage.backend = 'local';
  for (const language of ['en', 'hi', 'te'] as const) project.config.youtube.channels[language].channelId = CHANNEL_ID;
  whoAmICalls = [];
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
      env: YT_ENV,
      whoAmI: async (credentials) => {
        whoAmICalls.push(credentials.refreshToken);
        return {channelId: CHANNEL_ID, channelTitle: 'Test channel'};
      },
      ...overrides.deps,
    },
  });
}

const madeFor = (topicId: string, language: Language): number => runs.filter((run) => run.topicId === topicId && run.language === language).length;

describe('runWeekly and a cloned voice', () => {
  it('records which videos are narrated in a cloned voice, so the publisher labels them', async () => {
    const summary = await weekly({
      days: '1',
      deps: {
        // The English narration as narrate reports a voice marked "clone": true.
        produceShort: async (options) => {
          const made = await produceShort(options, produced.stages);
          return options.language === 'en' ? {...made, narration: {...made.narration!, clonedVoice: true}} : made;
        },
      },
    });
    expect(summary.failures).toEqual([]);
    const slots = loadManifest(WEEK)!.slots;
    expect(slots.map((slot) => [slot.language, slot.clonedVoice])).toEqual(
      expect.arrayContaining([
        ['en', true],
        ['hi', false],
        ['te', false],
      ]),
    );
  });
});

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

  it('writes no storyboard in a free rehearsal unless asked to, so it costs no model requests and leaves no file behind', async () => {
    const silent = await weekly({days: '2', voice: 'silent', writeStoryboard: undefined});
    expect(written).toEqual([]);
    expect(fs.existsSync(storyboardPath('caching'))).toBe(false);
    expect(silent.failures.map((failure) => `${failure.slotId} ${failure.stage}`)).toEqual(['2026-12-01-1-hi storyboard', '2026-12-01-1-te storyboard', '2026-12-01-1-en storyboard']);
    expect(silent.failures[0]!.message).toBe(
      'There is no storyboard for "caching", and a rehearsal (--silent) does not write one. Add content/storyboards/caching.json, or add --write to have the model write it (that costs model requests and saves the file).',
    );
    expect(silent.produced).toHaveLength(3);
    // Asked to, it does.
    const asked = await weekly({days: '2', voice: 'silent', writeStoryboard: true});
    expect(written).toEqual(['generate caching en,hi,te']);
    expect(asked.failures).toEqual([]);
    // A voiced run writes one by default, as before.
    fs.rmSync(storyboardPath('caching'));
    written = [];
    expect((await weekly({days: '2', writeStoryboard: undefined})).failures).toEqual([]);
    expect(written).toEqual(['generate caching en,hi,te']);
  });

  it('fails the slots of a topic without a storyboard when writing is off, and makes the others', async () => {
    const summary = await weekly({days: '2', writeStoryboard: false});
    expect(summary.failures.map((failure) => `${failure.slotId} ${failure.stage}`)).toEqual(['2026-12-01-1-hi storyboard', '2026-12-01-1-te storyboard', '2026-12-01-1-en storyboard']);
    expect(summary.failures[0]!.message).toMatch(/There is no storyboard for "caching"/);
    expect(summary.stored).toHaveLength(3);
  });

  it('makes a video again when what it is made from in its storyboard changed after it was made, and takes back its approval', async () => {
    await weekly({days: '1'});
    // The owner approves English, then edits its narration.
    const review = path.join(storageRoot(), WEEK, 'Review');
    const approved = path.join(storageRoot(), WEEK, 'Approved');
    fs.mkdirSync(approved, {recursive: true});
    fs.renameSync(path.join(review, '2026-11-30 Mon 1 EN Load Balancing.mp4'), path.join(approved, '2026-11-30 Mon 1 EN Load Balancing.mp4'));
    const edited = sampleStoryboard();
    edited.scenes[0]!.narration.en = `${edited.scenes[0]!.narration.en} `;
    project.writeStoryboard(edited);

    runs = [];
    await weekly({days: '1'});
    // Only English: the Hindi and Telugu videos show and say what they did.
    expect(runs.map((run) => run.language)).toEqual(['en']);
    expect(inFolder('Approved')).toEqual([]);
    expect(inFolder('Review')).toHaveLength(9);
    expect(loadManifest(WEEK)!.slots.find((slot) => slot.id === '2026-11-30-1-en')!.status).toBe('review');
    expect(lines.join('\n')).toMatch(/making it again \(its storyboard changed since; it needs your approval again\)/);

    // A change to the picture every language shows makes all three again.
    edited.title = 'Load Balancers';
    project.writeStoryboard(edited);
    runs = [];
    await weekly({days: '1'});
    expect(runs.map((run) => run.language)).toEqual(['hi', 'te', 'en']);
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

  it('leaves the languages made before a script was tightened as they are, since only that language\'s narration changed', async () => {
    tooLongOnce.add('load-balancing/en');
    const summary = await weekly({days: '1'});
    expect(summary.failures).toEqual([]);
    expect(written).toEqual(['shorten load-balancing en']);
    // Hindi and Telugu came first, then English ran long and its script was tightened: only English is made again.
    expect(runs.map((run) => run.language)).toEqual(['hi', 'te', 'en', 'en']);
    const now = currentStoryboard('load-balancing')!;
    const slots = loadManifest(WEEK)!.slots;
    expect(slots.every((slot) => slot.status === 'review' && slot.storyboardLanguageSha256 === now.fingerprint(slot.language))).toBe(true);
    // So all three match the storyboard as it is now, and the publish job takes them.
    expect(slots.every((slot) => matchesStoryboard(slot, now, slot.language))).toBe(true);
    expect(inFolder('Review')).toHaveLength(9);
    // A later run finds nothing to make again.
    runs = [];
    await weekly({days: '1', now: () => new Date('2026-11-28T03:37:00Z')});
    expect(runs).toEqual([]);
  });

  it('keeps a week\'s approved videos of a topic uploadable when the next week\'s run tightens another language\'s script of it', async () => {
    // English keeps Sunday free, so it shows Sunday's topic (CDN) on the Monday after, from the next Friday's run.
    project.config.languages = ['en', 'hi'];
    project.config.schedule.reserved = [{weekday: 'sunday', languages: ['en'], note: 'on-camera video'}];
    for (const language of ['en', 'hi', 'te'] as const) project.config.youtube.channels[language].channelId = CHANNEL.id;
    const whoAmI = async () => ({channelId: CHANNEL.id, channelTitle: CHANNEL.title});
    expect((await weekly({deps: {whoAmI}})).failures).toEqual([]);
    const w49 = loadManifest(WEEK)!;
    expect(w49.slots.filter((slot) => slot.date === '2026-12-06').map((slot) => `${slot.language} ${slot.topicId}`)).toEqual(['hi cdn']);
    // The owner approves the whole week; by the next Friday the publish job has put Monday to Friday out.
    fs.mkdirSync(path.join(storageRoot(), WEEK, 'Approved'), {recursive: true});
    for (const name of inFolder('Review')) fs.renameSync(path.join(storageRoot(), WEEK, 'Review', name), path.join(storageRoot(), WEEK, 'Approved', name));
    const out = (slot: Slot): boolean => slot.date < '2026-12-05';
    const publication = (slot: Slot) => ({topicId: slot.topicId, language: slot.language, videoId: `v-${slot.id}`, url: `https://www.youtube.com/shorts/v-${slot.id}`, channelId: CHANNEL.id, privacyStatus: 'private', publishedAt: '2026-11-29T06:41:00.000Z'});
    saveManifest({
      ...w49,
      slots: w49.slots.map((slot): Slot => {
        if (!out(slot)) return {...slot, status: 'approved'};
        const {videoId, url, channelId, publishedAt} = publication(slot);
        return {...slot, status: 'public', videoId, url, channelId, uploadedAt: publishedAt, checkedAt: '2026-12-04T00:00:00.000Z'};
      }),
    });
    saveLedger({published: w49.slots.filter(out).map(publication)});

    // Friday 4 December, week 50: English's Monday video is CDN, its script runs long once, and the English narration is tightened.
    tooLongOnce.add('cdn/en');
    const w50 = await weekly({now: () => new Date('2026-12-04T15:37:00Z'), days: '1', deps: {whoAmI}});
    expect(w50.failures).toEqual([]);
    expect(written).toContain('shorten cdn en');
    expect(loadManifest('2026-W50')!.slots.map((slot) => `${slot.language} ${slot.topicId}`)).toEqual(['hi consistent-hashing', 'en cdn']);

    // Saturday 5 December, 12:11 in Kolkata: Sunday's Hindi video of CDN, made in week 49 from the storyboard as it was then, goes up.
    const youtube = fakeYoutube();
    const run = await runPublish({
      config: project.config,
      dryRun: false,
      log: (line) => lines.push(line),
      now: () => new Date('2026-12-05T06:41:00Z'),
      deps: {env: YT_ENV, youtube: {client: youtube.client, sleep: youtube.deps.sleep}, verifyShort: async (file, options) => produced.stages.verifyShort(file, options)},
    });
    expect(run.failures).toEqual([]);
    expect(run.uploaded.map((entry) => entry.slotId)).toEqual(['2026-12-05-1-hi', '2026-12-05-1-en', '2026-12-06-1-hi']);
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

  describe('a topic whose video on another channel waits for its time', () => {
    // English keeps Sunday free, so it shows Sunday's topic (CDN) on the Monday after, a week later than Hindi. The week
    // of that Monday is planned and its storyboards are worked on while Hindi's CDN video, made the week before, waits
    // for Sunday in Approved: a change to what that video shows or says would have the publish job refuse it on
    // Saturday, and it would be missed. So the checks an author runs refuse such a change while the video waits.
    const whoAmI = async () => ({channelId: CHANNEL.id, channelTitle: CHANNEL.title});
    const FRIDAY_W50 = new Date('2026-12-04T15:37:00Z');
    const SATURDAY_NOON = new Date('2026-12-05T06:41:00Z');

    /** Week 49 made and approved, Monday to Friday out on YouTube; Saturday's and Sunday's videos wait in Approved. */
    async function weekMadeAndApproved(): Promise<void> {
      project.config.languages = ['en', 'hi'];
      project.config.schedule.reserved = [{weekday: 'sunday', languages: ['en'], note: 'on-camera video'}];
      for (const language of ['en', 'hi', 'te'] as const) project.config.youtube.channels[language].channelId = CHANNEL.id;
      expect((await weekly({deps: {whoAmI}})).failures).toEqual([]);
      const w49 = loadManifest(WEEK)!;
      expect(w49.slots.filter((slot) => slot.date === '2026-12-06').map((slot) => `${slot.language} ${slot.topicId}`)).toEqual(['hi cdn']);
      fs.mkdirSync(path.join(storageRoot(), WEEK, 'Approved'), {recursive: true});
      for (const name of inFolder('Review')) fs.renameSync(path.join(storageRoot(), WEEK, 'Review', name), path.join(storageRoot(), WEEK, 'Approved', name));
      const out = (slot: Slot): boolean => slot.date < '2026-12-05';
      const publication = (slot: Slot) => ({topicId: slot.topicId, language: slot.language, videoId: `v-${slot.id}`, url: `https://www.youtube.com/shorts/v-${slot.id}`, channelId: CHANNEL.id, privacyStatus: 'private', publishedAt: '2026-11-29T06:41:00.000Z'});
      saveManifest({
        ...w49,
        slots: w49.slots.map((slot): Slot => {
          if (!out(slot)) return {...slot, status: 'approved'};
          const {videoId, url, channelId, publishedAt} = publication(slot);
          return {...slot, status: 'public', videoId, url, channelId, uploadedAt: publishedAt, checkedAt: '2026-12-04T00:00:00.000Z'};
        }),
      });
      saveLedger({published: w49.slots.filter(out).map(publication)});
    }

    /** A change to CDN's storyboard, as the Designer or the Writer of week 50 would save it. */
    function change(edit: (storyboard: Storyboard) => void): void {
      const storyboard = JSON.parse(fs.readFileSync(storyboardPath('cdn'), 'utf8')) as Storyboard;
      edit(storyboard);
      project.writeStoryboard(storyboard);
    }

    /** What validate, validate_storyboard and save_storyboard say about CDN's storyboard as it is saved now. */
    function checked(now: Date) {
      const bytes = fs.readFileSync(storyboardPath('cdn'));
      return withWaitingVideos(inspectStoryboard(JSON.parse(bytes.toString('utf8')), project.config.languages), {weeks: loadAllManifests(), now, schedule: project.config.schedule}, bytes);
    }

    /** Week 50's run makes English's CDN video of Monday 7 December; on Saturday the publish job uploads what is due. */
    async function nextWeekAndSaturday() {
      expect((await weekly({now: () => FRIDAY_W50, days: '1', deps: {whoAmI}})).failures).toEqual([]);
      expect(loadManifest('2026-W50')!.slots.map((slot) => `${slot.language} ${slot.topicId}`)).toEqual(['hi consistent-hashing', 'en cdn']);
      const youtube = fakeYoutube();
      return runPublish({
        config: project.config,
        dryRun: false,
        log: (line) => lines.push(line),
        now: () => SATURDAY_NOON,
        deps: {env: YT_ENV, youtube: {client: youtube.client, sleep: youtube.deps.sleep}, verifyShort: async (file, options) => produced.stages.verifyShort(file, options)},
      });
    }

    it('refuses a change to the pictures every language shares while that video waits, because the publish job would refuse the video', async () => {
      await weekMadeAndApproved();
      expect(checked(FRIDAY_W50).ok).toBe(true);
      // The design pass of week 50 gives CDN another hook.
      change((storyboard) => (storyboard.hook = 'One origin, a thousand cities.'));
      const result = checked(FRIDAY_W50);
      expect(result.ok).toBe(false);
      expect(formatIssues(result.issues)).toMatch(
        /ERROR made video 2026-12-06-1-hi: the Hindi video of Sun 6 Dec 19:00 \(week 2026-W49, approved\) was made from another version of this storyboard and is still to go out: the publish job would refuse it, and it would be missed\. Until it is out, change nothing every language shares/,
      );
      expect(formatIssues(result.issues)).toMatch(/make that video again before its time \(Weekly Shorts for 2026-W49\) and approve it again/);

      // What the check stands for: saved all the same, week 50 is made from it, and on Saturday Hindi's Sunday video is refused.
      const saturday = await nextWeekAndSaturday();
      expect(saturday.uploaded.map((entry) => entry.slotId)).toEqual(['2026-12-05-1-hi', '2026-12-05-1-en']);
      expect(saturday.failures.map((failure) => `${failure.slotId} ${failure.stage}`)).toEqual(['2026-12-06-1-hi verify']);
      expect(saturday.failures[0]!.message).toMatch(/its storyboard changed after the video was made/);

      // Once that video is on YouTube, the pictures may change: no made video still to go out is made from them.
      const w49 = loadManifest(WEEK)!;
      saveManifest({...w49, slots: w49.slots.map((slot) => (slot.id === '2026-12-06-1-hi' ? {...slot, status: 'scheduled' as const, videoId: 'v-sunday', url: 'https://www.youtube.com/shorts/v-sunday'} : slot))});
      expect(checked(SATURDAY_NOON).ok).toBe(true);
    });

    it("lets the week change that topic's English narration, which Hindi's video does not say, and the video goes up", async () => {
      await weekMadeAndApproved();
      // Recast for English's own day, or tightened: only the English narration changes.
      change((storyboard) => (storyboard.scenes[0]!.narration.en = storyboard.scenes[0]!.narration.en!.replace(/\s+\S+$/u, '.')));
      expect(checked(FRIDAY_W50).issues.filter((issue) => issue.level === 'error')).toEqual([]);
      const saturday = await nextWeekAndSaturday();
      expect(saturday.failures).toEqual([]);
      expect(saturday.uploaded.map((entry) => entry.slotId)).toEqual(['2026-12-05-1-hi', '2026-12-05-1-en', '2026-12-06-1-hi']);
    });

    it('says nothing about a video once its time has passed, or one in a slot kept free for the owner', async () => {
      await weekMadeAndApproved();
      change((storyboard) => (storyboard.hook = 'One origin, a thousand cities.'));
      // After Sunday's time Hindi's video is no longer to go out from Approved: it went out, or it was missed.
      expect(checked(new Date('2026-12-06T14:00:00Z')).ok).toBe(true);
      // Sunday kept free in Hindi too: that video is never posted, so nothing waits for it.
      project.config.schedule.reserved = [{weekday: 'sunday', languages: ['en', 'hi'], note: 'on-camera video'}];
      expect(checked(FRIDAY_W50).ok).toBe(true);
    });
  });

  describe('making only what was asked for', () => {
    it('makes only the days and languages a run names, also in a week planned already, and says what is left', async () => {
      // Friday: the whole week is planned, and every video fails (the voice credits ran out).
      for (const id of IDS) for (const language of ['en', 'hi', 'te']) failOnce.add(`${id}/${language}`);
      await weekly();
      expect(loadManifest(WEEK)!.slots.every((slot) => slot.status === 'failed')).toBe(true);
      failOnce.clear();
      runs = [];
      lines = [];
      const small = await weekly({days: '1', languages: ['en']});
      expect(runs.map((run) => `${run.topicId}/${run.language}`)).toEqual(['load-balancing/en']);
      expect(small.stored).toEqual(['2026-11-30-1-en']);
      expect(lines.join('\n')).toMatch(/20 more videos of week 2026-W49 wait for another run: this one makes only Mon 30 Nov in en\./);
    });
  });

  describe('a language whose videos could not be published', () => {
    it('is not made, before anything is paid for, when its channel id is not set', async () => {
      project.config.youtube.channels.te.channelId = null;
      const summary = await weekly({days: '1'});
      expect(runs.map((run) => run.language).sort()).toEqual(['en', 'hi']);
      expect(summary.failures.map((failure) => `${failure.stage} ${failure.message.split('\n')[0]}`)).toEqual([
        'channel Telugu: youtube.channels.te.channelId is not set in config/channel.json, and the publish job refuses every scheduled upload without it (docs/YOUTUBE_SETUP.md section 8).',
      ]);
      expect(summary.failures[0]!.message).toMatch(/no voice credits were spent on it/);
      // Planned all the same, so a run after the fix makes it.
      expect(loadManifest(WEEK)!.slots.find((slot) => slot.id === '2026-11-30-1-te')!.status).toBe('planned');
    });

    it('is not made when its YouTube secret is missing, or its token belongs to another channel', async () => {
      const summary = await weekly({
        days: '1',
        deps: {
          env: {YT_CLIENT_ID: 'id', YT_CLIENT_SECRET: 'secret', YT_REFRESH_TOKEN_EN: 'en', YT_REFRESH_TOKEN_TE: 'te'},
          whoAmI: async (credentials) => (credentials.refreshToken === 'te' ? {channelId: 'UC_someone_else', channelTitle: 'Another channel'} : {channelId: CHANNEL_ID, channelTitle: 'Test channel'}),
        },
      });
      expect(runs.map((run) => run.language)).toEqual(['en']);
      expect(summary.failures.map((failure) => failure.message.split('\n')[0])).toEqual([
        expect.stringMatching(/^Hindi: .*YT_REFRESH_TOKEN_HI/),
        expect.stringMatching(/^Telugu: The YT_REFRESH_TOKEN_TE token belongs to the channel "Another channel" \(UC_someone_else\), but config\/channel\.json expects UC_week_test for Telugu/),
      ]);
    });

    it('is checked before any storyboard is written or voice paid for, and not at all in a dry run', async () => {
      await weekly({days: '1'});
      expect(whoAmICalls).toEqual(['en', 'hi', 'te']);
      whoAmICalls = [];
      await weekly({days: '1', dryRun: true});
      expect(whoAmICalls).toEqual([]);
    });
  });

  it('makes a stored video that has no voice again in a voiced run, instead of leaving it to be refused forever', async () => {
    const first = await weekly({days: '1'});
    expect(first.stored).toHaveLength(3);
    expect(loadManifest(WEEK)!.slots.every((slot) => slot.narrated)).toBe(true);
    // A record that says a video has no voice (a preview, or a report the weekly run could not read).
    const manifest = loadManifest(WEEK)!;
    saveManifest({...manifest, slots: manifest.slots.map((slot) => (slot.language === 'hi' ? {...slot, narrated: false} : slot))});
    runs = [];
    lines = [];
    await weekly({days: '1'});
    expect(runs.map((run) => `${run.language} ${run.voice}`)).toEqual(['hi tts']);
    expect(loadManifest(WEEK)!.slots.find((slot) => slot.language === 'hi')).toMatchObject({narrated: true, status: 'review'});
    expect(lines.join('\n')).toMatch(/Mon 30 Nov 19:00 HI Load Balancing: making it again \(it was made without a voice-over; it needs your approval again\)/);
  });

  it('does not store a video that came out without a voice in a voiced run, and does not keep making it', async () => {
    const summary = await weekly({days: '1', languages: ['te'], deps: {produceShort: async (options) => {
      runs.push(options);
      return produceShort({...options, voice: 'silent'}, produced.stages);
    }}});
    expect(runs).toHaveLength(1);
    expect(summary.stored).toEqual([]);
    expect(summary.failures.map((failure) => `${failure.slotId} ${failure.stage}`)).toEqual(['2026-11-30-1-te produce']);
    expect(summary.failures[0]!.message).toMatch(/came out without a voice-over although this run asked for one, so it was not stored/);
    expect(inFolder('Review')).toEqual([]);
    expect(loadManifest(WEEK)!.slots[0]!.status).toBe('failed');
  });

  it('stops starting videos when its time is up, cleanly, and the next run makes the rest', async () => {
    // Each look at the clock is ten minutes later.
    let calls = 0;
    const clock = () => new Date(FRIDAY.getTime() + calls++ * 10 * 60_000);
    const summary = await weekly({days: '2', stopAfterMinutes: 25, now: clock});
    expect(summary.stoppedEarly).toBe(true);
    expect(summary.failures).toEqual([]);
    expect(summary.stored.length).toBeGreaterThan(0);
    expect(summary.stored.length).toBeLessThan(6);
    expect(lines.join('\n')).toMatch(/Stopping: this run has used the 25 minutes it was given; the next run makes what is left\./);
    runs = [];
    const rest = await weekly({days: '2'});
    expect(rest.stored).toHaveLength(6 - summary.stored.length);
    expect(inFolder('Review')).toHaveLength(18);
  });

  describe('telling the owner in time', () => {
    it('fails the run when the week cannot be filled, and still makes what it can', async () => {
      fs.writeFileSync(PATHS.curriculum, JSON.stringify({series: 'Test', topics: IDS.slice(0, 2).map(topic)}));
      const summary = await weekly();
      expect(summary.stored).toHaveLength(6);
      expect(summary.failures.map((failure) => failure.stage)).toEqual(['plan']);
      expect(summary.failures[0]!.message).toMatch(/^Week 2026-W49 has no video for en, hi, te on Wed 2 Dec, Thu 3 Dec, Fri 4 Dec, Sat 5 Dec, Sun 6 Dec: every topic in content\/curriculum\.json is published or planned there\. Add topics/);
    });

    it('says in README.txt, weeks ahead, that topics are running out', async () => {
      await weekly({days: '1'});
      const readme = fs.readFileSync(path.join(storageRoot(), WEEK, 'README.txt'), 'utf8');
      // Nine topics, one planned: eight left, about one week of videos.
      expect(readme).toContain('Topics are running out: content/curriculum.json has 8 left for EN, 8 left for HI, 8 left for TE, enough for about 1 more week after this one. Add topics to the curriculum.');
    });

    it('fails the run, with the week made, when the OneDrive sign-in has a week or less left', async () => {
      const onedrive = {...project.config, storage: {...project.config.storage, backend: 'onedrive' as const}};
      const summary = await weekly({days: '1', deps: {openStorage: () => new LocalStorage(storageRoot()), env: {...YT_ENV, ONEDRIVE_SIGNED_IN: '2026-09-05'}}}, onedrive);
      expect(summary.stored).toHaveLength(3);
      expect(summary.failures.map((failure) => failure.stage)).toEqual(['storage']);
      expect(summary.failures[0]!.message).toMatch(/runs out around Thursday 3 December 2026, in 6 days[\s\S]*marked failed only so that you hear about it: the week was made as usual/);
    });
  });

  describe('slots kept free for the owner', () => {
    it('plans and makes nothing in them, and says so in README.txt', async () => {
      project.config.schedule.reserved = [{weekday: 'sunday', languages: ['en'], note: "owner's on-camera video"}];
      const summary = await weekly();
      expect(summary.failures).toEqual([]);
      expect(summary.stored).toHaveLength(20);
      expect(runs.some((run) => run.language === 'en' && loadManifest(WEEK)!.slots.some((slot) => slot.date === '2026-12-06' && slot.language === 'en'))).toBe(false);
      expect(loadManifest(WEEK)!.slots.filter((slot) => slot.date === '2026-12-06').map((slot) => slot.language)).toEqual(['hi', 'te']);
      const readme = fs.readFileSync(path.join(storageRoot(), WEEK, 'README.txt'), 'utf8');
      expect(readme).toContain("KEPT FREE FOR YOUR OWN VIDEOS (nothing is made or posted in these slots)\nSun 6 Dec 20:30  EN  owner's on-camera video");
      expect(readme).toContain("Sun 6 Dec 20:30  EN  (yours)  -  kept free for owner's on-camera video");
    });

    it('gives the channel whose Sunday is kept free that Sunday\'s topic on its next day, ahead of the studio\'s list in content/weeks/overrides.json', async () => {
      const ids = Array.from({length: 16}, (_, i) => (i === 0 ? 'load-balancing' : `topic-${String(i + 1).padStart(2, '0')}`));
      fs.writeFileSync(PATHS.curriculum, JSON.stringify({series: 'Test', topics: ids.map(topic)}));
      project.config.languages = ['en', 'hi'];
      project.config.schedule.reserved = [{weekday: 'sunday', languages: ['en'], note: 'on-camera video'}];
      // As the studio writes the file: each approved week's seven topics, in day order.
      fs.mkdirSync(path.dirname(overridesPath()), {recursive: true});
      fs.writeFileSync(overridesPath(), `${JSON.stringify({'2026-W49': ids.slice(0, 7), '2026-W50': ids.slice(7, 14)}, null, 2)}\n`);
      const weeks = ['2026-W49', '2026-W50'];
      for (const [index, friday] of [FRIDAY, new Date('2026-12-04T15:37:00Z')].entries()) {
        const summary = await weekly({now: () => friday});
        expect(summary.week).toBe(weeks[index]);
        expect(summary.failures).toEqual([]);
        // The owner approves the week and the publish job uploads all of it.
        const manifest = loadManifest(weeks[index]!)!;
        saveManifest({...manifest, slots: manifest.slots.map((slot) => ({...slot, status: 'scheduled' as const, videoId: `v-${slot.id}`, url: `https://youtu.be/v-${slot.id}`, channelId: CHANNEL_ID, uploadedAt: friday.toISOString()}))});
      }
      const topicsOf = (language: Language) => weeks.flatMap((week) => loadManifest(week)!.slots).filter((slot) => slot.language === language).map((slot) => `${slot.date} ${slot.topicId}`);
      // Hindi shows topic 7 on Sunday 6 December; English on Monday 7 December, and then the list of week 50 in its order.
      expect(topicsOf('en').slice(5, 8)).toEqual(['2026-12-05 topic-06', '2026-12-07 topic-07', '2026-12-08 topic-08']);
      expect(topicsOf('en').map((entry) => entry.split(' ')[1])).toEqual(ids.slice(0, 12));
      expect(topicsOf('hi').map((entry) => entry.split(' ')[1])).toEqual(ids.slice(0, 14));
      // Topics 13 and 14 come in English in week 51, and the run says so.
      expect(lines).toContain(
        'note: "topic-13" goes out in en in a later week: that channel has fewer free days this week than the list has topics (a day kept free for you, or a topic it lacked shown first), and the rest of the list follows there on the next days, in order.',
      );
    });

    it('does not make a slot planned before it was kept free', async () => {
      await weekly({days: '1'});
      project.config.schedule.reserved = [{weekday: 'monday', languages: ['hi'], note: 'live video'}];
      const manifest = loadManifest(WEEK)!;
      saveManifest({...manifest, slots: manifest.slots.map((slot) => (slot.language === 'hi' ? {...slot, status: 'planned' as const, videoSha256: null} : slot))});
      runs = [];
      await weekly({days: '1'});
      expect(runs).toEqual([]);
      expect(loadManifest(WEEK)!.slots.find((slot) => slot.language === 'hi')!.status).toBe('reserved');
    });
  });

  it('never plans a topic for a channel where the owner covered it with a video of their own', async () => {
    saveOwnVideos([{topicId: 'caching', language: 'en', date: '2026-11-22', url: null}]);
    const summary = await weekly({languages: ['en', 'hi']});
    expect(summary.failures).toEqual([]);
    const topicsOf = (language: Language) => loadManifest(WEEK)!.slots.filter((slot) => slot.language === language).map((slot) => slot.topicId);
    expect(topicsOf('en')).toEqual(['load-balancing', 'sharding', 'queues', 'replication', 'rate-limiting', 'cdn', 'consistent-hashing']);
    expect(topicsOf('hi')).toContain('caching');
  });

  it('never plans a topic for a channel it was handed over on to be uploaded by hand', async () => {
    fs.writeFileSync(PATHS.manualPosts, JSON.stringify({posts: [{date: '2026-11-23', topicId: 'caching', language: 'en', episode: 2, title: 'Caching'}]}));
    const summary = await weekly({languages: ['en', 'hi']});
    expect(summary.failures).toEqual([]);
    const topicsOf = (language: Language) => loadManifest(WEEK)!.slots.filter((slot) => slot.language === language).map((slot) => slot.topicId);
    expect(topicsOf('en')).toEqual(['load-balancing', 'sharding', 'queues', 'replication', 'rate-limiting', 'cdn', 'consistent-hashing']);
    expect(topicsOf('hi')).toContain('caching');
  });

  it('puts a topic the owner lists after Friday on a day they skipped, and makes it', async () => {
    await weekly({days: '3'});
    for (const name of inFolder('Review').filter((file) => file.startsWith('2026-12-02'))) {
      fs.mkdirSync(path.join(storageRoot(), WEEK, 'Skipped'), {recursive: true});
      fs.renameSync(path.join(storageRoot(), WEEK, 'Review', name), path.join(storageRoot(), WEEK, 'Skipped', name));
    }
    runs = [];
    const summary = await weekly({days: '3', topics: ['leader-election'], now: () => new Date('2026-11-28T03:37:00Z')});
    expect(summary.failures).toEqual([]);
    expect(runs.map((run) => `${run.topicId}/${run.language}`)).toEqual(['leader-election/hi', 'leader-election/te', 'leader-election/en']);
    expect(inFolder('Review').filter((file) => file.startsWith('2026-12-02')).filter((file) => file.endsWith('.mp4'))).toEqual(['2026-12-02 Wed 1 EN Leader Election.mp4', '2026-12-02 Wed 1 HI Leader Election.mp4', '2026-12-02 Wed 1 TE Leader Election.mp4']);
    expect(inFolder('Skipped').filter((file) => file.endsWith('.mp4'))).toHaveLength(3);
    expect(loadManifest(WEEK)!.replaced.map((slot) => slot.topicId)).toEqual(['sharding', 'sharding', 'sharding']);
  });

  it('makes a video again when the channel turns burned-in captions on or off, and records which it has', async () => {
    await weekly({days: '1'});
    expect(loadManifest(WEEK)!.slots.map((slot) => slot.burnCaptions)).toEqual([false, false, false]);
    runs = [];
    project.config.brand.burnCaptions = true;
    project.writeConfig(project.config);
    const summary = await weekly({days: '1', now: () => new Date('2026-11-28T03:37:00Z')});
    expect(summary.failures).toEqual([]);
    expect(runs.map((run) => run.language).sort()).toEqual(['en', 'hi', 'te']);
    expect(loadManifest(WEEK)!.slots.map((slot) => slot.burnCaptions)).toEqual([true, true, true]);
    expect(lines.join('\n')).toContain('making it again (the channel burns captions in since; it needs your approval again)');
    const record = JSON.parse(fs.readFileSync(path.join(storageRoot(), WEEK, 'Review', '2026-11-30 Mon 1 HI Load Balancing.json'), 'utf8'));
    expect(record).toMatchObject({template: project.config.brand.template, burnCaptions: true});
  });

  it("records the cast of each video, and a channel's cast leaves its 59-second Shorts as they are", async () => {
    project.config.brand.cast = {design: 'storybook'};
    project.writeConfig(project.config);
    await weekly({days: '1'});
    // A 59-second Short never draws the cast (`drawsCast`), so it is made without it whatever the channel has.
    expect(loadManifest(WEEK)!.slots.map((slot) => slot.cast)).toEqual([null, null, null]);
    const record = JSON.parse(fs.readFileSync(path.join(storageRoot(), WEEK, 'Review', '2026-11-30 Mon 1 HI Load Balancing.json'), 'utf8'));
    expect(record).toMatchObject({cast: null});
    // Nor is one made again when the channel's cast changes.
    runs = [];
    project.config.brand.cast = false;
    project.writeConfig(project.config);
    const summary = await weekly({days: '1', now: () => new Date('2026-11-28T03:37:00Z')});
    expect(summary.failures).toEqual([]);
    expect(runs).toEqual([]);
  });

  it('makes a video again whose record says it was drawn with another cast than the channel draws now', async () => {
    await weekly({days: '1'});
    const manifest = loadManifest(WEEK)!;
    saveManifest({...manifest, slots: manifest.slots.map((slot) => (slot.language === 'hi' ? {...slot, cast: 'storybook'} : slot))});
    runs = [];
    const summary = await weekly({days: '1', now: () => new Date('2026-11-28T03:37:00Z')});
    expect(summary.failures).toEqual([]);
    expect(runs.map((run) => run.language)).toEqual(['hi']);
    expect(lines.join('\n')).toContain("making it again (the channel's cast changed since; it needs your approval again)");
    expect(loadManifest(WEEK)!.slots.map((slot) => slot.cast)).toEqual([null, null, null]);
  });

  describe('words no narrator may say', () => {
    it('makes nothing of a topic whose storyboard the writer cannot get clean, and leaves no storyboard to commit', async () => {
      const real = await import('../../src/llm/generate');
      // The model answers every request, repairs included, with a storyboard that swears.
      const dirty = draftFromModel(['en']);
      dirty.scenes[1]!.narration.en = `This retry loop is bullshit. ${dirty.scenes[1]!.narration.en}`;
      const {client, requests} = fakeClient(Array.from({length: real.MAX_REPAIR_ROUNDS + 1}, () => dirty));
      const swearing: Writer = {...writer, generateStoryboard: (input) => real.generateStoryboard({...input, client})};
      const summary = await weekly({days: '2', deps: {writer: async () => swearing}});
      expect(requests).toHaveLength(real.MAX_REPAIR_ROUNDS + 1);
      expect(summary.failures.map((failure) => `${failure.slotId} ${failure.stage}`).sort()).toEqual(['2026-12-01-1-en storyboard', '2026-12-01-1-hi storyboard', '2026-12-01-1-te storyboard']);
      expect(summary.failures[0]!.message).toMatch(/remove "bullshit"/i);
      expect(runs.some((run) => run.topicId === 'caching')).toBe(false);
      // weekly.yml commits content/storyboards: nothing is there to commit.
      expect(fs.existsSync(storyboardPath('caching'))).toBe(false);
      // Monday's topic, whose storyboard is clean, is made as usual.
      expect(summary.stored).toHaveLength(3);
    });

    it('makes nothing of a committed storyboard with such a word, whoever wrote it', async () => {
      const dirty = sampleStoryboard();
      dirty.scenes[0]!.narration.hi = `${dirty.scenes[0]!.narration.hi} WTF.`;
      project.writeStoryboard(dirty);
      for (const voice of ['silent', 'tts'] as const) {
        runs = [];
        const summary = await weekly({days: '1', voice});
        expect(runs, voice).toEqual([]);
        expect(summary.failures.map((failure) => failure.stage), voice).toEqual(['storyboard', 'storyboard', 'storyboard']);
        expect(summary.failures[0]!.message, voice).toMatch(/scenes\[0\]\.narration\.hi: remove "WTF"/);
      }
    });
  });

  describe('who narrates', () => {
    /** Narrators as the real writer casts them: by the rotation, for the day it is told, each language for its own day. */
    const castingWriter = (config: Config, days: string[]): Writer => {
      const cast = (topicId: string, day: PublishDay, languages: readonly Language[]) => {
        days.push(`${topicId} ${languages.map((language) => `${language} ${typeof day === 'string' ? day : day[language]}`).join(', ')}`);
        return castPersonas(config, {topicId, day, episode: null}, languages);
      };
      return {
        ...writer,
        generateStoryboard: async (input) => ({
          storyboard: withPersonas({...onlyLanguages(sampleStoryboard(), input.languages), topicId: input.topic.id}, cast(input.topic.id, input.day, input.languages)),
          attempts: 1,
          warnings: [],
        }),
        addNarrationLanguages: async (input) => ({
          storyboard: withPersonas({...sampleStoryboard(), topicId: input.topic.id, ...(input.storyboard.persona ? {persona: input.storyboard.persona} : {})}, cast(input.topic.id, input.day, input.languages)),
          attempts: 1,
          warnings: [],
        }),
      };
    };

    it('casts each language for the day its own video goes out, when the channels show a topic on different days', async () => {
      // English keeps Monday free, so it shows each topic a day after Hindi and Telugu; the roast narrates Tuesdays.
      project.config.schedule.reserved = [{weekday: 'monday', languages: ['en'], note: 'live video'}];
      project.config.voice.rotation = {by: 'weekday', weekdays: {tue: 'roast'}};
      const days: string[] = [];
      const summary = await weekly({deps: {writer: async () => castingWriter(project.config, days)}});
      expect(summary.failures).toEqual([]);
      const slots = loadManifest(WEEK)!.slots;
      const dayOf = (topicId: string, language: Language) => slots.find((slot) => slot.topicId === topicId && slot.language === language)?.date;
      expect([dayOf('caching', 'hi'), dayOf('caching', 'te'), dayOf('caching', 'en')]).toEqual(['2026-12-01', '2026-12-01', '2026-12-02']);
      expect(days).toContain('caching en 2026-12-02, hi 2026-12-01, te 2026-12-01');
      // So Tuesday's Hindi and Telugu videos are the roast's, and the English one of the same topic, on Wednesday, is not.
      const caching = JSON.parse(fs.readFileSync(storyboardPath('caching'), 'utf8'));
      expect(caching.persona).toEqual({hi: 'roast', te: 'roast'});
      expect(JSON.parse(fs.readFileSync(storyboardPath('sharding'), 'utf8'))).not.toHaveProperty('persona');
      expect(lines.join('\n')).toContain('narrated by en default, hi roast, te roast (cast for 2026-12-01 (hi, te), 2026-12-02 (en))');
      // Sunday's topic has no English video this week. English shows it next week, on Tuesday (Monday is kept free), which
      // the coming weeks planned ahead tell: its English is cast for that Tuesday, the roast's day, and the log says so.
      expect(dayOf('cdn', 'en')).toBeUndefined();
      expect(days).toContain('cdn en 2026-12-08, hi 2026-12-06, te 2026-12-06');
      expect(JSON.parse(fs.readFileSync(storyboardPath('cdn'), 'utf8')).persona).toEqual({en: 'roast'});
      expect(lines.join('\n')).toContain('note: no English video of "cdn" is planned yet; the coming weeks, planned ahead, give it Tuesday 8 December 2026, so its narrator was cast for that day.');
      // Every narrator written in this run is the one the rotation picks for its video's day. Only the committed storyboard
      // of the first topic, written for the default narrator, goes out in English on a Tuesday, and that is said.
      expect(lines.filter((line) => line.includes('and the rotation picks'))).toEqual([
        '[2026-12-01-1-en] note: its English narration is written for "default", and the rotation picks "roast" for Tuesday 1 December 2026. The storyboard decides; to follow the rotation, change persona.en and rewrite that narration in the new narrator\'s tone.',
      ]);
    });

    it('casts every narration for the day its video really goes out, week after week, while a channel keeps a day free', async () => {
      // English keeps Sunday free, so it falls one more topic behind every week; the roast narrates weekends.
      const ids = Array.from({length: 30}, (_, i) => (i === 0 ? 'load-balancing' : `topic-${String(i + 1).padStart(2, '0')}`));
      fs.writeFileSync(PATHS.curriculum, JSON.stringify({series: 'Test', topics: ids.map(topic)}));
      project.config.languages = ['en', 'hi'];
      project.config.schedule.reserved = [{weekday: 'sunday', languages: ['en'], note: 'on-camera video'}];
      project.config.voice.rotation = {by: 'weekday', weekdays: {sat: 'roast', sun: 'roast'}};
      const fridays = [FRIDAY, new Date('2026-12-04T15:37:00Z')];
      const weeks = ['2026-W49', '2026-W50'];
      for (const [index, friday] of fridays.entries()) {
        const summary = await weekly({now: () => friday, deps: {writer: async () => castingWriter(project.config, [])}});
        expect(summary.week).toBe(weeks[index]);
        expect(summary.failures).toEqual([]);
        // The owner approves the week and the publish job uploads all of it.
        const manifest = loadManifest(weeks[index]!)!;
        saveManifest({...manifest, slots: manifest.slots.map((slot) => ({...slot, status: 'scheduled' as const, videoId: `v-${slot.id}`, url: `https://youtu.be/v-${slot.id}`, channelId: CHANNEL_ID, uploadedAt: friday.toISOString()}))});
      }
      // Week 51 as its Friday run will plan it.
      const next = planWeek({week: '2026-W51', schedule: project.config.schedule, languages: project.config.languages, curriculum: loadCurriculum(), ledger: {published: []}, otherWeeks: weeks.map((week) => loadManifest(week)!), existing: null, overrides: [], now: new Date('2026-12-11T15:37:00Z')});
      // English shows each topic a day later every week: topic 7, Hindi's Sunday topic of week 49, on Monday 7 December, and
      // topics 13 and 14 on Monday and Tuesday of week 51. Each was written before its day was in any week's record.
      const english = [...weeks.flatMap((week) => loadManifest(week)!.slots), ...next.manifest.slots].filter((slot) => slot.language === 'en' && fs.existsSync(storyboardPath(slot.topicId)));
      expect(english.map((slot) => `${slot.date} ${slot.topicId}`)).toEqual(expect.arrayContaining(['2026-12-07 topic-07', '2026-12-14 topic-13', '2026-12-15 topic-14']));
      expect(english).toHaveLength(14);
      // Every English narration is the one the rotation picks for the day its video really goes out.
      const wrong = english.filter((slot) => {
        const written = JSON.parse(fs.readFileSync(storyboardPath(slot.topicId), 'utf8')).persona?.en ?? 'default';
        return written !== castPersona(project.config, {topicId: slot.topicId, day: slot.date, episode: slot.episode}, 'en');
      });
      expect(wrong.map((slot) => `${slot.date} ${slot.topicId}`)).toEqual([]);
      expect(lines.filter((line) => line.includes('and the rotation picks'))).toEqual([]);
    });

    it('casts a language for the day another week gives its video, when the storyboard is written in a later week', async () => {
      // Week 49's run could not write Sunday's storyboard, so Sunday's Hindi video waits there unmade ("failed").
      project.config.languages = ['en', 'hi'];
      project.config.schedule.reserved = [{weekday: 'sunday', languages: ['en'], note: 'on-camera video'}];
      project.config.voice.rotation = {by: 'weekday', weekdays: {sun: 'roast'}};
      const refusing: Writer = {...writer, generateStoryboard: async (input) => (input.topic.id === 'cdn' ? Promise.reject(new Error('the model is down')) : writer.generateStoryboard(input))};
      expect((await weekly({deps: {writer: async () => refusing}})).failures.map((failure) => failure.slotId)).toEqual(['2026-12-06-1-hi']);
      const w49 = loadManifest(WEEK)!;
      expect(w49.slots.filter((slot) => slot.topicId === 'cdn').map((slot) => `${slot.date} ${slot.language} ${slot.status}`)).toEqual(['2026-12-06 hi failed']);
      // The owner approves the rest and the publish job uploads it.
      saveManifest({...w49, slots: w49.slots.map((slot) => (slot.status === 'review' ? {...slot, status: 'scheduled' as const, videoId: `v-${slot.id}`, url: `https://youtu.be/v-${slot.id}`, channelId: CHANNEL_ID} : slot))});
      // Friday's run of week 50 makes English's video of that topic on Monday, and writes the storyboard for every language.
      const days: string[] = [];
      const summary = await weekly({now: () => new Date('2026-12-04T15:37:00Z'), languages: ['en'], days: '1', deps: {writer: async () => castingWriter(project.config, days)}});
      expect(summary.failures).toEqual([]);
      expect(days).toContain('cdn en 2026-12-07, hi 2026-12-06');
      // Hindi goes out on Sunday in week 49, the roast's day; English on Monday in week 50.
      expect(JSON.parse(fs.readFileSync(storyboardPath('cdn'), 'utf8')).persona).toEqual({hi: 'roast'});
    });

    it('does not make a video whose narrator the config cannot voice, even in a free rehearsal, and makes the others', async () => {
      project.writeStoryboard({...sampleStoryboard(), persona: {en: 'ghost'}});
      for (const voice of ['silent', 'tts'] as const) {
        runs = [];
        const summary = await weekly({days: '1', voice});
        expect(runs.map((run) => `${run.topicId}/${run.language}`), voice).toEqual(['load-balancing/hi', 'load-balancing/te']);
        expect(summary.failures, voice).toHaveLength(1);
        expect(summary.failures[0], voice).toMatchObject({slotId: '2026-11-30-1-en', stage: 'storyboard'});
        expect(summary.failures[0]!.message, voice).toMatch(/The English narration of "load-balancing" was written for the persona "ghost": "ghost" is not a narrator persona in config\/channel\.json/);
      }
      expect(loadManifest(WEEK)!.slots.find((slot) => slot.id === '2026-11-30-1-en')).toMatchObject({status: 'failed', lastError: expect.stringContaining('"ghost"')});
    });

    it('says when a storyboard written earlier has another narrator than the rotation picks for the day', async () => {
      project.config.voice.rotation = {by: 'weekday', weekdays: {mon: 'roast'}};
      const summary = await weekly({days: '1'});
      expect(summary.failures).toEqual([]);
      expect(summary.stored).toHaveLength(3);
      expect(lines.join('\n')).toContain(
        '[2026-11-30-1-hi] note: its Hindi narration is written for "default", and the rotation picks "roast" for Monday 30 November 2026. The storyboard decides; to follow the rotation, change persona.hi and rewrite that narration in the new narrator\'s tone.',
      );
      // The week's README.txt says so too, for the owner watching it.
      expect(fs.readFileSync(path.join(storageRoot(), WEEK, 'README.txt'), 'utf8')).toContain('Mon 30 Nov 19:00 HI Load Balancing is narrated by "default"; the rotation picks "roast" for that day.');
    });
  });

  it('records nothing new when a run finds nothing to do, so the Saturday catch-up leaves no commit', async () => {
    await weekly();
    const before = fs.readFileSync(manifestPath(WEEK), 'utf8');
    const stored = fs.readFileSync(path.join(storageRoot(), WEEK, 'week.json'), 'utf8');
    runs = [];
    await weekly({now: () => new Date('2026-11-28T03:37:00Z')});
    expect(runs).toEqual([]);
    expect(fs.readFileSync(manifestPath(WEEK), 'utf8')).toBe(before);
    expect(fs.readFileSync(path.join(storageRoot(), WEEK, 'week.json'), 'utf8')).toBe(stored);
  });
});
