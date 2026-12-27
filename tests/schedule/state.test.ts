import {describe, expect, it} from 'vitest';
import {LANGUAGES} from '../../src/core/languages';
import {quotaSchema} from '../../src/schedule/settings';
import {deletedBeforeTime, dueForCheck, dueForUpload, formatWeekStatus, ownersSlots, quotaToday, reconcile, scheduleChanges, seenFromListing, weekReadme, weekView} from '../../src/schedule/state';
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

describe('slots kept free for the owner', () => {
  const sundays = () => schedule({reserved: [{weekday: 'monday', languages: ['en'], note: 'on-camera video'}]});

  it('never lets a video made for a slot before it was kept free be approved or uploaded, and gives it back when the reservation goes', () => {
    const listing = {Approved: ['2026-11-30 Mon 1 EN Load Balancing.mp4']};
    const kept = reconcile(week(), {seen: seenFromListing(listing), ledger: emptyLedger(), now: SATURDAY, minLeadMinutes: 20, reserved: sundays().reserved});
    expect(kept.manifest.slots.find((slot) => slot.id === '2026-11-30-1-en')!.status).toBe('reserved');
    expect(kept.changes).toContain('Mon 30 Nov 20:30 EN Load Balancing: review -> reserved (kept free for on-camera video)');
    expect(dueForUpload(kept.manifest, new Date('2026-11-29T06:41:00Z'), sundays()).map((slot) => slot.id)).toEqual([]);
    // It is not missed at its time either: the slot is the owner's.
    expect(reconcile(kept.manifest, {seen: seenFromListing(listing), ledger: emptyLedger(), now: new Date('2026-11-30T16:00:00Z'), minLeadMinutes: 20, reserved: sundays().reserved}).manifest.slots.find((slot) => slot.id === '2026-11-30-1-en')!.status).toBe('reserved');
    const back = reconcile(kept.manifest, {seen: seenFromListing(listing), ledger: emptyLedger(), now: SATURDAY, minLeadMinutes: 20});
    expect(back.manifest.slots.find((slot) => slot.id === '2026-11-30-1-en')!.status).toBe('approved');
  });

  it('says in README.txt and week status which slots are the owner\'s, also when the week has no video there', () => {
    const view = weekView({schedule: {...sundays(), reserved: [{weekday: 'monday' as const, languages: ['en' as const], note: 'on-camera video'}, {weekday: 'sunday' as const, languages: ['hi' as const], note: 'live Q&A'}]}, languages: LANGUAGES});
    const manifest = reconcile(week(), {seen: null, ledger: emptyLedger(), now: SATURDAY, minLeadMinutes: 20, reserved: view.reserved}).manifest;
    const readme = weekReadme(manifest, SATURDAY, [], view);
    expect(readme).toContain(
      'KEPT FREE FOR YOUR OWN VIDEOS (nothing is made or posted in these slots)\n' +
        'Mon 30 Nov 20:30  EN  on-camera video: a video of the series was made here before the slot was kept free; it is not posted\n' +
        'Sun 6 Dec 19:00  HI  live Q&A',
    );
    expect(readme).toContain('Sun 6 Dec 19:00  HI  (yours)  -  kept free for live Q&A');
    expect(readme).toContain('Mon 30 Nov 20:30  EN  Load Balancing  -  not posted: the slot is kept free for on-camera video');
    const status = formatWeekStatus(manifest, SATURDAY, view);
    // Both slots kept free count: the one the week has no video in, and the one holding a video made there before.
    expect(status).toMatch(/2 slots kept free for your own videos\./);
    expect(status).toMatch(/Sun 6 Dec\n {2}19:00 HI {2}\(yours\) +kept free for live Q&A; nothing is made or posted {3}\[2026-12-06-1-hi\]/);
  });

  it('says in week status, whatever became of the video of the series there, that its slot is kept free, and counts every such slot', () => {
    const view = weekView({schedule: schedule({reserved: [{weekday: 'monday', languages: ['en', 'hi'], note: 'live video'}, {weekday: 'tuesday', languages: ['en'], note: 'Q&A'}, {weekday: 'sunday', languages: ['te'], note: 'on-camera video'}]}), languages: LANGUAGES});
    const held = manifestOf(WEEK, [
      slotOf('load-balancing', '2026-11-30', 'en', made({status: 'missed'})),
      slotOf('load-balancing', '2026-11-30', 'hi', made({status: 'skipped'})),
      // Not reconciled since the slot was kept free, as week plan shows a week: still in Review in the record.
      slotOf('what-is-mcp', '2026-12-01', 'en', made()),
      slotOf('caching', '2026-12-02', 'en', made()),
    ]);
    const tuesday = new Date('2026-12-01T03:30:00Z');
    const status = formatWeekStatus(held, tuesday, view);
    expect(status).toMatch(/19:00 HI {2}Load Balancing +skipped \(the slot is kept free for live video\) {3}\[2026-11-30-1-hi\]/);
    expect(status).toMatch(/20:30 EN {2}Load Balancing +missed its time, not posted \(the slot is kept free for live video\) {3}\[2026-11-30-1-en\]/);
    expect(status).toMatch(/20:30 EN {2}What Is MCP\? +in Review \(the slot is kept free for Q&A; it is not posted\) {3}\[2026-12-01-1-en\]/);
    expect(status).toMatch(/20:30 EN {2}Caching +in Review {3}\[2026-12-02-1-en\]/);
    // Monday's two, Tuesday's, and Sunday's, which the week has no video in.
    expect(status).toMatch(/4 videos: [^\n]*\. 4 slots kept free for your own videos\./);
    expect(ownersSlots(held, view, tuesday)).toHaveLength(4);
    // README.txt says the same in its list of the week.
    expect(weekReadme(held, tuesday, [], view)).toContain('Mon 30 Nov 19:00  HI  Load Balancing  -  skipped (the slot is kept free for live video)');
  });

  it('lists only the slots kept free on the channels the weeks are made for, as with an English channel alone', () => {
    const view = {...schedule({reserved: [{weekday: 'sunday', languages: ['en', 'hi', 'te'], note: 'on-camera video'}]}), languages: ['en' as const]};
    const english = manifestOf(WEEK, [slotOf('load-balancing', '2026-11-30', 'en', made()), slotOf('what-is-mcp', '2026-12-01', 'en', made())]);
    expect(ownersSlots(english, view, SATURDAY).map((slot) => slot.id)).toEqual(['2026-12-06-1-en']);
    const status = formatWeekStatus(english, SATURDAY, view);
    expect(status).toMatch(/2 videos: 2 in Review\. 1 slot kept free for your own video\./);
    expect(status).toMatch(/Sun 6 Dec\n {2}20:30 EN {2}\(yours\) +kept free for on-camera video; nothing is made or posted {3}\[2026-12-06-1-en\]\n\nAs of/);
    expect(weekReadme(english, SATURDAY, [], view)).not.toMatch(/ (HI|TE) /);
  });

  it('lists every slot kept free with the state of the video of the series made, planned or skipped there before, as week_status gives them', () => {
    const view = weekView({schedule: schedule({reserved: [{weekday: 'monday', languages: ['en', 'hi'], note: 'live video'}, {weekday: 'wednesday', languages: ['en'], note: 'Q&A'}, {weekday: 'sunday', languages: ['te'], note: 'on-camera video'}]}), languages: LANGUAGES});
    const held = manifestOf(WEEK, [
      slotOf('load-balancing', '2026-11-30', 'en', made()),
      slotOf('load-balancing', '2026-11-30', 'hi', made({status: 'skipped'})),
      slotOf('caching', '2026-12-02', 'en', {status: 'planned'}),
    ]);
    const manifest = reconcile(held, {seen: null, ledger: emptyLedger(), now: SATURDAY, minLeadMinutes: 20, reserved: view.reserved}).manifest;
    expect(ownersSlots(manifest, view, SATURDAY).map(({id, note, status, holds}) => ({id, note, status, holds}))).toEqual([
      {id: '2026-11-30-1-hi', note: 'live video', status: 'skipped', holds: 'a video of the series planned here before the slot was kept free is skipped; it is not posted'},
      {id: '2026-11-30-1-en', note: 'live video', status: 'reserved', holds: 'a video of the series was made here before the slot was kept free; it is not posted'},
      {id: '2026-12-02-1-en', note: 'Q&A', status: 'reserved', holds: 'a video of the series was planned here before the slot was kept free; it is not made'},
      {id: '2026-12-06-1-te', note: 'on-camera video', status: null, holds: null},
    ]);
    // README.txt lists the same, in the same words.
    expect(weekReadme(manifest, SATURDAY, [], view)).toContain('Mon 30 Nov 19:00  HI  live video: a video of the series planned here before the slot was kept free is skipped; it is not posted');
  });
});

describe('a video taken out of Approved after its upload', () => {
  const uploaded = () =>
    manifestOf(WEEK, [
      slotOf('load-balancing', '2026-11-30', 'en', made({status: 'scheduled', videoId: 'v1', url: 'u1'})),
      slotOf('load-balancing', '2026-11-30', 'hi', made({status: 'scheduled', videoId: 'v2', url: 'u2'})),
      slotOf('what-is-mcp', '2026-12-01', 'en', made({status: 'withdrawn', videoId: 'v3', url: 'u3'})),
    ]);
  const changes = (listing: Parameters<typeof seenFromListing>[0], now = new Date('2026-11-29T12:41:00Z'), manifest = uploaded()) =>
    scheduleChanges(manifest, seenFromListing(listing), now, schedule()).map(({slot, change}) => `${change} ${slot.id}`);

  it('is taken off the schedule when its .mp4 is in Skipped, or back in Review, before its time', () => {
    expect(changes({Skipped: ['2026-11-30 Mon 1 EN Load Balancing.mp4'], Review: ['2026-11-30 Mon 1 HI Load Balancing.mp4']})).toEqual(['withdraw 2026-11-30-1-hi', 'withdraw 2026-11-30-1-en']);
  });

  it('is left alone when its files were tidied away or are where the publish job put them, and after its time', () => {
    expect(changes({Posted: ['2026-11-30 Mon 1 HI Load Balancing.mp4']})).toEqual([]);
    expect(changes({})).toEqual([]);
    expect(changes({Skipped: ['2026-11-30 Mon 1 EN Load Balancing.mp4']}, new Date('2026-11-30T15:01:00Z'))).toEqual([]);
  });

  it('is named when its .mp4 is in none of the folders before its time, but not after it, nor in a slot kept free', () => {
    const before = new Date('2026-11-29T12:41:00Z');
    expect(deletedBeforeTime(uploaded(), seenFromListing({Posted: ['2026-11-30 Mon 1 HI Load Balancing.mp4']}), before).map((slot) => slot.id)).toEqual(['2026-11-30-1-en']);
    // Gone after its time is tidying up; a video taken off its schedule is not going out anyway.
    expect(deletedBeforeTime(uploaded(), seenFromListing({}), new Date('2026-11-30T15:01:00Z'))).toEqual([]);
    expect(deletedBeforeTime(uploaded(), seenFromListing({}), before, schedule({reserved: [{weekday: 'monday', languages: ['en', 'hi']}]}))).toEqual([]);
  });

  it('is scheduled again when the owner moves it back to Approved in time', () => {
    expect(changes({Approved: ['2026-12-01 Tue 1 EN What Is MCP.mp4']})).toEqual(['reschedule 2026-12-01-1-en']);
    // Closer to its time than an upload is allowed: it stays off.
    expect(changes({Approved: ['2026-12-01 Tue 1 EN What Is MCP.mp4']}, new Date('2026-12-01T14:45:00Z'))).toEqual([]);
  });

  it('is taken off its schedule in a slot kept free for the owner, whatever its folder, and not put back while the slot is', () => {
    // Kept free after the videos went up: nothing is posted in such a slot, as nothing approved there is uploaded.
    const reserved = schedule({reserved: [{weekday: 'monday', languages: ['en', 'hi']}, {weekday: 'tuesday', languages: ['en']}]});
    const kept = (listing: Parameters<typeof seenFromListing>[0], now = new Date('2026-11-29T12:41:00Z')) =>
      scheduleChanges(uploaded(), seenFromListing(listing), now, reserved).map(({slot, change, because}) => `${change} ${slot.id} ${because}`);
    const both = ['withdraw 2026-11-30-1-hi reserved', 'withdraw 2026-11-30-1-en reserved'];
    expect(kept({Posted: ['2026-11-30 Mon 1 EN Load Balancing.mp4', '2026-11-30 Mon 1 HI Load Balancing.mp4']})).toEqual(both);
    expect(kept({Skipped: ['2026-11-30 Mon 1 EN Load Balancing.mp4'], Approved: ['2026-11-30 Mon 1 HI Load Balancing.mp4']})).toEqual(both);
    // The video taken off before, moved back to Approved: it stays off while its slot is kept free.
    expect(kept({Approved: ['2026-12-01 Tue 1 EN What Is MCP.mp4']})).toEqual(both);
    // After its time the job can no longer change it.
    expect(kept({}, new Date('2026-11-30T15:01:00Z'))).toEqual([]);
    // Without the reservation the folders decide, as for any video.
    expect(scheduleChanges(uploaded(), seenFromListing({Posted: ['2026-11-30 Mon 1 EN Load Balancing.mp4']}), new Date('2026-11-29T12:41:00Z'), schedule())).toEqual([]);
  });

  it('says in README.txt and week status what became of a video uploaded in a slot later kept free for the owner', () => {
    const view = weekView({schedule: schedule({reserved: [{weekday: 'monday', languages: ['en'], note: 'on-camera video'}, {weekday: 'tuesday', languages: ['en'], note: 'live Q&A'}]}), languages: LANGUAGES});
    const before = new Date('2026-11-29T12:41:00Z');
    const readme = weekReadme(uploaded(), before, [], view);
    expect(readme).toContain(
      'KEPT FREE FOR YOUR OWN VIDEOS (nothing is made or posted in these slots)\n' +
        "Mon 30 Nov 20:30  EN  on-camera video: a video of the series was uploaded here before the slot was kept free; the next publish run takes it off YouTube's schedule\n" +
        'Tue 1 Dec 20:30  EN  live Q&A: a video of the series was uploaded here before the slot was kept free; taken off its schedule; private on YouTube',
    );
    expect(ownersSlots(uploaded(), view, before).map((slot) => `${slot.id} ${slot.holds}`)).toEqual([
      "2026-11-30-1-en a video of the series was uploaded here before the slot was kept free; the next publish run takes it off YouTube's schedule",
      '2026-12-01-1-en a video of the series was uploaded here before the slot was kept free; taken off its schedule; private on YouTube',
    ]);
    expect(formatWeekStatus(uploaded(), before, view)).toMatch(/20:30 EN {2}Load Balancing +on YouTube, goes public at its time \(the slot is kept free for on-camera video: the next publish run takes it off YouTube's schedule\)/);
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

  it('says when the week\'s videos are uploaded, and what moving one to Skipped does after that', () => {
    const text = weekReadme(week(), FRIDAY, [], weekView({schedule: schedule(), languages: LANGUAGES}));
    expect(text).toContain('The publish job uploads each approved video up to 36 hours before its time, private and scheduled,');
    // Monday 19:00 in Kolkata, less 36 hours.
    expect(text).toContain("This week's first videos can go up from Sun 29 Nov 07:00.");
    expect(text).toContain('Move it to Skipped before its time: the next publish run\ntakes it off YouTube\'s schedule and it stays private there.');
    expect(text).toContain('After its time it is public: only YouTube Studio can take it down.');
    expect(text).toContain('Deleting the .mp4 of an uploaded video does not take it off the schedule (deleting can also be tidying up): the next\npublish run before its time fails once and names it, with its time and the YouTube Studio link. Move it to Skipped instead.');
  });
});
