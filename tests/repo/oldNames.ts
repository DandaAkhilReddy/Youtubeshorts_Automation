/**
 * Whether a text names the channel as it was named before, or the mascot it had, told by fingerprints
 * alone (tests/repo/names.test.ts says how), so that no file that checks for the names has to write them.
 */
import crypto from 'node:crypto';

/** sha256 of the old names: the channel's as one word and as two; the mascot's name alone, and joined to its title on either side. */
const GONE = new Set([
  'c7f998189581161d93d81f350b3edfecb190dd0a402430bf7333725cf907b526',
  '88f1a346e966cf6b5c361ed1365af801ba8c24de1321375ea087eb683c34a645',
  'e4d916fa9d2e6d4c0d993976bd68952dd00add15ca1289b32750280b3f3cd45f',
  'b6a54623490108f12ac9a8fa5fb236d457c9d0d74f9acf83479b92439f6c1210',
  'ef2a1455ad37d5cd7d73c4e7bf9b6941358208d274114bd1a518b96d1d4ee53b',
  'a6782e39fd0acb5d2a36b3a5610b088beb5ca0bd7ed9c75aada55ea08197d22d',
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
