/**
 * One-time OneDrive sign-in for the weekly jobs. Run it on your own computer;
 * docs/ONEDRIVE_SETUP.md explains the steps around it.
 *
 *   npx tsx scripts/onedrive-auth.ts
 *   npx tsx scripts/onedrive-auth.ts --client-id <app id>
 *
 * It shows a short code, you enter it at microsoft.com/devicelogin (on your
 * phone or this computer) and sign in with your personal Microsoft account,
 * the one whose OneDrive the videos go to. It then checks that it can write
 * there, makes the folder the jobs use, and prints the refresh token to store
 * as a GitHub secret. Nothing is written to disk. A work or school account is
 * refused: the channel's OneDrive is the owner's personal one.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import {Command} from 'commander';
import {loadConfig} from '../src/pipeline/config';
import {ROOT} from '../src/pipeline/paths';
import {addDays, longDay, todayIn} from '../src/schedule/time';
import {REFRESH_TOKEN_DAYS, SETUP_DOC} from '../src/storage/auth';
import {deviceCodeSignIn} from '../src/storage/deviceCode';
import {openStorage, ONEDRIVE_ENV} from '../src/storage/index';
import {StorageError} from '../src/storage/types';

class Stop extends Error {}

async function ask(question: string): Promise<string> {
  const prompt = readline.createInterface({input: process.stdin, output: process.stdout});
  try {
    return (await prompt.question(question)).trim();
  } finally {
    prompt.close();
  }
}

async function main(): Promise<void> {
  const options = new Command()
    .name('onedrive-auth')
    .description('One-time OneDrive sign-in for the weekly jobs. Prints a refresh token; writes nothing to disk.')
    .option('--client-id <id>', `the Application (client) id of your app registration (default: ${ONEDRIVE_ENV.clientId})`)
    .option('--tenant <tenant>', 'the sign-in authority (default: storage.onedrive.tenant in config/channel.json, "consumers": personal Microsoft accounts only)')
    .parse()
    .opts<{clientId?: string; tenant?: string}>();

  if (process.env.CI || process.env.GITHUB_ACTIONS) {
    throw new Stop(`This command needs you at a screen to sign in, so it cannot run in CI. Run it once on your own computer and store what it prints as the ${ONEDRIVE_ENV.refreshToken} secret.`);
  }
  // The token is printed at the end. Redirected output would put it in a file or a log.
  if (!process.stdout.isTTY) {
    throw new Stop('The output of this command is being redirected or piped, and it ends by printing the refresh token.\nRun it directly in a terminal window, without "> file" or "| ...", so the token is only shown on screen.');
  }

  const envFile = path.join(ROOT, '.env');
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const config = loadConfig();
  let clientId = (options.clientId ?? process.env[ONEDRIVE_ENV.clientId] ?? '').trim();
  if (!clientId) {
    if (!process.stdin.isTTY) throw new Stop(`Pass --client-id or set ${ONEDRIVE_ENV.clientId}. ${SETUP_DOC} step 2 shows where it comes from.`);
    clientId = await ask(`Application (client) id of your app registration (${SETUP_DOC}, step 2): `);
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) {
    console.log('Note: an application id normally looks like 00000000-0000-0000-0000-000000000000. Continuing anyway.');
  }
  const tenant = (options.tenant ?? process.env[ONEDRIVE_ENV.tenantId] ?? config.storage.onedrive.tenant).trim();
  if (config.storage.onedrive.auth !== 'delegated') {
    console.log(`Note: config/channel.json has storage.onedrive.auth "${config.storage.onedrive.auth}"; the token this prints is used only with "delegated".`);
  }

  const deps = {fetch: (input: string, init?: RequestInit) => fetch(input, init), sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)), now: () => Date.now()};
  const {refreshToken} = await deviceCodeSignIn(
    {
      tenant,
      clientId,
      onPrompt: (prompt) => {
        console.log(`\n${prompt.message}\n`);
        console.log('Sign in with your personal Microsoft account: the one whose OneDrive gets the videos. Not a work or school account.');
        console.log(`Waiting for you to finish (${Math.round(prompt.expiresInSeconds / 60)} minutes at most)...`);
      },
    },
    deps,
  );

  // Prove that the token can do what the jobs need: reach the drive and make their folder.
  const env = {...process.env, [ONEDRIVE_ENV.clientId]: clientId, [ONEDRIVE_ENV.refreshToken]: refreshToken, [ONEDRIVE_ENV.tenantId]: tenant};
  const storage = openStorage({...config, storage: {...config.storage, backend: 'onedrive', onedrive: {...config.storage.onedrive, auth: 'delegated', drive: 'me'}}}, {env, ...deps});
  let found: string;
  try {
    found = await storage.check();
  } catch (error) {
    throw new Stop(`Signed in, but the OneDrive could not be used with the new token, so the token is not shown.\n${error instanceof Error ? error.message : String(error)}`);
  }

  // The channel's OneDrive is the owner's personal one; a token for a work or school OneDrive is not handed out.
  if (!/\(personal,/.test(found)) {
    throw new Stop(
      `Signed in, but this is not a personal OneDrive: ${found}\n` +
        'The channel\'s videos go to your personal Microsoft account\'s OneDrive, never to a work or school (employer\'s) one. ' +
        `Run this again and sign in with your personal account (${SETUP_DOC}). The token is not shown.`,
    );
  }

  const today = todayIn(config.schedule.timezone, new Date());
  const renewBy = addDays(today, REFRESH_TOKEN_DAYS - 10);
  console.log(`
Connected. ${found}

Refresh token. Treat it like a password: it is shown once and saved nowhere.

  ${refreshToken}

What to do with it, on GitHub > your repository > Settings > Secrets and variables > Actions:
  1. Secrets tab > New repository secret
       ${ONEDRIVE_ENV.refreshToken}   the token above
       ${ONEDRIVE_ENV.clientId}       ${clientId}${!['common', 'consumers'].includes(tenant) ? `\n       ${ONEDRIVE_ENV.tenantId}       ${tenant}` : ''}
  2. Variables tab > New repository variable
       ${ONEDRIVE_ENV.signedIn}       ${today}
     With it, the jobs warn two weeks before this sign-in runs out.
  3. Clear the terminal so the token does not stay in the scrollback.

This sign-in lasts about ${REFRESH_TOKEN_DAYS} days: Microsoft ends a refresh token ${REFRESH_TOKEN_DAYS} days after the sign-in that made it,
and the copy stored as a secret is never replaced by the newer ones. Run this command again by ${longDay(renewBy)}
(put it in your calendar) and replace the secret and the variable. A changed password ends it sooner.`);
}

main().catch((error: unknown) => {
  if (error instanceof Stop || error instanceof StorageError) console.error(`\n${error.message}`);
  else console.error(`\nUnexpected error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
