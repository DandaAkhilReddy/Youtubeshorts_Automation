import fs from 'node:fs';
import {z} from 'zod';
import {CAST_DESIGN_IDS, TEMPLATE_IDS, type Brand, type CastDesignId, type CastSetting, type SpokenBrand} from '../core/brand';
import {burnsCaptions, castDrawnIn, type VideoFormatId} from '../core/format';
import {LANGUAGES, type Language} from '../core/languages';
import {colorSchema} from '../core/storyboard';
import {modeSchema, quotaSchema, scheduleSchema, storageSchema} from '../schedule/settings';
import {checkPersonaConfig, defaultVoiceSchema, personaSchema, rotationSchema} from '../tts/persona';
import {PATHS} from './paths';

const channelSchema = z.strictObject({
  /** The channel a language uploads to. When set, an upload is refused if the token belongs to another channel. */
  channelId: z.string().nullable(),
  /** Playlist every upload in this language is added to. */
  playlistId: z.string().nullable(),
  /** Shown on the end card, e.g. "@yourchannel". */
  handle: z.string().nullable(),
});

/** What `audio.targetLufs` may be. YouTube plays Shorts back at about -14 LUFS. */
export const TARGET_LUFS_RANGE = {min: -16, max: -13} as const;

export const configSchema = z.strictObject({
  brand: z.strictObject({
    /** The series label at the top of the header in the first five templates (midnight to terminal). The sketch header does not draw it. */
    seriesName: z.string().min(1).max(24),
    endCard: z.string().max(34),
    accent: colorSchema,
    /**
     * Burned-in captions: true in every video, "cast" only in the videos that draw the cast (the 3-minute Short and the
     * lesson, written on a band under the doctor), false in none (`CaptionSetting` in src/core/brand.ts).
     */
    burnCaptions: z.union([z.boolean(), z.literal('cast')]),
    /** The look of every video of the channel. `yts templates <topic>` renders one video in each of them. */
    template: z.enum(TEMPLATE_IDS).default('midnight'),
    /** Written small on every video, in the header: the channel's web address, for example. Plain Latin characters. */
    watermark: z.string().min(1).max(24).nullable().default(null),
    /** Written small at the bottom of every video by the sketch design, under the hook and end-card strip. Plain Latin characters. */
    footer: z.string().min(1).max(24).nullable().default(null),
    /**
     * The channel's name as the narration says it, in words, so that the voice cannot misread it: "Doctor Punch" for
     * Dr. Punch. Every 3-minute Short ends asking to subscribe to it (`SpokenBrand` in src/core/brand.ts).
     * Optional: a channel with none of this, `hookLine`, `subscribeLine` and `outroAsk` holds its 3-minute Shorts to no
     * series.
     */
    spokenName: z
      .string()
      .max(40)
      .regex(/^[\p{L}\p{N}]+(?:[ '-][\p{L}\p{N}]+)*$/u, 'the channel\'s name as the voice says it is words, one space between them, with no full stop to misread: "Doctor Punch", not "Dr.Punch"')
      .optional(),
    /** The line every hook of a 3-minute Short says right after its question, word for word: "Want to know how? Here's how." Optional. */
    hookLine: z.string().min(1).max(80).optional(),
    /** The line the subscribe scene of every 3-minute Short says, word for word: "If this is helping, tap subscribe." Optional. */
    subscribeLine: z.string().min(1).max(80).optional(),
    /** The line every outro of a 3-minute Short opens with, word for word, after the next scene's open question: "Want to know?". Optional. */
    outroAsk: z.string().min(1).max(80).optional(),
    /**
     * The channel's recurring characters, and the design they are drawn in (`CastSetting` in src/core/brand.ts):
     * {"design": "<id>"} draws them in every 3-minute Short and lesson, on a shorter stage; false, or no key, draws
     * none. With burned-in captions too, they are written on a band at the bottom of the cast's lane, which the
     * doctor stands behind (`CAST_CAPTION_BAND` in src/video/theme.ts).
     */
    cast: z.union([z.literal(false), z.strictObject({design: z.enum(CAST_DESIGN_IDS)})]).optional(),
    /**
     * The name the channel's doctor signs the prescription of every 3-minute Short's recap with, as it is written on
     * it (`Brand.signature`). Optional: without it the prescription is signed with `spokenName`. Plain Latin characters.
     */
    signature: z
      .string()
      .min(1)
      .max(24)
      .regex(/^[\x21-\x7e]+(?: [\x21-\x7e]+)*$/, 'the signature is written on screen: plain Latin characters, one space between words')
      .optional(),
  }),
  /** Languages the daily run produces, in order. */
  languages: z.array(z.enum(LANGUAGES)).min(1),
  voice: z.strictObject({
    model: z.string().min(1),
    stability: z.number().min(0).max(1),
    similarityBoost: z.number().min(0).max(1),
    seed: z.number().int().min(0),
    voices: z.strictObject({en: defaultVoiceSchema, hi: defaultVoiceSchema, te: defaultVoiceSchema}),
    /** Narrators with voices and a tone of their own. The voices above are the default narrator. See README, "Narrator personas". */
    personas: z.array(personaSchema).max(12).optional(),
    /** Which persona narrates which topic, in which language. Without it the default narrator speaks every video. */
    rotation: rotationSchema.optional(),
  }).superRefine(checkPersonaConfig),
  audio: z.strictObject({
    /** "pad" for the built-in generated bed, "none" for voice only, or a path to your own track. */
    music: z.string().min(1),
    musicGainDb: z.number().min(-60).max(0),
    /**
     * Integrated loudness of the finished track. The verification gate passes -17 to
     * -12 LUFS, so the accepted range stays a full unit inside that window: a target
     * the gate would reject fails here, when the config is loaded, rather than after
     * the voice-over has been paid for and the video rendered.
     */
    targetLufs: z.number().min(TARGET_LUFS_RANGE.min).max(TARGET_LUFS_RANGE.max),
  }),
  youtube: z.strictObject({
    /** Uploads stay private until this is changed. "public" publishes immediately. */
    privacyStatus: z.enum(['private', 'unlisted', 'public']),
    /**
     * With privacyStatus "private": schedule each upload to go public this many hours
     * later, which leaves a window to watch it first. Null keeps it private until you publish it.
     */
    publishAfterHours: z.number().min(0.25).max(720).nullable(),
    categoryId: z.string().regex(/^\d+$/),
    containsSyntheticMedia: z.boolean(),
    notifySubscribers: z.boolean(),
    uploadCaptions: z.boolean(),
    channels: z.strictObject({en: channelSchema, hi: channelSchema, te: channelSchema}),
  }),
  llm: z.strictObject({
    provider: z.enum(['anthropic', 'foundry']),
    model: z.string().min(1),
    effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
  }),
  // The weekly schedule (src/schedule/settings.ts). Each has defaults, so a config without them still loads.
  /** "review": a week is made on Friday, the owner approves, approved videos go out at their times. "auto": the daily job uploads unreviewed. */
  mode: modeSchema,
  schedule: scheduleSchema.prefault({}),
  storage: storageSchema.prefault({}),
  quota: quotaSchema.prefault({}),
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(file: string = PATHS.config): Config {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read ${file}: ${(error as Error).message}`);
  }
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`config/channel.json is invalid:\n${lines.join('\n')}`);
  }
  return parsed.data;
}

/**
 * The brand as the renderer wants it, with the end-card handle of the language's own channel. What the narration says
 * (`spokenBrandOf`) is not drawn, and is left out: the props of a video are what they were before there was any. The
 * one thing of it a video writes is the doctor's signature on the prescription of a 3-minute Short: `signature`, or
 * the spoken name when the channel gives none. The resolver hands it on to a 3-minute Short only, so the props of a
 * 59-second Short stay key for key what they were. Which name it is is the owner's choice, made in
 * config/channel.json alone: nothing else names it.
 */
export const brandFor = (config: Config, language: Language): Brand => {
  const {spokenName, hookLine: _hookLine, subscribeLine: _subscribeLine, outroAsk: _outroAsk, signature, cast, ...look} = config.brand;
  const signed = signature ?? spokenName;
  // The cast is handed over only when the channel has one: without it the brand is key for key what it always was.
  return {...look, ...(cast ? {cast} : {}), handle: config.youtube.channels[language].handle, ...(signed !== undefined ? {signature: signed} : {})};
};

/** The channel's cast, when it has one: `false` in config/channel.json, and no key, both mean none. */
export const castOf = (config: Config): CastSetting | undefined => config.brand.cast || undefined;

/**
 * The cast a video of the weekly schedule is drawn with now: the design, or null for none (`castDrawnIn`). The weekly
 * schedule makes 59-second Shorts, which never draw it, so this is null today; a slot records the cast of its video
 * (`cast` in src/schedule/manifest.ts), and the publish job refuses one made otherwise.
 */
/** Whether the channel's video of a format has burned-in captions now (`burnsCaptions`): a weekly slot's is a 59-second Short's. */
export const channelBurnsCaptions = (config: Config, format?: VideoFormatId): boolean => burnsCaptions({burnCaptions: config.brand.burnCaptions, cast: castOf(config)}, format);

export const slotCast = (config: Config): CastDesignId | null => {
  const cast = castOf(config);
  return castDrawnIn(cast === undefined ? {} : {cast}, undefined);
};

/** What the channel's narration says the same way in every 3-minute Short (`SpokenBrand` in src/core/brand.ts). */
export const spokenBrandOf = (config: Config): SpokenBrand => ({
  spokenName: config.brand.spokenName,
  hookLine: config.brand.hookLine,
  subscribeLine: config.brand.subscribeLine,
  outroAsk: config.brand.outroAsk,
});
