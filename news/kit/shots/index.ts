/** Every shot type: one file each, one line here. `use` in film.json picks it. */
import type {ShotDef} from '../core/types';
import {world} from './world';
import {next} from './next';
import {card} from './card';
import {parcel} from './parcel';
import {printer} from './printer';
import {laptop} from './laptop';
import {monitor} from './monitor';
import {phone} from './phone';
import {photo} from './photo';
import {terminal} from './terminal';
import {cable} from './cable';
import {cage} from './cage';
import {hardware} from './hardware';
import {lock} from './lock';
import {dive} from './dive';
import {plugin} from './plugin';
import {presenter} from './presenter';
import {source} from './source';
import {chapter} from './chapter';
import {pair} from './pair';
import {map} from './map'; // +map
// real material: clip, picture and post share shots/real.tsx and examples/real.json // +real
import {clip} from './clip'; // +clip
import {picture} from './picture'; // +picture
import {post} from './post'; // +post
import {fields} from './fields'; // +fields
import {art} from './art'; // +art
import {follow} from './follow'; // +follow
import {withWord} from './small'; // +small
import {withShare} from './sharing'; // +sharing

export const SHOTS: Record<string, ShotDef> = {
  world,
  next,
  card,
  parcel,
  printer,
  laptop,
  monitor,
  phone,
  photo,
  terminal,
  cable,
  cage,
  hardware,
  lock,
  dive,
  plugin,
  presenter,
  source,
  pair,
  chapter,
  map, // +map
  clip, // +clip
  picture, // +picture
  post, // +post
  fields, // +fields
  art, // +art
  follow, // +follow
};
// the small word "Illustration" on our own pictures, only in films that have it // +small
for (const k of Object.keys(SHOTS)) if (withWord && SHOTS[k]) SHOTS[k] = withWord(SHOTS[k]!); // +small
// the act "share", the share arrow, only in films that have it // +sharing
for (const k of Object.keys(SHOTS)) if (withShare && SHOTS[k]) SHOTS[k] = withShare(SHOTS[k]!); // +sharing
