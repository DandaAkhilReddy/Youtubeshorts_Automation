/**
 * Narrator personas: who speaks a narration, with which voice, in which tone.
 *
 * The default narrator is the voice per language under `voice.voices` in
 * config/channel.json, speaking in the teacher tone. A storyboard that names no
 * persona is narrated by it, exactly as before personas existed. A persona
 * (`voice.personas`) has a voice of its own per language, optional settings for
 * each voice, a tone and a style note. The rotation (`voice.rotation`) picks the
 * persona of a topic in each language.
 *
 * The pick is made once, when the narration of a language is written, and it is
 * recorded in the storyboard (`persona`). Everything after that reads it from
 * there: the writer writes in that persona's tone, the voice-over is recorded
 * with that persona's voice, the upload is tagged with it. A rotation changed
 * later, or a run on another day, cannot hand a script written for one persona
 * to another persona's voice. A persona the config can no longer voice stops the
 * run before anything is paid for; it never falls back to a voice the script was
 * not written for.
 *
 * Nothing here touches the disk or the network.
 */
import {z} from 'zod';
import {LANGUAGES, LANGUAGE_INFO, type Language} from '../core/languages';
import {idSchema, type AnyStoryboard, type Storyboard} from '../core/storyboard';
import {pacingAt, playedPace, type PaceOf, type Pacing, type PacingOf, type TempoOf} from '../core/timing';
import type {Issue, VoicedOf} from '../core/validate';
import {TONE_IDS, type ToneId} from '../llm/tone';
import type {Config} from '../pipeline/config';
import type {Inspection} from '../pipeline/inspect';

/** The id that stands for the default narrator, the voices under `voice.voices`. No persona may take it. */
export const DEFAULT_PERSONA = 'default';

/** The time zone "today" is counted in unless the rotation names another. The channels publish on Indian time. */
export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

// ---------------------------------------------------------------------------
// What config/channel.json may say
// ---------------------------------------------------------------------------

/**
 * The speaking rates scripts are written to were measured at speed 1.0. About
 * ten percent either way, the timeline absorbs the difference: a faster voice
 * leaves a longer hold at the end, a slower one is sped up by at most seven
 * percent. Further out, every script would run short or be sent back.
 */
export const SPEED_RANGE = {min: 0.9, max: 1.1} as const;

/**
 * What a voice's pace may be: its speaking rate against its language's (src/core/timing.ts), as `yts pace`
 * measures it from recorded takes. Outside this range it is a typing mistake, or a voice too slow or too fast to
 * explain anything in 59 seconds.
 */
export const PACE_RANGE = {min: 0.5, max: 1.5} as const;

/** A voice's measured pace, written on the voice. Scripts for it are budgeted and estimated at that rate. */
const paceSchema = z.number().min(PACE_RANGE.min).max(PACE_RANGE.max);

/**
 * What a voice's tempo may be: how much faster than it was recorded its takes are played, 1.1 for a tenth faster. The
 * eleven_v4 models take no speed setting, so the take is time-stretched after it is recorded, with its pitch kept
 * (src/audio/stretch.ts). A fifth slower to a quarter faster is as far as speech stays natural to the ear.
 */
export const TEMPO_RANGE = {min: 0.8, max: 1.25} as const;

/**
 * A voice's tempo, written on the voice: its takes are played that much faster than they were recorded, and its
 * scripts are budgeted and estimated at its pace times it (`playedPace` in src/core/timing.ts). The take, the request
 * that recorded it and the key it is kept under do not change with it: a new tempo never records anything again.
 */
const tempoSchema = z.number().min(TEMPO_RANGE.min).max(TEMPO_RANGE.max);

/**
 * The tempo a voice's takes are played at in the ending of a 3-minute Short, its next scene and its outro, written on
 * the voice: 1 plays the ending as it was recorded, slower and more curious than the teaching before it, as the owner
 * chose on 15 December 2026 ("make it slow at last"). Left out, the ending is played at the voice's own tempo, as the
 * rest of the take is, and a 59-second Short, which has no ending, never uses it. The take is cut in the pause before
 * the next scene and each side stretched at its own tempo (src/tts/played.ts); like the tempo, it records nothing again.
 */
const endingTempoSchema = tempoSchema;

/**
 * A voice that is a clone of a real person's voice, such as the owner's own. Every video narrated in it is uploaded
 * with YouTube's altered or synthetic content label, whatever `youtube.containsSyntheticMedia` says. Marked on one
 * entry, the voice counts as a clone wherever its id is used.
 */
const cloneSchema = z.boolean();

/** The settings a persona's voice may give in place of the shared ones under `voice`. */
const OWN_SETTINGS = ['stability', 'similarityBoost', 'style', 'speed'] as const;

/** Whether a persona's voice gives a setting of its own, so that its takes are recorded, and measured, apart from the default voice's. */
const hasOwnSettings = (own: Partial<Record<(typeof OWN_SETTINGS)[number], number>>): boolean => OWN_SETTINGS.some((key) => own[key] !== undefined);

/** One of the default narrator's voices, under `voice.voices`. */
export const defaultVoiceSchema = z.strictObject({
  /** ElevenLabs voice id. `npm run yts -- voices` lists the ones in your account. */
  id: z.string().min(1),
  name: z.string(),
  /** Its speaking rate against the language's, such as 0.94 for a voice six percent slower (`npm run yts -- pace`). Without it, 1. */
  pace: paceSchema.optional(),
  /** How much faster than recorded its takes are played, such as 1.1 for a tenth faster, its pitch kept. Without it, 1: as recorded. */
  tempo: tempoSchema.optional(),
  /** The tempo of the ending of a 3-minute Short, its next scene and outro, such as 1 for as recorded. Without it, the voice's `tempo`. */
  endingTempo: endingTempoSchema.optional(),
  /** True for a clone of a real person's voice: its videos carry YouTube's altered or synthetic content label. */
  clone: cloneSchema.optional(),
});

/**
 * A persona's voice in one language. With an `id` it is a voice of its own. Without one it is the default
 * narrator's voice of that language (`voice.voices`), whatever that is now, with the settings given here: the
 * persona then follows a change of the default voice, as the shipped roast does. Settings of its own can make it
 * speak at another pace than the default voice, so such a voice may carry a `pace` of its own.
 */
export const personaVoiceSchema = z
  .strictObject({
    /** ElevenLabs voice id. `npm run yts -- voices` lists the ones in your account. Leave it out to speak with the default narrator's voice of the language. */
    id: z.string().min(1).optional(),
    /** The voice's name, for listings and logs. Given with an `id`; without one, the voice is listed under the default voice's name. */
    name: z.string().optional(),
    /** In place of `voice.stability` for this voice. Lower is more expressive and less predictable. */
    stability: z.number().min(0).max(1).optional(),
    /** In place of `voice.similarityBoost` for this voice. */
    similarityBoost: z.number().min(0).max(1).optional(),
    /** Style exaggeration. The eleven_v4 models do not use it. */
    style: z.number().min(0).max(1).optional(),
    /** Speaking speed, 1.0 being the voice's own. The eleven_v3 and eleven_v4 models do not use it. */
    speed: z.number().min(SPEED_RANGE.min).max(SPEED_RANGE.max).optional(),
    /**
     * The voice's speaking rate against the language's, with these settings (`npm run yts -- pace`). Without an `id`
     * only with settings of its own, which `yts pace` measures apart: otherwise it speaks as the default voice does, at
     * the pace set there. Left out, the default voice's pace counts for a voice without an id, and 1 for one with.
     */
    pace: paceSchema.optional(),
    /**
     * How much faster than recorded this persona's takes are played, its pitch kept. Unlike the pace it is not
     * measured but chosen, so any of a persona's voices may have one. Left out, the default voice's tempo counts for a
     * voice without an id, and 1 for one with.
     */
    tempo: tempoSchema.optional(),
    /**
     * The tempo of the ending of a 3-minute Short played in this persona's voice. Left out, its own `tempo` when it has
     * one, and otherwise, for a voice without an id, the default voice's ending tempo, and 1 for one with.
     */
    endingTempo: endingTempoSchema.optional(),
    /** With an `id`: true for a clone of a real person's voice. Without one, the default voice's mark counts. */
    clone: cloneSchema.optional(),
  })
  .superRefine((own, ctx) => {
    if (own.id !== undefined && own.name === undefined) {
      ctx.addIssue({code: 'custom', path: ['name'], message: 'give the voice a name as well, as under voice.voices: listings and logs show it'});
    }
    if (own.id !== undefined) return;
    // What describes a voice belongs to the voice: without an id it is the default one, described under voice.voices.
    // A pace describes the voice with its settings, so one with settings of its own may have a pace of its own.
    const described: Record<'name' | 'pace' | 'clone', string> = {
      name: 'listed under its own name',
      pace: 'and with no settings of its own it speaks at the pace set there',
      clone: 'and whether it is a clone is said there',
    };
    for (const key of ['name', 'pace', 'clone'] as const) {
      if (own[key] === undefined || (key === 'pace' && hasOwnSettings(own))) continue;
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: `leave out the ${key} too, or give the voice an id${key === 'pace' ? ' or settings of its own' : ''}: without an id this is the default narrator's voice of the language (voice.voices), ${described[key]}`,
      });
    }
  });

export const personaSchema = z.strictObject({
  /** What storyboards and the rotation call this persona. */
  id: idSchema.refine((id) => id !== DEFAULT_PERSONA, `"${DEFAULT_PERSONA}" stands for the voices under voice.voices; give the persona another id`),
  /** Shown in listings and logs, e.g. "The Roaster". */
  name: z.string().min(1).max(40),
  /** How its narration is written. src/llm/tone.ts says what each tone does and never does. */
  tone: z.enum(TONE_IDS),
  /** How this narrator talks, in a sentence or two. The script writer gets it with the tone's rules, which it cannot override. */
  style: z.string().max(400).optional(),
  /** A voice per language. A persona narrates only the languages it has a voice for. */
  voices: z.strictObject({en: personaVoiceSchema.optional(), hi: personaVoiceSchema.optional(), te: personaVoiceSchema.optional()}),
});

/** A persona id, or "default" for the default narrator. */
const castSchema = idSchema;

/** Languages that always get the same narrator, whatever the rule says. */
const pinsSchema = z.strictObject({en: castSchema.optional(), hi: castSchema.optional(), te: castSchema.optional()});

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', {timeZone: zone});
    return true;
  } catch {
    return false;
  }
}

export const rotationSchema = z.discriminatedUnion('by', [
  z.strictObject({
    /** One persona narrates every topic. */
    by: z.literal('fixed'),
    persona: castSchema,
    languages: pinsSchema.optional(),
  }),
  z.strictObject({
    /** The weekday of the day a video is published picks its persona. A weekday left out gets the default narrator. */
    by: z.literal('weekday'),
    weekdays: z.strictObject({
      mon: castSchema.optional(),
      tue: castSchema.optional(),
      wed: castSchema.optional(),
      thu: castSchema.optional(),
      fri: castSchema.optional(),
      sat: castSchema.optional(),
      sun: castSchema.optional(),
    }),
    /** The time zone "today" is counted in: the day the daily run's videos are published, and the day `personas` and the MCP tools assume when none is given. */
    timeZone: z.string().refine(isTimeZone, 'must be an IANA time zone, such as "Asia/Kolkata"').optional(),
    languages: pinsSchema.optional(),
  }),
  z.strictObject({
    /** The personas take turns by episode: the first narrates episode 1, the second episode 2, and so on, round again at the end. */
    by: z.literal('cycle'),
    cycle: z.array(castSchema).min(1).max(30),
    languages: pinsSchema.optional(),
  }),
]);

export type Persona = z.infer<typeof personaSchema>;
export type PersonaVoice = z.infer<typeof personaVoiceSchema>;
export type Rotation = z.infer<typeof rotationSchema>;

/** Settings a model family does not use, from ElevenLabs' text-to-speech guide (as of November 2026). */
const UNUSED_SETTINGS: ReadonlyArray<{model: RegExp; settings: ReadonlyArray<'style' | 'speed'>; quote: string}> = [
  {model: /^eleven_v4(?:_|$)/, settings: ['style', 'speed'], quote: 'Style and Speed sliders are not available in Eleven v4'},
  {model: /^eleven_v3(?:_|$)/, settings: ['speed'], quote: 'Speed is not available for the Eleven v3 model'},
];

type VoiceSection = {model: string; stability: number; similarityBoost: number; personas?: Persona[]; rotation?: Rotation};

/**
 * What the schema of the voice section cannot say on its own: persona ids are
 * unique, everything the rotation names exists, a pinned language has a voice,
 * and no voice sets something the model ignores. Changing such a setting would
 * change nothing you can hear, and still record every narration again.
 */
export function checkPersonaConfig(voice: VoiceSection, ctx: z.RefinementCtx): void {
  const personas = voice.personas ?? [];
  const ids = personas.map((persona) => persona.id);
  const issue = (path: Array<string | number>, message: string): void => ctx.addIssue({code: 'custom', path, message});

  personas.forEach((persona, index) => {
    if (ids.indexOf(persona.id) !== index) issue(['personas', index, 'id'], `another persona already has the id "${persona.id}"`);
    if (LANGUAGES.every((language) => persona.voices[language] === undefined)) {
      issue(['personas', index, 'voices'], 'give the persona a voice for at least one language: it narrates only the languages it has a voice for');
    }
    for (const language of LANGUAGES) {
      const own = persona.voices[language];
      if (own === undefined) continue;
      // A pace on a voice without an id is for the settings that make it speak otherwise than the default voice: ones
      // that only repeat the shared values do not (with none at all, personaVoiceSchema says so).
      const repeatsShared = (own.stability ?? voice.stability) === voice.stability && (own.similarityBoost ?? voice.similarityBoost) === voice.similarityBoost && own.style === undefined && own.speed === undefined;
      if (own.id === undefined && own.pace !== undefined && hasOwnSettings(own) && repeatsShared) {
        issue(
          ['personas', index, 'voices', language, 'pace'],
          `its settings are the shared ones under voice, so this is voice.voices.${language} as it is, at the pace set there: leave the pace out here, or set it on voice.voices.${language}`,
        );
      }
      for (const rule of UNUSED_SETTINGS) {
        if (!rule.model.test(voice.model)) continue;
        for (const setting of rule.settings) {
          if (own[setting] === undefined) continue;
          issue(
            ['personas', index, 'voices', language, setting],
            `${voice.model} does not use ${setting} (ElevenLabs: "${rule.quote}"). Leave it out: it would change nothing you can hear, and a changed voice setting records the narration again, which costs credits`,
          );
        }
      }
    }
  });

  const rotation = voice.rotation;
  if (rotation === undefined) return;
  const named = (id: string, path: Array<string | number>): void => {
    if (id !== DEFAULT_PERSONA && !ids.includes(id)) {
      issue(['rotation', ...path], `"${id}" is not a persona. Use "${DEFAULT_PERSONA}" or one of voice.personas: ${ids.map((known) => `"${known}"`).join(', ') || 'there are none yet'}`);
    }
  };
  switch (rotation.by) {
    case 'fixed':
      named(rotation.persona, ['persona']);
      break;
    case 'weekday':
      for (const day of WEEKDAYS) {
        const id = rotation.weekdays[day];
        if (id !== undefined) named(id, ['weekdays', day]);
      }
      break;
    case 'cycle':
      rotation.cycle.forEach((id, index) => named(id, ['cycle', index]));
      break;
  }
  for (const language of LANGUAGES) {
    const pin = rotation.languages?.[language];
    if (pin === undefined) continue;
    named(pin, ['languages', language]);
    const persona = personas.find((candidate) => candidate.id === pin);
    if (persona !== undefined && persona.voices[language] === undefined) {
      const name = LANGUAGE_INFO[language].name;
      issue(['rotation', 'languages', language], `${name} is pinned to "${pin}", which has no ${name} voice. Give it one under voice.personas, or pin another persona`);
    }
  }
}

// ---------------------------------------------------------------------------
// Who speaks a narration
// ---------------------------------------------------------------------------

/** One narrator in one language: what the writer writes for and what the voice service is asked for. */
export type Narrator = {
  /** The persona's id, or "default". */
  persona: string;
  /** For prompts, listings and logs. */
  name: string;
  tone: ToneId;
  /** The owner's note on how this narrator talks. Empty for the default narrator. */
  style: string;
  /** `clone`: the voice is marked as a clone of a real person's voice (`cloneVoiceIds`), so its videos carry YouTube's synthetic content label. */
  voice: {id: string; name: string; clone: boolean};
  /**
   * How fast that voice is heard against the language's rate (src/core/timing.ts): what its scripts are budgeted and
   * estimated at. Its pace as recorded (`recordedPace`) times its tempo (`playedPace`): 1 unless config/channel.json
   * gives the voice a measured `pace` or a `tempo`.
   */
  pace: number;
  /** How fast the voice speaks in its takes, as recorded: the measured `pace` config/channel.json gives it, or 1. */
  recordedPace: number;
  /** How much faster than recorded its takes are played, its pitch kept: the voice's `tempo` in config/channel.json, or 1. */
  tempo: number;
  /**
   * The tempo the ending of a 3-minute Short (its next scene and outro) is played at: the voice's `endingTempo`, or its
   * `tempo` when it has none, so that a voice without one is played at one tempo throughout.
   */
  endingTempo: number;
  /** What the voice service is sent with the text, besides the model and the seed. */
  settings: {stability: number; similarityBoost: number; style?: number; speed?: number};
};

/** A persona the config cannot voice in a language. Raised before anything is written or recorded. */
export class PersonaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PersonaError';
  }
}

const languageName = (language: Language): string => LANGUAGE_INFO[language].name;

/**
 * The ids of every voice marked as a clone of a real person's voice ("clone": true), on whichever entry of
 * config/channel.json it is marked: the default voices and the personas' voices alike. A voice is a clone or it is
 * not, so a mark left off one of its entries does not take the label off the videos that entry narrates.
 */
export function cloneVoiceIds(config: Config): Set<string> {
  const {voice} = config;
  const entries: Array<{id?: string; clone?: boolean}> = [...LANGUAGES.map((language) => voice.voices[language]), ...(voice.personas ?? []).flatMap((persona) => LANGUAGES.map((language) => persona.voices[language] ?? {}))];
  return new Set(entries.filter((entry) => entry.clone === true && entry.id !== undefined).map((entry) => entry.id!));
}

/** A narrator's paces: as heard, which its scripts go by, as recorded, and the tempos between them, in its teaching and in its ending. */
const paces = (recorded: number, tempo: number, endingTempo: number): Pick<Narrator, 'pace' | 'recordedPace' | 'tempo' | 'endingTempo'> => ({
  pace: playedPace(recorded, tempo),
  recordedPace: recorded,
  tempo,
  endingTempo,
});

/** The narrator a persona id stands for in one language. Throws PersonaError when the config cannot voice it. */
export function narratorFor(config: Config, personaId: string, language: Language): Narrator {
  const {voice} = config;
  const clones = cloneVoiceIds(config);
  if (personaId === DEFAULT_PERSONA) {
    const own = voice.voices[language];
    return {
      persona: DEFAULT_PERSONA,
      name: 'Default narrator',
      tone: 'teacher',
      style: '',
      voice: {id: own.id, name: own.name, clone: clones.has(own.id)},
      ...paces(own.pace ?? 1, own.tempo ?? 1, own.endingTempo ?? own.tempo ?? 1),
      settings: {stability: voice.stability, similarityBoost: voice.similarityBoost},
    };
  }
  const personas = voice.personas ?? [];
  const persona = personas.find((candidate) => candidate.id === personaId);
  if (persona === undefined) {
    throw new PersonaError(
      `"${personaId}" is not a narrator persona in config/channel.json (voice.personas has ${personas.map((known) => `"${known.id}"`).join(', ') || 'none'}).`,
    );
  }
  const own = persona.voices[language];
  if (own === undefined) {
    throw new PersonaError(`The persona "${persona.id}" (${persona.name}) has no ${languageName(language)} voice in config/channel.json (voices.${language}).`);
  }
  // Without an id of its own, the persona speaks with the default narrator's voice of the language, as it is now, at its
  // pace, unless settings of its own give it a pace of its own, and played at its tempo, unless it is given one of its own.
  // Its ending is played at the default voice's ending tempo, unless it has a tempo or an ending tempo of its own.
  const fallback = voice.voices[language];
  const spoken =
    own.id === undefined
      ? {
          ...fallback,
          pace: own.pace ?? fallback.pace,
          tempo: own.tempo ?? fallback.tempo,
          endingTempo: own.endingTempo ?? (own.tempo !== undefined ? own.tempo : (fallback.endingTempo ?? fallback.tempo)),
        }
      : {id: own.id, name: own.name ?? '', pace: own.pace, tempo: own.tempo, endingTempo: own.endingTempo ?? own.tempo};
  return {
    persona: persona.id,
    name: persona.name,
    tone: persona.tone,
    style: persona.style ?? '',
    voice: {id: spoken.id, name: spoken.name, clone: clones.has(spoken.id)},
    ...paces(spoken.pace ?? 1, spoken.tempo ?? 1, spoken.endingTempo ?? spoken.tempo ?? 1),
    settings: {
      stability: own.stability ?? voice.stability,
      similarityBoost: own.similarityBoost ?? voice.similarityBoost,
      ...(own.style !== undefined ? {style: own.style} : {}),
      ...(own.speed !== undefined ? {speed: own.speed} : {}),
    },
  };
}

/** The persona a storyboard names for a language, or "default" when it names none. */
export const personaOf = (storyboard: Pick<Storyboard, 'persona'>, language: Language): string => storyboard.persona?.[language] ?? DEFAULT_PERSONA;

/**
 * The pace a storyboard's narration in a language is read at, as it is heard: that of the voice of the narrator the
 * storyboard names for it, times the tempo it is played at. A persona the config cannot voice counts as 1; that it
 * cannot be voiced is reported on its own.
 */
export function narrationPace(config: Config, storyboard: Pick<Storyboard, 'persona'>, language: Language): number {
  try {
    return narratorFor(config, personaOf(storyboard, language), language).pace;
  } catch (error) {
    if (error instanceof PersonaError) return 1;
    throw error;
  }
}

/**
 * The tempo a storyboard's narration in a language is played at: that of the voice of the narrator the storyboard
 * names for it. A persona the config cannot voice counts as 1, as for its pace.
 */
export function narrationTempo(config: Config, storyboard: Pick<Storyboard, 'persona'>, language: Language): number {
  try {
    return narratorFor(config, personaOf(storyboard, language), language).tempo;
  } catch (error) {
    if (error instanceof PersonaError) return 1;
    throw error;
  }
}

/**
 * The tempo the ending of a storyboard's narration in a language, its next scene and outro, is played at: that of the
 * voice of the narrator the storyboard names for it (`endingTempo`, or its tempo). A persona the config cannot voice
 * counts as 1, as for its tempo. A storyboard without an ending, any 59-second one, never plays at it.
 */
export function narrationEndingTempo(config: Config, storyboard: Pick<Storyboard, 'persona'>, language: Language): number {
  try {
    return narratorFor(config, personaOf(storyboard, language), language).endingTempo;
  } catch (error) {
    if (error instanceof PersonaError) return 1;
    throw error;
  }
}

/**
 * How a storyboard's narration in a language is heard, scene by scene (`Pacing` in src/core/timing.ts): at its voice's
 * pace as heard, and in a 3-minute Short's ending at the pace that voice is heard at there, when the ending is played
 * at another tempo. What a preview and the layout checks estimate it at.
 */
export function narrationPacing(config: Config, storyboard: Pick<Storyboard, 'persona'>, language: Language): Pacing {
  return pacingAt(narrationPace(config, storyboard, language), narrationTempo(config, storyboard, language), narrationEndingTempo(config, storyboard, language));
}

/** `narrationPacing` for a config, in the form the layout checks and a preview take it, beside `paceOf`. */
export const pacingOf = (config: Config): PacingOf => (storyboard, language) => narrationPacing(config, storyboard, language);

/** `narrationEndingTempo` for a config, in the form the validator takes it, beside `voiceTempoOf`. */
export const endingTempoOf = (config: Config): TempoOf => (storyboard, language) => narrationEndingTempo(config, storyboard, language);

/** `narrationPace` for a config, in the form the validator, the layout checks and the writer's review take it. */
export const paceOf = (config: Config): PaceOf => (storyboard, language) => narrationPace(config, storyboard, language);

/** `narrationTempo` for a config, in the form the validator takes it, beside `paceOf`. */
export const voiceTempoOf = (config: Config): TempoOf => (storyboard, language) => narrationTempo(config, storyboard, language);

/**
 * Whether the narrator a storyboard names for a language speaks, as config/channel.json has it now, in a voice
 * marked as a clone of a real person's voice. False when the config cannot voice that narrator.
 */
export function speaksInClone(config: Config, storyboard: Pick<Storyboard, 'persona'>, language: Language): boolean {
  try {
    return narratorFor(config, personaOf(storyboard, language), language).voice.clone;
  } catch (error) {
    if (error instanceof PersonaError) return false;
    throw error;
  }
}

/**
 * The narrator of a storyboard in one language. A persona the config cannot
 * voice is an error, never a fallback: the narration was written for that
 * persona, and any other voice would read it in a tone it was not written for.
 */
export function storyboardNarrator(config: Config, storyboard: Pick<Storyboard, 'persona' | 'topicId'>, language: Language): Narrator {
  const id = personaOf(storyboard, language);
  try {
    return narratorFor(config, id, language);
  } catch (error) {
    if (!(error instanceof PersonaError)) throw error;
    throw new PersonaError(
      `The ${languageName(language)} narration of "${storyboard.topicId}" was written for the persona "${id}": ${error.message}\n` +
        `  Add the persona, or its ${languageName(language)} voice, to config/channel.json. To have another persona speak it instead, change persona.${language} in the storyboard and rewrite that narration in the new persona's tone. Nothing was recorded.`,
    );
  }
}

/**
 * Every persona a storyboard names that the config cannot voice, as validator
 * issues. For a language still to be voiced it is an error: produce would refuse
 * it. For a language whose video is already published (`published`) it is a
 * warning: that narration is only voiced again if the video is produced again,
 * so a persona retired from the config does not fail validate for videos that
 * are already out.
 */
export function personaProblems(config: Config, storyboard: Pick<Storyboard, 'persona'>, published: readonly Language[] = []): Issue[] {
  const issues: Issue[] = [];
  for (const language of LANGUAGES) {
    const id = storyboard.persona?.[language];
    if (id === undefined) continue;
    try {
      narratorFor(config, id, language);
    } catch (error) {
      if (!(error instanceof PersonaError)) throw error;
      const name = languageName(language);
      issues.push(
        published.includes(language)
          ? {level: 'warning', path: `persona.${language}`, message: `${error.message} The ${name} video is already published, so this only matters if it is produced again.`}
          : {level: 'error', path: `persona.${language}`, message: `${error.message} The ${name} voice-over cannot be recorded until the config has it.`},
      );
    }
  }
  return issues;
}

/**
 * An inspection with `personaProblems` added, for the places an author checks a
 * storyboard: validate, and the MCP tools that read, check and save one. A
 * persona the config cannot voice in a language still to be published makes the
 * storyboard not ok, since it would stop produce. `published` says which
 * narrations have their video out: src/pipeline/inspect.ts gives the committed
 * records' (`publishedNarrations`), uploads in the ledger and videos handed over
 * to be uploaded by hand, as the length estimate takes them.
 */
export function withPersonaProblems<S extends AnyStoryboard = Storyboard>(inspection: Inspection<S>, config: Config, published: VoicedOf): Inspection<S> {
  if (!inspection.ok) return inspection;
  const {storyboard} = inspection;
  const problems = personaProblems(config, storyboard, LANGUAGES.filter((language) => published(storyboard, language)));
  if (problems.length === 0) return inspection;
  const issues = [...inspection.issues, ...problems];
  if (!problems.some((issue) => issue.level === 'error')) return {...inspection, issues};
  return {ok: false, storyboard: null, issues, missingLanguages: inspection.missingLanguages, readyForDaily: false};
}

/**
 * The storyboard with the persona of each given language recorded. A language
 * narrated by the default narrator is not written down, and the field is left
 * out when no language has a persona. Languages not given keep what they had.
 */
export function withPersonas(storyboard: Storyboard, personas: Partial<Record<Language, string>>): Storyboard {
  const merged: Partial<Record<Language, string>> = {...storyboard.persona, ...personas};
  const named = LANGUAGES.filter((language) => merged[language] !== undefined && merged[language] !== DEFAULT_PERSONA);
  const {persona: _previous, scenes, youtube, ...head} = storyboard;
  // In the order a storyboard file is read: the header, who narrates, then the scenes.
  return {...head, ...(named.length > 0 ? {persona: Object.fromEntries(named.map((language) => [language, merged[language]!]))} : {}), scenes, youtube};
}

// ---------------------------------------------------------------------------
// The rotation
// ---------------------------------------------------------------------------

/**
 * The day a topic's videos are published, written YYYY-MM-DD: one day for every
 * language, or each language's own day when the channels show the topic on
 * different days (the weekly schedule plans each channel on its own).
 */
export type PublishDay = string | Readonly<Record<Language, string>>;

/** The day the video of one language is published. Anything else than a day is left for `weekdayOf` to refuse. */
export const publishDayOf = (day: PublishDay, language: Language): string => (typeof day === 'object' && day !== null ? day[language] : day);

export type CastInput = {
  topicId: string;
  /** The day the video is published, for every language or per language. A weekday rotation goes by it. */
  day: PublishDay;
  /** The topic's position in the curriculum, which a cycle goes by. Null when it is not known. */
  episode: number | null;
};

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The weekday of a day written YYYY-MM-DD. The same everywhere: a calendar day has no time zone. */
export function weekdayOf(day: string): Weekday {
  const match = DAY.exec(day);
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
  if (date === null || date.toISOString().slice(0, 10) !== day) throw new RangeError(`"${day}" is not a day written as YYYY-MM-DD`);
  return WEEKDAYS[date.getUTCDay()]!;
}

/** The calendar day an instant falls on in a time zone, as YYYY-MM-DD. */
export function calendarDay(instant: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat('en-US', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Today in the time zone the rotation counts days in. */
export function todayFor(config: Config, now: Date = new Date()): string {
  const rotation = config.voice.rotation;
  return calendarDay(now, rotation?.by === 'weekday' ? (rotation.timeZone ?? DEFAULT_TIME_ZONE) : DEFAULT_TIME_ZONE);
}

/** A stable number for a text (32-bit FNV-1a), the same on every machine and every run. */
function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return hash;
}

/** What the rule of the rotation picks for a topic, before pins and voices are considered. */
function ruleFor(rotation: Rotation, input: CastInput & {day: string}): string {
  switch (rotation.by) {
    case 'fixed':
      return rotation.persona;
    case 'weekday':
      return rotation.weekdays[weekdayOf(input.day)] ?? DEFAULT_PERSONA;
    case 'cycle': {
      // By episode, so "every third video" means every third video. A topic outside the curriculum still always gets the same turn.
      const turn = input.episode !== null && Number.isInteger(input.episode) && input.episode >= 1 ? input.episode - 1 : stableHash(input.topicId);
      return rotation.cycle[turn % rotation.cycle.length]!;
    }
  }
}

/**
 * The persona the rotation gives one language of one topic, or "default". The
 * same input always gives the same answer, so a run repeated for the same topic
 * and day picks the same narrator.
 */
export function castPersona(config: Config, input: CastInput, language: Language): string {
  const day = publishDayOf(input.day, language);
  // A malformed day is a caller's mistake, reported whichever rule is configured.
  weekdayOf(day);
  const rotation = config.voice.rotation;
  if (rotation === undefined) return DEFAULT_PERSONA;
  const pinned = rotation.languages?.[language];
  if (pinned !== undefined) return pinned;
  const picked = ruleFor(rotation, {...input, day});
  if (picked === DEFAULT_PERSONA) return DEFAULT_PERSONA;
  // A persona narrates only the languages it has a voice for. Elsewhere the default narrator
  // speaks, and the narration is written in its tone, so the script still matches its voice.
  const persona = (config.voice.personas ?? []).find((candidate) => candidate.id === picked);
  return persona?.voices[language] !== undefined ? picked : DEFAULT_PERSONA;
}

/** `castPersona` for several languages at once. */
export function castPersonas(config: Config, input: CastInput, languages: readonly Language[]): Record<Language, string> {
  return Object.fromEntries(languages.map((language) => [language, castPersona(config, input, language)])) as Record<Language, string>;
}

/**
 * Who narrates each language of a topic, decided the way the writer and the
 * voice-over decide it: a language its storyboard already narrates keeps the
 * persona recorded for it, and any other language gets the persona the
 * storyboard names in advance, or else the rotation's pick.
 */
export function narratorsOfTopic(
  config: Config,
  storyboard: Pick<Storyboard, 'persona' | 'scenes'> | null,
  input: CastInput,
  languages: readonly Language[],
): Record<Language, string> {
  return Object.fromEntries(
    languages.map((language) => {
      const written = storyboard !== null && storyboard.scenes.some((scene) => scene.narration[language] !== undefined);
      return [language, written ? personaOf(storyboard, language) : (storyboard?.persona?.[language] ?? castPersona(config, input, language))];
    }),
  ) as Record<Language, string>;
}

/**
 * One language's narrator as the author of a storyboard needs to know it, or why the config cannot voice it. `pace`
 * is the voice's as it is heard, its pace as recorded times `tempo`, the tempo its takes are played at: the narration
 * is budgeted and estimated at it.
 */
export type NarratorSummary = {persona: string; name: string; tone: ToneId; style: string; voice: string; pace: number; tempo: number} | {persona: string; problem: string};

/**
 * Who narrates each language of a topic (`narratorsOfTopic`), for someone about
 * to write its storyboard by hand: each narrator's tone and style note, and the
 * `persona` field the storyboard is to carry, which leaves out the languages of
 * the default narrator. That field is null when every language is the default
 * narrator's, and then the storyboard has no `persona` at all.
 */
export function topicNarrators(
  config: Config,
  storyboard: Pick<Storyboard, 'persona' | 'scenes'> | null,
  input: CastInput,
  languages: readonly Language[],
): {narrators: Record<Language, NarratorSummary>; personaField: Partial<Record<Language, string>> | null} {
  const cast = narratorsOfTopic(config, storyboard, input, languages);
  const narrators = {} as Record<Language, NarratorSummary>;
  for (const language of languages) {
    const id = cast[language];
    try {
      const narrator = narratorFor(config, id, language);
      narrators[language] = {persona: id, name: narrator.name, tone: narrator.tone, style: narrator.style, voice: narrator.voice.name || narrator.voice.id, pace: narrator.pace, tempo: narrator.tempo};
    } catch (error) {
      if (!(error instanceof PersonaError)) throw error;
      narrators[language] = {persona: id, problem: error.message};
    }
  }
  const named = languages.filter((language) => cast[language] !== DEFAULT_PERSONA);
  return {narrators, personaField: named.length > 0 ? Object.fromEntries(named.map((language) => [language, cast[language]])) : null};
}

// ---------------------------------------------------------------------------
// In words, for `yts personas`
// ---------------------------------------------------------------------------

const settingsInWords = (own: PersonaVoice): string =>
  (['stability', 'similarityBoost', 'style', 'speed', 'pace', 'tempo', 'endingTempo', 'clone'] as const)
    .filter((key) => own[key] !== undefined)
    .map((key) => `${key} ${own[key]}`)
    .join(', ');

/**
 * A voice's pace and tempos in words, for listings: "pace 0.9, tempo 1.1, so heard at 0.99", and with an ending tempo
 * of its own, "pace 0.94, tempo 1.05, ending at tempo 1, so heard at 0.987 and at 0.94 in the ending". Empty for a voice
 * with none of them, which speaks at its language's rate as recorded.
 */
export function paceInWords(pace: number | undefined, tempo: number | undefined, endingTempo?: number): string {
  const facts = [...(pace !== undefined ? [`pace ${pace}`] : []), ...(tempo !== undefined ? [`tempo ${tempo}`] : []), ...(endingTempo !== undefined ? [`ending at tempo ${endingTempo}`] : [])];
  const teaching = tempo ?? 1;
  const ending = endingTempo ?? teaching;
  if (teaching !== 1 || ending !== teaching) {
    facts.push(`so heard at ${playedPace(pace ?? 1, teaching)}${ending === teaching ? '' : ` and at ${playedPace(pace ?? 1, ending)} in the ending`}`);
  }
  return facts.join(', ');
}

/** What the rotation does, in one sentence. */
export function rotationInWords(config: Config): string {
  const rotation = config.voice.rotation;
  const personas = config.voice.personas ?? [];
  if (rotation === undefined) {
    const unused = personas.length > 0 ? ` ${personas.map((persona) => `"${persona.id}"`).join(', ')} ${personas.length === 1 ? 'is' : 'are'} defined but never picked.` : '';
    return `Rotation: none. The default narrator speaks every video.${unused}`;
  }
  const rule =
    rotation.by === 'fixed'
      ? `"${rotation.persona}" narrates every topic`
      : rotation.by === 'weekday'
        ? `by the weekday of the day a video is published, counted in ${rotation.timeZone ?? DEFAULT_TIME_ZONE}: ${(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const).map((day) => `${day} ${rotation.weekdays[day] ?? DEFAULT_PERSONA}`).join(', ')}`
        : `in turns by episode: ${rotation.cycle.map((id, index) => `${index + 1}. ${id}`).join(', ')}, then round again`;
  const pins = LANGUAGES.filter((language) => rotation.languages?.[language] !== undefined).map((language) => `${language} always ${rotation.languages![language]}`);
  return `Rotation: ${rule}${pins.length > 0 ? `; ${pins.join(', ')}` : ''}. A persona without a voice for a language leaves that language to the default narrator.`;
}

/** The narrators and their voices, then the rotation, one line each. */
export function describePersonas(config: Config): string[] {
  const {voice} = config;
  const lines = ['"default": the default narrator, teacher tone'];
  for (const language of LANGUAGES) {
    const own = voice.voices[language];
    const paced = paceInWords(own.pace, own.tempo, own.endingTempo);
    const facts = [...(paced !== '' ? [paced] : []), ...(own.clone !== undefined ? [`clone ${own.clone}`] : [])].join(', ');
    lines.push(`  ${language}  ${own.name || '(unnamed)'} (${own.id})${facts ? `  ${facts}` : ''}`);
  }
  for (const persona of voice.personas ?? []) {
    lines.push(`"${persona.id}": ${persona.name}, ${persona.tone} tone${persona.style ? `. ${persona.style}` : ''}`);
    for (const language of LANGUAGES) {
      const own = persona.voices[language];
      const settings = own === undefined ? '' : settingsInWords(own);
      const named = (entry: {id: string; name: string}): string => `${entry.name || '(unnamed)'} (${entry.id})`;
      const spoken = own === undefined ? '' : own.id === undefined ? `the default narrator's voice, ${named(voice.voices[language])}` : named({id: own.id, name: own.name ?? ''});
      lines.push(own === undefined ? `  ${language}  no voice: the default narrator speaks this language instead` : `  ${language}  ${spoken}${settings ? `  ${settings}` : ''}`);
    }
  }
  lines.push(rotationInWords(config));
  return lines;
}
