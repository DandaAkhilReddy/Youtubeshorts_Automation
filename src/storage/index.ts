/**
 * The storage named in config/channel.json, with its credentials from the
 * environment and nowhere else (GitHub secrets in Actions, .env on your own
 * computer).
 */
import path from 'node:path';
import type {Config} from '../pipeline/config';
import {PATHS} from '../pipeline/paths';
import {addDays, daysBetween, isDate, longDay, todayIn} from '../schedule/time';
import {clientSecretTokens, delegatedTokens, githubFederatedTokens, REFRESH_TOKEN_DAYS, RENEW_COMMAND, SETUP_DOC, type AuthDeps, type FetchLike, type TokenProvider} from './auth';
import {Graph} from './graph';
import {LocalStorage} from './local';
import {OneDriveStorage} from './onedrive';
import {pathSegments, StorageError, type Storage} from './types';

export const ONEDRIVE_ENV = {
  clientId: 'ONEDRIVE_CLIENT_ID',
  refreshToken: 'ONEDRIVE_REFRESH_TOKEN',
  tenantId: 'ONEDRIVE_TENANT_ID',
  clientSecret: 'ONEDRIVE_CLIENT_SECRET',
  drive: 'ONEDRIVE_DRIVE',
  /** The date of the sign-in behind ONEDRIVE_REFRESH_TOKEN (a repository variable, not a secret). */
  signedIn: 'ONEDRIVE_SIGNED_IN',
} as const;

export type StorageDeps = {
  env?: NodeJS.ProcessEnv;
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

const read = (env: NodeJS.ProcessEnv, name: string): string => (env[name] ?? '').trim();

/** Authorities that accept many tenants: an app cannot sign in as itself there. */
const MULTI_TENANT = new Set(['common', 'organizations', 'consumers']);

function missing(names: string[], why: string): StorageError {
  return new StorageError(
    `Cannot open OneDrive: ${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} not set (${why}).\n` +
      `  Store ${names.length === 1 ? 'it' : 'them'} as GitHub Actions secrets (or in .env on your own computer). ${SETUP_DOC} walks through every step.`,
    {reason: 'missing-secrets'},
  );
}

/** The sign-in config/channel.json asks for, from the secrets that are set. */
export function tokenProvider(config: Config, env: NodeJS.ProcessEnv, deps: AuthDeps): TokenProvider {
  const settings = config.storage.onedrive;
  const clientId = read(env, ONEDRIVE_ENV.clientId);
  const tenant = read(env, ONEDRIVE_ENV.tenantId) || settings.tenant;
  if (settings.auth === 'delegated') {
    const refreshToken = read(env, ONEDRIVE_ENV.refreshToken);
    const absent: string[] = [];
    if (!clientId) absent.push(ONEDRIVE_ENV.clientId);
    if (!refreshToken) absent.push(ONEDRIVE_ENV.refreshToken);
    if (absent.length > 0) throw missing(absent, `storage.onedrive.auth is "delegated"; the refresh token comes from ${RENEW_COMMAND}`);
    return delegatedTokens({tenant, clientId, refreshToken}, deps);
  }
  if (!clientId || MULTI_TENANT.has(tenant.toLowerCase())) {
    const absent: string[] = [];
    if (!clientId) absent.push(ONEDRIVE_ENV.clientId);
    if (MULTI_TENANT.has(tenant.toLowerCase())) absent.push(ONEDRIVE_ENV.tenantId);
    throw missing(absent, 'storage.onedrive.auth is "app": the app signs in to your own tenant, so it needs its id and the tenant id');
  }
  const clientSecret = read(env, ONEDRIVE_ENV.clientSecret);
  if (clientSecret) return clientSecretTokens({tenant, clientId, clientSecret}, deps);
  const requestUrl = read(env, 'ACTIONS_ID_TOKEN_REQUEST_URL');
  const requestToken = read(env, 'ACTIONS_ID_TOKEN_REQUEST_TOKEN');
  if (requestUrl && requestToken) return githubFederatedTokens({tenant, clientId, requestUrl, requestToken}, deps);
  throw new StorageError(
    `Cannot open OneDrive: storage.onedrive.auth is "app", ${ONEDRIVE_ENV.clientSecret} is not set, and this is not a GitHub Actions job that may ask GitHub for a sign-in token.\n` +
      `  Either store ${ONEDRIVE_ENV.clientSecret}, or give the workflow "permissions: id-token: write" and the app a federated credential for this repository (${SETUP_DOC}, app-only).`,
    {reason: 'missing-secrets'},
  );
}

/** Open the configured storage. Nothing is sent anywhere until a method is called. */
export function openStorage(config: Config, deps: StorageDeps = {}): Storage {
  const env = deps.env ?? process.env;
  if (config.storage.backend === 'local') {
    return new LocalStorage(path.resolve(PATHS.root, config.storage.localDir, ...pathSegments(config.storage.root)));
  }
  const fetchImpl = deps.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = deps.now ?? (() => Date.now());
  const tokens = tokenProvider(config, env, {fetch: fetchImpl, sleep, now});
  const drive = read(env, ONEDRIVE_ENV.drive) || config.storage.onedrive.drive;
  if (tokens.mode === 'app' && drive === 'me') {
    throw new StorageError(
      `An app that signs in as itself has no "me" drive. Set storage.onedrive.drive in config/channel.json (or the ${ONEDRIVE_ENV.drive} variable) to "users/<your sign-in name>", "drives/<drive id>" or "sites/<site id>" (${SETUP_DOC}, app-only).`,
      {reason: 'no-drive'},
    );
  }
  return new OneDriveStorage(new Graph(tokens, {fetch: fetchImpl, sleep, now}), {drive, root: config.storage.root, fetch: fetchImpl, sleep});
}

export type SignInAge = {signedIn: string; expiresOn: string; daysLeft: number; message: string | null};

/**
 * How long the stored delegated sign-in has left, from the date the owner
 * recorded in ONEDRIVE_SIGNED_IN; null when it is not recorded or the storage
 * does not use one. `message` is set from two weeks before the end.
 */
export function signInAge(config: Config, env: NodeJS.ProcessEnv, now: Date): SignInAge | null {
  if (config.storage.backend !== 'onedrive' || config.storage.onedrive.auth !== 'delegated') return null;
  const signedIn = read(env, ONEDRIVE_ENV.signedIn);
  if (!isDate(signedIn)) return null;
  // A day short of Microsoft's 90, so a renewal on the last day is not a race.
  const expiresOn = addDays(signedIn, REFRESH_TOKEN_DAYS - 1);
  const daysLeft = daysBetween(todayIn(config.schedule.timezone, now), expiresOn);
  const message =
    daysLeft > 14
      ? null
      : daysLeft < 0
        ? `The OneDrive sign-in of ${longDay(signedIn)} has probably run out (around ${longDay(expiresOn)}). Sign in again: ${RENEW_COMMAND}, then replace ONEDRIVE_REFRESH_TOKEN and set ONEDRIVE_SIGNED_IN.`
        : `The OneDrive sign-in of ${longDay(signedIn)} runs out around ${longDay(expiresOn)}, in ${daysLeft} day${daysLeft === 1 ? '' : 's'}. Sign in again before then: ${RENEW_COMMAND}, then replace ONEDRIVE_REFRESH_TOKEN and set ONEDRIVE_SIGNED_IN.`;
  return {signedIn, expiresOn, daysLeft, message};
}

export {LocalStorage, OneDriveStorage, StorageError};
export type {Storage};
