import {describe, expect, it} from 'vitest';
import {mergeManifests, type Manifest} from '../../src/schedule/manifest';
import {baseName, forecastDays, parseDays, planWeek, safeTitle, selectSlots, type PlanInput} from '../../src/schedule/plan';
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

  it('leaves out topics already published, plans only the languages a topic still lacks, and gives the other channels the next topic that day', () => {
    const ledger = {published: [publication('load-balancing', 'en', 'v1'), publication('load-balancing', 'hi', 'v2'), publication('load-balancing', 'te', 'v3'), publication('what-is-mcp', 'en', 'v4')]};
    const {manifest} = plan({ledger});
    const first = manifest.slots.filter((slot) => slot.date === '2026-11-30');
    // English already has What Is MCP, so it goes on with the next topic instead of having nothing on Monday.
    expect(first.map((slot) => `${slot.language} ${slot.topicId}`)).toEqual(['hi what-is-mcp', 'te what-is-mcp', 'en mcp-tools-list']);
    expect(manifest.slots).toHaveLength(21);
    expect(manifest.slots.some((slot) => slot.topicId === 'load-balancing')).toBe(false);
  });

  it('gives a topic that one channel missed that channel\'s next day, and leaves no channel without a video', () => {
    // Week 48: Load Balancing went out in Hindi and Telugu; the English video was left in Review and missed.
    const earlier = manifestOf('2026-W48', [
      slotOf('load-balancing', '2026-11-23', 'hi', made({status: 'scheduled', videoId: 'h', url: 'uh'})),
      slotOf('load-balancing', '2026-11-23', 'te', made({status: 'scheduled', videoId: 't', url: 'ut'})),
      slotOf('load-balancing', '2026-11-23', 'en', made({status: 'missed'})),
    ]);
    const ledger = {published: [publication('load-balancing', 'hi', 'h'), publication('load-balancing', 'te', 't')]};
    const {manifest, notes} = plan({ledger, otherWeeks: [earlier]});
    expect(manifest.slots).toHaveLength(21);
    const monday = manifest.slots.filter((slot) => slot.date === '2026-11-30');
    expect(monday.map((slot) => `${slot.language} ${slot.topicId}`)).toEqual(['hi what-is-mcp', 'te what-is-mcp', 'en load-balancing']);
    // English runs one topic behind the other two from then on.
    expect(manifest.slots.filter((slot) => slot.date === '2026-12-01').map((slot) => `${slot.language} ${slot.topicId}`)).toEqual(['hi mcp-tools-list', 'te mcp-tools-list', 'en what-is-mcp']);
    for (const date of manifest.slots.map((slot) => slot.date)) expect(manifest.slots.filter((slot) => slot.date === date).map((slot) => slot.language).sort()).toEqual(['en', 'hi', 'te']);
    expect(notes).toEqual([]);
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
    const order = (language: string) => manifest.slots.filter((slot) => slot.language === language).map((slot) => slot.topicId);
    expect(order('en').slice(0, 4)).toEqual(['cdn', 'queues', 'replication', 'load-balancing']);
    // Replication is posted in Hindi, so only English is planned for it, and Hindi has the next topic that day.
    expect(order('hi').slice(0, 4)).toEqual(['cdn', 'queues', 'load-balancing', 'what-is-mcp']);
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

describe('planWeek with the owner\'s decisions', () => {
  /** The whole week planned on Friday and made: every video in Review. */
  const madeWeek = () => {
    const first = plan();
    return {...first.manifest, slots: first.manifest.slots.map((slot) => ({...slot, ...made()}))};
  };
  const SATURDAY = new Date('2026-11-28T03:37:00Z');

  it('puts a topic the owner lists after Friday on a day they skipped, and keeps the skipped topic out of later weeks', () => {
    const skipped = {...madeWeek(), slots: madeWeek().slots.map((slot) => (slot.date === '2026-12-02' ? {...slot, status: 'skipped' as const} : slot))};
    const again = plan({existing: skipped, overrides: ['cdn'], now: SATURDAY});
    const wednesday = again.manifest.slots.filter((slot) => slot.date === '2026-12-02');
    expect(wednesday.map((slot) => `${slot.language} ${slot.topicId} ${slot.status}`)).toEqual(['hi cdn planned', 'te cdn planned', 'en cdn planned']);
    expect(again.added).toHaveLength(3);
    expect(again.manifest.replaced.map((slot) => `${slot.id} ${slot.topicId} ${slot.status}`)).toEqual(['2026-12-02-1-hi mcp-tools-list skipped', '2026-12-02-1-te mcp-tools-list skipped', '2026-12-02-1-en mcp-tools-list skipped']);
    expect(again.notes).toContain('Wed 2 Dec: "CDN" takes the place of the skipped "tools/list: Tool Discovery" in en, hi, te.');
    // The skip still holds its topic: the next week does not plan it again by itself.
    const next = planWeek({week: NEXT_WEEK, schedule: schedule(), languages: LANGS, curriculum: CURRICULUM, ledger: emptyLedger(), otherWeeks: [again.manifest], existing: null, overrides: [], now: SATURDAY});
    expect(next.manifest.slots.some((slot) => slot.topicId === 'mcp-tools-list')).toBe(false);
    // Planning again changes nothing.
    expect(plan({existing: again.manifest, overrides: ['cdn'], now: SATURDAY}).added).toEqual([]);
  });

  it('never fills a skipped day with a topic the owner did not ask for', () => {
    const skipped = {...madeWeek(), slots: madeWeek().slots.map((slot) => (slot.date === '2026-12-02' ? {...slot, status: 'skipped' as const} : slot))};
    const again = plan({existing: skipped, now: SATURDAY});
    expect(again.added).toEqual([]);
    expect(again.manifest.replaced).toEqual([]);
  });

  it('says why a topic the owner lists cannot go into a week that is full, or that skipped it', () => {
    const full = plan({existing: madeWeek(), overrides: ['cdn'], now: SATURDAY});
    expect(full.added).toEqual([]);
    expect(full.notes[0]).toMatch(/^"cdn" was asked for, but week 2026-W49 has no free day for it in en, hi, te: .*Skip a day's video \(npm run yts -- week skip <day>\) and run the weekly job again/);
    const skippedCaching = {...madeWeek(), slots: madeWeek().slots.map((slot) => (slot.topicId === 'caching' && slot.language === 'hi' ? {...slot, status: 'skipped' as const} : slot))};
    expect(plan({existing: skippedCaching, overrides: ['caching'], now: SATURDAY}).notes).toEqual(['"caching" was asked for, but it is in week 2026-W49 already and was skipped in hi. To have that video posted after all, move its .mp4 back to Approved.']);
  });

  it('keeps the owner\'s reserved slots free, and that channel keeps the curriculum order: one more topic behind the others for every week a slot is kept free', () => {
    const sundays = schedule({reserved: [{weekday: 'sunday', languages: ['en'], note: 'on-camera video'}]});
    const {manifest} = plan({schedule: sundays});
    expect(manifest.slots).toHaveLength(20);
    expect(manifest.slots.filter((slot) => slot.date === '2026-12-06').map((slot) => slot.language)).toEqual(['hi', 'te']);
    // Planning again does not fill it either.
    expect(plan({schedule: sundays, existing: manifest}).added).toEqual([]);
    // The week after: English gets the topic Hindi and Telugu had on Sunday.
    const next = planWeek({week: NEXT_WEEK, schedule: sundays, languages: LANGS, curriculum: CURRICULUM, ledger: emptyLedger(), otherWeeks: [manifest], existing: null, overrides: [], now: FRIDAY});
    const sunday = manifest.slots.find((slot) => slot.date === '2026-12-06')!.topicId;
    expect(next.manifest.slots.find((slot) => slot.date === '2026-12-07' && slot.language === 'en')!.topicId).toBe(sunday);
    // Week after week, as the Friday runs plan them with everything before posted: English falls one more topic behind
    // every week, never loses one, and each language is a channel of its own, so viewers never see the difference.
    const curriculum = {series: 'Test', topics: Array.from({length: 40}, (_, i) => ({...CURRICULUM.topics[0]!, id: `topic-${i + 1}`, title: `Topic ${i + 1}`}))};
    const done: Manifest[] = [];
    const lag: number[] = [];
    for (const [index, week] of ['2026-W49', '2026-W50', '2026-W51', '2026-W52'].entries()) {
      const friday = new Date(FRIDAY.getTime() + index * 7 * 86_400_000);
      const planned = planWeek({week, schedule: sundays, languages: LANGS, curriculum, ledger: emptyLedger(), otherWeeks: done, existing: null, overrides: [], now: friday}).manifest;
      const monday = (language: string) => Number(planned.slots.find((slot) => slot.date === planned.firstDay && slot.language === language)!.topicId.split('-')[1]);
      lag.push(monday('hi') - monday('en'));
      done.push({...planned, slots: planned.slots.map((slot) => ({...slot, status: 'scheduled' as const, videoId: `v-${slot.id}`}))});
    }
    expect(lag).toEqual([0, 1, 2, 3]);
    const order = (language: string) => done.flatMap((week) => week.slots).filter((slot) => slot.language === language).map((slot) => slot.topicId);
    expect(order('en')).toEqual(curriculum.topics.slice(0, 24).map((topic) => topic.id));
    expect(order('hi')).toEqual(curriculum.topics.slice(0, 28).map((topic) => topic.id));
  });

  it('gives a channel the topic it lacks before the listed topics, on that channel only, and the list follows in its order', () => {
    // The studio lists each week's seven topics (content/weeks/overrides.json); the owner keeps Sunday free in English.
    const sundays = schedule({reserved: [{weekday: 'sunday', languages: ['en'], note: 'on-camera video'}]});
    const curriculum = {series: 'Test', topics: Array.from({length: 14}, (_, i) => ({...CURRICULUM.topics[0]!, id: `topic-${i + 1}`, title: `Topic ${i + 1}`}))};
    const ids = curriculum.topics.map((topic) => topic.id);
    const first = planWeek({week: WEEK, schedule: sundays, languages: LANGS, curriculum, ledger: emptyLedger(), otherWeeks: [], existing: null, overrides: ids.slice(0, 7), now: FRIDAY});
    const posted = {...first.manifest, slots: first.manifest.slots.map((slot) => ({...slot, status: 'scheduled' as const, videoId: `v-${slot.id}`}))};
    const next = planWeek({week: NEXT_WEEK, schedule: sundays, languages: LANGS, curriculum, ledger: emptyLedger(), otherWeeks: [posted], existing: null, overrides: ids.slice(7), now: new Date('2026-12-04T15:37:00Z')});
    const topicsOf = (language: string) => [...first.manifest.slots, ...next.manifest.slots].filter((slot) => slot.language === language).map((slot) => slot.topicId);
    // Hindi and Telugu show topic 7 on Sunday 6 December; English shows it on its next day, Monday, ahead of the list.
    expect(next.manifest.slots.filter((slot) => slot.date === '2026-12-07').map((slot) => `${slot.language} ${slot.topicId}`)).toEqual(['hi topic-8', 'te topic-8', 'en topic-7']);
    expect(topicsOf('en')).toEqual(ids.slice(0, 12));
    expect(topicsOf('hi')).toEqual(ids);
    expect(topicsOf('te')).toEqual(ids);
    // Topics 13 and 14 go out in English the week after, where they come first in turn; nothing for the owner to do.
    const later = (id: string) =>
      `"${id}" goes out in en in a later week: that channel has fewer free days this week than the list has topics (a day kept free for you, or a topic it lacked shown first), and the rest of the list follows there on the next days, in order.`;
    expect(next.notes).toEqual([later('topic-13'), later('topic-14')]);
    expect(first.notes).toEqual([later('topic-7')]);
  });

  it('loses no curriculum topic on any channel, week after week, with the studio\'s list of seven topics and a Sunday kept free in English', () => {
    // As the studio writes content/weeks/overrides.json: each week, the next seven topics of the curriculum, in day order.
    const sundays = schedule({reserved: [{weekday: 'sunday', languages: ['en'], note: 'on-camera video'}]});
    const curriculum = {series: 'Test', topics: Array.from({length: 50}, (_, i) => ({...CURRICULUM.topics[0]!, id: `topic-${i + 1}`, title: `Topic ${i + 1}`}))};
    const ids = curriculum.topics.map((topic) => topic.id);
    const weeks = ['2026-W49', '2026-W50', '2026-W51', '2026-W52', '2026-W53'];
    const done: Manifest[] = [];
    for (const [index, week] of weeks.entries()) {
      const friday = new Date(FRIDAY.getTime() + index * 7 * 86_400_000);
      const {manifest, notes} = planWeek({week, schedule: sundays, languages: LANGS, curriculum, ledger: emptyLedger(), otherWeeks: done, existing: null, overrides: ids.slice(7 * index, 7 * index + 7), now: friday});
      expect(manifest.slots, week).toHaveLength(20);
      expect(notes.filter((note) => note.includes('has no free day')), week).toEqual([]);
      done.push({...manifest, slots: manifest.slots.map((slot) => ({...slot, status: 'scheduled' as const, videoId: `v-${slot.id}`}))});
    }
    const order = (language: string) => done.flatMap((week) => week.slots).filter((slot) => slot.language === language).map((slot) => slot.topicId);
    // Every channel shows the curriculum in order, without a gap or a repeat: English, six a week, ends five topics behind.
    expect(order('hi')).toEqual(ids.slice(0, 35));
    expect(order('te')).toEqual(ids.slice(0, 35));
    expect(order('en')).toEqual(ids.slice(0, 30));
  });

  it('tells the day a channel that runs behind will show a topic, by planning the coming weeks ahead as their Friday runs would', () => {
    // English keeps Sunday free, so it falls one more topic behind every week: a topic it lacks goes out weeks later there.
    const sundays = schedule({reserved: [{weekday: 'sunday', languages: ['en'], note: 'on-camera video'}]});
    const curriculum = {series: 'Test', topics: Array.from({length: 40}, (_, i) => ({...CURRICULUM.topics[0]!, id: `topic-${i + 1}`, title: `Topic ${i + 1}`}))};
    const base = {schedule: sundays, languages: LANGS, curriculum, ledger: emptyLedger(), overridesFor: () => [] as string[], now: FRIDAY};
    const first = planWeek({week: WEEK, ...base, otherWeeks: [], existing: null, overrides: []});
    const ahead = forecastDays({...base, manifest: first.manifest, otherWeeks: []});
    // Hindi and Telugu show topic 7 on Sunday 6 December; English shows it on its next day, Monday 7 December.
    expect(ahead('topic-7', ['en'])).toEqual({en: '2026-12-07'});
    // Topic 20 is two weeks out in Hindi and Telugu, and three topics further back in English.
    expect(ahead('topic-20', ['en', 'hi', 'te'])).toEqual({hi: '2026-12-19', te: '2026-12-19', en: '2026-12-22'});
    // It is the day the next Friday's run then really gives it, once week 49 has gone out.
    const posted = {...first.manifest, slots: first.manifest.slots.map((slot) => ({...slot, status: 'scheduled' as const, videoId: `v-${slot.id}`}))};
    const second = planWeek({week: NEXT_WEEK, ...base, otherWeeks: [posted], existing: null, overrides: [], now: new Date('2026-12-04T15:37:00Z')});
    expect(second.manifest.slots.find((slot) => slot.topicId === 'topic-7' && slot.language === 'en')!.date).toBe('2026-12-07');
    // A topic the owner skipped on a channel gets no day there: only the owner's own list brings it back.
    const skipped = manifestOf('2026-W48', [slotOf('load-balancing', '2026-11-23', 'en', made({status: 'skipped'}))]);
    const without = plan({otherWeeks: [skipped]}).manifest;
    expect(forecastDays({...base, schedule: schedule(), curriculum: CURRICULUM, manifest: without, otherWeeks: [skipped]})('load-balancing', ['en', 'hi'])).toEqual({});
    // A later week's list is planned first, as its run would: in English after topic 7, which English lacks.
    const listed = forecastDays({...base, manifest: first.manifest, otherWeeks: [], overridesFor: (week) => (week === NEXT_WEEK ? ['topic-30'] : [])});
    expect(listed('topic-30', ['en', 'hi'])).toEqual({en: '2026-12-08', hi: '2026-12-07'});
    expect(listed('topic-7', ['en'])).toEqual({en: '2026-12-07'});
  });

  it('never gives a channel a topic the owner covered there with a video of their own, also in a week without a list', () => {
    // Two weeks with the studio's full lists, then one without; the owner covers the Sunday topics in English on camera.
    const sundays = schedule({reserved: [{weekday: 'sunday', languages: ['en'], note: 'on-camera video'}]});
    const curriculum = {series: 'Test', topics: Array.from({length: 30}, (_, i) => ({...CURRICULUM.topics[0]!, id: `topic-${i + 1}`, title: `Topic ${i + 1}`}))};
    const ids = curriculum.topics.map((topic) => topic.id);
    const fridays = [FRIDAY, new Date('2026-12-04T15:37:00Z'), new Date('2026-12-11T15:37:00Z')];
    const lists = [ids.slice(0, 7), ids.slice(7, 14), []];
    const english = (ownVideos: Array<{topicId: string; language: 'en'; date: string; url: null}>) => {
      const done: Manifest[] = [];
      for (const [index, week] of [WEEK, NEXT_WEEK, '2026-W51'].entries()) {
        const {manifest} = planWeek({week, schedule: sundays, languages: LANGS, curriculum, ledger: emptyLedger(), otherWeeks: done, existing: null, overrides: lists[index]!, ownVideos, now: fridays[index]!});
        done.push({...manifest, slots: manifest.slots.map((slot) => ({...slot, status: 'scheduled' as const, videoId: `v-${slot.id}`}))});
      }
      return done.flatMap((week) => week.slots).filter((slot) => slot.language === 'en').map((slot) => slot.topicId);
    };
    // Unrecorded, English shows each Sunday topic on its next day, as every topic: a second video of the one the owner covered.
    expect(english([])).toEqual(ids.slice(0, 18));
    // Recorded, English never gets those two, and every other topic still comes in order.
    const own = [{topicId: 'topic-7', language: 'en' as const, date: '2026-12-06', url: null}, {topicId: 'topic-14', language: 'en' as const, date: '2026-12-13', url: null}];
    expect(english(own)).toEqual(ids.slice(0, 20).filter((id) => id !== 'topic-7' && id !== 'topic-14'));
    // Not even the owner's list brings such a topic back on that channel, and the count of topics left knows it.
    const listed = planWeek({week: '2026-W51', schedule: sundays, languages: LANGS, curriculum, ledger: emptyLedger(), otherWeeks: [], existing: null, overrides: ['topic-7'], ownVideos: own, now: fridays[2]!});
    expect(listed.manifest.slots.filter((slot) => slot.topicId === 'topic-7').map((slot) => slot.language)).toEqual(['hi', 'te']);
    expect(listed.topicsLeft).toEqual({en: 22, hi: 23, te: 23});
  });

  it('counts a video handed over to be uploaded by hand as an upload: done on its channel, and shown by the series to the others', () => {
    const handed = [{date: '2026-11-27', topicId: 'load-balancing', language: 'en' as const, episode: 1, title: 'Load Balancing explained in 59 seconds'}];
    const uploaded = {published: [publication('load-balancing', 'en', 'v1')]};
    const days = (result: ReturnType<typeof plan>) => result.manifest.slots.map((slot) => `${slot.date} ${slot.language} ${slot.topicId}`);
    // English goes on with the next topic; the other channels still show it.
    expect(days(plan({manualPosts: handed})).slice(0, 3)).toEqual(['2026-11-30 hi load-balancing', '2026-11-30 te load-balancing', '2026-11-30 en what-is-mcp']);
    // Exactly as an upload the ledger records, also with a list of topics, which the channels that lack it follow.
    for (const overrides of [[], ['sharding']]) {
      const byHand = plan({manualPosts: handed, overrides});
      const throughApi = plan({ledger: uploaded, overrides});
      expect(days(byHand)).toEqual(days(throughApi));
      expect(byHand.notes).toEqual(throughApi.notes);
      expect(byHand.topicsLeft).toEqual(throughApi.topicsLeft);
    }
    // The coming weeks count it as well: English never gets a day for it.
    const week = plan({manualPosts: handed}).manifest;
    const ahead = (manualPosts: typeof handed) =>
      forecastDays({schedule: schedule(), languages: LANGS, curriculum: CURRICULUM, ledger: emptyLedger(), overridesFor: () => [], manualPosts, manifest: week, otherWeeks: [], now: FRIDAY})('load-balancing', ['en']);
    expect(ahead([])).toEqual({en: '2026-12-07'});
    expect(ahead(handed)).toEqual({});
  });

  it('keeps only the named video of the day free when a channel posts more than once a day', () => {
    const twice = schedule({perChannelPerDay: 2, publishAt: {en: ['09:00', '20:30'], hi: ['08:00', '19:00'], te: ['08:30', '19:30']}, reserved: [{weekday: 'monday', languages: ['en', 'te'], index: 2}]});
    const {manifest} = plan({schedule: twice, dates: ['2026-11-30']});
    expect(manifest.slots.map((slot) => `${slot.index} ${slot.language}`)).toEqual(['1 hi', '1 te', '1 en', '2 hi']);
  });

  it('counts the topics left for later weeks in each language', () => {
    expect(plan().topicsLeft).toEqual({en: 3, hi: 3, te: 3});
    const ledger = {published: [publication('cdn', 'hi', 'c')]};
    expect(plan({ledger, languages: ['en', 'hi']}).topicsLeft).toEqual({en: 3, hi: 2});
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

  it('takes a day the owner gave to another topic from whichever copy knows it', () => {
    const skippedSlot = slotOf('caching', '2026-12-02', 'en', made({status: 'skipped'}));
    const replacement = slotOf('cdn', '2026-12-02', 'en');
    const behind = manifestOf(WEEK, [skippedSlot], {updatedAt: '2026-11-27T16:00:00.000Z'});
    const ahead = manifestOf(WEEK, [replacement], {updatedAt: '2026-11-28T04:00:00.000Z', replaced: [skippedSlot]});
    for (const merged of [mergeManifests(behind, ahead), mergeManifests(ahead, behind)]) {
      expect(merged.slots.map((slot) => `${slot.id} ${slot.topicId}`)).toEqual(['2026-12-02-1-en cdn']);
      expect(merged.replaced.map((slot) => slot.topicId)).toEqual(['caching']);
    }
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
