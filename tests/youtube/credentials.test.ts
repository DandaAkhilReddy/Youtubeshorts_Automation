import {describe, expect, it} from 'vitest';
import {YoutubeConfigError, credentialsFromEnv} from '../../src/youtube/credentials';

const full = {
  YT_CLIENT_ID: 'id.apps.googleusercontent.com',
  YT_CLIENT_SECRET: 'client-secret',
  YT_REFRESH_TOKEN_EN: 'token-en',
  YT_REFRESH_TOKEN_HI: 'token-hi',
  YT_REFRESH_TOKEN_TE: 'token-te',
};

describe('credentialsFromEnv', () => {
  it('picks the refresh token of the language', () => {
    expect(credentialsFromEnv('en', full).refreshToken).toBe('token-en');
    expect(credentialsFromEnv('hi', full).refreshToken).toBe('token-hi');
    expect(credentialsFromEnv('te', full)).toEqual({
      clientId: 'id.apps.googleusercontent.com',
      clientSecret: 'client-secret',
      refreshToken: 'token-te',
    });
  });

  it('strips the newline a pasted secret often ends with', () => {
    const credentials = credentialsFromEnv('hi', {...full, YT_CLIENT_SECRET: ' client-secret\n', YT_REFRESH_TOKEN_HI: 'token-hi\r\n'});
    expect(credentials.clientSecret).toBe('client-secret');
    expect(credentials.refreshToken).toBe('token-hi');
  });

  it('names the missing variable, the command that creates it, and the setup guide', () => {
    const {YT_REFRESH_TOKEN_TE: _missing, ...env} = full;
    let thrown: unknown;
    try {
      credentialsFromEnv('te', env);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(YoutubeConfigError);
    const error = thrown as YoutubeConfigError;
    expect(error.missing).toEqual(['YT_REFRESH_TOKEN_TE']);
    expect(error.message).toContain('YT_REFRESH_TOKEN_TE');
    expect(error.message).toContain('scripts/youtube-auth.ts --language te');
    expect(error.message).toContain('docs/YOUTUBE_SETUP.md');
    expect(error.message).not.toContain('token-en');
  });

  it('does not fall back to another language when one token is missing', () => {
    expect(() => credentialsFromEnv('hi', {...full, YT_REFRESH_TOKEN_HI: '   '})).toThrow(/YT_REFRESH_TOKEN_HI/);
  });

  it('lists everything that is missing at once', () => {
    let thrown: unknown;
    try {
      credentialsFromEnv('en', {});
    } catch (error) {
      thrown = error;
    }
    expect((thrown as YoutubeConfigError).missing).toEqual(['YT_CLIENT_ID', 'YT_CLIENT_SECRET', 'YT_REFRESH_TOKEN_EN']);
  });
});
