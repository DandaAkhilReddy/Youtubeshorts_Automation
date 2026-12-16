import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import type {TimedWord} from '../../src/core/timing';
import {
  FLOOR_DB,
  LIP_SHAPES,
  MAX_STEP,
  MIN_OPEN,
  decodeLevels,
  encodeLevels,
  levelsOf,
  mouthAt,
  mouthFrame,
  planMouth,
  spokenWords,
  syllablesOf,
  type Mouth,
  type MouthTrack,
} from '../../src/video/cast/lipsync';

// Video 1 (what-is-mcp, en, short3): the 428 word timings of its recorded take on the video timeline, and its voice
// track's loudness per frame, as cast-v2/lipsync measured them.
const fixture = JSON.parse(fs.readFileSync('tests/fixtures/speech/what-is-mcp-en.json', 'utf8')) as {fps: number; frames: number; words: TimedWord[]; levels: string};
const words = fixture.words;
const levels = decodeLevels(fixture.levels);
const FPS = 30;

const fromWords = planMouth(words);
const withLevels = planMouth(words, {levels});
const MODES: Array<[string, MouthTrack]> = [
  ['from the words alone', fromWords],
  ['with the take\'s loudness', withLevels],
];

const framesOf = (track: MouthTrack, count = fixture.frames): Mouth[] => Array.from({length: count}, (_, f) => mouthAt(track, f));
/** The frames of the mouth that show a span of the take (seconds): the sound of frame f + 1, on the alignment's clock. */
const mouthFrames = (from: number, to: number): [number, number] => [Math.ceil((from - 0.02) * FPS - 1.5), Math.ceil((to - 0.02) * FPS - 1.5) - 1];
/** Frames inside a run of at least three silent frames: what a viewer hears as a pause. */
const pauses = (): Uint8Array => {
  const out = new Uint8Array(levels.length);
  for (let f = 0, run = 0; f <= levels.length; f++) {
    if (f < levels.length && levels[f]! < -55) run++;
    else {
      if (run >= 3) for (let g = f - run; g < f; g++) out[g] = 1;
      run = 0;
    }
  }
  return out;
};

describe('syllablesOf', () => {
  it('splits English words by their vowels, with a silent final e, and gives each vowel its mouth', () => {
    expect(syllablesOf('make')).toEqual([{onset: 'MBP', vowel: 'AA', coda: null}]);
    expect(syllablesOf('write')).toEqual([{onset: null, vowel: 'AA', coda: null}]);
    expect(syllablesOf('see')).toEqual([{onset: null, vowel: 'EE', coda: null}]);
    expect(syllablesOf('tool').map((s) => s.vowel)).toEqual(['OO']);
    expect(syllablesOf('server').map((s) => s.vowel)).toEqual(['EH', 'EH']);
    expect(syllablesOf('database').map((s) => s.vowel)).toEqual(['AA', 'AA', 'AA']);
  });

  it('closes the lips for m, b and p, puts the lip to the teeth for f and v, and rounds them for w', () => {
    // prob-lem: the b closes the first syllable, so the lips meet three times, once at each edge
    expect(syllablesOf('problem')).toEqual([
      {onset: 'MBP', vowel: 'OO', coda: 'MBP'},
      {onset: null, vowel: 'EH', coda: 'MBP'},
    ]);
    expect(syllablesOf('five')).toEqual([{onset: 'FV', vowel: 'AA', coda: 'FV'}]);
    expect(syllablesOf('phone')[0]!.onset).toBe('FV');
    expect(syllablesOf('why')).toEqual([{onset: 'OO', vowel: 'AA', coda: null}]);
    expect(syllablesOf('one')).toEqual([{onset: 'OO', vowel: 'EH', coda: null}]);
    expect(syllablesOf('climb')[0]!.coda).toBe('MBP');
  });

  it('says acronyms and numbers letter by letter, and keeps punctuation and dashes out', () => {
    expect(syllablesOf('MCP')).toEqual([
      {onset: null, vowel: 'EH', coda: 'MBP'},
      {onset: null, vowel: 'EE', coda: null},
      {onset: 'MBP', vowel: 'EE', coda: null},
    ]);
    expect(syllablesOf('AI').map((s) => s.vowel)).toEqual(['AA', 'AA']);
    expect(syllablesOf('APIs')).toHaveLength(3);
    expect(syllablesOf('42')).toHaveLength(2);
    expect(syllablesOf('JSON-RPC')).toHaveLength(5);
    expect(syllablesOf('poem,')).toEqual(syllablesOf('poem'));
    expect(syllablesOf('—')).toEqual([]);
  });

  it('splits Hindi and Telugu by aksharas, with the lips closed for pa to ma, and drops Hindi\'s final inherent vowel', () => {
    expect(syllablesOf('कमल')).toEqual([
      {onset: null, vowel: 'EH', coda: null},
      {onset: 'MBP', vowel: 'EH', coda: null},
    ]);
    expect(syllablesOf('मीरा')).toEqual([
      {onset: 'MBP', vowel: 'EE', coda: null},
      {onset: null, vowel: 'AA', coda: null},
    ]);
    expect(syllablesOf('మీరు')).toEqual([
      {onset: 'MBP', vowel: 'EE', coda: null},
      {onset: null, vowel: 'OO', coda: null},
    ]);
    // a code-mixed word is split by script
    expect(syllablesOf('appకి').length).toBeGreaterThanOrEqual(2);
  });
});

describe('spokenWords', () => {
  it('ends a punctuated word where its voice ends: the pause after a comma is in the comma when the gap after it is short', () => {
    const [poem] = spokenWords([
      {text: 'poem,', start: 2.38, end: 3.02},
      {text: 'but', start: 3.1, end: 3.18},
    ]);
    expect(poem!.mark).toBe(',');
    expect(poem!.spokenEnd).toBeCloseTo(3.02 - (0.29 - 0.08), 6);
  });

  it('keeps nearly all of a full stop\'s word when the pause is in the gap after it, and never takes more than 65 % of a word', () => {
    const [two, , last] = spokenWords([
      {text: 'two.', start: 7.02, end: 7.54},
      {text: 'MCP', start: 8.0, end: 8.3},
      {text: 'does:', start: 8.4, end: 8.6},
    ]);
    expect(two!.spokenEnd).toBeCloseTo(7.5, 6);
    expect(last!.spokenEnd).toBeCloseTo(8.56, 6);
    const [short] = spokenWords([
      {text: 'so,', start: 1, end: 1.2},
      {text: 'then', start: 1.25, end: 1.4},
    ]);
    expect(short!.spokenEnd).toBeCloseTo(1 + 0.35 * 0.2, 6);
  });

  it('sorts the words, keeps overlapping ones in order, gives a lone dash\'s mark to the word before it, and knows the danda', () => {
    const out = spokenWords([
      {text: 'wait', start: 1, end: 1.5},
      {text: 'later', start: 2, end: 2.4},
      {text: '—', start: 1.6, end: 1.7},
      {text: 'है।', start: 3, end: 3.4},
    ]);
    expect(out.map((w) => w.text)).toEqual(['wait', 'later', 'है।']);
    expect(out[0]!.mark).toBe('—');
    expect(out[2]!.mark).toBe('।');
    const overlapping = spokenWords([
      {text: 'one', start: 1, end: 1.3},
      {text: 'two', start: 1.25, end: 1.5},
    ]);
    expect(overlapping[0]!.end).toBe(1.25);
  });

  it('marks the short function words that are said small', () => {
    expect(spokenWords([{text: 'The', start: 0, end: 0.1}])[0]!.small).toBe(true);
    expect(spokenWords([{text: 'server', start: 0, end: 0.3}])[0]!.small).toBe(false);
  });
});

describe('planMouth and mouthAt', () => {
  for (const [mode, track] of MODES) {
    describe(mode, () => {
      const frames = framesOf(track);

      it('draws a closed mouth with an opening of 0, and an open one never below MIN_OPEN, within 0..1', () => {
        for (const m of frames) {
          expect(LIP_SHAPES).toContain(m.shape);
          if (m.shape === 'closed') expect(m.open).toBe(0);
          else {
            expect(m.open).toBeGreaterThanOrEqual(MIN_OPEN - 1e-6);
            expect(m.open).toBeLessThanOrEqual(1);
          }
        }
      });

      it('holds every shape for at least three frames, and moves the opening at most MAX_STEP a frame', () => {
        let start = 0;
        for (let f = 1; f <= frames.length; f++) {
          if (f === frames.length || frames[f]!.shape !== frames[f - 1]!.shape) {
            if (start > 0 && f < frames.length) expect(f - start, `run of ${frames[start]!.shape} at frame ${start}`).toBeGreaterThanOrEqual(3);
            start = f;
          }
        }
        for (let f = 1; f < frames.length; f++) expect(Math.abs(frames[f]!.open - frames[f - 1]!.open)).toBeLessThanOrEqual(MAX_STEP + 1e-6);
      });

      it('is closed before the first word, after the last, and outside the track', () => {
        const [first] = mouthFrames(words[0]!.start, words[0]!.end);
        for (let f = -50; f < first - 1; f++) expect(mouthAt(track, f).shape).toBe('closed');
        const end = Math.ceil(track.words[track.words.length - 1]!.spokenEnd * FPS) + 15;
        for (let f = end; f < end + 300; f++) expect(mouthAt(track, f).shape).toBe('closed');
        expect(mouthAt(track, 1e9)).toEqual({shape: 'closed', open: 0, viseme: 'rest', toward: null, word: null, syllable: null, talking: false});
      });

      it('opens the mouth in every word, and closes it inside nearly every word with an m, b or p', () => {
        let opened = 0;
        let lipped = 0;
        let closedForLips = 0;
        for (const w of track.words) {
          const [a, b] = mouthFrames(w.start, w.spokenEnd);
          const span = frames.slice(Math.max(0, a - 1), b + 2);
          if (span.some((m) => m.shape !== 'closed')) opened++;
          if (syllablesOf(w.text).some((s) => s.onset === 'MBP' || s.coda === 'MBP')) {
            lipped++;
            if (span.some((m) => m.shape === 'closed')) closedForLips++;
          }
        }
        expect(opened / track.words.length).toBeGreaterThanOrEqual(0.99);
        expect(lipped).toBeGreaterThan(60);
        expect(closedForLips / lipped).toBeGreaterThanOrEqual(0.88);
      });

      it('opens short function words less than the words that carry the sentence', () => {
        const peak = (w: (typeof track.words)[number]): number => {
          const [a, b] = mouthFrames(w.start, w.spokenEnd);
          return Math.max(0, ...frames.slice(Math.max(0, a), b + 1).map((m) => m.open));
        };
        const small = track.words.filter((w) => w.small).map(peak);
        const content = track.words.filter((w) => !w.small && w.text.replace(/[^a-z]/gi, '').length >= 4).map(peak);
        const mean = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;
        expect(small.length).toBeGreaterThan(100);
        expect(mean(small)).toBeLessThan(0.8 * mean(content));
      });

      it('never chatters: at most three closures and six and a half openings a second of talk', () => {
        let talk = 0;
        let closures = 0;
        let peaks = 0;
        for (let f = 1; f + 1 < frames.length; f++) {
          if (frames[f]!.talking) talk++;
          if (frames[f]!.shape === 'closed' && frames[f - 1]!.shape !== 'closed' && frames[f]!.viseme === 'MBP') closures++;
          if (frames[f]!.open > frames[f - 1]!.open && frames[f]!.open >= frames[f + 1]!.open && frames[f]!.open > 0.2) peaks++;
        }
        expect(closures / (talk / FPS)).toBeLessThanOrEqual(3);
        expect(peaks / (talk / FPS)).toBeLessThanOrEqual(6.5);
        expect(peaks / (talk / FPS)).toBeGreaterThanOrEqual(2.5);
      });

      it('moves ahead of the sound by one frame: its opening follows the take\'s loudness best a frame early', () => {
        let best = -9;
        let bestCorr = -2;
        for (let lag = -2; lag <= 4; lag++) {
          const x: number[] = [];
          const y: number[] = [];
          for (let f = Math.max(0, -lag); f < frames.length && f + lag < levels.length; f++) {
            x.push(frames[f]!.open);
            y.push(Math.min(1, Math.max(0, (levels[f + lag]! + 60) / 45)));
          }
          const mx = x.reduce((s, v) => s + v, 0) / x.length;
          const my = y.reduce((s, v) => s + v, 0) / y.length;
          let sxy = 0, sxx = 0, syy = 0;
          for (let i = 0; i < x.length; i++) {
            sxy += (x[i]! - mx) * (y[i]! - my);
            sxx += (x[i]! - mx) ** 2;
            syy += (y[i]! - my) ** 2;
          }
          const c = sxy / Math.sqrt(sxx * syy);
          if (c > bestCorr) [bestCorr, best] = [c, lag];
        }
        expect(best).toBe(1);
        expect(bestCorr).toBeGreaterThan(0.5);
      });

      it('is a pure function of its words: the same track twice, and the same mouth read in any order', () => {
        const again = mode === 'from the words alone' ? planMouth(words) : planMouth(words, {levels});
        expect(again.from).toBe(track.from);
        expect(Array.from(again.shape)).toEqual(Array.from(track.shape));
        expect(Array.from(again.open)).toEqual(Array.from(track.open));
        const backward = Array.from({length: 600}, (_, i) => 1200 - i).map((f) => mouthAt(track, f)).reverse();
        expect(backward).toEqual(frames.slice(601, 1201));
        expect(mouthAt(track, 900.7)).toEqual(mouthAt(track, 900));
      });
    });
  }

  it('from the words alone, shuts the mouth through every pause between phrases and opens it a frame or two before nearly every phrase', () => {
    const frames = framesOf(fromWords);
    for (let p = 0; p + 1 < fromWords.phrases.length; p++) {
      const end = fromWords.words[fromWords.phrases[p]!.last]!.spokenEnd;
      const next = fromWords.words[fromWords.phrases[p + 1]!.first]!.start;
      const [a, b] = mouthFrames(end + 0.07, next - 0.07);
      for (let f = a; f <= b; f++) expect(frames[f]!.shape, `frame ${f} between phrases ${p} and ${p + 1}`).toBe('closed');
    }
    // a phrase opening on a word the aligner gave a frame or two, just before m, b or p ("the problem"), opens on the
    // next vowel: a two-frame opening would be a flash
    let early = 0;
    for (const ph of fromWords.phrases) {
      const start = fromWords.words[ph.first]!.start * FPS;
      let f = ph.from - 3;
      while (frames[f]!.shape === 'closed' && f < start + 10) f++;
      expect(f - start, `phrase at ${start.toFixed(1)}`).toBeGreaterThanOrEqual(-3.5);
      expect(f - start, `phrase at ${start.toFixed(1)}`).toBeLessThanOrEqual(6);
      if (f - start <= 1.5) early++;
    }
    expect(early / fromWords.phrases.length).toBeGreaterThanOrEqual(0.95);
  });

  it('against the real take, from the words alone: open in under 6 % of the pauses, closed in under 7 % of the voiced frames (m, b, p aside)', () => {
    const frames = framesOf(fromWords);
    const paused = pauses();
    let pauseFrames = 0, openInPause = 0, voiced = 0, closedVoiced = 0;
    for (let f = 0; f + 1 < levels.length; f++) {
      if (paused[f + 1]) {
        pauseFrames++;
        if (frames[f]!.shape !== 'closed') openInPause++;
      }
      if (levels[f + 1]! > -45) {
        voiced++;
        if (frames[f]!.shape === 'closed' && frames[f]!.viseme !== 'MBP') closedVoiced++;
      }
    }
    expect(pauseFrames).toBeGreaterThan(800);
    expect(openInPause / pauseFrames).toBeLessThan(0.06);
    expect(closedVoiced / voiced).toBeLessThan(0.07);
  });

  it('against the real take, with its loudness: open in under 1 % of the pauses, closed in under 4.5 % of the voiced frames (m, b, p aside)', () => {
    const frames = framesOf(withLevels);
    const paused = pauses();
    let pauseFrames = 0, openInPause = 0, voiced = 0, closedVoiced = 0;
    for (let f = 0; f + 1 < levels.length; f++) {
      if (paused[f + 1]) {
        pauseFrames++;
        if (frames[f]!.shape !== 'closed') openInPause++;
      }
      if (levels[f + 1]! > -45) {
        voiced++;
        if (frames[f]!.shape === 'closed' && frames[f]!.viseme !== 'MBP') closedVoiced++;
      }
    }
    expect(openInPause / pauseFrames).toBeLessThan(0.01);
    expect(closedVoiced / voiced).toBeLessThan(0.045);
  });

  it('with its loudness, shuts the mouth through every run of two or more frames at or under -50 dBFS, inside a phrase too', () => {
    const frames = framesOf(withLevels);
    const low = (f: number): boolean => f >= 0 && f < levels.length && levels[f]! <= -50;
    let runs = 0;
    // Frame f shows the sound of frame f + 1 (the track's lead).
    for (let f = 0; f + 1 < levels.length; f++) {
      if (!low(f + 1) || !(low(f) || low(f + 2))) continue;
      runs++;
      expect(frames[f]!.shape, `frame ${f} (${levels[f + 1]!.toFixed(1)} dBFS)`).toBe('closed');
    }
    expect(runs).toBeGreaterThan(500);
    // And in the middle of a word too: a dip in the loudness of one word's span shuts it there, and not round it.
    const word = words.findIndex((w) => w.end - w.start > 0.4);
    const [a, b] = mouthFrames(words[word]!.start, words[word]!.end);
    const dipped = Float32Array.from(levels);
    const mid = Math.round((a + b) / 2);
    for (const f of [mid, mid + 1, mid + 2]) dipped[f + 1] = -60;
    const track = framesOf(planMouth(words, {levels: dipped}));
    for (const f of [mid, mid + 1, mid + 2]) expect(track[f]!.shape, `frame ${f}`).toBe('closed');
    expect(track.slice(a, b + 1).some((mouth) => mouth.shape !== 'closed')).toBe(true);
  });

  it('closes the lips in every word with an m, b or p, also one the take squeezes into a few frames', () => {
    for (const [mode, track] of MODES) {
      const frames = framesOf(track);
      for (const w of track.words) {
        if (!syllablesOf(w.text).some((u) => u.onset === 'MBP' || u.coda === 'MBP')) continue;
        const a = mouthFrame(track, w.start);
        const b = mouthFrame(track, w.spokenEnd);
        const closed = frames.slice(Math.max(0, a - 2), b + 3).some((m) => m.shape === 'closed' && m.viseme === 'MBP');
        expect(closed, `${mode}: "${w.text}" frames ${a}..${b}`).toBe(true);
      }
    }
    // "Subscribe" said in a tenth of a second, inside a phrase: its b still closes the lips.
    const squeezed = planMouth([{text: 'Please', start: 1, end: 1.3}, {text: 'Subscribe', start: 1.35, end: 1.45}, {text: 'today.', start: 1.5, end: 1.9}]);
    const said = framesOf(squeezed, 80);
    const [a, b] = [mouthFrame(squeezed, 1.35), mouthFrame(squeezed, 1.45)];
    expect(said.slice(a - 2, b + 3).some((m) => m.shape === 'closed' && m.viseme === 'MBP')).toBe(true);
  });

  it('names the word being said, and the phrases with their questions', () => {
    const frames = framesOf(fromWords);
    const said = new Set(frames.map((m) => m.word).filter((w): w is number => w !== null));
    expect(said.size).toBeGreaterThan(0.95 * fromWords.words.length);
    expect(fromWords.phrases.some((ph) => ph.question)).toBe(true);
    expect(fromWords.words[fromWords.phrases.find((ph) => ph.question)!.last]!.text.endsWith('?')).toBe(true);
    for (const ph of fromWords.phrases) expect(ph.to).toBeGreaterThanOrEqual(ph.from);
  });

  it('says which syllable of the word is being said, where each word\'s stress falls, and where its sentences end', () => {
    const frames = framesOf(fromWords);
    for (const m of frames) {
      if (m.syllable === null) continue;
      expect(m.word).not.toBeNull();
      expect(m.syllable).toBeGreaterThanOrEqual(0);
      expect(m.syllable).toBeLessThan(Math.max(1, syllablesOf(fromWords.words[m.word!]!.text).length));
    }
    expect(new Set(frames.map((m) => m.syllable)).size).toBeGreaterThan(3);
    // the stress: the first wide-open syllable of a word that is not small, else its first
    const [inside] = planMouth([{text: 'inside', start: 1, end: 1.5}]).words;
    expect(inside!.stressAt).toBeGreaterThan(1.2);
    const [server] = planMouth([{text: 'server', start: 1, end: 1.5}]).words;
    expect(server!.stressAt).toBe(1);
    for (const w of fromWords.words) {
      expect(w.stressAt).toBeGreaterThanOrEqual(w.start);
      expect(w.stressAt).toBeLessThan(Math.max(w.start + 1e-9, w.spokenEnd + 0.5));
    }
    // sentences: the hook is a question, then statements
    const s = fromWords.sentences;
    expect(s[0]!.end).toBe('?');
    expect(fromWords.words[s[0]!.last]!.text).toBe('database?');
    expect(s.filter((x) => x.end === '.').length).toBeGreaterThan(20);
    for (let i = 1; i < s.length; i++) expect(s[i]!.first).toBe(s[i - 1]!.last + 1);
    // mouthFrame is the clock the track runs on: a word's first frame shows its first sound
    const w = fromWords.words[10]!;
    expect(mouthFrame(fromWords, w.start)).toBe(Math.ceil((w.start - 0.02) * FPS - 1.5));
    expect(frames[mouthFrame(fromWords, w.start)]!.word).toBe(10);
  });

  it('turns toward the next shape on the last frame of a shape, never toward a closed mouth', () => {
    const frames = framesOf(fromWords);
    let toward = 0;
    for (let f = 1; f + 1 < frames.length; f++) {
      const m = frames[f]!;
      if (!m.toward) continue;
      toward++;
      expect(m.shape).not.toBe('closed');
      expect(m.toward.shape).not.toBe('closed');
      expect(m.toward.shape).not.toBe(m.shape);
      expect([frames[f - 1]!.shape, frames[f + 1]!.shape]).toContain(m.toward.shape);
    }
    expect(toward).toBeGreaterThan(100);
  });

  it('is closed throughout for no words, and survives words without letters or with broken times', () => {
    const none = planMouth([]);
    for (let f = -5; f < 50; f++) expect(mouthAt(none, f).shape).toBe('closed');
    const odd = planMouth([
      {text: '—', start: 0.5, end: 0.6},
      {text: 'hello', start: Number.NaN, end: 0.4},
      {text: 'there.', start: 1, end: 0.9},
      {text: 'नमस्ते', start: 1.5, end: 2.1},
      {text: 'మీరు', start: 2.3, end: 2.8},
    ]);
    const frames = Array.from({length: 120}, (_, f) => mouthAt(odd, f));
    expect(frames.every((m) => Number.isFinite(m.open))).toBe(true);
    expect(frames.some((m) => m.shape !== 'closed')).toBe(true);
  });

  it('plans a three-minute take quickly enough to build once per render tab', () => {
    const t0 = performance.now();
    planMouth(words, {levels});
    expect(performance.now() - t0).toBeLessThan(400);
  });
});

describe('levels', () => {
  it('measures each frame\'s loudness in dBFS, with silence at the floor', () => {
    const rate = 48000;
    const samples = new Float32Array(rate);
    for (let i = rate / 2; i < rate; i++) samples[i] = Math.sin((2 * Math.PI * 440 * i) / rate);
    const out = levelsOf(samples, rate, 30);
    expect(out).toHaveLength(30);
    expect(out[0]).toBe(FLOOR_DB);
    expect(out[20]!).toBeCloseTo(-3.01, 1);
  });

  it('carries the levels as one character a frame, within 0.75 dB', () => {
    const values = [0, -0.4, -12.3, -45, -55.2, -89.9, -90, -140, Number.NaN];
    const text = encodeLevels(values);
    expect(text).toHaveLength(values.length);
    const back = decodeLevels(text);
    values.forEach((v, i) => expect(Math.abs(back[i]! - Math.min(0, Math.max(FLOOR_DB, Number.isFinite(v) ? v : FLOOR_DB)))).toBeLessThanOrEqual(0.75));
    expect(decodeLevels(fixture.levels)).toHaveLength(fixture.frames);
  });
});

describe('the module', () => {
  it('is pure and runs in the browser: no Node API, no clock, no randomness, no timers', () => {
    const source = fs.readFileSync('src/video/cast/lipsync.ts', 'utf8');
    for (const banned of [/from 'node:/, /require\(/, /Math\.random/, /\bDate\b/, /setTimeout|setInterval/, /process\./]) expect(source).not.toMatch(banned);
  });
});
