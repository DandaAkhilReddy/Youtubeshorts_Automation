/**
 * A small curriculum and schedule for the planning tests, and helpers to build
 * manifests by hand.
 */
import type {Language} from '../../src/core/languages';
import {sortSlots, type Manifest, type Slot} from '../../src/schedule/manifest';
import {newSlot} from '../../src/schedule/plan';
import {scheduleSchema, type Schedule} from '../../src/schedule/settings';
import type {Curriculum, Ledger, Publication} from '../../src/pipeline/topics';

const topic = (id: string, title: string) => ({id, title, kicker: 'Scaling', summary: 'A topic.', keyPoints: ['one', 'two', 'three'], visualHint: 'boxes', visuals: ['diagram' as const]});

export const TOPICS = [
  topic('load-balancing', 'Load Balancing'),
  topic('what-is-mcp', 'What Is MCP?'),
  topic('mcp-tools-list', 'tools/list: Tool Discovery'),
  topic('caching', 'Caching'),
  topic('sharding', 'Sharding'),
  topic('queues', 'Queues'),
  topic('rate-limiting', 'Rate Limiting'),
  topic('consistent-hashing', 'Consistent Hashing'),
  topic('replication', 'Replication'),
  topic('cdn', 'CDN'),
];

export const CURRICULUM: Curriculum = {series: 'Test', topics: TOPICS};

/** The default schedule: Asia/Kolkata, one video per channel per day, en 20:30, hi 19:00, te 19:30. */
export const schedule = (overrides: Record<string, unknown> = {}): Schedule => scheduleSchema.parse(overrides);

/** Friday evening before week 49 of 2026, when the weekly job runs. */
export const FRIDAY = new Date('2026-11-27T15:37:00Z');
export const WEEK = '2026-W49';
export const NEXT_WEEK = '2026-W50';

export const LANGS: Language[] = ['en', 'hi', 'te'];

export const emptyLedger = (): Ledger => ({published: []});

export const publication = (topicId: string, language: Language, videoId: string, publishedAt = '2026-11-20T10:00:00.000Z'): Publication => ({
  topicId,
  language,
  videoId,
  url: `https://www.youtube.com/shorts/${videoId}`,
  channelId: `UC_${language}`,
  privacyStatus: 'private',
  publishedAt,
});

/** A manifest holding the given slots, in the order a week file keeps them (by time). */
export function manifestOf(week: string, slots: Slot[], extra: Partial<Manifest> = {}): Manifest {
  return {
    version: 1,
    week,
    timezone: 'Asia/Kolkata',
    weekStartsOn: 'monday',
    firstDay: '2026-11-30',
    lastDay: '2026-12-06',
    createdAt: FRIDAY.toISOString(),
    updatedAt: FRIDAY.toISOString(),
    slots: sortSlots(slots),
    ...extra,
    replaced: extra.replaced ?? [],
  };
}

/** A slot of a topic on a date, made and in a given state. */
export function slotOf(topicId: string, date: string, language: Language, patch: Partial<Slot> = {}, index = 1): Slot {
  const found = TOPICS.find((t) => t.id === topicId)!;
  return {...newSlot({date, index, language, topic: found, episode: TOPICS.indexOf(found) + 1, schedule: schedule()}), ...patch};
}

/** What a slot looks like once it has been made and put in Review. */
export const made = (patch: Partial<Slot> = {}): Partial<Slot> => ({
  status: 'review',
  metadata: {title: 'A title', description: 'A description', tags: ['tag']},
  videoSha256: 'a'.repeat(64),
  storyboardSha256: 'b'.repeat(64),
  template: 'sketch',
  narrated: true,
  hasCaptions: true,
  producedAt: FRIDAY.toISOString(),
  attempts: 1,
  ...patch,
});
