/**
 * The three 3-minute Shorts handed over on 13 December, and video 1 as remade and handed over on 14 December, as they
 * were handed over. Their posts in content/manual-posts.json record the words their takes said (`spokenSha256`), so
 * their narrations count as voiced, and the template of 14 December and the series' ending, which they were made
 * before, find only warnings in them, each rule once: they keep validating, so CI stays green, until the owner asks for
 * a remake. One spoken word changed makes a narration a new one, held to every rule of the template as an error. Their
 * YouTube text, which no take says, names the channel Dr. Punch; their narration keeps the name they were voiced with.
 * Video 1 is both: the owner had its ending remade to lead into video 2, so both versions handed over are fixtures, and
 * the video in content/shorts3, handed over on 15 December, says the words of its own post: the line and the ending of
 * 15 December ("Watch the next video:", an ending heard for 13 s or more), which came after it, find only warnings in
 * it, and would be errors for a new narration. A delivery tag added to any of them changes what the voice is sent, not
 * the words: the narration stays voiced. The checks read the committed posts and lessons, and the owner's series as a
 * caller names it.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import type {SpokenBrand} from '../../src/core/brand';
import {parseNarration} from '../../src/core/narration';
import {storyboardV2Schema, type SceneRole, type StoryboardV2} from '../../src/core/storyboard';
import {validateStoryboard} from '../../src/core/validate';
import {channelComesNext, channelTempo, inspectStoryboard, narrationFingerprint, publishedNarrations, spokenFingerprint} from '../../src/pipeline/inspect';
import {handedOverSpoken, loadManualPosts} from '../../src/pipeline/topics';
import {lintStoryboard} from '../../src/video/lint';
import {STAGE, STAGE_WITH_CAPTIONS} from '../../src/video/theme';

const SERIES: SpokenBrand = {spokenName: 'Doctor Punch', hookLine: "Want to know how? Here's how.", subscribeLine: 'If this is helping, tap subscribe.', outroAsk: 'Want to know?'};
/** The pace of the owner's English voice as recorded, as config/channel.json has it. */
const PACE = 0.94;
/** The channel's name before 14 December, written or said ("Dr. AgentChains", "Doctor Agent Chains"), and the owner's: never its web address. */
const OLD_NAME = /agent ?chains(?!\.ai)|akhil ?reddy ?danda/i;
/** What the series' ending finds in an outro voiced before it: "Next episode:" or "Next lesson:", and the name the channel had then. */
const ENDING = [/^the outro opens with "Next (episode|lesson): /, /^the outro does not say "Subscribe to Doctor Punch"\. /];
const TOPICS = ['what-is-mcp', 'mcp-host-client-server', 'mcp-tool-call-flow'];
/** Where each storyboard handed over on 13 December is kept: video 1 has been remade since, so its handed-over version is a fixture. */
const fileOf = (topic: string): string => (topic === 'what-is-mcp' ? 'tests/fixtures/shorts3/handed-over/what-is-mcp.json' : `content/shorts3/${topic}.json`);
/** Video 1 as remade on the template and handed over on 14 December, kept as it was when its ending was remade. */
const REMADE = 'tests/fixtures/shorts3/handed-over/what-is-mcp-2026-12-14.json';
/** Video 1 as it is now, its ending leading into video 2. */
const VIDEO_1 = 'content/shorts3/what-is-mcp.json';
/** Every storyboard handed over of a topic: video 1 twice, as handed over on 13 December and on 14 December. */
const handedOverFiles = (topic: string): string[] => (topic === 'what-is-mcp' ? [fileOf(topic), REMADE] : [fileOf(topic)]);
const parse = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
const read = (topic: string): StoryboardV2 => parse(fileOf(topic));
const inspect = (board: StoryboardV2) => inspectStoryboard(board, ['en'], {format: 'short3', series: SERIES});
/** The words the scene of a role says, cue markers left out. */
const sceneSays = (board: StoryboardV2, role: SceneRole): string => parseNarration(board.scenes.find((scene) => scene.role === role)!.narration.en).text;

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
    // Its outro, "Next episode: host, client, server. Subscribe to ... to follow the series.", each rule once, and its
    // words a little short of the line's window.
    const outro = `scenes[${remade().scenes.findIndex((scene) => scene.role === 'outro')}].narration.en`;
    expect(inspection.issues.filter((issue) => issue.path === outro).map((issue) => `${issue.level}: ${issue.message}`)).toEqual([
      expect.stringMatching(/^warning: the outro opens with "Next episode: host, client, server\."; .* It is voiced already/),
      expect.stringMatching(/^warning: the outro says "Next episode: host, client, server\."; the series says "Watch the next video: <the next topic>\." It is voiced already/),
      expect.stringMatching(/^warning: the outro does not say "Subscribe to Doctor Punch"\. .* It is voiced already/),
      expect.stringMatching(/^warning: the outro is spoken in 6\.1s .* It is voiced already/),
    ]);
    // One word of it changed is a new narration, held to the ending as errors.
    const board = remade();
    const at = board.scenes.findIndex((scene) => scene.role === 'outro');
    board.scenes[at]!.narration.en = board.scenes[at]!.narration.en.replace('host, client, server', 'host, client, servers');
    expect(inspect(board).issues.filter((issue) => issue.path === outro).map((issue) => issue.level)).toEqual(['error', 'error', 'error', 'warning']);
  }, 60_000);
});

describe('video 1, its ending remade to lead into video 2', () => {
  const NEXT = 'Order forty two came back in two seconds. Where did those seconds go?';
  /** The tempo the owner's English voice teaches at (config/channel.json): a twentieth faster than recorded, pitch kept. */
  const TEMPO = 1.05;
  /** The tempo its ending is played at: as recorded. */
  const ENDING_TEMPO = 1;
  /**
   * The one older step that changed: the "yes" You sends in the consent scene no longer ends on a tick, because at the
   * recorded voice's timing the tick sat under "find_order 42" as that message left the Chat App.
   */
  const isYes = (step: unknown): boolean => JSON.stringify(step) === JSON.stringify({at: 'yes', do: 'send', path: ['you', 'chat'], label: 'yes', color: 'amber', outcome: 'ok'});
  const withoutOutcome = (step: unknown): unknown => {
    const {outcome: _outcome, ...rest} = step as {outcome?: string};
    return rest;
  };
  /** The sentences video 1 gained, scene by scene, to stay near 3 minutes at that tempo. */
  const ADDED: Record<string, string[]> = {
    pileup: ['Move your orders to a new database, and both apps need new links.'],
    tool: ['The model never sees how it works, only these few lines.'],
    consent: ['This tool changes nothing, but another tool could cancel an order.', 'It gets only that request, not your whole chat.'],
  };
  const OUTRO = "Want to know? Next video: where the seconds go. Subscribe to Doctor Punch so you don't miss it.";
  /** The stage the channel's cast leaves the picture where it is drawn, 656 px tall (`STAGE_WITH_CAST` on the cast branch): video 1 lays out on it too. */
  const CAST_STAGE = {...STAGE, height: 656};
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

  it('keeps every scene, word and picture of video 1 as handed over on 14 December but its next scene and its outro, which ask where the seconds went, the four sentences three scenes gained for the faster voice, and the lines of its prescription', () => {
    const {scenes, ...rest} = video1();
    const {scenes: before, ...restBefore} = parse(REMADE);
    // Its title, hook, parts, terms and YouTube text, which names the channel Dr. Punch.
    expect(rest).toEqual(restBefore);
    expect(rest.youtube.en!.tags).toContain('Dr. Punch');
    expect(scenes.map((scene) => `${scene.id} ${scene.role}`)).toEqual(before.map((scene) => `${scene.id} ${scene.role}`));
    const changed = scenes.filter((scene, index) => JSON.stringify(scene) !== JSON.stringify(before[index])).map((scene) => scene.id);
    expect(changed).toEqual(['pileup', 'tool', 'consent', 'recap', 'next', 'outro']);
    // The recap writes three notes more, on cues it had, which are the lines of its prescription (15 December): take them
    // out and it is the recap of 14 December, step for step and word for word.
    const recapNow = scenes.find((scene) => scene.id === 'recap')!;
    const recapThen = before.find((scene) => scene.id === 'recap')!;
    const {steps: recapSteps, ...recapPicture} = recapNow.visual as {steps: Array<{do: string; text?: string}>};
    const {steps: recapStepsThen, ...recapPictureThen} = recapThen.visual as {steps: unknown[]};
    expect(recapPicture).toEqual(recapPictureThen);
    expect(recapNow.narration).toEqual(recapThen.narration);
    const added = ['AI writes one short request', 'Your app carries it to a server', 'Built once, used by every app'];
    expect(recapSteps.filter((step) => step.do === 'note').map((step) => step.text)).toEqual([...added, 'MCP: one shared plug']);
    expect(recapSteps.filter((step) => !(step.do === 'note' && added.includes(step.text!)))).toEqual(recapStepsThen);
    // With the voice 10% faster, three scenes say a sentence or two more, inserted between words they already said: take
    // the new sentences out and the words of 14 December come back, and every step and box they drew is still drawn.
    for (const [id, sentences] of Object.entries(ADDED)) {
      const now = scenes.find((scene) => scene.id === id)!;
      const then = before.find((scene) => scene.id === id)!;
      const words = (raw: string): string => parseNarration(raw).text.replace(/\s+/gu, ' ').trim();
      let said = words(now.narration.en);
      for (const sentence of sentences) {
        expect(said, `${id}: ${sentence}`).toContain(sentence);
        said = said.replace(sentence, '').replace(/\s+/gu, ' ').trim();
      }
      expect(said, id).toBe(words(then.narration.en));
      const {steps, ...picture} = now.visual as {steps: unknown[]};
      const {steps: stepsThen, ...pictureThen} = then.visual as {steps: unknown[]};
      expect(picture, id).toEqual(pictureThen);
      for (const step of stepsThen) expect(steps, id).toContainEqual(id === 'consent' && isYes(step) ? withoutOutcome(step) : step);
    }
    // The outro changed only its words: under the full subscribe card it keeps the picture of 14 December.
    expect(scenes.at(-1)!.visual).toEqual(before.at(-1)!.visual);
    expect(sceneSays(video1(), 'next')).toBe(NEXT);
    expect(sceneSays(video1(), 'outro')).toBe(OUTRO);
    // It names the channel as it is named now, and never as it was: spoken, and in its labels, notes and YouTube text.
    expect(scenes.map((scene) => scene.narration.en).join(' ')).not.toMatch(OLD_NAME);
    expect(JSON.stringify([rest, scenes.map(({narration: _narration, ...scene}) => scene)])).not.toMatch(OLD_NAME);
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
    // Its own post, once it is recorded and handed over, comes beside these two, as the second came beside the first.
    const before = loadManualPosts().filter((post) => post.topicId === 'what-is-mcp' && post.format === 'short3' && post.date <= '2026-12-14');
    expect(before.map((post) => [post.date, post.spokenSha256])).toEqual([
      ['2026-12-13', spokenFingerprint(read('what-is-mcp'), 'en')],
      ['2026-12-14', spokenFingerprint(parse(REMADE), 'en')],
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

  it("is held to the line and the ending of 15 December, which came after it: warnings as it is voiced, errors for a new narration, at the rate of English and at the owner's pace, and lays out with nothing to say, on a stage as short as the cast's with nothing but its prescription", () => {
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
        // On the stage the cast leaves, the one thing it says is that the prescription of its four lines steps the recap's
        // picture back further than its smallest words can be read (src/video/chrome/caseNote.ts), so that it is seen
        // before the cast is drawn.
        const onCast = lintStoryboard(board, {stage: CAST_STAGE, pace: () => pace, ...(tempo ? {tempo} : {})});
        expect(onCast.map((issue) => `${issue.level} ${issue.path}`), `${at}, a ${CAST_STAGE.height} px stage`).toEqual([`warning scenes[${board.scenes.findIndex((scene) => scene.role === 'recap')}].visual.steps`]);
        expect(onCast[0]!.message).toMatch(/^the picture steps back to \d+% of its size to make room for the case note on a stage 656 px tall/);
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
    withOldOutro.scenes.find((scene) => scene.role === 'outro')!.narration.en = parse(REMADE).scenes.find((scene) => scene.role === 'outro')!.narration.en;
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
