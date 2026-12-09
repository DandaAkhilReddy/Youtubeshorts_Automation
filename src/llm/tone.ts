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
 * every request, and in the request for the narration they apply to. The words
 * no tone allows are also refused by the validator (src/core/forbidden.ts), so
 * a storyboard written by hand is held to that part of the rules too.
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
    // The channel's own voice, as the guide's style lines describe it: every default video so far is in this tone.
    speaker: 'A clear, energetic teacher who makes the idea click: friendly, direct and encouraging.',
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
      'Jabs go where the picture earns them, at most two in a scene: one that sets up a point, and one that closes the scene on the fix. Between them the real mechanism is said straight: the roast is the setup and the explanation is the payoff.',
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
