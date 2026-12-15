/**
 * Video 1 as it is in content/shorts3, handed over on 15 December: it says the words of its own post
 * (content/manual-posts.json records them, `spokenSha256`), so its narration counts as voiced, and the line and the
 * ending of 15 December ("Watch the next video:", an ending heard for 13 s or more), which came after it, find only
 * warnings in it, and would be errors for a new narration. A delivery tag added to it changes what the voice is sent,
 * not the words: the narration stays voiced. The storyboards handed over before it, on 13 and 14 December, said the
 * channel's old name and are gone from the repository; the posts keep the hashes of their words, which video 1 is not.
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
import {STAGE, STAGE_WITH_CAPTIONS, STAGE_WITH_CAST} from '../../src/video/theme';

const SERIES: SpokenBrand = {spokenName: 'Doctor Punch', hookLine: "Want to know how? Here's how.", subscribeLine: 'If this is helping, tap subscribe.', outroAsk: 'Want to know?'};
/** The pace of the owner's English voice as recorded, as config/channel.json has it. */
const PACE = 0.94;
/** Video 1 as it is now, its ending leading into video 2. */
const VIDEO_1 = 'content/shorts3/what-is-mcp.json';
const parse = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
/** The words the scene of a role says, cue markers left out. */
const sceneSays = (board: StoryboardV2, role: SceneRole): string => parseNarration(board.scenes.find((scene) => scene.role === role)!.narration.en).text;

describe('video 1, its ending remade to lead into video 2', () => {
  const NEXT = 'Order forty two came back in two seconds. Where did those seconds go?';
  /** The tempo the owner's English voice teaches at (config/channel.json): a twentieth faster than recorded, pitch kept. */
  const TEMPO = 1.05;
  /** The tempo its ending is played at: as recorded. */
  const ENDING_TEMPO = 1;
  const OUTRO = "Want to know? Next video: where the seconds go. Subscribe to Doctor Punch so you don't miss it.";
  /** The stage the channel's cast leaves the picture where it is drawn, 656 px tall: video 1 lays out on it too. */
  const CAST_STAGE = STAGE_WITH_CAST;
  const raw = (): unknown => JSON.parse(fs.readFileSync(VIDEO_1, 'utf8'));
  const video1 = (): StoryboardV2 => parse(VIDEO_1);
  const sceneOf = (board: StoryboardV2, role: SceneRole) => board.scenes.find((scene) => scene.role === role)!;
  const pathOf = (board: StoryboardV2, role: SceneRole): string => `scenes[${board.scenes.findIndex((scene) => scene.role === role)}].narration.en`;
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
    // find_order 42 goes down to the server, "shipped" comes back up to You, a count on You runs to 2000 ms, and the
    // three boxes dim under the question.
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
        {at: 'order', do: 'send', path: ['chat', 'srv'], label: 'find_order 42', color: 'amber'},
        {at: 'order', do: 'count', id: 'you', from: 0, to: 2000, unit: 'ms', color: 'amber'},
        {at: 'back', do: 'send', path: ['srv', 'chat', 'you'], label: 'shipped', color: 'amber', outcome: 'ok'},
        {at: 'go', do: 'dim', ids: ['you', 'chat', 'srv']},
        {at: 'go', do: 'note', text: 'Where did the time go?', color: 'slate'},
      ],
      build: true,
    });
    // As the template's model does, the outro opens on its marker, and the step on it clears a picture whose boxes are
    // hidden and joined by nothing.
    const outro = sceneOf(board, 'outro');
    expect(outro.narration.en).toBe(`{next}${OUTRO}`);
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

  it('is a new narration: neither post of video 1 handed over before its ending was remade, on 13 or on 14 December, records the words it says', () => {
    const spoken = spokenFingerprint(video1(), 'en')!;
    // Its own post came beside these two, as the second came beside the first.
    const before = loadManualPosts().filter((post) => post.topicId === 'what-is-mcp' && post.format === 'short3' && post.date <= '2026-12-14');
    expect(before.map((post) => [post.date, post.spokenSha256])).toEqual([
      ['2026-12-13', '27668a1d6e2f42d37485f43bf46d3b3cbcfb229fa86770d2d530583c235b9eb3'],
      ['2026-12-14', '7da06ce2446a16826ef2784968e48884c25b7591d1bbd10d2318fc2571bc6941'],
    ]);
    expect(before.map((post) => post.spokenSha256)).not.toContain(spoken);
  });

  it("is voiced as handed over on 15 December, and stays voiced with delivery tags added: its post records its words, which a tag changes none of", () => {
    const post = loadManualPosts().find((each) => each.topicId === 'what-is-mcp' && each.format === 'short3' && each.date === '2026-12-15');
    expect(post?.spokenSha256).toBe('b96101ac003989b2ec73943540a604b616b589af65db83ce5524fff4674a501e');
    // A narration without tags gives the fingerprint it always gave: the one its post records.
    expect(spokenFingerprint(video1(), 'en')).toBe(post!.spokenSha256);
    expect(publishedNarrations()(video1(), 'en')).toBe(true);
    // Its ending read as the standard ending reads it: the same words, so the same fingerprint, and still voiced. What is
    // sent to the voice is not the same, so its take, and the fingerprint of the narration as written, are new.
    const tagged = video1();
    const next = sceneOf(tagged, 'next');
    const outro = sceneOf(tagged, 'outro');
    next.narration.en = `[thoughtful] ${next.narration.en.replace('{go}', '[pause] {go}')} [long pause]`;
    outro.narration.en = `[curious] ${outro.narration.en.replace('Next video:', '[pause] Next video:').replace('Subscribe', '[warmly] Subscribe')}`;
    expect(parseNarration(next.narration.en).tags.map((tag) => tag.name)).toEqual(['thoughtful', 'pause', 'long pause']);
    expect(sceneSays(tagged, 'next')).toBe(NEXT);
    expect(sceneSays(tagged, 'outro')).toBe(OUTRO);
    expect(spokenFingerprint(tagged, 'en')).toBe(post!.spokenSha256);
    expect(publishedNarrations()(tagged, 'en')).toBe(true);
    expect(narrationFingerprint(tagged, 'en')).not.toBe(narrationFingerprint(video1(), 'en'));
    // A word changed is a new narration, tags or not.
    const reworded = video1();
    sceneOf(reworded, 'outro').narration.en = sceneOf(reworded, 'outro').narration.en.replace('where the seconds go', 'where the seconds went');
    expect(publishedNarrations()(reworded, 'en')).toBe(false);
  });

  it("is held to the line and the ending of 15 December, which came after it: warnings as it is voiced, errors for a new narration, at the rate of English and at the owner's pace, and lays out with nothing to say, on a stage as short as the cast's too", () => {
    // The first video of the MCP day: no episode before it, and the day's next video after it.
    expect(channelComesNext()(video1())).toEqual({kind: 'video'});
    const outro = pathOf(video1(), 'outro');
    const next = pathOf(video1(), 'next');
    // Paces as heard: the rate of English, and the owner's voice recorded at 0.94 and played at its tempo of 1.05.
    for (const pace of [1, Number((PACE * TEMPO).toFixed(6))]) {
      for (const voiced of [false, true]) {
        const result = validated(raw(), pace, voiced);
        const at = `pace ${pace}, ${voiced ? 'voiced' : 'new'}`;
        expect(result.issues.map((issue) => `${issue.level} ${issue.path}: ${issue.message}`), at).toEqual([
          `${voiced ? 'warning' : 'error'} ${outro}: the outro says "Next video: where the seconds go."; the series says "Watch the next video: <the next topic>."${voiced ? ' It is voiced already, as it was handed over: this matters only if the narration is written again.' : ''}`,
          expect.stringMatching(new RegExp(`^warning ${next.replace(/[[\]]/gu, '\\$&')}: the ending, the next scene and the outro, is heard for 1[01]\\.\\ds `)),
        ]);
        expect(result.ok, at).toBe(voiced);
      }
      const board = validated(raw(), pace, true).storyboard!;
      for (const tempo of [undefined, channelTempo(board)]) {
        const at = `pace ${pace}, ${tempo ? "the channel's tempo" : 'the steady tempo'}`;
        expect(lintStoryboard(board, {stage: STAGE, pace: () => pace, ...(tempo ? {tempo} : {})}), `${at}, a ${STAGE.height} px stage`).toEqual([]);
        // On the stage the cast leaves, nothing either: the picture is dimmed under its prescription of four lines instead
        // of stepped back for it (src/video/chrome/caseNote.ts).
        expect(lintStoryboard(board, {stage: CAST_STAGE, pace: () => pace, ...(tempo ? {tempo} : {})}), `${at}, a ${CAST_STAGE.height} px stage`).toEqual([]);
        expect(lintStoryboard(board, {stage: STAGE_WITH_CAPTIONS, pace: () => pace, ...(tempo ? {tempo} : {})}).filter((issue) => issue.level === 'error'), at).toEqual([]);
      }
    }
    // As `validate --format short3` checks it: the channel's series, pace, plan, stage and records, which count it as voiced.
    const inspection = inspectStoryboard(raw(), ['en'], {format: 'short3'});
    expect(inspection.ok).toBe(true);
    expect(inspection.issues.map((issue) => `${issue.level} ${issue.path}`)).toEqual([`warning ${outro}`, `warning ${next}`]);
  }, 60_000);

  it('is refused with an ending that does not lead into video 2: the outro it was handed over with, or a next scene that asks nothing', () => {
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
        expect.stringMatching(/^the outro does not say "Subscribe to Doctor Punch"\. /),
      ]);
    }
    expect(inspectStoryboard(withOldOutro, ['en'], {format: 'short3'}).ok).toBe(false);
    // A next scene that ends on a statement leaves nothing open for video 2 to ask back. Its last question mark made a
    // full stop, wherever its cue markers stand.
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
