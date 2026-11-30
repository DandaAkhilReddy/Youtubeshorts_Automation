import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import type {Storyboard} from '../../src/core/storyboard';
import {storyboardLanguages, validateStoryboard} from '../../src/core/validate';

const load = (): Storyboard => JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')) as Storyboard;
const errors = (input: unknown): string[] => validateStoryboard(input).issues.filter((issue) => issue.level === 'error').map((issue) => `${issue.path}: ${issue.message}`);

/** The first scene's visual, as the diagram the sample storyboard is known to open with. */
const firstDiagram = (storyboard: Storyboard) => {
  const visual = storyboard.scenes[0]!.visual;
  if (visual.type !== 'diagram') throw new Error('sample storyboard should open with a diagram');
  return visual;
};

describe('validateStoryboard', () => {
  it('accepts the sample storyboard in all three languages', () => {
    const result = validateStoryboard(load());
    expect(errors(load())).toEqual([]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(storyboardLanguages(result.storyboard)).toEqual(['en', 'hi', 'te']);
  });

  it('rejects unknown fields instead of silently dropping them', () => {
    const storyboard = load() as Storyboard & {extra?: string};
    storyboard.extra = 'typo';
    expect(validateStoryboard(storyboard).ok).toBe(false);
  });

  it('requires every cue used by a step to exist in every language', () => {
    const storyboard = load();
    storyboard.scenes[0]!.narration.hi = storyboard.scenes[0]!.narration.hi!.replace('{flood}', '');
    expect(errors(storyboard).join('\n')).toMatch(/scenes\[0\]\.narration\.hi.*cue "flood"/);
  });

  it('requires a language to be present in every scene once it is used in one', () => {
    const storyboard = load();
    delete storyboard.scenes[2]!.narration.te;
    expect(errors(storyboard).join('\n')).toMatch(/scenes\[2\]\.narration\.te/);
  });

  it('rejects a message that travels where there is no arrow', () => {
    const storyboard = load();
    firstDiagram(storyboard).edges = [];
    expect(errors(storyboard).join('\n')).toMatch(/no edge between/);
  });

  it('rejects a node that is not placed in rows and a row entry that is not a node', () => {
    const storyboard = load();
    firstDiagram(storyboard).rows = [['users'], ['ghost']];
    const found = errors(storyboard).join('\n');
    expect(found).toMatch(/"ghost", which is not a node/);
    expect(found).toMatch(/node "app" is missing from rows/);
  });

  it('rejects duplicate cue markers and broken markers', () => {
    const storyboard = load();
    storyboard.scenes[0]!.narration.en = '{one}One {one}server. {flood}Flood {dies}dies {Oops}.';
    const found = errors(storyboard).join('\n');
    expect(found).toMatch(/\{one\} appears more than once/);
    expect(found).toMatch(/broken cue marker/);
  });

  it('rejects narration that cannot fit in 59 seconds', () => {
    const storyboard = load();
    for (const scene of storyboard.scenes) scene.narration.en = `${scene.narration.en} ${'This sentence is padding. '.repeat(6)}`;
    expect(errors(storyboard).join('\n')).toMatch(/English narration is estimated at \d+s/);
  });

  it('warns when a step is cued after the last word of a scene that is not the last', () => {
    const warnings = (storyboard: Storyboard): string[] =>
      validateStoryboard(storyboard).issues.filter((issue) => issue.level === 'warning').map((issue) => `${issue.path}: ${issue.message}`);
    expect(warnings(load()).join('\n')).not.toMatch(/after the last word|@end/);

    const trailing = load();
    firstDiagram(trailing).steps!.push({at: 'tail', do: 'pulse', ids: [firstDiagram(trailing).nodes[0]!.id]});
    for (const language of ['en', 'hi', 'te'] as const) trailing.scenes[0]!.narration[language] = `${trailing.scenes[0]!.narration[language]!.replace(/[.?!।]\s*$/u, '')}{tail}.`;
    expect(warnings(trailing).filter((w) => /\{tail\} comes after the last word/.test(w))).toHaveLength(3);
    expect(validateStoryboard(trailing).ok).toBe(true);

    const atEnd = load();
    firstDiagram(atEnd).steps!.push({at: '@end', do: 'pulse', ids: [firstDiagram(atEnd).nodes[0]!.id]});
    expect(warnings(atEnd).join('\n')).toMatch(/scenes\[0\]\.visual\.steps\[\d+\]: a step at "@end"/);

    // The last scene holds until the video ends, so late cues are fine there.
    const lastScene = load();
    const last = lastScene.scenes.at(-1)!;
    if (last.visual.type !== 'diagram') throw new Error('sample storyboard should end with a diagram');
    last.visual.steps = [...(last.visual.steps ?? []), {at: '@end', do: 'pulse', ids: [last.visual.nodes[0]!.id]}];
    expect(warnings(lastScene).join('\n')).not.toMatch(/@end/);
  });

  it('rejects on-screen text the bundled fonts cannot draw, wherever it appears', () => {
    const arrow = load();
    firstDiagram(arrow).nodes[0]!.label = 'Users →';
    expect(errors(arrow).join('\n')).toMatch(/scenes\[0\]\.visual\.nodes\[0\]\.label: "Users →" contains "→", which the video's fonts cannot draw/);

    const emoji = load();
    emoji.hook = 'Fast ⚡ cache';
    firstDiagram(emoji).steps!.push({at: '@start', do: 'note', text: 'ठीक है'});
    const found = errors(emoji).join('\n');
    expect(found).toMatch(/hook: "Fast ⚡ cache" contains "⚡"/);
    expect(found).toMatch(/steps\[\d+\]\.text: "ठीक है" contains/);

    // Accented Latin letters and typographic punctuation are in the fonts.
    const fine = load();
    fine.title = 'Café “Load” – 50% off';
    firstDiagram(fine).nodes[0]!.sub = 'p99 ≤ 20ms'.replace('≤', '<');
    expect(errors(fine)).toEqual([]);
    // Narration may be in Hindi and Telugu script: captions have a face for each.
    expect(errors(load())).toEqual([]);
  });

  it('rejects narration with a character no face of the captions can draw, in any language, each named as it is drawn', () => {
    /** The errors on the first scene's narration in `language`, with `text` said after it. */
    const said = (language: 'en' | 'hi' | 'te', text: string): string[] => {
      const storyboard = load();
      storyboard.scenes[0]!.narration[language] = `${storyboard.scenes[0]!.narration[language]} ${text}`;
      return errors(storyboard).filter((error) => error.startsWith(`scenes[0].narration.${language}:`));
    };
    expect(said('en', 'Latency ⟶ grows like √ n, and ⟶ again.')).toEqual([
      'scenes[0].narration.en: the narration has "⟶", "√", which no font of the captions can draw and the voice reads unpredictably. Say them in words: narration uses Latin, Devanagari and Telugu letters and common punctuation only.',
    ]);
    // A flag and emoji joined by a zero-width joiner are one character each, as the browser draws them.
    expect(said('te', 'India 🇮🇳 లో 👨‍💻 developers ≈ ఎక్కువ.').join('\n')).toMatch(/the narration has "🇮🇳", "👨‍💻", "≈", which/);
    expect(said('hi', 'Error ✓ नहीं, 中 भी नहीं।').join('\n')).toMatch(/the narration has "✓", "中", which/);
    // Accented letters, typographic punctuation and rupees are in Anek Latin; Hindi and Telugu, with their joiners, in
    // their own faces.
    expect(said('en', 'Café “load” – about ₹20… or Erdős’s.')).toEqual([]);
    expect(said('hi', 'सर्वर‌में ₹५०० का bill आया।')).toEqual([]);
    expect(said('te', 'సర్వర్‌కి request వెళ్తుంది.')).toEqual([]);
  });

  it('takes a letter typed with a combining mark for the letter where a caption face draws it so, and says what to type for one that stands for what a face draws', () => {
    /** The errors on the first scene's narration in `language`, with `text` said after it. */
    const said = (language: 'en' | 'hi' | 'te', text: string): string[] => {
      const storyboard = load();
      storyboard.scenes[0]!.narration[language] = `${storyboard.scenes[0]!.narration[language]} ${text}`;
      return errors(storyboard).filter((error) => error.startsWith(`scenes[0].narration.${language}:`)).map((error) => error.slice(error.indexOf(': ') + 2));
    };
    // Chrome draws "e" and a combining acute in the caption faces as their "\u00e9", as wide (measured in Chrome), and
    // so every letter of Latin-1, which the faces keep in the file of the plain letters.
    expect(said('en', 'A cafe\u0301 for Sen\u0303or Ruiz, nai\u0308ve but sure.')).toEqual([]);
    expect(said('hi', 'cafe\u0301 \u092e\u0947\u0902 \u0915\u093c\u0949\u092b\u093c\u0940\u0964')).toEqual([]);
    // "\u0151" is in another file of Anek Latin than "o", and the Angstrom sign in none: Chrome draws them in a font of
    // the machine. The writer is told what to type, as for a hyphen the faces do not have.
    expect(said('en', 'Erdo\u030bs said so, in \u212b.')).toEqual([
      'the narration has "o\u030b" (U+006F U+030B), which no font of the captions can draw: type "\u0151" (U+0151), the same letter as the faces have it, in its place.',
      'the narration has "\u212b" (U+212B), which no font of the captions can draw: type "\u00c5" (U+00C5), the same letter as the faces have it, in its place.',
    ]);
    expect(said('en', 'A real\u2011time feed, and a real\u2010time one.')).toEqual([
      'the narration has "\u2011" (U+2011), which no font of the captions can draw: type a plain hyphen, "-", in its place.',
      'the narration has "\u2010" (U+2010), which no font of the captions can draw: type a plain hyphen, "-", in its place.',
    ]);
    expect(said('en', 'A real\u2011time feed \u27f6 fast.')).toEqual([
      'the narration has "\u2011" (U+2011), which no font of the captions can draw: type a plain hyphen, "-", in its place.',
      'the narration has "\u27f6", which no font of the captions can draw and the voice reads unpredictably. Say it in words: narration uses Latin, Devanagari and Telugu letters and common punctuation only.',
    ]);
  });

  it('allows at most four rows of four boxes', () => {
    const tall = load();
    const visual = firstDiagram(tall);
    const extra = ['r1', 'r2', 'r3'];
    visual.nodes.push(...extra.map((id) => ({id, kind: 'server' as const, label: id})));
    visual.rows = [...visual.rows, ...extra.map((id) => [id])];
    expect(visual.rows.length).toBeGreaterThan(4);
    expect(errors(tall).join('\n')).toMatch(/scenes\[0\]\.visual\.rows/);
  });

  it('follows a ring through its steps: adding a node that is already there is flagged, re-adding one that left is not', () => {
    const warningsOf = (steps: Array<Record<string, unknown>>): string[] => {
      const storyboard = load();
      storyboard.scenes[0]!.visual = {
        type: 'ring',
        nodes: [
          {id: 'a', label: 'A', pos: 0},
          {id: 'b', label: 'B', pos: 120},
          {id: 'c', label: 'C', pos: 240, hidden: true},
        ],
        steps: steps as never,
      };
      storyboard.scenes[0]!.narration = {en: 'A ring of caches, long enough to be a scene of its own for this check.', hi: 'रिंग।', te: 'రింగ్.'};
      return validateStoryboard(storyboard).issues.filter((issue) => issue.level === 'warning' && issue.path.startsWith('scenes[0].visual')).map((issue) => issue.message);
    };
    expect(warningsOf([{at: '@start', do: 'add', node: 'c'}])).toEqual([]);
    expect(warningsOf([{at: '@start', do: 'add', node: 'a'}]).join('\n')).toMatch(/node "a" is already on the ring/);
    expect(warningsOf([{at: '@start', do: 'remove', node: 'a'}, {at: '@50%', do: 'add', node: 'a'}])).toEqual([]);
    expect(warningsOf([{at: '@start', do: 'add', node: 'c'}, {at: '@50%', do: 'add', node: 'c'}]).join('\n')).toMatch(/node "c" is already on the ring/);
  });

  it('follows a log through its steps and flags entries that are not there', () => {
    const warningsOf = (steps: Array<Record<string, unknown>>, capacity = 4): string[] => {
      const storyboard = load();
      storyboard.scenes[0]!.visual = {
        type: 'log',
        lanes: [
          {id: 'l', label: 'Leader'},
          {id: 'f', label: 'Follower'},
        ],
        capacity,
        steps: steps as never,
      };
      storyboard.scenes[0]!.narration = {en: 'Two logs side by side, long enough to be a scene of its own for this check.', hi: 'लॉग।', te: 'లాగ్.'};
      return validateStoryboard(storyboard).issues.filter((issue) => issue.level === 'warning' && issue.path.startsWith('scenes[0].visual')).map((issue) => issue.message);
    };
    const append = (lane: string, text: string) => ({at: '@start', do: 'append', lane, text});
    const healthy = [append('l', 'a'), append('l', 'b'), {at: '@start', do: 'replicate', from: 'l', to: ['f']}, {at: '@start', do: 'commit', index: 2}, {at: '@start', do: 'read', lane: 'f', index: 3}];
    expect(warningsOf(healthy)).toEqual([]);

    expect(warningsOf([append('l', 'a'), append('l', 'b'), append('l', 'c'), append('l', 'd'), append('l', 'e')]).join('\n')).toMatch(/lane "l" already holds 4 entries, so this one is dropped/);
    expect(warningsOf([append('l', 'a'), {at: '@start', do: 'commit', index: 3}]).join('\n')).toMatch(/no lane holds more than 1 entries at this point/);
    expect(warningsOf([append('l', 'a'), {at: '@start', do: 'truncate', lane: 'l', count: 2}]).join('\n')).toMatch(/lane "l" holds 1 entries at this point, fewer than the 2 this step drops/);
    expect(warningsOf([append('l', 'a'), {at: '@start', do: 'read', lane: 'f', index: 3}]).join('\n')).toMatch(/lane "f" holds 0 entries at this point, so there is nothing to read at position 3/);
    // A lane that is down receives nothing, so there is nothing to commit on it afterwards.
    const lost = [append('l', 'a'), append('l', 'b'), {at: '@start', do: 'fail', lane: 'f'}, {at: '@start', do: 'replicate', from: 'l', to: ['f']}, {at: '@start', do: 'read', lane: 'f', index: 2}];
    expect(warningsOf(lost).join('\n')).toMatch(/lane "f" holds 0 entries/);
  });

  it('warns about cue markers that no step uses', () => {
    const storyboard = load();
    storyboard.scenes[0]!.narration.en = `${storyboard.scenes[0]!.narration.en} {unused}Extra.`;
    storyboard.scenes[0]!.narration.hi = `${storyboard.scenes[0]!.narration.hi} {unused}और।`;
    storyboard.scenes[0]!.narration.te = `${storyboard.scenes[0]!.narration.te} {unused}ఇంకా.`;
    const result = validateStoryboard(storyboard);
    expect(result.issues.some((issue) => issue.level === 'warning' && issue.message.includes('{unused}'))).toBe(true);
  });
});
