import type {TemplateId} from '../../core/brand';
import {blocks} from './blocks';
import {blueprint} from './blueprint';
import {glass} from './glass';
import {midnight} from './midnight';
import {paper} from './paper';
import {pop} from './pop';
import {sketch} from './sketch';
import {sunset} from './sunset';
import {terminal} from './terminal';
import type {Look} from './types';
import {vivid} from './vivid';

export type {DesignId, Face, Look} from './types';

/** Every look a channel can choose with `brand.template` in config/channel.json. */
export const TEMPLATES: Record<TemplateId, Look> = {midnight, blueprint, paper, sunset, terminal, pop, glass, blocks, sketch, vivid};
