/**
 * The schedule's settings: what config/channel.json may say, and what it is
 * refused for.
 */
import {describe, expect, it} from 'vitest';
import {configSchema, loadConfig} from '../../src/pipeline/config';
import {comingWeek} from '../../src/schedule/plan';
import {reservationFor, reservedCells, scheduleSchema, storageSchema} from '../../src/schedule/settings';
import {testConfig} from '../pipeline/project';

describe('schedule settings', () => {
  it('keeps no slot free unless the owner names one', () => {
    expect(scheduleSchema.parse({}).reserved).toEqual([]);
    // Nor does a whole config that names none. Not the committed one: which slots to keep free is the owner's choice.
    const {reserved: _reserved, ...schedule} = testConfig().schedule;
    expect(configSchema.parse({...testConfig(), schedule}).schedule.reserved).toEqual([]);
  });

  it('reads a slot kept free for the owner, and finds it by day, video and channel', () => {
    const schedule = scheduleSchema.parse({reserved: [{weekday: 'sunday', languages: ['en'], note: "owner's on-camera video"}]});
    expect(reservationFor(schedule, '2026-12-06', 1, 'en')).toEqual({weekday: 'sunday', languages: ['en'], note: "owner's on-camera video"});
    expect(reservationFor(schedule, '2026-12-06', 1, 'hi')).toBeNull();
    expect(reservationFor(schedule, '2026-12-05', 1, 'en')).toBeNull();
    expect(reservedCells(schedule, ['2026-12-05', '2026-12-06'])).toEqual([{id: '2026-12-06-1-en', date: '2026-12-06', index: 1, time: '20:30', language: 'en', note: "owner's on-camera video"}]);
    // Without a note it says whose it is.
    expect(scheduleSchema.parse({reserved: [{weekday: 'sunday', languages: ['te']}]}).reserved[0]!.note).toBe("the owner's own video");
  });

  it('refuses a reservation it cannot place', () => {
    expect(() => scheduleSchema.parse({reserved: [{weekday: 'sunday', languages: []}]})).toThrow();
    expect(() => scheduleSchema.parse({reserved: [{weekday: 'sun', languages: ['en']}]})).toThrow();
    expect(() => scheduleSchema.parse({reserved: [{weekday: 'sunday', languages: ['en'], index: 2}]})).toThrow(/there is 1 video a day per channel, so there is no video 2 to keep free/);
  });

  it('refuses a week that starts on Saturday, which would leave no weekend to review it', () => {
    expect(scheduleSchema.safeParse({weekStartsOn: 'saturday'}).error?.issues[0]?.message).toMatch(/^use "monday" or "sunday": the week is made on Friday and reviewed over the weekend before it starts/);
    // With a Sunday week, the Saturday catch-up run finishes the week Friday made, not the one after.
    const sunday = scheduleSchema.parse({weekStartsOn: 'sunday'});
    expect(comingWeek(new Date('2026-11-27T15:37:00Z'), sunday)).toBe(comingWeek(new Date('2026-11-28T03:37:00Z'), sunday));
  });

  it('signs in with personal Microsoft accounts only, unless told otherwise', () => {
    expect(storageSchema.parse({}).onedrive.tenant).toBe('consumers');
    expect(loadConfig().storage.onedrive.tenant).toBe('consumers');
  });
});
