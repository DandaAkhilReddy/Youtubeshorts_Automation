import {describe, expect, it} from 'vitest';
import {mergeManifests} from '../../src/schedule/manifest';
import {baseName, parseDays, planWeek, safeTitle, selectSlots, type PlanInput} from '../../src/schedule/plan';
import {CURRICULUM, FRIDAY, LANGS, NEXT_WEEK, WEEK, emptyLedger, made, manifestOf, publication, schedule, slotOf} from './fixtures';

const plan = (overrides: Partial<PlanInput> = {}) =>
  planWeek({week: WEEK, schedule: schedule(), languages: LANGS, curriculum: CURRICULUM, ledger: emptyLedger(), otherWeeks: [], existing: null, overrides: [], now: FRIDAY, ...overrides});

describe('planWeek', () => {
  it('fills seven days with the next topics in curriculum order, every language on the same day, at each language\'s time', () => {
    const {manifest, added} = plan();
    expect(added).toHaveLength(21);
    expect(manifest.firstDay).toBe('2026-11-30');
    expect(manifest.lastDay).toBe('2026-12-06');
    const monday = manifest.slots.filter((slot) => slot.date === '2026-11-30');
    expect(monday.map((slot) => `${slot.time} ${slot.language} ${slot.topicId}`)).toEqual(['19:00 hi load-balancing', '19:30 te load-balancing', '20:30 en load-balancing']);
    expect(monday.find((slot) => slot.language === 'hi')!.publishAt).toBe('2026-11-30T13:30:00.000Z');
    expect([...new Set(manifest.slots.map((slot) => slot.topicId))]).toEqual(['load-balancing', 'what-is-mcp', 'mcp-tools-list', 'caching', 'sharding', 'queues', 'rate-limiting']);
    expect(manifest.slots.every((slot) => slot.status === 'planned' && slot.episode !== null)).toBe(true);
  });

  it('names files so they sort by date and read well on a phone', () => {
    const {manifest} = plan();
    const tuesday = manifest.slots.find((slot) => slot.date === '2026-12-01' && slot.language === 'en')!;
    expect(tuesday.baseName).toBe('2026-12-01 Tue 1 EN What Is MCP');
    expect(tuesday.id).toBe('2026-12-01-1-en');
    expect(manifest.slots.find((slot) => slot.topicId === 'mcp-tools-list' && slot.language === 'te')!.baseName).toBe('2026-12-02 Wed 1 TE tools list Tool Discovery');
  });

  it('leaves out topics already published, and plans only the languages a topic still lacks', () => {
    const ledger = {published: [publication('load-balancing', 'en', 'v1'), publication('load-balancing', 'hi', 'v2'), publication('load-balancing', 'te', 'v3'), publication('what-is-mcp', 'en', 'v4')]};
    const {manifest} = plan({ledger});
    const first = manifest.slots.filter((slot) => slot.date === '2026-11-30');
    expect(first.map((slot) => `${slot.language} ${slot.topicId}`)).toEqual(['hi what-is-mcp', 'te what-is-mcp']);
    expect(manifest.slots.some((slot) => slot.topicId === 'load-balancing')).toBe(false);
  });

  it('leaves out topics planned in another week while they are pending or posted, and takes back those whose time passed unposted', () => {
    const earlier = manifestOf('2026-W48', [
      slotOf('load-balancing', '2026-11-28', 'en', made({status: 'approved'})),
      slotOf('what-is-mcp', '2026-11-26', 'en', made({status: 'scheduled', videoId: 'x', url: 'u'})),
      // Its time passed while it sat in Review: the topic comes back.
      slotOf('mcp-tools-list', '2026-11-25', 'en', made({status: 'review'})),
      slotOf('caching', '2026-11-24', 'en', made({status: 'missed'})),
    ]);
    const {manifest} = plan({otherWeeks: [earlier], languages: ['en']});
    expect([...new Set(manifest.slots.map((slot) => slot.topicId))].slice(0, 3)).toEqual(['mcp-tools-list', 'caching', 'sharding']);
  });

  it('does not plan a skipped topic again by itself, even after its time, but does when the owner lists it', () => {
    const earlier = manifestOf('2026-W48', [slotOf('load-balancing', '2026-11-23', 'en', made({status: 'skipped'}))]);
    expect(plan({otherWeeks: [earlier], languages: ['en']}).manifest.slots[0]!.topicId).toBe('what-is-mcp');
    expect(plan({otherWeeks: [earlier], languages: ['en'], overrides: ['load-balancing']}).manifest.slots[0]!.topicId).toBe('load-balancing');
  });

  it('places the owner\'s topics first, and lets them take back a topic that was skipped, never one that is posted', () => {
    const earlier = manifestOf('2026-W50', [
      slotOf('cdn', '2026-12-08', 'en', made({status: 'skipped'})),
      slotOf('replication', '2026-12-08', 'hi', made({status: 'scheduled', videoId: 'r', url: 'u'})),
    ]);
    const {manifest, notes} = plan({otherWeeks: [earlier], languages: ['en', 'hi'], overrides: ['cdn', 'queues', 'replication']});
    const order = [...new Set(manifest.slots.map((slot) => slot.topicId))];
    expect(order.slice(0, 4)).toEqual(['cdn', 'queues', 'replication', 'load-balancing']);
    // Replication is posted in Hindi, so only English is planned for it.
    expect(manifest.slots.filter((slot) => slot.topicId === 'replication').map((slot) => slot.language)).toEqual(['en']);
    expect(notes).toEqual([]);
  });

  it('refuses an override that is not in the curriculum before anything is planned', () => {
    expect(() => plan({overrides: ['load-balanzing']})).toThrow(/"load-balanzing" asked for in week 2026-W49 is not in content\/curriculum\.json/);
  });

  it('says when an override is already published everywhere', () => {
    const ledger = {published: LANGS.map((language, index) => publication('cdn', language, `c${index}`))};
    expect(plan({ledger, overrides: ['cdn']}).notes).toContain('"cdn" was asked for, but it is already published or planned in en, hi, te; it was left out.');
  });

  it('plans only the days asked for, and continues a week where an earlier run stopped', () => {
    const first = plan({dates: parseDays('3', WEEK, schedule())});
    expect(first.added.map((slot) => slot.date)).toEqual(Array(3).fill('2026-11-30').concat(Array(3).fill('2026-12-01'), Array(3).fill('2026-12-02')));
    const rest = plan({existing: first.manifest});
    expect(rest.added).toHaveLength(12);
    expect(rest.manifest.slots).toHaveLength(21);
    // The days planned first keep their topics; the new days take the ones after them.
    expect(rest.manifest.slots.find((slot) => slot.date === '2026-12-03')!.topicId).toBe('caching');
    expect(rest.manifest.createdAt).toBe(first.manifest.createdAt);
    // Planning again changes nothing.
    expect(plan({existing: rest.manifest}).added).toEqual([]);
  });

  it('adds the languages a later run asks for to the topics already placed', () => {
    const englishOnly = plan({languages: ['en']});
    const all = plan({existing: englishOnly.manifest});
    expect(all.added).toHaveLength(14);
    expect(all.manifest.slots.filter((slot) => slot.date === '2026-11-30').map((slot) => slot.topicId)).toEqual(['load-balancing', 'load-balancing', 'load-balancing']);
  });

  it('does not plan a slot whose time is too close or has passed', () => {
    // Monday 30 November, 17:00 in Kolkata: the 19:00 Hindi slot is two hours away, English (20:30) three and a half.
    const now = new Date('2026-11-30T11:30:00Z');
    const {manifest, notes} = plan({now});
    const monday = manifest.slots.filter((slot) => slot.date === '2026-11-30');
    expect(monday.map((slot) => slot.language)).toEqual(['en']);
    expect(notes).toEqual([]);
    const late = plan({now: new Date('2026-11-30T16:00:00Z')});
    expect(late.manifest.slots.some((slot) => slot.date === '2026-11-30')).toBe(false);
    expect(late.notes[0]).toMatch(/^Mon 30 Nov: its time is too close or has passed/);
  });

  it('spreads several videos a day per channel over the configured times', () => {
    const twice = schedule({perChannelPerDay: 2, publishAt: {en: ['20:30', '09:00'], hi: ['19:00', '08:00'], te: ['19:30', '08:30']}});
    const {manifest} = plan({schedule: twice, dates: ['2026-11-30']});
    expect(manifest.slots.map((slot) => `${slot.index} ${slot.time} ${slot.language} ${slot.topicId}`)).toEqual([
      '1 08:00 hi load-balancing',
      '1 08:30 te load-balancing',
      '1 09:00 en load-balancing',
      '2 19:00 hi what-is-mcp',
      '2 19:30 te what-is-mcp',
      '2 20:30 en what-is-mcp',
    ]);
    expect(manifest.slots[3]!.baseName).toBe('2026-11-30 Mon 2 HI What Is MCP');
  });

  it('says when the curriculum runs out', () => {
    const ledger = {published: CURRICULUM.topics.slice(0, 8).flatMap((topic) => LANGS.map((language) => publication(topic.id, language, `${topic.id}-${language}`)))};
    const {manifest, notes} = plan({ledger});
    expect([...new Set(manifest.slots.map((slot) => slot.topicId))]).toEqual(['replication', 'cdn']);
    expect(notes.at(-1)).toMatch(/^Every topic in content\/curriculum\.json is published or planned in en, hi, te: Wed 2 Dec/);
  });

  it('follows the clocks of a zone with summer time', () => {
    const newYork = schedule({timezone: 'America/New_York', publishAt: {en: '18:00', hi: '18:00', te: '18:00'}});
    const {manifest} = planWeek({week: '2026-W10', schedule: newYork, languages: ['en'], curriculum: CURRICULUM, ledger: emptyLedger(), otherWeeks: [], existing: null, overrides: [], now: new Date('2026-02-27T12:00:00Z')});
    // Clocks go forward on Sunday 8 March: 18:00 is 23:00 UTC before and 22:00 UTC from then on.
    expect(manifest.slots.find((slot) => slot.date === '2026-03-07')!.publishAt).toBe('2026-03-07T23:00:00.000Z');
    expect(manifest.slots.find((slot) => slot.date === '2026-03-08')!.publishAt).toBe('2026-03-08T22:00:00.000Z');
  });
});

describe('names', () => {
  it('keeps a title a file name every system accepts', () => {
    expect(safeTitle('What Is MCP?')).toBe('What Is MCP');
    expect(safeTitle('stdio vs Streamable HTTP')).toBe('stdio vs Streamable HTTP');
    expect(safeTitle('a/b: "c" <d> | e*f #1 100%')).toBe('a b c d e f 1 100');
    expect(safeTitle('Trailing dots...')).toBe('Trailing dots');
    expect(safeTitle('???')).toBe('Untitled');
    expect(baseName('2026-12-06', 1, 'te', 'Load Balancing')).toBe('2026-12-06 Sun 1 TE Load Balancing');
  });
});

describe('parseDays', () => {
  const s = schedule();
  it('reads a count, weekdays, ranges and dates', () => {
    expect(parseDays('', WEEK, s)).toHaveLength(7);
    expect(parseDays('2', WEEK, s)).toEqual(['2026-11-30', '2026-12-01']);
    expect(parseDays('mon-wed,sat', WEEK, s)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-05']);
    expect(parseDays('Friday, 2026-12-01', WEEK, s)).toEqual(['2026-12-01', '2026-12-04']);
  });
  it('says what is wrong with a day it cannot read', () => {
    expect(() => parseDays('8', WEEK, s)).toThrow(/1 to 7/);
    expect(() => parseDays('2026-12-07', WEEK, s)).toThrow(/2026-12-07 is not in week 2026-W49/);
    expect(() => parseDays('fri-mon', WEEK, s)).toThrow(/runs backwards/);
    expect(() => parseDays('someday', WEEK, s)).toThrow(/"someday" is not a weekday/);
  });
});

describe('selectSlots', () => {
  const {manifest} = plan();
  it('selects by slot id, date, weekday, language, topic, and combinations', () => {
    expect(selectSlots(manifest, ['2026-12-01-1-en']).map((slot) => slot.id)).toEqual(['2026-12-01-1-en']);
    expect(selectSlots(manifest, ['tue'])).toHaveLength(3);
    expect(selectSlots(manifest, ['2026-12-01'])).toHaveLength(3);
    expect(selectSlots(manifest, ['hi'])).toHaveLength(7);
    expect(selectSlots(manifest, ['load-balancing']).map((slot) => slot.language)).toEqual(['hi', 'te', 'en']);
    expect(selectSlots(manifest, ['tue/en', 'wed/hi']).map((slot) => slot.id)).toEqual(['2026-12-01-1-en', '2026-12-02-1-hi']);
    expect(selectSlots(manifest, ['all'])).toHaveLength(21);
  });
  it('names the videos of the week when a selector matches nothing', () => {
    expect(() => selectSlots(manifest, ['caching/xx'])).toThrow(/"caching\/xx" is not a slot, day, language or topic of week 2026-W49\. Its videos: 2026-11-30-1-hi/);
    expect(() => selectSlots(manifest, [])).toThrow(/Name the videos/);
  });
});

describe('mergeManifests', () => {
  it('keeps, per slot, the copy that got further, above all one that records an upload', () => {
    const planned = slotOf('load-balancing', '2026-11-30', 'en');
    const uploaded = slotOf('load-balancing', '2026-11-30', 'en', made({status: 'scheduled', videoId: 'vid', url: 'u'}));
    const repo = manifestOf(WEEK, [planned, slotOf('what-is-mcp', '2026-12-01', 'en', made())]);
    const stored = manifestOf(WEEK, [uploaded, slotOf('what-is-mcp', '2026-12-01', 'en')]);
    const merged = mergeManifests(repo, stored);
    expect(merged.slots.map((slot) => slot.status)).toEqual(['scheduled', 'review']);
    expect(mergeManifests(repo, null)).toBe(repo);
    expect(mergeManifests(repo, manifestOf(NEXT_WEEK, []))).toBe(repo);
  });

  it('keeps the latest decision when both copies got as far, such as a skip of a video not made yet', () => {
    const planned = slotOf('caching', '2026-12-02', 'en');
    const repo = manifestOf(WEEK, [planned], {updatedAt: '2026-11-27T16:00:00.000Z'});
    const stored = manifestOf(WEEK, [{...planned, status: 'skipped'}], {updatedAt: '2026-11-28T09:00:00.000Z'});
    expect(mergeManifests(repo, stored).slots[0]!.status).toBe('skipped');
    // An older copy does not undo a newer one.
    expect(mergeManifests({...stored, updatedAt: '2026-11-29T00:00:00.000Z'}, {...repo, updatedAt: '2026-11-28T00:00:00.000Z'}).slots[0]!.status).toBe('skipped');
  });
});
