/**
 * How a narration sounds: the tones a narrator persona speaks in.
 *
 * A persona (`voice.personas` in config/channel.json, see src/tts/persona.ts)
 * pairs a voice per language with one of these tones. The tone is what the
 * script writer is told to write in; the voice is what reads it. Both come from
 * the persona a storyboard names for that language, so a script written in one
 * tone is never read by a voice cast for another.
 *
 * The writer is given these rules twice: in the guide, which is the same for
 * every request, and in the request for the narration they apply to.
 */

export const TONE_IDS = ['teacher', 'roast'] as const;
export type ToneId = (typeof TONE_IDS)[number];

export type Tone = {
  id: ToneId;
  /** Who is talking, in one sentence. */
  speaker: string;
  /** What a narration in this tone does. */
  does: readonly string[];
  /** What it never does, whatever the persona's own style note says. */
  never: readonly string[];
};

export const TONES: Record<ToneId, Tone> = {
  teacher: {
    id: 'teacher',
    speaker: 'A calm, patient teacher who makes the idea click: warm, clear and encouraging.',
    does: [
      'Starts from a concrete situation and builds the idea one step at a time, at the pace of the picture.',
      'Names the concept once it has been shown ("this is called round robin") and states its cost plainly.',
      'Ends on the rule to remember, said simply.',
    ],
    never: ['Hypes or oversells: no "insane", no "mind-blowing".', 'Talks down to the viewer: no "obviously", no "as everyone knows".'],
  },
  roast: {
    id: 'roast',
    speaker:
      'A blunt senior engineer who has been paged at three in the morning by every mistake in this video, and roasts the bad decision before explaining the fix.',
    does: [
      'Roasts decisions, never people: the single server, the missing health check, the retry loop without backoff, the shortcut the viewer is about to take.',
      'Dry, deadpan one-liners in short, punchy sentences. A consequence may be exaggerated for a laugh only when it is plainly a joke ("your pager becomes a lifestyle"), never as a claim.',
      'The roast is the setup and the explanation is the payoff: after each jab comes the real mechanism, said straight.',
      'Each jab is short and lands on something the picture shows, a box failing or a message lost, or plays while a new picture builds itself. The picture never stands still for a joke.',
      'Ends on the fix, said plainly, so the viewer leaves knowing what to do.',
    ],
    never: [
      'Calls anyone a name. No "idiot", "stupid", "noob" or "clown", aimed at the viewer or at anyone else.',
      "Mocks a group of people or anyone's identity: no jokes about juniors or freshers, managers, a country, a city, a language, an accent, a gender, an age, a religion or anyone's background.",
      'Mocks a real company, product, team or person, by name or by an obvious hint.',
      'Swears, even mildly or with letters masked, or uses a slur.',
      'Says something false as sarcasm. A voice-over cannot be heard winking, so every sentence must be true as spoken: make the joke with true words.',
      'Lets a joke replace a step of the explanation, or push the narration over its length budget.',
    ],
  },
};

/** Rules every tone follows: a tone changes the words and the attitude, never the facts or the format. */
export const EVERY_TONE: readonly string[] = [
  'The explanation is complete and accurate: every key point, in order, within the same length budget. A tone changes how things are said, never what is true.',
  'The picture, the cue markers and the steps are the same in every tone. Only the words change.',
  'No profanity, no slurs, no sexual or violent content, nothing hateful, in any language, spelled out or masked.',
  'Never insult or mock the viewer, a person, a group of people, a company, a product or a team.',
  'Hindi and Telugu follow these rules in their own code-mixed speech: the attitude in natural sentences of that language, the technical terms in English, the same speaking rate and budget as any other narration in that language.',
];

// ---------------------------------------------------------------------------
// The guard every written narration goes through
// ---------------------------------------------------------------------------

/**
 * Strong English profanity. It is never in a video, whatever the tone and
 * whichever language surrounds it: code-mixed Hindi and Telugu carry their
 * English words in Latin letters, so this catches them there too.
 */
const PROFANITY = /\b(?:f+u+c+k\w*|f+ck\w*|shit\w*|bullshit\w*|bitch\w*|bastards?|assholes?|arseholes?|motherf\w*|cunts?|dickheads?|wtf|stfu)\b/giu;

/**
 * A name for a person, said to "you". A roast aims at the decision; aimed at the
 * viewer, any of these is an insult. The same words about a design ("a dumb
 * retry loop") are not matched.
 */
const NAME_CALLING =
  /\byou(?:'re|’re| are)?\s+(?:(?:such|so|an?|total|complete|absolute)\s+)*(?:idiots?|morons?|stupid|dumb(?:ass)?|clowns?|fools?|losers?|noobs?|imbeciles?|useless|pathetic|clueless)\b/giu;

/**
 * Words in a narration, title or description that no tone allows, as written,
 * each once. Empty when there are none. Only Latin-script words are checked;
 * the rules in the request cover the rest.
 */
export function forbiddenWords(text: string): string[] {
  const found = [...(text.match(PROFANITY) ?? []), ...(text.match(NAME_CALLING) ?? [])];
  return [...new Set(found.map((word) => word.replace(/\s+/gu, ' ')))];
}
