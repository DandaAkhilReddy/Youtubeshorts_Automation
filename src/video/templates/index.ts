import type {TemplateId} from '../../core/brand';
import {blackboard} from './blackboard';
import {blueprint} from './blueprint';
import {midnight} from './midnight';
import {paper} from './paper';
import {sketch} from './sketch';
import {sunset} from './sunset';
import {terminal} from './terminal';
import type {Look} from './types';

export type {BoardMotion, CastLook, DesignId, Face, FillRole, Fills, Look, Tempo} from './types';
export {CAST_LOOK} from './cast';
export {BOARD_MOTION, BOARD_TEMPO, STEADY_TEMPO, changeFrames} from './tempo';

/** Every look a channel can choose with `brand.template` in config/channel.json. */
export const TEMPLATES: Record<TemplateId, Look> = {midnight, blueprint, paper, sunset, terminal, sketch, blackboard};
