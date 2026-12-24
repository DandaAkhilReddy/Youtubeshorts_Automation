/**
 * The name the channel went by before 14 December, and the mascot it had after it, are gone from the repository: from
 * every file git tracks, and from their paths. The test compares fingerprints, never the names, so that it does not
 * bring back what it keeps out: the sha256 of every word of a file, lowercased, and of every two words next to each
 * other (joined by one space), against the sha256 of the names. Words are runs of letters and digits, so a name split
 * by a space, a hyphen, a dot or a change of case is caught. The channel's name now, Akhilreddydanda, is no such name.
 */
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {oldNamesIn} from './oldNames';

describe("the channel's old names", () => {
  it('are found by their fingerprints however they are written, and the name the channel has now is not one of them', () => {
    // The names are put together from their character codes, so that nothing here reads as them.
    const text = (codes: number[]): string => String.fromCharCode(...codes);
    const channel = [text([97, 103, 101, 110, 116]), text([99, 104, 97, 105, 110, 115])];
    const mascot = text([112, 117, 110, 99, 104]);
    const cap = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);
    for (const written of [
      channel.join(''),
      `Dr.${channel.map(cap).join('')}`,
      `Doctor ${channel.map(cap).join(' ')}`,
      `${channel.join('-')}.ai`,
      mascot,
      `Dr.${cap(mascot)}`,
      `Doctor ${cap(mascot)}`,
      `C:\\Dr${cap(mascot)}\\office`,
      `@doctor${mascot}`,
      `${mascot}doctor.ai`,
    ]) {
      expect(oldNamesIn(written).length, `written as the ${written.length}-character example`).toBeGreaterThan(0);
    }
    for (const kept of ['Akhilreddydanda', 'Akhil Reddy Danda', '@akhilreddydanda', 'chains of agents', 'a doctor in a clinic']) expect(oldNamesIn(kept), kept).toEqual([]);
  });

  it('are in no file git tracks, nor in any path', () => {
    const files = execFileSync('git', ['ls-files', '-z'], {encoding: 'utf8'}).split('\0').filter((file) => file.length > 0);
    expect(files.length).toBeGreaterThan(100);
    const found: string[] = [];
    for (const file of files) {
      if (oldNamesIn(file).length > 0) found.push(`${file}: its path`);
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
      const bytes = fs.readFileSync(file);
      // Text only: a file with a NUL in its first 8 KB is binary, and has no words to read.
      if (bytes.subarray(0, 8192).includes(0)) continue;
      const hits = oldNamesIn(bytes.toString('utf8'));
      if (hits.length > 0) found.push(`${file}: ${hits.length} time(s)`);
    }
    expect(found).toEqual([]);
  }, 60_000);
});
