/**
 * One-time YouTube consent for one language channel. Run it on your own
 * computer, once per channel; docs/YOUTUBE_SETUP.md explains the steps around it.
 *
 *   npx tsx scripts/youtube-auth.ts --language en
 *   npx tsx scripts/youtube-auth.ts --language hi
 *   npx tsx scripts/youtube-auth.ts --language te
 *
 * It prints a link, waits while you allow access in the browser, then prints
 * the channel it is now bound to and the refresh token to store as a secret.
 * Nothing is written to disk.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import {Command, Option} from 'commander';
import {LANGUAGES, LANGUAGE_INFO, type Language} from '../src/core/languages';
import {loadConfig} from '../src/pipeline/config';
import {ROOT} from '../src/pipeline/paths';
import {ConsentError, runConsent} from '../src/youtube/consent';
import {CLIENT_ID_ENV, CLIENT_SECRET_ENV, REFRESH_TOKEN_ENV, SETUP_DOC} from '../src/youtube/credentials';
import {YoutubeError, explain, readError} from '../src/youtube/errors';
import {whoAmI} from '../src/youtube/upload';

class Stop extends Error {}

async function ask(question: string): Promise<string> {
  const prompt = readline.createInterface({input: process.stdin, output: process.stdout});
  try {
    return (await prompt.question(question)).trim();
  } finally {
    prompt.close();
  }
}

/** Read a line without showing it, so the secret stays out of the terminal scrollback. */
function askHidden(question: string): Promise<string> {
  const input = process.stdin;
  return new Promise((resolve, reject) => {
    let typed = '';
    process.stdout.write(question);
    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');
    const finish = (): void => {
      input.setRawMode(false);
      input.pause();
      input.removeListener('data', onData);
      process.stdout.write('\n');
    };
    const onData = (chunk: string): void => {
      for (const key of chunk) {
        if (key === '\r' || key === '\n') {
          finish();
          resolve(typed.trim());
          return;
        }
        if (key === '\u0003') {
          finish();
          reject(new Stop('Cancelled.'));
          return;
        }
        if (key === '\u007f' || key === '\b') typed = typed.slice(0, -1);
        else if (key >= ' ') typed += key;
      }
    };
    input.on('data', onData);
  });
}

async function clientCredentials(): Promise<{clientId: string; clientSecret: string}> {
  let clientId = (process.env[CLIENT_ID_ENV] ?? '').trim();
  let clientSecret = (process.env[CLIENT_SECRET_ENV] ?? '').trim();
  if (clientId && clientSecret) return {clientId, clientSecret};

  if (!process.stdin.isTTY) {
    throw new Stop(
      `${CLIENT_ID_ENV} and ${CLIENT_SECRET_ENV} are not set and there is no terminal to ask for them.\n` +
        `Set both in the environment (or in .env) and run the command again. ${SETUP_DOC} step 4 shows where the values come from.`,
    );
  }
  console.log(`Paste the values of the Desktop OAuth client (${SETUP_DOC}, step 4).`);
  if (!clientId) clientId = await ask('Client ID: ');
  if (!clientSecret) clientSecret = await askHidden('Client secret (not shown while you type or paste): ');
  if (!clientId || !clientSecret) throw new Stop('Both the client ID and the client secret are needed.');
  if (!clientId.endsWith('.apps.googleusercontent.com')) {
    console.log('Note: a Google client ID normally ends in ".apps.googleusercontent.com". Continuing anyway.');
  }
  return {clientId, clientSecret};
}

/** Catch the easy mistake of picking the wrong channel on the consent screen. */
function channelNotes(language: Language, channelId: string): string[] {
  let channels: Record<Language, {channelId: string | null}>;
  try {
    channels = loadConfig().youtube.channels;
  } catch {
    return [];
  }
  const notes: string[] = [];
  for (const other of LANGUAGES) {
    if (other !== language && channels[other].channelId === channelId) {
      notes.push(
        `WARNING: config/channel.json already lists this channel for ${LANGUAGE_INFO[other].name}. ` +
          `If ${LANGUAGE_INFO[language].name} has its own channel, run the command again and pick that channel on the consent screen.`,
      );
    }
  }
  const configured = channels[language].channelId;
  if (configured !== null && configured !== channelId) {
    notes.push(
      `WARNING: config/channel.json expects channel ${configured} for ${LANGUAGE_INFO[language].name}, but this token belongs to ${channelId}. ` +
        'Uploads will be refused until the two agree: either pick the other channel on the consent screen, or update the config.',
    );
  }
  return notes;
}

async function main(): Promise<void> {
  const program = new Command()
    .name('youtube-auth')
    .description('One-time YouTube consent for one language channel. Prints a refresh token; writes nothing to disk.')
    .addOption(new Option('-l, --language <code>', 'which channel this token is for').choices(LANGUAGES).makeOptionMandatory())
    .addOption(new Option('--port <number>', 'loopback port to listen on (default: any free port)').argParser((value) => Number.parseInt(value, 10)))
    .parse();
  const options = program.opts<{language: Language; port?: number}>();
  const language = options.language;
  const info = LANGUAGE_INFO[language];
  if (options.port !== undefined && !(options.port > 0 && options.port < 65536)) throw new Stop('--port must be a number between 1 and 65535.');

  if (process.env.CI || process.env.GITHUB_ACTIONS) {
    throw new Stop(
      'This command needs a browser on the same computer, so it cannot run in CI or in a cloud session.\n' +
        `Run it once on your own computer and store the token it prints as the ${REFRESH_TOKEN_ENV[language]} secret.`,
    );
  }

  // The token is printed at the end. Redirected output would put it in a file
  // or a log, which is exactly what "written nowhere" is meant to rule out.
  if (!process.stdout.isTTY) {
    throw new Stop(
      'The output of this command is being redirected or piped, and it ends by printing the refresh token.\n' +
        'Run it directly in a terminal window, without "> file" or "| ...", so the token is only shown on screen.',
    );
  }

  const envFile = path.join(ROOT, '.env');
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

  const {clientId, clientSecret} = await clientCredentials();

  const {refreshToken} = await runConsent({
    clientId,
    clientSecret,
    port: options.port,
    onUrl: (url) => {
      console.log(`\nOpen this link in a browser on THIS computer, signed in to the Google account that owns the ${info.name} channel:\n`);
      console.log(`  ${url}\n`);
      console.log(`When Google asks which account or channel to use, pick the ${info.name} channel. Waiting for you to finish (10 minutes at most)...`);
      console.log('If the browser shows a Google error page instead of a consent screen, press Ctrl+C here and check the client ID and that the client type is "Desktop app".');
    },
  }).catch((error: unknown) => {
    if (error instanceof ConsentError) throw new Stop(error.message);
    const facts = readError(error);
    // At this step invalid_grant is about the one-time sign-in code, not about a
    // stored refresh token, so the usual "your token died" advice would mislead.
    if (facts.oauth === 'invalid_grant') {
      throw new Stop(
        `Google did not accept the sign-in code (${facts.detail}). The code works once and only for a few minutes.\n` +
          'Run the command again and finish the consent screen in one go, in the browser tab the link opens.',
      );
    }
    throw explain(facts, 'exchange the consent for a token', {language});
  });

  let channel: {channelId: string; channelTitle: string};
  try {
    channel = await whoAmI({clientId, clientSecret, refreshToken});
  } catch (error) {
    throw new Stop(
      `Consent worked, but the channel could not be read with the new token, so the token is not shown.\n${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const secretName = REFRESH_TOKEN_ENV[language];
  console.log(`
Connected.

  Channel      ${channel.channelTitle}
  Channel id   ${channel.channelId}
  Language     ${info.name} (${language})
`);
  for (const note of channelNotes(language, channel.channelId)) console.log(`${note}\n`);
  console.log(`Refresh token. Treat it like a password: it is shown once and saved nowhere.

  ${refreshToken}

What to do with it:
  1. GitHub > your repository > Settings > Secrets and variables > Actions > New repository secret
       Name     ${secretName}
       Secret   the token above
     ${CLIENT_ID_ENV} and ${CLIENT_SECRET_ENV} are stored the same way, once; all three channels share them.
  2. In config/channel.json set youtube.channels.${language}.channelId to "${channel.channelId}".
     With that set, an upload is refused if this token ever ends up under another language's secret name.
  3. Clear the terminal afterwards so the token does not stay in the scrollback.

If "${channel.channelTitle}" is not the ${info.name} channel, do not store the token. Run the command again and pick the right channel.`);
}

main().catch((error: unknown) => {
  if (error instanceof Stop || error instanceof YoutubeError) console.error(`\n${error.message}`);
  else console.error(`\nUnexpected error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
