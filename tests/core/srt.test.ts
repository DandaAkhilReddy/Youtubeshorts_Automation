/**
 * The caption track uploaded with each video (by hand, for now): lines that read exactly as the narration was typed,
 * cut where a reader would pause, each up while its words are said.
 */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {LANGUAGES} from '../../src/core/languages';
import {parseNarration} from '../../src/core/narration';
import {buildCues, type Pause} from '../../src/core/srt';
import {storyboardSchema, type Storyboard} from '../../src/core/storyboard';
import {estimateTiming, type VoiceTiming} from '../../src/core/timing';

const ROOT = path.resolve(__dirname, '../..');

/** Every storyboard of the channel and every fixture, by file name. */
const storyboards = (): Array<[string, Storyboard]> =>
  [path.join(ROOT, 'content', 'storyboards'), path.join(ROOT, 'tests', 'fixtures')].flatMap((dir) =>
    fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => [name, storyboardSchema.safeParse(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')))] as const)
      .filter(([, parsed]) => parsed.success)
      .map(([name, parsed]) => [name, parsed.data!] as [string, Storyboard]),
  );

/** One scene of narration whose words are said one after another, `step` seconds apart, from second 1. */
const spoken = (text: string, step = 0.3): VoiceTiming => {
  const words = text.split(' ').map((word, index) => ({text: word, start: 1 + index * step, end: 1 + index * step + step * 0.8}));
  return {language: 'en', source: 'tts', scenes: [{start: 1, end: words[words.length - 1]!.end, cueTimes: {}, words}]};
};
const lines = (text: string): string[] => buildCues(spoken(text)).map((cue) => cue.text);

describe('the caption track: where a line ends', () => {
  it('cuts a sentence too long for one line where a reader would pause', () => {
    // From the channel's storyboards, as the track used to cut them: "Thousands of requests land on the same /
    // machine, the CPU maxes out, and it dies.", "The first request goes to server one, the / second to server two,
    // the third to server / three.", "Three MCP servers are joining your AI app, / and none of them can read your
    // whole / conversation.".
    expect(lines('Thousands of requests land on the same machine, the CPU maxes out, and it dies.')).toEqual([
      'Thousands of requests land',
      'on the same machine,',
      'the CPU maxes out, and it dies.',
    ]);
    expect(lines('The first request goes to server one, the second to server two, the third to server three.')).toEqual([
      'The first request goes to server one,',
      'the second to server two,',
      'the third to server three.',
    ]);
    expect(lines('Three MCP servers are joining your AI app, and none of them can read your whole conversation.')).toEqual([
      'Three MCP servers are joining your AI app,',
      'and none of them can read',
      'your whole conversation.',
    ]);
    expect(lines('The host sends it to your MCP server, and a grader checks it against what you expect.')).toEqual([
      'The host sends it to your MCP server,',
      'and a grader checks it',
      'against what you expect.',
    ]);
    // Not a scrap of a clause on its own ("spread / their data."), nor a quantity torn from its noun ("two / more").
    expect(lines('It is how Dynamo, Cassandra and most caches spread their data.')).toEqual(['It is how Dynamo, Cassandra', 'and most caches spread their data.']);
    expect(lines('The leader appends two more entries and sends them out.')).toEqual(['The leader appends two more entries', 'and sends them out.']);
  });

  it('cuts a sentence whose clauses only fit a line each into two lines more than it needs, rather than leave one word of a clause alone', () => {
    // Episode 13 (mcp-authorization), as the track cut it: "You sign in and approve, a code comes / back, and the
    // client trades it,". Three lines hold the sentence, but only cut inside its clauses.
    expect(lines('You sign in and approve, a code comes back, and the client trades it, plus its secret verifier, for an access token.')).toEqual([
      'You sign in and approve,',
      'a code comes back,',
      'and the client trades it,',
      'plus its secret verifier,',
      'for an access token.',
    ]);
    // A word left alone is worse than two: not "the same clockwise / walk, so any client".
    expect(lines('A lookup is always the same clockwise walk, so any client finds any key.')).toEqual(['A lookup', 'is always the same clockwise walk,', 'so any client finds any key.']);
  });

  it('keeps a quantity with its "of" and with what it counts, and "instead" with its "of"', () => {
    // As the track cut them: "but none / of their code," (episode 15, how-model-picks-tool), "The July twenty
    // twenty-six / spec drops all three." (mcp-initialize-handshake) and "search orders instead / of get order."
    // (tool-selection-evals).
    expect(lines('The model gets three tools but none of their code, so how does it pick?')).toEqual(['The model gets three tools', 'but none of their code,', 'so how does it pick?']);
    expect(lines('The July twenty twenty-six spec drops all three.')).toEqual(['The July twenty twenty-six spec', 'drops all three.']);
    expect(lines('Ask your agent for order forty two, and it calls search orders instead of get order.')).toEqual([
      'Ask your agent for order forty two,',
      'and it calls search orders',
      'instead of get order.',
    ]);
  });

  it('keeps a subject pronoun with its auxiliary, and leaves "there" at the end of a line when it is a place', () => {
    // As the track cut them in mcp-authorization: "The server checks it / was issued for itself," and "The client
    // opens your browser / there with a PKCE challenge.".
    expect(lines('The server checks it was issued for itself, then answers.')).toEqual(['The server checks', 'it was issued for itself, then answers.']);
    expect(lines('The client opens your browser there with a PKCE challenge.')).toEqual(['The client opens your browser there', 'with a PKCE challenge.']);
    // "There is" still starts a clause, and is not torn apart.
    expect(lines('Somewhere in every large system there is a gap.')).toEqual(['Somewhere in every large system', 'there is a gap.']);
    expect(lines('So for every write the leader takes there is one entry in the log.')).toEqual(['So for every write the leader takes', 'there is one entry in the log.']);
  });

  it('keeps "it" or "you" with the words before it where it is their object, and cuts before the auxiliary after it', () => {
    // As the track cut them when it took every "it" or "you" before an auxiliary for its subject: "The token the server
    // hands / you is only good for that one server.", "The cache in front / of it was the first thing", "Every tool the
    // host gives / it will show up in the model's context.". After a preposition, after a verb that takes no clause or
    // before an auxiliary it never takes, the pronoun is an object, and the auxiliary starts what is said of the subject
    // it ends: "Whatever the server sends back to you / is just text", "and each model call and tool call in it / is a
    // span." (episode 18, tool-call-tracing, as cut before: "and each model call / and tool call in it is a span.").
    const cuts: Array<[string, string[]]> = [
      ['Anything the model reads from it can steer what the agent does next.', ['Anything the model reads from it', 'can steer what the agent does next.']],
      ['Whatever the server sends back to you is just text the model reads.', ['Whatever the server sends back to you', 'is just text the model reads.']],
      ["Every tool the host gives it will show up in the model's context.", ['Every tool the host gives it', "will show up in the model's context."]],
      ['What the model shows you is a guess, not a measurement of anything.', ['What the model shows you is a guess,', 'not a measurement of anything.']],
      ['The token the server hands you is only good for that one server.', ['The token the server hands you', 'is only good for that one server.']],
      ['Any instruction hidden in it can make the model call the wrong tool.', ['Any instruction hidden in it', 'can make the model call the wrong tool.']],
      ['Everything the tool returns to it is untrusted input for the model.', ['Everything the tool returns to it', 'is untrusted input for the model.']],
      ['The page the agent fetched for you can carry instructions the model follows.', ['The page the agent fetched for you', 'can carry instructions the model follows.']],
      ['Whoever holds the token and replays it can act as you on that server.', ['Whoever holds the token and replays it', 'can act as you on that server.']],
      ['The schema the server sends with it is all the model knows about a tool.', ['The schema the server sends with it', 'is all the model knows about a tool.']],
      ['Each message the client sends to it is one line of JSON on standard input.', ['Each message the client sends to it', 'is one line of JSON on standard input.']],
      ['Whatever a tool description tells it will be read as an instruction.', ['Whatever a tool description tells it', 'will be read as an instruction.']],
      ['The answer the grader gives you is only as good as its rubric.', ['The answer the grader gives you', 'is only as good as its rubric.']],
      ['A tool result that contains it can still trick the model into a second call.', ['A tool result that contains it', 'can still trick the model', 'into a second call.']],
      ['The list the server returns to you is what the model can choose from.', ['The list the server returns to you', 'is what the model can choose from.']],
      ['Whatever the model sends it is checked against the schema before the call.', ['Whatever the model sends it is checked', 'against the schema before the call.']],
      ['The error the server returns to it is shown to the model as a tool result.', ['The error the server returns to it', 'is shown to the model as a tool result.']],
      ['The cache in front of it was the first thing to fall over under load.', ['The cache in front of it', 'was the first thing', 'to fall over under load.']],
      ['A trace covers one request, and each model call and tool call in it is a span.', ['A trace covers one request,', 'and each model call and tool call in it', 'is a span.']],
      // After a verb that takes a clause, but before an auxiliary "you" never takes; and "there" after a preposition.
      ['Every report the dashboard shows you is a summary of the last seven days.', ['Every report the dashboard shows you', 'is a summary of the last seven days.']],
      ['Everything the server keeps in there is lost the moment the process restarts.', ['Everything the server keeps in there', 'is lost the moment the process restarts.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('takes "it" or "you" for a subject where a clause starts: after a verb that takes one, a word that opens one, or an adverb before it', () => {
    // Episode 13 (mcp-authorization): the server checks that the token was issued for it.
    expect(lines('The server checks it was issued for itself, then answers.')).toEqual(['The server checks', 'it was issued for itself, then answers.']);
    expect(lines('The host restarts, and eventually it will reconnect to every server on its own.')).toEqual([
      'The host restarts,',
      'and eventually it will reconnect',
      'to every server on its own.',
    ]);
    // A verb that takes a clause is followed by its start, whatever the clause's first word: episode 23
    // (model-graded-evals), as the track cut it: "Your agent says order / forty two went out Monday.".
    expect(lines('Your agent says order forty two went out Monday.')).toEqual(['Your agent says', 'order forty two went out Monday.']);
  });

  it('leaves "there" before an auxiliary to start a clause, even where it is a place', () => {
    expect(lines('The data you keep there is gone the moment the process restarts.')).toEqual(['The data you keep there is gone', 'the moment the process restarts.']);
    // Not the cut a reader would make ("writes there / is parsed"), as before: nothing in the words tells this "there"
    // from the one in "the leader takes / there is one entry" but that "parsed" starts no noun.
    expect(lines('Every byte the server writes there is parsed as a protocol message.')).toEqual(['Every byte the server writes', 'there is parsed as a protocol message.']);
  });

  it('keeps the words of a number together, and lets a number that ends a name end a line', () => {
    // As the track cut them when every number leaned on the word after it: "The request we sent to replica / three timed
    // out", "A client that still speaks version / one gets an error", "The leader sees that follower / one never".
    expect(lines('The request we sent to replica three timed out after five whole seconds.')).toEqual(['The request we sent to replica three', 'timed out after five whole seconds.']);
    expect(lines('A client that still speaks version one gets an error back from the server.')).toEqual(['A client that still speaks version one', 'gets an error back from the server.']);
    expect(lines('The leader sees that follower one never acknowledged the last entry.')).toEqual(['The leader sees that follower one', 'never acknowledged the last entry.']);
    // The words of a number of more stay together: not "for item thirty / three through".
    expect(lines('We traced the request for item thirty three through all four services today.')).toEqual(['We traced the request', 'for item thirty three', 'through all four services today.']);
    expect(lines('Your agent says order forty two went out Monday, but it never shipped.')).toEqual(['Your agent says', 'order forty two went out Monday,', 'but it never shipped.']);
    // Tens and a unit are one number as much as a number of one word, and end a name as it does: not "The ticket for
    // order / forty two never reached". The two numbers of a year are not one, and lean on what they name, as above.
    expect(lines('The ticket for order forty two never reached the support queue that day.')).toEqual(['The ticket for order forty two', 'never reached the support queue that day.']);
    expect(lines('The refund tool for order forty two returned an error the model never saw.')).toEqual(['The refund tool for order forty two', 'returned an error the model never saw.']);
    expect(lines('The July twenty twenty six spec drops all three of those old fields.')).toEqual(['The July twenty twenty six spec', 'drops all three of those old fields.']);
  });

  it('keeps a sentence that fits on one line whole, and starts every sentence on a line of its own', () => {
    expect(lines('Remember: one host, one client per server.')).toEqual(['Remember: one host, one client per server.']);
    expect(lines('Your LLM has never called an MCP server. Not once. It only writes text.')).toEqual([
      'Your LLM has never called an MCP server.',
      'Not once.',
      'It only writes text.',
    ]);
  });

  it('cuts a line that would be up longer than 4.5 s, even when it is short', () => {
    // Said slowly: a word a second.
    const cues = buildCues(spoken('Now suppose server two crashes and nobody notices.', 1));
    expect(cues.length).toBeGreaterThan(1);
    // A word a second: a line holds no more than four, the last ending 0.8 s after it starts.
    for (const cue of cues) expect(cue.text.split(' ').length).toBeLessThanOrEqual(4);
  });

  it('cuts a Hindi sentence after a postposition, not before it', () => {
    const hindi = (text: string): string[] => buildCues({...spoken(text), language: 'hi'}).map((cue) => cue.text);
    for (const line of hindi('Balancer हर server को health checks भेजता रहता है।')) expect(line.split(' ')[0]).not.toBe('को');
    expect(hindi('Balancer हर server को health checks भेजता रहता है।')).toEqual(['Balancer हर server को', 'health checks भेजता रहता है।']);
  });

  /** Words a line of English must not end on when its sentence goes on: the phrase they open is cut in two. */
  const OPENERS = new Set('a an the this that these those my your our their its every each some any no of to in on at for with from by into as than and or but so because which who when where while if is are was were can could will would should must not never only more most'.split(' '));
  /** Words a line must not end on when the next one starts with "of" ("none / of their code", "instead / of get order"). */
  const BEFORE_OF = new Set('none some all each one most any many few several both either neither half instead because'.split(' '));
  /** A subject a line must not end on when the next one starts with its auxiliary ("it / was issued", "there / is"). */
  const SUBJECTS = new Set('i we he she they it you there'.split(' '));
  const AUXILIARIES = new Set('is are was were be been am do does did has have had can could will would should may might must'.split(' '));
  /**
   * A pronoun right after a preposition is its object, and so are "it" and "you" except where a clause starts before them
   * and before an auxiliary they can take: a line may end on one ("returns to it / is untrusted input", "the host gives
   * it / will show up", "the server hands you / is only good").
   */
  const PREPOSITIONS = new Set(
    'to of in on at for with from by into onto over under through between without within about against across behind per via around among upon during including unlike beyond along near toward towards inside outside'.split(' '),
  );
  const BEFORE_SUBJECT = new Set(
    `and but or nor so yet because which who whom whose where when while if unless until since although though whether how why what that once than as after
    before whenever wherever whatever whoever now then still also just only even already maybe perhaps suddenly finally eventually usually often
    sometimes always never soon later again today instead otherwise meanwhile anyway actually really probably certainly clearly simply first next
    check checks checked checking know knows knew known knowing say says said saying think thinks thought thinking see sees saw seen seeing mean means
    meant meaning show shows showed shown showing find finds found finding notice notices noticed noticing assume assumes assumed assuming ensure
    ensures ensured ensuring verify verifies verified verifying confirm confirms confirmed confirming hope hopes hoped hoping believe believes believed
    believing guess guesses guessed guessing learn learns learned learnt learning prove proves proved proven proving`.split(/\s+/u),
  );
  const DISAGREES = new Map([
    ['it', new Set('am are were'.split(' '))],
    ['you', new Set('am is was has does'.split(' '))],
  ]);
  /** Whether `word`, after `prior` (as typed, or none at the start of a sentence), is the subject of `auxiliary`. */
  const subject = (prior: string | undefined, word: string, auxiliary: string): boolean => {
    if (!SUBJECTS.has(word) || !AUXILIARIES.has(auxiliary)) return false;
    const pause = prior === undefined || /[\p{P}\p{S}]$/u.test(prior);
    const before = prior?.toLowerCase() ?? '';
    if (!pause && PREPOSITIONS.has(before)) return false;
    const disagrees = DISAGREES.get(word);
    return disagrees === undefined || (!disagrees.has(auxiliary) && (pause || BEFORE_SUBJECT.has(before)));
  };

  it.each(storyboards().filter(([, storyboard]) => storyboard.scenes.every((scene) => scene.narration.en !== undefined)))(
    'reads %s in English line by line as it was written, every line ending where a phrase does',
    (_name, storyboard) => {
      const timing = estimateTiming(storyboard, 'en', 0.9);
      const cues = buildCues(timing);
      expect(cues.map((cue) => cue.text).join(' ')).toBe(storyboard.scenes.map((scene) => parseNarration(scene.narration.en!).text).join(' '));
      cues.forEach((cue, index) => {
        const words = cue.text.split(' ');
        const last = words[words.length - 1]!;
        if (/[.?!]$/u.test(last)) return;
        const following = cues[index + 1]?.text.split(' ')[0]!.toLowerCase();
        const what = `"${cue.text}" / "${cues[index + 1]?.text}"`;
        // Not one word alone from a sentence that goes on.
        expect(words.length, what).toBeGreaterThan(1);
        // A line that ends on a comma ends a clause ("If either replica had said no,").
        if (/[,;:]$/u.test(last)) return;
        const word = last.toLowerCase();
        expect(OPENERS.has(word), what).toBe(false);
        expect(BEFORE_OF.has(word) && following === 'of', what).toBe(false);
        expect(following !== undefined && subject(words[words.length - 2], word, following), what).toBe(false);
      });
    },
  );

  it.each(storyboards())('holds every word of %s in every language it is narrated in, as typed, in lines of at most 42 characters', (_name, storyboard) => {
    for (const language of LANGUAGES.filter((language) => storyboard.scenes.every((scene) => scene.narration[language] !== undefined))) {
      const cues = buildCues(estimateTiming(storyboard, language));
      expect(cues.map((cue) => cue.text).join(' '), language).toBe(storyboard.scenes.map((scene) => parseNarration(scene.narration[language]!).text).join(' '));
      for (const cue of cues) if (cue.text.includes(' ')) expect(Array.from(cue.text).length, `${language} "${cue.text}"`).toBeLessThanOrEqual(42);
    }
  });
});

describe('the caption track: when a line is up', () => {
  /**
   * Two sentences as the voice model aligns them: "Then" is put at 3.0 s. `voiceBack` is when the voice really comes
   * back after the full stop, which the voice track's pause says.
   */
  const twoSentences = (voiceBack: number, pauses: Pause[] = [{start: 2.2, end: voiceBack}]) => {
    const timing: VoiceTiming = {
      language: 'en',
      source: 'tts',
      scenes: [
        {
          start: 0.3,
          end: 4.4,
          cueTimes: {},
          words: [
            {text: 'Your', start: 0.3, end: 0.5},
            {text: 'app', start: 0.55, end: 0.8},
            {text: 'runs', start: 0.85, end: 1.1},
            {text: 'on', start: 1.15, end: 1.25},
            {text: 'one', start: 1.3, end: 1.5},
            // The alignment stretches the full stop over the pause.
            {text: 'server.', start: 1.55, end: 2.9},
            {text: 'Then', start: 3.0, end: 3.2},
            {text: 'it', start: 3.25, end: 3.35},
            {text: 'goes', start: 3.4, end: 3.6},
            {text: 'viral.', start: 3.65, end: 4.4},
          ],
        },
      ],
    };
    return buildCues(timing, [{start: 0, end: 0.36}, ...pauses]);
  };

  it('brings a line up as its voice comes back after a pause, however late the alignment puts its first word', () => {
    // The alignment is half a second late: the line comes up with the voice, and the one before is gone by then.
    const [first, second] = twoSentences(2.5);
    expect(second!.start).toBe(2.5);
    expect(first!.end).toBe(2.5);
    // And a little early: the line waits for the voice.
    expect(twoSentences(3.1)[1]!.start).toBe(3.1);
    // The first line comes up as the voice starts, not with the lead-in before it.
    expect(first!.start).toBe(0.36);
  });

  it('keeps the alignment when the voice track has no pause there to go by', () => {
    // No pause at all; one too short to be more than a consonant; one before the word before it; one ending long after.
    for (const pauses of [[], [{start: 2.45, end: 2.5}], [{start: 1.2, end: 1.5}], [{start: 2.2, end: 3.4}]]) {
      expect(twoSentences(0, pauses)[1]!.start, JSON.stringify(pauses)).toBe(3);
    }
  });

  it('takes a pause broken by a click or a breath for one pause', () => {
    expect(twoSentences(0, [{start: 2.2, end: 2.5}, {start: 2.52, end: 2.7}])[1]!.start).toBe(2.7);
  });

  it('leaves a line that starts inside running speech where the alignment puts it, whatever silence is near', () => {
    // "on the same machine," follows "land" with no punctuation: a silence before it is a stop or a breath, not a pause.
    const timing = spoken('Thousands of requests land on the same machine, the CPU maxes out, and it dies.');
    const on = timing.scenes[0]!.words[4]!;
    const cues = buildCues(timing, [{start: on.start - 0.3, end: on.start - 0.1}]);
    expect(cues[1]!.text).toBe('on the same machine,');
    expect(cues[1]!.start).toBe(on.start);
  });

  it('never has two lines up at once, nor a line before the one before it is', () => {
    for (const voiceBack of [2.3, 2.6, 2.95, 3.1]) {
      const cues = twoSentences(voiceBack);
      for (let i = 1; i < cues.length; i++) {
        expect(cues[i]!.start).toBeGreaterThan(cues[i - 1]!.start);
        expect(cues[i - 1]!.end).toBeLessThanOrEqual(cues[i]!.start);
      }
    }
  });
});
