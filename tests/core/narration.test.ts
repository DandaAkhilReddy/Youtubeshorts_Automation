import {describe, expect, it} from 'vitest';
import {DELIVERY_TAGS, DELIVERY_TAG_NAMES, codePointLength, isDeliveryTag, parseNarration, pauseSecondsOf, splitWords, tagPauses} from '../../src/core/narration';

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

describe('parseNarration, of a narration with delivery tags', () => {
  const ENDING = '[thoughtful] {order}Order forty two came back in two seconds. [pause] {where}Where... did those seconds go? [long pause]';

  it('speaks the text without its tags, and sends it to the voice with them where they were written', () => {
    const parsed = parseNarration(ENDING);
    expect(parsed.text).toBe('Order forty two came back in two seconds. Where... did those seconds go?');
    expect(parsed.request).toBe('[thoughtful] Order forty two came back in two seconds. [pause] Where... did those seconds go? [long pause]');
    expect(parsed.tags.map((tag) => tag.name)).toEqual(['thoughtful', 'pause', 'long pause']);
    expect(parsed.tagProblems).toEqual([]);
    // Each spoken character is where `requestAt` says in what is sent, and the list ends with the length of what is sent.
    const spoken = Array.from(parsed.text);
    const sent = Array.from(parsed.request);
    spoken.forEach((char, index) => expect(sent[parsed.requestAt[index]!], `${index}`).toBe(char));
    expect(parsed.requestAt).toHaveLength(spoken.length + 1);
    expect(parsed.requestAt.at(-1)).toBe(sent.length);
  });

  it('moves no cue: a marker points at the spoken word after it, written before the tags or after them', () => {
    for (const narration of [ENDING, ENDING.replace('[pause] {where}', '{where}[pause] '), ENDING.replace('[thoughtful] {order}', '{order}[thoughtful] ')]) {
      const parsed = parseNarration(narration);
      expect(parsed.text.slice(parsed.cues.order!), narration).toMatch(/^Order forty two/);
      expect(parsed.text.slice(parsed.cues.where!), narration).toMatch(/^Where\.\.\. did/);
    }
    // And as it was before there were tags: the same narration without them has its cues at the same places.
    const plain = parseNarration(ENDING.replace(/\[[^\]]*\] ?/gu, ''));
    expect(plain.text).toBe(parseNarration(ENDING).text);
    expect(plain.cues).toEqual(parseNarration(ENDING).cues);
  });

  it('is what it was for a narration without tags: what is sent is what is spoken', () => {
    const parsed = parseNarration('Requests hit the {lb}load balancer, which {fan}spreads them.');
    expect(parsed.request).toBe(parsed.text);
    expect(parsed.requestAt).toEqual(Array.from({length: codePointLength(parsed.text) + 1}, (_, index) => index));
    expect(parsed.tags).toEqual([]);
    expect(parsed.tagProblems).toEqual([]);
  });

  it('places each tag at the spoken character after it, and gives a pause tag its seconds: before the first word, within, or after the last', () => {
    const parsed = parseNarration(ENDING);
    expect(parsed.tags.map((tag) => tag.at)).toEqual([0, parsed.cues.where, codePointLength(parsed.text)]);
    expect(tagPauses(parsed)).toEqual({before: 0, within: 0.5, after: 1.1});
    expect(tagPauses(parseNarration('[pause] Start, [curious] then on.'))).toEqual({before: 0.5, within: 0, after: 0});
    expect(DELIVERY_TAG_NAMES).toEqual(['pause', 'long pause', 'curious', 'thoughtful', 'excited', 'warmly', 'calm', 'serious']);
    expect([pauseSecondsOf('pause'), pauseSecondsOf('long pause'), pauseSecondsOf('curious'), pauseSecondsOf('laughs')]).toEqual([0.5, 1.1, 0, 0]);
    expect(isDeliveryTag('long pause')).toBe(true);
    expect(isDeliveryTag('Long Pause')).toBe(false);
    expect(Object.keys(DELIVERY_TAGS)).toEqual(DELIVERY_TAG_NAMES);
  });

  it('reports what is wrong with a tag: unknown, in a cue marker, running words together, or a bracket that closes none', () => {
    expect(parseNarration('a [laughs] b [Pause] c').tagProblems).toEqual([
      {kind: 'unknown', tag: '[laughs]'},
      {kind: 'unknown', tag: '[Pause]'},
    ]);
    // Never spoken, whatever is in the brackets: the validator refuses it before anything is sent.
    expect(parseNarration('a [laughs] b').text).toBe('a b');
    expect(parseNarration('{lb[pause]} x').tagProblems).toEqual([{kind: 'in-marker', tag: '[pause]'}]);
    expect(parseNarration('[pa{x}use] y').tagProblems).toEqual([{kind: 'in-marker', tag: '[pa{x}use]'}]);
    expect(parseNarration('know[pause]ledge is power').tagProblems).toEqual([{kind: 'joins', tag: '[pause]', said: 'know[pause]ledge'}]);
    expect(parseNarration('know?[pause]Next').tagProblems).toEqual([{kind: 'joins', tag: '[pause]', said: 'know?[pause]Next'}]);
    expect(parseNarration('open [pause and more').tagProblems).toEqual([{kind: 'unclosed', fragment: '[pause and more'}]);
    expect(parseNarration('stray ] bracket').tagProblems).toEqual([{kind: 'unclosed', fragment: ']'}]);
    // With a space on one side or the other, or at either end, a tag runs nothing together, nor do two written together.
    for (const fine of ['go? [long pause]', 'word[pause] next', 'word [pause]next', '[curious][pause] Start', 'know?[long pause]']) expect(parseNarration(fine).tagProblems, fine).toEqual([]);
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
