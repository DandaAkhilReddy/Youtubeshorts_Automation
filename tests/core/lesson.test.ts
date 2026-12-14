/**
 * How a lesson is planned (src/core/lesson.ts): which scenes each chapter keeps, how a Short's timeline is cut to
 * them and closed up, where every chapter and card goes, to the frame and the sample, and what the props, the
 * caption track and the chapter list make of it. Pure: estimated takes of the committed 3-minute storyboard and the
 * version 2 fixture.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {FPS, SAMPLE_RATE} from '../../src/core/constants';
import {FORMATS, videoLength} from '../../src/core/format';
import {CARD_FRAMES, CHAPTER_TAIL_S, LessonTooLongError, chapterMarks, chapterSplices, chapterStamp, cutChapter, keepsScene, lessonCues, lessonPlacements, lessonProps, planLesson, type ChapterSource} from '../../src/core/lesson';
import {resolveStoryboard} from '../../src/core/resolve';
import {sectionsOf} from '../../src/core/sections';
import {SCENE_ROLES, storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTake} from '../../src/core/timing';

const read = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
const MCP = read('content/shorts3/what-is-mcp.json');
const BALANCING = read('tests/fixtures/shorts3/load-balancing.json');
const source = (storyboard: StoryboardV2, pace = 0.9): ChapterSource => ({storyboard, ...estimateTake(storyboard, 'en', pace)});
const brand = {...DEFAULT_BRAND, template: 'sketch' as const, watermark: 'Dr.AgentChains', footer: 'AkhilReddyDanda'};
const ids = (storyboard: StoryboardV2, roles: readonly string[]): string[] => storyboard.scenes.filter((scene) => roles.includes(scene.role)).map((scene) => scene.id);

describe('what a chapter keeps of its Short', () => {
  it('keeps the subscribe line in the first chapter only, and the next line and the outro in the last only', () => {
    for (const role of SCENE_ROLES) {
      const kept = [0, 1, 2].map((chapter) => keepsScene(role, chapter, 3));
      if (role === 'subscribe') expect(kept, role).toEqual([true, false, false]);
      else if (role === 'next' || role === 'outro') expect(kept, role).toEqual([false, false, true]);
      else expect(kept, role).toEqual([true, true, true]);
    }
    // A lesson of one chapter is that Short whole.
    for (const role of SCENE_ROLES) expect(keepsScene(role, 0, 1), role).toBe(true);
  });
});

describe('a lesson of Shorts made on the template of 14 December', () => {
  /** Video 1 remade: no agenda, and a why scene right before the recap. */
  const REMADE = read('tests/fixtures/shorts3/the-template.json');
  const why = REMADE.scenes.find((scene) => scene.role === 'why')!.id;

  it('keeps the why scene in every chapter, as it keeps a teach scene, and is made of Shorts without an agenda', () => {
    expect(REMADE.scenes.some((scene) => scene.role === 'agenda')).toBe(false);
    for (const chapter of [0, 1, 2]) expect(keepsScene('why', chapter, 3), `chapter ${chapter}`).toBe(true);
    const sources = [source(REMADE), source(BALANCING), source({...REMADE, topicId: 'what-is-mcp-again'})];
    const plan = planLesson(sources);
    expect(plan.chapters[0]!.kept).toContain(why);
    expect(plan.chapters[2]!.kept).toContain(why);
    // Left out, as in every lesson: the subscribe line after the first chapter, the next line and the outro before the last.
    expect(plan.chapters[0]!.dropped).toEqual(ids(REMADE, ['next', 'outro']));
    expect(plan.chapters[2]!.dropped).toEqual(ids(REMADE, ['subscribe']));
    // Drawn as its Short draws it: the last part is taught until the why scene, which asks the hook back.
    const props = lessonProps(plan, sources, {lessonId: 'remade', title: 'MCP, remade', brand});
    for (const index of [0, 2]) {
      const video = props.chapters[index]!.video;
      const sections = sectionsOf(video.scenes, video.parts);
      expect(sections.map((section) => section.title)).toEqual(['Out of reach', 'One plug for every app', 'Follow order 42']);
      expect(sections.at(-1)!.to).toBe(video.scenes.find((scene) => scene.id === why)!.from);
    }
  });
});

describe('cutting a Short to a chapter', () => {
  const {timing, plan} = estimateTake(MCP, 'en', 0.9);
  const keeps = MCP.scenes.map((scene) => scene.role !== 'subscribe');
  const cut = cutChapter(timing, plan, keeps);
  const ask = MCP.scenes.findIndex((scene) => scene.role === 'subscribe');
  const span = plan.placements[ask + 1]!.timelineStart - plan.placements[ask]!.timelineStart;

  it('leaves out the stretch of the take a scene had, and moves what follows up by exactly that', () => {
    expect(cut.timing.scenes).toHaveLength(MCP.scenes.length - 1);
    expect(cut.placements).toHaveLength(MCP.scenes.length - 1);
    // Before the scene left out, nothing moves; after it, everything moves up by its stretch, words and cues alike.
    timing.scenes.forEach((scene, index) => {
      if (index === ask) return;
      const into = index < ask ? index : index - 1;
      const moved = index < ask ? 0 : span;
      const kept = cut.timing.scenes[into]!;
      expect(kept.start).toBeCloseTo(scene.start - moved, 9);
      expect(kept.end).toBeCloseTo(scene.end - moved, 9);
      for (const [cue, seconds] of Object.entries(scene.cueTimes)) expect(kept.cueTimes[cue], cue).toBeCloseTo(seconds - moved, 9);
      kept.words.forEach((word, w) => expect(word.start).toBeCloseTo(scene.words[w]!.start - moved, 9));
      const placement = cut.placements[into]!;
      expect(placement.sourceStart).toBe(plan.placements[index]!.sourceStart);
      expect(placement.sourceEnd).toBe(plan.placements[index]!.sourceEnd);
      expect(placement.timelineStart).toBeCloseTo(plan.placements[index]!.timelineStart - moved, 9);
    });
    // The stretches close up: each starts where the one before it ends, as in the Short.
    for (let i = 1; i < cut.placements.length; i++) {
      const before = cut.placements[i - 1]!;
      expect(cut.placements[i]!.timelineStart).toBeCloseTo(before.timelineStart + before.sourceEnd - before.sourceStart, 9);
    }
    // Every word of a kept scene is said inside the stretch of take it was cut with: no cut falls inside a word.
    cut.timing.scenes.forEach((scene, index) => {
      const placement = cut.placements[index]!;
      const from = placement.timelineStart;
      const to = from + placement.sourceEnd - placement.sourceStart;
      for (const word of scene.words) {
        expect(word.start).toBeGreaterThanOrEqual(from - 1e-9);
        expect(word.end).toBeLessThanOrEqual(to + 1e-9);
      }
    });
  });

  it('refuses a cut that does not fit the timing, or keeps nothing', () => {
    expect(() => cutChapter(timing, plan, keeps.slice(1))).toThrow(/one placement and one choice for each/);
    expect(() => cutChapter(timing, plan, keeps.map(() => false))).toThrow(/at least one scene/);
  });
});

describe('planning a lesson', () => {
  const sources = [source(MCP), source(BALANCING), source(MCP, 0.95)];
  const plan = planLesson(sources);
  const [first, middle, last] = plan.chapters as [(typeof plan.chapters)[0], (typeof plan.chapters)[0], (typeof plan.chapters)[0]];

  it('keeps and leaves out the scenes each chapter should', () => {
    expect(first.dropped).toEqual(ids(MCP, ['next', 'outro']));
    expect(first.kept).toEqual(MCP.scenes.filter((scene) => scene.role !== 'next' && scene.role !== 'outro').map((scene) => scene.id));
    expect(middle.dropped).toEqual(ids(BALANCING, ['subscribe', 'next', 'outro']));
    expect(last.dropped).toEqual(ids(MCP, ['subscribe']));
    expect(last.kept.slice(-2)).toEqual(ids(MCP, ['next', 'outro']));
    expect(plan.chapters.map((chapter) => [chapter.number, chapter.topicId, chapter.title])).toEqual([
      [1, 'what-is-mcp', 'What Is MCP?'],
      [2, 'load-balancing', 'Load Balancing'],
      [3, 'what-is-mcp', 'What Is MCP?'],
    ]);
  });

  it('puts a card of two seconds before every chapter but the first, and every card on a whole second', () => {
    expect(first.card).toBeNull();
    expect(first.from).toBe(0);
    for (const [before, chapter] of [[first, middle], [middle, last]] as const) {
      expect(chapter.card).toEqual({from: before.from + before.durationInFrames, durationInFrames: CARD_FRAMES});
      expect(chapter.from).toBe(chapter.card!.from + CARD_FRAMES);
      expect(chapter.card!.from % FPS).toBe(0);
    }
    expect(CARD_FRAMES).toBe(60);
  });

  it('ends a chapter a breath after its last word on the next whole second before a card, and the last a Short\'s tail after its close', () => {
    expect(CHAPTER_TAIL_S).toBe(0.8);
    for (const chapter of plan.chapters) {
      const lastWord = chapter.timing.scenes.at(-1)!.end;
      if (chapter === last) {
        // The last ends as its Short does: the tail of a fitted video, on the next frame.
        const natural = videoLength(FORMATS.lesson, lastWord).frames;
        expect(natural).toBe(Math.ceil((lastWord + 1.5) * FPS - 1e-6));
        expect(chapter.durationInFrames).toBe(natural);
        continue;
      }
      // Before a card, the card is the pause: a breath after the last word, then the first whole second.
      const breath = Math.ceil((lastWord + CHAPTER_TAIL_S) * FPS - 1e-6);
      expect(chapter.durationInFrames % FPS).toBe(0);
      expect(chapter.durationInFrames - breath).toBeGreaterThanOrEqual(0);
      expect(chapter.durationInFrames - breath).toBeLessThan(FPS);
      // So its last picture stands still for less than two seconds after the voice, its wipe included.
      expect(chapter.durationInFrames / FPS - lastWord).toBeLessThan(CHAPTER_TAIL_S + 1);
      expect(chapter.durationInFrames / FPS - lastWord).toBeGreaterThanOrEqual(CHAPTER_TAIL_S - 1e-9);
    }
  });

  it('is as long as its chapters and cards, a whole number of frames, sample-exact', () => {
    const sum = plan.chapters.reduce((total, chapter) => total + (chapter.card?.durationInFrames ?? 0) + chapter.durationInFrames, 0);
    expect(plan.length.frames).toBe(sum);
    expect(plan.length.frames).toBe(last.from + last.durationInFrames);
    expect(plan.length.samples).toBe(plan.length.frames * 1600);
    expect(plan.length.seconds).toBe(plan.length.frames / FPS);
    // The last chapter ends as a fitted video does: the lesson's length is `videoLength` of its last word.
    expect(plan.length).toEqual(videoLength(FORMATS.lesson, last.from / FPS + last.timing.scenes.at(-1)!.end));
    // Every chapter's voice starts on a sample of its own first frame.
    for (const chapter of plan.chapters) expect(lessonPlacements(chapter)[0]!.timelineStart * SAMPLE_RATE).toBeCloseTo(chapter.from * 1600 + 0.3 * SAMPLE_RATE, 6);
  });

  it('keeps each chapter\'s voice inside the chapter: nothing of it is laid into the card after it', () => {
    for (const chapter of plan.chapters) {
      const end = (chapter.from + chapter.durationInFrames) / FPS;
      for (const placement of lessonPlacements(chapter)) expect(placement.timelineStart + placement.sourceEnd - placement.sourceStart).toBeLessThanOrEqual(end + 1e-9);
    }
    // A pause after the last scene longer than the chapter's tail is cut where the chapter ends.
    const long = source(MCP);
    const recap = MCP.scenes.findIndex((scene) => scene.role === 'recap');
    long.plan = {placements: long.plan.placements.map((placement, index) => (index === recap ? {...placement, sourceEnd: placement.sourceEnd + 5} : placement))};
    const [chapter] = planLesson([long, source(BALANCING)]).chapters;
    const lastPiece = chapter!.placements.at(-1)!;
    expect(lastPiece.timelineStart + lastPiece.sourceEnd - lastPiece.sourceStart).toBeCloseTo(chapter!.durationInFrames / FPS, 9);
  });

  it('lists where each chapter starts on whole seconds, each at least ten seconds long', () => {
    const marks = chapterMarks(plan);
    expect(marks.map((mark) => mark.title)).toEqual(['What Is MCP?', 'Load Balancing', 'What Is MCP?']);
    expect(marks[0]!.seconds).toBe(0);
    expect(marks[1]!.seconds).toBe(middle.card!.from / FPS);
    expect(marks[2]!.seconds).toBe(last.card!.from / FPS);
    for (let i = 1; i < marks.length; i++) expect(marks[i]!.seconds - marks[i - 1]!.seconds).toBeGreaterThanOrEqual(10);
    expect(['0:00', '2:47', '10:05', '1:02:05'].map((stamp, i) => chapterStamp([0, 167, 605, 3725][i]!))).toEqual(['0:00', '2:47', '10:05', '1:02:05']);
  });

  it('makes a lesson of one Short that Short whole: no card, every scene, its own timing and its own length', () => {
    const one = source(MCP);
    const alone = planLesson([one]);
    expect(alone.chapters).toHaveLength(1);
    const chapter = alone.chapters[0]!;
    expect(chapter).toMatchObject({number: 1, card: null, from: 0, dropped: [], kept: MCP.scenes.map((scene) => scene.id)});
    // Nothing is cut or moved: its words and its stretches of take are where its Short has them.
    expect(chapter.timing).toEqual(one.timing);
    expect(chapter.placements).toEqual(one.plan.placements);
    // It ends as its Short does, a tail after its last word on the next frame, not on a whole second.
    const lastWord = one.timing.scenes.at(-1)!.end;
    expect(alone.length).toEqual(videoLength(FORMATS.lesson, lastWord));
    expect(alone.length.frames).toBe(videoLength(FORMATS.short3, lastWord).frames);
    expect(chapter.durationInFrames).toBe(alone.length.frames);
    expect(chapterMarks(alone)).toEqual([{seconds: 0, title: 'What Is MCP?'}]);
    // The subscribe line and the close are both its own, said once each.
    const text = lessonCues(alone).map((cue) => cue.text).join(' ');
    expect(text.match(/tap subscribe/g)).toHaveLength(1);
    expect(text.match(/Subscribe to Doctor Agent Chains/g)).toHaveLength(1);
  });

  it('lists where each chapter joins its take to something else than the take has there, and only there', () => {
    const splices = plan.chapters.map((chapter, index) => chapterSplices(chapter, sources[index]!));
    expect(splices.map((list) => list.map((splice) => splice.why))).toEqual([
      ['where it leaves out "next", "outro"'],
      ['where it leaves out "ask"', 'where it leaves out "ask"', 'where it leaves out "next", "outro"'],
      ['where it leaves out "ask"', 'where it leaves out "ask"'],
    ]);
    // Each is where the take is cut: the end of the stretch before what is left out, the start of the one after it.
    const recap = (storyboard: StoryboardV2): number => storyboard.scenes.findIndex((scene) => scene.role === 'recap');
    expect(splices[0]![0]!.take).toBe(sources[0]!.plan.placements[recap(MCP)]!.sourceEnd);
    const ask = MCP.scenes.findIndex((scene) => scene.role === 'subscribe');
    expect(splices[2]!.map((splice) => splice.take)).toEqual([sources[2]!.plan.placements[ask - 1]!.sourceEnd, sources[2]!.plan.placements[ask + 1]!.sourceStart]);
    // A Short played whole has none: its own first and last cuts are its Short's.
    expect(chapterSplices(planLesson([source(MCP)]).chapters[0]!, source(MCP))).toEqual([]);
    // A take that goes on past the end of its chapter is cut there, which is a splice too.
    const long = source(MCP);
    const close = MCP.scenes.length - 1;
    long.plan = {placements: long.plan.placements.map((placement, index) => (index === close ? {...placement, sourceEnd: placement.sourceEnd + 5} : placement))};
    const [chapter] = planLesson([long]).chapters;
    const cut = chapterSplices(chapter!, long);
    expect(cut).toEqual([{take: chapter!.placements.at(-1)!.sourceEnd, why: 'where the chapter ends while its take goes on'}]);
    expect(cut[0]!.take).toBeLessThan(long.plan.placements[close]!.sourceEnd);
  });

  it('refuses a lesson longer than its cap, and one in two languages', () => {
    let thrown: unknown;
    try {
      planLesson(Array.from({length: 6}, () => source(MCP)));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(LessonTooLongError);
    expect((thrown as Error).message).toMatch(/at most 900 s/);
    const hindi = {...source(BALANCING), timing: {...source(BALANCING).timing, language: 'hi' as const}};
    expect(() => planLesson([source(MCP), hindi])).toThrow(/one language/);
  });
});

describe('what a lesson is drawn from', () => {
  const sources = [source(MCP), source(BALANCING), source(MCP, 0.95)];
  const plan = planLesson(sources);
  const props = lessonProps(plan, sources, {lessonId: 'mcp-big-picture', title: 'MCP, the big picture', brand, episodes: [1, null, 1]});

  it('is a widescreen video of the planned frames, its chapters each a Short of its own length', () => {
    expect(props).toMatchObject({format: 'lesson', width: 1920, height: 1080, durationInFrames: plan.length.frames, lessonId: 'mcp-big-picture', title: 'MCP, the big picture', language: 'en'});
    props.chapters.forEach((chapter, index) => {
      const planned = plan.chapters[index]!;
      expect(chapter).toMatchObject({number: planned.number, topicId: planned.topicId, title: planned.title, card: planned.card, from: planned.from, durationInFrames: planned.durationInFrames});
      expect(chapter.video).toMatchObject({format: 'short3', width: 1080, height: 1920, durationInFrames: planned.durationInFrames});
      expect(chapter.video.scenes.map((scene) => scene.id)).toEqual(planned.kept);
      // The scenes fill the chapter: the last holds to its last frame.
      const lastScene = chapter.video.scenes.at(-1)!;
      expect(lastScene.from + lastScene.durationInFrames).toBe(planned.durationInFrames);
    });
    expect(props.chapters.map((chapter) => chapter.kicker)).toEqual(['MCP', 'Scaling', 'MCP']);
    expect(props.chapters.map((chapter) => chapter.video.episode)).toEqual([1, null, 1]);
  });

  it('asks to subscribe once near fifty seconds in the first chapter, and with the full card at the very end only', () => {
    const windows = props.chapters.map((chapter) => chapter.video.subscribe ?? []);
    expect(windows[0]!.map((window) => window.size)).toEqual(['small']);
    expect(windows[1]).toEqual([]);
    expect(windows[2]!.map((window) => window.size)).toEqual(['full']);
    const close = windows[2]![0]!;
    expect(close.hold).toBe(true);
    expect(close.from + close.durationInFrames).toBe(props.chapters[2]!.durationInFrames);
    // In the first chapter the small one is where the Short has it: nothing before it was left out.
    const short = resolveStoryboard(MCP, sources[0]!.timing, {brand});
    expect(windows[0]![0]).toEqual(short.subscribe!.find((window) => window.size === 'small'));
  });

  it('draws every kept scene with its cues on the same words as in its Short', () => {
    const short = resolveStoryboard(MCP, sources[2]!.timing, {brand});
    const chapter = props.chapters[2]!.video;
    const ask = MCP.scenes.findIndex((scene) => scene.role === 'subscribe');
    const moved = sources[2]!.plan.placements[ask + 1]!.timelineStart - sources[2]!.plan.placements[ask]!.timelineStart;
    let compared = 0;
    for (const scene of chapter.scenes) {
      const before = short.scenes.find((each) => each.id === scene.id)!;
      const index = MCP.scenes.findIndex((each) => each.id === scene.id);
      const shift = index > ask ? Math.round(moved * FPS) : 0;
      // Where the speech is, and where each step happens, on the video's timeline: the Short's, moved up by what was left out.
      expect(Math.abs(scene.from + scene.speechStart - (before.from + before.speechStart - shift))).toBeLessThanOrEqual(1);
      const steps = 'steps' in scene.visual ? scene.visual.steps : scene.visual.messages;
      const stepsBefore = 'steps' in before.visual ? before.visual.steps : before.visual.messages;
      steps.forEach((step, s) => {
        // A step cued on a scene's closing words is brought forward before the next scene in either; compare the others.
        if (step.frame >= scene.durationInFrames - 1 - 24) return;
        expect(Math.abs(scene.from + step.frame - (before.from + stepsBefore[s]!.frame - shift)), `${scene.id} step ${s}`).toBeLessThanOrEqual(1);
        compared++;
      });
    }
    expect(compared).toBeGreaterThan(40);
  });

  it('writes one caption track: the kept scenes\' cues moved to their chapter, none of a scene left out', () => {
    const cues = lessonCues(plan);
    const text = cues.map((cue) => cue.text).join(' ').replace(/\s+/g, ' ');
    // The subscribe line is said once, in the first chapter; the next line and the close once, at the end.
    expect(text.match(/tap subscribe/g)).toHaveLength(1);
    expect(text.match(/Subscribe to Doctor Agent Chains/g)).toHaveLength(1);
    // The next scene's first sentence, taken from the storyboard so that its wording can change.
    const next = MCP.scenes.find((scene) => scene.role === 'next')!;
    const opening = next.narration.en!.replace(/\{[^}]*\}/g, '').split(/[.?!]/)[0]!.replace(/\s+/g, ' ').trim();
    expect(opening.length).toBeGreaterThan(10);
    expect(text.split(opening).length - 1).toBe(1);
    // In order, never two at once, each inside its own chapter.
    for (let i = 1; i < cues.length; i++) expect(cues[i]!.start).toBeGreaterThanOrEqual(cues[i - 1]!.end - 1e-9);
    for (const chapter of plan.chapters) {
      const from = chapter.from / FPS;
      const to = (chapter.from + chapter.durationInFrames) / FPS;
      const own = cues.filter((cue) => cue.start >= from && cue.start < to);
      expect(own.length).toBeGreaterThan(10);
      for (const cue of own) expect(cue.end).toBeLessThanOrEqual(to + 1e-9);
    }
    // Nothing is captioned while a card is up.
    for (const chapter of plan.chapters.slice(1)) {
      const card = chapter.card!;
      expect(cues.filter((cue) => cue.end > card.from / FPS + 1e-9 && cue.start < (card.from + card.durationInFrames) / FPS)).toEqual([]);
    }
  });
});
