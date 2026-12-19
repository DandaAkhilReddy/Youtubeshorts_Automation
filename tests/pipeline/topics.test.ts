import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {describe, expect, it, onTestFinished} from 'vitest';
import {configSchema, loadConfig} from '../../src/pipeline/config';
import {PATHS, ROOT, projectPaths, storyboardPath} from '../../src/pipeline/paths';
import {
  episodeNumber,
  episodeOf,
  handedOver,
  handedOverSpoken,
  isCovered,
  isPublished,
  lessonEpisode,
  lessonsSchema,
  loadCurriculum,
  loadLedger,
  loadLessons,
  loadManualPosts,
  loadOwnVideos,
  nextTopic,
  saveLedger,
  saveOwnVideos,
  type Curriculum,
  type Ledger,
  type Lessons,
  type ManualPost,
} from '../../src/pipeline/topics';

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

  it('counts a post for the format it was made in only: a 3-minute Short handed over does not cover the 59-second topic', () => {
    const short3: ManualPost = {date: '2026-12-13', topicId: 'first', language: 'en', episode: 1, title: 'First in 3 minutes', format: 'short3'};
    expect(nextTopic(curriculum, {published: []}, ['en'], [], [short3])?.id).toBe('first');
    expect(isCovered({published: []}, [], 'first', 'en', [short3])).toBe(false);
    expect(handedOver([short3], 'first', 'en')).toBeUndefined();
    expect(handedOver([short3], 'first', 'en', 'short59')).toBeUndefined();
    expect(handedOver([short3], 'first', 'en', 'short3')).toBe(short3);
    // A post without a format is a 59-second Short, as every post was before there were formats.
    const short59: ManualPost = {date: '2026-11-30', topicId: 'first', language: 'en', episode: 1, title: 'First explained in 59 seconds'};
    expect(handedOver([short59], 'first', 'en')).toBe(short59);
    expect(handedOver([short59], 'first', 'en', 'short3')).toBeUndefined();
    expect(handedOver([short59, short3], 'first', 'hi', 'short3')).toBeUndefined();
  });

  it('finds the 3-minute Short of a topic handed over with the words it says, among the posts of a topic remade since', () => {
    const OLD = 'a'.repeat(64);
    const NEW = 'b'.repeat(64);
    const first: ManualPost = {date: '2026-12-13', topicId: 'first', language: 'en', episode: 1, title: 'First in 3 minutes', format: 'short3', spokenSha256: OLD};
    const remade: ManualPost = {...first, date: '2026-12-20', title: 'First, remade', spokenSha256: NEW};
    expect(handedOverSpoken([first, remade], 'first', 'en', OLD)).toBe(first);
    expect(handedOverSpoken([first, remade], 'first', 'en', NEW)).toBe(remade);
    expect(handedOverSpoken([first, remade], 'first', 'en', 'c'.repeat(64))).toBeUndefined();
    expect(handedOverSpoken([first, remade], 'first', 'hi', OLD)).toBeUndefined();
    expect(handedOverSpoken([first], 'second', 'en', OLD)).toBeUndefined();
    // Only a post of a 3-minute Short says what its take said.
    expect(handedOverSpoken([{...first, format: undefined}], 'first', 'en', OLD)).toBeUndefined();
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
    // A record may say the format it was made in; one that names a format there is not is refused.
    const short3 = [...posts, {date: '2026-12-13', topicId: 'first', language: 'en', episode: 1, title: 'First in 3 minutes', format: 'short3'}];
    fs.writeFileSync(file, JSON.stringify({posts: short3}));
    expect(loadManualPosts(file)).toEqual(short3);
    fs.writeFileSync(file, JSON.stringify({posts: [{...short3[1], format: 'short10'}]}));
    expect(() => loadManualPosts(file)).toThrow(/content\/manual-posts\.json must look like .*posts\.0\.format/);
    // A misspelt field is refused rather than read as a post without it.
    fs.writeFileSync(file, JSON.stringify({posts: [{...posts[0], topicID: 'first'}]}));
    expect(() => loadManualPosts(file)).toThrow(/content\/manual-posts\.json must look like/);
    // A 3-minute Short records the words its take says, as a SHA-256 in hex; anything else is refused.
    const spoken = [{...short3[1]!, spokenSha256: '27668a1d6e2f42d37485f43bf46d3b3cbcfb229fa86770d2d530583c235b9eb3'}];
    fs.writeFileSync(file, JSON.stringify({posts: spoken}));
    expect(loadManualPosts(file)).toEqual(spoken);
    for (const spokenSha256 of ['27668a1d', 'X'.repeat(64), '27668A1D6E2F42D37485F43BF46D3B3CBCFB229FA86770D2D530583C235B9EB3']) {
      fs.writeFileSync(file, JSON.stringify({posts: [{...spoken[0], spokenSha256}]}));
      expect(() => loadManualPosts(file), spokenSha256).toThrow(/content\/manual-posts\.json must look like .*posts\.0\.spokenSha256/);
    }
  });

  it('lists in content/manual-posts.json only topics of their series, once per language and format, each at the episode number its header shows', () => {
    const committed = loadManualPosts();
    // A 59-second Short is numbered by the curriculum, a 3-minute Short by the lessons. A 3-minute Short handed over
    // before its day was re-planned keeps the number its header showed: its topic is in no day now, and has none.
    const replanned: string[] = [];
    for (const post of committed) {
      const now = episodeOf(post.topicId, post.format);
      if (now === null && post.format === 'short3') replanned.push(`${post.topicId} ${post.episode}`);
      else expect(now, `${post.topicId} in ${post.language} (${post.format ?? 'short59'})`).toBe(post.episode);
    }
    expect(replanned).toEqual(['mcp-host-client-server 2', 'mcp-tool-call-flow 3']);
    // A 3-minute Short remade is handed over again, with the words of its new take: once per narration.
    const keys = committed.map((post) => `${post.topicId}/${post.language}/${post.format ?? 'short59'}/${post.spokenSha256 ?? ''}`);
    expect(new Set(keys).size).toBe(keys.length);
    // Only a 3-minute Short records the words of its take, and every one handed over does.
    for (const post of committed) expect(post.spokenSha256 !== undefined, `${post.topicId} in ${post.language} (${post.format ?? 'short59'})`).toBe(post.format === 'short3');
  });

  it('keeps the record of the words of the three 3-minute Shorts handed over on 13 December: hashes only, of storyboards no longer in the repository', () => {
    // As the template of 14 December computed them, from the storyboards whose take keys the delivered videos were made
    // with. Those storyboards said the channel's old name, and are gone; the record of what was handed over stays.
    const HANDED_OVER: Record<string, string> = {
      'what-is-mcp': '27668a1d6e2f42d37485f43bf46d3b3cbcfb229fa86770d2d530583c235b9eb3',
      'mcp-host-client-server': '1cf6bb80ffdb88ea002988d67a97071d851c027ea0c122281df081296bc57856',
      'mcp-tool-call-flow': '43e6ec81a1f1f5f53375301698d9afe5f26fe5ecb7cc6c1aacbba2114a249d88',
    };
    const posts = loadManualPosts().filter((post) => post.format === 'short3' && post.date === '2026-12-13');
    expect(Object.fromEntries(posts.map((post) => [post.topicId, post.spokenSha256]))).toEqual(HANDED_OVER);
    // Videos 2 and 3 of that day have no 3-minute storyboard now: nothing of theirs counts as voiced.
    for (const topic of ['mcp-host-client-server', 'mcp-tool-call-flow']) expect(fs.existsSync(storyboardPath(topic, 'short3')), topic).toBe(false);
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

describe('the lessons of the 3-minute series', () => {
  const lessons: Lessons = {
    lessons: [
      {id: 'day-one', title: 'Day one', topics: ['alpha', 'beta', 'gamma']},
      {id: 'day-two', title: 'Day two', topics: ['delta', 'epsilon', 'zeta']},
    ],
  };
  const write = (content: unknown): string => {
    const file = path.join(scratchDir('yts-lessons-'), 'lessons.json');
    fs.writeFileSync(file, JSON.stringify(content));
    return file;
  };

  it('number a topic by its place in the lessons\' topics laid end to end, from 1', () => {
    expect(['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'].map((id) => lessonEpisode(lessons, id))).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('give a topic no lesson lists no number', () => {
    expect(lessonEpisode(lessons, 'load-balancing')).toBeNull();
    expect(lessonEpisode(lessons, 'day-one')).toBeNull();
  });

  it('are days of exactly three topics, each with an id and a title, and may say what their plan is', () => {
    expect(lessonsSchema.safeParse(lessons).success).toBe(true);
    expect(lessonsSchema.safeParse({about: 'One concept a day.', ...lessons}).success).toBe(true);
    expect(lessonsSchema.safeParse({about: 3, ...lessons}).success).toBe(false);
    const day = lessons.lessons[0]!;
    // A day may carry its plan: the concept, the everyday story, and a working title and a line for each of its videos.
    const videos = ['one', 'two', 'three'].map((title) => ({title, shows: `What video ${title} shows.`}));
    expect(lessonsSchema.safeParse({lessons: [{...day, concept: 'One idea.', story: 'Where people meet it.', videos}]}).success).toBe(true);
    for (const broken of [
      {lessons: [{...day, videos: videos.slice(0, 2)}]},
      {lessons: [{...day, videos: [...videos.slice(0, 2), {title: 'three'}]}]},
      {lessons: [{...day, videos: [...videos.slice(0, 2), {...videos[2], extra: true}]}]},
      {lessons: [{...day, concept: ''}]},
      {lessons: [{...day, story: 3}]},
      {lessons: []},
      {lessons: [{...day, topics: ['alpha', 'beta']}]},
      {lessons: [{...day, topics: ['alpha', 'beta', 'gamma', 'delta']}]},
      {lessons: [{...day, topics: ['alpha', 'beta', 'Not An Id']}]},
      {lessons: [{...day, title: ''}]},
      {lessons: [{id: day.id, topics: day.topics}]},
      {lessons: [{...day, extra: true}]},
      {series: 'x', lessons: lessons.lessons},
    ]) {
      expect(lessonsSchema.safeParse(broken).success, JSON.stringify(broken)).toBe(false);
    }
  });

  it('are loaded from a file, which may list no lesson and no topic twice', () => {
    expect(loadLessons(write(lessons))).toEqual(lessons);
    expect(() => loadLessons(write({lessons: [lessons.lessons[0], {...lessons.lessons[1], id: 'day-one'}]}))).toThrow(/lists lesson "day-one" twice/);
    expect(() => loadLessons(write({lessons: [lessons.lessons[0], {...lessons.lessons[1], topics: ['delta', 'alpha', 'zeta']}]}))).toThrow(/lists topic "alpha" twice/);
    expect(() => loadLessons(write({lessons: [{id: 'day-one', title: 'Day one', topics: ['alpha']}]}))).toThrow(/content\/lessons\.json must look like .*exactly three topic ids/);
  });

  it('are the MCP day, one concept in three videos, then the 29 concept days planned on 19 December, 90 topics, "What is MCP?" first', () => {
    const committed = loadLessons(path.join(ROOT, 'content', 'lessons.json'));
    expect(committed.lessons.map((lesson) => [lesson.id, lesson.title])).toEqual([
      ['mcp-end-to-end', 'MCP, end to end'],
      ['mcp-on-the-wire', 'Inside an MCP message'],
      ['mcp-tools', 'Tools AI can use'],
      ['mcp-resources-prompts', 'Resources and prompts'],
      ['mcp-errors', 'When a tool call fails'],
      ['mcp-auth', 'Who said you could?'],
      ['mcp-remote-servers', 'MCP servers in the cloud'],
      ['how-ai-reads', 'How AI reads text'],
      ['meaning-as-numbers', 'Meaning as numbers'],
      ['how-ai-pays-attention', 'How AI pays attention'],
      ['inside-a-transformer', 'Inside a transformer'],
      ['learning-vs-answering', 'Learning vs answering'],
      ['why-ai-needs-gpus', 'Why AI needs GPUs'],
      ['ai-short-term-memory', "AI's short-term memory"],
      ['why-answers-differ', 'Why AI answers differ'],
      ['how-search-finds-it', 'How search finds it'],
      ['ai-with-an-open-book', 'AI with an open book'],
      ['finding-by-meaning', 'Finding by meaning'],
      ['cutting-docs-for-ai', 'Cutting docs for AI'],
      ['how-ai-remembers-you', 'How AI remembers you'],
      ['why-ai-searches-the-web', 'Why AI searches the web'],
      ['how-ai-uses-tools', 'How AI uses tools'],
      ['the-agent-loop', 'The agent loop'],
      ['how-agents-plan', 'How agents plan'],
      ['teams-of-agents', 'Teams of AI agents'],
      ['agents-end-to-end', 'Agents, end to end'],
      ['why-ai-makes-things-up', 'Why AI makes things up'],
      ['prompt-injection', 'Hidden orders in text'],
      ['testing-an-ai', 'Testing an AI'],
      ['keeping-agents-safe', 'Keeping AI agents safe'],
    ]);
    expect(committed.lessons.flatMap((lesson) => lesson.topics)).toEqual([
      // Each day: the concept, its network layer ("Where the Seconds Go") and its hardware layer ("Inside the Hardware").
      'what-is-mcp',
      'mcp-call-network',
      'mcp-call-hardware',
      'mcp-json-rpc',
      'mcp-transports',
      'mcp-message-hardware',
      'mcp-tools-list',
      'mcp-tools-network',
      'mcp-tools-hardware',
      'mcp-tools-resources-prompts',
      'mcp-resources-network',
      'mcp-resources-hardware',
      'mcp-tool-errors',
      'mcp-errors-network',
      'mcp-errors-hardware',
      'mcp-authorization',
      'mcp-auth-network',
      'mcp-auth-hardware',
      'mcp-local-vs-remote',
      'mcp-remote-network',
      'mcp-remote-hardware',
      'ai-tokens',
      'ai-tokens-network',
      'ai-tokens-hardware',
      'ai-embeddings',
      'ai-embeddings-network',
      'ai-embeddings-hardware',
      'ai-attention',
      'ai-attention-network',
      'ai-attention-hardware',
      'ai-transformer',
      'ai-transformer-network',
      'ai-transformer-hardware',
      'ai-training-inference',
      'ai-training-network',
      'ai-training-hardware',
      'ai-gpus',
      'ai-gpus-network',
      'ai-gpus-hardware',
      'ai-context-window',
      'ai-context-network',
      'ai-context-hardware',
      'ai-sampling',
      'ai-sampling-network',
      'ai-sampling-hardware',
      'search-index',
      'search-index-network',
      'search-index-hardware',
      'rag-open-book',
      'rag-network',
      'rag-hardware',
      'vector-database',
      'vector-search-network',
      'vector-search-hardware',
      'doc-chunking',
      'doc-chunking-network',
      'doc-chunking-hardware',
      'ai-memory',
      'ai-memory-network',
      'ai-memory-hardware',
      'ai-web-search',
      'ai-web-search-network',
      'ai-web-search-hardware',
      'how-model-picks-tool',
      'tool-calling-network',
      'tool-calling-hardware',
      'agent-loop',
      'agent-loop-network',
      'agent-loop-hardware',
      'agent-planning',
      'agent-planning-network',
      'agent-planning-hardware',
      'multi-agent',
      'multi-agent-network',
      'multi-agent-hardware',
      'one-agent-request',
      'agents-end-to-end-network',
      'agents-end-to-end-hardware',
      'ai-hallucinations',
      'ai-hallucinations-network',
      'ai-hallucinations-hardware',
      'tool-result-prompt-injection',
      'prompt-injection-network',
      'prompt-injection-hardware',
      'ai-evals',
      'ai-evals-network',
      'ai-evals-hardware',
      'ai-guardrails',
      'ai-guardrails-network',
      'ai-guardrails-hardware',
    ]);
    expect(lessonEpisode(committed, 'what-is-mcp')).toBe(1);
    expect(lessonEpisode(committed, 'mcp-call-network')).toBe(2);
    expect(lessonEpisode(committed, 'mcp-call-hardware')).toBe(3);
    expect(lessonEpisode(committed, 'mcp-json-rpc')).toBe(4);
    expect(lessonEpisode(committed, 'ai-guardrails-hardware')).toBe(90);
    // Every day after the first carries its plan: the concept, the everyday story, and a title and a line for each video.
    for (const lesson of committed.lessons.slice(1)) expect([lesson.concept, lesson.story, lesson.videos?.length], lesson.id).toEqual([expect.any(String), expect.any(String), 3]);
    // Videos 2 and 3 of the plan before, handed over on 13 December, are in no day now.
    expect(lessonEpisode(committed, 'mcp-host-client-server')).toBeNull();
    expect(lessonEpisode(committed, 'mcp-tool-call-flow')).toBeNull();
    // The days after the first are planned as concept days, and the file says so.
    expect(committed.about).toMatch(/video 1 explains it, video 2 its network layer .*, video 3 its hardware layer/);
    expect(committed.about).toMatch(/Days 2 to 30 were planned as concept days/);
  });

  it('number a 3-minute Short, and the curriculum a 59-second one: each series counts on its own', () => {
    const root = scratchDir('yts-episodes-');
    const before = {...PATHS};
    Object.assign(PATHS, projectPaths(root));
    onTestFinished(() => void Object.assign(PATHS, before));
    // A project with neither list numbers nothing.
    expect(episodeOf('second')).toBeNull();
    expect(episodeOf('second', 'short3')).toBeNull();
    fs.mkdirSync(path.join(root, 'content'), {recursive: true});
    fs.writeFileSync(PATHS.curriculum, JSON.stringify({series: 'Test', topics: [topic('first'), topic('second'), topic('alpha')]}));
    fs.writeFileSync(PATHS.lessons, JSON.stringify({lessons: [{id: 'day-one', title: 'Day one', topics: ['alpha', 'second', 'gamma']}]}));
    // The same topic has one number in each series.
    expect(episodeOf('second')).toBe(2);
    expect(episodeOf('second', 'short59')).toBe(2);
    expect(episodeOf('second', 'short3')).toBe(2);
    expect(episodeOf('alpha')).toBe(3);
    expect(episodeOf('alpha', 'short3')).toBe(1);
    // A topic only the curriculum lists has no number as a 3-minute Short, and the other way round.
    expect(episodeOf('first', 'short3')).toBeNull();
    expect(episodeOf('gamma')).toBeNull();
    expect(episodeOf('gamma', 'short3')).toBe(3);
  });

  it('leave the numbers of the 59-second series as they were', () => {
    const committed = loadCurriculum(path.join(ROOT, 'content', 'curriculum.json'));
    expect(episodeNumber(committed, committed.topics[0]!.id)).toBe(1);
    expect(episodeNumber(committed, committed.topics[1]!.id)).toBe(2);
    expect(episodeOf(committed.topics[1]!.id)).toBe(2);
  });
});
