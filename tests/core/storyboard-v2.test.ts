/**
 * Storyboard version 2, the 3-minute Short: its schema beside version 1, the template its scenes are held to
 * (src/core/validate.ts), and what the resolver hands the renderer for it. The storyboard it is all tried on is
 * tests/fixtures/shorts3/load-balancing.json, a small whole one that passes every check.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {FPS} from '../../src/core/constants';
import {LANGUAGE_INFO} from '../../src/core/languages';
import {parseNarration, pauseSecondsOf} from '../../src/core/narration';
import {resolveStoryboard, type RenderProps} from '../../src/core/resolve';
import {SCENE_ROLES, anyStoryboardSchema, formatIdOf, storyboardSchema, storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {ESTIMATED_PAUSE_S, estimateTiming, playedPace} from '../../src/core/timing';
import {SHORT3_RULES, UNMEASURED_TAKES, checkStoryboard, firstSentence, narrationCharsAt, opensOnAStake, stillStretches, validateStoryboard, type Issue} from '../../src/core/validate';
import {lintStoryboard} from '../../src/video/lint';
import {STAGE, STAGE_WITH_CAPTIONS} from '../../src/video/theme';

const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));
const FIXTURE = 'tests/fixtures/shorts3/load-balancing.json';
const fixture = (): StoryboardV2 => storyboardV2Schema.parse(read(FIXTURE));
const v1 = (): unknown => read('content/storyboards/load-balancing.json');

/** The fixture, changed. */
const changed = (change: (board: StoryboardV2) => void): StoryboardV2 => {
  const board = fixture();
  change(board);
  return board;
};
const errors = (issues: readonly Issue[]): Issue[] => issues.filter((issue) => issue.level === 'error');
const warnings = (issues: readonly Issue[]): Issue[] => issues.filter((issue) => issue.level === 'warning');
const at = (issues: readonly Issue[], path: string): string[] => issues.filter((issue) => issue.path === path).map((issue) => `${issue.level}: ${issue.message}`);
const spokenLength = (board: StoryboardV2): number => board.scenes.reduce((sum, scene) => sum + Array.from(scene.narration.en.replace(/\{[^}]*\}/g, '')).length, 0);

describe('the schema of version 2', () => {
  it('reads the fixture, as version 2 and as a storyboard of either version', () => {
    const board = fixture();
    expect(board.schemaVersion).toBe(2);
    expect(board.format).toBe('short3');
    expect(formatIdOf(board)).toBe('short3');
    expect(board.parts.map((part) => part.id)).toEqual(['one', 'share', 'health']);
    expect(board.scenes.map((scene) => scene.role)).toEqual(['hook', 'agenda', 'teach', 'teach', 'subscribe', 'teach', 'teach', 'teach', 'teach', 'teach', 'recap', 'next', 'outro']);
    expect(anyStoryboardSchema.parse(read(FIXTURE))).toEqual(board);
    // In the order a file is read: what it is, the parts, then the scenes.
    expect(Object.keys(board)).toEqual(['schemaVersion', 'format', 'topicId', 'title', 'kicker', 'hook', 'parts', 'scenes', 'youtube']);
  });

  it('leaves version 1 what it was: the union reads a 59-second storyboard as its own schema does', () => {
    const board = storyboardSchema.parse(v1());
    expect(anyStoryboardSchema.parse(v1())).toEqual(board);
    expect(formatIdOf(board)).toBe('short59');
    // Version 1 has no roles, parts or format, and refuses them.
    expect(storyboardSchema.safeParse({...board, format: 'short3'}).success).toBe(false);
    expect(storyboardSchema.safeParse({...board, parts: fixture().parts}).success).toBe(false);
    expect(storyboardSchema.safeParse(read(FIXTURE)).success).toBe(false);
    expect(storyboardV2Schema.safeParse(v1()).success).toBe(false);
    expect(anyStoryboardSchema.safeParse({...board, schemaVersion: 3}).success).toBe(false);
  });

  it('takes the moves of style 2 (drop, plug, snap) and "style": 2, which a 59-second storyboard does not', () => {
    const moved = (steps: unknown[], style?: unknown): unknown => {
      const board = read(FIXTURE) as {scenes: Array<{visual: {steps: unknown[]}}>; style?: unknown};
      board.scenes[5]!.visual.steps.push(...steps);
      if (style !== undefined) board.style = style;
      return board;
    };
    const moves = [
      {at: 'more', do: 'drop', ids: ['s2', 's3']},
      {at: 'front', do: 'plug', ids: ['users>lb', 'lb>s1']},
      {at: 'hides', do: 'snap', ids: ['lb>s1'], shake: true},
    ];
    expect(storyboardV2Schema.safeParse(moved(moves, 2)).success).toBe(true);
    expect(errors(checkStoryboard(storyboardV2Schema.parse(moved(moves, 2))))).toEqual([]);
    for (const style of [1, 3, '2']) expect(storyboardV2Schema.safeParse(moved([], style)).success, `${style}`).toBe(false);
    // A diagram takes up to 28 steps.
    const steps = (count: number) => moved(Array.from({length: count - 8}, () => ({at: 'name', do: 'pulse', ids: ['lb']})));
    expect(storyboardV2Schema.safeParse(steps(28)).success).toBe(true);
    expect(storyboardV2Schema.safeParse(steps(29)).success).toBe(false);
    // A plug and a snap go on arrows, a drop on boxes: the check says which the diagram does not have.
    const wrong = storyboardV2Schema.parse(moved([{at: 'more', do: 'plug', ids: ['lb']}, {at: 'front', do: 'snap', ids: ['s1>s2']}, {at: 'hides', do: 'drop', ids: ['s9']}]));
    expect(errors(checkStoryboard(wrong)).map((issue) => issue.message)).toEqual([
      '"plug" names arrows, written "from>to": "lb" is not one',
      expect.stringContaining('s1>s2'),
      expect.stringContaining('s9'),
    ]);
    // Version 1 has none of it, and says whose they are.
    const old = read('content/storyboards/load-balancing.json') as {scenes: Array<{visual: {steps: unknown[]}}>; style?: unknown};
    old.scenes[0]!.visual.steps.push({at: '@start', do: 'drop', ids: ['lb']});
    old.style = 2;
    const refused = validateStoryboard(old).issues.map((issue) => issue.message).join('\n');
    expect(storyboardSchema.safeParse(old).success).toBe(false);
    expect(refused).toContain('"drop" is a step of a 3-minute Short');
    expect(refused).toContain('"style" at the top is a field of a 3-minute Short');
  });

  it('takes the speech bubble, cargo and art of style 2, which a 59-second storyboard does not', () => {
    type Board = {scenes: Array<{visual: {nodes: Array<Record<string, unknown>>; steps: unknown[]}}>};
    const with_ = (change: (visual: Board['scenes'][number]['visual']) => void): unknown => {
      const board = read(FIXTURE) as Board;
      change(board.scenes[5]!.visual);
      return board;
    };
    const good = with_((visual) => {
      visual.nodes[1]!.art = 'usbc';
      visual.steps.push(
        {at: 'more', do: 'note', text: 'Where is it?', bubble: 'speech', near: 'lb'},
        {at: 'front', do: 'send', path: ['users', 'lb'], cargo: 'envelope'},
        {at: 'name', do: 'broadcast', from: 'lb', to: ['s1', 's2'], cargo: 'slip'},
        {at: 'talk', do: 'send', path: ['users', 'lb'], cargo: 'question', outcome: 'fail'},
      );
    });
    expect(errors(checkStoryboard(storyboardV2Schema.parse(good)))).toEqual([]);
    // Each takes the values it has, and no others.
    const unknown = [
      with_((visual) => (visual.nodes[1]!.art = 'book')),
      with_((visual) => visual.steps.push({at: 'more', do: 'send', path: ['users', 'lb'], cargo: 'parcel'})),
      with_((visual) => visual.steps.push({at: 'more', do: 'note', text: 'Where?', bubble: 'thought', near: 'lb'})),
    ];
    for (const board of unknown) expect(storyboardV2Schema.safeParse(board).success).toBe(false);
    // A message has one head, and a speech bubble a box to point to: it is no big word.
    const wrong = with_((visual) => {
      visual.steps.push(
        {at: 'more', do: 'send', path: ['users', 'lb'], cargo: 'envelope', lock: true},
        {at: 'front', do: 'note', text: 'Where?', bubble: 'speech'},
        {at: 'name', do: 'note', text: '3x', bubble: 'speech', big: true},
      );
    });
    expect(errors(checkStoryboard(storyboardV2Schema.parse(wrong))).map((issue) => issue.message)).toEqual([
      'a message travels as one thing: a locked one is drawn as a padlock, so leave "cargo" or "lock" out.',
      'a speech bubble needs "near": the box its tail points to.',
      'a big word is not a speech bubble: leave out "big" or "bubble".',
    ]);
    // Version 1 has none of it, and says whose they are.
    const old = read('content/storyboards/load-balancing.json') as Board;
    old.scenes[0]!.visual.nodes[0]!.art = 'plug';
    old.scenes[0]!.visual.steps.push({at: '@start', do: 'send', path: ['users', 'lb'], cargo: 'slip'}, {at: '@start', do: 'note', text: 'Hi', bubble: 'speech', near: 'lb'});
    expect(storyboardSchema.safeParse(old).success).toBe(false);
    const refused = validateStoryboard(old).issues.map((issue) => issue.message).join('\n');
    for (const field of ['"art" on a node', '"cargo" on a send or a broadcast', '"bubble" on a note']) expect(refused).toContain(`${field} is a field of a 3-minute Short`);
  });

  it('takes 2 to 4 parts with a title of at most 22 characters, and 8 to 28 scenes', () => {
    const ok = (board: unknown): boolean => storyboardV2Schema.safeParse(board).success;
    const board = fixture();
    expect(ok(board)).toBe(true);
    expect(ok({...board, parts: board.parts.slice(0, 1)})).toBe(false);
    expect(ok({...board, parts: board.parts.slice(0, 2)})).toBe(true);
    expect(ok({...board, parts: [...board.parts, {id: 'four', title: 'A fourth part'}]})).toBe(true);
    expect(ok({...board, parts: [...board.parts, {id: 'four', title: 'A fourth part'}, {id: 'five', title: 'One too many'}]})).toBe(false);
    expect(ok({...board, parts: [{id: 'one', title: 'x'.repeat(22)}, ...board.parts.slice(1)]})).toBe(true);
    expect(ok({...board, parts: [{id: 'one', title: 'x'.repeat(23)}, ...board.parts.slice(1)]})).toBe(false);
    const teach = board.scenes[2]!;
    const padded = (count: number) => ({...board, scenes: [...board.scenes.slice(0, 3), ...Array.from({length: count - board.scenes.length}, (_, k) => ({...teach, id: `more-${k}`})), ...board.scenes.slice(3)]});
    expect(ok(padded(28))).toBe(true);
    expect(ok(padded(29))).toBe(false);
    expect(ok({...board, scenes: board.scenes.slice(0, 7)})).toBe(false);
  });

  it('gives every scene one of the eight roles, and takes no other format', () => {
    expect(SCENE_ROLES).toEqual(['hook', 'agenda', 'teach', 'subscribe', 'why', 'recap', 'next', 'outro']);
    const board = fixture();
    const withScene = (scene: unknown) => ({...board, scenes: [scene, ...board.scenes.slice(1)]});
    const {role: _role, ...noRole} = board.scenes[0]!;
    expect(storyboardV2Schema.safeParse(withScene(noRole)).success).toBe(false);
    expect(storyboardV2Schema.safeParse(withScene({...board.scenes[0]!, role: 'intro'})).success).toBe(false);
    expect(storyboardV2Schema.safeParse({...board, format: 'short59'}).success).toBe(false);
    expect(storyboardV2Schema.safeParse({...board, format: 'lesson'}).success).toBe(false);
  });

  it('takes the words a video teaches as its terms: up to ten, each up to 24 characters, and none at all', () => {
    const ok = (terms: unknown): boolean => storyboardV2Schema.safeParse({...fixture(), terms}).success;
    expect(fixture().terms).toBeUndefined();
    expect(ok(['load balancer', 'health check', 'round robin'])).toBe(true);
    expect(ok([])).toBe(true);
    expect(ok(Array.from({length: 10}, (_, index) => `term ${index}`))).toBe(true);
    expect(ok(Array.from({length: 11}, (_, index) => `term ${index}`))).toBe(false);
    expect(ok(['x'.repeat(24)])).toBe(true);
    expect(ok(['x'.repeat(25)])).toBe(false);
    expect(ok([''])).toBe(false);
    expect(ok('server')).toBe(false);
    // A 59-second storyboard has none.
    expect(storyboardSchema.safeParse({...storyboardSchema.parse(v1()), terms: ['server']}).success).toBe(false);
  });
});

describe('validating a storyboard as a format', () => {
  it("passes the fixture as a 3-minute Short, at the rate of its language and at the pace of the channel's voice as recorded", () => {
    // Each voice is budgeted at its own pace (20 December 2026), so the fixture, lengthened to the owner's 2:45 to 3:00,
    // fits a voice of about the language's rate, as the channel's is (0.98), and not one a tenth slower.
    for (const pace of [1, 0.98]) {
      const result = validateStoryboard(read(FIXTURE), {format: 'short3', pace: () => pace});
      expect(result.issues, `pace ${pace}`).toEqual([]);
      expect(result.ok).toBe(true);
      // And everything it draws fits where it is drawn, with and without burned-in captions.
      expect(errors(lintStoryboard(result.storyboard!, {stage: STAGE, pace: () => pace}))).toEqual([]);
      expect(errors(lintStoryboard(result.storyboard!, {stage: STAGE_WITH_CAPTIONS, pace: () => pace}))).toEqual([]);
    }
    expect(lintStoryboard(fixture(), {stage: STAGE})).toEqual([]);
  });

  it('checks a 59-second storyboard as one unless another format is asked for, and says which kind a storyboard of the other is', () => {
    expect(validateStoryboard(v1()).ok).toBe(true);
    expect(validateStoryboard(v1(), {format: 'short59'}).ok).toBe(true);
    const asLong = validateStoryboard(v1(), {format: 'short3'});
    expect(asLong.ok).toBe(false);
    expect(asLong.issues).toEqual([{level: 'error', path: 'schemaVersion', message: expect.stringMatching(/^this is a 59-second storyboard \(schemaVersion 1, in content\/storyboards\), and a 3-minute Short .* was asked for\.$/)}]);
    const asShort = validateStoryboard(read(FIXTURE));
    expect(asShort.ok).toBe(false);
    expect(asShort.issues).toEqual([{level: 'error', path: 'schemaVersion', message: expect.stringMatching(/^this is a 3-minute Short \(schemaVersion 2, in content\/shorts3, checked with --format short3\), and a 59-second storyboard .* was asked for\.$/)}]);
    // Anything else is refused by the schema of the format asked for, field by field, as it always was.
    expect(validateStoryboard({schemaVersion: 1}).issues.length).toBeGreaterThan(1);
    expect(validateStoryboard({schemaVersion: 7}, {format: 'short3'}).issues.map((issue) => issue.path)).toContain('schemaVersion');
  });

  it('holds a version 2 storyboard to everything version 1 is held to: cues, references, drawable text, words', () => {
    const missingCue = changed((board) => {
      board.scenes[2]!.narration.en = board.scenes[2]!.narration.en.replace('{asks}', '');
    });
    expect(at(checkStoryboard(missingCue), 'scenes[2].narration.en')).toEqual(['error: a step fires at cue "asks" but the narration has no {asks} marker']);
    const noEdge = changed((board) => {
      const visual = board.scenes[2]!.visual;
      if (visual.type === 'diagram') visual.edges = [];
    });
    expect(errors(checkStoryboard(noEdge)).map((issue) => issue.message)).toContain('send goes from "users" to "app" but there is no edge between them');
    const arrow = changed((board) => {
      board.parts[1]!.title = 'Share → the load';
    });
    expect(at(checkStoryboard(arrow), 'parts[1].title')[0]).toMatch(/^error: "Share → the load" contains "→", which the video's fonts cannot draw/);
    const twice = changed((board) => {
      board.scenes[3]!.id = board.scenes[2]!.id;
    });
    expect(at(checkStoryboard(twice), 'scenes')).toEqual(['error: scene id "one-works" is used more than once']);
  });
});

describe('the order of the roles', () => {
  const roleErrors = (board: StoryboardV2): string[] => errors(checkStoryboard(board)).filter((issue) => /^scenes(\[\d+\]\.role)?$/.test(issue.path)).map((issue) => `${issue.path}: ${issue.message}`);

  it('wants the hook first, and recap, next and outro to close, in that order', () => {
    expect(roleErrors(fixture())).toEqual([]);
    const swapped = changed((board) => {
      [board.scenes[0], board.scenes[1]] = [board.scenes[1]!, board.scenes[0]!];
    });
    expect(roleErrors(swapped)).toEqual([
      expect.stringMatching(/^scenes\[0\]\.role: the first scene of a 3-minute Short is its hook, not a "agenda" scene\. The order is: hook, the teach scenes with one subscribe scene among them, why, recap, next, outro\.$/),
      expect.stringMatching(/^scenes\[1\]\.role: a "hook" scene cannot come here: after the hook there are only teach scenes and the one subscribe scene, then the why scene right before the recap\./),
    ]);
    const closing = changed((board) => {
      const last = board.scenes.length - 1;
      [board.scenes[last - 2], board.scenes[last]] = [board.scenes[last]!, board.scenes[last - 2]!];
    });
    expect(roleErrors(closing)).toEqual([
      expect.stringMatching(/^scenes\[10\]\.role: the third scene from the end of a 3-minute Short is its recap, not a "outro" scene\./),
      expect.stringMatching(/^scenes\[12\]\.role: the last scene of a 3-minute Short is its outro, not a "recap" scene\./),
    ]);
    const noNext = changed((board) => {
      board.scenes[11]!.role = 'teach';
      board.scenes[11]!.part = 'health';
    });
    expect(roleErrors(noNext)).toEqual([expect.stringMatching(/^scenes\[11\]\.role: the scene before the last of a 3-minute Short is its next, not a "teach" scene\./)]);
  });

  it('wants only teach scenes and the one subscribe scene between the hook and the recap, and the why scene right before the recap', () => {
    const second = changed((board) => {
      board.scenes[6]!.role = 'recap';
      delete board.scenes[6]!.part;
    });
    expect(roleErrors(second)).toEqual([expect.stringMatching(/^scenes\[6\]\.role: a "recap" scene cannot come here: after the hook there are only teach scenes and the one subscribe scene, then the why scene right before the recap\./)]);
    // The why scene asks the hook back right before the recap answers it, and nowhere else.
    const why = changed((board) => {
      board.scenes[9]!.role = 'why';
      delete board.scenes[9]!.part;
    });
    expect(roleErrors(why)).toEqual([]);
    const early = changed((board) => {
      board.scenes[8]!.role = 'why';
      delete board.scenes[8]!.part;
    });
    expect(roleErrors(early)).toEqual([
      "scenes[8].role: the why scene comes right before the recap: it asks the hook's question back, and the recap answers it. The order is: hook, the teach scenes with one subscribe scene among them, why, recap, next, outro.",
    ]);
    // Nor does a why scene belong to a part.
    const inPart = changed((board) => {
      board.scenes[9]!.role = 'why';
    });
    expect(errors(checkStoryboard(inPart)).map((issue) => `${issue.path}: ${issue.message}`)).toContain(
      'scenes[9].part: a "why" scene belongs to no part: only teach scenes name one, and the subscribe scene when it keeps the picture of a part.',
    );
  });

  it('takes a storyboard without an agenda, and an agenda as the second scene only, as the storyboards made before it was dropped have it', () => {
    const without = changed((board) => {
      board.scenes.splice(1, 1);
    });
    expect(without.scenes.map((scene) => scene.role)).toEqual(['hook', 'teach', 'teach', 'subscribe', 'teach', 'teach', 'teach', 'teach', 'teach', 'recap', 'next', 'outro']);
    expect(roleErrors(without)).toEqual([]);
    const later = changed((board) => {
      [board.scenes[1], board.scenes[2]] = [board.scenes[2]!, board.scenes[1]!];
    });
    expect(roleErrors(later)).toEqual([
      'scenes[2].role: an agenda scene can only be the second scene, right after the hook, as in the storyboards made before it was dropped. The order is: hook, the teach scenes with one subscribe scene among them, why, recap, next, outro.',
    ]);
  });

  it('wants exactly one subscribe scene', () => {
    const none = changed((board) => {
      board.scenes[4]!.role = 'teach';
    });
    expect(roleErrors(none)).toEqual([expect.stringMatching(/^scenes: no scene has the role "subscribe": a 3-minute Short asks for a subscription once mid-way/)]);
    const two = changed((board) => {
      board.scenes[7]!.role = 'subscribe';
    });
    expect(roleErrors(two)).toEqual(['scenes[7].role: scenes[4] is the subscribe scene already: a video asks once mid-way, and again in its outro.']);
  });
});

describe('the parts', () => {
  const partErrors = (board: StoryboardV2): string[] => errors(checkStoryboard(board)).filter((issue) => /^(parts|scenes\[\d+\]\.part)/.test(issue.path)).map((issue) => `${issue.path}: ${issue.message}`);

  it('are each taught by at least one scene', () => {
    expect(partErrors(fixture())).toEqual([]);
    const unused = changed((board) => {
      board.parts.push({id: 'extra', title: 'Nobody teaches this'});
    });
    expect(partErrors(unused)).toEqual(['parts[3]: no teach scene belongs to part "extra": every part is taught by at least one scene, or is not a part.']);
    // A subscribe scene that keeps the picture of a part does not teach it.
    const onlyAsked = changed((board) => {
      board.parts.push({id: 'extra', title: 'Only asked about'});
      board.scenes[4]!.part = 'extra';
    });
    expect(partErrors(onlyAsked)).toContain('parts[3]: no teach scene belongs to part "extra": every part is taught by at least one scene, or is not a part.');
  });

  it('are named by every teach scene, by an id the storyboard has, and by no scene that belongs to none', () => {
    const unnamed = changed((board) => {
      delete board.scenes[5]!.part;
    });
    expect(partErrors(unnamed)).toEqual(['scenes[5].part: a teach scene names the part it belongs to: one of "one", "share", "health".']);
    const unknown = changed((board) => {
      board.scenes[5]!.part = 'spread';
    });
    expect(partErrors(unknown)).toEqual(['scenes[5].part: "spread" is not a part of this storyboard: its parts are "one", "share", "health".']);
    const onHook = changed((board) => {
      board.scenes[0]!.part = 'one';
    });
    expect(partErrors(onHook)).toEqual(['scenes[0].part: a "hook" scene belongs to no part: only teach scenes name one, and the subscribe scene when it keeps the picture of a part.']);
    // The subscribe scene may name one, or none.
    const bare = changed((board) => {
      delete board.scenes[4]!.part;
    });
    expect(partErrors(bare)).toEqual([]);
    const twice = changed((board) => {
      board.parts[2]!.id = 'one';
    });
    expect(partErrors(twice)).toContain('parts: part id "one" is used more than once');
  });

  it('are taught in the order they are listed, each in one run of scenes', () => {
    const back = changed((board) => {
      board.scenes[8]!.part = 'one';
    });
    expect(partErrors(back)).toEqual(['scenes[8].part: part "one" comes back after part "share": the parts are taught in the order "parts" lists them, each in one run of scenes.']);
  });
});

describe('the opening sentence', () => {
  it('is the narration up to its first full stop, question mark or exclamation mark that ends a word', () => {
    expect(firstSentence('Why does your app crash? Because one server took it all.')).toBe('Why does your app crash?');
    expect(firstSentence('It costs 3.5 cents a call. Then more.')).toBe('It costs 3.5 cents a call.');
    expect(firstSentence('"Is it down?" asks everyone.')).toBe('"Is it down?"');
    expect(firstSentence('One server... and a million users. Guess.')).toBe('One server...');
    expect(firstSentence('No end mark at all')).toBe('No end mark at all');
    expect(firstSentence('यह server क्यों गिरता है? फिर देखो।')).toBe('यह server क्यों गिरता है?');
    expect(firstSentence('Server गिर गया। फिर?')).toBe('Server गिर गया।');
  });

  it('opens on a stake when it asks a question or names a failure', () => {
    for (const sentence of [
      'Why does your app crash on the very day it finally gets popular?',
      "Why can't your AI app just use your tools?",
      'Your unit tests pass, yet your agent calls the wrong tool.',
      'Without auth, anyone with your MCP server’s URL can call its tools.',
      'Your LLM has never called an MCP server.',
      'One lost packet stalls three streams.',
      'Your server is maxed out.',
      'Your weather tool works, but the model doesn’t pick it.',
      'The page times out.',
      'None of them can read your whole conversation.',
      // A question is a stake by its question mark alone, with no word for a failure in it, in quotes or out.
      'How does a browser find the server behind a name?',
      '"Where do a million requests a second go?"',
    ]) {
      expect(opensOnAStake(sentence), sentence).toBe(true);
    }
    for (const sentence of [
      'Your app runs on one server.',
      'A teammate edits one tool description.',
      'You ask your app to refund order forty two.',
      'Three AI apps, three tools: nine integrations.',
      'Today we look at load balancing.',
      // The words of a question without its question mark ask nothing.
      'How a browser finds the server behind a name.',
      // Words that only hold a failure word inside them name none.
      'The download finished and the countdown began.',
    ]) {
      expect(opensOnAStake(sentence), sentence).toBe(false);
    }
    // In a code-mixed language the English words count, and a few plain ones of its own.
    expect(opensOnAStake('आपका server crash हो गया।', 'hi')).toBe(true);
    expect(opensOnAStake('आपका app tools use नहीं कर सकता।', 'hi')).toBe(true);
    expect(opensOnAStake('మీ app tools వాడలేదు, ఎందుకు?', 'te')).toBe(true);
    expect(opensOnAStake('మీ server పని చేయడం లేదు.', 'te')).toBe(true);
    expect(opensOnAStake('आपका app एक server पर चलता है।', 'hi')).toBe(false);
    expect(opensOnAStake('आपका app एक server पर क्यों चलता है?', 'hi')).toBe(true);
  });

  it('is asked of the first sentence of a 3-minute Short, voiced or not', () => {
    const flat = changed((board) => {
      board.scenes[0]!.narration.en = board.scenes[0]!.narration.en.replace('Why does your app {ask}crash on the very day it finally {day}gets popular?', 'Your app {ask}runs on one server and it {day}gets popular.');
    });
    for (const voiced of [false, true]) {
      expect(at(checkStoryboard(flat, {voiced: () => voiced}), 'scenes[0].narration.en')).toEqual([
        'error: the video opens with "Your app runs on one server and it gets popular.", which neither asks a question nor names a failure. Open on the question a viewer would ask ("Why can\'t your AI app just use your tools?"), or on what goes wrong without the idea.',
      ]);
    }
    const stake = changed((board) => {
      board.scenes[0]!.narration.en = board.scenes[0]!.narration.en.replace('gets popular?', 'gets popular.');
    });
    expect(at(checkStoryboard(stake), 'scenes[0].narration.en')).toEqual([]);
  });
});

describe('the narration of a 3-minute Short', () => {
  /** The fixture with `count` characters more (or, negative, fewer) in a teach scene, as plain words with no cue. */
  const resized = (count: number): StoryboardV2 =>
    changed((board) => {
      const scene = board.scenes[7]!;
      if (count >= 0) scene.narration.en = `${scene.narration.en.slice(0, -1)}${' and so on'.repeat(Math.ceil(count / 10)).slice(0, count)}.`;
      else scene.narration.en = scene.narration.en.replace(/ Need more .*$/, '').slice(0, count) + '.';
    });

  it('is 2,390 to 2,540 spoken characters for 21 scenes from a voice played as recorded, and the budget of its own scenes for a storyboard of others', () => {
    // Measured 20 December 2026: the owner's English clone speaks at 0.98 (31 takes, 54,596 characters in 3,527.8 s), and
    // every 3-minute Short plays 2:45 to 3:00; the window was 2:40 to 2:55 at a pace of 0.94. The window is in seconds
    // played, 2:45 to 2:57, by the takes of the voice measured on 21 December (tests/core/short3-takes.test.ts); a voice
    // played otherwise than they were, as here, has none measured, and is held to 2:45 to 2:55 as estimated, as before.
    // The ends are rounded to 5 characters, not 25, since the budget of the measured voice is narrow.
    expect(SHORT3_RULES.budget).toEqual({seconds: {min: 165, max: 177}, pace: 0.98, scenes: 21, ending: {characters: 174, pauseSeconds: 2.1}, step: 5, room: 40});
    expect(Math.round((54596 / 3527.8 / LANGUAGE_INFO.en.charsPerSecond) * 100) / 100).toBe(SHORT3_RULES.budget.pace);
    // The standard ending it is worked out with is video 1 remade's: its next scene and outro, and their pause tags.
    const template = storyboardV2Schema.parse(read('tests/fixtures/shorts3/the-template.json'));
    const ending = template.scenes.slice(-2).map((scene) => parseNarration(scene.narration.en));
    expect(ending.reduce((sum, scene) => sum + Array.from(scene.text).length, 0)).toBe(SHORT3_RULES.budget.ending.characters);
    expect(ending.reduce((sum, scene) => sum + scene.tags.reduce((seconds, tag) => seconds + pauseSecondsOf(tag.name), 0), 0)).toBeCloseTo(SHORT3_RULES.budget.ending.pauseSeconds, 9);
    expect(template.scenes).toHaveLength(SHORT3_RULES.budget.scenes);
    expect(narrationCharsAt(1)).toEqual({min: 2390, max: 2540});
    // The fixture has 13 scenes, so 8 breaks fewer: its budget is that many pauses longer.
    expect(fixture().scenes).toHaveLength(13);
    expect(narrationCharsAt(1, 1, 13)).toEqual({min: 2430, max: 2580});
    expect(spokenLength(fixture())).toBe(2523);
    expect(at(checkStoryboard(resized(57)), 'narration.en')).toEqual([]);
    const over = resized(58);
    expect(spokenLength(over)).toBe(2581);
    expect(at(checkStoryboard(over), 'narration.en')).toEqual(['error: English narration is 2581 spoken characters; a 3-minute Short of 13 scenes takes 2430 to 2580. Cut about 1.']);
    const under = changed((board) => {
      for (const index of [6, 8, 9]) board.scenes[index]!.narration.en = board.scenes[index]!.narration.en.replace(/\. [^.]*\.$/, '.');
    });
    expect(spokenLength(under)).toBeLessThan(2430);
    expect(at(checkStoryboard(under), 'narration.en')[0]).toBe(`error: English narration is ${spokenLength(under)} spoken characters; a 3-minute Short of 13 scenes takes 2430 to 2580. Add about ${2430 - spokenLength(under)}.`);
  });

  /** The estimate of a video of `scenes` scenes from the owner's voice (0.98 played at 1.05), ending on the standard ending as recorded. */
  const ownerSeconds = (characters: number, scenes = 21): number =>
    0.3 + (characters - 174) / (LANGUAGE_INFO.en.charsPerSecond * 1.029) + 174 / (LANGUAGE_INFO.en.charsPerSecond * 0.98) + 2.1 + ESTIMATED_PAUSE_S * (scenes - 1) + 1.5;
  /**
   * How the owner's English takes played against their estimate, measured 21 December 2026 and with Day 5's
   * (tests/core/short3-takes.test.ts): all nineteen of them. The four second takes of 21 December put the floor of every
   * number of scenes 5 or 10 characters higher than the twelve first takes had; Day 5's three moved nothing.
   */
  const {low, high} = SHORT3_RULES.takes.en!;

  it("keeps the owner's voice inside 2:45 to 2:57 played by every take measured, under the cap of 2:58 with two pauses more, whatever the number of scenes", () => {
    for (let scenes = 8; scenes <= 28; scenes++) {
      const {min, max} = narrationCharsAt(1.05, 1, scenes);
      expect(ownerSeconds(min, scenes) * low, `${scenes} scenes`).toBeGreaterThanOrEqual(165);
      expect(ownerSeconds(max, scenes) * high, `${scenes} scenes`).toBeLessThanOrEqual(177);
      expect((ownerSeconds(max, scenes) + 2 * 0.5) * high, `${scenes} scenes`).toBeLessThanOrEqual(SHORT3_RULES.maxPlayedSeconds);
      // Its takes spread over most of the window: the budget is narrow, but never empty.
      expect(max - min, `${scenes} scenes`).toBeGreaterThanOrEqual(25);
    }
    expect(narrationCharsAt(1.05, 1, 24)).toEqual({min: 2660, max: 2695});
    expect(narrationCharsAt(1.05, 1, 28)).toEqual({min: 2640, max: 2670});
    expect(narrationCharsAt(1.05, 1, 8)).toEqual({min: 2755, max: 2785});
  });

  it('budgets the English narration of 21 scenes by how its takes played, not by its pace alone, which let narrations play under 2:45', () => {
    // The budget of 20 December, worked out from the pace of 0.98 alone (2,500 to 2,650 for 21 scenes), took the
    // English narrations of days 3 and 4, 2,539 to 2,550 characters, estimated at 2:48 to 2:49; they played 2:39 to 2:47.
    expect(ownerSeconds(2550)).toBeGreaterThan(168);
    expect(ownerSeconds(2550) * low).toBeLessThan(165);
    // 2,675 to 2,710 by the twelve first takes; 2,680 since the four second takes of 21 December are measured with them.
    const now = narrationCharsAt(1.05, 1, 21);
    expect(now).toEqual({min: 2680, max: 2710});
    expect(now).toEqual(narrationCharsAt(1.05, 1, 21, {charsPerSecond: LANGUAGE_INFO.en.charsPerSecond, pace: 0.98}));
    expect(now).toEqual(narrationCharsAt(1.05, 1, 21, {charsPerSecond: LANGUAGE_INFO.en.charsPerSecond, pace: 0.98, takes: {low, high}}));
    // Without the takes, the window as estimated, 2:45 to 2:55: 2,500 to 2,655.
    expect(narrationCharsAt(1.05, 1, 21, {charsPerSecond: LANGUAGE_INFO.en.charsPerSecond, pace: 0.98, takes: UNMEASURED_TAKES})).toEqual({min: 2500, max: 2655});
    // validate holds English to its own voice's measured pace and takes, as it holds every other language: the owner's
    // voice as config/channel.json has it takes video 1 remade, and a voice a tenth slower, of no measured takes, is held
    // to fewer (and its video is then estimated over the cap as well).
    const owner = {pace: () => 1.029, voiceTempo: () => 1.05, endingTempo: () => 1};
    const template = storyboardV2Schema.parse(read('tests/fixtures/shorts3/the-template.json'));
    expect(at(checkStoryboard(template, owner), 'narration.en')).toEqual([]);
    const slower = {pace: () => playedPace(0.88, 1.05), voiceTempo: () => 1.05, endingTempo: () => 1};
    expect(at(checkStoryboard(template, slower), 'narration.en')[0]).toEqual(expect.stringMatching(/^error: English narration is 2688 spoken characters; a 3-minute Short of 21 scenes takes 2\d{3} to 2\d{3} from a voice played at a tempo of 1\.05, its ending at 1\. Cut about \d+\.$/));
  });

  it("budgets a voice of another language at that language's rate and its own pace as recorded", () => {
    // The default is the channel's English clone: the same budget as when no voice is named.
    expect(narrationCharsAt(1.05, 1, 21, {charsPerSecond: LANGUAGE_INFO.en.charsPerSecond, pace: SHORT3_RULES.budget.pace})).toEqual(narrationCharsAt(1.05, 1, 21));
    // A Telugu voice measured 1.14 times the Telugu rate, played at 0.94, of no measured takes, says about as much as the
    // English clone at 1.05.
    const telugu = narrationCharsAt(0.94, 0.94, 21, {charsPerSecond: LANGUAGE_INFO.te.charsPerSecond, pace: 1.14});
    const english = narrationCharsAt(1.05, 1, 21);
    expect(Math.abs(telugu.max - english.max)).toBeLessThanOrEqual(175);
    // A faster voice takes more words in the same time.
    expect(narrationCharsAt(1, 1, 21, {charsPerSecond: 14.5, pace: 1.2}).max).toBeGreaterThan(narrationCharsAt(1, 1, 21, {charsPerSecond: 14.5, pace: 1}).max);
  });

  it("grows with the voice's tempo and its ending's: 2,680 to 2,710 from the owner's voice, played at 1.05 with its ending at 1", () => {
    expect(narrationCharsAt(1.05, 1)).toEqual({min: 2680, max: 2710});
    // The ending at the voice's tempo too, and the old tempo of 1.1, by the same estimate: voices of no measured takes.
    expect(narrationCharsAt(1.05)).toEqual({min: 2510, max: 2665});
    expect(narrationCharsAt(1.1)).toEqual({min: 2625, max: 2795});
    // The estimate of a video of 21 scenes from the owner's voice: its teaching at 0.98 played at 1.05, and the standard
    // ending's 174 characters as recorded with its three pause tags. The budget lands it inside 2:45 to 2:57 played.
    expect(ownerSeconds(2680) * low).toBeGreaterThanOrEqual(165);
    expect(ownerSeconds(2680) * low - 165).toBeLessThan(1);
    expect(ownerSeconds(2710) * high).toBeLessThanOrEqual(177);
    expect(177 - ownerSeconds(2710) * high).toBeLessThan(1);
    // A script of 2,750 characters is over the budget, and so over the cap of 2:58 played by the take that played longest.
    expect(ownerSeconds(2750) * high).toBeGreaterThan(SHORT3_RULES.maxPlayedSeconds);

    // validate holds a narration to it, at the voice's tempos and for its own scenes: the fixture's 2,523 in 13 scenes,
    // written for a stock voice at the language's rate, are short for the owner's voice played faster.
    const owner = {pace: () => 1.029, voiceTempo: () => 1.05, endingTempo: () => 1};
    expect(narrationCharsAt(1.05, 1, 13)).toEqual({min: 2725, max: 2755});
    expect(at(checkStoryboard(fixture(), owner), 'narration.en')).toEqual(['error: English narration is 2523 spoken characters; a 3-minute Short of 13 scenes takes 2725 to 2755 from a voice played at a tempo of 1.05, its ending at 1. Add about 202.']);
    // One character under the floor is refused, the floor and the top are taken, and one over the top is refused.
    expect(at(checkStoryboard(resized(201), owner), 'narration.en')).toEqual(['error: English narration is 2724 spoken characters; a 3-minute Short of 13 scenes takes 2725 to 2755 from a voice played at a tempo of 1.05, its ending at 1. Add about 1.']);
    expect(at(checkStoryboard(resized(202), owner), 'narration.en')).toEqual([]);
    expect(at(checkStoryboard(resized(232), owner), 'narration.en')).toEqual([]);
    expect(at(checkStoryboard(resized(233), owner), 'narration.en')[0]).toBe('error: English narration is 2756 spoken characters; a 3-minute Short of 13 scenes takes 2725 to 2755 from a voice played at a tempo of 1.05, its ending at 1. Cut about 1.');
    // Voiced already, it is a warning, as every finding of the estimate is.
    expect(at(checkStoryboard(fixture(), {...owner, voiced: () => true}), 'narration.en')).toEqual([expect.stringMatching(/^warning: English narration is 2523 spoken characters; .* Add about 202\. It is voiced already/)]);
  });

  it('makes a video estimated at 176 s at most, at the pace of the voice that reads it', () => {
    expect(SHORT3_RULES.maxEstimatedSeconds).toBe(176);
    // 2,523 characters fit at the English rate and at the owner's 0.98. A voice of 0.9 runs over the cap with them, and
    // is budgeted at its own pace, so they are over its budget too.
    expect(at(checkStoryboard(fixture(), {pace: () => 1}), 'narration.en')).toEqual([]);
    expect(at(checkStoryboard(fixture(), {pace: () => 0.98}), 'narration.en')).toEqual([]);
    expect(at(checkStoryboard(fixture(), {pace: () => 0.9}), 'narration.en')).toEqual([
      'error: English narration is 2523 spoken characters; a 3-minute Short of 13 scenes takes 2235 to 2370. Cut about 153.',
      'error: the English video is estimated at 183s at the pace of its voice (0.9 times the English rate); at most 176s keeps it safely a Short. Cut about 106 characters.',
    ]);
  });

  it('is warned when its video would be padded to the least length of the format', () => {
    // A voice a fifth faster than the English rate says 2,523 characters in under two and a half minutes; budgeted at its
    // own pace, it is asked for more of them too.
    expect(at(checkStoryboard(fixture(), {pace: () => 1.2}), 'narration.en')).toEqual([
      'error: English narration is 2523 spoken characters; a 3-minute Short of 13 scenes takes 2975 to 3160. Add about 452.',
      'warning: the English video is estimated at only 139s at the pace of its voice (1.2 times the English rate); a 3-minute Short is at least 150s long, so it would hold on its last picture for about 11s.',
    ]);
  });

  it('is held to its take, not to the estimate, once it is voiced: what the estimate finds is then a warning', () => {
    const over = resized(186);
    const voiced = checkStoryboard(over, {voiced: () => true, pace: () => 0.85});
    expect(errors(voiced)).toEqual([]);
    expect(at(voiced, 'narration.en')).toEqual([
      'warning: English narration is 2709 spoken characters; a 3-minute Short of 13 scenes takes 2110 to 2240. Cut about 469. It is voiced already, and its take, not this estimate, says how it is: this matters only if it is voiced again.',
      expect.stringMatching(/^warning: the English video is estimated at 2\d\ds at the pace of its voice \(0\.85 times the English rate\); at most 176s keeps it safely a Short\. Cut about \d+ characters\. It is voiced already/),
    ]);
    expect(validateStoryboard(over, {format: 'short3', voiced: () => true, pace: () => 0.85}).ok).toBe(true);
    expect(validateStoryboard(over, {format: 'short3', pace: () => 0.85}).ok).toBe(false);
  });
});

describe('the subscribe line and the outro', () => {
  it('has the subscribe line start between 40 and 65 seconds', () => {
    expect(SHORT3_RULES.subscribeStart).toEqual({min: 40, max: 65});
    const start = estimateTiming(fixture(), 'en').scenes[4]!.start;
    expect(start).toBeGreaterThan(40);
    expect(start).toBeLessThan(65);
    // Asked for one scene earlier, it comes after the 497 characters of the first three scenes: 31.5 s of speech at
    // the English rate, three pauses and the lead-in.
    const early = changed((board) => {
      [board.scenes[3], board.scenes[4]] = [board.scenes[4]!, board.scenes[3]!];
    });
    expect(at(checkStoryboard(early), 'scenes[3].narration.en')).toEqual(['error: the subscribe line starts at 0:32.8 (estimated); it belongs between 0:40.0 and 1:05.0. Move the scene later, or move words across it.']);
    // Asked for two scenes later, in the middle of the second part, after a minute and a quarter and more.
    const late = changed((board) => {
      const [ask] = board.scenes.splice(4, 1);
      board.scenes.splice(6, 0, {...ask!, part: 'share'});
    });
    expect(at(checkStoryboard(late), 'scenes[6].narration.en')).toEqual(['error: the subscribe line starts at 1:18.3 (estimated); it belongs between 0:40.0 and 1:05.0. Move the scene earlier, or move words across it.']);
    // The estimate needs a storyboard that is sound: with an error in it already, nothing is timed.
    const unsound = changed((board) => {
      [board.scenes[3], board.scenes[4]] = [board.scenes[4]!, board.scenes[3]!];
      board.scenes[5]!.part = 'nowhere';
    });
    expect(at(checkStoryboard(unsound), 'scenes[3].narration.en')).toEqual([]);
    // With a voice whose pace is given, the message says whose estimate it is; voiced, it is a warning.
    expect(at(checkStoryboard(early, {pace: () => 0.9, voiced: () => true}), 'scenes[3].narration.en')).toEqual([
      expect.stringMatching(/^warning: the subscribe line starts at 0:3\d\.\d \(estimated at its voice's pace of 0\.9\); it belongs between 0:40\.0 and 1:05\.0\. .* It is voiced already/),
    ]);
  });

  it('wants about two seconds of subscribe line for the tap to play over', () => {
    const curt = changed((board) => {
      board.scenes[4]!.narration.en = 'Tap subscribe.';
      // The words taken out here are put back elsewhere, so only this is found.
      board.scenes[3]!.narration.en = board.scenes[3]!.narration.en.replace('with nothing else to {ask}ask.', 'with nothing else to {ask}ask, and nobody at all to turn to for an answer.');
    });
    expect(at(checkStoryboard(curt), 'scenes[4].narration.en')).toEqual(['warning: the subscribe line is spoken in 0.9s (estimated); its tap animation plays over it and wants about 2s.']);
  });

  it('wants an outro spoken for at least 4.5 seconds, for the closing animation to play over', () => {
    expect(SHORT3_RULES.minOutroSeconds).toBe(4.5);
    const curt = changed((board) => {
      board.scenes[12]!.narration.en = 'That was load balancing. Subscribe for the next one.';
      board.scenes[9]!.narration.en = board.scenes[9]!.narration.en.replace('it {joins}joins the rotation again.', 'it {joins}joins the rotation again, as if nothing had happened.');
    });
    expect(at(checkStoryboard(curt), 'scenes[12].narration.en')).toEqual([
      'error: the outro is spoken in 3.3s (estimated); the closing subscribe animation plays over it and needs at least 4.5s. Add about 20 characters.',
    ]);
  });
});

describe('a picture that never stands still for long', () => {
  /** A video of two scenes, drawn from hand: steps at these frames, a last word at `voiceEndFrame`. */
  const video = (first: number[], second: number[], voiceEndFrame: number, subscribe?: RenderProps['subscribe']): Pick<RenderProps, 'scenes' | 'voiceEndFrame' | 'subscribe'> => {
    const scene = (id: string, from: number, durationInFrames: number, frames: number[]): RenderProps['scenes'][number] => ({
      id,
      from,
      durationInFrames,
      speechStart: 0,
      speechEnd: durationInFrames,
      visual: {type: 'diagram', rows: [['a']], nodes: [{id: 'a', kind: 'box', label: 'A'}], steps: frames.map((frame) => ({do: 'pulse' as const, ids: ['a'], frame: frame - from}))},
    });
    return {scenes: [scene('first', 0, 300, first), scene('second', 300, 300, second)], voiceEndFrame, ...(subscribe ? {subscribe} : {})};
  };

  it('finds every stretch without a step, from the first frame to the end of the last word', () => {
    expect(stillStretches(video([60, 150, 240], [330, 420, 510], 560))).toEqual([
      {scene: 0, from: 0, to: 60},
      {scene: 0, from: 60, to: 150},
      {scene: 0, from: 150, to: 240},
      {scene: 0, from: 240, to: 330},
      {scene: 1, from: 330, to: 420},
      {scene: 1, from: 420, to: 510},
      {scene: 1, from: 510, to: 560},
    ]);
    // A scene taking over is no step: the stretch runs on across the cut, and is the first scene's.
    expect(stillStretches(video([60], [500], 560))).toContainEqual({scene: 0, from: 60, to: 500});
    // Nothing after the last word counts, and steps at one frame are one moment.
    expect(stillStretches(video([60, 60, 60], [], 100))).toEqual([{scene: 0, from: 0, to: 60}, {scene: 0, from: 60, to: 100}]);
    expect(stillStretches(video([60], [580], 400))).toEqual([{scene: 0, from: 0, to: 60}, {scene: 0, from: 60, to: 400}]);
  });

  it('counts a subscribe animation as something happening for the whole of its window', () => {
    expect(stillStretches(video([60], [500], 560, [{from: 150, durationInFrames: 200, size: 'small'}]))).toEqual([
      {scene: 0, from: 0, to: 60},
      {scene: 0, from: 60, to: 150},
      {scene: 1, from: 350, to: 500},
      {scene: 1, from: 500, to: 560},
    ]);
  });

  it('has none longer than 3 seconds in the fixture, where every scene cues a step every few words', () => {
    for (const pace of [1, 0.98]) {
      const board = fixture();
      const longest = Math.max(...stillStretches(resolveStoryboard(board, estimateTiming(board, 'en', pace), {brand: DEFAULT_BRAND})).map((stretch) => stretch.to - stretch.from));
      expect(longest / FPS, `pace ${pace}`).toBeLessThanOrEqual(3);
    }
  });

  it('warns about a stretch of more than 3 seconds and refuses one of more than 4', () => {
    expect(SHORT3_RULES.still).toEqual({warningSeconds: 3, errorSeconds: 4});
    const stills = (board: StoryboardV2, options = {}): string[] => checkStoryboard(board, options).filter((issue) => /nothing new is drawn/.test(issue.message)).map((issue) => `${issue.level} ${issue.path}: ${issue.message}`);
    expect(stills(fixture())).toEqual([]);
    // One step fewer in the agenda leaves the 57 characters between the two around it: 3.6 s.
    const slower = changed((board) => {
      const visual = board.scenes[1]!.visual;
      if (visual.type === 'diagram') visual.steps = visual.steps!.filter((step) => step.at !== 'work');
      board.scenes[1]!.narration.en = board.scenes[1]!.narration.en.replace('{work}', '');
    });
    expect(stills(slower)).toEqual([
      'warning scenes[1].visual: nothing new is drawn for 3.6s, from 0:13.6 to 0:17.2 (estimated), in scene "agenda": cue a step on a word in that stretch. The picture changes about every 2s and never stands longer than 3s.',
    ]);
    // A scene with no step at all stands for its whole length.
    const still = changed((board) => {
      const visual = board.scenes[6]!.visual;
      if (visual.type === 'diagram') visual.steps = [];
      board.scenes[6]!.narration.en = board.scenes[6]!.narration.en.replace(/\{[^}]*\}/g, '');
    });
    const found = stills(still);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^error scenes\[5\]\.visual: nothing new is drawn for 1\d\.\ds, from 1:0\d\.\d to 1:2\d\.\d \(estimated\), in scene "share-copies": cue a step on a word in that stretch\./);
    expect(validateStoryboard(still, {format: 'short3'}).ok).toBe(false);
    // Voiced, the estimate no longer decides: a warning, and what the take does is said when the video is made.
    expect(stills(still, {voiced: () => true})[0]).toMatch(/^warning scenes\[5\]\.visual: .* It is voiced already/);
  });
});

describe('the props of a 3-minute Short', () => {
  const board = fixture();
  const timing = estimateTiming(board, 'en');
  const props = resolveStoryboard(board, timing, {brand: DEFAULT_BRAND, episode: 3});

  it('carry the shape of the video: its format, its frame and a length that ends a tail after the last word', () => {
    expect(props.format).toBe('short3');
    expect([props.width, props.height]).toEqual([1080, 1920]);
    expect(props.durationInFrames).toBe(4971);
    expect(props.durationInFrames).toBe(Math.ceil((timing.scenes.at(-1)!.end + 1.5) * FPS - 1e-6));
    expect(props.voiceEndFrame).toBe(Math.round(timing.scenes.at(-1)!.end * FPS));
    // Back-to-back scenes that cover exactly that many frames.
    let cursor = 0;
    for (const scene of props.scenes) {
      expect(scene.from).toBe(cursor);
      expect(scene.durationInFrames).toBeGreaterThanOrEqual(FPS);
      cursor += scene.durationInFrames;
    }
    expect(cursor).toBe(props.durationInFrames);
    for (const scene of props.scenes) {
      for (const step of scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps) expect(step.frame).toBeLessThan(scene.durationInFrames);
    }
  });

  it('say what every scene is for, and which part it belongs to', () => {
    expect(props.parts).toEqual(board.parts);
    expect(props.scenes.map((scene) => scene.role)).toEqual(board.scenes.map((scene) => scene.role));
    expect(props.scenes.map((scene) => scene.part ?? null)).toEqual([null, null, 'one', 'one', 'one', 'share', 'share', 'share', 'health', 'health', null, null, null]);
    expect('part' in props.scenes[0]!).toBe(false);
  });

  it('play the subscribe animation small over the speech of the subscribe scene, and full from the first word of the outro to the last frame of the video', () => {
    const ask = props.scenes[4]!;
    const outro = props.scenes[12]!;
    expect(props.subscribe).toEqual([
      {from: ask.from + ask.speechStart, durationInFrames: ask.speechEnd - ask.speechStart, size: 'small'},
      {from: outro.from + outro.speechStart, durationInFrames: outro.durationInFrames - outro.speechStart, size: 'full', hold: true},
    ]);
    const [small, full] = props.subscribe!;
    expect(small!.from / FPS).toBeGreaterThan(40);
    expect(small!.from / FPS).toBeLessThan(65);
    expect(small!.durationInFrames).toBeGreaterThanOrEqual(2 * FPS);
    expect(full!.durationInFrames).toBeGreaterThanOrEqual(4.5 * FPS);
    // The closing one is what the video ends on: it holds through the tail after the last word, to the last frame.
    expect(full!.from + full!.durationInFrames).toBe(props.durationInFrames);
    expect(props.durationInFrames! - props.voiceEndFrame).toBe(45);
    // The one mid-way goes when its line is over.
    expect(small!.hold).toBeUndefined();
  });

  it('are plain JSON', () => {
    expect(JSON.parse(JSON.stringify(props))).toEqual(props);
  });
});
