import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {FPS, TOTAL_FRAMES} from '../../src/core/constants';
import {LANGUAGES} from '../../src/core/languages';
import {standingAtEnd} from '../../src/core/build';
import {LATE_STEP_FRAMES, MOVE_LEAD, SUBSCRIBE_TAP, SUBSCRIBE_WORD, resolveStoryboard, sceneStartSeconds, type AnyResolvedScene, type ResolvedDiagram, type ResolvedNote} from '../../src/core/resolve';
import {buildCues, buildSrt} from '../../src/core/srt';
import {storyboardSchema, storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming, type VoiceTiming} from '../../src/core/timing';

const sample = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));

describe('resolveStoryboard', () => {
  it.each(LANGUAGES)('covers exactly 1770 frames with back-to-back scenes for %s', (language) => {
    const props = resolveStoryboard(sample, estimateTiming(sample, language), {brand: DEFAULT_BRAND, episode: 7});
    expect(props.scenes[0]!.from).toBe(0);
    let cursor = 0;
    for (const scene of props.scenes) {
      expect(scene.from).toBe(cursor);
      expect(scene.durationInFrames).toBeGreaterThanOrEqual(FPS);
      cursor += scene.durationInFrames;
    }
    expect(cursor).toBe(TOTAL_FRAMES);
    expect(props.voiceEndFrame).toBeLessThan(TOTAL_FRAMES);
    expect(props.episode).toBe(7);
    expect(props.language).toBe(language);
  });

  it('turns every cue into a frame inside its scene, in order', () => {
    const props = resolveStoryboard(sample, estimateTiming(sample, 'en'), {brand: DEFAULT_BRAND});
    for (const scene of props.scenes) {
      const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
      const frames = steps.map((s) => s.frame);
      expect(frames).toEqual([...frames].sort((a, b) => a - b));
      for (const frame of frames) {
        expect(frame).toBeGreaterThanOrEqual(0);
        expect(frame).toBeLessThan(scene.durationInFrames);
      }
      for (const s of steps) expect(s).not.toHaveProperty('at');
    }
  });

  it('keeps the same visual steps in every language, only at different frames', () => {
    const shape = (language: (typeof LANGUAGES)[number]) =>
      resolveStoryboard(sample, estimateTiming(sample, language), {brand: DEFAULT_BRAND}).scenes.map((scene) => {
        const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
        return steps.map((s) => ('do' in s ? s.do : 'message')).sort();
      });
    expect(shape('hi')).toEqual(shape('en'));
    expect(shape('te')).toEqual(shape('en'));
  });

  it('only builds subtitle pages when the brand asks for burned-in captions', () => {
    const timing = estimateTiming(sample, 'hi');
    expect(resolveStoryboard(sample, timing, {brand: DEFAULT_BRAND}).captions).toEqual([]);
    const pages = resolveStoryboard(sample, timing, {brand: {...DEFAULT_BRAND, burnCaptions: true}}).captions;
    expect(pages.length).toBeGreaterThan(10);
    for (let i = 1; i < pages.length; i++) expect(pages[i]!.from).toBeGreaterThanOrEqual(pages[i - 1]!.to);
  });

  it('brings a step cued on the closing words forward, except in the last scene', () => {
    const late = structuredClone(sample);
    for (const scene of late.scenes) {
      if (scene.visual.type !== 'diagram') throw new Error('sample storyboard should be all diagrams');
      scene.visual.steps = [...(scene.visual.steps ?? []), {at: '@end', do: 'note', text: 'late'}];
    }
    const props = resolveStoryboard(late, estimateTiming(late, 'en'), {brand: DEFAULT_BRAND});
    props.scenes.forEach((scene, index) => {
      if (scene.visual.type !== 'diagram') throw new Error('expected a diagram');
      const note = scene.visual.steps.find((step) => step.do === 'note' && step.text === 'late')!;
      if (index < props.scenes.length - 1) {
        // Enough time to be read before the next scene takes over.
        expect(scene.durationInFrames - 1 - note.frame).toBeGreaterThanOrEqual(LATE_STEP_FRAMES);
        expect(note.frame).toBeLessThanOrEqual(scene.speechEnd);
      } else {
        // The last scene holds to the end of the video, so the step fires exactly when the voice stops.
        expect(note.frame).toBe(scene.speechEnd);
      }
      const frames = scene.visual.steps.map((step) => step.frame);
      expect(frames).toEqual([...frames].sort((a, b) => a - b));
    });
  });

  it('rejects timing that belongs to a different version of the storyboard', () => {
    const timing = estimateTiming(sample, 'en');
    timing.scenes.pop();
    expect(() => resolveStoryboard(sample, timing, {brand: DEFAULT_BRAND})).toThrow(/stale/);
  });
});

describe('sceneStartSeconds', () => {
  const timing = (pause: number): VoiceTiming => ({
    language: 'en',
    source: 'tts',
    scenes: [
      {start: 0.3, end: 10, cueTimes: {}, words: []},
      {start: 10 + pause, end: 20, cueTimes: {}, words: []},
    ],
  });

  it('starts the first scene with the video', () => {
    expect(sceneStartSeconds(timing(1), 0)).toBe(0);
  });

  it('gives a new diagram the pause before its first word to build itself', () => {
    expect(sceneStartSeconds(timing(1), 1)).toBeCloseTo(10.4, 9);
    expect(sceneStartSeconds(timing(2.5), 1)).toBeCloseTo(11.9, 9);
  });

  it('does not replace a scene the instant its last word ends', () => {
    // Half a second of pause: the old scene keeps a quarter of it.
    expect(sceneStartSeconds(timing(0.5), 1)).toBeCloseTo(10.25, 9);
  });

  it('still shows a scene before its first word when there is hardly a pause', () => {
    expect(sceneStartSeconds(timing(0.2), 1)).toBeCloseTo(10.1, 9);
    expect(sceneStartSeconds(timing(0.05), 1)).toBeLessThan(10.05);
  });
});

describe('buildSrt', () => {
  it('produces numbered, ordered, non-overlapping cues', () => {
    const timing = estimateTiming(sample, 'te');
    const cues = buildCues(timing);
    expect(cues.length).toBeGreaterThan(8);
    for (let i = 0; i < cues.length; i++) {
      expect(cues[i]!.end).toBeGreaterThan(cues[i]!.start);
      if (i > 0) expect(cues[i]!.start).toBeGreaterThanOrEqual(cues[i - 1]!.end - 1e-9);
    }
    const srt = buildSrt(timing);
    expect(srt.startsWith('1\n00:00:00,')).toBe(true);
    expect(srt).toMatch(/\d\d:\d\d:\d\d,\d\d\d --> \d\d:\d\d:\d\d,\d\d\d/);
    expect(srt).not.toContain('{');
  });

  /** The cues of one scene whose words are said 0.35 s apart, each for 0.25 s. */
  const cuesOf = (texts: readonly string[]) =>
    buildCues({language: 'en', source: 'tts', scenes: [{start: 1, end: 1 + 0.35 * texts.length, cueTimes: {}, words: texts.map((text, index) => ({text, start: 1 + index * 0.35, end: 1.25 + index * 0.35}))}]});

  it('never makes a cue of punctuation alone: a mark typed after a space stays with its word, and keeps its space', () => {
    // Long enough to be split into cues by length, so a mark can come right after a cue was closed.
    const words = 'Every request first hits the load balancer which spreads them out across servers and nobody waits'.split(' ');
    for (const mark of ['।', '...', '—', '?', '&', '+']) {
      for (let at = 0; at <= words.length; at++) {
        const texts = [...words.slice(0, at), mark, ...words.slice(at)];
        const what = texts.join(' ');
        const cues = cuesOf(texts);
        for (const cue of cues) expect(cue.text, what).toMatch(/[\p{L}\p{N}]/u);
        // Nothing is lost, moved or glued: the cues read as the narration was typed.
        expect(cues.map((cue) => cue.text).join(' '), what).toBe(what);
      }
    }
  });

  it('writes a spaced dash or symbol as it was typed, not onto the word before it', () => {
    const track = (text: string): string[] => cuesOf(text.split(' ')).map((cue) => cue.text);
    expect(track('It works — until the day it does not.')).toEqual(['It works — until the day it does not.']);
    expect(track('The cache is fast - but it can lie.')).toEqual(['The cache is fast - but it can lie.']);
    expect(track('Reads & writes go to the leader.')).toEqual(['Reads & writes go to the leader.']);
    expect(track('Latency + jitter = pain.')).toEqual(['Latency + jitter = pain.']);
    expect(track('Read / write ratio matters.')).toEqual(['Read / write ratio matters.']);
    expect(track('It costs $ 60 ( about ₹ 5000 ) a month.')).toEqual(['It costs $ 60 ( about ₹ 5000 ) a month.']);
    // A mark that would have been a cue by itself is in the cue of the word before it, still spaced as typed.
    expect(track('Every user sees an error. ... Then it comes back.')).toEqual(['Every user sees an error. ...', 'Then it comes back.']);
    expect(track('हर user को error दिखता है । फिर ?')).toEqual(['हर user को error दिखता है ।', 'फिर ?']);
  });
});

describe('resolveStoryboard: style 2', () => {
  it('knows the word "subscribe" as a narration writes it, in Latin or native script, and no other word like it', () => {
    for (const word of ['subscribe', 'Subscribe', '"subscribe",', 'subscribe.', 'సబ్\u200cస్క్రైబ్', 'సబ్స్క్రైబ్', 'सब्सक्राइब']) expect(SUBSCRIBE_WORD.test(word), word).toBe(true);
    for (const word of ['subscription', 'subscribes', 'subscribers', 'unsubscribe', 'subscriptions/listen']) expect(SUBSCRIBE_WORD.test(word), word).toBe(false);
  });

  const short3 = (): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));
  const resolve = (board: StoryboardV2) => {
    const timing = estimateTiming(board, 'en');
    return {timing, props: resolveStoryboard(board, timing, {brand: DEFAULT_BRAND})};
  };
  const stepsOf = (scene: AnyResolvedScene) => (scene.visual as ResolvedDiagram).steps;

  it('says when each word of a speech bubble is written, as the voice says it from the cue, and keeps a box its art', () => {
    const board = short3();
    const visual = board.scenes[5]!.visual as Extract<StoryboardV2['scenes'][number]['visual'], {type: 'diagram'}>;
    visual.nodes[1]!.art = 'usbc';
    visual.steps!.push(
      {at: 'more', do: 'note', text: 'more servers: three identical copies', bubble: 'speech', near: 'lb'},
      {at: 'more', do: 'note', text: 'Nobody says this', bubble: 'speech', near: 's1'},
    );
    const {timing, props} = resolve(board);
    const scene = props.scenes[5]!;
    expect((scene.visual as ResolvedDiagram).nodes[1]).toMatchObject({id: 'lb', art: 'usbc'});
    const [said, unsaid] = stepsOf(scene).filter((step) => step.do === 'note') as ResolvedNote[];
    const spoken = timing.scenes[5]!.words;
    const cue = timing.scenes[5]!.cueTimes['more']!;
    const after = (seconds: number) => Math.round(seconds * FPS) - scene.from - said!.frame;
    // Each word on the frame the voice says it.
    const heard = spoken.filter((word) => word.start >= cue - 1e-3).slice(0, 5);
    expect(said!.words).toEqual(['more', 'servers:', 'three', 'identical', 'copies'].map((text, k) => ({text, after: after(heard[k]!.start)})));
    expect(said!.words![0]!.after).toBe(0);
    // A bubble the narration does not say is written evenly over the sentence that starts at its cue.
    const offsets = unsaid!.words!.map((word) => word.after);
    const end = after(spoken.find((word) => word.start >= cue && /[.?!]$/.test(word.text))!.end);
    expect(offsets[0]).toBe(0);
    expect(offsets[1]).toBeGreaterThan(0);
    expect(offsets[2]).toBeGreaterThan(offsets[1]!);
    expect(offsets[2]).toBeLessThan(end);
    // Words of no other note.
    expect(stepsOf(resolve(short3()).props.scenes[5]!).some((step) => 'words' in step)).toBe(false);
  });

  it('gives a move the frames it starts early by, never more than its scene has had', () => {
    const board = short3();
    const visual = board.scenes[5]!.visual as Extract<StoryboardV2['scenes'][number]['visual'], {type: 'diagram'}>;
    visual.steps!.unshift({at: '@start', do: 'drop', ids: ['s1']});
    visual.steps!.push({at: 'more', do: 'drop', ids: ['s2']}, {at: 'front', do: 'plug', ids: ['users>lb']}, {at: 'hides', do: 'snap', ids: ['users>lb']});
    const steps = stepsOf(resolve(board).props.scenes[5]!);
    const moves = steps.filter((step) => step.do === 'drop' || step.do === 'plug' || step.do === 'snap');
    expect(moves.map((step) => [step.do, step.frame === 0, 'lead' in step ? step.lead : undefined])).toEqual([
      ['drop', true, 0],
      ['drop', false, MOVE_LEAD.drop],
      ['plug', false, MOVE_LEAD.plug],
      ['snap', false, MOVE_LEAD.snap],
    ]);
    // The cue is still where the word is: a move lands on it.
    expect(moves[1]!.frame).toBe(steps.find((step) => step.do === 'show' && step.ids.includes('s2'))!.frame);
  });

  it('leaves what a drop or a plug brought in standing for the scene after, and a snapped arrow with it', () => {
    const visual = {
      nodes: [{id: 'app'}, {id: 'db', hidden: true}, {id: 'files', hidden: true}],
      edges: [{from: 'app', to: 'db', hidden: true}, {from: 'app', to: 'files', hidden: true}],
      steps: [
        {do: 'drop' as const, ids: ['db']},
        {do: 'plug' as const, ids: ['db>app']},
        {do: 'snap' as const, ids: ['app>files']},
      ],
    };
    // In a picture not built, the plug brings its arrow and boxes; a snap brings nothing.
    expect(standingAtEnd(visual)).toEqual(['app', 'app>db', 'db']);
    expect(standingAtEnd({...visual, build: true})).toEqual(['app', 'app>db', 'app>files', 'db', 'files']);
  });

  it('presses subscribe on the word "subscribe", mid-video and at the end, for a storyboard of style 2 only', () => {
    const board = short3();
    const before = resolve(board);
    const usual = before.props.subscribe!;
    expect(usual.map((window) => window.size)).toEqual(['small', 'full']);
    for (const window of usual) expect(window).not.toHaveProperty('tap');
    const after = resolve({...board, style: 2});
    const said = (index: number) => before.timing.scenes[index]!.words.find((word) => /^subscribe/i.test(word.text))!.start;
    for (const [k, index] of [4, 12].entries()) {
      const window = after.props.subscribe![k]!;
      expect(window.from + window.tap!, window.size).toBe(Math.round(said(index) * FPS));
      // It opens where it did, and stays on past the press.
      expect(window.from).toBe(usual[k]!.from);
      expect(window.from + window.durationInFrames).toBeGreaterThanOrEqual(Math.min(after.props.durationInFrames!, window.from + window.tap! + SUBSCRIBE_TAP.tail));
      expect(window.from + window.durationInFrames).toBeGreaterThanOrEqual(usual[k]!.from + usual[k]!.durationInFrames);
    }
    // Nothing else of the video moves: the marker of the style, which every picture of it carries, and the boxes a
    // picture takes over from the one before it, aside.
    const {style, ...rest} = after.props;
    expect(style).toBe(2);
    expect(rest.scenes.every((scene) => scene.visual.style === 2)).toBe(true);
    const unmarked = ({visual, ...scene}: (typeof rest.scenes)[number]) => {
      const {style: _style, kept: _kept, ...plain} = visual as typeof visual & {kept?: unknown};
      return {...scene, visual: plain};
    };
    expect({...rest, scenes: rest.scenes.map(unmarked), subscribe: []}).toEqual({...before.props, scenes: before.props.scenes.map(unmarked), subscribe: []});
    expect(before.props).not.toHaveProperty('style');
    expect(before.props.scenes.some((scene) => 'style' in scene.visual)).toBe(false);
  });

  it('opens the window early for a word said at once, and keeps the press inside the video', () => {
    const board = {...short3(), style: 2 as const};
    board.scenes[4]!.narration = {...board.scenes[4]!.narration, en: 'Subscribe now, if this is making sense. It keeps these videos coming.'};
    board.scenes[12]!.narration = {...board.scenes[12]!.narration, en: 'That was load balancing. I will see you in the next one, so subscribe.'};
    const {timing, props} = resolve(board);
    const [mid, end] = [props.subscribe![0]!, props.subscribe![1]!];
    // The hand has its time to come in: the window opens before the speech, never before its scene.
    const speech = props.scenes[4]!.from + props.scenes[4]!.speechStart;
    const word = Math.round(timing.scenes[4]!.words[0]!.start * FPS);
    expect(word).toBe(speech);
    expect(mid.from).toBe(Math.max(props.scenes[4]!.from, speech - SUBSCRIBE_TAP.lead));
    expect(mid.tap).toBeGreaterThanOrEqual(SUBSCRIBE_TAP.lead);
    // Said last, its press is followed by at least the frames it needs to be seen.
    expect(end.from + end.durationInFrames).toBeLessThanOrEqual(props.durationInFrames!);
    expect(end.durationInFrames - end.tap!).toBeGreaterThanOrEqual(SUBSCRIBE_TAP.least);
  });
});
