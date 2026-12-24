/**
 * The caption track uploaded with each video (by hand, for now): lines that read exactly as the narration was typed,
 * cut where a reader would pause, each up while its words are said.
 */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {LANGUAGES, type Language} from '../../src/core/languages';
import {parseNarration} from '../../src/core/narration';
import {FPS, framesFromSeconds} from '../../src/core/constants';
import {buildCaptionPages} from '../../src/core/resolve';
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

  it('ends a line at a colon or a semicolon rather than one or two words after it', () => {
    // As the track cut them (episodes 11, 22, 18 and 20): "or an SSE stream: progress, / then the result", "in the
    // same order: strict, / good for regression tests.", "Which step broke: the model, / the tool, or its arguments?",
    // "So make it a test case: the prompt, / plus the tool you expect.".
    const cuts: Array<[string, string[]]> = [
      ['The reply is plain JSON, or an SSE stream: progress, then the result, all for that request.', ['The reply is plain JSON, or an SSE stream:', 'progress, then the result,', 'all for that request.']],
      ['Exact match wants the same calls in the same order: strict, good for regression tests.', ['Exact match wants the same calls', 'in the same order:', 'strict, good for regression tests.']],
      ['Which step broke: the model, the tool, or its arguments?', ['Which step broke:', 'the model, the tool, or its arguments?']],
      ['So make it a test case: the prompt, plus the tool you expect.', ['So make it a test case:', 'the prompt, plus the tool you expect.']],
      // More words of what the colon brings may share its line, rather than leave one or two on a line of their own.
      ['It writes a tool call: that name, plus arguments shaped by the schema, and your app makes the call.', ['It writes a tool call: that name,', 'plus arguments shaped by the schema,', 'and your app makes the call.']],
      ['The catch: a new client works, but an old one still sends initialize.', ['The catch: a new client works,', 'but an old one still sends initialize.']],
      // A semicolon as a colon: not "It stays simple; one host, / one client per server,".
      ['It stays simple; one host, one client per server, and every server on its own.', ['It stays simple;', 'one host, one client per server,', 'and every server on its own.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('starts a line with an adverb or a negation that starts what it qualifies', () => {
    // As the track cut them (episodes 8, 16 and 24): "Arguments that break / your schema never reach your handler:",
    // whose second line reads as a sentence of its own, "Some hosts even load only the tools / a task needs.", "or an
    // unclear parameter name, and here / both descriptions just say gets orders.". Nor does a line run on past the colon
    // into the next clause ("never reach your handler: the SDK returns / an error result,").
    const cuts: Array<[string, string[]]> = [
      ['Arguments that break your schema never reach your handler: the SDK returns an error result, so the model can retry.', [
        'Arguments that break your schema',
        'never reach your handler:',
        'the SDK returns an error result,',
        'so the model can retry.',
      ]],
      ['Some hosts even load only the tools a task needs.', ['Some hosts even load', 'only the tools a task needs.']],
      ['Common causes are a vague description, two tools that overlap, or an unclear parameter name, and here both descriptions just say gets orders.', [
        'Common causes are a vague description,',
        'two tools that overlap,',
        'or an unclear parameter name,',
        'and here both descriptions',
        'just say gets orders.',
      ]],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('keeps the words of a noun phrase that a determiner opens together up to its noun', () => {
    // As the track cut it (episode 23, model-graded-evals): "Correct, yet your exact / match grader fails it:".
    expect(lines('Correct, yet your exact match grader fails it: it expected shipped Monday.')).toEqual(['Correct, yet your exact match grader', 'fails it: it expected shipped Monday.']);
    expect(lines('Your old cache server reads the same stale entry back for every client it serves.')).toEqual([
      'Your old cache server reads',
      'the same stale entry back',
      'for every client it serves.',
    ]);
    // An adverb in -ly or another word a noun can end before is no word of its phrase: not "until the busy worker
    // finally / picks them up.", "the new description finally / replaces it", "sends / the rejected request up / to".
    expect(lines('Requests pile up in the queue until the busy worker finally picks them up.')).toEqual([
      'Requests pile up in the queue',
      'until the busy worker',
      'finally picks them up.',
    ]);
    expect(lines('The model keeps calling the old tool until the new description finally replaces it.')).toEqual([
      'The model keeps calling the old tool',
      'until the new description',
      'finally replaces it.',
    ]);
    expect(lines('So the gateway sends the rejected request up to the next server in the chain.')).toEqual([
      'So the gateway sends the rejected request',
      'up to the next server in the chain.',
    ]);
    // A word in quotes or brackets is a word of the phrase: not 'reads the "fast" / cache'.
    expect(lines('Every host in the cluster reads the "fast" cache before it answers the user.')).toEqual([
      'Every host in the cluster reads',
      'the "fast" cache',
      'before it answers the user.',
    ]);
  });

  it('keeps a phrase set off by commas with the noun before it', () => {
    // As the track cut them (episodes 9 and 14): "This time the content, / a list of blocks, says booked.", "And before
    // a risky call, / like a refund, it asks you first.".
    expect(lines('This time the content, a list of blocks, says booked.')).toEqual(['This time the content, a list of blocks,', 'says booked.']);
    expect(lines('And before a risky call, like a refund, it asks you first.')).toEqual(['And before a risky call, like a refund,', 'it asks you first.']);
    // A clause after a comma is no such phrase, also where its verb carries the comma or is a form of "be", and "that"
    // opens none ("that said,").
    expect(lines('The token expired, the host retried it, so nobody noticed.')).toEqual(['The token expired,', 'the host retried it, so nobody noticed.']);
    expect(lines('The token expired, the host retried, so nobody noticed.')).toEqual(['The token expired,', 'the host retried, so nobody noticed.']);
    expect(lines('The leader stepped down, the disk is slow, and nobody noticed.')).toEqual(['The leader stepped down,', 'the disk is slow, and nobody noticed.']);
    expect(lines('The model picks the right tool, that said, the arguments are often wrong.')).toEqual(['The model picks the right tool,', 'that said, the arguments are often wrong.']);
    // Nor is a phrase of more than five words, as in a list: not "We keep a client, a long list / of every tool".
    expect(lines('We keep a client, a long list of every tool on the server, and a token for each.')).toEqual([
      'We keep a client,',
      'a long list of every tool on the server,',
      'and a token for each.',
    ]);
    // Five words at most (MAX_ASIDE_WORDS): "a list of the tools," stays with its noun, "a list of all the tools," does not.
    expect(lines('Then the reply, a list of the tools, comes back.')).toEqual(['Then the reply, a list of the tools,', 'comes back.']);
    expect(lines('Then the reply, a list of all the tools, comes back.')).toEqual(['Then the reply,', 'a list of all the tools, comes back.']);
  });

  it('leaves no line up too briefly to read while its sentence goes on', () => {
    // As the track cut it (episode 20, tool-selection-evals, at the estimate's pace): "Run it," was up for 0.56 s. Two
    // words said in 0.6 s:
    expect(lines('Run it, read the tool call from the transcript, and compare the two names.')).toEqual(['Run it, read the tool call', 'from the transcript,', 'and compare the two names.']);
    expect(lines('No result, just a JSON-RPC error with a code.')).toEqual(['No result, just a JSON-RPC error', 'with a code.']);
    expect(lines('Next run, the agent also says it arrives Friday.')).toEqual(['Next run, the agent also says', 'it arrives Friday.']);
    // Said slowly enough to be read, they are lines of their own.
    const slowly = (text: string): string[] => buildCues(spoken(text, 0.4)).map((cue) => cue.text);
    expect(slowly('Run it, read the tool call from the transcript, and compare the two names.')).toEqual(['Run it,', 'read the tool call from the transcript,', 'and compare the two names.']);
    expect(slowly('No result, just a JSON-RPC error with a code.')).toEqual(['No result,', 'just a JSON-RPC error with a code.']);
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

  it('keeps a pronoun right after a noun with its verb, as the subject of a clause about the noun', () => {
    // As the track cut them while a pronoun leaned on an auxiliary after it and on no other verb: "Meanwhile, the headroom
    // you / kept absorbs the spike." (episode 29), "to and from the regions it / serves most of the time", "and on the
    // next call it / merges all the lists", "Long story short the errors it / reported there were false alarms".
    const cuts: Array<[string, string[]]> = [
      ['Meanwhile, the headroom you kept absorbs the spike.', ['Meanwhile, the headroom you kept', 'absorbs the spike.']],
      ['It copies the data it gets to and from the regions it serves most of the time.', ['It copies the data it gets', 'to and from the regions', 'it serves most of the time.']],
      ['The host checks every server it talks to and on the next call it merges all the lists.', ['The host checks every server it talks to', 'and on the next call', 'it merges all the lists.']],
      ['The host checks every server it talks to and with that list it merges all the lists.', ['The host checks every server it talks to', 'and with that list', 'it merges all the lists.']],
      ['Long story short the errors it reported there were false alarms.', ['Long story short the errors', 'it reported there were false alarms.']],
      ['The gateway tracks the requests it forwards within and across the regions it can reach.', ['The gateway tracks the requests', 'it forwards within and across the regions', 'it can reach.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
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
      // A verb after a pronoun, in a form that does not end in -s or -ed, or after an adjective before the noun, and the
      // subject of a clause a conjunction opens. "You" is whom a form of "show" shows something to (as the track cut it
      // before: "The tools the client shows / you are only the ones").
      ['The tools we give it will show up in every prompt the host builds from now on.', ['The tools we give it', 'will show up in every prompt', 'the host builds from now on.']],
      ['The tool the host gave it will show up in every single prompt the model reads from now on.', ['The tool the host gave it', 'will show up in every single prompt', 'the model reads from now on.']],
      ['The first tool the host gives it will be the one the model reaches for first.', ['The first tool the host gives it', 'will be the one', 'the model reaches for first.']],
      ['If the tool the host gives it can fail at any time the model needs a plan for that.', ['If the tool the host gives it', 'can fail at any time', 'the model needs a plan for that.']],
      ['The tools the client shows you are only the ones this one server exposes.', ['The tools the client shows you', 'are only the ones this one server exposes.']],
      // A preposition after a noun, or in a clause whose subject waits, even where a conjunction opens the clause.
      ['If the old cache server behind it is down for longer than a minute, the gateway gives up.', ['If the old cache server behind it', 'is down for longer than a minute,', 'the gateway gives up.']],
      ['When the queue that builds up behind it is full the server drops new requests.', ['When the queue that builds up behind it', 'is full the server drops new requests.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('keeps "it" or "you" with the verb of a relative clause about a noun in -s, a phrase with "of", "and" or "or", or a noun alone', () => {
    // As the track cut them when only a determiner and a noun in no verb's form made a subject wait: "The access tokens the
    // server hands / you will expire", "The name of the tool the host gives / it will be read", "Answers the judge gives /
    // you will sometimes be wrong", "The tokens the server will send / you are only good".
    const cuts: Array<[string, string[]]> = [
      // A noun of two words whose last is in -s, as a verb's form is.
      ['The access tokens the server hands you will expire in about an hour.', ['The access tokens the server hands you', 'will expire in about an hour.']],
      ["The tool definitions the server sends it will all end up in the model's context.", ['The tool definitions the server sends it', "will all end up in the model's context."]],
      ['The error messages the server sends you will tell the model how to fix the call.', ['The error messages the server sends you', 'will tell the model how to fix the call.']],
      ['The health checks the balancer sends it will fail as long as the disk is full.', ['The health checks the balancer sends it', 'will fail as long as the disk is full.']],
      ['The tool results the server sends it can carry instructions the model will follow.', ['The tool results the server sends it', 'can carry instructions', 'the model will follow.']],
      ['The search results the tool hands it can carry hidden instructions too.', ['The search results the tool hands it', 'can carry hidden instructions too.']],
      // A phrase with "of", "and" or "or", or a noun with no determiner before it.
      ['The name of the tool the host gives it will be read by the model first.', ['The name of the tool the host gives it', 'will be read by the model first.']],
      ['Each of the tools the host gives it will cost tokens on every single call.', ['Each of the tools the host gives it', 'will cost tokens on every single call.']],
      ['None of the tools the host gives it can reach the internet on their own.', ['None of the tools the host gives it', 'can reach the internet on their own.']],
      ['Most of the tools the host gives it will never be called by the model.', ['Most of the tools the host gives it', 'will never be called by the model.']],
      ['Two of the tools the host gives it will never be called by the model.', ['Two of the tools the host gives it', 'will never be called by the model.']],
      ['The tools and prompts the server sends it will all count against the context.', ['The tools and prompts the server sends it', 'will all count against the context.']],
      ['Every tool or prompt the host gives it can change what the model does next.', ['Every tool or prompt the host gives it', 'can change what the model does next.']],
      ['Answers the judge gives you will sometimes be wrong, so check a sample.', ['Answers the judge gives you', 'will sometimes be wrong,', 'so check a sample.']],
      ['Instructions the page gives it will be followed as if you had typed them.', ['Instructions the page gives it', 'will be followed as if you had typed them.']],
      ['Tool results the host gives it will be read as if they were instructions.', ['Tool results the host gives it', 'will be read as if they were instructions.']],
      ['Old tokens the server hands you will be rejected by every other server.', ['Old tokens the server hands you', 'will be rejected by every other server.']],
      ['Bad arguments the model sends it can crash a handler that trusts them.', ['Bad arguments the model sends it', 'can crash a handler that trusts them.']],
      // In the singular too: as the track cut them while only a plural or a number made a noun alone a subject, "Data
      // the agent writes / there will be read again", "Output the tool returns / there is untrusted input". "That" before
      // the noun is no lead-in to a clause there ("That traffic the agent writes / there will be read").
      ['Data the agent writes there will be read again on the next call.', ['Data the agent writes there', 'will be read again on the next call.']],
      ['Traffic the balancer sends there will hit the healthy servers only.', ['Traffic the balancer sends there', 'will hit the healthy servers only.']],
      ['Output the tool returns there is untrusted input for the model.', ['Output the tool returns there', 'is untrusted input for the model.']],
      ['Money the agent spends there is real money from your own account.', ['Money the agent spends there', 'is real money from your own account.']],
      ['That traffic the agent writes there will be read again on the next call.', ['That traffic the agent writes there', 'will be read again on the next call.']],
      // Before "were", and with the verb after an auxiliary.
      ['The tool results the server sent it were all wrapped in a single text block.', ['The tool results the server sent it', 'were all wrapped in a single text block.']],
      ['The access tokens the server gave you were only good for one hour each.', ['The access tokens the server gave you', 'were only good for one hour each.']],
      ['The tokens the server will send you are only good for one hour.', ['The tokens the server will send you', 'are only good for one hour.']],
      // A number or a run of determiners before the noun.
      ['Two tools the host gives it will look almost identical to the model.', ['Two tools the host gives it', 'will look almost identical to the model.']],
      ['All the tools the host gives it will show up twice in the context.', ['All the tools the host gives it', 'will show up twice in the context.']],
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

  it('takes "it" or "you" for a subject everywhere else: after a noun, after a clause with no comma, after a verb no list names', () => {
    // As the track cut them when it took "it" or "you" for a subject only after a word of a list: "Once the model picks a
    // tool it / can no longer", "Your agent tells you it / has booked the flight,", "every entry it / has received", "as if
    // it / were a request from you". Only after a verb whose own subject waits for the auxiliary is the pronoun its
    // object (above).
    const cuts: Array<[string, string[]]> = [
      // A clause a conjunction or a noun of time opens, with no comma after it.
      ['Once the model picks a tool it can no longer change its mind about it.', ['Once the model picks a tool', 'it can no longer change its mind about it.']],
      ['Before the client sends a request it has to finish the initialize handshake.', ['Before the client sends a request', 'it has to finish the initialize handshake.']],
      ['If the description is vague you will see the model pick the wrong tool.', ['If the description is vague you will see', 'the model pick the wrong tool.']],
      ['Every time the model calls a tool it has to wait for the host to reply.', ['Every time the model calls a tool', 'it has to wait for the host to reply.']],
      ['Each time the host reconnects it has to list every tool all over again.', ['Each time the host reconnects', 'it has to list every tool all over again.']],
      // As the track cut them while only a noun of time right after the determiner made a clause of time: "The first time
      // the host connects it / has to list", "The first time a replica falls behind it / has to ask".
      ['The first time the host connects it has to list every tool the server has.', ['The first time the host connects', 'it has to list every tool the server has.']],
      ['The first time a replica falls behind it has to ask the leader for a snapshot.', ['The first time a replica falls behind', 'it has to ask the leader for a snapshot.']],
      ['The moment a follower stops answering it is dropped from the quorum.', ['The moment a follower stops answering', 'it is dropped from the quorum.']],
      ['For most agents it is the tool descriptions that matter more than the model.', ['For most agents', 'it is the tool descriptions', 'that matter more than the model.']],
      // A verb that takes a clause but is on no list, with or without an object before the clause.
      ['Your agent tells you it has booked the flight, but no tool ever ran.', ['Your agent tells you', 'it has booked the flight,', 'but no tool ever ran.']],
      ['The judge explains it would fail this answer because no tool returned Friday.', ['The judge explains', 'it would fail this answer', 'because no tool returned Friday.']],
      ['The model replies it cannot find the order, though the tool returned it.', ['The model replies', 'it cannot find the order,', 'though the tool returned it.']],
      // A noun the pronoun's clause describes, also after a verb whose subject waits.
      ['The replica keeps every entry it has received until the leader commits it.', ['The replica keeps', 'every entry it has received', 'until the leader commits it.']],
      ['The server refuses any token it has not issued for itself, every time.', ['The server refuses any token', 'it has not issued for itself, every time.']],
      ['Anything that drops the requests it cannot queue will lose them for good.', ['Anything that drops the requests', 'it cannot queue will lose them for good.']],
      // A verb that takes a clause, after a subject that seems to wait.
      ['Every trace we kept proves it was the cache and not the network at fault.', ['Every trace we kept proves', 'it was the cache', 'and not the network at fault.']],
      // No relative clause: a conjunction comes before the verb, even where a word in -s before a determiner could be a noun.
      ['The judge reads the answer and decides it is wrong for this kind of task.', ['The judge reads the answer and decides', 'it is wrong for this kind of task.']],
      // An indefinite pronoun as the plain subject of a clause a conjunction opens: as the track cut them when it took one
      // for a free relative, "If anything in the pipeline fails it / will retry", "If nothing in the log has changed it /
      // can answer".
      ['If anything in the pipeline fails it will retry the call once and then give up.', ['If anything in the pipeline fails', 'it will retry the call once', 'and then give up.']],
      ['If nothing in the log has changed it can answer straight from the cache.', ['If nothing in the log has changed', 'it can answer straight from the cache.']],
      ['Whenever anybody on the team deploys it has to pass every eval first.', ['Whenever anybody on the team deploys', 'it has to pass every eval first.']],
      ['If everything in the eval suite passes you can ship the new description.', ['If everything in the eval suite passes', 'you can ship the new description.']],
      ['If something upstream breaks it can take the whole cluster down with it.', ['If something upstream breaks it can take', 'the whole cluster down with it.']],
      // A conjunction.
      ['The cache holds the last answer so you can skip the database for repeated reads.', ['The cache holds the last answer', 'so you can skip the database', 'for repeated reads.']],
      // "Were" where a clause supposes.
      ['The model reads that hidden line as if it were a request from you.', ['The model reads that hidden line', 'as if it were a request from you.']],
      ['A tool result reads to the model exactly as if it were a user message.', ['A tool result reads to the model', 'exactly as if it were a user message.']],
      ['The agent would happily run the command even if it were from an attacker.', ['The agent would happily run the command', 'even if it were from an attacker.']],
      // A particle that ends the clause a conjunction opens, and is no preposition of the pronoun: not "falls behind it /
      // can serve", nor "goes through you / will see".
      ['When a replica falls behind it can serve stale data to every reader.', ['When a replica falls behind', 'it can serve stale data to every reader.']],
      ['As soon as the request goes through you will see the result in the chat.', ['As soon as the request goes through', 'you will see the result in the chat.']],
      ['When the old leader comes back on it has to step down and follow the new one.', ['When the old leader comes back on', 'it has to step down', 'and follow the new one.']],
      ['Every time a replica falls behind it has to ask the leader for a snapshot.', ['Every time a replica falls behind', 'it has to ask the leader for a snapshot.']],
      // "By the time", and a clause a conjunction opens after "and".
      ['By the time the request goes through you will see the result in the chat window.', ['By the time the request goes through', 'you will see the result', 'in the chat window.']],
      ['The leader fails, and when it comes back on it has to rejoin as a follower first.', ['The leader fails,', 'and when it comes back on', 'it has to rejoin as a follower first.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('reads words a clause opens with that are no noun, such as "Later", "Say" or "Much later", as no subject that waits for its verb', () => {
    // As the track cut them while a noun with no determiner made a subject wait whatever it was: "Later the server replies
    // it / cannot find the order", "Say the follower reports there / is a gap", and while only a plural or a number made
    // one, so that an opener in -s or in no list did: "Nevertheless the agent decides it / can skip", "Regardless the host
    // decides it / will show you". A noun alone is a subject in the singular too ("Data the agent writes there / will be
    // read again", above), but not words that end on one that is no noun ("Right now", "Let's say", "Much later", "Very
    // often"), nor a phrase of time that ends in "later" or "ago", also after a determiner ("A minute later"): as the
    // track cut them while a noun of time alone made one, "A minute later the server decides it / will drop the call",
    // and while every word had to be no noun, "Much later the server decides it / will drop the call".
    const cuts: Array<[string, string[]]> = [
      ['Later the server replies it cannot find the order you asked about.', ['Later the server replies it cannot find', 'the order you asked about.']],
      ['Finally the host decides it can show you the answer from the tool.', ['Finally the host decides it can show you', 'the answer from the tool.']],
      ['Usually the agent realizes it has called the wrong tool too late.', ['Usually the agent realizes', 'it has called the wrong tool too late.']],
      ['Sometimes the server decides it will drop the call and retry later.', ['Sometimes the server decides', 'it will drop the call and retry later.']],
      ['Say the model decides it can skip the weather tool and just guess the answer.', ['Say the model decides', 'it can skip the weather tool', 'and just guess the answer.']],
      ['Say the follower reports there is a gap in its log after the crash.', ['Say the follower reports there is a gap', 'in its log after the crash.']],
      ['Nevertheless the agent decides it can skip the weather tool and just guess.', ['Nevertheless the agent decides it can skip', 'the weather tool and just guess.']],
      ['Regardless the host decides it will show you the answer from the tool.', ['Regardless the host decides', 'it will show you the answer from the tool.']],
      ['Right now the server decides it will drop the call and retry later.', ['Right now the server decides', 'it will drop the call and retry later.']],
      ["Let's say the follower reports there is a gap in its log after the crash.", ["Let's say the follower reports", 'there is a gap in its log after the crash.']],
      ['Elsewhere the host decides it can show you the answer from the tool.', ['Elsewhere the host decides', 'it can show you the answer from the tool.']],
      ['Much later the server decides it will drop the call and retry it.', ['Much later the server decides', 'it will drop the call and retry it.']],
      ['Very often the server decides it will drop the call and retry it.', ['Very often the server decides', 'it will drop the call and retry it.']],
      ['Earlier the server decided it would drop the call and retry it.', ['Earlier the server decided', 'it would drop the call and retry it.']],
      ['Right away the client decides it will drop the call and retry it.', ['Right away the client decides', 'it will drop the call and retry it.']],
      ['A minute later the server decides it will drop the call and retry it.', ['A minute later the server decides', 'it will drop the call and retry it.']],
      ['An hour ago the server decided it would drop the call and retry it.', ['An hour ago the server decided', 'it would drop the call and retry it.']],
      ['All of a sudden the server decides it will drop the call and retry it.', ['All of a sudden the server decides', 'it will drop the call and retry it.']],
      // The last word decides: "Say data" ends on a noun. A determiner makes a noun of any word ("Every note"), and so
      // does a noun in -ly ("Assembly", code the compiler writes) despite its ending.
      ['Say data the agent writes there will be read again on the next call.', ['Say data the agent writes there', 'will be read again on the next call.']],
      ['Every note the agent writes there will be read again on the next call.', ['Every note the agent writes there', 'will be read again on the next call.']],
      ['Assembly the compiler emits there will run on the bare metal.', ['Assembly the compiler emits there', 'will run on the bare metal.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('takes "it", "you" or "there" after a verb for the subject of the clause it takes after words a clause opens with, and after no other words', () => {
    // As the track cut them while a noun with no determiner was a subject that waits for its verb whatever it was, also
    // where it was words a clause opens with that no list names: "Worst case the server decides it / will drop the call",
    // "Last Friday the follower reported there / was a gap", "Somehow the server decides it / will drop the call", and
    // while only the verbs of a list took the pronoun after them for a subject there: "Worst case the agent hears there /
    // is a gap".
    const cuts: Array<[string, string[]]> = [
      ['Worst case the server decides it will drop the call and retry it later.', ['Worst case the server decides', 'it will drop the call and retry it later.']],
      ['Last Friday the server decided it would drop every call for an hour.', ['Last Friday the server decided', 'it would drop every call for an hour.']],
      ['Last Friday the follower reported there was a gap in its log.', ['Last Friday the follower reported', 'there was a gap in its log.']],
      ['Somehow the server decides it will drop the call and retry it later.', ['Somehow the server decides it will drop', 'the call and retry it later.']],
      ['Bottom line the judge decides you are wrong and fails the whole run.', ['Bottom line the judge decides', 'you are wrong and fails the whole run.']],
      ['Step one the host announces it will move every tool to the new server.', ['Step one the host announces it will move', 'every tool to the new server.']],
      ['Plan B the server decides it will drop the call and retry it later.', ['Plan B the server decides it will drop', 'the call and retry it later.']],
      ['Sunday morning the server decides it will drop the call and retry it later.', ['Sunday morning the server decides', 'it will drop the call and retry it later.']],
      ['Out of nowhere the server decides it will drop the call and retry later.', ['Out of nowhere the server decides', 'it will drop the call and retry later.']],
      ['Last Friday we decided it would drop every call for an hour.', ['Last Friday we decided it would drop', 'every call for an hour.']],
      // A subject that is only a determiner is one too.
      ['Worst case that decides it will drop every call to the server and retry it later.', ['Worst case that decides', 'it will drop every call', 'to the server and retry it later.']],
      // An adverb that is no noun, on no list before, and any verb.
      ['Somehow the agent writes there is a gap in the log after the crash.', ['Somehow the agent writes there is a gap', 'in the log after the crash.']],
      ['Worst case the agent hears there is a gap in its log after the crash.', ['Worst case the agent hears there is a gap', 'in its log after the crash.']],
      // Where a determiner opens the subject, it waits for its verb, and the pronoun is the object or the place of the
      // verb before it: as these verbs on the list of those that take a clause would cut them, "the numbers the agent
      // reported / there were", "the refund the agent promised / you will arrive", "the way the docs explained / it was".
      ['The numbers the agent reported there were all wrong by the next morning.', ['The numbers the agent reported there', 'were all wrong by the next morning.']],
      ['The refund the agent promised you will arrive on Friday morning.', ['The refund the agent promised you', 'will arrive on Friday morning.']],
      ['The way the docs explained it was confusing to most of the team.', ['The way the docs explained it', 'was confusing to most of the team.']],
      // So does a noun in the plural, or one a quantity opens, and a free relative or an indefinite pronoun, which no words
      // a clause opens with are.
      ['Errors the agent reported there were all timeouts from one server.', ['Errors the agent reported there', 'were all timeouts from one server.']],
      ['Most data the agent reported there was wrong by a factor of ten.', ['Most data the agent reported there', 'was wrong by a factor of ten.']],
      ['Whatever the agent reported there was logged twice by the host.', ['Whatever the agent reported there', 'was logged twice by the host.']],
      ['Anything the agent reported there was logged twice by the host.', ['Anything the agent reported there', 'was logged twice by the host.']],
      // And so do the words no list names as words a clause opens with, though no determiner opens them: a noun alone, also
      // one of a mass or after "that", one a number or "half" opens, a phrase with "of", a verb and its object, and words a
      // clause opens with before a subject that a clause is about. As the track cut them while any noun phrase with no
      // determiner that ended in the singular was taken for such words, before the verbs of a list: "One of the fixes the
      // team promised / you will ship", "Data the agent reports / there will be read again", "Make sure the fix the team
      // promised / you can ship", "Worst case the errors it reported / there were false alarms".
      ['One of the fixes the team promised you will ship on Friday morning.', ['One of the fixes the team promised you', 'will ship on Friday morning.']],
      ['Two of the refunds the agent promised you are still stuck in the queue.', ['Two of the refunds the agent promised you', 'are still stuck in the queue.']],
      ['None of the fixes the team promised you can land before the launch.', ['None of the fixes the team promised you', 'can land before the launch.']],
      ['One of the ways the docs explained it was simply wrong for most of the team.', ['One of the ways the docs explained it', 'was simply wrong for most of the team.']],
      ['Data the agent reports there will be read again on the next call.', ['Data the agent reports there', 'will be read again on the next call.']],
      ['That traffic the proxy reported there was mostly retries from one client.', ['That traffic the proxy reported there', 'was mostly retries from one client.']],
      ['Credit the vendor guaranteed you will arrive before the launch next week.', ['Credit the vendor guaranteed you', 'will arrive before the launch next week.']],
      ['Free credit the vendor promised you will expire at the end of the month.', ['Free credit the vendor promised you', 'will expire at the end of the month.']],
      ['One feature the vendor promised you will never ship to your team.', ['One feature the vendor promised you', 'will never ship to your team.']],
      ['Half the features the vendor promised you will never ship to your team.', ['Half the features the vendor promised you', 'will never ship to your team.']],
      ['Version two the team promised you will ship next month.', ['Version two the team promised you', 'will ship next month.']],
      ['Make sure the fix the team promised you can ship this week.', ['Make sure the fix the team promised you', 'can ship this week.']],
      ['Getting the fix the team promised you can take a whole sprint.', ['Getting the fix the team promised you', 'can take a whole sprint.']],
      ['Worst case the errors it reported there were false alarms.', ['Worst case the errors it reported there', 'were false alarms.']],
      ['Last Friday data the agent reported there was wrong by a factor of ten.', ['Last Friday data the agent reported there', 'was wrong by a factor of ten.']],
      // So do the adverbs "Somehow", "Overnight", "Likewise" and the like, before a subject that a clause is about: as the
      // track cut them while a clause that opened with one had its subject after it whatever that was, "Somehow the tool the
      // host gives / it will show up twice", "Overnight the token the server hands / you will expire".
      ['Somehow the tool the host gives it will show up twice in the list.', ['Somehow the tool the host gives it', 'will show up twice in the list.']],
      ['Overnight the token the server hands you will expire without a warning.', ['Overnight the token the server hands you', 'will expire without a warning.']],
      ['Likewise the data the agent writes there will be read again on the next call.', ['Likewise the data the agent writes there', 'will be read again on the next call.']],
      ['Overnight the cache decides it will drop every key and start again.', ['Overnight the cache decides', 'it will drop every key and start again.']],
      ['Upfront the vendor promised you will get a refund within a week.', ['Upfront the vendor promised', 'you will get a refund within a week.']],
      // After a verb that gives, sells, sends or tells something to someone, or shows it to "you", the pronoun stays its
      // object, also after words a clause opens with; so does "you" after one that promises, before an auxiliary that agrees
      // with another subject too, where those words are a numbered name, which may be the subject itself, or the subject
      // after them is two nouns, the second the subject of a clause about the first. As the track cut them while any verb
      // there took the pronoun after it for the subject of the clause it takes: "Plan B the vendor sold / you won't scale",
      // "Bottom line the budget finance gave / you will run out by March", "Phase two the team promised / you might not
      // ship", "Worst case the credit Acme promised / you will never show up".
      ['Plan B the vendor sold you won\'t scale past a few hundred users.', ['Plan B the vendor sold you', 'won\'t scale past a few hundred users.']],
      ['Option two the vendor quoted you will cost twice as much next year.', ['Option two the vendor quoted you', 'will cost twice as much next year.']],
      ['Step three the agent sent you can not handle the traffic at launch.', ['Step three the agent sent you', 'can not handle the traffic at launch.']],
      ['Plan B the docs showed you had a bug in the retry logic.', ['Plan B the docs showed you', 'had a bug in the retry logic.']],
      ['Bottom line the budget finance gave you will run out by March.', ['Bottom line the budget finance gave you', 'will run out by March.']],
      ['Last Friday the fix support offered you would cover the whole outage.', ['Last Friday the fix support offered you', 'would cover the whole outage.']],
      ['Phase two the team promised you might not ship before the deadline.', ['Phase two the team promised you', 'might not ship before the deadline.']],
      ['Worst case the credit Acme promised you will never show up.', ['Worst case the credit Acme promised you', 'will never show up.']],
      ['Worst case the credit finance promised you will never show up.', ['Worst case the credit finance promised you', 'will never show up.']],
      ['Fun fact the discount legal guaranteed you had a catch in the contract.', ['Fun fact the discount legal guaranteed you', 'had a catch in the contract.']],
      // But after words that are no noun, one that promises takes "you" for the subject of its clause where the subject is a
      // single noun, and a verb that takes no person, or warns, does wherever it stands.
      ['Worst case the vendor promised you will get a refund within a week.', ['Worst case the vendor promised', 'you will get a refund within a week.']],
      ['Step one the server decides you will get a refund.', ['Step one the server decides', 'you will get a refund.']],
      ['Worst case the server warns you can skip the weather tool for now.', ['Worst case the server warns', 'you can skip the weather tool for now.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('reads every word of its lists that ends the words a clause opens with as such, also after a lead-in', () => {
    // Each word of OPENER_ENDS and of NUMBERED_OPENERS, as the track would cut the sentence without it: "Last Monday the
    // server decides it / will drop the call", "And worst case the server decides it / will drop the call".
    const openers = [
      'Somehow', 'Overnight', 'Sometime', 'Likewise', 'Thereafter', 'Altogether', 'Beforehand', 'Midway', 'Upfront', 'Ahead', 'Upstream',
      'Downstream', 'Together', 'Online', 'Offline', 'Out of nowhere', 'Worst case', 'Bottom line', 'Plot twist', 'Fun fact', 'Pro tip',
      'Long story short', 'Last Monday', 'Next Tuesday', 'Last Wednesday', 'Next Thursday', 'Last Friday', 'Next Saturday', 'Last Sunday',
      'Last January', 'Last February', 'Next March', 'Last April', 'Next June', 'Last July', 'Next August', 'Last September', 'Next October',
      'Last November', 'Next December', 'Last spring', 'Last summer', 'Last autumn', 'Last fall', 'Next winter', 'Next quarter', 'Last sprint',
      'Last release', 'Last weekend', 'Sunday morning', 'Friday evening', 'Monday afternoon', 'Step one', 'Rule two', 'Day one', 'Phase two',
      'Stage three', 'Part two', 'Lesson one', 'Tip one', 'Round two', 'Plan B', 'Option C', 'And worst case', 'But last Friday',
    ];
    for (const opener of openers) {
      for (const sentence of [`${opener} the server decides it will drop the call and retry it later.`, `${opener} the model decides it has to sign in again before the call.`]) {
        const cut = lines(sentence);
        expect(cut.some((line, i) => line.endsWith(' it') && /^(will|has) /u.test(cut[i + 1] ?? '')), cut.join(' / ')).toBe(false);
      }
    }
  });

  it('leaves "there" before an auxiliary to start a clause, but not after a verb whose subject waits for that auxiliary', () => {
    expect(lines('The data you keep there is gone the moment the process restarts.')).toEqual(['The data you keep there is gone', 'the moment the process restarts.']);
    // As the track cut them while every "there" not after a preposition was a subject: "Every byte the server writes /
    // there is parsed".
    expect(lines('Every byte the server writes there is parsed as a protocol message.')).toEqual(['Every byte the server writes there', 'is parsed as a protocol message.']);
    expect(lines('Anything the agent writes there will be read again by the very next step.')).toEqual([
      'Anything the agent writes there',
      'will be read again by the very next step.',
    ]);
    expect(lines('Anything else the agent writes there will be read again by the very next step.')).toEqual([
      'Anything else the agent writes there',
      'will be read again by the very next step.',
    ]);
  });

  it('keeps a verb with its particle, a preposition with no object after it', () => {
    const cuts: Array<[string, string[]]> = [
      // As the track cut them: "and its keys simply walk / on to the next one." (ring-crowded), "you have to sign / in
      // again", "The host passes the result / along as if it were", "The follower sees it has fallen / behind and asks".
      ['Then the first shard dies, and its keys simply walk on to the next one.', ['Then the first shard dies,', 'and its keys simply walk on', 'to the next one.']],
      ['When the token expires you have to sign in again before any call works.', ['When the token expires', 'you have to sign in again', 'before any call works.']],
      ['The new agent has to sign in too before the server lists a single tool for it.', ['The new agent has to sign in too', 'before the server lists', 'a single tool for it.']],
      ['The host passes the result along as if it were text the user typed.', ['The host passes the result along', 'as if it were text the user typed.']],
      ['The follower sees it has fallen behind and asks the leader for a snapshot.', ['The follower sees it has fallen behind', 'and asks the leader for a snapshot.']],
      // A preposition before one that says how much has its object after both: not "a limit of / about forty tools".
      ['It turns out there seems to be a limit of about forty tools before accuracy drops.', ['It turns out there seems', 'to be a limit of about forty tools', 'before accuracy drops.']],
      ['Ninety nine percent of reads come back in under ten milliseconds here.', ['Ninety nine percent of reads come back', 'in under ten milliseconds here.']],
      // Nor after "from", whose object can be another preposition's phrase: not "arrive from / inside the cluster".
      ['Requests that arrive from inside the cluster skip the gateway and its checks.', ['Requests that arrive', 'from inside the cluster skip', 'the gateway and its checks.']],
      // A particle before the preposition of what follows: "sent in / with", "hands the result over / to".
      ['The token has to be sent in with every call the client makes.', ['The token has to be sent in', 'with every call the client makes.']],
      ['The host hands the result over to the model as plain text.', ['The host hands the result over', 'to the model as plain text.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('keeps a verb with its particle before "and" and a preposition, "as long as", "so much", or an adverb it takes', () => {
    // As the track cut them while any preposition before "and" and another preposition, "as long as" or "so much" had an
    // object, and only a preposition that can be a particle took an adverb: "The very first client / of the day signs in
    // and for the next / hour", "The leader of the cluster holds / on as long as", "The replica falls / behind so much",
    // "The tool the model asked / for now has to", "Every server the agent talks / to now has to", "the old token / around
    // and in about an hour".
    const cuts: Array<[string, string[]]> = [
      ['The very first client of the day signs in and for the next hour it calls any tool.', ['The very first client of the day signs in', 'and for the next hour it calls any tool.']],
      ['The leader of the cluster holds on as long as its lease is still valid.', ['The leader of the cluster holds on', 'as long as its lease is still valid.']],
      ['The replica falls behind so much that the leader stops waiting for it.', ['The replica falls behind', 'so much that the leader', 'stops waiting for it.']],
      // "So many times" says how often and is no amount the particle has for its object (not "checks / in so many
      // times"), and neither is "as much as it can", "so more" ("so that more"), "so much," before a comma or "yet many"
      // ("but many"); "as more servers join" and "as soon as" open a clause.
      ['The client checks in so many times every hour before the leader finally gives up on it.', ['The client checks in', 'so many times every hour', 'before the leader finally gives up on it.']],
      ['The slow replica holds on as much as it can, then it gives up.', ['The slow replica holds on', 'as much as it can, then it gives up.']],
      ['The worker falls behind so more requests time out than before.', ['The worker falls behind', 'so more requests time out than before.']],
      ['The client on the old laptop falls behind so much, requests start to time out.', ['The client on the old laptop falls behind', 'so much, requests start to time out.']],
      ['The host passes every result along as more servers join the session.', ['The host passes every result along', 'as more servers join the session.']],
      ['The host passes the result along as soon as the server replies.', ['The host passes the result along', 'as soon as the server replies.']],
      ['The replica falls behind yet many reads still go to it.', ['The replica falls behind', 'yet many reads still go to it.']],
      // The same after a particle other than "behind", which takes any amount as a measure (below).
      ['The client holds on so much that the server starts to drop its calls.', ['The client holds on', 'so much that the server starts', 'to drop its calls.']],
      ['The client holds on so more requests time out than before.', ['The client holds on', 'so more requests time out than before.']],
      ['The client on the old laptop holds on so much, requests start to time out.', ['The client on the old laptop holds on', 'so much, requests start to time out.']],
      ['The client hangs on yet many reads still go to it.', ['The client hangs on', 'yet many reads still go to it.']],
      // A count of times says how often, and "behind" takes an amount as a measure: as the track cut them while any number
      // after "as many as" was the particle's object, "Every user on the team logs / in as many as five times", "The
      // replica falls / behind as much as two seconds".
      ['Every user on the team logs in as many as five times a day from the same laptop.', ['Every user on the team logs in', 'as many as five times', 'a day from the same laptop.']],
      // So does a count of a unit of time "a week" or "per day": as the track cut them while only a count of times did,
      // "Every user on the team logs / in as many as five days a week", "The replica falls / over as many as three nights".
      ['Every user on the team logs in as many as five days a week from the same laptop.', ['Every user on the team logs in', 'as many as five days a week', 'from the same laptop.']],
      ['The replica falls over as many as three nights a week when the disk fills.', ['The replica falls over', 'as many as three nights', 'a week when the disk fills.']],
      ['Every user on the team logs in as few as two days a week from the same laptop.', ['Every user on the team logs in', 'as few as two days a week', 'from the same laptop.']],
      ['Every user on the team logs in as many as two hours every day from the same laptop.', ['Every user on the team logs in', 'as many as two hours every day', 'from the same laptop.']],
      ['The replica falls behind as much as two seconds when the network is slow.', ['The replica falls behind', 'as much as two seconds', 'when the network is slow.']],
      ['The replica falls behind as many as five entries before it catches up again.', ['The replica falls behind', 'as many as five entries', 'before it catches up again.']],
      ['The tool the model asked for now has to sign in again before the very first call.', ['The tool the model asked for now', 'has to sign in again', 'before the very first call.']],
      ['Every server the agent talks to now has to sign in again before the first call.', ['Every server the agent talks to now', 'has to sign in again', 'before the first call.']],
      ['The client keeps the old token around and in about an hour it expires for good.', ['The client keeps the old token around', 'and in about an hour it expires for good.']],
      // "From now on" stays whole after a verb: not "the client sends from now / on carries".
      ['Every request the client sends from now on carries the new access token in its header.', ['Every request the client sends', 'from now on carries', 'the new access token in its header.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('says how often with a count of any unit of time that "a", "an", "per", "every" or "each" and another unit follow', () => {
    // Each word of UNITS_OF_TIME and of PER, as the track would cut the sentence without it: "Every user on the team logs /
    // in as many as three nights per week".
    const counts = [
      'thirty seconds a minute', 'ten minutes each hour', 'one minute an hour', 'two hours every day', 'one hour a night', 'five days a week',
      'one day per week', 'three nights per week', 'one night a month', 'two weeks a month', 'one week a year', 'three months a year',
      'one month a year', 'two mornings a week', 'one morning a weekend', 'two evenings a week', 'one evening a week', 'two weekends a month',
      'one weekend a month', 'two hours a morning', 'two hours an evening',
    ];
    for (const count of counts) {
      const cut = lines(`Every user on the team logs in as many as ${count} from the same laptop.`);
      expect(cut.some((line, i) => line.endsWith(' logs') && cut[i + 1]?.startsWith('in ')), `${count}: ${cut.join(' / ')}`).toBe(false);
    }
  });

  it('keeps a preposition that says when with a count of how often after it, unless its verb takes it as its particle', () => {
    // As the track cut them while every preposition that can be a particle was one before a count of how often: "The backup
    // job fails on / as many as three nights a week", "The migration runs over / as many as three weekends a month".
    const cuts: Array<[string, string[]]> = [
      ['The backup job fails on as many as three nights a week.', ['The backup job fails', 'on as many as three nights a week.']],
      ['The migration runs over as many as three weekends a month.', ['The migration runs', 'over as many as three weekends a month.']],
      ['The load spreads across as many as five days a week.', ['The load spreads', 'across as many as five days a week.']],
      ['The job runs through as many as three nights a week.', ['The job runs', 'through as many as three nights a week.']],
      ['The rollout peaks in as many as two evenings per month.', ['The rollout peaks', 'in as many as two evenings per month.']],
      ['The test suite runs around as many as four nights a week.', ['The test suite runs', 'around as many as four nights a week.']],
      ['The cache warms along as many as two mornings a week.', ['The cache warms', 'along as many as two mornings a week.']],
      // A verb that takes it as its particle there keeps it.
      ['The primary fails over as many as three nights a week.', ['The primary fails over', 'as many as three nights a week.']],
      ['Every user on the team logs in as many as five days a week.', ['Every user on the team logs in', 'as many as five days a week.']],
      ['Every user on the team logs on as many as five days a week.', ['Every user on the team logs on', 'as many as five days a week.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('keeps a preposition with its object where a word that could end a particle comes between them', () => {
    // As the track cut them when every preposition before a conjunction, another preposition or one of the adverbs a verb
    // takes was a particle: "every request to / and from the database", "the access token along / with every request", "a
    // short log in / between the two calls", "most reads in / as little as", "for / yet another password", "connect / it
    // to too many servers", "a copy / of every entry from now on".
    const cuts: Array<[string, string[]]> = [
      // Two prepositions joined, or that make one.
      ['The proxy logs every request to and from the database for a week.', ['The proxy logs every request', 'to and from the database for a week.']],
      ['The server answers every single call with or without a valid token.', ['The server answers every single call', 'with or without a valid token.']],
      ['Each tool runs the same way with or without a cache in front of it.', ['Each tool runs the same way', 'with or without a cache in front of it.']],
      ['The agent calls the same search tool over and over until it times out.', ['The agent calls the same search tool', 'over and over until it times out.']],
      ['The client sends the access token along with every request it makes.', ['The client sends the access token', 'along with every request it makes.']],
      ['The host keeps a short log in between the two calls to the model.', ['The host keeps a short log', 'in between the two calls to the model.']],
      ['Each client waits for a delay of between two and five seconds before it retries.', ['Each client waits for a delay', 'of between two and five seconds', 'before it retries.']],
      ['The worker whose lease is about to expire asks for a new token right away.', ['The worker whose lease is about to expire', 'asks for a new token right away.']],
      // As the track cut them while only the pairs of a list kept their object across "and" or "or": "The server behaves
      // the same with / and without a cache", "every request to / or from the proxy", "The agent loops through / and
      // around". A preposition that can be no particle keeps it across any other, one that can across those it pairs with.
      ['The server behaves the same with and without a cache, so measure before you add one.', ['The server behaves the same', 'with and without a cache,', 'so measure before you add one.']],
      ['The host sends every request to or from the proxy, before the model ever sees it.', ['The host sends every request', 'to or from the proxy,', 'before the model ever sees it.']],
      ['The agent loops through and around the same three tools until it times out.', ['The agent loops', 'through and around the same three tools', 'until it times out.']],
      ['The agent wanders in and around the same three tools until it runs out of budget.', ['The agent wanders', 'in and around the same three tools', 'until it runs out of budget.']],
      ['The model drifts in and out of the conversation as the context window fills up.', ['The model drifts', 'in and out of the conversation', 'as the context window fills up.']],
      ['The feature flag flips on and off for every user who opens the settings page.', ['The feature flag flips', 'on and off for every user', 'who opens the settings page.']],
      // "As", "so" or "yet" saying how much.
      ['A good cache answers most reads in as little as one millisecond.', ['A good cache answers most reads', 'in as little as one millisecond.']],
      // A unit of time with nothing that says how often after it is a duration, the preposition's object.
      ['The cache responds in as little as two seconds on a good day.', ['The cache responds', 'in as little as two seconds on a good day.']],
      // So is one with "per", "each", "every" or "a" and what is no unit of time after it, and one that "as little as" or
      // "as much as" measures, whatever follows: as the track cut them while any count of a unit of time before one of
      // those words said how often, "The model replies in / as little as two seconds per request", "The backup finishes in
      // / as little as ten minutes a day".
      ['The model replies in as little as two seconds per request on a good day.', ['The model replies', 'in as little as two seconds', 'per request on a good day.']],
      ['The cluster heals in as little as ten minutes each time a node fails.', ['The cluster heals', 'in as little as ten minutes', 'each time a node fails.']],
      ['Each worker finishes in as few as five minutes per job once the cache is warm.', ['Each worker finishes', 'in as few as five minutes', 'per job once the cache is warm.']],
      ['The backup finishes in as little as ten minutes a day.', ['The backup finishes', 'in as little as ten minutes a day.']],
      ['The agent asks the user for yet another password before it continues.', ['The agent asks the user', 'for yet another password', 'before it continues.']],
      // An amount of what follows after a verb's particle, which has it for its object: as the track cut them while a
      // particle right after its verb kept none, "The data spreads across / as many as five servers", "spreads across /
      // as many servers as it can", "spreads through / so many servers", "passes through / yet another proxy".
      ['The data spreads across as many as five servers before it reaches the database.', ['The data spreads', 'across as many as five servers', 'before it reaches the database.']],
      ['The balancer spreads every request across as many servers as it can.', ['The balancer spreads every request', 'across as many servers as it can.']],
      ['The router spreads the calls across as many cache servers as it can find.', ['The router spreads the calls', 'across as many cache servers', 'as it can find.']],
      ['The request passes through as much as a gigabyte before it is done.', ['The request passes', 'through as much as a gigabyte', 'before it is done.']],
      ['The request spreads through so many servers before it reaches the database.', ['The request spreads', 'through so many servers', 'before it reaches the database.']],
      ['The request passes through yet another proxy before it reaches the server.', ['The request passes', 'through yet another proxy', 'before it reaches the server.']],
      ['The request passes through yet more proxies before it reaches the server.', ['The request passes', 'through yet more proxies', 'before it reaches the server.']],
      // A count of what is no unit of time is an amount, also before "per".
      ['The data spreads across as many as five servers per region before it reaches the database.', ['The data spreads', 'across as many as five servers per region', 'before it reaches the database.']],
      // A preposition that can be no particle keeps "as long as" for its object: not "waits for / as long as".
      ['Every replica in the cluster waits for as long as the server keeps answering.', ['Every replica in the cluster waits', 'for as long as the server keeps answering.']],
      // An adverb that is the preposition's object, or qualifies it.
      ['The leader keeps a copy of every entry from now on in its own log.', ['The leader keeps a copy of every entry', 'from now on in its own log.']],
      ['Your agent gets worse when you connect it to too many servers at once.', ['Your agent gets worse when you connect it', 'to too many servers at once.']],
      ['The host sends the model a list of too many tools on every single call.', ['The host sends the model a list', 'of too many tools on every single call.']],
      ['The host logs every call in too much detail for anyone to read it.', ['The host logs every call', 'in too much detail for anyone to read it.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('ends a line on a preposition that a relative clause leaves at its end, before "and" or "or" and another preposition', () => {
    // As the track cut them while a preposition that can be no particle kept its object across "and" or "or" and any
    // preposition after them: "The host checks every server it talks / to and at the end", "the team you report / to or
    // to whoever is on call", "Pick the tool the model asked / for and with that one tool", "the host connects to and by
    // the end", "Every queue the worker listens / to and from time to time", "the agent reports / to and from then on".
    const cuts: Array<[string, string[]]> = [
      ['The host checks every server it talks to and at the end it merges all the lists.', ['The host checks every server it talks to', 'and at the end it merges all the lists.']],
      ['Send the logs to the team you report to or to whoever is on call that week.', ['Send the logs to the team you report to', 'or to whoever is on call that week.']],
      ['List every server the host connects to and by the end you will see the duplicate.', ['List every server the host connects to', 'and by the end you will see the duplicate.']],
      ['Pick the tool the model asked for and with that one tool the agent can finish the task.', ['Pick the tool the model asked for', 'and with that one tool', 'the agent can finish the task.']],
      // Nor is what "from" opens as an adverb the object of "to and from".
      ['Every queue the worker listens to and from time to time a message gets lost there.', ['Every queue the worker listens to', 'and from time to time', 'a message gets lost there.']],
      ['The team the agent reports to and from then on gets every alert first.', ['The team the agent reports to', 'and from then on gets every alert first.']],
      // As the track cut them while only "from now on", "from then on" and "from time to time" were such adverbs: "Pick the
      // server the agent talks / to and from that point / on use only that one", "Find the team you report / to and from day
      // one".
      ['Pick the server the agent talks to and from that point on use only that one.', ['Pick the server the agent talks to', 'and from that point on use only that one.']],
      ['Find the team you report to and from day one keep them in the loop.', ['Find the team you report to', 'and from day one keep them in the loop.']],
      ['Name the queue it writes to and from there on trust nothing else.', ['Name the queue it writes to', 'and from there on trust nothing else.']],
      ['List the tools it reads from and from here on use only those.', ['List the tools it reads from', 'and from here on use only those.']],
      ['Find the team you report to and from here on keep them in the loop.', ['Find the team you report to', 'and from here on keep them in the loop.']],
      ['The team the agent reports to and from now on gets every alert first.', ['The team the agent reports to', 'and from now on gets every alert first.']],
      // Two prepositions joined into one keep their object after a verb too, where they end no relative clause.
      ['The data flowed to and from the database without a single error.', ['The data flowed to and from the database', 'without a single error.']],
      ['The data flowed under and over the old proxy before the model saw it.', ['The data flowed', 'under and over the old proxy', 'before the model saw it.']],
      // A verb whose subject comes after another verb ends no relative clause.
      ['The agent says it writes into and through the cache every night.', ['The agent says it writes', 'into and through the cache every night.']],
      // A clause after the second preposition's phrase whose subject is "nothing else".
      ['Find the team you report to and without it nothing else will work.', ['Find the team you report to', 'and without it nothing else will work.']],
      // Where nothing after them shows it, the two share the object after them at the end of a relative clause too: about
      // the clause's subject, which waits for its verb; about the object of a verb, where no clause follows the second
      // one's phrase; and where a noun of time or words a clause opens with only seem to be a noun with a relative clause.
      // As the track cut them while a preposition that can be no particle had no object at the end of any relative clause
      // before "and" or "or" and another: "The tool the team built for / and with its users ships", "It balances the load it
      // sees within / and across regions", "Every night it copies to / and between", "In practice the traffic flows within
      // / and across regions", "In production the latency stays at / or under ten milliseconds".
      ['The tool the team built for and with its users ships on Friday morning.', ['The tool the team built', 'for and with its users ships', 'on Friday morning.']],
      ['The new tool the team built for and with its users is ready on Friday.', ['The new tool the team built', 'for and with its users is ready on Friday.']],
      ['And the data the agent copies to and within the cluster is encrypted at rest.', ['And the data the agent copies', 'to and within the cluster', 'is encrypted at rest.']],
      ['The traffic the proxy routes to and between the regions is logged by the host.', ['The traffic the proxy routes', 'to and between the regions', 'is logged by the host.']],
      ['The requests the gateway sends to or via the proxy are all signed.', ['The requests the gateway sends', 'to or via the proxy are all signed.']],
      ['It balances the load it sees within and across regions every single day.', ['It balances the load it sees', 'within and across regions', 'every single day.']],
      ['It balances the load it sees within and across the regions it serves every day.', ['It balances the load it sees', 'within and across the regions', 'it serves every day.']],
      ['These are the tools we build with and for the people who use them every day.', ['These are the tools we build', 'with and for the people', 'who use them every day.']],
      ['Every night it copies to and between the two regions of the cluster.', ['Every night it copies', 'to and between the two regions', 'of the cluster.']],
      ['In practice the traffic flows within and across regions without a hitch.', ['In practice the traffic flows', 'within and across regions without a hitch.']],
      ['This way it scales within and across zones without any extra work.', ['This way it scales within and across zones', 'without any extra work.']],
      ['In production the latency stays at or under ten milliseconds for most calls.', ['In production the latency stays', 'at or under ten milliseconds', 'for most calls.']],
      // What follows shows it only up to a conjunction or a relative pronoun, and where a pronoun right after a noun is the
      // subject, only with an object after its verb, also after an auxiliary; an adverb before a verb in -s or -ed leaves it
      // one. As the track cut them while an auxiliary and a verb made such a clause whatever followed, "It balances the load
      // it sees within / and across the regions it can reach", while the pairs that usually make one kept their object at
      // the end of a relative clause whatever followed, "Pick the server the agent talks / to and through it every request is
      // routed", and while an adverb hid the verb, or the verb was in no form of one, "The host checks every server it talks
      // / to and at the end it still merges", "It reads the logs the agents send / to and at the end it merges".
      ['It balances the load it sees within and across the regions it can reach.', ['It balances the load it sees', 'within and across the regions', 'it can reach.']],
      ['It spreads the calls it gets within and across the zones we have added.', ['It spreads the calls it gets', 'within and across the zones we have added.']],
      ['It balances the load it sees within and across the regions where the agents run their jobs.', ['It balances the load it sees', 'within and across the regions', 'where the agents run their jobs.']],
      ['The host logs every call it routes to and from the database and the cache keeps a copy.', ['The host logs every call it routes', 'to and from the database', 'and the cache keeps a copy.']],
      ['It balances the load it sees within and across regions, the cache keeps a copy.', ['It balances the load it sees', 'within and across regions,', 'the cache keeps a copy.']],
      ['Pick the server the agent talks to and through it every request is routed.', ['Pick the server the agent talks to', 'and through it every request is routed.']],
      ['The host checks every server it talks to and at the end it still merges all the lists.', ['The host checks every server it talks to', 'and at the end it', 'still merges all the lists.']],
      ['It reads the logs the agents send to and at the end it merges all the lists.', ['It reads the logs the agents send to', 'and at the end it merges all the lists.']],
      // A clause about the second one's object: a relative pronoun opens it, its verb has a word of no closed list after it,
      // or a preposition, or after a pronoun, a time after an auxiliary and a verb; but not one after "without them", or
      // whose verb has an object pronoun, or an auxiliary and a verb before an object.
      ['It balances the load it sees within and across the regions where it runs its jobs.', ['It balances the load it sees', 'within and across the regions', 'where it runs its jobs.']],
      ['It balances the load it sees within and across the regions the team serves today.', ['It balances the load it sees', 'within and across the regions', 'the team serves today.']],
      ['It balances the load it sees within and across the regions the team is in.', ['It balances the load it sees', 'within and across the regions', 'the team is in.']],
      ['It balances the load it sees within and across the regions it will serve every day.', ['It balances the load it sees', 'within and across the regions', 'it will serve every day.']],
      ['Find the team you report to and without them it can fail.', ['Find the team you report to', 'and without them it can fail.']],
      ['The host checks every server it talks to and at the end it merges them into one list.', ['The host checks every server it talks to', 'and at the end it merges them', 'into one list.']],
      ['Pick the tool the model asked for and by the end it will have merged all the lists.', ['Pick the tool the model asked for', 'and by the end', 'it will have merged all the lists.']],
      // Nor one that ends on a preposition, the end of a clause about the noun before it, as at the end of the sentence's
      // own relative clause: as the track cut them while a verb and its object made one, "It copies the data it gets to /
      // and from the regions / we keep the backups in".
      ['It copies the data it gets to and from the regions we keep the backups in.', ['It copies the data it gets', 'to and from the regions', 'we keep the backups in.']],
      ['It balances the load it sees within and across the zones the team runs its jobs in.', ['It balances the load it sees', 'within and across the zones', 'the team runs its jobs in.']],
      ['It balances the load it sees within and across the zones the team keeps its data in every day.', ['It balances the load it sees', 'within and across the zones', 'the team keeps its data in every day.']],
      ['It balances the load it sees within and across the zones the team has worked in.', ['It balances the load it sees', 'within and across the zones', 'the team has worked in.']],
      ['It balances the load it sees within and across the zones it has kept its backups in.', ['It balances the load it sees', 'within and across the zones', 'it has kept its backups in.']],
      ['It balances the load it sees within and across the zones the team is in today.', ['It balances the load it sees', 'within and across the zones', 'the team is in today.']],
      // Such a clause ends at a conjunction, whatever follows it: "the zones / we keep it in / and nowhere else".
      ['It copies the data it gets to and from the zones we keep it in and nowhere else.', ['It copies the data it gets', 'to and from the zones', 'we keep it in and nowhere else.']],
      // Nor one whose verb has after it only a phrase that says when, how often or how much, one whose subject, a noun a
      // determiner opens or a noun alone, comes right after the noun and whose verb has no object after an auxiliary, one
      // that "that" opens, or a clause of time; nor one after a conjunction that opens the clause of the relative clause's
      // noun; and after two prepositions that share their object, any clause right after a noun. As the track cut them
      // while only a noun of time after a determiner was no object and only a pronoun right after a noun the subject of a
      // clause about it: "It copies the data it gets to / and from the regions it / serves every morning", "We count the
      // bytes we send to / and from the servers we use the most", "It copies the data it gets to / and from the zones the
      // team has used", "It copies the files it needs to / and from the disk each time it runs a job", "When the data it
      // copies to / and from the disks fills the cache", "It copies the data it reads to / and from the machines we call the
      // workers", "It sorts the votes it counts for / and against the changes / the team has proposed".
      ['It copies the data it gets to and from the regions it serves every morning.', ['It copies the data it gets', 'to and from the regions', 'it serves every morning.']],
      ['It copies the data it gets to and from the regions it serves every single day.', ['It copies the data it gets', 'to and from the regions it serves', 'every single day.']],
      ['The proxy logs every call it routes to and from the zones the agent checks every few minutes.', ['The proxy logs every call it routes', 'to and from the zones', 'the agent checks every few minutes.']],
      ['The proxy logs every call it routes to and from the zones the team checks most nights.', ['The proxy logs every call it routes', 'to and from the zones', 'the team checks most nights.']],
      ['It copies the data it gets to and from the servers we will need every two hours.', ['It copies the data it gets', 'to and from the servers', 'we will need every two hours.']],
      ['The agent tracks the requests it makes to or from the clusters we run all the time.', ['The agent tracks the requests it makes', 'to or from the clusters', 'we run all the time.']],
      ['We count the bytes we send to and from the servers we use the most.', ['We count the bytes we send', 'to and from the servers we use the most.']],
      ['It copies the data it gets to and from the regions it serves a lot.', ['It copies the data it gets', 'to and from the regions it serves a lot.']],
      ['It copies the data it gets to and from the zones the team has used.', ['It copies the data it gets', 'to and from the zones the team has used.']],
      ['It copies the data it gets to and from the regions the team can reach.', ['It copies the data it gets', 'to and from the regions', 'the team can reach.']],
      ['It copies the data it reads to and from the nodes users can see.', ['It copies the data it reads', 'to and from the nodes users can see.']],
      ['It copies the data it gets to and from the regions that it serves every morning.', ['It copies the data it gets', 'to and from the regions', 'that it serves every morning.']],
      ['It copies the data it reads to and from the servers that can reach the cache.', ['It copies the data it reads', 'to and from the servers', 'that can reach the cache.']],
      ['It copies the files it needs to and from the disk each time it runs a job.', ['It copies the files it needs', 'to and from the disk', 'each time it runs a job.']],
      ['It streams the logs the agent writes into and out of the servers the agent is allowed to use.', ['It streams the logs the agent writes', 'into and out of the servers', 'the agent is allowed to use.']],
      ['In practice the traffic flows to and from the regions it serves every morning.', ['In practice the traffic flows', 'to and from the regions', 'it serves every morning.']],
      ['When the data it copies to and from the disks fills the cache, the job fails.', ['When the data it copies', 'to and from the disks fills the cache,', 'the job fails.']],
      ['It sorts the votes it counts for and against the changes the team has proposed.', ['It sorts the votes it counts', 'for and against the changes', 'the team has proposed.']],
      ['It copies the data it reads to and from the machines we call the workers.', ['It copies the data it reads', 'to and from the machines', 'we call the workers.']],
      ['It copies the data it gets into and out of the machines we call the workers.', ['It copies the data it gets', 'into and out of the machines', 'we call the workers.']],
      ['It copies the data it reads with and without the replicas the team can read.', ['It copies the data it reads', 'with and without the replicas', 'the team can read.']],
      ['It moves the files it needs inside and outside the regions the team can reach.', ['It moves the files it needs', 'inside and outside the regions', 'the team can reach.']],
      // So do "within and across", "to and between" and "into and through": as the track cut them while those pairs needed a
      // clause that was not about their object, "It copies the data it gets to / and between the machines / we call the
      // workers".
      ['It copies the data it gets to and between the machines we call the workers.', ['It copies the data it gets', 'to and between the machines', 'we call the workers.']],
      ['It copies the data it gets within and across the machines we call the workers.', ['It copies the data it gets', 'within and across the machines', 'we call the workers.']],
      ['It copies the data it gets into and through the machines we call the workers.', ['It copies the data it gets', 'into and through the machines', 'we call the workers.']],
      // But a phrase of how much is an object where a noun or "of" follows it, and after two prepositions that share their
      // object a clause that no noun before it can be about still shows that the first ends the relative clause.
      ['The host checks every server it talks to and at the end it serves the most traffic.', ['The host checks every server it talks to', 'and at the end it serves the most traffic.']],
      ['The host checks every server it talks to and in the end it merges a lot of lists.', ['The host checks every server it talks to', 'and in the end it merges a lot of lists.']],
      ['List the users it works with and without it nothing else will work.', ['List the users it works with', 'and without it nothing else will work.']],
      // A phrase of time that a preposition has for its object opens no clause of time: as the track cut it while any did,
      // "Pick the tool the model asked / for and by the end of the week".
      ['Pick the tool the model asked for and by the end of the week you will see the duplicate.', ['Pick the tool the model asked for', 'and by the end of the week', 'you will see the duplicate.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('keeps a comparison whole between its two "as"', () => {
    // As the track cut them while a cut before the second "as" cost what one where any phrase begins does: "The cache
    // responds in as little / as one millisecond", "The leader steps down in as long / as a minute", "as soon / as the
    // server replies", "logs the call as well / as the result". A noun between two "as" is no comparison: "as data / as
    // soon as" may be cut.
    const cuts: Array<[string, string[]]> = [
      ['The cache responds in as little as one millisecond on a good day.', ['The cache responds', 'in as little as one millisecond', 'on a good day.']],
      ['The leader steps down in as long as a minute if its lease is not renewed.', ['The leader steps down', 'in as long as a minute', 'if its lease is not renewed.']],
      ['The host on the laptop passes the result along as soon as the server replies.', ['The host on the laptop passes', 'the result along', 'as soon as the server replies.']],
      ['The server logs the call as well as the result for every single request.', ['The server logs the call', 'as well as the result', 'for every single request.']],
      ['Treat the tool result as data as soon as it arrives from the server.', ['Treat the tool result as data', 'as soon as it arrives from the server.']],
      // Nor is a word of degree with no "as" before it: "is fast / as long as".
      ['Every request to the cache is fast as long as the data still fits in memory.', ['Every request to the cache is fast', 'as long as the data still fits in memory.']],
      // Where every cut of a sentence breaks a phrase, a comparison is cut before its second "as", not after its first or
      // after the preposition before it: as the track cut them while the three cost the same, "The old leader stays in
      // charge for as / long as its followers keep answering".
      ['The old leader stays in charge for as long as its followers keep answering.', ['The old leader stays in charge for as long', 'as its followers keep answering.']],
      ['Every client keeps its token for as long as its followers keep answering.', ['Every client keeps its token for as long', 'as its followers keep answering.']],
      // But less than a cut that leaves a verb's particle its preposition: not "sticks / with as long as the server".
      ['The client on the old laptop sticks with as long as the server keeps answering.', ['The client on the old laptop sticks with', 'as long as the server keeps answering.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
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

  it('lets a number end only a name, keeps a name with its number, and keeps "point" and a date inside a number', () => {
    const cuts: Array<[string, string[]]> = [
      // As the track cut them when a number after any word ended a name: "runs twelve / replicas", "called twelve /
      // tools", "shows ninety nine / percent uptime", "for the next ten / seconds", "every follower two / entries". A number
      // ends a name only after a noun numbers name, without an article before it.
      ['Their cluster quietly runs twelve replicas spread across every continent.', ['Their cluster quietly runs twelve replicas', 'spread across every continent.']],
      ['Yesterday our agent called twelve tools nobody had ever tested properly.', ['Yesterday our agent called twelve tools', 'nobody had ever tested properly.']],
      ['The dashboard proudly shows ninety nine percent uptime for this month.', ['The dashboard proudly shows', 'ninety nine percent uptime for this month.']],
      ['The service says yes and for the next ten seconds that worker believes it is alone.', ['The service says yes', 'and for the next ten seconds', 'that worker believes it is alone.']],
      ['The leader sends every follower two entries before it hears back from them.', ['The leader sends', 'every follower two entries', 'before it hears back from them.']],
      // A word of order keeps its count: not "the top / five results", "the last / three servers".
      ['Your grader only looks at the top five results the search tool sends back.', ['Your grader only looks', 'at the top five results', 'the search tool sends back.']],
      ['Our team finally retired the last three servers running the old version.', ['Our team finally retired', 'the last three servers running', 'the old version.']],
      // As the track cut them where the cut before the number cost as much as the one after it: "reached replica / three
      // never came back", "tool number / three never gets called", "for order / nine hundred never reached".
      ['Every write that reached replica three never came back to the client.', ['Every write that reached replica three', 'never came back to the client.']],
      ['The trace shows that tool number three never gets called by the model.', ['The trace shows that tool number three', 'never gets called by the model.']],
      ['The refund for order nine hundred never reached the customer at all.', ['The refund for order nine hundred', 'never reached the customer at all.']],
      // "Point" and "oh" inside a number, and a date's year: not "version four point / one calls", "JSON-RPC two / point
      // oh", "The spec from March / twenty twenty five drops".
      ['The model behind version four point one calls several tools in parallel.', ['The model behind version four point one', 'calls several tools in parallel.']],
      ['Every message follows JSON-RPC two point oh and names the method it calls.', ['Every message follows', 'JSON-RPC two point oh', 'and names the method it calls.']],
      ['The spec from March twenty twenty five drops batching from the protocol.', ['The spec from March twenty twenty five', 'drops batching from the protocol.']],
      ['The server replies with a four oh one error and the client signs in again.', ['The server replies', 'with a four oh one error', 'and the client signs in again.']],
      // A month that starts the sentence names the year after it.
      ['November twenty twenty four removed batching from the protocol.', ['November twenty twenty four', 'removed batching from the protocol.']],
      // An article before an adjective or a noun before the noun: the number counts. As the track cut them when it looked
      // for the article only right before the noun: "the right tool nine / times", "the wrong tool five / times", "the slow
      // follower two / more seconds", "the refund tool two / arguments".
      ['It picks the right tool nine times out of ten once the descriptions are clear.', ['It picks the right tool', 'nine times out of ten once', 'the descriptions are clear.']],
      ['The model picked the wrong tool five times out of twenty in our eval run.', ['The model picked the wrong tool', 'five times out of twenty in our eval run.']],
      ['The leader gave the slow follower two more seconds before it moved on.', ['The leader gave the slow follower', 'two more seconds before it moved on.']],
      ['The test sends the refund tool two arguments it has never seen before.', ['The test sends the refund tool', 'two arguments it has never seen before.']],
      // Not further back than that: a verb in no form `verbLike` knows ("saw") is no adjective of the noun after it.
      ['Last night the gateway saw replica three drop every second request it got.', ['Last night the gateway saw replica three', 'drop every second request it got.']],
      // Two numbers that make a range: not "from twenty / to fifty requests", "roughly one / in twenty calls", "down to
      // three / or four sentences", "two hundred / and fifty requests".
      ['Raise the limit from twenty to fifty requests per second for each client.', ['Raise the limit', 'from twenty to fifty requests', 'per second for each client.']],
      ['The flaky tool fails roughly one in twenty calls and then works again on retry.', ['The flaky tool fails', 'roughly one in twenty calls', 'and then works again on retry.']],
      ['Keep every tool description down to three or four sentences about when to use it.', ['Keep every tool description down', 'to three or four sentences', 'about when to use it.']],
      ['The server holds two hundred and fifty requests in its queue before it says no.', ['The server holds', 'two hundred and fifty requests', 'in its queue before it says no.']],
      // "Or" before a number of more words may start another way of saying the same: not "here / three of four or seventy
      // five percent.".
      ['Tool selection accuracy is correct picks divided by total cases: here three of four or seventy five percent.', [
        'Tool selection accuracy',
        'is correct picks divided by total cases:',
        'here three of four',
        'or seventy five percent.',
      ]],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
  });

  it('keeps "too" with what it qualifies, but not with a phrase it ends', () => {
    // As the track cut them: "for too / long gets dropped", "the search tool too / many times".
    expect(lines('A replica that falls behind for too long gets dropped from the quorum.')).toEqual(['A replica that falls behind', 'for too long gets dropped from the quorum.']);
    expect(lines('The agent called the search tool too many times and ran out of budget.')).toEqual(['The agent called the search tool', 'too many times and ran out of budget.']);
    expect(lines('The host passes the error to the model too and lets it try a second time.')).toEqual(['The host passes the error to the model too', 'and lets it try a second time.']);
  });

  it('keeps a verb with the -ing form it takes, and a name in capitals with the word before it', () => {
    // As the track cut them: "That is why a revoked token stops / working everywhere" (sequence-token-exchange), "Strict
    // mode in some model / APIs forces valid arguments." (episode 21, tool-argument-evals).
    expect(lines('That is why a revoked token stops working everywhere at the same moment.')).toEqual(['That is why a revoked token stops working', 'everywhere at the same moment.']);
    expect(lines('Strict mode in some model APIs forces valid arguments.')).toEqual(['Strict mode in some model APIs', 'forces valid arguments.']);
    // "Everything" is no -ing form: not "The kill switch / in the gateway stops everything / the agent was about to send".
    expect(lines('The kill switch in the gateway stops everything the agent was about to send.')).toEqual(['The kill switch in the gateway stops', 'everything the agent was about to send.']);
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
    // Episode 2: a line said in under 0.7 s costs more only in English. In every language that cost would cut "GitHub को
    // एक बार MCP / server में wrap कीजिए,", tearing "MCP server" apart, rather than leave "GitHub को" on a line of its own.
    expect(hindi('GitHub को एक बार MCP server में wrap कीजिए, तो MCP समझने वाला हर app उसे use कर पाएगा।')).toEqual([
      'GitHub को',
      'एक बार MCP server में wrap कीजिए,',
      'तो MCP समझने वाला हर app उसे use कर पाएगा।',
    ]);
  });

  it('cuts a Telugu sentence after a postposition written apart, not before it', () => {
    // load-balancing, as the track cut it: "అందుకే దాదాపు ప్రతి పెద్ద system / ముందు load balancer ఉంటుంది.".
    const telugu = (text: string): string[] => buildCues({...spoken(text), language: 'te'}).map((cue) => cue.text);
    expect(telugu('అందుకే దాదాపు ప్రతి పెద్ద system ముందు load balancer ఉంటుంది.')).toEqual(['అందుకే దాదాపు ప్రతి పెద్ద system ముందు', 'load balancer ఉంటుంది.']);
    // Episode 2, as in Hindi: not "GitHub ని ఒక్కసారి MCP / server గా wrap చేస్తే,".
    expect(telugu('GitHub ని ఒక్కసారి MCP server గా wrap చేస్తే, MCP మాట్లాడే ప్రతి app వాడగలదు.')).toEqual([
      'GitHub ని',
      'ఒక్కసారి MCP server గా wrap చేస్తే,',
      'MCP మాట్లాడే ప్రతి app వాడగలదు.',
    ]);
  });

  /** Words a line of English must not end on when its sentence goes on: the phrase they open is cut in two. */
  const OPENERS = new Set('a an the this that these those my your our their its every each some any no of to in on at for with from by into as than and or but so because which who when where while if is are was were can could will would should must not never only more most'.split(' '));
  /** Words a line must not end on when the next one starts with "of" ("none / of their code", "instead / of get order"). */
  const BEFORE_OF = new Set('none some all each one most any many few several both either neither half instead because'.split(' '));
  /** A subject a line must not end on when the next one starts with its auxiliary ("it / was issued", "there / is"). */
  const SUBJECTS = new Set('i we he she they it you there'.split(' '));
  const AUXILIARIES = new Set("is are was were be been being am do does did has have had can cannot could will would shall should may might must don't doesn't didn't isn't aren't wasn't weren't won't wouldn't can't couldn't shouldn't haven't hasn't hadn't".split(' '));
  /**
   * A pronoun is the object of the word before it, and a line may end on it before the auxiliary of the subject it ends:
   * after a preposition ("returns to it / is untrusted input"), before an auxiliary it never takes ("the server hands you
   * / is only good"), and, for "it", "you" and "there", after the verb of a relative clause about a subject that waits for
   * that auxiliary, a free relative, an indefinite pronoun or a noun ("the host gives it / will show up", "the tool
   * results the server sends it / can carry"), unless the verb takes a clause and the pronoun is not "you" after "show",
   * whom it shows something ("the client shows you / are only the ones"). A preposition is no preposition of the pronoun
   * where it ends a clause a conjunction opens ("when a replica falls behind / it can serve"): it is its verb's particle,
   * and a line may end on one, as on any preposition with no object after it ("the host passes the result along / as if
   * it were", "walk on / to the next one"), but not on one whose object follows all the same ("to / and from the
   * database", "along / with every request", "in / as little as one millisecond", "for / yet another password").
   */
  const PREPOSITIONS = new Set(
    'to of in on at for with from by into onto over under through between without within about against across behind per via around among upon during including unlike beyond along near toward towards inside outside'.split(' '),
  );
  const DISAGREES = new Map([
    ['it', new Set("am are aren't haven't".split(' '))],
    ['you', new Set("am is was has does isn't wasn't hasn't doesn't".split(' '))],
  ]);
  const CLAUSE_VERBS = new Set(
    `check checks checked checking know knows knew known knowing say says said saying think thinks thought thinking see sees saw seen seeing mean means meant
    meaning show shows showed shown showing find finds found finding notice notices noticed noticing assume assumes assumed assuming ensure ensures
    ensured ensuring verify verifies verified verifying confirm confirms confirmed confirming hope hopes hoped hoping believe believes believed believing
    guess guesses guessed guessing learn learns learned learnt learning prove proves proved proven proving`.split(/\s+/u),
  );
  const DETERMINERS = new Set('a an the this that these those my your his her its our their every each some any no another all both either neither many most few several such'.split(' '));
  const FREE_RELATIVES = new Set('what whatever whoever whichever'.split(' '));
  const INDEFINITES = new Set('anything everything something nothing anyone everyone someone anybody everybody somebody nobody'.split(' '));
  const QUANTITIES = new Set('none some all each one most any many few several both either neither half'.split(' '));
  const PERSONAL = new Set('i we you they he she it'.split(' '));
  /** Words a clause opens with that are no noun, and words in -ly but for the nouns in -ly. */
  const NO_NOUN = new Set(
    `sometimes often again yesterday today tomorrow tonight afterwards afterward meanwhile nowadays next here now then away first last soon long far
    still also already always never once twice more perhaps maybe instead anyway anyhow besides moreover furthermore however therefore thus hence
    nevertheless nonetheless regardless otherwise indeed elsewhere overall worse better say suppose imagine remember assume consider note picture
    pretend let's`.split(/\s+/u),
  );
  /** Words that end a phrase of time, also after a determiner. */
  const TIME_ADVERBS = new Set('later ago earlier sudden'.split(' '));
  const NOUNS_IN_LY = new Set('reply supply family assembly anomaly ally rally july italy'.split(' '));
  const noNoun = (word: string | undefined): boolean => NO_NOUN.has(low(word)) || (/\p{L}{2}ly$/u.test(low(word)) && !NOUNS_IN_LY.has(low(word)));
  /** Words a relative clause starts with: a determiner or a pronoun as its subject, or a relative pronoun. */
  const RELATIVE = new Set([...DETERMINERS, ...'which who whom whose i we you they he she it'.split(' ')]);
  /** Auxiliaries whose next word is a verb ("will send", "has given"). */
  const BEFORE_A_VERB = new Set("do does did has have had can cannot could will would shall should may might must don't doesn't didn't won't wouldn't can't couldn't shouldn't haven't hasn't hadn't".split(' '));
  /** Quantities, and the adverbs and negations before what they qualify. */
  const LEANS = new Set(
    "all most many much few several more less first not never always often still just only also even already simply really very almost nearly exactly far don't doesn't didn't isn't aren't wasn't weren't won't wouldn't can't couldn't shouldn't haven't hasn't hadn't".split(' '),
  );
  /** The words of the closed lists of English: determiners, prepositions, conjunctions, pronouns, auxiliaries, and those above. */
  const CLOSED = new Set([
    ...'a an the this that these those my your his her its our their every each some any no another both either neither such like plus minus versus'.split(' '),
    ...PREPOSITIONS,
    ...'after before than as and but or nor so yet because which who whom whose where when while if unless until since although though whether how why what'.split(' '),
    ...'i we he she they it you there them him us me itself themselves yourself'.split(' '),
    ...AUXILIARIES,
    ...LEANS,
  ]);
  const IRREGULAR = new Set('gave given sent told kept held found made brought built got gotten took taken left put paid sold wrote written fed led lent showed shown hid hidden bought caught'.split(' '));
  const SUBORDINATORS = new Set('if when once before after unless until till while since although though because whenever wherever as'.split(' '));
  /** Conjunctions, which a relative clause before its verb never holds. */
  const CONJUNCTIONS = new Set(['and', 'but', 'or', 'nor', 'so', 'yet', ...SUBORDINATORS]);
  const LEADS = new Set('and but or nor so yet then now also still just even only soon that whether'.split(' '));
  const PARTICLES = new Set('in on over through behind along around across off up down out back away'.split(' '));
  /**
   * Two prepositions that "and" or "or" join into one, of those that can be a particle, and of those that can be none where
   * the first ends a relative clause; elsewhere one that can be no particle is joined to any.
   */
  const JOINED = new Set(['in out', 'in around', 'on off', 'over over', 'through around']);
  const TIME = new Set('time times moment minute instant day night week month year hour'.split(' '));
  const NUMBERS = new Set(
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion'.split(' '),
  );
  const NUMBER = {test: (word: string): boolean => /^\d+$/u.test(word) || word.split('-').every((part) => NUMBERS.has(part))};
  const low = (word: string | undefined): string => (word ?? '').toLowerCase().replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
  const pause = (word: string | undefined): boolean => word === undefined || /[\p{P}\p{S}]$/u.test(word);
  /** The first word of the clause `words[at]` is in (after a comma, a semicolon, a colon or a dash), past the words in `skip`. */
  const clauseOf = (words: readonly string[], at: number, skip: ReadonlySet<string>): number => {
    let start = at;
    while (start > 0 && !/[,;:–—-]$/u.test(words[start - 1]!)) start--;
    while (start < at && skip.has(low(words[start]))) start++;
    return start;
  };
  /** Whether `words[at]` reads as a verb: after a pronoun or an auxiliary of a verb, or a form in -s or -ed (or an irregular one) not after a determiner. */
  const verb = (words: readonly string[], at: number): boolean => {
    const [word, prior] = [low(words[at]), low(words[at - 1])];
    if (pause(words[at]) || CLOSED.has(word) || NUMBER.test(word)) return false;
    if (at > 0 && !pause(words[at - 1])) {
      if (PERSONAL.has(prior) || BEFORE_A_VERB.has(prior)) return true;
      if ((DETERMINERS.has(prior) && prior !== 'that') || LEANS.has(prior) || NUMBER.test(prior)) return false;
    }
    return IRREGULAR.has(word) || /(?<![su'])s$|ed$/u.test(word);
  };
  /** Whether `words[at]` may be a word of a noun or of the adjectives before it. */
  const noun = (word: string | undefined): boolean => !pause(word) && (LEANS.has(low(word)) || NUMBER.test(low(word)) || !CLOSED.has(low(word)));
  /** Whether `words[from]` starts a relative clause whose verb, or its particle, `words[to]` is, with no conjunction before it. */
  const relative = (words: readonly string[], from: number, to: number): boolean =>
    from < to && RELATIVE.has(low(words[from])) && words.slice(from + 1, to).every((word) => !CONJUNCTIONS.has(low(word)));
  /**
   * Whether the subject of the clause `words[at]` is in waits for its verb there, which ends a relative clause about it: a
   * free relative, or an indefinite pronoun or a noun a relative clause follows ("the tool results / the server sends", "the
   * name of the tool / the host gives", "none of the tools / the host gives").
   */
  const waits = (words: readonly string[], at: number): boolean => {
    const start = clauseOf(words, at, new Set([...LEADS, ...SUBORDINATORS]));
    const first = low(words[start]);
    if (FREE_RELATIVES.has(first)) return start < at;
    if (INDEFINITES.has(first)) {
      let end = start + 1;
      while (end < at && low(words[end]) === 'else') end++;
      return relative(words, end, at);
    }
    let end = QUANTITIES.has(first) && low(words[start + 1]) === 'of' ? start + 2 : start;
    for (;;) {
      while (end < at && DETERMINERS.has(low(words[end]))) end++;
      const head = end;
      while (end < at && noun(words[end]) && (!verb(words, end) || RELATIVE.has(low(words[end + 1])))) end++;
      if (end === head || end >= at) return false;
      // A phrase of time is none, and a noun needs no determiner to be one, but words that end on one that is no noun make
      // none: not "A minute later", "Later", "Say", "Much later".
      const last = low(words[end - 1]);
      if (TIME.has(last) || TIME_ADVERBS.has(last) || (head === start && noNoun(words[end - 1]))) return false;
      if (!['of', 'and', 'or'].includes(low(words[end]))) return relative(words, end, at);
      end++;
    }
  };
  /** Words that end the words a clause opens with that no other list names ("Worst case", "Last Friday", "Out of nowhere"). */
  const OPENER_ENDS = new Set(
    `somehow overnight sometime likewise thereafter altogether beforehand midway upfront ahead upstream downstream together online offline nowhere
    case line twist fact tip short monday tuesday wednesday thursday friday saturday sunday january february march april june july august
    september october november december spring summer autumn fall winter quarter sprint release weekend morning evening afternoon`.split(/\s+/u),
  );
  /** Nouns a number or a capital names as words a clause opens with ("Step one", "Plan B"). */
  const NUMBERED_OPENERS = new Set('step rule day phase stage part lesson tip round plan option'.split(' '));
  /**
   * Whether the clause whose verb `words[at]` is opens with words a clause opens with that end on one of OPENER_ENDS, and
   * its subject, a personal pronoun or a noun phrase, runs from there to the verb ("Worst case the server decides").
   */
  const opensWithOpener = (words: readonly string[], at: number): boolean => {
    let start = clauseOf(words, at, new Set([...LEADS, ...SUBORDINATORS]));
    if (low(words[start]) === 'out' && low(words[start + 1]) === 'of') start += 2;
    let end = start;
    while (end < at && noun(words[end])) end++;
    if (end === start) return false;
    const named = end - start > 1 && NUMBERED_OPENERS.has(low(words[end - 2])) && (NUMBER.test(low(words[end - 1])) || /^\p{Lu}$/u.test(words[end - 1]!));
    if (!OPENER_ENDS.has(low(words[end - 1])) && !named) return false;
    if (PERSONAL.has(low(words[end]))) return end + 1 === at;
    while (end < at && DETERMINERS.has(low(words[end]))) end++;
    while (end < at && noun(words[end]) && !verb(words, end)) end++;
    return end === at;
  };
  /** Whether `words[at]`, a preposition, is a particle that ends a clause a conjunction opens, the verb's before it. */
  const closesClause = (words: readonly string[], at: number): boolean => {
    if (!PARTICLES.has(low(words[at]))) return false;
    const start = clauseOf(words, at, LEADS);
    const time = TIME.has(low(words[start + 1])) || (noun(words[start + 1]) && TIME.has(low(words[start + 2])));
    const opens = SUBORDINATORS.has(low(words[start])) || (DETERMINERS.has(low(words[start])) && time) || (low(words[start]) === 'by' && low(words[start + 1]) === 'the' && TIME.has(low(words[start + 2])));
    const before = low(words[at - 1]);
    const ends = !pause(words[at - 1]) && (AUXILIARIES.has(before) || (PARTICLES.has(before) && !PREPOSITIONS.has(before)) || verb(words, at - 1));
    return opens && ends && !waits(words, at - 1);
  };
  /** Whether `words[at]` is the subject of the auxiliary after it. */
  const subject = (words: readonly string[], at: number): boolean => {
    const [word, auxiliary, prior] = [low(words[at]), low(words[at + 1]), words[at - 1]];
    if (!SUBJECTS.has(word) || !AUXILIARIES.has(auxiliary) || DISAGREES.get(word)?.has(auxiliary)) return false;
    if (pause(prior)) return true;
    if (PREPOSITIONS.has(low(prior))) return closesClause(words, at - 1);
    if (!['it', 'you', 'there'].includes(word)) return true;
    if (CLAUSE_VERBS.has(low(prior)) && !(word === 'you' && /^show/u.test(low(prior)))) return true;
    if (!verb(words, at - 1) || !waits(words, at - 1)) return true;
    return opensWithOpener(words, at - 1);
  };
  /** Where `words[at]`, a preposition right after a verb, ends a relative clause: the index of the noun it is about, or -1. */
  const relativeHead = (words: readonly string[], at: number): number => {
    let k = at - 2;
    if (PERSONAL.has(low(words[k]))) k--;
    else {
      while (k >= 0 && noun(words[k]) && !DETERMINERS.has(low(words[k]))) k--;
      if (k < 0 || !DETERMINERS.has(low(words[k]))) return -1;
      k--;
    }
    return k >= 0 && !pause(words[k]) && !CLOSED.has(low(words[k])) && !NUMBER.test(low(words[k])) && !verb(words, k) ? k : -1;
  };
  /** Whether the noun `words[head]`, with the words and the determiner before it, opens the clause `words[at]` is in. */
  const opensClause = (words: readonly string[], head: number, at: number): boolean => {
    let k = head;
    while (k > 0 && noun(words[k - 1]) && !DETERMINERS.has(low(words[k - 1]))) k--;
    if (k > 0 && DETERMINERS.has(low(words[k - 1]))) k--;
    return k <= clauseOf(words, at, LEADS);
  };
  const OBJECTS = new Set('it you them him her us me itself themselves yourself'.split(' '));
  const BETWEEN = new Set('not never still also only just even already always often'.split(' '));
  /**
   * Whether a clause starts within a few words from `words[from]`, before any punctuation: a subject, then its verb with an
   * object after it, or an auxiliary and a verb ("and at the end / it merges all the lists"), not a clause about the noun
   * before it ("the regions it serves every day").
   */
  /** Whether the clause that goes on from `words[from]` ends on a preposition with no object, or only a time, after it. */
  const endsOnPreposition = (words: readonly string[], from: number): boolean => {
    let end = from;
    while (end + 1 < words.length && !pause(words[end]) && !CONJUNCTIONS.has(low(words[end + 1]))) end++;
    const time = end - 2 >= from && DETERMINERS.has(low(words[end - 1])) && TIME.has(low(words[end]));
    return PREPOSITIONS.has(low(words[time ? end - 2 : end]));
  };
  const clauseAfter = (words: readonly string[], from: number): boolean => {
    const closed = (word: string | undefined): boolean => CLOSED.has(low(word)) || NUMBER.test(low(word));
    for (let k = from; k < Math.min(words.length, from + 6); k++) {
      if (k > from && pause(words[k - 1])) return false;
      const text = low(words[k]);
      if (CONJUNCTIONS.has(text) || ['which', 'who', 'whom', 'whose', 'where'].includes(text)) return false;
      const subjectEnd = SUBJECTS.has(text) ? k + 1 : INDEFINITES.has(text) ? (low(words[k + 1]) === 'else' ? k + 2 : k + 1) : DETERMINERS.has(text) ? k + 2 : -1;
      if (subjectEnd < 0) continue;
      let v = subjectEnd;
      while (words[v] !== undefined && !pause(words[v - 1]) && BETWEEN.has(low(words[v]))) v++;
      if (words[v] === undefined || pause(words[v - 1])) continue;
      const auxiliary = AUXILIARIES.has(low(words[v]));
      const form = v > subjectEnd && !closed(words[v]) && /(?<![su'])s$|ed$/u.test(low(words[v]));
      if (!auxiliary && !verb(words, v) && !form) continue;
      let w = v + 1;
      while (words[w] !== undefined && !pause(words[w - 1]) && (AUXILIARIES.has(low(words[w])) || BETWEEN.has(low(words[w])))) w++;
      if (words[w] === undefined || pause(words[w - 1])) continue;
      const next = low(words[w]);
      const time = DETERMINERS.has(next) && TIME.has(low(words[w + 1]));
      if ((DETERMINERS.has(next) && !time) || OBJECTS.has(next)) {
        if (endsOnPreposition(words, w)) continue;
        return true;
      }
      if ((!auxiliary && w === v + 1) || closed(words[w])) continue;
      // A pronoun right after a noun with an auxiliary after it may be the subject of a clause about that noun.
      if (!PERSONAL.has(text) || k === 0 || !noun(words[k - 1]) || closed(words[k - 1])) {
        if (endsOnPreposition(words, w)) continue;
        return true;
      }
      const after = low(words[w + 1]);
      if (!pause(words[w]) && ((DETERMINERS.has(after) && !TIME.has(low(words[w + 2]))) || OBJECTS.has(after)) && !endsOnPreposition(words, w)) return true;
    }
    return false;
  };
  /**
   * Whether "as", "so" or "yet" at `words[at]` and a word of quantity after it start an amount of what follows, a
   * preposition's object: "as many as five servers", "as many servers as", "so many tools", "yet another password".
   */
  const amount = (words: readonly string[], at: number): boolean => {
    const word = (k: number): string => low(words[at + k]);
    const noun = (k: number): boolean => words[at + k] !== undefined && !CLOSED.has(word(k)) && !NUMBER.test(word(k)) && !TIME.has(word(k));
    if (pause(words[at + 1])) return false;
    if (word(0) === 'as' && ['many', 'much', 'few', 'little'].includes(word(1))) {
      if (word(2) === 'as') {
        let k = 3;
        while (words[at + k] !== undefined && (NUMBER.test(word(k)) || DETERMINERS.has(word(k)))) k++;
        // A count of times, or "many" or "few" of a unit of time "a week" or "per day", says how often.
        const unit = (n: number): boolean => /^(seconds|minutes?|hours?|days?|nights?|weeks?|months?|year|mornings?|evenings?|weekends?)$/u.test(word(n));
        const often = word(k) === 'times' || (['many', 'few'].includes(word(1)) && unit(k) && ['a', 'an', 'per', 'every', 'each'].includes(word(k + 1)) && unit(k + 2));
        return k > 3 && !often;
      }
      return noun(2) && (word(3) === 'as' || (noun(3) && word(4) === 'as'));
    }
    if (word(0) === 'so') return ['many', 'much', 'few', 'little'].includes(word(1)) && noun(2);
    return word(0) === 'yet' && ['another', 'more'].includes(word(1)) && noun(2);
  };
  /**
   * Whether `words[at]`, a preposition, has no object after it, so that it is its verb's particle: another preposition
   * follows it, unless the two make one or its object can be that one's phrase, or a conjunction does, unless it joins it
   * to another preposition into one, an amount of what follows comes after it, or it makes a comparison or says how much
   * with the word after it where it is no verb's particle.
   */
  const particle = (words: readonly string[], at: number): boolean => {
    const [word, next, then] = [low(words[at]), low(words[at + 1]), low(words[at + 2])];
    if (!PREPOSITIONS.has(word) || words[at + 1] === undefined) return false;
    if (PREPOSITIONS.has(next)) {
      return !'of about around over under near at'.split(' ').includes(next) && !'of from until till since except'.split(' ').includes(word) && !['along with', 'in between', 'across from', 'about to'].includes(`${word} ${next}`);
    }
    if (!'and but or nor so yet as because while unless though although'.split(' ').includes(next)) return subject(words, at + 1);
    // Joined to another preposition: one that can be no particle, unless it ends a relative clause and what follows shows
    // it ("from then on", the same preposition again, a clause after the second one's phrase), and the pairs of JOINED,
    // but not before what "from" opens as an adverb ("from then on").
    if (['and', 'or'].includes(next) && (PREPOSITIONS.has(then) || PARTICLES.has(then))) {
      const adverb = then === 'from' && [2, 3].some((n) => ['now on', 'then on', 'there on', 'here on', 'that point on', 'time to time', 'day one'].includes(words.slice(at + 3, at + 3 + n).map(low).join(' ')));
      if (JOINED.has(`${word} ${then}`)) return false;
      if (PARTICLES.has(word)) return true;
      const head = relativeHead(words, at);
      if (head < 0) return false;
      return adverb || then === word || (!opensClause(words, head, at) && clauseAfter(words, at + 3));
    }
    if (!'much many few little long more less far another'.split(' ').includes(then) || !['as', 'so', 'yet'].includes(next)) return true;
    // "Behind" takes an amount as a measure ("falls behind / as much as two seconds").
    if (word !== 'behind' && amount(words, at + 1)) return false;
    // A verb's particle stays one before "as long as" or "so much": "holds on / as long as", "falls behind / so much".
    if (next === 'as' && low(words[at + 3]) !== 'as') return true;
    return PARTICLES.has(word) && verb(words, at - 1);
  };

  it('decides by each word of the lists of the fifth repair and each condition of its rules', () => {
    // Without any one of them the track would cut these as it did before the repair: the pair torn from the object it
    // shares ("counts for / and against the changes"), the preposition a relative clause leaves torn from its verb ("talks /
    // to and by the time"), a particle from its verb ("will log / in as many as"), "you" from the verb that gives it
    // something ("Plan B the vendor sold / you will cost").
    const pairKept = (sentence: string, pair: string): void => {
      const cut = lines(sentence);
      expect(cut.some((line) => line.startsWith(`${pair} `)), cut.join(' / ')).toBe(true);
    };
    const keptBefore = (sentence: string, preposition: string): void => {
      const cut = lines(sentence);
      expect(cut.some((line) => line.startsWith(`${preposition} `)), cut.join(' / ')).toBe(false);
    };
    // Each word of WHEN_NOUNS, TIME_MODIFIERS and DEGREE_ENDS, and a number, "all" and a mark after a phrase of how much.
    for (const phrase of [
      'every morning', 'every evening', 'every afternoon', 'every weekend', 'every second', 'most moments', 'most hours', 'most days', 'most nights',
      'most weeks', 'most months', 'most years', 'most seconds', 'most minutes', 'most mornings', 'most evenings', 'most afternoons', 'most weekends',
      'every few minutes', 'every single day', 'every other week', 'the whole time', 'the whole three days', 'every two hours', 'all the time', 'all day',
      'the most', 'the least', 'a lot', 'a bit', 'a little', 'a while', 'the most, then it stops',
    ]) {
      pairKept(`It sorts the votes it counts for and against the changes we merge ${phrase}.`, 'for and against');
    }
    pairKept('It sorts the votes it counts for and against the changes we merge the most', 'for and against');
    pairKept('It sorts the votes it counts for and against the changes we can merge every morning.', 'for and against');
    // A clause of time, one that "that" opens, one whose subject is a noun alone before an auxiliary or one a determiner
    // opens, and the subject of a clause a conjunction opens.
    for (const clause of ['each time it runs a job', 'that can reach the cache', 'users can see', 'the team has made']) {
      pairKept(`It sorts the votes it counts for and against the changes ${clause}.`, 'for and against');
    }
    pairKept('When the vote it counts for and against the change fills the cache, the job fails.', 'for and against');
    // Each pair of SHARED_PAIRS before a clause that names its object.
    for (const pair of ['to and from', 'from and to', 'with and without', 'inside and outside', 'into and out of', 'within and across', 'to and between', 'into and through']) {
      pairKept(`It copies the data it gets ${pair} the machines we call the workers.`, pair);
    }
    // But the preposition a relative clause leaves stays at its end where a clause of time comes right after the second
    // one, a noun alone before an auxiliary is the subject of a clause with an object, "that" follows no noun, or a free
    // relative is the second one's object.
    keptBefore('The host checks every server it talks to and by the time it ends it has merged all the lists.', 'to');
    keptBefore('The host checks every server it talks to and at the end of the day it merges all the lists.', 'to');
    keptBefore('Pick the server the agent talks to and at the end users can merge all the lists.', 'to');
    keptBefore('Find the team you report to and without them that list misses every update.', 'to');
    keptBefore('The host checks every server it reads from or to whoever is on call it merges all the lists.', 'from');
    // Each verb of WHEN_PREPOSITIONS keeps its particle before a count of how often, in each form of it that reads as a
    // verb, and the prepositions that are never one there keep the count.
    const particles: Array<[string, string]> = [
      ['on', 'log logs logged turn turns turned switch switches switched come comes came go goes went kick kicks kicked sign signs signed power powers powered'],
      ['over', 'fall falls fell fail fails failed roll rolls rolled tip tips tipped blow blows blew turn turns turned hand hands handed take takes took flip flips flipped switch switches switched cut cuts'],
      ['in', 'log logs logged sign signs signed check checks checked kick kicks kicked come comes came plug plugs plugged opt opts opted drop drops dropped cut cuts phase phases phased give gives gave break breaks broke fill fills filled join joins joined step steps stepped move moves moved settle settles settled lock locks locked tune tunes tuned dial dials dialed zoom zooms zoomed turn turns turned hand hands handed set sets ease eases eased'],
    ];
    const past = ['came', 'went', 'fell', 'blew', 'took', 'gave', 'broke'];
    for (const [preposition, verbs] of particles) {
      for (const verb of verbs.split(' ')) {
        const sentence = past.includes(verb)
          ? `Every user on the team says it ${verb} ${preposition} as many as three nights a week from the same old laptop.`
          : /(s|ed)$/u.test(verb)
            ? `Every user on the team ${verb} ${preposition} as many as three nights a week from the same old laptop.`
            : `Every user on the team will ${verb} ${preposition} as many as three nights a week from the same old laptop.`;
        const cut = lines(sentence);
        expect(cut.some((line, i) => line.endsWith(` ${verb}`) && (cut[i + 1]?.startsWith(`${preposition} `) ?? false)), cut.join(' / ')).toBe(false);
      }
    }
    for (const preposition of ['across', 'through', 'around', 'along']) {
      const cut = lines(`The job runs ${preposition} as many as three nights a week.`);
      expect(cut.some((line) => line.startsWith(`${preposition} as many`)), cut.join(' / ')).toBe(true);
    }
    // Each word of GIVES, SHOWS and PROMISES keeps "you" after a numbered name, each of YOU_ONLY leaves it the subject of
    // the clause, and "it" stays the subject after a verb that promises.
    const gives = `give gives gave given sell sells sold hand hands handed send sends sent offer offers offered quote quotes quoted owe owes owed lend lends
      lent pay pays paid grant grants granted charge charges charged bring brings brought buy buys bought cost costs assign assigns assigned award awards
      awarded issue issues issued tell tells told show shows showed shown promise promises promised guarantee guarantees guaranteed`;
    const irregular = ['gave', 'given', 'sold', 'sent', 'lent', 'paid', 'brought', 'bought', 'told', 'shown'];
    for (const verb of gives.split(/\s+/u)) {
      const subject = /(s|ed)$/u.test(verb) || irregular.includes(verb) ? 'the vendor' : 'they';
      const cut = lines(`Plan B ${subject} ${verb} you will cost twice as much next year.`);
      expect(cut.some((line) => line.endsWith(` ${verb} you`)), cut.join(' / ')).toBe(true);
    }
    for (const auxiliary of ['are', 'were', 'have', 'do', "aren't", "weren't", "haven't", "don't"]) {
      const cut = lines(`Worst case the credit finance promised you ${auxiliary} wrong about the refund for the outage.`);
      expect(cut.some((line) => line.startsWith(`you ${auxiliary} `)), cut.join(' / ')).toBe(true);
    }
    expect(lines('Phase two the team promised it would ship before the deadline.')).toEqual(['Phase two the team promised', 'it would ship before the deadline.']);
    expect(lines('Phase two they promised you might slip past the deadline.')).toEqual(['Phase two they promised you', 'might slip past the deadline.']);
  });

  it.each(storyboards().filter(([, storyboard]) => storyboard.scenes.every((scene) => scene.narration.en !== undefined)))(
    'reads %s in English line by line as it was written, every line ending where a phrase does',
    (_name, storyboard) => {
      const timing = estimateTiming(storyboard, 'en', 0.9);
      const cues = buildCues(timing);
      expect(cues.map((cue) => cue.text).join(' ')).toBe(storyboard.scenes.map((scene) => parseNarration(scene.narration.en!).text).join(' '));
      // The words of the sentence so far, with the next line's.
      let sentence: string[] = [];
      cues.forEach((cue, index) => {
        const words = cue.text.split(' ');
        sentence.push(...words);
        const last = words[words.length - 1]!;
        if (/[.?!]$/u.test(last)) {
          sentence = [];
          return;
        }
        const following = cues[index + 1]?.text.split(' ')[0]!.toLowerCase();
        const what = `"${cue.text}" / "${cues[index + 1]?.text}"`;
        // Not one word alone from a sentence that goes on.
        expect(words.length, what).toBeGreaterThan(1);
        // A line that ends on a comma ends a clause ("If either replica had said no,").
        if (/[,;:]$/u.test(last)) return;
        const word = last.toLowerCase();
        const all = [...sentence, ...(cues[index + 1]?.text.split(' ') ?? [])];
        const at = sentence.length - 1;
        expect(OPENERS.has(word) && !particle(all, at), what).toBe(false);
        expect(BEFORE_OF.has(word) && following === 'of', what).toBe(false);
        expect(following !== undefined && subject(all, at), what).toBe(false);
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

/**
 * What the cutter still does less well than a person would: each sentence as it is cut now, with the lines that would
 * read better and why the rules do not reach them. A change to the cutter that moves one of them fails here; read the new
 * lines, and move the sentence to the tests above when they read better. An episode is where the channel narrates the
 * sentence; cut here at a word every 0.3 s, each reads as the corpus of the 36 narrations cuts it (the voiced take of
 * episodes 1 to 6, the estimate at the English voice's pace for the others). The rest come from the reviews of the
 * cutter: the generated probes of the fix6 review, the probes of the fix7 review and those of the fix7 repairs. A branch
 * of those repairs named below stands for its last commit: fix7-captions for 128a2fb, fix7-captions-r2 for 12710c6,
 * fix7-captions-r3 for 2a1e332 and fix7-captions-r4 for d76402a.
 */
describe('the caption track: known limits', () => {
  const limits: Array<[what: string, sentence: string, now: string[], language?: Language]> = [
    // 42 characters leave no better cut: "and the model / can't reliably tell data from instructions." (43), "and every app
    // that speaks MCP, called a host," (45), "and an id, a string or integer, never null." (43), "when the host launches
    // your server locally," (43), "the server may send progress notifications," (44; the reviewer's hand-made track
    // for episode 5 reads "While a slow tool runs, / the server may send / progress notifications,").
    ['a modal and its adverb cut from their verb (episode 17)', "The host adds that result to the model's context, beside your request, and the model can't reliably tell data from instructions.", ['The host adds that result', "to the model's context,", 'beside your request,', "and the model can't reliably", 'tell data from instructions.']],
    ['an apposition cut from its noun (episode 2)', 'Wrap GitHub once as an MCP server, and every app that speaks MCP, called a host, can use it.', ['Wrap GitHub once as an MCP server,', 'and every app that speaks MCP,', 'called a host, can use it.']],
    ['"an id" cut from what it is (episode 5)', 'MCP speaks JSON-RPC two point oh: each request has a method, like tools call, and an id, a string or integer, never null.', ['MCP speaks JSON-RPC two point oh:', 'each request has a method,', 'like tools call, and an id,', 'a string or integer, never null.']],
    ['a subject left at the end of a line after a comma (episode 5)', 'While a slow tool runs, the server may send progress notifications, with a method but no id.', ['While a slow tool runs, the server', 'may send progress notifications,', 'with a method but no id.']],
    ['a verb cut from its object at 42 characters (episode 8)', "Last, pick a transport: standard IO when the host launches your server locally, Streamable HTTP when it's remote.", ['Last, pick a transport:', 'standard IO when the host launches', 'your server locally,', "Streamable HTTP when it's remote."]],
    // A verb cut from its object or from the clause it takes where a cut before the verb would read better ("Your LLM
    // asks / to book a flight", "so the model / fixes the date", "so one stray print there / gives the host a line",
    // "Server discover / lists its versions"): a cut before a word that starts a phrase costs the same after a verb as
    // anywhere, and a cut before a verb as much as one between any two words, since a verb in its base form looks like a
    // noun. A higher cost for a cut between a verb in -s or -ed and a determiner moved other lines for the worse
    // ("On every model call, / your host sends each tool's name, / description and schema.").
    ['a verb cut from its first object (episode 6)', 'Each MCP client sends its own server a tools list request, and back come definitions: a name, an input schema, and usually a description.', ['Each MCP client sends', 'its own server a tools list request,', 'and back come definitions:', 'a name, an input schema,', 'and usually a description.']],
    ['a verb cut from its object (episode 9)', 'Your LLM asks to book a flight for yesterday.', ['Your LLM asks to book', 'a flight for yesterday.']],
    ['a verb cut from its object (episode 9, again)', 'The host hands the model its text block, which says why, so the model fixes the date and tries again.', ['The host hands the model its text block,', 'which says why, so the model fixes', 'the date and tries again.']],
    ['a verb cut from its objects (episode 11)', "But standard out is for MCP messages only, so one stray print there gives the host a line it can't parse.", ['But standard out is for MCP messages only,', 'so one stray print there gives', "the host a line it can't parse."]],
    ['a verb cut from its object (episode 11, again)', 'With standard IO, the host launches the server as a subprocess, writes each message as one line to standard in, and reads replies from standard out.', ['With standard IO, the host launches', 'the server as a subprocess,', 'writes each message', 'as one line to standard in,', 'and reads replies from standard out.']],
    ['a verb cut from its object (episode 11, a third time)', 'A standard IO server usually serves just the host that launched it; an HTTP server, many at once.', ['A standard IO server usually serves', 'just the host that launched it;', 'an HTTP server, many at once.']],
    ['a verb cut from its object, which reads as a noun phrase first (episode 12)', 'Server discover lists its versions and capabilities, so the client picks a version.', ['Server discover lists', 'its versions and capabilities,', 'so the client picks a version.']],
    ['a verb cut from where it puts its object (episode 15)', "It only sees what your app puts in its context: each tool's name, description and input schema.", ['It only sees what your app puts', "in its context: each tool's name,", 'description and input schema.']],
    ['a verb cut from its object, and a subject from its auxiliary (episode 17)', 'Tool names and descriptions reach the model too, so a hostile server can hide instructions there.', ['Tool names and descriptions reach', 'the model too, so a hostile server', 'can hide instructions there.']],
    ['the subject of a clause cut from its verb (episode 18)', 'Those same traces are what a tool call eval grades, and the MCP spec says clients should log tool usage for audit.', ['Those same traces', 'are what a tool call eval grades,', 'and the MCP spec says clients', 'should log tool usage for audit.']],
    ['the subject of an indirect question cut from its verb (episode 22)', 'Precision asks how many of its calls were needed: three of three.', ['Precision asks how many of its calls', 'were needed: three of three.']],
    ['an object cut from the clause about it (episode 24)', 'They show which two tools the model confuses, and what the prompts asked for: one order by ID.', ['They show which two tools', 'the model confuses,', 'and what the prompts asked for:', 'one order by ID.']],
    // Every comma ends a clause, also one in a list, before a contrast or after a lead-in: better "and that server offers
    // / tools, resources and prompts.", "and make your schema clear: / user ID, not user, / and the date format spelled
    // out.", "from the environment, / but over HTTP, MCP has optional OAuth.", "They're user-controlled: / you pick one,
    // say, with a slash command.", "If it only says gets data, / and you ask what to wear, / the model may guess.".
    ['a list cut at one of its commas (episode 3)', 'It talks to exactly one server, and that server offers tools, resources and prompts.', ['It talks to exactly one server,', 'and that server offers tools,', 'resources and prompts.']],
    ['a contrast cut at its comma (episode 21)', 'Check both levels, and make your schema clear: user ID, not user, and the date format spelled out.', ['Check both levels,', 'and make your schema clear: user ID,', 'not user, and the date format spelled out.']],
    ['a lead-in cut from its clause (episode 13)', 'A standard IO server just reads keys from the environment, but over HTTP, MCP has optional OAuth.', ['A standard IO server just reads keys', 'from the environment, but over HTTP,', 'MCP has optional OAuth.']],
    ['a clause pulled onto the line of the colon before it (episode 10)', "They're user-controlled: you pick one, say, with a slash command.", ["They're user-controlled: you pick one,", 'say, with a slash command.']],
    ['a clause that fits a line cut in two (episode 7)', 'If it only says gets data, and you ask what to wear, the model may guess.', ['If it only says gets data, and you ask', 'what to wear, the model may guess.']],
    // "And" joins words the way it joins clauses for the cutter: better "One idea gives you / both scale and high
    // availability,", "and the server checks / the version and client capabilities in it,", "a description that says /
    // when to use it and when not,".
    ['a pair cut at its "and" (episode 1)', 'One idea gives you both scale and high availability, and that is why a load balancer sits in front of almost every large system.', ['One idea gives you both scale', 'and high availability,', 'and that is why a load balancer sits', 'in front of almost every large system.']],
    ['a pair of clauses cut at its "and" (episode 15)', 'So give each tool a clear name, a description that says when to use it and when not, and unambiguous parameters, like order ID, not order.', ['So give each tool a clear name,', 'a description that says when to use it', 'and when not, and unambiguous parameters,', 'like order ID, not order.']],
    ['an object cut at its "and" (episode 12)', 'Each request carries a meta field, and the server checks the version and client capabilities in it, then answers, so servers can be stateless.', ['Each request carries a meta field,', 'and the server checks the version', 'and client capabilities in it,', 'then answers, so servers can be stateless.']],
    // A phrase cut from the phrase it belongs to: better "OpenAI's guide suggests / under twenty tools at a time, / as a
    // soft target.", "and show sensitive calls in full / and ask you first.", "Start small: twenty to fifty tasks /
    // drawn from real failures." ("drawn" is in no verb form the cutter knows); "and each model call / and tool call in
    // it is a span." would split the subject ("and each model call and tool call in it is a span." is 50 characters), so
    // the predicate stands alone.
    ['"at a time" cut from what it qualifies (episode 16)', "OpenAI's guide suggests under twenty tools at a time, as a soft target.", ["OpenAI's guide suggests under twenty tools", 'at a time, as a soft target.']],
    ['"in full" cut from its verb (episode 17)', 'Defend in the host: validate tool results, give each server least privilege, and show sensitive calls in full and ask you first.', ['Defend in the host: validate tool results,', 'give each server least privilege,', 'and show sensitive calls', 'in full and ask you first.']],
    ['a participle cut from its phrase (episode 19)', 'Start small: twenty to fifty tasks drawn from real failures.', ['Start small: twenty to fifty tasks drawn', 'from real failures.']],
    ['a predicate alone on a short line (episode 18)', 'A trace covers one request, and each model call and tool call in it is a span.', ['A trace covers one request,', 'and each model call and tool call in it', 'is a span.']],
    ['a relative clause cut from its "whatever" (a fixture)', 'Whatever has been synced to disk survives a crash.', ['Whatever has been synced', 'to disk survives a crash.']],
    // A line may still run on past a colon into the next clause where the line more it takes would cost more: better
    // "The answer surprised us: / the slow part was the cache / and not the model.".
    ['a line run on past a colon (a probe)', 'The answer surprised us: the slow part was the cache and not the model.', ['The answer surprised us: the slow part', 'was the cache and not the model.']],
    // From the fix6 review's open findings 3, 4 and 6 (low), and what remains of finding 2, in shapes that no narration
    // of the channel has:
    // - a numbered name after an article and an adjective is read as a count, as in "the slow follower two more seconds":
    //   better "The crashed replica three / never acknowledged";
    // - "token" is not among the nouns a number names, a capital "A" is taken for the article, and a number leans on
    //   "and", "to", "in" or "or" before another even where it ends a name: better "Worker A gets token thirty three /
    //   and two seconds later";
    // - a clause of time whose verb is no auxiliary, two modifiers before a noun of time, and a preposition left at the
    //   end of a relative clause before "often" are cut inside: better "The last time the cache restarted / it took",
    //   "Every single time the agent calls the tool / it has to wait", "The whole time the leader was down / it kept",
    //   "to choose from / often picks", "The very first time the client signs in / it has to approve";
    // - a preposition left at the end of a relative clause before "too" is still read as one with an object: better
    //   "Each replica the leader writes to too / needs its own token";
    // - in Hindi and Telugu, a converb (-कर, -ి) is cut from its object after a postposition: better "Host उसे
    //   conversation में जोड़कर / LLM को फिर से call करता है।".
    ['a numbered name read as a count after an adjective (finding 3)', 'The crashed replica three never acknowledged the last entry it was sent.', ['The crashed replica', 'three never acknowledged', 'the last entry it was sent.']],
    ['a numbered name cut before a range word (finding 4)', 'Worker A gets token thirty three and two seconds later its runtime freezes.', ['Worker A gets token', 'thirty three and two seconds later', 'its runtime freezes.']],
    ['a clause of time whose verb is no auxiliary (finding 6)', 'The last time the cache restarted it took ten minutes to warm up again.', ['The last time the cache restarted it', 'took ten minutes to warm up again.']],
    ['a clause of time with two modifiers before its noun (finding 6)', 'Every single time the agent calls the tool it has to wait a full second.', ['Every single time the agent calls', 'the tool it has to wait a full second.']],
    ['a clause of time cut before its verb (finding 6)', 'The whole time the leader was down it kept the old lease in memory.', ['The whole time the leader', 'was down it kept the old lease in memory.']],
    ['a clause of time with "very first" (finding 6)', 'The very first time the client signs in it has to approve the scopes.', ['The very first time the client signs in it', 'has to approve the scopes.']],
    ['a stranded preposition before "often" (finding 6)', 'An agent with so many tools to choose from often picks the wrong one.', ['An agent with so many tools to choose', 'from often picks the wrong one.']],
    ['a stranded preposition before "too" (finding 2)', 'Each replica the leader writes to too needs its own token before it can answer.', ['Each replica the leader writes', 'to too needs its own token', 'before it can answer.']],
    ['a Hindi converb cut from its object (finding 6, episode 4)', 'Host उसे conversation में जोड़कर LLM को फिर से call करता है।', ['Host उसे conversation में', 'जोड़कर LLM को फिर से call करता है।'], 'hi'],
    ['a Telugu converb cut from its object (finding 6, episode 4)', 'Host దాన్ని conversation లో కలిపి LLM ని మళ్లీ call చేస్తుంది.', ['Host దాన్ని conversation లో', 'కలిపి LLM ని మళ్లీ call చేస్తుంది.'], 'te'],
    // From the fix7 review's problem 5 (low) and the probes of its repair, in shapes that no narration of the channel
    // has:
    // - a pronoun leans on an auxiliary after it as its subject, but on no other verb unless it comes right after a noun
    //   ("the headroom you kept"): better "The agent works with so many tools / that it keeps picking the wrong one /
    //   for the task.";
    // - a preposition left at the end of a relative clause after a verb's particle is read as one with an object before
    //   "again", as before "too" above: better "The worker the scheduler signs up for again / has to send its token
    //   first.";
    // - "so" that stands for "so that", with no comma before it, is read as saying how much of what a verb's particle has
    //   for its object, as in "spreads / through so many servers" ("behind" excepted, which takes an amount as a
    //   measure): better "The old leader holds on / so many requests pile up / behind it in the queue.";
    // - two prepositions joined by "or" are read as having one object, as in "to or from the proxy", also where they end
    //   a relative clause: better "Every server the agent talks to or through / gets a copy of the request.";
    // - "away from" is two words to the cutter, and a cut between them costs what one before any preposition does: better
    //   "The balancer moves traffic / toward and away from each server / as load changes.";
    // - an auxiliary that ends a clause with its verb left out ("as long as it can") is read as one that opens a phrase,
    //   and a particle after its verb's object as a preposition with an object: better "The leader keeps the lease on /
    //   as long as it can / before a follower takes over.".
    ['a pronoun cut from a verb that is no auxiliary (problem 5)', 'The agent works with so many tools that it keeps picking the wrong one for the task.', ['The agent works with so many tools that it', 'keeps picking the wrong one for the task.']],
    ['a stranded preposition before "again" after a particle (problem 5)', 'The worker the scheduler signs up for again has to send its token first.', ['The worker the scheduler signs up', 'for again has to send its token first.']],
    ['"so" for "so that" read as an amount (a probe)', 'The old leader holds on so many requests pile up behind it in the queue.', ['The old leader holds', 'on so many requests pile up', 'behind it in the queue.']],
    ['joined prepositions at the end of a relative clause (a probe)', 'Every server the agent talks to or through gets a copy of the request.', ['Every server the agent talks', 'to or through gets a copy of the request.']],
    ['"away from" cut in two (a probe)', 'The balancer moves traffic toward and away from each server as load changes.', ['The balancer moves traffic toward and away', 'from each server as load changes.']],
    ['an auxiliary with its verb left out, and a particle after an object (a probe)', 'The leader keeps the lease on as long as it can before a follower takes over.', ['The leader keeps the lease on as long', 'as it can before a follower takes over.']],
    // From the fix7 review's second round (problems 1, 4 and 5) and the probes of its repair, in shapes that no narration
    // of the channel has:
    // - words a clause opens with that a determiner opens ("Every morning", "Either way", "Most days") are read as a
    //   subject that waits for its verb, also before a verb that takes a clause: better "Every morning the server decides
    //   / it will drop the call". A determiner opens such a subject as often ("the numbers the agent reported there /
    //   were wrong"), and taking a phrase of time for words a clause opens with after one tears it ("The days the agent
    //   spends / there will be logged");
    // - a subject with a relative clause after words that are no noun is not judged at all: better "Sometimes the tool the
    //   host gives it / will show up twice". Judging it past those words, as the review suggested, mends these (450 in the
    //   review's family, 18 left) but cuts "Finally the tool result the server / sends it can still trick the model.",
    //   where "...sends it" would run to 43 characters;
    // - "behind" after its verb takes an amount as a measure ("falls behind / as much as two seconds"), also where it is a
    //   place: better "The database sits / behind as many as five proxies" (the merge cut it so);
    // - where "for as long" does not fit a line, a comparison is still cut after its first "as": better "The host keeps the
    //   session open / for as long as its followers / keep answering." ("its followers keep" reads as one noun phrase);
    // - a cut before an auxiliary costs what one before any phrase does, and a pronoun leans on no verb but an auxiliary,
    //   so a comparison's clause may lose its verb to the next line: better "The server stays up / for as long as its lease
    //   is valid / and then steps down.", "The worker keeps its lease / as long as it sends a heartbeat / every second."
    //   (fix7-captions: "for as long / as its lease is valid", "as long / as it sends");
    // - a count of how often is cut before what it counts per, as any phrase an article opens: better "The old worker goes
    //   down / as many as three nights a week / when the disk fills.";
    // - two prepositions that "and" joins are a particle and a new phrase where the first can be a particle and the pair is
    //   on no list: better "The data flowed / over and under the old proxy". More pairs of particles would tear a particle
    //   from its verb where a phrase follows ("logs in / and on the next call"), as the review found for "over and under";
    // - after a verb of `CLAUSE_VERBS` a pronoun before an auxiliary starts the clause the verb takes, even where it is the
    //   verb's place or object: better "The numbers the agent found there / were all wrong";
    // - a noun of time makes a clause of time ("each time the host reconnects / it has to list"), also where the pronoun
    //   after its verb is that verb's object: better "The day the docs explained it / was confusing".
    ['words a clause opens with that a determiner opens (problem 1)', 'Every morning the server decides it will drop the call and retry it later.', ['Every morning the server decides it', 'will drop the call and retry it later.']],
    ['a subject with a relative clause after words that are no noun (problem 5)', 'Sometimes the tool the host gives it will show up twice in the context.', ['Sometimes the tool the host gives', 'it will show up twice in the context.']],
    ['"behind" as a place before an amount (problem 5)', 'The database sits behind as many as five proxies before a request reaches it.', ['The database sits behind', 'as many as five proxies', 'before a request reaches it.']],
    ['a comparison cut after its first "as" where "for as long" does not fit (problem 4)', 'The host keeps the session open for as long as its followers keep answering.', ['The host keeps the session open for as', 'long as its followers keep answering.']],
    ["a comparison's clause cut before its auxiliary (problem 4)", 'The server stays up for as long as its lease is valid and then steps down.', ['The server stays up', 'for as long as its lease', 'is valid and then steps down.']],
    ["a comparison's pronoun cut from its verb (problem 4)", 'The worker keeps its lease as long as it sends a heartbeat every second.', ['The worker keeps its lease as long as it', 'sends a heartbeat every second.']],
    ['a count of how often cut before what it counts per (a probe)', 'The old worker goes down as many as three nights a week when the disk fills.', ['The old worker goes down', 'as many as three nights', 'a week when the disk fills.']],
    ['two prepositions joined into one, the first a particle (a probe)', 'The data flowed over and under the old proxy before the model saw it.', ['The data flowed over', 'and under the old proxy', 'before the model saw it.']],
    ['a place after a verb that takes a clause, in a relative clause (a probe)', 'The numbers the agent found there were all wrong by the next morning.', ['The numbers the agent found', 'there were all wrong by the next morning.']],
    ["a verb's object after a noun of time (a probe)", 'The day the docs explained it was confusing to most of the team.', ['The day the docs explained', 'it was confusing to most of the team.']],
    // From the two reviews of the third round (problems 4 to 7, low) and the probes of the fourth, in shapes that no
    // narration of the channel has:
    // - words a clause opens with in the plural are read as a subject that waits for its verb, as a word in -s takes the
    //   place of a noun: better "Weekends the server decides / it will drop the call", "Monday mornings the server decides
    //   / it will drop the call";
    // - "above" and "below" are on no list of prepositions, so the phrase they open is cut as words of no list are: better
    //   "The host sends every request / above and below the old proxy", "In production the latency stays / at or below ten
    //   milliseconds / for most calls";
    // - of cuts that cost the same, the more even lines win: better "This is the server we connect to / and for most teams
    //   / it is the only one they need." (fix7-captions-r2: "we connect / to and for most teams");
    // - a comparison is cut after the preposition it is the object of where "for as long" does not fit a line: better "The
    //   worker keeps calling the tool / for as long as its followers / keep answering.";
    // - a preposition a relative clause leaves keeps the object after the next one where no clause with an object follows
    //   that one's phrase within a few words: a verb with none ends the sentence, a verb in its base form starts it, or the
    //   phrase is long: better "Pick the server the agent talks to / and against all odds it still answers.", "Open the page
    //   the agent links to / and on that page / look for the hidden instructions.", "The host checks every server it talks
    //   to / and at the very end of the long day / it merges the lists." (fix7-captions-r3 cut them so, but tore "It
    //   balances the load it sees within / and across the regions it can reach"), and a relative clause whose verb has an
    //   auxiliary is not read as one: better "Check the tool it was built with / and from then on keep it in the loop.";
    //   one whose verb has a particle at the end is read as one about the noun before it, as one that ends on a preposition
    //   is: better "Pick the server the agent talks to / and at the end it logs the user in." (fix7-captions-r4 cut it so,
    //   but tore "It copies the data it gets to / and from the regions / we keep the backups in"); and one whose verb is a
    //   form of "be" before a preposition is read as one that ends on it ("the zones the team is in today"): better "Pick
    //   the server the agent talks to / and at the end the team is in the office.";
    // - "at least" after "over" is the object of "over", as a limit of a count is: better "The replica falls over / at least
    //   three nights a week / when the disk is nearly full.";
    // - a subject that a clause is about is cut before that clause, where the object pronoun after its verb could start the
    //   next: better "Worst case the credit they promised you / will never show up." (fix7-captions-r3: "they promised / you
    //   will never show up").
    ['words a clause opens with in the plural (a review)', 'Weekends the server decides it will drop the call and retry it later.', ['Weekends the server decides it', 'will drop the call and retry it later.']],
    ['words a clause opens with that end in the plural (a review)', 'Monday mornings the server decides it will drop the call and retry it later.', ['Monday mornings the server decides it', 'will drop the call and retry it later.']],
    ['"above" and "below" on no list (a review)', 'The host sends every request above and below the old proxy before the model ever sees it.', ['The host sends every request above', 'and below the old proxy', 'before the model ever sees it.']],
    ['"at or below" (a review)', 'In production the latency stays at or below ten milliseconds for most calls.', ['In production the latency stays at', 'or below ten milliseconds for most calls.']],
    ['the more even of two cuts that cost the same (a review)', 'This is the server we connect to and for most teams it is the only one they need.', ['This is the server', 'we connect to and for most teams', 'it is the only one they need.']],
    ['a comparison cut after its preposition (a review)', 'The worker keeps calling the tool for as long as its followers keep answering.', ['The worker keeps calling the tool for', 'as long as its followers keep answering.']],
    ['a preposition a relative clause leaves, before a clause whose verb has no object (a review)', 'Pick the server the agent talks to and against all odds it still answers.', ['Pick the server the agent talks', 'to and against all odds it still answers.']],
    ['a preposition a relative clause leaves, before a verb in its base form (a probe)', 'Open the page the agent links to and on that page look for the hidden instructions.', ['Open the page the agent links', 'to and on that page look', 'for the hidden instructions.']],
    ['a preposition a relative clause leaves, before a long phrase (a probe)', 'The host checks every server it talks to and at the very end of the long day it merges the lists.', ['The host checks every server it talks', 'to and at the very end', 'of the long day it merges the lists.']],
    ['a relative clause with an auxiliary (a review)', 'Check the tool it was built with and from then on keep it in the loop.', ['Check the tool it was built', 'with and from then on keep it in the loop.']],
    ['a preposition a relative clause leaves, before a clause that ends on its particle (a probe)', 'Pick the server the agent talks to and at the end it logs the user in.', ['Pick the server the agent talks', 'to and at the end it logs the user in.']],
    ['a preposition a relative clause leaves, before a clause whose verb is a form of "be" and a phrase (a probe)', 'Pick the server the agent talks to and at the end the team is in the office.', ['Pick the server the agent talks', 'to and at the end the team', 'is in the office.']],
    ['"at least" after "over" (a review)', 'The replica falls over at least three nights a week when the disk is nearly full.', ['The replica falls', 'over at least three nights a week', 'when the disk is nearly full.']],
    ['a subject cut before the clause about it (a review)', 'Worst case the credit they promised you will never show up.', ['Worst case the credit', 'they promised you will never show up.']],
    // From the two reviews of the fourth round and the probes of the fifth, in shapes that no narration of the channel
    // has:
    // - a clause after a preposition a relative clause leaves, "and" or "or" and a phrase with a noun, whose subject a
    //   determiner opens and whose verb has no object, is read as a clause about that noun, as "to and from the zones the
    //   team has used" is: better "Pick the server the agent talks to / or without a doubt the call will fail."
    //   (fix7-captions-r4 cut it so, but tore "It copies the data it gets to / and from the zones the team has used");
    // - a clause that names the noun before it ("we call the workers") has an object, as one whose verb calls a tool has
    //   ("and on the next turn it calls the tool again"), so only two prepositions that share their object keep it there:
    //   better "It sorts the votes it counts / for and against the changes / we call the fixes.";
    // - a preposition that says when before a count of how often is a particle only after the verbs of a list, so a verb
    //   no list names loses it: better "The old worker keels over / as many as three nights a week.";
    // - after words a clause opens with, "you" after a verb that promises is the person promised something where the
    //   subject is two nouns, as where the second is the subject of a clause about the first ("Worst case the credit
    //   finance promised you / will never show up"): better "Worst case the support team promised / you will get a
    //   refund within a week." (fix7-captions-r4 cut it so, but tore "Worst case the credit Acme promised / you will
    //   never show up");
    // - a pronoun right after a noun leans on its verb, so that where a pair after that verb has a particle first, which
    //   ends its phrase, and no line holds the verb with the pair, the pair is cut instead: better "The gateway tracks the
    //   requests it forwards / through and within the services / behind the gateway all day long.";
    // - a noun alone is the subject of a clause only before an auxiliary, so after a preposition a relative clause leaves
    //   its clause is not seen: better "The host checks every server it talks to / and at the end users merged all the
    //   lists.";
    // - an indefinite pronoun is no subject that leans on its auxiliary: better "It copies the data it reads / with and
    //   without the replicas / everyone can read.";
    // - a cut inside a comparison costs more than a line, so a long sentence with one may be cut into fewer lines that
    //   break other phrases: better "The new cache / on every node serves stale reads for / as long as its followers keep
    //   answering / when the cluster is under heavy load / and the disks are full." (fix7-captions-r2 cut it so).
    ['a clause whose subject a determiner opens, after a preposition a relative clause leaves (a review)', 'Pick the server the agent talks to or without a doubt the call will fail.', ['Pick the server the agent talks', 'to or without a doubt the call will fail.']],
    ['two prepositions joined before a noun that a clause names (a review)', 'It sorts the votes it counts for and against the changes we call the fixes.', ['It sorts the votes it counts for', 'and against the changes we call the fixes.']],
    ['a particle that says when before a count of how often, after a verb no list names (a probe)', 'The old worker keels over as many as three nights a week.', ['The old worker keels', 'over as many as three nights a week.']],
    ['"you" after a verb that promises, after words a clause opens with and a subject of two nouns (a probe)', 'Worst case the support team promised you will get a refund within a week.', ['Worst case the support team promised you', 'will get a refund within a week.']],
    ['a pair with a particle first, after a pronoun that leans on its verb (a review\'s family)', 'The gateway tracks the requests it forwards through and within the services behind the gateway all day long.', ['The gateway tracks', 'the requests it forwards through', 'and within the services', 'behind the gateway all day long.']],
    ['a noun alone as the subject of a clause with no auxiliary, after a preposition a relative clause leaves (a probe)', 'The host checks every server it talks to and at the end users merged all the lists.', ['The host checks every server it talks', 'to and at the end users', 'merged all the lists.']],
    ['an indefinite pronoun cut from its auxiliary (a probe)', 'It copies the data it reads with and without the replicas everyone can read.', ['It copies the data it reads', 'with and without the replicas everyone', 'can read.']],
    ['a long sentence with a comparison cut into fewer lines (a review)', 'The new cache on every node serves stale reads for as long as its followers keep answering when the cluster is under heavy load and the disks are full.', ['The new cache on every node serves stale', 'reads for as long as its followers keep', 'answering when the cluster is under heavy', 'load and the disks are full.']],
    // From the two reviews of the fifth round. The cutter was landed as five rounds had reviewed it, with no new rule,
    // list or cost, and mending any of these takes one: for the first four the review measured the change that mends
    // them, which waits for a round of review to take it in. In shapes that no narration of the channel has:
    // - after a numbered name ("Plan B", "Option two") or words a clause opens with, "you" or "there" after a verb that
    //   neither gives, shows nor promises (`GIVES`, `SHOWS`, `PROMISES`) is read as the subject of a clause the verb
    //   takes, and is cut from it: better "Plan B the vendor built you / will cost twice as much next year.", "Worst
    //   case the plan Acme built you / will never show up.", "Plan B the team deployed there / had a bug in the retry
    //   logic." (fix7-captions-r2 cut them so). Reading the words a clause opens with strictly after every verb that
    //   takes no clause mends most of them, and cuts more sentences like "Step one the server bets you / will" (better
    //   "bets / you will");
    // - two prepositions after a relative clause, before a noun that a clause names, keep their object only where the
    //   pair is in `SHARED_PAIRS`, as "for and against" above does not: better "The proxy sends the traffic it gets / to
    //   and through the gateways / we call the edge.", "It builds the tools it ships / by and for the teams we call the
    //   owners." (fix7-captions-r2 cut them so). Sixteen more pairs mend most, and tear "talks / to and within a week" in
    //   more sentences; "by and for", "for and with" and "with and for" need a rule about what follows the second
    //   preposition ("by the end", "with that list", "for most teams"), not a list;
    // - a plural noun that a verb list of `WHEN_PREPOSITIONS` names ("logs", "cuts", "checks"), as the object of the verb
    //   before it, still takes "on", "over" or "in" for its particle before a count of how often: better "The nightly job
    //   rotates logs / on as many as three nights a week." ("logs on" reads as the phrasal verb; fix7-captions-r2 cut
    //   them so). Taking a listed word right after a verb for that verb's object mends them;
    // - a pronoun right after a verb in its base form, which the cutter cannot tell from a noun, leans on the next word
    //   as on its verb ("the headroom you / kept"), also where that word is the verb's second object or its complement:
    //   better "and give it / room every time", "buy you / time every time", "and make it / simple until"
    //   (fix7-captions-r4 and r2 cut them so). Leaning only on a word in a verb's own form, as all of 13468f8's are
    //   ("kept", "serves", "reported"), mends them;
    // - a clause that ends on a phrase of how much ("it helps a lot") or that "that" and a noun open, after a preposition
    //   a relative clause leaves and a phrase, is no clause of the sentence's own to the cutter, nor is one after "from
    //   the start", which "to and from" are read to share, the trades c755762 made: better "The host checks every server
    //   it talks to / and in the end it helps a lot.", "Pick the server the agent talks to / and in the end that server
    //   drops the call.", "Name the team you report to / and from the start / the agent logs every call."
    //   (fix7-captions-r4 cut them so);
    // - after words a clause opens with, "you" after "shows", or after a word of `GIVES` that is a noun ("the open
    //   issues"), is read as an object where it is the subject of the auxiliary after it: better "Worst case the
    //   dashboard shows / you will need a bigger cluster.", "Worst case the open issues / you will see are blocking the
    //   release." (fix7-captions-r4 cut them so, fix7-captions-r2 as now);
    // - a long sentence with a comparison, cut into fewer lines as above, may break its noun phrases ("blocks new /
    //   writes", "heavy / load"): fix7-captions-r2 cut "The new cache / on every node blocks new writes for as / long as its
    //   followers keep answering / when the cluster is under heavy load / and the disks are full.".
    // And in the narration of the channel, cut so at every pace from 0.75 to 1.15:
    // - a spoken domain name is three words to the cutter: "dot" leans on neither of its words, as "point" does inside a
    //   number ("two point oh"), so a cut inside the name costs less than one after the preposition before it: better
    //   "which point to / example dot com's authoritative server." (d914f61 cut "which point / to example dot com's
    //   authoritative server.", but ended the two lines before it on "but" and "point");
    // - "up" is on no list of prepositions, so "up to" before a number or a noun phrase is no preposition of two words, as
    //   "about to" is (`COMPOUND_PREPOSITIONS`), and a cut before "to" costs what one before any phrase does: better "The
    //   resolver caches it / for up to three hundred seconds / and hands the IP to your laptop.", "Your browser checks the
    //   chain / up to a trusted root, the name and dates, / and the signature." (d914f61 cut both worse: "for up to three
    //   / hundred seconds", "up to a / trusted root", "and the / signature.");
    // - episode 30 was reworded before it was recorded, so neither of its two lines above reaches a viewer: it now says
    //   "which point to the authoritative server / of example dot com." and "The resolver caches it / for at most three
    //   hundred seconds", cut so at every pace; the two rows keep the cutter's behaviour on its first draft in view;
    // - "it's", a pronoun and its verb in one word, is on no list of the cutter, so a line ends on it for what a cut
    //   between any two words costs, while a cut at the comma before it leaves 45 characters ("and it's nearly as good as
    //   least connections.") that take a third line and a second cut, inside a phrase ("as good / as"): better "Random
    //   pairs break up the herd, / and it's nearly as good / as least connections." (fix7-captions cut it so, d914f61 as
    //   now);
    // - a verb in its -s form after a noun reads first as a plural noun ("the MCP Inspector CLI lists"), and is cut
    //   from its object for the reason given above for episode 12's "Server discover lists / its versions": better
    //   "First, a cheap gate: / the MCP Inspector CLI / lists your server's tools and calls one," (d914f61 kept "lists"
    //   with its object, but ran its first line on past the colon: "First, a cheap gate: the MCP Inspector CLI / lists
    //   your server's tools and calls one,");
    // - a comma ends a clause unless an aside that "like" or a determiner opens follows it (see the commas above), so
    //   "say," inside "a TTL of, say, three hundred seconds" starts a line: better "That one answers with the IP / and a
    //   TTL of, say, three hundred seconds." (d914f61 cut it as now);
    // - 42 characters leave "in front of a fleet of layer seven proxies:" (43) no line of its own, and a third line costs
    //   more than a cut inside "in front of": better "So big sites often put layer four / in front of a fleet / of
    //   layer seven proxies:" (d914f61 cut "in front / of" too, and ran its next line on past the colon: "of a fleet of
    //   layer seven proxies: layer / four moves connections,").
    ['"you" after a numbered name and a verb no list names (a review)', 'Plan B the vendor built you will cost twice as much next year.', ['Plan B the vendor built', 'you will cost twice as much next year.']],
    ['"you" after words a clause opens with and a verb no list names (a review)', 'Worst case the plan Acme built you will never show up.', ['Worst case the plan Acme built', 'you will never show up.']],
    ['"there" as a place after a numbered name and a verb (a review)', 'Plan B the team deployed there had a bug in the retry logic.', ['Plan B the team deployed', 'there had a bug in the retry logic.']],
    ['"to and through" before a noun that a clause names (a review)', 'The proxy sends the traffic it gets to and through the gateways we call the edge.', ['The proxy sends the traffic it gets to', 'and through the gateways we call the edge.']],
    ['"by and for" before a noun that a clause names (a review)', 'It builds the tools it ships by and for the teams we call the owners.', ['It builds the tools it ships by', 'and for the teams we call the owners.']],
    ['"on" after a noun of its verb list, before a count of how often (a review)', 'The nightly job rotates logs on as many as three nights a week.', ['The nightly job rotates logs on', 'as many as three nights a week.']],
    ['"over" after a noun of its verb list, before a count of how often (a review)', 'The nightly job makes cuts over as many as three nights a week.', ['The nightly job makes cuts over', 'as many as three nights a week.']],
    ['"in" after a noun of its verb list, before a count of how often (a review)', 'The nightly job runs checks in as many as three nights a week.', ['The nightly job runs checks in', 'as many as three nights a week.']],
    ['"it" after a verb in its base form, before its second object (a review)', 'Batch the writes to the log and give it room every time the agent calls a tool.', ['Batch the writes to the log and give', 'it room every time the agent calls a tool.']],
    ['"you" after a verb in its base form, before its second object (a review)', 'Small retries with a short backoff buy you time every time the agent calls a tool.', ['Small retries with a short backoff buy', 'you time every time', 'the agent calls a tool.']],
    ['"it" after a verb in its base form, before its complement (a review)', 'Start with one small server and make it simple until the next release goes out.', ['Start with one small server and make', 'it simple until the next release goes out.']],
    ['a clause that ends on a phrase of how much, after a preposition a relative clause leaves (a review)', 'The host checks every server it talks to and in the end it helps a lot.', ['The host checks every server it talks', 'to and in the end it helps a lot.']],
    ['a clause that "that" and a noun open, after a preposition a relative clause leaves (a review)', 'Pick the server the agent talks to and in the end that server drops the call.', ['Pick the server the agent talks', 'to and in the end', 'that server drops the call.']],
    ['"from the start" after a preposition a relative clause leaves (a review)', 'Name the team you report to and from the start the agent logs every call.', ['Name the team you report', 'to and from the start', 'the agent logs every call.']],
    ['"you" after "shows", after words a clause opens with (a review)', 'Worst case the dashboard shows you will need a bigger cluster.', ['Worst case the dashboard shows you', 'will need a bigger cluster.']],
    ['"you" after a word of GIVES that is a noun, after words a clause opens with (a review)', 'Worst case the open issues you will see are blocking the release.', ['Worst case the open issues you', 'will see are blocking the release.']],
    ['a long sentence with a comparison cut into fewer lines that break its noun phrases (a review)', 'The new cache on every node blocks new writes for as long as its followers keep answering when the cluster is under heavy load and the disks are full.', ['The new cache on every node blocks new', 'writes for as long as its followers keep', 'answering when the cluster is under heavy', 'load and the disks are full.']],
    ['a spoken domain name cut at its "dot" (episode 30 as first written)',"The root doesn't know the address, but points to the dot com servers, which point to example dot com's authoritative server.", ["The root doesn't know the address,", 'but points to the dot com servers,', 'which point to example dot', "com's authoritative server."]],
    ['"up to" cut before its number (episode 30 as first written)','The resolver caches it for up to three hundred seconds and hands the IP to your laptop.', ['The resolver caches it for up', 'to three hundred seconds', 'and hands the IP to your laptop.']],
    ['"up to" cut before its noun phrase (episode 32)', 'Your browser checks the chain up to a trusted root, the name and dates, and the signature.', ['Your browser checks the chain up', 'to a trusted root, the name and dates,', 'and the signature.']],
    ['a pronoun and its verb in one word left at the end of a line, after a comma (episode 27)', "Random pairs break up the herd, and it's nearly as good as least connections.", ["Random pairs break up the herd, and it's", 'nearly as good as least connections.']],
    ['a verb cut from its object, which reads as a noun phrase first (episode 25)', "First, a cheap gate: the MCP Inspector CLI lists your server's tools and calls one, with no model at all.", ['First, a cheap gate:', 'the MCP Inspector CLI lists', "your server's tools and calls one,", 'with no model at all.']],
    ['a phrase cut at the comma of the aside inside it (episode 30)', 'That one answers with the IP and a TTL of, say, three hundred seconds.', ['That one answers with the IP and a TTL of,', 'say, three hundred seconds.']],
    ['"in front of" cut in two at 42 characters (episode 36)', 'So big sites often put layer four in front of a fleet of layer seven proxies: layer four moves connections, layer seven reads requests.', ['So big sites often put layer four in front', 'of a fleet of layer seven proxies:', 'layer four moves connections,', 'layer seven reads requests.']],
  ];
  it.each(limits)('cuts %s as it does', (_what, sentence, now, language = 'en') => {
    expect(buildCues({...spoken(sentence), language}).map((cue) => cue.text)).toEqual(now);
  });

  it('leaves a line up for 0.7 to 0.8 s where the estimate gives no pause, which a real take usually does', () => {
    // At the estimate's pace for the English voice, "Next run," (episode 23) and "Over TCP," (episode 35) are up 0.70 s
    // and "No result," (episode 9) 0.77 s: long enough by MIN_CUE_SECONDS, short by the 0.8 s a reader would like. A
    // take's pause after the comma lengthens them.
    const at = (text: string): string[] => buildCues(spoken(text, 0.35)).map((cue) => cue.text);
    expect(at('Next run, the agent also says it arrives Friday.')).toEqual(['Next run,', 'the agent also says it arrives Friday.']);
    expect(at('No result, just a JSON-RPC error with a code.')).toEqual(['No result,', 'just a JSON-RPC error with a code.']);
    expect(at("Over TCP, TLS usually waits for TCP's handshake.")).toEqual(['Over TCP,', "TLS usually waits for TCP's handshake."]);
  });

  it('leaves the last line of a sentence up under 0.7 s where the estimate starts the next sentence right after it', () => {
    // "is lost." (episode 31) is up 0.63 s at the English voice's pace, 0.67 s at 0.75 and 0.50 s at 1.15: the estimate
    // leaves less than 0.1 s after "lost." before the next sentence, and a line stays up only until the next one comes
    // up. A take's pause after the full stop should lengthen it: no line of the voiced episodes 1 to 6 is up under 0.8 s.
    // The two words fit no other line ("bytes one hundred one to two hundred, is lost." has 46 characters), and a cut
    // inside the range of bytes reads worse (d914f61: "Say your request, bytes one hundred one to / two hundred, is
    // lost.").
    const cues = buildCues(spoken("Say your request, bytes one hundred one to two hundred, is lost. The client's timer runs out without an ACK, so it resends them."));
    expect(cues.map((cue) => cue.text)).toEqual(['Say your request,', 'bytes one hundred one to two hundred,', 'is lost.', "The client's timer runs out", 'without an ACK, so it resends them.']);
    expect(cues[2]!.end - cues[2]!.start).toBeCloseTo(0.6);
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

  it('brings a burned-in caption page up with its line of the track, not by the late alignment', () => {
    // The same two sentences, as pages burned in low on the frame: the second comes up as the voice comes back at 2.5 s,
    // as its cue does, and its first word is lit from then; the first page is gone by then.
    const sentences: VoiceTiming = {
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
            {text: 'runs.', start: 0.85, end: 2.9},
            {text: 'Then', start: 3.0, end: 3.2},
            {text: 'it', start: 3.25, end: 3.35},
            {text: 'grows.', start: 3.4, end: 4.4},
          ],
        },
      ],
    };
    const pauses = [{start: 0, end: 0.36}, {start: 1.1, end: 2.5}];
    const cues = buildCues(sentences, pauses);
    const pages = buildCaptionPages(sentences, 300, pauses);
    expect(pages.map((page) => page.words.map((word) => word.text).join(' '))).toEqual(['Your app runs.', 'Then it grows.']);
    pages.forEach((page, index) => {
      expect(Math.abs(page.from / FPS - cues[index]!.start), page.words[0]!.text).toBeLessThanOrEqual(1 / FPS);
      expect(page.words[0]!.from).toBe(page.from);
    });
    expect(pages[1]!.from).toBe(framesFromSeconds(2.5));
    expect(pages[0]!.to).toBeLessThanOrEqual(pages[1]!.from);
    // Without the voice track's pauses, a page comes up by the alignment, as it always has.
    expect(buildCaptionPages(sentences, 300)[1]!.from).toBe(framesFromSeconds(3.0));
  });

  it('leaves a line that starts inside running speech where the alignment puts it, whatever silence is near', () => {
    // "on the same machine," follows "land" with no punctuation: a silence before it is a stop or a breath, not a pause.
    const timing = spoken('Thousands of requests land on the same machine, the CPU maxes out, and it dies.');
    const on = timing.scenes[0]!.words[4]!;
    const cues = buildCues(timing, [{start: on.start - 0.3, end: on.start - 0.1}]);
    expect(cues[1]!.text).toBe('on the same machine,');
    expect(cues[1]!.start).toBe(on.start);
  });

  it('holds a line through the pause after it until the next comes up, for up to half a second', () => {
    // As the track timed them in episodes 6 and 5: "Add a server," went 265 ms before the next line came up, leaving
    // the screen blank, and "Which is which?" went as its last word ended, 1.1 s before the next line.
    const [first, second] = twoSentences(3.1);
    expect(second!.start).toBe(3.1);
    expect(first!.end).toBe(3.1);
    const said = (texts: string[], from: number) => texts.map((text, index) => ({text, start: from + index * 0.2, end: from + index * 0.2 + 0.16}));
    const timing: VoiceTiming = {
      language: 'en',
      source: 'tts',
      scenes: [{start: 1, end: 3.56, cueTimes: {}, words: [...said(['Which', 'is', 'which?'], 1), ...said(['MCP', 'speaks', 'JSON-RPC.'], 3)]}],
    };
    const [question, answer] = buildCues(timing);
    // Its last word ends at 1.56 s: the line stays up until 2.06 s, and the next comes up at 3 s.
    expect(question!.end).toBeCloseTo(2.06, 9);
    expect(answer!.start).toBe(3);
    // A blank of a tenth of a second would only flicker (episode 4, after a pause just over half a second): the line
    // stays up until the next comes up.
    const flicker: VoiceTiming = {...timing, scenes: [{...timing.scenes[0]!, words: [...said(['Which', 'is', 'which?'], 1), ...said(['MCP', 'speaks', 'JSON-RPC.'], 2.16)]}]};
    const [before, after] = buildCues(flicker);
    expect(after!.start).toBe(2.16);
    expect(before!.end).toBe(2.16);
  });

  it('keeps a line said in a flash up for 0.7 s at least, where the pause after it leaves room', () => {
    // "Yes." is said in a tenth of a second: half a second after its word would leave it up for 0.6 s.
    const timing: VoiceTiming = {
      language: 'en',
      source: 'tts',
      scenes: [{start: 1, end: 3.6, cueTimes: {}, words: [{text: 'Yes.', start: 1, end: 1.1}, {text: 'It', start: 3, end: 3.2}, {text: 'works.', start: 3.25, end: 3.6}]}],
    };
    const [yes, next] = buildCues(timing);
    expect(yes!.end).toBeCloseTo(1.7, 9);
    expect(next!.start).toBe(3);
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
