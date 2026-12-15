/**
 * What the boxes of a diagram are doing (`activity`, which the "sketch" design draws a person or a machine acting
 * out), worked out by the diagram's state from its messages (src/video/scenes/diagram/state.ts) and carried across
 * the edges of its scenes (src/video/scenes/acting.ts):
 *
 *  - a box acts on what the messages do: it cheers only at a tick, frets when a message of its own is lost or turned
 *    away, is busy between getting a message and sending one on, and waits for an answer unless its message asks for
 *    none (`wait: false`), in the scene and over the whole video alike;
 *  - a picture carried into the next scene is drawn by both scenes while they dissolve, and both work out the same
 *    thing for every box on every frame of it, on the video's twos: what a box started in one scene (a cheer, a word,
 *    a look up) goes on in the other, and no face is drawn twice;
 *  - video 2's You, who says "yes" and gets the answer in the chat, is not drawn back into the picture still holding
 *    an hourglass, and a 59-second Short is handed no waits at all.
 */
import fs from 'node:fs';
import {beforeAll, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, waitsOf, type AnyResolvedScene, type ResolvedDiagram} from '../../src/core/resolve';
import {storyboardSchema, storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {sceneActing, type SceneActing} from '../../src/video/scenes/acting';
import {hopLengths, layoutDiagram} from '../../src/video/scenes/diagram/layout';
import {ACTING, computeDiagramState, type DiagramState, type NodeActivity} from '../../src/video/scenes/diagram/state';
import {playScene} from '../../src/video/scenes/play';
import {sceneRuns} from '../../src/video/scenes/runs';
import {CARRY_FRAMES} from '../../src/video/scenes/transition';
import {STAGE, applyTemplate, theme} from '../../src/video/theme';

beforeAll(() => applyTemplate('sketch', 'short3'));

/** A small picture: a person, a server and a database in a row with the arrows between them, and these steps. */
const diagram = (steps: ReadonlyArray<Record<string, unknown>>): ResolvedDiagram =>
  ({
    type: 'diagram',
    rows: [['you', 'srv', 'db']],
    nodes: [
      {id: 'you', kind: 'user', label: 'You'},
      {id: 'srv', kind: 'server', label: 'Server'},
      {id: 'db', kind: 'database', label: 'Orders'},
    ],
    edges: [
      {from: 'you', to: 'srv'},
      {from: 'srv', to: 'db'},
    ],
    steps,
  }) as unknown as ResolvedDiagram;

/** What one box of a diagram is doing on each of its first `frames` frames. */
const doing = (visual: ResolvedDiagram, id: string, frames = 360, origin = 0): NodeActivity[] =>
  Array.from({length: frames}, (_, frame) => computeDiagramState(visual, frame, {tempo: theme.tempo, origin}).nodes.find((node) => node.id === id)!.activity);
const most = (list: readonly NodeActivity[], key: keyof Omit<NodeActivity, 'toward'>): number => Math.max(...list.map((a) => a[key]));

describe('a box in a diagram', () => {
  it('cheers only at a tick: an answer without one ends its wait, and it looks up at it', () => {
    const asked = (outcome?: 'ok') => diagram([{do: 'send', path: ['you', 'srv'], frame: 20}, {do: 'send', path: ['srv', 'you'], frame: 140, ...(outcome ? {outcome} : {})}]);
    const plain = doing(asked(), 'you');
    expect(most(plain, 'waiting')).toBe(1);
    expect(most(plain, 'receiving')).toBe(1);
    expect(most(plain, 'happy')).toBe(0);
    expect(plain[plain.length - 1]!.waiting).toBe(0);
    const ticked = doing(asked('ok'), 'you');
    expect(most(ticked, 'happy')).toBe(1);
    // The joy rises, holds and falls as it is timed.
    expect(ticked.filter((a) => a.happy === 1).length).toBeGreaterThanOrEqual(ACTING.joy.hold);
  });

  it('frets when a message of its own is turned away or lost on its way, and not when it gets through', () => {
    expect(most(doing(diagram([{do: 'send', path: ['you', 'srv'], frame: 20, outcome: 'fail'}]), 'you'), 'worried')).toBe(1);
    expect(most(doing(diagram([{do: 'fail', ids: ['db'], frame: 0}, {do: 'send', path: ['you', 'srv', 'db'], frame: 20}]), 'you'), 'worried')).toBe(1);
    expect(most(doing(diagram([{do: 'send', path: ['you', 'srv', 'db'], frame: 20}]), 'you'), 'worried')).toBe(0);
  });

  it('is busy from getting a message until it sends one on, and only then', () => {
    const relay = diagram([{do: 'send', path: ['you', 'srv'], frame: 20}, {do: 'send', path: ['srv', 'db'], frame: 110}]);
    const server = doing(relay, 'srv');
    const busy = server.flatMap((a, frame) => (a.busy > 0 ? [frame] : []));
    expect(busy.length).toBeGreaterThan(40);
    expect(Math.max(...busy)).toBeLessThan(110);
    expect(Math.min(...busy)).toBeGreaterThan(20);
    // The database it sends to gets the message and passes nothing on: it is never busy.
    expect(most(doing(relay, 'db'), 'busy')).toBe(0);
    // It turns to whoever it is dealing with: to You as the message comes in, to the database as it sends it on.
    const peak = (key: 'receiving' | 'sending'): number => server.findIndex((a) => a[key] === 1);
    expect(server[peak('receiving')]!.toward).toBe('you');
    expect(server[peak('sending')]!.toward).toBe('db');
  });

  it('waits for an answer to what it asked, but not after a message that asks for none (`wait: false`)', () => {
    const steps = (wait?: false) => [{do: 'send', path: ['srv', 'you'], frame: 10}, {do: 'send', path: ['you', 'srv'], frame: 60, ...(wait === false ? {wait} : {})}, {do: 'send', path: ['srv', 'you'], frame: 300}];
    const asked = doing(diagram(steps()), 'you');
    expect(Math.max(...asked.slice(100, 300).map((a) => a.waiting))).toBe(1);
    const replied = doing(diagram(steps(false)), 'you');
    expect(Math.max(...replied.map((a) => a.waiting))).toBe(0);
    // Over a whole video too: the next scene starts with it waiting only when its message asked for an answer.
    const video = (wait?: false): AnyResolvedScene[] => [
      {id: 'one', from: 0, durationInFrames: 200, speechStart: 0, speechEnd: 0, visual: diagram(steps(wait).slice(0, 2))},
      {id: 'two', from: 200, durationInFrames: 200, speechStart: 0, speechEnd: 0, visual: diagram([{do: 'send', path: ['srv', 'you'], frame: 40}])},
    ];
    expect(waitsOf(video())[1]!.start).toContain('you');
    expect(waitsOf(video(false))[1]!.start).not.toContain('you');
  });

  it('acts on the twos of the video, wherever its scene starts', () => {
    const visual = diagram([{do: 'send', path: ['you', 'srv'], frame: 21}, {do: 'send', path: ['srv', 'you'], frame: 77, outcome: 'ok'}]);
    for (const origin of [0, 1, 7, 150]) {
      const acts = doing(visual, 'you', 200, origin);
      for (let frame = 0; frame + 1 < acts.length; frame++) {
        if ((frame + origin) % 2 === 0) expect(acts[frame + 1], `origin ${origin}, frame ${frame}`).toEqual(acts[frame]);
      }
    }
  });
});

/** A video's scenes, as `ShortBoard` plays them: started early when carried, with the acting each is handed. */
function played(scenes: readonly AnyResolvedScene[]): {runs: ReturnType<typeof sceneRuns>; acting: SceneActing[]; state: (index: number, frame: number) => DiagramState; early: (index: number) => number} {
  const runs = sceneRuns(
    scenes.map((scene) => scene.visual),
    STAGE,
  );
  const acting = sceneActing(scenes, runs, STAGE, theme.tempo);
  const last = scenes.length - 1;
  const plays = scenes.map((scene, index) => playScene(scene.visual, scene.durationInFrames, {isFirst: index === 0, isLast: index === last, carried: runs[index]!.carried}));
  const lengths = new Map<number, ReturnType<typeof hopLengths>>();
  const state = (index: number, frame: number): DiagramState => {
    const play = plays[index]!;
    const visual = play.visual as ResolvedDiagram;
    if (!lengths.has(index)) lengths.set(index, hopLengths(visual, layoutDiagram(visual, STAGE)));
    // As DiagramScene works it out.
    return computeDiagramState(visual, frame, {entranceLead: play.entranceLead, ...(play.sceneFrames !== undefined ? {sceneFrames: play.sceneFrames} : {}), tempo: theme.tempo, hopLength: lengths.get(index)!, origin: acting[index]!.origin, around: acting[index]!.around});
  };
  return {runs, acting, state, early: (index) => plays[index]!.early};
}

describe('a picture carried from one scene into the next', () => {
  it('goes on with what a box was doing: a cheer that starts as its scene ends goes on, whole, in the next', () => {
    // A tick reaches You 30-odd frames before the scene ends: the cheer outlasts it.
    const scenes: AnyResolvedScene[] = [
      {id: 'answer', from: 0, durationInFrames: 200, speechStart: 0, speechEnd: 0, visual: diagram([{do: 'send', path: ['srv', 'you'], frame: 150, outcome: 'ok'}])},
      {id: 'why', from: 200, durationInFrames: 200, speechStart: 0, speechEnd: 0, visual: diagram([])},
    ];
    const {runs, acting, state, early} = played(scenes);
    expect(runs[1]!.carried).toBe(true);
    expect(acting[1]!.origin).toBe(200 - early(1));
    // Each frame of the video as the scene that draws it works it out: "answer" up to its end, "why" after it.
    const happy = (at: number): number => {
      const index = at < 200 ? 0 : 1;
      return state(index, at - scenes[index]!.from + early(index)).nodes.find((node) => node.id === 'you')!.activity.happy;
    };
    const cheering = Array.from({length: 160}, (_, k) => 150 + k).filter((at) => happy(at) === 1);
    expect(cheering.length).toBeGreaterThanOrEqual(ACTING.joy.hold);
    expect(Math.max(...cheering)).toBeGreaterThan(200 + CARRY_FRAMES);
    // And it is over before long in the scene that carried it on.
    expect(happy(330)).toBe(0);
  });

  const STORIES = ['content/shorts3/what-is-mcp.json', 'content/shorts3/mcp-host-client-server.json', 'content/shorts3/mcp-tool-call-flow.json', 'tests/fixtures/shorts3/every-picture.json', 'tests/fixtures/shorts3/load-balancing.json'];
  it.each(STORIES)('is acted alike by both scenes on every frame they dissolve: %s', (file) => {
    const story = storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    const props = resolveStoryboard(story, estimateTiming(story, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
    const {runs, state, early} = played(props.scenes);
    let checked = 0;
    for (let index = 0; index + 1 < props.scenes.length; index++) {
      if (!runs[index]!.continues || props.scenes[index]!.visual.type !== 'diagram') continue;
      const [leaving, coming] = [props.scenes[index]!, props.scenes[index + 1]!];
      for (let k = 0; k < CARRY_FRAMES; k++) {
        // The scene that leaves is drawn this far past its end while the next one is drawn from its first frame.
        const before = state(index, leaving.durationInFrames + early(index) + k);
        const after = state(index + 1, early(index + 1) + k);
        for (const node of after.nodes) {
          const other = before.nodes.find((each) => each.id === node.id);
          if (!other || node.appear < 0.01 || other.appear < 0.01) continue;
          expect(node.activity, `${leaving.id} into ${coming.id}: ${node.id} on frame ${k} of the dissolve`).toEqual(other.activity);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('waiting over a whole video', () => {
  const resolve = (file: string) => {
    const story = storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    return resolveStoryboard(story, estimateTiming(story, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
  };

  it("does not draw video 2's You back into the picture still waiting: its \"yes\" asks for nothing, and the answer goes to the chat", () => {
    const props = resolve('content/shorts3/mcp-host-client-server.json');
    const scene = (id: string) => props.scenes.find((each) => each.id === id)!;
    const call = scene('call').visual;
    expect(call.type === 'diagram' && call.steps.some((step) => step.do === 'send' && step.label === 'yes' && step.wait === false)).toBe(true);
    for (const id of ['wall', 'hostile', 'trick']) {
      const visual = scene(id).visual;
      expect(visual.type === 'diagram' && (visual.waiting?.start ?? []).includes('you'), id).toBe(false);
    }
    // In "trick", where it is drawn in again, it waits on no frame: it answers "no", and nothing reaches it after.
    const {state, early} = played(props.scenes);
    const index = props.scenes.findIndex((each) => each.id === 'trick');
    const frames = Array.from({length: props.scenes[index]!.durationInFrames}, (_, k) => k + early(index));
    expect(Math.max(...frames.map((frame) => state(index, frame).nodes.find((node) => node.id === 'you')!.activity.waiting))).toBe(0);
  });

  it("still has video 1's customer wait from the shop to the answer, and You wait after its \"yes\" for the answer it gets", () => {
    const props = resolve('content/shorts3/what-is-mcp.json');
    const starts = (id: string): string[] => {
      const visual = props.scenes.find((each) => each.id === id)!.visual;
      return visual.type === 'diagram' ? (visual.waiting?.start ?? []) : [];
    };
    for (const id of ['wall', 'rehook', 'request', 'consent', 'answer']) expect(starts(id), id).toContain('customer');
    expect(starts('answer')).toContain('you');
    expect(starts('why')).not.toContain('customer');
  });

  it('hands no wait to any 59-second Short: only a 3-minute storyboard has its waits carried from scene to scene', () => {
    let checked = 0;
    for (const file of fs.readdirSync('content/storyboards').filter((name) => name.endsWith('.json'))) {
      const story = storyboardSchema.parse(JSON.parse(fs.readFileSync(`content/storyboards/${file}`, 'utf8')));
      const props = resolveStoryboard(story, estimateTiming(story, 'en'), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
      for (const scene of props.scenes) expect(Object.keys(scene.visual), `${file} ${scene.id}`).not.toContain('waiting');
      checked++;
    }
    expect(checked).toBeGreaterThan(30);
  });
});
