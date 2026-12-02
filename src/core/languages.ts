export const LANGUAGES = ['en', 'hi', 'te'] as const;
export type Language = (typeof LANGUAGES)[number];

export type LanguageInfo = {
  code: Language;
  name: string;
  nativeName: string;
  /** BCP-47 code used for YouTube defaultLanguage / defaultAudioLanguage and caption tracks. */
  youtube: string;
  /** ISO 639-1 code passed to ElevenLabs as language_code. */
  elevenlabs: string;
  /** Font stack for text written in this language's script. */
  fontFamily: string;
  /**
   * Rough speaking rate (Unicode code points per second, spaces included) used to
   * estimate timing before a real take exists. Real takes replace it; see
   * `calibration` in the voice cache.
   */
  charsPerSecond: number;
  /** How the narration should read. Fed to the script writer. */
  style: string;
};

export const LANGUAGE_INFO: Record<Language, LanguageInfo> = {
  en: {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    youtube: 'en',
    elevenlabs: 'en',
    fontFamily: '"Anek Latin", sans-serif',
    charsPerSecond: 15.8,
    style:
      'Clear, energetic, conversational English for developers. Short sentences. Second person. No filler, no "in this video".',
  },
  hi: {
    code: 'hi',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    youtube: 'hi',
    elevenlabs: 'hi',
    fontFamily: '"Anek Devanagari", "Anek Latin", sans-serif',
    charsPerSecond: 14.5,
    style:
      'Conversational, code-mixed Hindi the way Indian developers actually talk. Write Hindi in Devanagari script and keep technical terms in English, in Latin script (load balancer, server, cache, request, database). Never translate a technical term into a formal Hindi word. Friendly "aap"/"hum" register, short sentences.',
  },
  te: {
    code: 'te',
    name: 'Telugu',
    nativeName: 'తెలుగు',
    youtube: 'te',
    elevenlabs: 'te',
    fontFamily: '"Anek Telugu", "Anek Latin", sans-serif',
    charsPerSecond: 14.5,
    style:
      'Conversational, code-mixed Telugu the way Telugu developers actually talk. Write Telugu in Telugu script and keep technical terms in English, in Latin script (load balancer, server, cache, request, database). Never translate a technical term into a formal Telugu word. Friendly spoken register (మనం / మీరు), short sentences.',
  },
};

export const isLanguage = (value: string): value is Language =>
  (LANGUAGES as readonly string[]).includes(value);
