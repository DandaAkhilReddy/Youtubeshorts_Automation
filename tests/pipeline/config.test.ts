import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {TEMPLATE_IDS} from '../../src/core/brand';
import {brandFor, configSchema, loadConfig, spokenBrandOf, TARGET_LUFS_RANGE, type Config} from '../../src/pipeline/config';

const shipped = loadConfig();
const withTarget = (targetLufs: number): Config => ({...shipped, audio: {...shipped.audio, targetLufs}});

describe('audio.targetLufs', () => {
  it('accepts the shipped value and both ends of the range', () => {
    expect(shipped.audio.targetLufs).toBe(-14);
    for (const target of [TARGET_LUFS_RANGE.min, -14.5, TARGET_LUFS_RANGE.max]) {
      expect(configSchema.safeParse(withTarget(target)).success, `target ${target}`).toBe(true);
    }
  });

  it('rejects every target the verification gate would turn away, and the edges of its window', () => {
    // The gate passes -17 to -12 LUFS. A target on either edge leaves no room for the
    // tenth of a dB a mix and its AAC encode can differ by, so the edges are out too.
    for (const target of [-24, -18, -17, -16.5, -12.5, -12, -11, -10, -9]) {
      expect(configSchema.safeParse(withTarget(target)).success, `target ${target}`).toBe(false);
    }
  });
});

describe('brand.template', () => {
  it('is the look the owner chose for the channel, and the one the project began with when none is named', () => {
    expect(shipped.brand.template).toBe('sketch');
    const {template: _template, ...withoutTemplate} = shipped.brand;
    const parsed = configSchema.parse({...shipped, brand: withoutTemplate});
    expect(parsed.brand.template).toBe('midnight');
  });

  it('accepts every template there is and nothing else', () => {
    for (const template of TEMPLATE_IDS) expect(configSchema.safeParse({...shipped, brand: {...shipped.brand, template}}).success, template).toBe(true);
    expect(configSchema.safeParse({...shipped, brand: {...shipped.brand, template: 'neon'}}).success).toBe(false);
  });
});

describe('brand.watermark and brand.footer', () => {
  it('are one mark, "agentchains.ai", written at the foot of every video, and none at the top, as the owner chose them', () => {
    const drawn = brandFor(shipped, 'en');
    expect(drawn.watermark).toBeNull();
    expect(drawn.footer).toBe('agentchains.ai');
    // Left out, the mark at the top is none.
    const raw = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')) as {brand: Record<string, unknown>};
    expect(raw.brand).not.toHaveProperty('watermark');
  });
});

describe('brand.spokenName, brand.hookLine, brand.subscribeLine and brand.outroAsk', () => {
  const OWNERS = {spokenName: 'Doctor Punch', hookLine: "Want to know how? Here's how.", subscribeLine: 'If this is helping, tap subscribe.', outroAsk: 'Want to know?'};
  const NONE = {spokenName: undefined, hookLine: undefined, subscribeLine: undefined, outroAsk: undefined};
  const withoutThem = (): Config => {
    const {spokenName: _spokenName, hookLine: _hookLine, subscribeLine: _subscribeLine, outroAsk: _outroAsk, ...brand} = shipped.brand;
    return configSchema.parse({...shipped, brand});
  };

  it("are the channel's name as the voice says it, its hook line, its subscribe line and its outro ask, as the owner chose them", () => {
    expect(spokenBrandOf(shipped)).toEqual(OWNERS);
    // Nothing of the channel's settings names it as it was named before, or names the owner: its web address stays. The
    // one setting left out of that is the doctor's signature on the prescription of a 3-minute Short's recap
    // (brand.signature): the name the owner chooses to sign with, whichever it is, written there and nowhere else
    // (tests/scenes/short.test.ts). It never names the owner.
    const raw = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')) as {brand: Record<string, unknown>};
    expect(raw.brand.signature).toBe(shipped.brand.signature);
    expect(String(raw.brand.signature ?? '')).not.toMatch(/Akhil|Reddy|Danda/i);
    const {signature: _signature, ...brand} = raw.brand;
    const settings = JSON.stringify({...raw, brand});
    expect(settings).not.toMatch(/AgentChains|Agent Chains|Akhil|Reddy|Danda/);
    expect(settings.match(/agentchains/gi)).toEqual(['agentchains']);
  });

  it('are what the YouTube text of every storyboard and lesson calls the channel: none names it as it was named before', () => {
    /** The name before 14 December, written or said ("Dr. AgentChains", "Doctor Agent Chains"), and the owner's: never the web address. */
    const before = /agent ?chains(?!\.ai)|akhil ?reddy ?danda/i;
    const files = ['content/storyboards', 'content/shorts3'].flatMap((dir) => fs.readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => `${dir}/${name}`));
    expect(files.length).toBeGreaterThan(3);
    for (const file of files) {
      const {youtube} = JSON.parse(fs.readFileSync(file, 'utf8')) as {youtube: unknown};
      expect(JSON.stringify(youtube), file).not.toMatch(before);
    }
    const {lessons} = JSON.parse(fs.readFileSync('content/lessons.json', 'utf8')) as {lessons: Array<{id: string}>};
    for (const lesson of lessons) expect(JSON.stringify(lesson), lesson.id).not.toMatch(before);
  });

  it('are optional: a config without them loads, and has none', () => {
    const config = withoutThem();
    expect(config.brand.spokenName).toBeUndefined();
    expect(config.brand.hookLine).toBeUndefined();
    expect(config.brand.subscribeLine).toBeUndefined();
    expect(config.brand.outroAsk).toBeUndefined();
    expect(JSON.parse(JSON.stringify(spokenBrandOf(config)))).toEqual({});
    // Each one alone is a setting of its own.
    expect(spokenBrandOf(configSchema.parse({...config, brand: {...config.brand, subscribeLine: OWNERS.subscribeLine}}))).toEqual({...NONE, subscribeLine: OWNERS.subscribeLine});
    expect(spokenBrandOf(configSchema.parse({...config, brand: {...config.brand, hookLine: OWNERS.hookLine}}))).toEqual({...NONE, hookLine: OWNERS.hookLine});
    expect(spokenBrandOf(configSchema.parse({...config, brand: {...config.brand, outroAsk: OWNERS.outroAsk}}))).toEqual({...NONE, outroAsk: OWNERS.outroAsk});
  });

  it('are not drawn: the brand the renderer is handed is the same with them and without them', () => {
    const drawn = brandFor(shipped, 'en');
    expect(drawn).not.toHaveProperty('spokenName');
    expect(drawn).not.toHaveProperty('hookLine');
    expect(drawn).not.toHaveProperty('subscribeLine');
    expect(drawn).not.toHaveProperty('outroAsk');
    const {signature, ...look} = drawn;
    const {signature: _without, ...lookWithout} = brandFor(withoutThem(), 'en');
    expect(look).toEqual(lookWithout);
    // But the signature of the prescription, which the renderer writes: the channel's own, or else its spoken name.
    expect(signature).toBe(shipped.brand.signature ?? shipped.brand.spokenName);
    expect(Object.keys(drawn)).toEqual(['seriesName', 'endCard', 'accent', 'burnCaptions', 'template', 'watermark', 'footer', 'handle', 'signature']);
  });

  it('take a name the voice cannot misread: words, one space between them, no full stop', () => {
    const named = (spokenName: string): boolean => configSchema.safeParse({...shipped, brand: {...shipped.brand, spokenName}}).success;
    for (const name of ['Doctor Punch', 'Punch-Bot', "Tim's Lab", 'Chai 2 Code']) expect(named(name), name).toBe(true);
    for (const name of ['Dr.Punch', 'Dr. Punch', 'Doctor  Punch', ' Doctor Punch', '', 'x'.repeat(41)]) expect(named(name), name).toBe(false);
    const refused = configSchema.safeParse({...shipped, brand: {...shipped.brand, spokenName: 'Dr.Punch'}});
    expect(refused.success ? [] : refused.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)).toEqual([
      'brand.spokenName: the channel\'s name as the voice says it is words, one space between them, with no full stop to misread: "Doctor Punch", not "Dr.Punch"',
    ]);
    expect(configSchema.safeParse({...shipped, brand: {...shipped.brand, subscribeLine: ''}}).success).toBe(false);
  });

  it('take a hook line and an outro ask as they take the subscribe line: some words, at most 80 characters', () => {
    for (const key of ['hookLine', 'outroAsk'] as const) {
      const lined = (line: string): boolean => configSchema.safeParse({...shipped, brand: {...shipped.brand, [key]: line}}).success;
      expect(lined(OWNERS[key]), key).toBe(true);
      expect(lined('x'.repeat(80)), key).toBe(true);
      expect(lined(''), key).toBe(false);
      expect(lined('x'.repeat(81)), key).toBe(false);
    }
  });
});

describe('loadConfig', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-config-'));
  afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));

  it('names the setting when the loudness target is out of range', () => {
    const file = path.join(dir, 'loud.json');
    fs.writeFileSync(file, JSON.stringify(withTarget(-10)));
    expect(() => loadConfig(file)).toThrow(/audio\.targetLufs/);
  });

  it('says which file could not be read', () => {
    const file = path.join(dir, 'missing.json');
    expect(() => loadConfig(file)).toThrow(/missing\.json/);
  });
});
