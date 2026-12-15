/**
 * The three 3-minute Shorts handed over on 13 December, and video 1 as remade and handed over on 14 December, as they
 * were handed over. Their posts in content/manual-posts.json record the words their takes said (`spokenSha256`), so
 * their narrations count as voiced, and the template of 14 December and the series' ending, which they were made
 * before, find only warnings in them, each rule once: they keep validating, so CI stays green, until the owner asks for
 * a remake. One spoken word changed makes a narration a new one, held to every rule of the template as an error. Their
 * YouTube text, which no take says, names the channel Dr. Punch; their narration keeps the name they were voiced with.
 * Both versions of video 1 handed over are kept as fixtures, so that content/shorts3 can hold the next one.
 * The checks read the committed posts and lessons, and the owner's series as a caller names it.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import type {SpokenBrand} from '../../src/core/brand';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {inspectStoryboard, spokenFingerprint} from '../../src/pipeline/inspect';
import {handedOverSpoken, loadManualPosts} from '../../src/pipeline/topics';

const SERIES: SpokenBrand = {spokenName: 'Doctor Punch', hookLine: "Want to know how? Here's how.", subscribeLine: 'If this is helping, tap subscribe.', outroAsk: 'Want to know?'};
/** The channel's name before 14 December, written or said ("Dr. AgentChains", "Doctor Agent Chains"), and the owner's: never its web address. */
const OLD_NAME = /agent ?chains(?!\.ai)|akhil ?reddy ?danda/i;
/** What the series' ending finds in an outro voiced before it: "Next episode:" or "Next lesson:", and the name the channel had then. */
const ENDING = [/^the outro opens with "Next (episode|lesson): /, /^the outro does not say "Subscribe to Doctor Punch"\. /];
const TOPICS = ['what-is-mcp', 'mcp-host-client-server', 'mcp-tool-call-flow'];
/** Where each storyboard handed over on 13 December is kept: video 1 has been remade since, so its handed-over version is a fixture. */
const fileOf = (topic: string): string => (topic === 'what-is-mcp' ? 'tests/fixtures/shorts3/handed-over/what-is-mcp.json' : `content/shorts3/${topic}.json`);
/** Video 1 as remade on the template and handed over on 14 December. */
const REMADE = 'tests/fixtures/shorts3/handed-over/what-is-mcp-2026-12-14.json';
/** Every storyboard handed over of a topic: video 1 twice, as handed over on 13 December and on 14 December. */
const handedOverFiles = (topic: string): string[] => (topic === 'what-is-mcp' ? [fileOf(topic), REMADE] : [fileOf(topic)]);
const parse = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
const read = (topic: string): StoryboardV2 => parse(fileOf(topic));
const inspect = (board: StoryboardV2) => inspectStoryboard(board, ['en'], {format: 'short3', series: SERIES});

describe('the 3-minute Shorts handed over before the template', () => {
  it('validate with warnings only: their posts record the words they say, so their narration counts as voiced', () => {
    for (const topic of TOPICS) {
      const inspection = inspect(read(topic));
      expect(inspection.ok, topic).toBe(true);
      expect(inspection.issues.filter((issue) => issue.level === 'error'), topic).toEqual([]);
      // The template's rules are there, as warnings, each once.
      const said = inspection.issues.map((issue) => issue.message);
      for (const rule of [/^the hook ends /, /^the hook opens with "Why"/, /^"Three parts:" counts the parts of the video\. .* 3 more places of this narration do the same\./, /^the recap counts /, /^an agenda reads the plan aloud/, /^there is no why scene/]) {
        expect(said.filter((message) => rule.test(message)), `${topic}: ${rule}`).toHaveLength(1);
      }
      // And the series' ending, which came after them: a warning for each of its rules.
      for (const rule of ENDING) {
        expect(inspection.issues.filter((issue) => rule.test(issue.message)).map((issue) => issue.level), `${topic}: ${rule}`).toEqual(['warning']);
      }
    }
  }, 60_000);

  it('are held to every rule of the template, as errors, once one spoken word changes', () => {
    for (const topic of TOPICS) {
      const board = read(topic);
      const teach = board.scenes.findIndex((scene) => scene.role === 'teach');
      board.scenes[teach]!.narration.en = board.scenes[teach]!.narration.en.replace(/\.$/u, ', really.');
      const inspection = inspect(board);
      expect(inspection.ok, topic).toBe(false);
      const errors = inspection.issues.filter((issue) => issue.level === 'error').map((issue) => issue.message);
      for (const rule of [/^the hook ends /, /^the hook opens with "Why"/, /^"Three parts:" counts the parts/, /^"Part one" names a part/, /^the recap counts /, /^an agenda reads the plan aloud/, /^there is no why scene/, ...ENDING]) {
        expect(errors.filter((message) => rule.test(message)), `${topic}: ${rule}`).toHaveLength(1);
      }
    }
  }, 60_000);

  it('name the channel as it is named now in their YouTube text, which no take says: only their narration keeps the name they were voiced with', () => {
    const posts = loadManualPosts();
    for (const topic of TOPICS) {
      // Video 1 as handed over on 13 December, and as remade and handed over on 14 December.
      for (const file of handedOverFiles(topic)) {
        const board = parse(file);
        const {scenes, ...rest} = board;
        const unspoken = JSON.stringify([rest, scenes.map(({narration: _narration, ...scene}) => scene)]);
        expect(unspoken, file).not.toMatch(OLD_NAME);
        expect(board.youtube.en!.tags, file).toContain('Dr. Punch');
        expect(scenes.map((scene) => scene.narration.en).join(' '), file).toMatch(OLD_NAME);
        // The words the post records, so the narration still counts as voiced.
        expect(handedOverSpoken(posts, topic, 'en', spokenFingerprint(board, 'en')!), file).toBeDefined();
      }
    }
  });

  it('stay voiced when a cue marker moves, which re-times a step and keeps the take', () => {
    const board = read('mcp-host-client-server');
    const teach = board.scenes.findIndex((scene) => scene.role === 'teach');
    const raw = board.scenes[teach]!.narration.en;
    const first = raw.match(/\{[a-z][a-z0-9_-]*\}/u)![0];
    board.scenes[teach]!.narration.en = `${first}${raw.replace(first, '')}`;
    const inspection = inspect(board);
    expect(inspection.ok).toBe(true);
    expect(inspection.issues.filter((issue) => issue.level === 'error')).toEqual([]);
  }, 60_000);
});

describe('video 1, remade on the template of 14 December', () => {
  const remade = (): StoryboardV2 => parse(REMADE);

  it('is a new narration: the words the 13 December post records are not the words it says, and the 14 December post records the ones it says', () => {
    const postOf = (date: string) => loadManualPosts().find((each) => each.topicId === 'what-is-mcp' && each.format === 'short3' && each.date === date);
    const post = postOf('2026-12-13');
    expect(post?.spokenSha256).toBeDefined();
    expect(spokenFingerprint(remade(), 'en')).not.toBe(post!.spokenSha256);
    expect(spokenFingerprint(read('what-is-mcp'), 'en')).toBe(post!.spokenSha256);
    // As remade, recorded and handed over on 14 December.
    expect(postOf('2026-12-14')?.spokenSha256).toBe('7da06ce2446a16826ef2784968e48884c25b7591d1bbd10d2318fc2571bc6941');
    expect(spokenFingerprint(remade(), 'en')).toBe(postOf('2026-12-14')!.spokenSha256);
  });

  it('passes every rule of the template with nothing to say, and is told of the ending that came after it, as it is voiced, in warnings', () => {
    const inspection = inspect(remade());
    expect(inspection.ok).toBe(true);
    expect(inspection.issues.filter((issue) => issue.level === 'error')).toEqual([]);
    const said = inspection.issues.map((issue) => issue.message);
    for (const rule of [/^the hook ends /, /^the hook opens with "Why"/, /counts the parts/, /names a part/, /^the recap counts /, /^an agenda reads the plan aloud/, /^there is no why scene/]) {
      expect(said.filter((message) => rule.test(message)), String(rule)).toEqual([]);
    }
    // Its outro, "Next episode: host, client, server. Subscribe to ... to follow the series.", each rule once.
    const outro = `scenes[${remade().scenes.findIndex((scene) => scene.role === 'outro')}].narration.en`;
    expect(inspection.issues.filter((issue) => issue.path === outro).map((issue) => `${issue.level}: ${issue.message}`)).toEqual([
      expect.stringMatching(/^warning: the outro opens with "Next episode: host, client, server\."; .* It is voiced already/),
      expect.stringMatching(/^warning: the outro says "Next episode: host, client, server\.": .* It is voiced already/),
      expect.stringMatching(/^warning: the outro does not say "Subscribe to Doctor Punch"\. .* It is voiced already/),
    ]);
    // One word of it changed is a new narration, held to the ending as errors.
    const board = remade();
    const at = board.scenes.findIndex((scene) => scene.role === 'outro');
    board.scenes[at]!.narration.en = board.scenes[at]!.narration.en.replace('host, client, server', 'host, client, servers');
    expect(inspect(board).issues.filter((issue) => issue.path === outro).map((issue) => issue.level)).toEqual(['error', 'error', 'error']);
  }, 60_000);
});
