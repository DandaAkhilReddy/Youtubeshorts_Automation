/**
 * Readers for the studio package (studio/, docs/PAPERCLIP.md) used by the studio tests.
 * The package is YAML and Markdown; the project has no YAML library, and the package keeps to
 * the small subset Paperclip's own reader understands (studio/.paperclip.yaml says which), so a
 * small reader for that subset is enough here. Also the environment git runs in for the tests
 * that work on throwaway repositories.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const STUDIO = path.join(ROOT, 'studio');

export const read = (relative: string): string => fs.readFileSync(path.join(ROOT, relative), 'utf8');

/**
 * The environment for git, and for a script that runs git, in a test's throwaway repositories: git as a
 * fresh machine has it, whatever the machine running the tests is set up with. Nothing of the caller's
 * git is passed on: no system or global configuration (a developer's may sign every commit with a key
 * or a helper the test cannot reach, and every commit then fails with "failed to write commit object",
 * or change what a command prints), no configuration handed down in the environment (`git -c`,
 * GIT_CONFIG_COUNT), and no repository of the caller's (GIT_DIR and GIT_INDEX_FILE, which are set while
 * a git hook runs). `home` is a folder of the test's own, for git versions that read the global
 * configuration from HOME alone. Author and committer are fixed; `extra` comes last.
 */
export function gitEnvironment(home: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  return {
    ...inherited,
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, '.config'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_AUTHOR_NAME: 'test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
    ...extra,
  };
}

export type Yaml = string | number | boolean | null | Yaml[] | {[key: string]: Yaml};
export type YamlMap = {[key: string]: Yaml};

type Line = {indent: number; text: string};

function scalar(raw: string): Yaml {
  const value = raw.trim();
  if (value.startsWith('"')) return JSON.parse(value) as string;
  if (value.startsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null' || value === '~') return null;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return value;
}

/** Two-space block YAML: maps, lists of scalars, lists of maps, quoted or plain scalars. */
export function parseSimpleYaml(text: string): Yaml {
  const lines: Line[] = text
    .split(/\r?\n/)
    .map((raw) => ({indent: raw.length - raw.trimStart().length, text: raw.trim()}))
    .filter((line) => line.text !== '' && !line.text.startsWith('#'));
  let at = 0;
  const isItem = (line: Line | undefined): boolean => line !== undefined && (line.text === '-' || line.text.startsWith('- '));

  function block(): Yaml {
    const first = lines[at];
    if (!first) return null;
    return isItem(first) ? list(first.indent) : map(first.indent);
  }

  function map(indent: number): YamlMap {
    const out: YamlMap = {};
    while (at < lines.length && lines[at]!.indent === indent && !isItem(lines[at])) {
      const {text} = lines[at]!;
      const match = /^("[^"]*"|[^:]+):(?:\s+(.*))?$/.exec(text);
      if (!match) throw new Error(`cannot read the YAML line "${text}"`);
      at++;
      const key = match[1]!.startsWith('"') ? (JSON.parse(match[1]!) as string) : match[1]!.trim();
      const rest = match[2];
      if (rest !== undefined && rest !== '') out[key] = scalar(rest);
      else if (at < lines.length && lines[at]!.indent > indent) out[key] = block();
      else if (at < lines.length && lines[at]!.indent === indent && isItem(lines[at])) out[key] = list(indent);
      else out[key] = null;
    }
    return out;
  }

  function list(indent: number): Yaml[] {
    const out: Yaml[] = [];
    while (at < lines.length && lines[at]!.indent === indent && isItem(lines[at])) {
      const line = lines[at]!;
      const content = line.text.slice(1).trimStart();
      if (/^[A-Za-z_][\w.-]*:(\s|$)/.test(content)) {
        // "- key: value" starts a map whose keys line up with "key".
        lines[at] = {indent: line.indent + (line.text.length - content.length), text: content};
        out.push(map(lines[at]!.indent));
      } else {
        at++;
        out.push(scalar(content));
      }
    }
    return out;
  }

  const result = block();
  if (at !== lines.length) throw new Error(`unread YAML from "${lines[at]!.text}"`);
  return result;
}

export function asMap(value: Yaml | undefined, where: string): YamlMap {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${where} is not a map`);
  return value;
}

/** The frontmatter of a package Markdown file, and its body. */
export function readMarkdown(relative: string): {front: YamlMap; body: string} {
  const text = read(relative);
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!match) throw new Error(`${relative} has no frontmatter`);
  return {front: asMap(parseSimpleYaml(match[1]!), `${relative} frontmatter`), body: match[2]!};
}

export function agentSlugs(): string[] {
  return fs.readdirSync(path.join(STUDIO, 'agents')).filter((slug) => fs.existsSync(path.join(STUDIO, 'agents', slug, 'AGENTS.md'))).sort();
}

export function paperclipYaml(): YamlMap {
  return asMap(parseSimpleYaml(read('studio/.paperclip.yaml')), '.paperclip.yaml');
}

/** Every Markdown table in a text, as header cells and rows of cells. */
export function markdownTables(text: string): Array<{header: string[]; rows: string[][]}> {
  const tables: Array<{header: string[]; rows: string[][]}> = [];
  const lines = text.split('\n');
  const cells = (line: string): string[] => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
  for (let at = 0; at < lines.length; at++) {
    if (!lines[at]!.trim().startsWith('|') || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[at + 1] ?? '')) continue;
    const header = cells(lines[at]!);
    const rows: string[][] = [];
    let next = at + 2;
    while (next < lines.length && lines[next]!.trim().startsWith('|')) rows.push(cells(lines[next++]!));
    tables.push({header, rows});
    at = next - 1;
  }
  return tables;
}

/** The fenced code blocks of a text with the given language tag, without their indentation. */
export function codeBlocks(text: string, language: string): string[] {
  const blocks: string[] = [];
  const pattern = new RegExp(String.raw`^([ \t]*)\x60\x60\x60${language}\n([\s\S]*?)\n\1\x60\x60\x60[ \t]*$`, 'gm');
  for (const match of text.matchAll(pattern)) {
    const indent = match[1]!.length;
    blocks.push(match[2]!.split('\n').map((line) => line.slice(Math.min(indent, line.length - line.trimStart().length))).join('\n'));
  }
  return blocks;
}
