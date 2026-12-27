/**
 * The first sentence of a hook, which a 3-minute Short has to open on a question or a failure with
 * (src/core/validate.ts): a short form written with a full stop does not end it.
 */
import {describe, expect, it} from 'vitest';
import {firstSentence, opensOnAStake} from '../../src/core/validate';

describe('the first sentence of a hook', () => {
  it('runs past the full stop of a short form to the end of the sentence', () => {
    expect(firstSentence('What is MCP, e.g. for your tools? It is a protocol.')).toBe('What is MCP, e.g. for your tools?');
    expect(opensOnAStake(firstSentence('What is MCP, e.g. for your tools? It is a protocol.'))).toBe(true);
    expect(firstSentence('REST vs. MCP: which one do agents need? Both.')).toBe('REST vs. MCP: which one do agents need?');
    expect(firstSentence('One box, i.e. one machine, takes it all. Then more.')).toBe('One box, i.e. one machine, takes it all.');
    expect(firstSentence('Ask Dr. Load about it! Then more.')).toBe('Ask Dr. Load about it!');
  });

  it('still ends at the full stop of an ordinary short word, and at a short form that ends the text', () => {
    expect(firstSentence('Nobody told it. Is that fine?')).toBe('Nobody told it.');
    expect(firstSentence('The answer is no. Why?')).toBe('The answer is no.');
    expect(firstSentence('Pick one: REST vs.')).toBe('Pick one: REST vs.');
    expect(firstSentence('The dogs. Then more.')).toBe('The dogs.');
  });

  it('is what it was for everything else', () => {
    expect(firstSentence('Why does your app crash? Because one server took it all.')).toBe('Why does your app crash?');
    expect(firstSentence('It costs 3.5 cents a call. Then more.')).toBe('It costs 3.5 cents a call.');
    expect(firstSentence('"Is it down?" asks everyone.')).toBe('"Is it down?"');
    expect(firstSentence('One server... and a million users. Guess.')).toBe('One server...');
    expect(firstSentence('Node.js runs on HTTP/1.1 here. Fine.')).toBe('Node.js runs on HTTP/1.1 here.');
    expect(firstSentence('No terminator at all')).toBe('No terminator at all');
  });
});
