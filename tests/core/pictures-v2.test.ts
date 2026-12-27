/**
 * The pictures only a 3-minute Short has, as far as src/core goes: the agenda and the recap of its parts, a panel of
 * code, a number that counts on a box, and a diagram that is built as it is explained. Their schemas, the cues they
 * fire on, what the resolver hands the renderer for them, and what validate holds them to. The storyboard it is
 * all tried on is tests/fixtures/shorts3/every-picture.json, which uses every one of them.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {arrowRef, declaredArrow, keyOf, namedBy, sameBoxes, standingAtEnd, withEnds, writtenAtEnd} from '../../src/core/build';
import {AGENDA_SWEEP_AFTER, LATE_STEP_FRAMES, resolveStoryboard, type AnyResolvedVisual, type RenderProps, type ResolvedAgenda, type ResolvedCode, type ResolvedDiagram, type ResolvedRecap} from '../../src/core/resolve';
import {
  VISUAL_V2_TYPES,
  agendaVisualSchema,
  codeVisualSchema,
  countStepSchema,
  cuedOf,
  diagramVisualV2Schema,
  recapVisualSchema,
  storyboardSchema,
  storyboardV2Schema,
  visualSchema,
  visualV2Schema,
  type AgendaVisual,
  type CodeVisual,
  type DiagramVisualV2,
  type RecapVisual,
  type StoryboardV2,
} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {checkStoryboard, sceneCueRefs, stillStretches, validateStoryboard, type Issue} from '../../src/core/validate';

const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));
const FIXTURE = 'tests/fixtures/shorts3/every-picture.json';
const fixture = (): StoryboardV2 => storyboardV2Schema.parse(read(FIXTURE));
const changed = (change: (board: StoryboardV2) => void): StoryboardV2 => {
  const board = fixture();
  change(board);
  return board;
};
const resolve = (board: StoryboardV2): RenderProps => resolveStoryboard(board, estimateTiming(board, 'en'), {brand: DEFAULT_BRAND, episode: 1});
const at = (issues: readonly Issue[], path: string): string[] => issues.filter((issue) => issue.path === path).map((issue) => `${issue.level}: ${issue.message}`);

/** The scene of the fixture with this id, and its place. */
const sceneOf = (board: StoryboardV2, id: string): {index: number; scene: StoryboardV2['scenes'][number]} => {
  const index = board.scenes.findIndex((scene) => scene.id === id);
  return {index, scene: board.scenes[index]!};
};
const visualOf = <V extends AnyResolvedVisual>(props: RenderProps, id: string): V => props.scenes.find((scene) => scene.id === id)!.visual as V;
const agendaOf = (board: StoryboardV2): AgendaVisual => sceneOf(board, 'agenda').scene.visual as AgendaVisual;
const recapOf = (board: StoryboardV2): RecapVisual => sceneOf(board, 'recap').scene.visual as RecapVisual;
const codeOf = (board: StoryboardV2): CodeVisual => sceneOf(board, 'share-config').scene.visual as CodeVisual;
const diagramOf = (board: StoryboardV2, id: string): DiagramVisualV2 => sceneOf(board, id).scene.visual as DiagramVisualV2;

describe('the schemas of the pictures of a 3-minute Short', () => {
  it('names seven pictures, and a 59-second storyboard still has its four', () => {
    expect(VISUAL_V2_TYPES).toEqual(['diagram', 'sequence', 'ring', 'log', 'agenda', 'recap', 'code']);
    expect(visualV2Schema.options.map((option) => option.shape.type.value)).toEqual([...VISUAL_V2_TYPES]);
    expect(visualSchema.options.map((option) => option.shape.type.value)).toEqual(['diagram', 'sequence', 'ring', 'log']);
    // Not one of the new pictures, nor what a diagram gained, is read by version 1.
    const board = fixture();
    for (const id of ['agenda', 'recap', 'share-config', 'one-breaks', 'share-load']) {
      expect(visualSchema.safeParse(sceneOf(board, id).scene.visual).success, id).toBe(false);
      expect(visualV2Schema.safeParse(sceneOf(board, id).scene.visual).success, id).toBe(true);
    }
    const v1 = storyboardSchema.parse(read('content/storyboards/load-balancing.json'));
    const diagram = v1.scenes.find((scene) => scene.visual.type === 'diagram')!.visual;
    expect(visualSchema.safeParse({...diagram, build: true}).success).toBe(false);
    expect(visualV2Schema.safeParse({...diagram, build: true}).success).toBe(true);
  });

  it('takes an agenda of 2 to 4 cards, each with its part and its cue, a tag of at most 20 characters, and cues for the tag and the sweep', () => {
    const ok = (visual: unknown): boolean => agendaVisualSchema.safeParse(visual).success;
    const card = (part: string, more: object = {}): object => ({part, at: '@start', ...more});
    expect(ok({type: 'agenda', cards: [card('a'), card('b')]})).toBe(true);
    expect(ok({type: 'agenda', cards: [card('a')]})).toBe(false);
    expect(ok({type: 'agenda', cards: ['a', 'b', 'c', 'd'].map((part) => card(part))})).toBe(true);
    expect(ok({type: 'agenda', cards: ['a', 'b', 'c', 'd', 'e'].map((part) => card(part))})).toBe(false);
    expect(ok({type: 'agenda', cards: [card('a', {tag: 'x'.repeat(20), tagAt: 'later'}), card('b')], sweep: 'all'})).toBe(true);
    expect(ok({type: 'agenda', cards: [card('a', {tag: 'x'.repeat(21)}), card('b')]})).toBe(false);
    expect(ok({type: 'agenda', cards: [card('a', {tag: ''}), card('b')]})).toBe(false);
    expect(ok({type: 'agenda', cards: [{part: 'a'}, card('b')]})).toBe(false);
    // Nothing else is read: a title is the part's, never the card's.
    expect(ok({type: 'agenda', cards: [card('a', {title: 'Mine'}), card('b')]})).toBe(false);
    expect(ok({type: 'agenda', cards: [card('a'), card('b')], steps: []})).toBe(false);
  });

  it('takes a recap of 2 to 4 cards, each with what to remember in at most 30 characters and a cue for it', () => {
    const ok = (visual: unknown): boolean => recapVisualSchema.safeParse(visual).success;
    const card = (part: string, more: object = {}): object => ({part, at: '@start', takeaway: 'Keep this', ...more});
    expect(ok({type: 'recap', cards: [card('a'), card('b')]})).toBe(true);
    expect(ok({type: 'recap', cards: [card('a')]})).toBe(false);
    expect(ok({type: 'recap', cards: ['a', 'b', 'c', 'd', 'e'].map((part) => card(part))})).toBe(false);
    expect(ok({type: 'recap', cards: [card('a', {takeaway: 'x'.repeat(30), takeawayAt: 'said'}), card('b')]})).toBe(true);
    expect(ok({type: 'recap', cards: [card('a', {takeaway: 'x'.repeat(31)}), card('b')]})).toBe(false);
    expect(ok({type: 'recap', cards: [{part: 'a', at: '@start'}, card('b')]})).toBe(false);
    // A recap has no sweep and no tags: those are the agenda's.
    expect(ok({type: 'recap', cards: [card('a'), card('b')], sweep: 'all'})).toBe(false);
    expect(ok({type: 'recap', cards: [card('a', {tag: 'x'}), card('b')]})).toBe(false);
  });

  it('takes a panel of code of 1 to 8 lines of at most 34 characters under a title of at most 24, with steps that show, mark and note', () => {
    const ok = (visual: unknown): boolean => codeVisualSchema.safeParse(visual).success;
    const code = (more: object = {}): object => ({type: 'code', title: 'app.ts', lines: ['const a = 1;'], ...more});
    expect(ok(code())).toBe(true);
    expect(ok(code({lines: []}))).toBe(false);
    expect(ok(code({lines: Array.from({length: 8}, () => 'x')}))).toBe(true);
    expect(ok(code({lines: Array.from({length: 9}, () => 'x')}))).toBe(false);
    expect(ok(code({lines: ['x'.repeat(34), '']}))).toBe(true);
    expect(ok(code({lines: ['x'.repeat(35)]}))).toBe(false);
    expect(ok(code({title: 'x'.repeat(24)}))).toBe(true);
    expect(ok(code({title: 'x'.repeat(25)}))).toBe(false);
    expect(ok(code({title: ''}))).toBe(false);
    const step = (entry: object): boolean => ok(code({lines: ['a', 'b', 'c'], steps: [{at: '@start', ...entry}]}));
    expect(step({do: 'show', lines: [1, 2]})).toBe(true);
    expect(step({do: 'show', lines: []})).toBe(false);
    expect(step({do: 'show', lines: [0]})).toBe(false);
    expect(step({do: 'show', lines: [9]})).toBe(false);
    expect(step({do: 'show', lines: [1.5]})).toBe(false);
    // A mark with no lines takes the band off.
    expect(step({do: 'mark', lines: []})).toBe(true);
    expect(step({do: 'mark', lines: [2, 3]})).toBe(true);
    expect(step({do: 'note', text: 'x'.repeat(36), color: 'green'})).toBe(true);
    expect(step({do: 'note', text: 'x'.repeat(37)})).toBe(false);
    expect(step({do: 'highlight', ids: ['a']})).toBe(false);
    expect(ok(code({steps: Array.from({length: 19}, () => ({at: '@start', do: 'mark', lines: [1]}))}))).toBe(false);
  });

  it('takes a count on a box: numbers up to six figures, with up to 3 decimals, written on the badge or as the second line, a unit of at most 4 characters', () => {
    const ok = (step: object): boolean => countStepSchema.safeParse({at: '@start', do: 'count', id: 'app', ...step}).success;
    expect(ok({to: 10000})).toBe(true);
    expect(ok({to: 999999, from: 100, unit: 'ms', color: 'amber'})).toBe(true);
    expect(ok({to: 1000000})).toBe(false);
    // A number with a fraction is the schema's to take: whether it has more decimals than the count writes is for
    // validate to say (a discriminated union cannot hold a refined object).
    expect(ok({to: 3.5})).toBe(true);
    expect(ok({to: 0.88, from: 0.03, decimals: 2, unit: ' s', where: 'sub', turn: 2})).toBe(true);
    expect(ok({to: 1, decimals: 4})).toBe(false);
    expect(ok({to: 1, decimals: 1.5})).toBe(false);
    expect(ok({to: 1, where: 'corner'})).toBe(false);
    expect(ok({to: 1, turn: 0})).toBe(false);
    expect(ok({to: -1})).toBe(false);
    expect(ok({to: 10, from: -1})).toBe(false);
    expect(ok({to: 10, unit: ' rps '})).toBe(false);
    expect(ok({})).toBe(false);
    // A diagram of version 2 takes it among its steps, and still every step of version 1.
    const diagram = diagramOf(fixture(), 'one-breaks');
    expect(diagramVisualV2Schema.safeParse(diagram).success).toBe(true);
    expect(diagram.steps!.map((step) => step.do)).toEqual(['pulse', 'count', 'send', 'badge', 'store', 'send', 'fail', 'note', 'pulse']);
  });
});

describe('the cues of a picture', () => {
  it('lists the cards of an agenda, then the tags with a cue of their own, then the sweep', () => {
    const board = fixture();
    expect(cuedOf(agendaOf(board))).toEqual([
      {at: 'one', path: 'cards[0]'},
      {at: 'two', path: 'cards[1]'},
      {at: 'three', path: 'cards[2]'},
      {at: 'sick', path: 'cards[2].tagAt'},
      {at: 'all', path: 'sweep'},
    ]);
    const {sweep: _sweep, ...unswept} = agendaOf(board);
    expect(cuedOf({...unswept, cards: unswept.cards.map(({tagAt: _tagAt, ...card}) => card)}).map((cue) => cue.path)).toEqual(['cards[0]', 'cards[1]', 'cards[2]']);
  });

  it('lists the cards of a recap, then the takeaways with a cue of their own', () => {
    expect(cuedOf(recapOf(fixture()))).toEqual([
      {at: 'single', path: 'cards[0]'},
      {at: 'spreads', path: 'cards[1]'},
      {at: 'route', path: 'cards[2]'},
      {at: 'one', path: 'cards[0].takeawayAt'},
      {at: 'two', path: 'cards[1].takeawayAt'},
      {at: 'three', path: 'cards[2].takeawayAt'},
    ]);
  });

  it('lists the steps of a panel of code and of a diagram, and the messages of a sequence, as they are written', () => {
    const board = fixture();
    expect(cuedOf(codeOf(board)).map((cue) => `${cue.path} ${cue.at}`)).toEqual(codeOf(board).steps!.map((step, index) => `steps[${index}] ${step.at}`));
    expect(cuedOf(diagramOf(board, 'one-breaks'))[1]).toEqual({at: 'viral', path: 'steps[1]'});
    expect(cuedOf({type: 'sequence', actors: [{id: 'a', kind: 'client', label: 'A'}, {id: 'b', kind: 'server', label: 'B'}], messages: [{at: 'go', from: 'a', to: 'b', label: 'hi'}]})).toEqual([{at: 'go', path: 'messages[0]'}]);
    expect(cuedOf({type: 'code', title: 'a', lines: ['a']})).toEqual([]);
  });

  it('is what validate checks against the narration: a cue no marker gives is an error, wherever in the picture it is written', () => {
    const board = fixture();
    const {scene} = sceneOf(board, 'agenda');
    expect(sceneCueRefs(scene)).toEqual(cuedOf(scene.visual).map(({at: cue, path}) => ({at: cue, path: `visual.${path}`})));
    for (const [id, marker, cue] of [
      ['agenda', '{sick}', 'sick'],
      ['agenda', '{all}', 'all'],
      ['recap', '{two}', 'two'],
      ['recap', '{route}', 'route'],
      ['share-config', '{again}', 'again'],
      ['one-breaks', '{viral}', 'viral'],
    ] as const) {
      const index = sceneOf(board, id).index;
      const without = changed((copy) => {
        copy.scenes[index]!.narration.en = copy.scenes[index]!.narration.en.replace(marker, '');
      });
      expect(at(checkStoryboard(without), `scenes[${index}].narration.en`), `${id} ${marker}`).toContain(`error: a step fires at cue "${cue}" but the narration has no ${marker} marker`);
    }
  });
});

describe('what the resolver hands the renderer', () => {
  const props = resolve(fixture());

  it('gives the agenda its cards with the number and the title of each part, and its steps in the order they happen', () => {
    const agenda = visualOf<ResolvedAgenda>(props, 'agenda');
    expect(agenda.cards).toEqual([
      {part: 'one', number: 1, title: 'One server breaks', tag: 'under load'},
      {part: 'share', number: 2, title: 'Share the load', tag: 'between copies'},
      {part: 'health', number: 3, title: 'Skip a sick server', tag: 'health checks'},
    ]);
    expect(agenda.steps.map((step) => ('card' in step ? `${step.do} ${step.card}` : step.do))).toEqual(['card 0', 'card 1', 'card 2', 'tag 2', 'sweep']);
    // Each says where its cue is written, as `cuedOf` lists them.
    expect(agenda.steps.map((step) => step.listed)).toEqual([0, 1, 2, 3, 4]);
    const frames = agenda.steps.map((step) => step.frame);
    expect(frames).toEqual([...frames].sort((a, b) => a - b));
    expect(new Set(frames).size).toBe(frames.length);
    expect(Object.keys(agenda).sort()).toEqual(['cards', 'steps', 'type']);
  });

  it('pulls the highlighter over an agenda a second after its last card when the storyboard gives the sweep no cue', () => {
    const unswept = resolve(
      changed((board) => {
        delete agendaOf(board).sweep;
      }),
    );
    const agenda = visualOf<ResolvedAgenda>(unswept, 'agenda');
    const sweep = agenda.steps[agenda.steps.length - 1]!;
    expect(sweep.do).toBe('sweep');
    expect(sweep.listed).toBeUndefined();
    const last = Math.max(...agenda.steps.filter((step) => step.do !== 'sweep').map((step) => step.frame));
    expect(sweep.frame).toBe(last + AGENDA_SWEEP_AFTER);
    // It never leaves the scene too little time to show it: like any step, it keeps clear of the scene's last frames.
    const scene = unswept.scenes.find((entry) => entry.id === 'agenda')!;
    expect(sweep.frame).toBeLessThanOrEqual(scene.durationInFrames - 1 - LATE_STEP_FRAMES);
    const late = resolve(
      changed((board) => {
        const {scene: agendaScene} = sceneOf(board, 'agenda');
        delete (agendaScene.visual as AgendaVisual).sweep;
        (agendaScene.visual as AgendaVisual).cards[2]!.at = '@end';
      }),
    );
    const lateAgenda = visualOf<ResolvedAgenda>(late, 'agenda');
    const lateScene = late.scenes.find((entry) => entry.id === 'agenda')!;
    const lateSweep = lateAgenda.steps.find((step) => step.do === 'sweep')!;
    expect(lateSweep.frame).toBe(lateScene.durationInFrames - 1 - LATE_STEP_FRAMES);
    expect(lateSweep.frame).toBeGreaterThanOrEqual(Math.max(...lateAgenda.steps.filter((step) => step.do !== 'sweep').map((step) => step.frame)));
  });

  it('gives the recap its cards with what to remember, drawn in as its scene starts, and a step for each tick and each takeaway', () => {
    const recap = visualOf<ResolvedRecap>(props, 'recap');
    expect(recap.cards).toEqual([
      {part: 'one', number: 1, title: 'One server breaks', takeaway: 'A single point of failure'},
      {part: 'share', number: 2, title: 'Share the load', takeaway: 'Requests spread over copies'},
      {part: 'health', number: 3, title: 'Skip a sick server', takeaway: 'Sick servers get no traffic'},
    ]);
    // The cards come in at frame 0, a step no cue is written for; then each card is talked about in turn.
    expect(recap.steps[0]).toEqual({frame: 0, do: 'cards'});
    expect(recap.steps.slice(1).map((step) => ('card' in step ? `${step.do} ${step.card}` : step.do))).toEqual(['takeaway 0', 'tick 0', 'takeaway 1', 'tick 1', 'takeaway 2', 'tick 2']);
    expect(recap.steps.slice(1).map((step) => step.listed)).toEqual([3, 0, 4, 1, 5, 2]);
    // Without cues of their own the takeaways have no step: each is written with its tick.
    const plain = resolve(
      changed((board) => {
        for (const card of recapOf(board).cards) delete card.takeawayAt;
      }),
    );
    expect(visualOf<ResolvedRecap>(plain, 'recap').steps.map((step) => step.do)).toEqual(['cards', 'tick', 'tick', 'tick']);
  });

  it('counts the cards of a recap coming in as something happening: its scene does not start on a still picture', () => {
    const scene = props.scenes.find((entry) => entry.id === 'recap')!;
    const stretches = stillStretches(props);
    // No still stretch runs across the first frame of the recap: one ends there, and the next starts there.
    expect(stretches.some((stretch) => stretch.from < scene.from && stretch.to > scene.from)).toBe(false);
    expect(stretches.some((stretch) => stretch.to === scene.from)).toBe(true);
  });

  it('gives a panel of code its listing and its steps, each with its frame and its place in the storyboard', () => {
    const code = visualOf<ResolvedCode>(props, 'share-config');
    expect(code.title).toBe('nginx.conf');
    expect(code.lines).toEqual(codeOf(fixture()).lines);
    expect(code.steps.map((step) => step.listed)).toEqual(Array.from({length: 14}, (_, index) => index));
    expect(code.steps.map((step) => step.do)).toEqual(['show', 'mark', 'show', 'show', 'show', 'show', 'show', 'mark', 'mark', 'mark', 'mark', 'mark', 'mark', 'note']);
    for (const step of code.steps) expect('at' in step).toBe(false);
    // Nothing was left on it by the scene before, which drew another picture.
    expect(code.kept).toBeUndefined();
  });

  it('hands a panel of code that goes on with the listing of the scene before what that scene left on it', () => {
    const twice = changed((board) => {
      const {index, scene} = sceneOf(board, 'share-config');
      const visual = scene.visual as CodeVisual;
      const second = {...scene, id: 'share-config-2', visual: {...visual, steps: [{at: '@start', do: 'mark' as const, lines: [7]}]}, narration: {en: 'Then it is passed on to the block.'}};
      board.scenes.splice(index + 1, 0, second);
    });
    const resolved = resolve(twice);
    expect(visualOf<ResolvedCode>(resolved, 'share-config').kept).toBeUndefined();
    // Every line was written in the first scene, and its band was left on line 2.
    expect(visualOf<ResolvedCode>(resolved, 'share-config-2').kept).toEqual({lines: [1, 2, 3, 4, 5, 6, 7, 8], mark: [2]});
    // Another listing starts empty, whatever came before it.
    const other = changed((board) => {
      const {index, scene} = sceneOf(board, 'share-config');
      const visual = scene.visual as CodeVisual;
      board.scenes.splice(index + 1, 0, {...scene, id: 'share-config-2', visual: {...visual, title: 'other.conf', steps: []}, narration: {en: 'Then another file.'}});
    });
    expect(visualOf<ResolvedCode>(resolve(other), 'share-config-2').kept).toBeUndefined();
  });

  it('turns a count into the badge it is drawn as, saying what it ends on, with the numbers to count between', () => {
    const breaks = visualOf<ResolvedDiagram>(props, 'one-breaks');
    expect(breaks.steps.some((step) => (step.do as string) === 'count')).toBe(false);
    const count = breaks.steps.find((step) => step.listed === 1)!;
    expect(count).toEqual({frame: count.frame, listed: 1, do: 'badge', id: 'app', text: '10000/s', color: 'amber', count: {from: 100, to: 10000, unit: '/s'}});
    // Without a start it counts from 0, and without a unit it is the bare number.
    const load = visualOf<ResolvedDiagram>(props, 'share-load');
    const thirds = load.steps.filter((step) => step.do === 'badge');
    expect(thirds.map((step) => (step.do === 'badge' ? [step.id, step.text, step.count] : null))).toEqual([
      ['s1', '33%', {from: 0, to: 33, unit: '%'}],
      ['s2', '33%', {from: 0, to: 33, unit: '%'}],
      ['s3', '33%', {from: 0, to: 33, unit: '%'}],
    ]);
    const bare = resolve(
      changed((board) => {
        diagramOf(board, 'one-breaks').steps![1] = {at: 'viral', do: 'count', id: 'app', to: 42};
      }),
    );
    expect(visualOf<ResolvedDiagram>(bare, 'one-breaks').steps.find((step) => step.listed === 1)).toMatchObject({do: 'badge', text: '42', count: {from: 0, to: 42, unit: ''}});
    // An ordinary badge has no count.
    const badge = breaks.steps.find((step) => step.listed === 3)!;
    expect(badge).toMatchObject({do: 'badge', text: 'CPU 100%'});
    expect('count' in badge).toBe(false);
  });

  it('builds the diagram of a teach scene as it is explained, and shows the picture of any other scene at once', () => {
    const built = (id: string): boolean | undefined => visualOf<ResolvedDiagram>(props, id).build;
    expect(props.scenes.filter((scene) => scene.visual.type === 'diagram').map((scene) => [scene.id, scene.role, built(scene.id) ?? false])).toEqual([
      ['hook', 'hook', false],
      ['one-works', 'teach', true],
      ['one-breaks', 'teach', true],
      ['ask', 'subscribe', false],
      ['share-copies', 'teach', true],
      // This teach scene says "build": false.
      ['share-load', 'teach', false],
      ['health-checks', 'teach', true],
      ['health-skip', 'teach', true],
      ['next', 'next', false],
      ['outro', 'outro', false],
    ]);
    // A picture shown at once says nothing of building: it is resolved to what it always was.
    for (const id of ['hook', 'ask', 'share-load', 'next', 'outro']) {
      const visual = visualOf<ResolvedDiagram>(props, id);
      expect('build' in visual, id).toBe(false);
      expect('kept' in visual, id).toBe(false);
    }
    // Any scene may ask to be built.
    const asked = resolve(
      changed((board) => {
        diagramOf(board, 'next').build = true;
      }),
    );
    expect(visualOf<ResolvedDiagram>(asked, 'next')).toMatchObject({build: true, kept: []});
  });

  it('starts a built diagram from what the scene before left standing in the same picture, and from nothing otherwise', () => {
    // The first scene of part one follows the agenda: nothing is standing.
    expect(visualOf<ResolvedDiagram>(props, 'one-works').kept).toEqual([]);
    // Its second scene draws the same two boxes: both were named, and so was the arrow between them.
    expect(visualOf<ResolvedDiagram>(props, 'one-breaks').kept).toEqual(['app', 'users', 'users>app']);
    // Part two draws other boxes than the subscribe scene before it.
    expect(visualOf<ResolvedDiagram>(props, 'share-copies').kept).toEqual([]);
    // After a scene that showed its whole picture at once, everything of that picture is standing.
    expect(visualOf<ResolvedDiagram>(props, 'health-checks').kept).toEqual(['lb', 'lb>s1', 'lb>s2', 'lb>s3', 's1', 's2', 's3', 'users', 'users>lb']);
    expect(visualOf<ResolvedDiagram>(props, 'health-skip').kept).toEqual(['lb', 'lb>s1', 'lb>s2', 'lb>s3', 's1', 's2', 's3', 'users', 'users>lb']);
  });

  it('resolves a 59-second storyboard to exactly what it always was: no build, nothing kept, no count', () => {
    const board = storyboardSchema.parse(read('content/storyboards/load-balancing.json'));
    const short = resolveStoryboard(board, estimateTiming(board, 'en'), {brand: DEFAULT_BRAND, episode: 1});
    for (const scene of short.scenes) {
      expect(Object.keys(scene)).toEqual(['id', 'from', 'durationInFrames', 'speechStart', 'speechEnd', 'visual']);
      expect('build' in scene.visual).toBe(false);
      expect('kept' in scene.visual).toBe(false);
      // A message of version 1 has a `count` of its own, how many of it are sent; no badge counts.
      if (scene.visual.type === 'diagram') for (const step of scene.visual.steps) if (step.do === 'badge') expect('count' in step).toBe(false);
    }
  });
});

describe('what a step names, and what a scene leaves standing', () => {
  it('names the boxes a step shows, lights up, marks or writes on, and the arrows a message travels over', () => {
    expect(namedBy({do: 'show', ids: ['a', 'a>b']})).toEqual(['a', 'a>b']);
    for (const kind of ['highlight', 'pulse', 'fail', 'recover'] as const) expect(namedBy({do: kind, ids: ['a', 'b']})).toEqual(['a', 'b']);
    for (const kind of ['badge', 'set', 'store', 'count'] as const) expect(namedBy({do: kind, id: 'a'})).toEqual(['a']);
    expect(namedBy({do: 'note', near: 'a'})).toEqual(['a']);
    expect(namedBy({do: 'note'})).toEqual([]);
    expect(namedBy({do: 'send', path: ['a', 'b', 'c']})).toEqual(['a', 'b', 'c', 'a>b', 'b>c']);
    expect(namedBy({do: 'broadcast', from: 'a', to: ['b', 'c']})).toEqual(['a', 'b', 'c', 'a>b', 'a>c']);
    // What takes things away, or only quietens them, brings nothing in.
    expect(namedBy({do: 'hide', ids: ['a']})).toEqual([]);
    expect(namedBy({do: 'dim', ids: ['a']})).toEqual([]);
    expect(namedBy({do: 'clear'})).toEqual([]);
  });

  it('knows an arrow by the way round it is declared, whichever way a step names it', () => {
    const edges = [
      {from: 'a', to: 'b'},
      {from: 'c', to: 'b'},
    ];
    expect(arrowRef('a', 'b')).toBe('a>b');
    expect(declaredArrow(edges, 'a', 'b')).toBe('a>b');
    expect(declaredArrow(edges, 'b', 'a')).toBe('a>b');
    expect(declaredArrow(edges, 'b', 'c')).toBe('c>b');
    expect(declaredArrow(edges, 'a', 'c')).toBeNull();
    expect(declaredArrow(undefined, 'a', 'b')).toBeNull();
    expect(keyOf(edges, 'b>a')).toBe('a>b');
    expect(keyOf(edges, 'a')).toBe('a');
    expect(keyOf(edges, 'a>c')).toBe('a>c');
    expect(withEnds('a>b')).toEqual(['a>b', 'a', 'b']);
    expect(withEnds('a')).toEqual(['a']);
  });

  const picture = {
    nodes: [{id: 'a'}, {id: 'b'}, {id: 'c', hidden: true}],
    edges: [
      {from: 'a', to: 'b'},
      {from: 'b', to: 'c', hidden: true},
    ],
    groups: [{id: 'g'}],
  };

  it('leaves standing, of a picture shown at once, what was not hidden, what was shown and what a message crossed', () => {
    expect(standingAtEnd({...picture, steps: []})).toEqual(['a', 'a>b', 'b', 'g']);
    expect(standingAtEnd({...picture, steps: [{do: 'show', ids: ['c']}]})).toEqual(['a', 'a>b', 'b', 'c', 'g']);
    // A message brings the hidden box and the hidden arrow it crosses.
    expect(standingAtEnd({...picture, steps: [{do: 'send', path: ['b', 'c']}]})).toEqual(['a', 'a>b', 'b', 'b>c', 'c', 'g']);
    expect(standingAtEnd({...picture, steps: [{do: 'hide', ids: ['a', 'b>a', 'g']}]})).toEqual(['b']);
    // Lighting a hidden box up does not show it there.
    expect(standingAtEnd({...picture, steps: [{do: 'pulse', ids: ['c']}]})).toEqual(['a', 'a>b', 'b', 'g']);
    // Showing an arrow does not show its boxes there, as it never did.
    expect(standingAtEnd({...picture, steps: [{do: 'show', ids: ['b>c']}]})).toEqual(['a', 'a>b', 'b', 'b>c', 'g']);
  });

  it('leaves standing, of a picture that is built, what the scene before left and what its steps named', () => {
    const built = {...picture, build: true};
    expect(standingAtEnd({...built, steps: []})).toEqual([]);
    expect(standingAtEnd({...built, kept: ['a', 'g'], steps: []})).toEqual(['a', 'g']);
    expect(standingAtEnd({...built, steps: [{do: 'pulse', ids: ['c']}]})).toEqual(['c']);
    expect(standingAtEnd({...built, steps: [{do: 'badge', id: 'a'}, {do: 'note', near: 'b'}, {do: 'note'}]})).toEqual(['a', 'b']);
    // An arrow comes with the two boxes it joins, whichever way round it is named.
    expect(standingAtEnd({...built, steps: [{do: 'show', ids: ['b>a']}]})).toEqual(['a', 'a>b', 'b']);
    expect(standingAtEnd({...built, steps: [{do: 'send', path: ['a', 'b', 'c']}]})).toEqual(['a', 'a>b', 'b', 'b>c', 'c']);
    // A message between two boxes with no arrow between them brings the boxes, and no arrow.
    expect(standingAtEnd({...built, steps: [{do: 'send', path: ['a', 'c']}]})).toEqual(['a', 'c']);
    expect(standingAtEnd({...built, kept: ['a', 'a>b', 'b'], steps: [{do: 'hide', ids: ['a>b']}, {do: 'show', ids: ['g']}]})).toEqual(['a', 'b', 'g']);
    // What is hidden and then named again is back.
    expect(standingAtEnd({...built, steps: [{do: 'show', ids: ['a']}, {do: 'hide', ids: ['a']}, {do: 'highlight', ids: ['a']}]})).toEqual(['a']);
    expect(standingAtEnd({...built, steps: [{do: 'show', ids: ['a']}, {do: 'dim', ids: ['b']}, {do: 'clear'}]})).toEqual(['a']);
  });

  it('calls two diagrams the same picture when they have the same boxes in the same places and the same groups', () => {
    const a = {rows: [['x'], ['y', 'z']], groups: [{id: 'g', members: ['y', 'z']}]};
    expect(sameBoxes(a, {...a})).toBe(true);
    expect(sameBoxes(a, {...a, layout: 'rows'})).toBe(true);
    expect(sameBoxes(a, {...a, layout: 'columns'})).toBe(false);
    expect(sameBoxes(a, {...a, rows: [['x'], ['z', 'y']]})).toBe(false);
    expect(sameBoxes(a, {rows: a.rows})).toBe(false);
    expect(sameBoxes({rows: a.rows}, {rows: a.rows, groups: []})).toBe(true);
  });

  it('leaves on a panel of code the lines written in and the lines the band was last pulled over', () => {
    expect(writtenAtEnd({steps: []})).toEqual({lines: [], mark: []});
    expect(
      writtenAtEnd({
        steps: [{do: 'show', lines: [3, 1]}, {do: 'mark', lines: [3]}, {do: 'note'}, {do: 'show', lines: [2, 3]}, {do: 'mark', lines: [2, 1]}],
      }),
    ).toEqual({lines: [1, 2, 3], mark: [1, 2]});
    expect(writtenAtEnd({kept: {lines: [1, 2], mark: [2]}, steps: [{do: 'show', lines: [5]}]})).toEqual({lines: [1, 2, 5], mark: [2]});
    // A mark with no lines takes the band off.
    expect(writtenAtEnd({kept: {lines: [1], mark: [1]}, steps: [{do: 'mark', lines: []}]})).toEqual({lines: [1], mark: []});
  });
});

describe('what validate holds the new pictures to', () => {
  it("passes the fixture as a 3-minute Short without a warning, at the rate of its language and at the pace of the channel's voice", () => {
    // Each voice is budgeted at its own pace since 20 December 2026: the fixture, lengthened then for the owner's 2:45 to
    // 3:00, fits a voice of about the language's rate, as the owner's (0.98) is.
    for (const pace of [1, 0.98]) {
      const result = validateStoryboard(read(FIXTURE), {format: 'short3', pace: () => pace});
      expect(result.issues, `pace ${pace}`).toEqual([]);
      expect(result.ok).toBe(true);
    }
    // As a 59-second storyboard it is refused outright.
    expect(validateStoryboard(read(FIXTURE)).ok).toBe(false);
  });

  it('warns when the post text of a 3-minute Short names the 59-second series', () => {
    for (const [field, text, said] of [
      ['title', 'Load balancing in 59 seconds', '59 seconds'],
      ['description', 'System design, 59s at a time.', '59s'],
      ['tags', ['59-second shorts'], '59-second'],
    ] as const) {
      const board = read(FIXTURE) as {youtube: {en: Record<string, unknown>}};
      board.youtube.en[field] = text;
      const issues = validateStoryboard(board, {format: 'short3'}).issues.filter((issue) => issue.path.startsWith('youtube.en'));
      expect(issues, field).toEqual([{level: 'warning', path: `youtube.en.${field}`, message: `"${said}" names the 59-second series, and this is a 3-minute Short: say how long this video is, or leave the length out.`}]);
    }
    // A number that only has 59 in it is nothing of the kind.
    const board = read(FIXTURE) as {youtube: {en: {description: string}}};
    board.youtube.en.description = 'It took 159 seconds and 590 servers.';
    expect(validateStoryboard(board, {format: 'short3'}).issues.filter((issue) => issue.path.startsWith('youtube.en'))).toEqual([]);
  });

  it('wants one card for each part, in the order of the parts, on the agenda and on the recap', () => {
    const board = fixture();
    for (const [id, what] of [
      ['agenda', 'agenda'],
      ['recap', 'recap'],
    ] as const) {
      const {index} = sceneOf(board, id);
      const swapped = changed((copy) => {
        const cards = (copy.scenes[index]!.visual as AgendaVisual).cards;
        [cards[0], cards[1]] = [cards[1]!, cards[0]!];
      });
      expect(at(checkStoryboard(swapped), `scenes[${index}].visual.cards`)).toEqual([`error: the ${what} has one card for each part, in the order of "parts" (one, share, health), and these are for share, one, health`]);
      const short = changed((copy) => {
        (copy.scenes[index]!.visual as AgendaVisual).cards.pop();
      });
      expect(at(checkStoryboard(short), `scenes[${index}].visual.cards`)).toEqual([`error: the ${what} has one card for each part, in the order of "parts" (one, share, health), and these are for one, share`]);
      const unknown = changed((copy) => {
        (copy.scenes[index]!.visual as AgendaVisual).cards[2]!.part = 'nowhere';
      });
      expect(at(checkStoryboard(unknown), `scenes[${index}].visual.cards`)).toHaveLength(1);
    }
  });

  it('keeps a tag to one to three plain words, and refuses a cue for a tag that is not there', () => {
    const {index} = sceneOf(fixture(), 'agenda');
    const tagged = (tag: string): string[] =>
      at(
        checkStoryboard(
          changed((board) => {
            agendaOf(board).cards[0]!.tag = tag;
          }),
        ),
        `scenes[${index}].visual.cards[0].tag`,
      );
    expect(tagged('under heavy load')).toEqual([]);
    expect(tagged('one')).toEqual([]);
    expect(tagged('under a heavy load')).toEqual(['error: "under a heavy load" has 4 words: a tag is one to 3 words. The title of the part says what it is; the tag only adds to it.']);
    expect(tagged('load \u2192 crash')).toEqual([expect.stringMatching(/^error: "load \u2192 crash" contains "\u2192", which the video's fonts cannot draw/)]);
    const cueOnly = changed((board) => {
      delete agendaOf(board).cards[2]!.tag;
    });
    expect(at(checkStoryboard(cueOnly), `scenes[${index}].visual.cards[2].tagAt`)).toEqual(['error: this card has no "tag" to write on that cue: give it one, or take "tagAt" out']);
  });

  it('checks that what to remember on a recap card can be drawn', () => {
    const {index} = sceneOf(fixture(), 'recap');
    const bad = changed((board) => {
      recapOf(board).cards[1]!.takeaway = 'Spread \u2192 copies';
    });
    expect(at(checkStoryboard(bad), `scenes[${index}].visual.cards[1].takeaway`)).toEqual([expect.stringMatching(/^error: "Spread \u2192 copies" contains "\u2192"/)]);
  });

  it('holds a panel of code to lines its listing has, each named once in a step, and says which lines are never written in', () => {
    const {index} = sceneOf(fixture(), 'share-config');
    const path = `scenes[${index}].visual`;
    const withSteps = (steps: CodeVisual['steps']): Issue[] =>
      checkStoryboard(
        changed((board) => {
          const visual = codeOf(board);
          visual.lines = visual.lines.slice(0, 3);
          visual.steps = steps;
          board.scenes[index]!.narration.en = '{a}One, {b}two and {c}three: that is the listing of this scene, read out line by line for you.';
        }),
      );
    expect(at(withSteps([{at: 'a', do: 'show', lines: [1, 2, 3]}]), `${path}.steps`)).toEqual([]);
    expect(at(withSteps([{at: 'a', do: 'show', lines: [1, 4]}]), `${path}.steps[0]`)).toEqual(['error: line 4 is not in this listing, which has 3 lines: lines are counted from 1']);
    expect(at(withSteps([{at: 'a', do: 'mark', lines: [8]}]), `${path}.steps[0]`)).toEqual(['error: line 8 is not in this listing, which has 3 lines: lines are counted from 1']);
    expect(at(withSteps([{at: 'a', do: 'show', lines: [2, 2, 3]}]), `${path}.steps[0]`)).toEqual(['error: line 2 is named more than once']);
    // A line no step writes in is never seen; a blank line has nothing to write.
    expect(at(withSteps([{at: 'a', do: 'show', lines: [1]}, {at: 'b', do: 'mark', lines: [2]}]), `${path}.steps`)).toEqual(['warning: lines 2, 3 are never written in: a line appears when a "show" step names it']);
    expect(at(withSteps([{at: 'a', do: 'show', lines: [1, 3]}]), `${path}.steps`)).toEqual(['warning: line 2 is never written in: a line appears when a "show" step names it']);
    const blank = checkStoryboard(
      changed((board) => {
        const visual = codeOf(board);
        visual.lines = ['a = 1', '', 'b = 2'];
        visual.steps = [{at: '@start', do: 'show', lines: [1, 3]}];
      }),
    );
    expect(at(blank, `${path}.steps`)).toEqual([]);
  });

  it('checks that the title, the lines and the notes of a panel of code can be drawn', () => {
    const {index} = sceneOf(fixture(), 'share-config');
    const bad = checkStoryboard(
      changed((board) => {
        const visual = codeOf(board);
        visual.title = 'nginx \u2192 conf';
        visual.lines[1] = '  server \u00e4pp1:8080; \u2713';
        visual.steps![13] = {at: 'rr', do: 'note', text: 'Round robin \u21bb'};
      }),
    );
    expect(at(bad, `scenes[${index}].visual.title`)).toEqual([expect.stringMatching(/^error: "nginx \u2192 conf" contains "\u2192"/)]);
    expect(at(bad, `scenes[${index}].visual.lines[1]`)).toEqual([expect.stringMatching(/contains "\u2713", which the video's fonts cannot draw/)]);
    expect(at(bad, `scenes[${index}].visual.steps[13].text`)).toEqual([expect.stringMatching(/contains "\u21bb"/)]);
    // Everything code is written with on a keyboard can be drawn.
    const ascii = checkStoryboard(
      changed((board) => {
        codeOf(board).lines[1] = '  a[0] = `${b}` | c & ~d ^ e\\n; #@!';
      }),
    );
    expect(at(ascii, `scenes[${index}].visual.lines[1]`)).toEqual([]);
  });

  it('wants a count to run up on a box the diagram has, with a unit that can be drawn', () => {
    const {index} = sceneOf(fixture(), 'one-breaks');
    const counted = (step: object): string[] =>
      at(
        checkStoryboard(
          changed((board) => {
            diagramOf(board, 'one-breaks').steps![1] = {at: 'viral', do: 'count', id: 'app', to: 10000, ...step} as never;
          }),
        ),
        `scenes[${index}].visual.steps[1]`,
      );
    expect(counted({})).toEqual([]);
    expect(counted({from: 9999})).toEqual([]);
    expect(counted({from: 10000})).toEqual(['error: a count runs up: "to" (10000) has to be more than "from" (10000)']);
    expect(counted({from: 20000})).toEqual(['error: a count runs up: "to" (10000) has to be more than "from" (20000)']);
    expect(counted({to: 0})).toEqual(['error: a count runs up: "to" (0) has to be more than where it starts, 0']);
    expect(counted({id: 'nobody'})).toEqual([expect.stringMatching(/^error: .*"nobody"/)]);
    const arrow = checkStoryboard(
      changed((board) => {
        diagramOf(board, 'one-breaks').steps![1] = {at: 'viral', do: 'count', id: 'app', to: 10, unit: '\u2191'};
      }),
    );
    expect(at(arrow, `scenes[${index}].visual.steps[1].unit`)).toEqual([expect.stringMatching(/^error: "\u2191" contains "\u2191"/)]);
  });
});
