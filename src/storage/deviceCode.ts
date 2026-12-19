/**
 * The one-time OneDrive sign-in, with the device authorization grant: the
 * script shows a short code, you enter it at microsoft.com/devicelogin on any
 * device, and the script receives a refresh token. No browser on the machine
 * that runs it, no redirect, no client secret (the app is a public client).
 *
 * Protocol as documented for the Microsoft identity platform (read
 * 2026-11-29): POST /{tenant}/oauth2/v2.0/devicecode with the client id and
 * scopes, then poll /token every `interval` seconds until the user finishes;
 * authorization_pending means keep waiting, slow_down means wait longer.
 */
import {DELEGATED_SCOPES, LOGIN_HOST, redact, signInError, type AuthDeps} from './auth';
import {StorageError} from './types';

export type DevicePrompt = {userCode: string; verificationUri: string; message: string; expiresInSeconds: number};

type DeviceReply = {device_code?: string; user_code?: string; verification_uri?: string; expires_in?: number; interval?: number; message?: string};
type TokenReply = {access_token?: string; refresh_token?: string; scope?: string; error?: string; error_description?: string; error_codes?: number[]};

const form = (fields: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: {'Content-Type': 'application/x-www-form-urlencoded'},
  body: new URLSearchParams(fields).toString(),
  signal: AbortSignal.timeout(60_000),
});

export async function deviceCodeSignIn(options: {tenant: string; clientId: string; scope?: string; onPrompt: (prompt: DevicePrompt) => void}, deps: AuthDeps): Promise<{refreshToken: string; accessToken: string; scope: string}> {
  const scope = options.scope ?? DELEGATED_SCOPES;
  const base = `${LOGIN_HOST}/${encodeURIComponent(options.tenant)}/oauth2/v2.0`;
  const context = {mode: 'delegated' as const, clientId: options.clientId, tenant: options.tenant};

  const started = await deps.fetch(`${base}/devicecode`, form({client_id: options.clientId, scope}));
  const device = (await started.json().catch(() => ({}))) as DeviceReply & TokenReply;
  if (!started.ok || !device.device_code || !device.user_code) throw signInError(device, started.status, context);
  options.onPrompt({
    userCode: device.user_code,
    verificationUri: device.verification_uri ?? 'https://microsoft.com/devicelogin',
    message: device.message ?? `Open ${device.verification_uri} and enter the code ${device.user_code}.`,
    expiresInSeconds: device.expires_in ?? 900,
  });

  let interval = Math.max(1, device.interval ?? 5) * 1000;
  const deadline = deps.now() + (device.expires_in ?? 900) * 1000;
  for (;;) {
    await deps.sleep(interval);
    if (deps.now() > deadline) throw new StorageError('The sign-in code expired before the sign-in was finished (it lasts 15 minutes). Run the command again.', {reason: 'device-code-expired'});
    let response: Response;
    try {
      response = await deps.fetch(`${base}/token`, form({grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: options.clientId, device_code: device.device_code}));
    } catch {
      // A dropped connection while waiting: ask again.
      continue;
    }
    const reply = (await response.json().catch(() => ({}))) as TokenReply;
    if (response.ok && reply.access_token) {
      if (!reply.refresh_token) {
        throw new StorageError('Microsoft signed you in but handed out no refresh token, so the jobs could not stay signed in. The offline_access permission is missing from the request or was not granted; run the command again and accept every permission.', {reason: 'no-refresh-token'});
      }
      return {refreshToken: reply.refresh_token, accessToken: reply.access_token, scope: reply.scope ?? scope};
    }
    switch (reply.error) {
      case 'authorization_pending':
        continue;
      case 'slow_down':
        interval += 5_000;
        continue;
      case 'authorization_declined':
        throw new StorageError('The sign-in was declined on the Microsoft page. Run the command again and accept the permissions to use your files.', {reason: 'device-code-declined'});
      case 'expired_token':
        throw new StorageError('The sign-in code expired before the sign-in was finished (it lasts 15 minutes). Run the command again.', {reason: 'device-code-expired'});
      case 'bad_verification_code':
        throw new StorageError(`Microsoft did not recognise the sign-in session (${redact(reply.error_description ?? '').slice(0, 200)}). Run the command again.`, {reason: 'device-code-unknown'});
      default:
        if (response.status === 429 || response.status >= 500) continue;
        throw signInError(reply, response.status, context);
    }
  }
}
