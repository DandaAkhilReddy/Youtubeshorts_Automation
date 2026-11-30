/**
 * The studio package's hard limits, read from the files the owner and the agents follow:
 * no GitHub token the studio holds can change this repository or start a workflow, no
 * instruction tries either, and the shared rules are the same for every agent.
 */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {agentSlugs, asMap, markdownTables, paperclipYaml, read, readMarkdown, STUDIO, type YamlMap} from './support';

type TokenRow = {token: string; repository: string; permissions: string; boundTo: string[]};

function tokenTable(relative: string): TokenRow[] {
  const table = markdownTables(read(relative)).find(({header}) => header[0] === 'Token' && header.includes('Permissions'));
  if (!table) throw new Error(`${relative} has no table of GitHub tokens (a "Token" column and a "Permissions" column)`);
  const column = (name: string): number => table.header.indexOf(name);
  const bound = column('Bound to') >= 0 ? column('Bound to') : column('Agents');
  return table.rows.map((cells) => ({
    token: cells[0]!.replace(/\*\*|`/g, ''),
    // A table without a Repository column describes tokens for this repository.
    repository: column('Repository') >= 0 ? cells[column('Repository')]! : 'this repository',
    permissions: cells[column('Permissions')]!,
    boundTo: (cells[bound] ?? '').split(/,|;| and /).map((name) => name.trim()).filter(Boolean),
  }));
}

function packageFiles(): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(path.relative(path.join(STUDIO, '..'), full));
    }
  };
  walk(STUDIO);
  return files.sort();
}

describe.each(['docs/PAPERCLIP.md', 'studio/skills/github-workflows/SKILL.md'])('GitHub tokens described in %s', (file) => {
  it('cannot change this repository: write access only ever reaches the studio fork', () => {
    for (const row of tokenTable(file)) {
      if (/write/i.test(row.permissions)) {
        expect(row.repository, `${row.token} has "${row.permissions}" on "${row.repository}"`).toMatch(/fork/i);
        expect(row.repository, `${row.token} has "${row.permissions}" on "${row.repository}"`).not.toMatch(/this repository/i);
      }
    }
  });

  it('cannot start, cancel or re-run a workflow', () => {
    for (const row of tokenTable(file)) expect(row.permissions, `${row.token}: ${row.permissions}`).not.toMatch(/Actions:?\s*(read and )?write/i);
  });
});

describe('GitHub tokens the studio holds', () => {
  it('are the same in the owner guide and in the agents skill', () => {
    expect(tokenTable('studio/skills/github-workflows/SKILL.md')).toEqual(tokenTable('docs/PAPERCLIP.md'));
  });

  it('are bound in .paperclip.yaml exactly to the agents the table names', () => {
    const guide = tokenTable('docs/PAPERCLIP.md');
    const agents = asMap(paperclipYaml().agents, 'agents');
    const names = new Map(agentSlugs().map((slug) => [slug, String(readMarkdown(`studio/agents/${slug}/AGENTS.md`).front.name)]));
    const declared = new Set<string>();
    for (const [slug, config] of Object.entries(agents)) {
      const env = (asMap(config, slug).inputs as YamlMap | undefined)?.env as YamlMap | undefined;
      for (const [key, input] of Object.entries(env ?? {})) {
        if (!/TOKEN$/.test(key)) continue;
        const description = String(asMap(input, `${slug} ${key}`).description);
        const named = guide.filter((row) => description.includes(row.token));
        expect(named.map((row) => row.token), `${slug} ${key} must name exactly one token of the table: "${description}"`).toHaveLength(1);
        expect(asMap(input, `${slug} ${key}`).kind, `${slug} ${key}`).toBe('secret');
        expect(named[0]!.boundTo, `${named[0]!.token} is bound to ${names.get(slug)} in .paperclip.yaml`).toContain(names.get(slug));
        declared.add(`${named[0]!.token}/${names.get(slug)}`);
      }
    }
    for (const row of guide) for (const name of row.boundTo) expect(declared, `${row.token} for ${name}`).toContain(`${row.token}/${name}`);
  });
});

describe('the agents instructions', () => {
  const files = packageFiles().filter((file) => file.endsWith('.md'));

  it('never start a workflow', () => {
    for (const file of files) expect(read(file), file).not.toMatch(/gh\s+workflow\s+run|\/dispatches\b|gh\s+run\s+rerun/);
  });

  it('commit only to the studio fork, never to this repository', () => {
    for (const file of files) {
      for (const line of read(file).split('\n')) {
        if (/--method\s+(PUT|POST|PATCH|DELETE)|-X\s*(PUT|POST|PATCH|DELETE)/.test(line) && /repos\//.test(line)) {
          expect(line, `${file} writes through the GitHub API`).toMatch(/GH_FORK_REPO/);
        }
      }
    }
  });

  it('end with the same shared rules in every agent', () => {
    const marker = '## Rules every studio agent follows';
    const blocks = agentSlugs().map((slug) => {
      const text = read(`studio/agents/${slug}/AGENTS.md`);
      expect(text, slug).toContain(marker);
      return text.slice(text.indexOf(marker));
    });
    expect(new Set(blocks).size).toBe(1);
  });
});

describe('the languages the Writer, the Designer and the Judge work in', () => {
  // The channels publish in the `languages` of config/channel.json, English alone for now. A storyboard then has no Hindi or
  // Telugu narration, and preview_frames refuses a language a storyboard lacks: a step that asks for all three fails.
  const agents = ['writer', 'designer', 'judge'];
  const followed = [
    ...new Set(
      agents.flatMap((slug) => {
        const file = `studio/agents/${slug}/AGENTS.md`;
        return [file, ...(readMarkdown(file).front.skills as string[]).map((skill) => `studio/skills/${skill}/SKILL.md`)];
      }),
    ),
  ];
  const capabilities = (slug: string): string => String(asMap(asMap(paperclipYaml().agents, 'agents')[slug], slug).capabilities);

  it('are never all three by rule: not in their instructions, their skills or their capabilities', () => {
    const allThree = /all three languages|English, Hindi and Telugu|`hi` and `te`/;
    for (const file of followed) expect(read(file), file).not.toMatch(allThree);
    for (const slug of agents) expect(capabilities(slug), slug).not.toMatch(allThree);
  });

  it('are the languages the channels publish in, in the words the agents use', () => {
    const named = ['studio/agents/writer/AGENTS.md', 'studio/agents/designer/AGENTS.md', ...['frame-review', 'storyboard-writing', 'first-frame-and-thumbnail', 'studio-pipeline'].map((skill) => `studio/skills/${skill}/SKILL.md`)];
    for (const file of named) expect(read(file), file).toMatch(/the channels publish in[^\n]*`languages` in `config\/channel\.json`/);
    for (const slug of ['writer', 'judge']) expect(capabilities(slug), slug).toMatch(/in every language the channels publish in \(English alone for now\)/);
  });
});

describe('the owner guide', () => {
  const guide = read('docs/PAPERCLIP.md');

  it('calls the word list what it is everywhere: names that are public themselves, never a private list', () => {
    for (const file of [...packageFiles(), 'docs/PAPERCLIP.md']) expect(read(file), file).not.toMatch(/private list|confidential words/i);
  });

  it("asks for public names only in the word list every agent can reach, and says why", () => {
    const step = guide.slice(guide.indexOf('6. **The list of public names'), guide.indexOf('7. **Give the agents a model'));
    expect(step).toMatch(/public already/);
    expect(step).toMatch(/no internal project names, codenames/);
    expect(step).toMatch(/within every agent's reach/);
    expect(step).toMatch(/check the week's pull request for internal names yourself/);
    const agents = asMap(paperclipYaml().agents, 'agents');
    const lists = Object.entries(agents).flatMap(([slug, config]) => {
      const input = ((asMap(config, slug).inputs as YamlMap | undefined)?.env as YamlMap | undefined)?.CONFIDENTIAL_TERMS;
      return input === undefined ? [] : [String(asMap(input, `${slug} CONFIDENTIAL_TERMS`).description)];
    });
    expect(lists).toHaveLength(2);
    for (const description of lists) {
      expect(description).toMatch(/public themselves/);
      expect(description).toMatch(/Never internal names or codenames/);
    }
  });

  it("gives Paperclip's address on the tailnet as Paperclip serves it: plain http on port 3100", () => {
    expect(guide).not.toMatch(/https:\/\/<the VM/);
    expect(guide).toContain('`--api-base http://<the VM\'s Tailscale IP or allowed name>:3100`');
    expect(guide).toContain('npx paperclipai onboard --bind tailnet');
    expect(guide).toContain('npx paperclipai allowed-hostname <name>');
  });

  it('says that Paperclip bound to the tailnet does not start without a Tailscale address, as Paperclip refuses to', () => {
    // Paperclip's loadConfig throws "server.bind=tailnet requires a detected Tailscale address" when it finds none.
    expect(guide).not.toMatch(/stays on loopback/);
    expect(guide).toMatch(/without one it does not start at all/);
    expect(guide).toMatch(/While Tailscale is off, Paperclip does not start at all/);
    expect(guide).toContain('npx paperclipai service start');
  });

  it("has the owner run the one-time try's stopping block as a file, so that a stop does not close the terminal", () => {
    const step = guide.slice(guide.indexOf('**Not tried against GitHub yet.**'), guide.indexOf('## Connecting the project'));
    expect(step).toMatch(/run it in that terminal with `sh try\.sh`/);
    expect(step).toMatch(/Do not paste the block into the terminal/);
    expect(step).toMatch(/If the terminal closed all the same, open a new one and do step 1 again/);
  });
});
