/**
 * YouTube credentials come from the environment and nowhere else.
 *
 * One OAuth client (id and secret) is shared by every language; each language
 * channel has its own refresh token, because a token is bound to the one
 * channel that was picked on the consent screen.
 */
import {LANGUAGE_INFO, type Language} from '../core/languages';

export type YoutubeCredentials = {clientId: string; clientSecret: string; refreshToken: string};

export const CLIENT_ID_ENV = 'YT_CLIENT_ID';
export const CLIENT_SECRET_ENV = 'YT_CLIENT_SECRET';

export const REFRESH_TOKEN_ENV: Record<Language, string> = {
  en: 'YT_REFRESH_TOKEN_EN',
  hi: 'YT_REFRESH_TOKEN_HI',
  te: 'YT_REFRESH_TOKEN_TE',
};

export const SETUP_DOC = 'docs/YOUTUBE_SETUP.md';

export class YoutubeConfigError extends Error {
  /** Names of the environment variables that are missing. */
  readonly missing: string[];

  constructor(message: string, missing: string[]) {
    super(message);
    this.name = 'YoutubeConfigError';
    this.missing = missing;
  }
}

export function credentialsFromEnv(language: Language, env: NodeJS.ProcessEnv = process.env): YoutubeCredentials {
  // A secret pasted into GitHub often carries a trailing newline, which Google
  // rejects as invalid_client or invalid_grant with no hint about the cause.
  const read = (name: string): string => (env[name] ?? '').trim();

  const tokenEnv = REFRESH_TOKEN_ENV[language];
  const clientId = read(CLIENT_ID_ENV);
  const clientSecret = read(CLIENT_SECRET_ENV);
  const refreshToken = read(tokenEnv);

  const missing = [
    clientId ? null : CLIENT_ID_ENV,
    clientSecret ? null : CLIENT_SECRET_ENV,
    refreshToken ? null : tokenEnv,
  ].filter((name): name is string => name !== null);

  if (missing.length > 0) {
    const lines = missing.map((name) =>
      name === tokenEnv
        ? `  ${name}: the refresh token of the ${LANGUAGE_INFO[language].name} channel. ` +
          `Create it on your own computer with: npx tsx scripts/youtube-auth.ts --language ${language}`
        : `  ${name}: from the Desktop OAuth client in Google Cloud console`,
    );
    throw new YoutubeConfigError(
      `Cannot upload the ${LANGUAGE_INFO[language].name} video: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not set.\n` +
        `${lines.join('\n')}\n` +
        `Store the values as GitHub Actions secrets (or in .env for a local run). ${SETUP_DOC} walks through every step.`,
      missing,
    );
  }

  return {clientId, clientSecret, refreshToken};
}
