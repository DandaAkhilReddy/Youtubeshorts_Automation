/**
 * The caption track uploaded with each video (by hand, for now): lines that read exactly as the narration was typed,
 * cut where a reader would pause.
 */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {LANGUAGES} from '../../src/core/languages';
import {parseNarration} from '../../src/core/narration';
import {buildCues} from '../../src/core/srt';
import {storyboardSchema, type Storyboard} from '../../src/core/storyboard';
import {estimateTiming, type VoiceTiming} from '../../src/core/timing';

const ROOT = path.resolve(__dirname, '../..');

/** Every storyboard of the channel and every fixture, by file name. */
const storyboards = (): Array<[string, Storyboard]> =>
  [path.join(ROOT, 'content', 'storyboards'), path.join(ROOT, 'tests', 'fixtures')].flatMap((dir) =>
    fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => [name, storyboardSchema.safeParse(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')))] as const)
      .filter(([, parsed]) => parsed.success)
      .map(([name, parsed]) => [name, parsed.data!] as [string, Storyboard]),
  );

/** One scene of narration whose words are said one after another, `step` seconds apart, from second 1. */
const spoken = (text: string, step = 0.3): VoiceTiming => {
  const words = text.split(' ').map((word, index) => ({text: word, start: 1 + index * step, end: 1 + index * step + step * 0.8}));
  return {language: 'en', source: 'tts', scenes: [{start: 1, end: words[words.length - 1]!.end, cueTimes: {}, words}]};
};
const lines = (text: string): string[] => buildCues(spoken(text)).map((cue) => cue.text);

describe('the caption track: where a line ends', () => {
  it('cuts a sentence too long for one line where a reader would pause', () => {
    // From the channel's storyboards, as the track used to cut them: "Thousands of requests land on the same /
    // machine, the CPU maxes out, and it dies.", "The first request goes to server one, the / second to server two,
    // the third to server / three.", "Three MCP servers are joining your AI app, / and none of them can read your
    // whole / conversation.".
    expect(lines('Thousands of requests land on the same machine, the CPU maxes out, and it dies.')).toEqual([
      'Thousands of requests land',
      'on the same machine,',
      'the CPU maxes out, and it dies.',
    ]);
    expect(lines('The first request goes to server one, the second to server two, the third to server three.')).toEqual([
      'The first request goes to server one,',
      'the second to server two,',
      'the third to server three.',
    ]);
    expect(lines('Three MCP servers are joining your AI app, and none of them can read your whole conversation.')).toEqual([
      'Three MCP servers are joining your AI app,',
      'and none of them can read',
      'your whole conversation.',
    ]);
    expect(lines('The host sends it to your MCP server, and a grader checks it against what you expect.')).toEqual([
      'The host sends it to your MCP server,',
      'and a grader checks it',
      'against what you expect.',
    ]);
    // Not a scrap of a clause on its own ("spread / their data."), nor a quantity torn from its noun ("two / more").
    expect(lines('It is how Dynamo, Cassandra and most caches spread their data.')).toEqual(['It is how Dynamo, Cassandra', 'and most caches spread their data.']);
    expect(lines('The leader appends two more entries and sends them out.')).toEqual(['The leader appends two more entries', 'and sends them out.']);
  });

  it('keeps a sentence that fits on one line whole, and starts every sentence on a line of its own', () => {
    expect(lines('Remember: one host, one client per server.')).toEqual(['Remember: one host, one client per server.']);
    expect(lines('Your LLM has never called an MCP server. Not once. It only writes text.')).toEqual([
      'Your LLM has never called an MCP server.',
      'Not once.',
      'It only writes text.',
    ]);
  });

  it('cuts a line that would be up longer than 4.5 s, even when it is short', () => {
    // Said slowly: a word a second.
    const cues = buildCues(spoken('Now suppose server two crashes and nobody notices.', 1));
    expect(cues.length).toBeGreaterThan(1);
    // A word a second: a line holds no more than four, the last ending 0.8 s after it starts.
    for (const cue of cues) expect(cue.text.split(' ').length).toBeLessThanOrEqual(4);
  });

  it('cuts a Hindi sentence after a postposition, not before it', () => {
    const hindi = (text: string): string[] => buildCues({...spoken(text), language: 'hi'}).map((cue) => cue.text);
    for (const line of hindi('Balancer हर server को health checks भेजता रहता है।')) expect(line.split(' ')[0]).not.toBe('को');
    expect(hindi('Balancer हर server को health checks भेजता रहता है।')).toEqual(['Balancer हर server को', 'health checks भेजता रहता है।']);
  });

  /** Words a line of English must not end on when its sentence goes on: the phrase they open is cut in two. */
  const OPENERS = new Set('a an the this that these those my your our their its every each some any no of to in on at for with from by into as than and or but so because which who when where while if is are was were can could will would should must not never only more most'.split(' '));

  it.each(storyboards().filter(([, storyboard]) => storyboard.scenes.every((scene) => scene.narration.en !== undefined)))(
    'reads %s in English line by line as it was written, every line ending where a phrase does',
    (_name, storyboard) => {
      const timing = estimateTiming(storyboard, 'en', 0.9);
      const cues = buildCues(timing);
      expect(cues.map((cue) => cue.text).join(' ')).toBe(storyboard.scenes.map((scene) => parseNarration(scene.narration.en!).text).join(' '));
      for (const cue of cues) {
        const words = cue.text.split(' ');
        const last = words[words.length - 1]!;
        if (/[.?!]$/u.test(last)) continue;
        const what = `"${cue.text}"`;
        // Not one word alone from a sentence that goes on.
        expect(words.length, what).toBeGreaterThan(1);
        // A line that ends on a comma ends a clause ("If either replica had said no,").
        if (!/[,;:]$/u.test(last)) expect(OPENERS.has(last.toLowerCase()), what).toBe(false);
      }
    },
  );

  it.each(storyboards())('holds every word of %s in every language it is narrated in, as typed, in lines of at most 42 characters', (_name, storyboard) => {
    for (const language of LANGUAGES.filter((language) => storyboard.scenes.every((scene) => scene.narration[language] !== undefined))) {
      const cues = buildCues(estimateTiming(storyboard, language));
      expect(cues.map((cue) => cue.text).join(' '), language).toBe(storyboard.scenes.map((scene) => parseNarration(scene.narration[language]!).text).join(' '));
      for (const cue of cues) if (cue.text.includes(' ')) expect(Array.from(cue.text).length, `${language} "${cue.text}"`).toBeLessThanOrEqual(42);
    }
  });
});
