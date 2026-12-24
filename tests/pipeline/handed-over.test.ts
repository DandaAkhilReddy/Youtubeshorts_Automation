/**
 * Video 1 as handed over on 16 December (tests/fixtures/shorts3/handed-over, moved there when the everyday remake took
 * its place in content/shorts3), remade after it was handed over on 15 December: it is written to the line and
 * the ending of 15 December ("Watch the next video:", the standard ending of section 8.7, heard for 13 s or more), with
 * delivery tags, so it says new words and is a new narration, held to every rule. A delivery tag changes what the voice
 * is sent, not the words. The storyboards handed over before it said the channel's old name or the line before 15
 * December; the posts keep the hashes of their words, which the remake says none of.
 * The checks read the committed posts and lessons, and the owner's series as a caller names it.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import type {SpokenBrand} from '../../src/core/brand';
import {parseNarration} from '../../src/core/narration';
import {storyboardV2Schema, type SceneRole, type StoryboardV2} from '../../src/core/storyboard';
import {validateStoryboard} from '../../src/core/validate';
import {channelComesNext, channelTempo, inspectStoryboard, narrationFingerprint, publishedNarrations, spokenFingerprint} from '../../src/pipeline/inspect';
import {loadManualPosts} from '../../src/pipeline/topics';
import {lintStoryboard} from '../../src/video/lint';
import {STAGE, STAGE_WITH_CAPTIONS, STAGE_LOW_CAPTIONS} from '../../src/video/theme';

const SERIES: SpokenBrand = {spokenName: 'Akhil Reddy Danda', hookLine: "Want to know how? Here's how.", subscribeLine: 'If this is helping, tap subscribe.', outroAsk: 'Want to know?'};
/** The pace of the owner's English voice as recorded, as config/channel.json has it. */
const PACE = 0.94;
/** Video 1 as handed over on 16 December, its ending leading into video 2. */
const VIDEO_1 = 'tests/fixtures/shorts3/handed-over/what-is-mcp.json';
const parse = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
/** The words the scene of a role says, cue markers left out. */
const sceneSays = (board: StoryboardV2, role: SceneRole): string => parseNarration(board.scenes.find((scene) => scene.role === role)!.narration.en).text;

describe('video 1, remade with the line and the ending of 15 December', () => {
  const NEXT = 'Order forty two came back in two seconds. Where... did the seconds go?';
  /** The tempo the owner's English voice teaches at (config/channel.json): a twentieth faster than recorded, pitch kept. */
  const TEMPO = 1.05;
  /** The tempo its ending is played at: as recorded. */
  const ENDING_TEMPO = 1;
  const OUTRO = "Want to know? Watch the next video: where the seconds go. Subscribe to Akhil Reddy Danda so you don't miss it.";
  /** The stage low captions leave the picture, 656 px tall: video 1 lays out on it too. */
  const LOW_STAGE = STAGE_LOW_CAPTIONS;
  const raw = (): unknown => JSON.parse(fs.readFileSync(VIDEO_1, 'utf8'));
  const video1 = (): StoryboardV2 => parse(VIDEO_1);
  const sceneOf = (board: StoryboardV2, role: SceneRole) => board.scenes.find((scene) => scene.role === role)!;
  const pathOf = (board: StoryboardV2, role: SceneRole): string => `scenes[${board.scenes.findIndex((scene) => scene.role === role)}].narration.en`;
  /** Every delivery tag taken out of a narration, with the space before it. */
  const untagged = (text: string): string => text.replace(/\s*\[[a-z ]+\]/g, '').trim();
  /** What validating video 1 finds, held to the series at a pace, as the first episode and with what the plan has next: as a new narration unless told it is voiced. */
  const validated = (input: unknown, pace: number, voiced = false) =>
    validateStoryboard(input, {
      format: 'short3',
      pace: () => pace,
      voiceTempo: () => TEMPO,
      endingTempo: () => ENDING_TEMPO,
      voiced: () => voiced,
      series: SERIES,
      previousNext: () => undefined,
      comesNext: channelComesNext(),
    });

  it('asks where the seconds went over You, the Chat App and the MCP Server, one under the other, and draws nothing to read under the full subscribe card', () => {
    const board = video1();
    // find_order 42 goes down to the server as the answer comes back, "shipped" comes back up to You, a count on You
    // runs to 2.0 s, and the three boxes dim under the question.
    expect(sceneOf(board, 'next').visual).toEqual({
      type: 'diagram',
      rows: [['you'], ['chat'], ['srv']],
      nodes: [
        {id: 'you', kind: 'user', label: 'You', sub: 'shop owner'},
        {id: 'chat', kind: 'client', label: 'Chat App', sub: 'model inside'},
        {id: 'srv', kind: 'mcp', label: 'MCP Server'},
      ],
      edges: [
        {from: 'you', to: 'chat', both: true},
        {from: 'chat', to: 'srv', both: true},
      ],
      steps: [
        {at: '@start', do: 'show', ids: ['you>chat', 'chat>srv']},
        {at: 'back', do: 'send', path: ['chat', 'srv'], label: 'find_order 42', color: 'amber'},
        {at: 'back', do: 'count', id: 'you', from: 0, to: 2, unit: ' s', decimals: 1, color: 'amber'},
        {at: 'secs', do: 'send', path: ['srv', 'chat', 'you'], label: 'shipped', color: 'amber', outcome: 'ok'},
        {at: 'go', do: 'dim', ids: ['you', 'chat', 'srv']},
        {at: 'go', do: 'note', text: 'Where did those seconds go?', color: 'slate'},
        {at: 'gone', do: 'pulse', ids: ['chat>srv']},
      ],
      build: true,
    });
    // The standard ending, as the guide writes it (section 8.7): the cliffhanger, its open question and the long pause
    // where it hangs, then the series' outro.
    expect(sceneOf(board, 'next').narration.en).toBe('[thoughtful] Order forty two {back}came back in two {secs}seconds. [pause] {go}Where... did the {gone}seconds go? [long pause]');
    expect(sceneSays(board, 'next')).toBe(NEXT);
    // As the template's model does, the outro opens on its marker, and the step on it clears a picture whose boxes are
    // hidden and joined by nothing.
    const outro = sceneOf(board, 'outro');
    expect(outro.narration.en).toBe("[curious] {next}Want to know? [pause] Watch the next video: where the seconds go. [warmly] Subscribe to Akhil Reddy Danda so you don't miss it.");
    expect(sceneSays(board, 'outro')).toBe(OUTRO);
    expect(outro.visual).toEqual({
      type: 'diagram',
      rows: [['chat'], ['srv']],
      nodes: [
        {id: 'chat', kind: 'client', label: 'Chat App', hidden: true},
        {id: 'srv', kind: 'mcp', label: 'MCP Server', hidden: true},
      ],
      edges: [],
      steps: [{at: 'next', do: 'clear'}],
    });
  });

  it('is a new narration again since its last line says the channel\'s name of 24 December: no post records the words it says', () => {
    const spoken = spokenFingerprint(video1(), 'en')!;
    const posts = loadManualPosts().filter((post) => post.topicId === 'what-is-mcp' && post.format === 'short3');
    expect(posts.map((post) => [post.date, post.spokenSha256])).toEqual([
      ['2026-12-13', '27668a1d6e2f42d37485f43bf46d3b3cbcfb229fa86770d2d530583c235b9eb3'],
      ['2026-12-14', '7da06ce2446a16826ef2784968e48884c25b7591d1bbd10d2318fc2571bc6941'],
      ['2026-12-15', 'b96101ac003989b2ec73943540a604b616b589af65db83ce5524fff4674a501e'],
      // The words of this fixture, with the last line of then.
      ['2026-12-16', 'dee94e41988d94ca86e19f6cb43cef424c07b6bcfc4ced10a9736ef203ff2542'],
      // 18 December: remade as the everyday cab story, a new narration, so its own words.
      ['2026-12-18', '4cc9a8da44983e1e9f97da5977fa395cd6ba2ff6dc9a7f6130799ccb54a8e8c5'],
      // 19 December, Day 1: recorded again with the day line, in English and in Telugu.
      ['2026-12-19', '46a646bc69d3d0468639e2e5393985610dffd5c4b8bc36df2c6e68cea7530143'],
      ['2026-12-19', '41fa2cd7a19594e642a6b2cb20b09c04a53e7e13a93068ff00906ed2b21b2038'],
    ]);
    expect(posts.map((post) => post.spokenSha256)).not.toContain(spoken);
    // So it is held to what a new narration is held to, and voicing it would be a new take.
    expect(publishedNarrations()(video1(), 'en')).toBe(false);
  });

  it('says the same words with its delivery tags or without them: a tag changes what the voice is sent, never the words', () => {
    const board = video1();
    const bare = video1();
    for (const scene of bare.scenes) scene.narration.en = untagged(scene.narration.en);
    expect(bare.scenes.some((scene, index) => scene.narration.en !== board.scenes[index]!.narration.en)).toBe(true);
    for (const role of ['next', 'outro'] as const) expect(sceneSays(bare, role)).toBe(sceneSays(board, role));
    expect(spokenFingerprint(bare, 'en')).toBe(spokenFingerprint(board, 'en'));
    expect(narrationFingerprint(bare, 'en')).not.toBe(narrationFingerprint(board, 'en'));
    expect(parseNarration(sceneOf(board, 'next').narration.en).tags.map((tag) => tag.name)).toEqual(['thoughtful', 'pause', 'long pause']);
    expect(parseNarration(sceneOf(board, 'outro').narration.en).tags.map((tag) => tag.name)).toEqual(['curious', 'pause', 'warmly']);
  });

  it("passes the line and the ending of 15 December, at the rate of English and at the owner's pace, and lays out with nothing to say, on a stage as short as low captions leave too", () => {
    // The first video of the MCP day: no episode before it, and the day's next video after it.
    expect(channelComesNext()(video1())).toEqual({kind: 'video'});
    // The owner's voice recorded at 0.94 and played at its tempo of 1.05, as new and as voiced: only that
    // its last line, with the channel's name of 24 December in it, is said a tenth of a second over the card. The next
    // scene keeps the question's ellipsis, which the owner wrote, and asks after "the" seconds, at 70 characters.
    const pace = Number((PACE * TEMPO).toFixed(6));
    for (const voiced of [false, true]) {
      const result = validated(raw(), pace, voiced);
      expect(result.issues.map((issue) => `${issue.level} ${issue.path}: ${issue.message}`), voiced ? 'voiced' : 'new').toEqual([
        expect.stringMatching(/^warning scenes\[20\]\.narration\.en: the outro is spoken in 7\.9s .*, its words in 7\.4s .* takes 6\.2 to 7\.3s at that pace, .* Cut about 2 characters\./),
      ]);
      expect(result.ok).toBe(true);
    }
    for (const lintPace of [1, pace]) {
      const board = validated(raw(), lintPace).storyboard!;
      for (const tempo of [undefined, channelTempo(board)]) {
        const at = `pace ${lintPace}, ${tempo ? "the channel's tempo" : 'the steady tempo'}`;
        expect(lintStoryboard(board, {stage: STAGE, pace: () => lintPace, ...(tempo ? {tempo} : {})}), `${at}, a ${STAGE.height} px stage`).toEqual([]);
        // On the stage low captions leave, nothing either: the picture is dimmed under its summary of four lines instead
        // of stepped back for it (src/video/chrome/caseNote.ts).
        expect(lintStoryboard(board, {stage: LOW_STAGE, pace: () => lintPace, ...(tempo ? {tempo} : {})}), `${at}, a ${LOW_STAGE.height} px stage`).toEqual([]);
        expect(lintStoryboard(board, {stage: STAGE_WITH_CAPTIONS, pace: () => lintPace, ...(tempo ? {tempo} : {})}).filter((issue) => issue.level === 'error'), at).toEqual([]);
      }
    }
    // As `validate --format short3` checks it: the channel's series, pace, plan, stage and records. It was written before
    // the day line of 19 December and before the budget was measured by how the takes played (21 December), and with the
    // channel's name of 24 December in its last line no take says it any more: so both are errors, as for any narration
    // still to be voiced, where they were warnings while it was the words of a take.
    const inspection = inspectStoryboard(raw(), ['en'], {format: 'short3'});
    expect(inspection.ok).toBe(false);
    expect(inspection.issues.map((issue) => `${issue.level} ${issue.path}: ${issue.message}`)).toEqual([
      'error narration.en: English narration is 2536 spoken characters; a 3-minute Short of 21 scenes takes 2680 to 2710 from a voice played at a tempo of 1.05, its ending at 1. Add about 144.',
      'error scenes[0].narration.en: the hook does not say which day of the series this is: this video is in day 1 of content/lessons.json. Right after the hook\'s question, say the day line: "Day one of learning AI, from zero to hero."',
    ]);
  }, 60_000);

  it('is refused with an ending that does not lead into video 2: the outro of 14 December, or a next scene that asks nothing', () => {
    const outro = pathOf(video1(), 'outro');
    const withOldOutro = video1();
    // The outro of 14 December, with the name it said left out.
    withOldOutro.scenes.find((scene) => scene.role === 'outro')!.narration.en = '{next}Next episode: host, client, server. Subscribe now to follow the whole series.';
    for (const pace of [1, PACE]) {
      const result = validated(withOldOutro, pace);
      expect(result.ok, `pace ${pace}`).toBe(false);
      const errors = result.issues.filter((issue) => issue.path === outro && issue.level === 'error').map((issue) => issue.message);
      expect(errors, `pace ${pace}`).toEqual([
        expect.stringMatching(/^the outro opens with "Next episode: host, client, server\."/),
        'the outro says "Next episode: host, client, server."; the series says "Watch the next video: <the next topic>."',
        expect.stringMatching(/^the outro does not say "Subscribe to Akhil Reddy Danda"\. /),
      ]);
    }
    expect(inspectStoryboard(withOldOutro, ['en'], {format: 'short3'}).ok).toBe(false);
    // A next scene that ends on a statement leaves nothing open for video 2 to ask back. Its last question mark made a
    // full stop, wherever its cue markers and tags stand.
    const statement = video1();
    const next = sceneOf(statement, 'next');
    next.narration.en = next.narration.en.replace(/\?([^?]*)$/u, '.$1');
    expect(sceneSays(statement, 'next')).toBe(NEXT.replace(/\?$/u, '.'));
    expect(validated(statement, Number((PACE * TEMPO).toFixed(6))).issues.filter((issue) => issue.path === pathOf(statement, 'next') && issue.level === 'error').map((issue) => issue.message)).toEqual([
      expect.stringMatching(/^the next scene does not end on a question mark/),
    ]);
    expect(inspectStoryboard(statement, ['en'], {format: 'short3'}).ok).toBe(false);
  }, 60_000);
});
