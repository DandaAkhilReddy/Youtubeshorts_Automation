/**
 * Whether a text names the channel or its owner's handle as they were named before 14 December, told by fingerprints
 * alone (tests/repo/names.test.ts says how), so that no file that checks for the names has to write them.
 */
import crypto from 'node:crypto';

/** sha256 of the old names: each as one word, and each pair of its words as two words. */
const GONE = new Set([
  'c7f998189581161d93d81f350b3edfecb190dd0a402430bf7333725cf907b526',
  '695345f1e8083239041acdc226764c6391aae83d63b28f670fae3b782e46b0c2',
  '88f1a346e966cf6b5c361ed1365af801ba8c24de1321375ea087eb683c34a645',
  '6b73ca4135ae3eb11a947894ceadd8923728e02a74d7fa79a607c5f4ec450038',
  '623fed2f1fc5a0d590428ce9043d96bcb518a61832616c716fe00ff984d5736e',
]);

const sha = (text: string): string => crypto.createHash('sha256').update(text).digest('hex');
const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0);

/** Where in `text` an old name is, as "word" or "word word" fingerprints that match: empty when it says none. */
export function oldNamesIn(text: string): string[] {
  const words = wordsOf(text);
  const found: string[] = [];
  const seen = new Map<string, string>();
  const hashed = (key: string): string => {
    let value = seen.get(key);
    if (value === undefined) {
      value = sha(key);
      seen.set(key, value);
    }
    return value;
  };
  words.forEach((word, index) => {
    if (GONE.has(hashed(word))) found.push(hashed(word).slice(0, 12));
    const next = words[index + 1];
    if (next !== undefined && GONE.has(hashed(`${word} ${next}`))) found.push(hashed(`${word} ${next}`).slice(0, 12));
  });
  return found;
}
