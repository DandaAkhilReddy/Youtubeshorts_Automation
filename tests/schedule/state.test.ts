import {describe, expect, it} from 'vitest';
import {quotaSchema} from '../../src/schedule/settings';
import {dueForCheck, dueForUpload, formatWeekStatus, quotaToday, reconcile, seenFromListing, weekReadme} from '../../src/schedule/state';
import {FRIDAY, WEEK, emptyLedger, made, manifestOf, publication, schedule, slotOf} from './fixtures';

/** Saturday 28 November, 12:00 in Kolkata: the owner is reviewing week 49. */
const SATURDAY = new Date('2026-11-28T06:30:00Z');

const week = () =>
  manifestOf(WEEK, [
    slotOf('load-balancing', '2026-11-30', 'en', made()),
    slotOf('load-balancing', '2026-11-30', 'hi', made()),
    slotOf('what-is-mcp', '2026-12-01', 'en', made()),
    slotOf('caching', '2026-12-02', 'en', {status: 'planned'}),
  ]);

const run = (manifest = week(), listing: Parameters<typeof seenFromListing>[0] | null = {}, now = SATURDAY, ledger = emptyLedger()) =>
  reconcile(manifest, {seen: listing === null ? null : seenFromListing(listing), ledger, now, minLeadMinutes: 20});

describe('reconcile', () => {
  it('takes the owner\'s decision from the folder the .mp4 is in', () => {
    const {manifest, changes} = run(week(), {
      Approved: ['2026-11-30 Mon 1 EN Load Balancing.mp4'],
      Skipped: ['2026-11-30 Mon 1 HI Load Balancing.mp4'],
      Review: ['2026-12-01 Tue 1 EN What Is MCP.mp4', '2026-11-30 Mon 1 HI Load Balancing.srt'],
    });
    expect(manifest.slots.map((slot) => slot.status)).toEqual(['skipped', 'approved', 'review', 'planned']);
    expect(manifest.slots[1]!.approvedAt).toBe(SATURDAY.toISOString());
    expect(changes).toContain('Mon 30 Nov 20:30 EN Load Balancing: review -> approved (moved to Approved)');
  });

  it('lets the owner change their mind before the video is uploaded', () => {
    const approved = run(week(), {Approved: ['2026-11-30 Mon 1 EN Load Balancing.mp4']}).manifest;
    const back = run(approved, {Skipped: ['2026-11-30 Mon 1 EN Load Balancing.mp4']}).manifest;
    expect(back.slots.find((slot) => slot.language === 'en' && slot.date === '2026-11-30')!.status).toBe('skipped');
  });

  it('never posts a video whose folders disagree, or that is in Posted without having been uploaded, or that is gone', () => {
    const {manifest, warnings} = run(week(), {
      Approved: ['2026-11-30 Mon 1 EN Load Balancing.mp4'],
      Skipped: ['2026-11-30 Mon 1 EN Load Balancing.mp4'],
      Posted: ['2026-11-30 Mon 1 HI Load Balancing.mp4'],
    });
    expect(manifest.slots.slice(0, 3).map((slot) => slot.status)).toEqual(['skipped', 'skipped', 'skipped']);
    expect(warnings.join('\n')).toMatch(/both Approved and Skipped/);
    expect(warnings.join('\n')).toMatch(/is in Posted, but it was never uploaded/);
    expect(warnings.join('\n')).toMatch(/What Is MCP\.mp4 is in none of the week's folders/);
  });

  it('does not look for the files of a video skipped before it was made', () => {
    const skippedEarly = manifestOf(WEEK, [slotOf('caching', '2026-12-02', 'en', {status: 'skipped'})]);
    const {manifest, warnings} = run(skippedEarly, {});
    expect(manifest.slots[0]!.status).toBe('skipped');
    expect(warnings).toEqual([]);
  });

  it('keeps the decisions it had when storage was not looked at', () => {
    const approved = run(week(), {Approved: ['2026-11-30 Mon 1 EN Load Balancing.mp4'], Review: ['2026-11-30 Mon 1 HI Load Balancing.mp4', '2026-12-01 Tue 1 EN What Is MCP.mp4']}).manifest;
    expect(run(approved, null).manifest.slots.map((slot) => slot.status)).toEqual(['review', 'approved', 'review', 'planned']);
  });

  it('marks a video missed when its time comes before it is uploaded, whether it was approved or not', () => {
    // Monday 30 November 20:20 in Kolkata: English is ten minutes away, Hindi went out at 19:00.
    const now = new Date('2026-11-30T14:50:00Z');
    const {manifest, changes} = run(week(), {Approved: ['2026-11-30 Mon 1 EN Load Balancing.mp4'], Review: ['2026-11-30 Mon 1 HI Load Balancing.mp4', '2026-12-01 Tue 1 EN What Is MCP.mp4']}, now);
    expect(manifest.slots.map((slot) => slot.status)).toEqual(['missed', 'missed', 'review', 'planned']);
    expect(changes.join('\n')).toMatch(/Mon 30 Nov 19:00 HI Load Balancing: review -> missed \(it was still in Review at its time\)/);
    expect(changes.join('\n')).toMatch(/Mon 30 Nov 20:30 EN Load Balancing: approved -> missed \(it was approved but not uploaded in time\)/);
    // A missed video stays missed, even if it is approved afterwards.
    const later = run(manifest, {Approved: ['2026-11-30 Mon 1 HI Load Balancing.mp4']}, now).manifest;
    expect(later.slots.find((slot) => slot.id === '2026-11-30-1-hi')!.status).toBe('missed');
  });

  it('believes the ledger over everything: a topic on YouTube is recorded as posted and never uploaded again', () => {
    const ledger = {published: [publication('load-balancing', 'en', 'vidEN', '2026-11-29T07:00:00.000Z')]};
    const {manifest, changes} = run(week(), {Approved: ['2026-11-30 Mon 1 EN Load Balancing.mp4']}, SATURDAY, ledger);
    const english = manifest.slots.find((slot) => slot.id === '2026-11-30-1-en')!;
    expect(english).toMatchObject({status: 'scheduled', videoId: 'vidEN', url: 'https://www.youtube.com/shorts/vidEN'});
    expect(changes.join('\n')).toMatch(/the ledger records it on YouTube/);
    expect(dueForUpload(manifest, SATURDAY, schedule())).toEqual([]);
  });

  it('warns when the ledger and the week disagree about which video is the one on YouTube', () => {
    const uploaded = manifestOf(WEEK, [slotOf('load-balancing', '2026-11-30', 'en', made({status: 'scheduled', videoId: 'mine', url: 'u-mine'}))]);
    const ledger = {published: [publication('load-balancing', 'en', 'other')]};
    expect(run(uploaded, {}, SATURDAY, ledger).warnings[0]).toMatch(/uploaded u-mine, but the ledger records https:\/\/www\.youtube\.com\/shorts\/other/);
    expect(run(uploaded, {}, SATURDAY, emptyLedger()).warnings[0]).toMatch(/the ledger does not list it\. The publish job adds it back/);
  });
});

describe('what is due', () => {
  it('uploads approved videos up to the configured hours ahead, never too close to their time', () => {
    const manifest = run(week(), {Approved: ['2026-11-30 Mon 1 EN Load Balancing.mp4', '2026-11-30 Mon 1 HI Load Balancing.mp4', '2026-12-01 Tue 1 EN What Is MCP.mp4']}).manifest;
    // Sunday 29 November, 12:11 in Kolkata: Monday's videos are 31 and 32 hours away, Tuesday's 56.
    const sunday = new Date('2026-11-29T06:41:00Z');
    expect(dueForUpload(manifest, sunday, schedule()).map((slot) => slot.id)).toEqual(['2026-11-30-1-hi', '2026-11-30-1-en']);
    expect(dueForUpload(manifest, sunday, schedule({uploadAheadHours: 12}))).toEqual([]);
    // Monday 20:15: English is a quarter of an hour away, closer than the 20 minutes an upload needs.
    expect(dueForUpload(manifest, new Date('2026-11-30T14:45:00Z'), schedule()).map((slot) => slot.id)).toEqual(['2026-12-01-1-en']);
  });

  it('checks uploaded videos once their time has passed, for a week', () => {
    const manifest = manifestOf(WEEK, [
      slotOf('load-balancing', '2026-11-30', 'hi', made({status: 'scheduled', videoId: 'v1', url: 'u1'})),
      slotOf('load-balancing', '2026-11-30', 'en', made({status: 'scheduled', videoId: 'v2', url: 'u2'})),
      slotOf('what-is-mcp', '2026-12-01', 'en', made({status: 'public', videoId: 'v3', url: 'u3'})),
    ]);
    const evening = new Date('2026-11-30T14:00:00Z'); // 19:30: Hindi went out half an hour ago, English is at 20:30
    expect(dueForCheck(manifest, evening).map((slot) => slot.videoId)).toEqual(['v1']);
    expect(dueForCheck(manifest, new Date('2026-12-09T00:00:00Z'))).toEqual([]);
  });
});

describe('quotaToday', () => {
  const quota = quotaSchema.parse({});
  it('counts the uploads of the current Pacific day in the ledger', () => {
    const now = new Date('2026-12-01T10:00:00Z'); // 02:00 Pacific on 1 December
    const ledger = {published: [publication('a', 'en', '1', '2026-12-01T08:30:00.000Z'), publication('b', 'en', '2', '2026-12-01T07:30:00.000Z'), publication('c', 'en', '3', '2026-12-01T09:59:00.000Z')]};
    expect(quotaToday(ledger, now, quota)).toMatchObject({uploadsUsed: 2, uploadsLeft: 98, unitsUsed: 920, unitsLeft: 9080, canUpload: true, reason: null});
  });

  it('stops when either bucket cannot hold another video', () => {
    const now = new Date('2026-12-01T10:00:00Z');
    const ledger = {published: [publication('a', 'en', '1', '2026-12-01T09:00:00.000Z'), publication('b', 'hi', '2', '2026-12-01T09:01:00.000Z')]};
    const small = quotaSchema.parse({unitsPerDay: 1000});
    expect(quotaToday(ledger, now, small)).toMatchObject({canUpload: false});
    expect(quotaToday(ledger, now, small).reason).toMatch(/about 920 of the project's 1000 daily quota units are used/);
    expect(quotaToday(ledger, now, quotaSchema.parse({uploadsPerDay: 2})).reason).toMatch(/2 videos were uploaded today \(Pacific Time\) and the project's upload allowance is 2 a day/);
    expect(quotaToday(emptyLedger(), now, quota, 9000).canUpload).toBe(true);
    expect(quotaToday(emptyLedger(), now, quota, 9600).canUpload).toBe(false);
  });
});

describe('what the owner reads', () => {
  it('lists the week by day with each video\'s state and id', () => {
    const text = formatWeekStatus(week(), FRIDAY);
    expect(text).toMatch(/^Week 2026-W49: Monday 30 November 2026 to Sunday 6 December 2026, times in Asia\/Kolkata\./);
    expect(text).toMatch(/4 videos: 3 in Review, 1 not made yet\./);
    expect(text).toMatch(/Mon 30 Nov\n {2}19:00 HI {2}Load Balancing +in Review +\[2026-11-30-1-hi\]/);
    expect(text).toMatch(/As of 2026-11-27 21:07\.$/);
  });

  it('writes a README that says how to approve, that unapproved videos are not posted, and lists the week', () => {
    const text = weekReadme(week(), FRIDAY, ['The OneDrive sign-in runs out on 20 February 2027.']);
    expect(text).toContain('Move each video you want posted to the Approved folder');
    expect(text).toContain('Anything still in Review when its time comes is NOT posted.');
    expect(text).toContain('The OneDrive sign-in runs out on 20 February 2027.');
    expect(text).toContain('Mon 30 Nov 19:00  HI  Load Balancing  -  in Review');
    expect(text).toContain('Wed 2 Dec 20:30  EN  Caching  -  not made yet');
  });
});
