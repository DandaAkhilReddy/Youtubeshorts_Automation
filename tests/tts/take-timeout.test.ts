/**
 * How long the request for a take may take before it is given up (src/tts/elevenlabs.ts). The voice service is
 * never called: this is the rule alone.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {storyboardSchema, storyboardV2Schema} from '../../src/core/storyboard';
import {takeTimeoutSeconds} from '../../src/tts/elevenlabs';
import {buildNarrationScript} from '../../src/tts/take';

const characters = (text: string): number => Array.from(text).length;

describe('the request for a take', () => {
  it('is given up after 240 seconds, as it always was, for a narration of up to 1,200 characters', () => {
    for (const count of [1, 600, 900, 1200]) expect(takeTimeoutSeconds(count)).toBe(240);
    // Every 59-second narration of the channel is that short, in every language it has.
    for (const file of fs.readdirSync('content/storyboards')) {
      const storyboard = storyboardSchema.parse(JSON.parse(fs.readFileSync(`content/storyboards/${file}`, 'utf8')));
      for (const language of ['en', 'hi', 'te'] as const) {
        if (storyboard.scenes.some((scene) => scene.narration[language] === undefined)) continue;
        expect(takeTimeoutSeconds(characters(buildNarrationScript(storyboard, language).text)), `${file} ${language}`).toBe(240);
      }
    }
  });

  it('waits a second for every five characters of a longer one: three times as long as it takes to say', () => {
    expect(takeTimeoutSeconds(1201)).toBe(241);
    expect(takeTimeoutSeconds(2450)).toBe(490);
    // The narration of a 3-minute Short is one request of some 2,500 characters (the fixture as lengthened on 20 December 2026).
    const long = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));
    const count = characters(buildNarrationScript(long, 'en').text);
    expect(count).toBe(2547);
    expect(takeTimeoutSeconds(count)).toBe(510);
    // At the 14 to 16 characters a second the voices speak, that is three times the length of the narration, to the
    // second the timeout is rounded up to.
    expect(takeTimeoutSeconds(count) / (count / 15)).toBeCloseTo(3, 2);
  });
});
