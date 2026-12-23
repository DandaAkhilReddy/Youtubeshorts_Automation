/**
 * No two files or folders in one directory have names that differ only by upper and lower case once a source
 * extension is left off. Windows and macOS treat such names as one file. An import of './Captions' found captions.ts
 * there before Captions.tsx, so the Sketch design's captions came out undefined and no frame could be drawn, while
 * Linux and CI saw nothing wrong.
 */
import {execFileSync} from 'node:child_process';
import {describe, expect, it} from 'vitest';

/** The extensions an import may leave off. */
const SOURCE = /\.(?:tsx?|jsx?|mjs|cjs|json)$/;

/** The names that differ only by case within one directory, as sorted groups of paths (git's forward slashes). */
function caseTwins(files: readonly string[]): string[][] {
  // Every entry of every directory: the files git tracks, and the folders on the way to them.
  const entries = new Map<string, Set<string>>();
  const add = (directory: string, name: string): void => {
    const names = entries.get(directory) ?? new Set<string>();
    names.add(name);
    entries.set(directory, names);
  };
  for (const file of files) {
    const parts = file.split('/');
    for (let depth = 0; depth < parts.length; depth++) {
      const name = depth === parts.length - 1 ? parts[depth]!.replace(SOURCE, '') : parts[depth]!;
      add(parts.slice(0, depth).join('/'), name);
    }
  }
  const twins: string[][] = [];
  for (const [directory, names] of entries) {
    const byLower = new Map<string, string[]>();
    for (const name of names) byLower.set(name.toLowerCase(), [...(byLower.get(name.toLowerCase()) ?? []), name]);
    for (const group of byLower.values()) {
      if (group.length > 1) twins.push(group.map((name) => (directory === '' ? name : `${directory}/${name}`)).sort());
    }
  }
  return twins.sort((a, b) => a[0]!.localeCompare(b[0]!));
}

describe('names that differ only by case', () => {
  it('are found between two files, and between a file and a folder, of one directory', () => {
    expect(caseTwins(['a/captions.ts', 'a/Captions.tsx'])).toEqual([['a/Captions', 'a/captions']]);
    expect(caseTwins(['a/Cast/index.ts', 'a/cast.ts'])).toEqual([['a/Cast', 'a/cast']]);
    expect(caseTwins(['README.md', 'readme.md'])).toEqual([['README.md', 'readme.md']]);
  });

  it('are not seen in names that differ by more than case, or that sit in different directories', () => {
    expect(caseTwins(['a/foo.ts', 'a/foo.test.ts', 'a/foo.json', 'a/foo/index.ts'])).toEqual([]);
    expect(caseTwins(['a/Captions.tsx', 'b/captions.ts'])).toEqual([]);
  });

  it('are in no directory of the repository', () => {
    const files = execFileSync('git', ['ls-files', '-z'], {encoding: 'utf8'}).split('\0').filter((file) => file.length > 0);
    expect(files.length).toBeGreaterThan(100);
    expect(caseTwins(files)).toEqual([]);
  });
});
