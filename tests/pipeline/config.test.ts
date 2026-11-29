import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {TEMPLATE_IDS} from '../../src/core/brand';
import {configSchema, loadConfig, TARGET_LUFS_RANGE, type Config} from '../../src/pipeline/config';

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
