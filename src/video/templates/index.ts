import type {TemplateId} from '../../core/brand';
import {blackboard} from './blackboard';
import {blueprint} from './blueprint';
import {midnight} from './midnight';
import {paper} from './paper';
import {sketch} from './sketch';
import {sunset} from './sunset';
import {terminal} from './terminal';
import type {Look} from './types';

export type {DesignId, Face, Look} from './types';

/** Every look a channel can choose with `brand.template` in config/channel.json. */
export const TEMPLATES: Record<TemplateId, Look> = {midnight, blueprint, paper, sunset, terminal, sketch, blackboard};
