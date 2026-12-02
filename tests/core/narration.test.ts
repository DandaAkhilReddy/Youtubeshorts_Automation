import {describe, expect, it} from 'vitest';
import {codePointLength, parseNarration, splitWords} from '../../src/core/narration';

describe('parseNarration', () => {
  it('strips markers and records where each one points', () => {
    const parsed = parseNarration('Requests hit the {lb}load balancer, which {fan}spreads them.');
    expect(parsed.text).toBe('Requests hit the load balancer, which spreads them.');
    expect(parsed.order).toEqual(['lb', 'fan']);
    expect(Array.from(parsed.text)[parsed.cues.lb!]).toBe('l');
    expect(parsed.text.slice(parsed.cues.fan!)).toMatch(/^spreads/);
  });

  it('points a marker followed by a space at the next spoken character', () => {
    const parsed = parseNarration('before {x} after');
    expect(parsed.text).toBe('before after');
    expect(parsed.text.slice(parsed.cues.x!)).toBe('after');
  });

  it('handles markers at the very start and the very end', () => {
    const parsed = parseNarration('{a}start and end{z}');
    expect(parsed.cues.a).toBe(0);
    expect(parsed.cues.z).toBe(codePointLength(parsed.text));
  });

  it('collapses whitespace and newlines', () => {
    expect(parseNarration('  one\n\n two\t three  ').text).toBe('one two three');
  });

  it('counts offsets in code points for Indic scripts', () => {
    const parsed = parseNarration('మీ app {one}ఒక్క server మీదే ఉంది');
    const chars = Array.from(parsed.text);
    expect(chars.slice(parsed.cues.one!, parsed.cues.one! + 4).join('')).toBe('ఒక్క');
    const hindi = parseNarration('सामने एक {lb}load balancer लगाइए');
    expect(Array.from(hindi.text).slice(hindi.cues.lb!).join('')).toBe('load balancer लगाइए');
  });

  it('reports duplicate and malformed markers', () => {
    expect(parseNarration('{a}one {a}two').duplicates).toEqual(['a']);
    expect(parseNarration('bad {Marker} here').malformed).toEqual(['{Marker}']);
    expect(parseNarration('stray } brace').malformed).toEqual(['}']);
    expect(parseNarration('fine {ok}text').malformed).toEqual([]);
  });
});

describe('splitWords', () => {
  it('returns words with code point ranges', () => {
    const words = splitWords('load balancer లగాइए');
    expect(words.map((w) => w.text)).toEqual(['load', 'balancer', 'లగాइए']);
    expect(words[1]).toMatchObject({start: 5, end: 13});
  });

  it('returns nothing for blank text', () => {
    expect(splitWords('   ')).toEqual([]);
  });
});
