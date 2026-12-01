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
  });

  it('keeps a phrase set off by commas with the noun before it', () => {
    // As the track cut them (episodes 9 and 14): "This time the content, / a list of blocks, says booked.", "And before
    // a risky call, / like a refund, it asks you first.".
    expect(lines('This time the content, a list of blocks, says booked.')).toEqual(['This time the content, a list of blocks,', 'says booked.']);
    expect(lines('And before a risky call, like a refund, it asks you first.')).toEqual(['And before a risky call, like a refund,', 'it asks you first.']);
    // A clause after a comma is no such phrase, also where its verb carries the comma.
    expect(lines('The token expired, the host retried it, so nobody noticed.')).toEqual(['The token expired,', 'the host retried it, so nobody noticed.']);
    expect(lines('The token expired, the host retried, so nobody noticed.')).toEqual(['The token expired,', 'the host retried, so nobody noticed.']);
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

  it('reads a first word that is no noun, such as "Later" or "Say", as no subject that waits for its verb', () => {
    // As the track cut them while a noun with no determiner made a subject wait whatever it was: "Later the server replies
    // it / cannot find the order", "Say the follower reports there / is a gap". Only a plural or a number makes such a
    // subject ("Answers the judge gives you / will sometimes be wrong", "Two tools the host gives it / will look", above).
    const cuts: Array<[string, string[]]> = [
      ['Later the server replies it cannot find the order you asked about.', ['Later the server replies it cannot find', 'the order you asked about.']],
      ['Finally the host decides it can show you the answer from the tool.', ['Finally the host decides it can show you', 'the answer from the tool.']],
      ['Usually the agent realizes it has called the wrong tool too late.', ['Usually the agent realizes', 'it has called the wrong tool too late.']],
      ['Sometimes the server decides it will drop the call and retry later.', ['Sometimes the server decides', 'it will drop the call and retry later.']],
      ['Say the model decides it can skip the weather tool and just guess the answer.', ['Say the model decides', 'it can skip the weather tool', 'and just guess the answer.']],
      ['Say the follower reports there is a gap in its log after the crash.', ['Say the follower reports there is a gap', 'in its log after the crash.']],
    ];
    for (const [sentence, expected] of cuts) expect(lines(sentence), sentence).toEqual(expected);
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
      ['The tool the model asked for now has to sign in again before the very first call.', ['The tool the model asked for now', 'has to sign in again', 'before the very first call.']],
      ['Every server the agent talks to now has to sign in again before the first call.', ['Every server the agent talks to now', 'has to sign in again', 'before the first call.']],
      ['The client keeps the old token around and in about an hour it expires for good.', ['The client keeps the old token around', 'and in about an hour it expires for good.']],
      // "From now on" stays whole after a verb: not "the client sends from now / on carries".
      ['Every request the client sends from now on carries the new access token in its header.', ['Every request the client sends', 'from now on carries', 'the new access token in its header.']],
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
      // "As", "so" or "yet" saying how much.
      ['A good cache answers most reads in as little as one millisecond.', ['A good cache answers most reads', 'in as little as one millisecond.']],
      ['The agent asks the user for yet another password before it continues.', ['The agent asks the user', 'for yet another password', 'before it continues.']],
      // An adverb that is the preposition's object, or qualifies it.
      ['The leader keeps a copy of every entry from now on in its own log.', ['The leader keeps a copy of every entry', 'from now on in its own log.']],
      ['Your agent gets worse when you connect it to too many servers at once.', ['Your agent gets worse when you connect it', 'to too many servers at once.']],
      ['The host sends the model a list of too many tools on every single call.', ['The host sends the model a list', 'of too many tools on every single call.']],
      ['The host logs every call in too much detail for anyone to read it.', ['The host logs every call', 'in too much detail for anyone to read it.']],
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
  });

  it('cuts a Telugu sentence after a postposition written apart, not before it', () => {
    // load-balancing, as the track cut it: "అందుకే దాదాపు ప్రతి పెద్ద system / ముందు load balancer ఉంటుంది.".
    const telugu = (text: string): string[] => buildCues({...spoken(text), language: 'te'}).map((cue) => cue.text);
    expect(telugu('అందుకే దాదాపు ప్రతి పెద్ద system ముందు load balancer ఉంటుంది.')).toEqual(['అందుకే దాదాపు ప్రతి పెద్ద system ముందు', 'load balancer ఉంటుంది.']);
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
  const ADVERBS_IN_S = new Set('sometimes always perhaps besides afterwards nowadays towards backwards forwards upwards downwards outwards indoors outdoors overseas'.split(' '));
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
  /** Prepositions joined into one by "and" or "or". */
  const JOINED = new Set(['to and from', 'from and to', 'with or without', 'over and over', 'in and out', 'on and off', 'inside and outside', 'for and against', 'into and out']);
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
      if (end === head || end >= at || TIME.has(low(words[end - 1]))) return false;
      // A noun with no determiner is a subject only in the plural or as a number: not "Later", "Say", "Sometimes".
      const last = low(words[end - 1]);
      if (head === start && !NUMBER.test(low(words[start])) && !(/\p{L}s$/u.test(last) && !ADVERBS_IN_S.has(last))) return false;
      if (!['of', 'and', 'or'].includes(low(words[end]))) return relative(words, end, at);
      end++;
    }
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
    return !verb(words, at - 1) || !waits(words, at - 1);
  };
  /**
   * Whether `words[at]`, a preposition, has no object after it, so that it is its verb's particle: another preposition
   * follows it, unless the two make one or its object can be that one's phrase, or a conjunction does, unless it joins it
   * to another into one, or makes a comparison or says how much with the word after it where it is no verb's particle.
   */
  const particle = (words: readonly string[], at: number): boolean => {
    const [word, next, then] = [low(words[at]), low(words[at + 1]), low(words[at + 2])];
    if (!PREPOSITIONS.has(word) || words[at + 1] === undefined) return false;
    if (PREPOSITIONS.has(next)) {
      return !'of about around over under near at'.split(' ').includes(next) && !'of from until till since except'.split(' ').includes(word) && !['along with', 'in between', 'across from', 'about to'].includes(`${word} ${next}`);
    }
    if (!'and but or nor so yet as because while unless though although'.split(' ').includes(next)) return subject(words, at + 1);
    const degree = 'much many few little long more less far another'.split(' ').includes(then);
    if (['and', 'or', 'nor'].includes(next) && JOINED.has(`${word} ${next} ${then}`)) return false;
    // A verb's particle stays one before "as long as" or "so much": "holds on / as long as", "falls behind / so much".
    const ofVerb = PARTICLES.has(word) && verb(words, at - 1);
    if (next === 'as' && degree && low(words[at + 3]) === 'as') return ofVerb;
    return ofVerb || !(['so', 'yet'].includes(next) && degree);
  };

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
