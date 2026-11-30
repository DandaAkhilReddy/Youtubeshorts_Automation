import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {describe, expect, it, onTestFinished} from 'vitest';
import {configSchema, loadConfig} from '../../src/pipeline/config';
import {episodeNumber, isCovered, isPublished, loadCurriculum, loadLedger, loadManualPosts, loadOwnVideos, nextTopic, saveLedger, saveOwnVideos, type Curriculum, type Ledger, type ManualPost} from '../../src/pipeline/topics';

/** A folder of this test's own, removed again when the test is over. */
const scratchDir = (prefix: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  onTestFinished(() => fs.rmSync(dir, {recursive: true, force: true}));
  return dir;
};

const topic = (id: string) => ({
  id,
  title: id,
  kicker: 'Test',
  summary: 'A topic.',
  keyPoints: ['one', 'two', 'three'],
  visualHint: 'boxes',
  visuals: ['diagram' as const],
});
const curriculum: Curriculum = {series: 'Test', topics: [topic('first'), topic('second'), topic('third')]};
const published = (topicId: string, language: 'en' | 'hi' | 'te') => ({
  topicId,
  language,
  videoId: 'v',
  url: 'https://www.youtube.com/shorts/v',
  channelId: null,
  privacyStatus: 'private',
  publishedAt: '2026-11-28T00:00:00.000Z',
});

describe('nextTopic', () => {
  it('starts at the first topic', () => {
    expect(nextTopic(curriculum, {published: []}, ['en', 'hi', 'te'])?.id).toBe('first');
  });

  it('stays on a topic until every language is published', () => {
    const ledger: Ledger = {published: [published('first', 'en'), published('first', 'hi')]};
    expect(nextTopic(curriculum, ledger, ['en', 'hi', 'te'])?.id).toBe('first');
    ledger.published.push(published('first', 'te'));
    expect(nextTopic(curriculum, ledger, ['en', 'hi', 'te'])?.id).toBe('second');
  });

  it('only considers the configured languages', () => {
    expect(nextTopic(curriculum, {published: [published('first', 'en')]}, ['en'])?.id).toBe('second');
  });

  it('counts a topic the owner covered with a video of their own as done in that language', () => {
    const own = [{topicId: 'first', language: 'en' as const, date: '2026-12-06', url: null}];
    expect(nextTopic(curriculum, {published: []}, ['en'], own)?.id).toBe('second');
    expect(nextTopic(curriculum, {published: [published('first', 'hi')]}, ['en', 'hi'], own)?.id).toBe('second');
    expect(nextTopic(curriculum, {published: []}, ['en', 'hi'], own)?.id).toBe('first');
  });

  it('counts a video handed over to be uploaded by hand as published in its language, though the ledger does not list it', () => {
    const handed: ManualPost[] = [{date: '2026-11-30', topicId: 'first', language: 'en', episode: 1, title: 'First explained in 59 seconds'}];
    expect(nextTopic(curriculum, {published: []}, ['en'], [], handed)?.id).toBe('second');
    expect(nextTopic(curriculum, {published: []}, ['en', 'hi'], [], handed)?.id).toBe('first');
    expect(nextTopic(curriculum, {published: [published('first', 'hi')]}, ['en', 'hi'], [], handed)?.id).toBe('second');
    expect(isCovered({published: []}, [], 'first', 'en', handed)).toBe(true);
    expect(isCovered({published: []}, [], 'first', 'hi', handed)).toBe(false);
    expect(isPublished({published: []}, 'first', 'en')).toBe(false);
  });

  it('returns null when everything is published', () => {
    const ledger: Ledger = {published: curriculum.topics.map((t) => published(t.id, 'en'))};
    expect(nextTopic(curriculum, ledger, ['en'])).toBeNull();
  });
});

describe('ledger and curriculum files', () => {
  it('round-trips the owner\'s own videos, treats a missing file as none, and says what a broken one should look like', () => {
    const file = path.join(scratchDir('yts-own-'), 'own-videos.json');
    expect(loadOwnVideos(file)).toEqual([]);
    const videos = [{topicId: 'first', language: 'en' as const, date: '2026-12-06', url: 'https://youtu.be/abc'}];
    saveOwnVideos(videos, file);
    expect(loadOwnVideos(file)).toEqual(videos);
    fs.writeFileSync(file, JSON.stringify({videos: [{topicId: 'first', language: 'fr', date: 'Sunday'}]}));
    expect(() => loadOwnVideos(file)).toThrow(/content\/own-videos\.json must look like/);
  });


  it('reads the videos handed over to be uploaded by hand, treats a missing file as none, and says what a broken one should look like', () => {
    const file = path.join(scratchDir('yts-manual-'), 'manual-posts.json');
    expect(loadManualPosts(file)).toEqual([]);
    const posts = [{date: '2026-11-30', topicId: 'first', language: 'en', episode: 1, title: 'First explained in 59 seconds'}];
    fs.writeFileSync(file, JSON.stringify({about: 'Handed to the owner to upload by hand.', posts}));
    expect(loadManualPosts(file)).toEqual(posts);
    fs.writeFileSync(file, JSON.stringify({posts}));
    expect(loadManualPosts(file)).toEqual(posts);
    fs.writeFileSync(file, JSON.stringify({posts: [{...posts[0], language: 'fr'}]}));
    expect(() => loadManualPosts(file)).toThrow(/content\/manual-posts\.json must look like .*posts\.0\.language/);
    // A misspelt field is refused rather than read as a post without it.
    fs.writeFileSync(file, JSON.stringify({posts: [{...posts[0], topicID: 'first'}]}));
    expect(() => loadManualPosts(file)).toThrow(/content\/manual-posts\.json must look like/);
  });

  it('lists in content/manual-posts.json only topics of the curriculum, once per language, each at the episode number its header shows', () => {
    const committed = loadManualPosts();
    const series = loadCurriculum();
    for (const post of committed) expect(episodeNumber(series, post.topicId), `${post.topicId} in ${post.language}`).toBe(post.episode);
    const keys = committed.map((post) => `${post.topicId}/${post.language}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('round-trips the ledger and treats a missing file as empty', () => {
    const file = path.join(scratchDir('yts-ledger-'), 'ledger.json');
    expect(loadLedger(file)).toEqual({published: []});
    const ledger: Ledger = {published: [published('first', 'te')]};
    saveLedger(ledger, file);
    expect(loadLedger(file)).toEqual(ledger);
    expect(isPublished(ledger, 'first', 'te')).toBe(true);
    expect(isPublished(ledger, 'first', 'en')).toBe(false);
  });

  it('rejects a curriculum that lists a topic twice', () => {
    const file = path.join(scratchDir('yts-curriculum-'), 'curriculum.json');
    fs.writeFileSync(file, JSON.stringify({series: 'Test', topics: [topic('same'), topic('same')]}));
    expect(() => loadCurriculum(file)).toThrow(/twice/);
  });

  it('numbers episodes from one', () => {
    expect(episodeNumber(curriculum, 'second')).toBe(2);
    expect(episodeNumber(curriculum, 'missing')).toBeNull();
  });
});

describe('config', () => {
  it('loads the committed config', () => {
    const config = loadConfig();
    expect(config.languages.length).toBeGreaterThan(0);
    // Nothing goes public by accident: the committed default must stay private.
    expect(config.youtube.privacyStatus).toBe('private');
  });

  it('rejects unknown settings instead of ignoring a typo', () => {
    const raw = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')) as Record<string, unknown>;
    expect(configSchema.safeParse({...raw, privacystatus: 'public'}).success).toBe(false);
  });
});
