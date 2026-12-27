/** What a film sounds like besides its voice, as plan.json says it: the room of every photograph, silences, sounds an author asks for. audio/mix.py plays it. */
import NAMES from '../audio/names.json';
import type {PlannedAct, PlannedShot, Photos} from './types';

export const SOUND_NAMES: Record<string, string> = NAMES;
/** Actions nobody sees: they do not count as a change of the picture, and may last longer than their shot. */
export const HEARD = new Set(['sound', 'hush', 'stop']);

export type Room = 'desk' | 'home' | 'street' | 'hub' | 'server' | 'datahall' | 'cage';
/** By the photograph's name, unless photos-by-eye.json says `room`. */
const ROOMS: [RegExp, Room][] = [
  [/cage|lock|sources|snap/, 'cage'],
  [/^racks|model|dc_aisle|gpu|chip/, 'datahall'],
  [/server|rack|port|^plug|switch_|fiber_tips/, 'server'],
  [/parcel|stamp|conveyor|envelope/, 'hub'],
  [/roadside|taxi|bus_|city|crowd|highway|tower|fiber_worker|building|doorway|gate/, 'street'],
  [/customer|woman|thumb|waiter|cafe|scarf|gift|hourglass/, 'home'],
];
export const roomOf = (plate: string, photos: Photos): Room =>
  (photos.plates[plate]?.room as Room | undefined) ?? ROOMS.find(([r]) => r.test(plate))?.[1] ?? 'desk';

export type RoomTone = {from: number; to: number; room: Room};
export const roomsOf = (shots: PlannedShot[], photos: Photos): RoomTone[] => {
  const out: RoomTone[] = [];
  for (const s of shots) {
    const room = roomOf(s.plate, photos);
    const last = out[out.length - 1];
    if (last?.room === room) last.to = s.to;
    else out.push({from: s.from, to: s.to, room});
  }
  return out;
};
/** db null: whole silence of the room; `stop`: everything that still rings stops too. */
export type Hush = {from: number; to: number; db: number | null; stop?: boolean};
export const hushOf = (a: PlannedAct, end: number, frames: number): Hush =>
  a.act === 'stop'
    ? {from: a.frame, to: Math.min(frames, end > a.frame ? end : a.frame + 11), db: null, stop: true}
    : {from: a.frame, to: end, db: a.db === undefined ? -16 : a.db === null ? null : Number(a.db)};

/** "pop@-20 + glint@-26" */
export const soundParts = (spec: string): {sound: string; db: number}[] =>
  spec
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const [sound, db] = p.split('@');
      return {sound: sound!, db: Number(db ?? -20)};
    });
