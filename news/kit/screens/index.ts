/** Every screen: one file each, one line here. `app` in film.json picks it. */
import type {ScreenDef} from '../core/types';
import {wave} from './wave';
import {timebar} from './timebar';
import {suspects} from './suspects';
import {pay} from './pay';
import {listen} from './listen';
import {keys} from './keys';
import {guess} from './guess';
import {comments} from './comments';
import {clock} from './clock';
import {cipher} from './cipher';
import {channel} from './channel';
import {bits} from './bits';
import {chat} from './chat';
import {cards} from './cards';
import {editor} from './editor';
import {form} from './form';
import {list} from './list';
import {messages} from './messages';
import {model} from './model';
import {terminal} from './terminal';
import {certificate} from './certificate';
import {table} from './table';
import {traffic} from './traffic';
import {battery} from './battery';
import {week} from './week';
import {talk} from './talk';
import {game} from './game';
import {cinema} from './cinema'; // +cinema
import {voice} from './voice'; // +voice

export const SCREENS: Record<string, ScreenDef> = {
  wave,
  timebar,
  suspects,
  pay,
  listen,
  keys,
  guess,
  comments,
  clock,
  cipher,
  channel,
  bits,
  chat,
  cards,
  editor,
  form,
  list,
  messages,
  model,
  terminal,
  certificate,
  table,
  traffic,
  battery,
  week,
  talk,
  game,
  cinema, // +cinema
  voice, // +voice
};
