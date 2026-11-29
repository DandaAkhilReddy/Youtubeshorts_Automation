# OneDrive setup

This is the one-time work that lets the weekly job put the week's videos in your OneDrive and the publish job take the approved ones out again. It takes about 20 minutes. At the end you have:

- an app registration of your own in Microsoft Entra (the "app" the jobs sign in as)
- two GitHub secrets, `ONEDRIVE_CLIENT_ID` and `ONEDRIVE_REFRESH_TOKEN`, and one GitHub variable, `ONEDRIVE_SIGNED_IN`
- a folder `YouTube Shorts` in your OneDrive, with one folder per week inside it

Everything here was checked against Microsoft's documentation on 2026-11-29. Microsoft renames portal screens often; the Azure CLI commands below are the stable way.

**Use your personal Microsoft account, and nothing else.** The channel's OneDrive belongs to one person: the owner's personal Microsoft account (an outlook.com, hotmail.com or live.com address, or any address you signed up to Microsoft with). Use that same personal account for every step on this page: the app registration, the sign-in and the OneDrive. **Never use an employer's account or tenant** (a work or school account, the one your company or university gave you): the videos and a sign-in token would then live under your employer's rules, and their admins can, and should, block or revoke it. The jobs are set up to refuse work and school accounts: `config/channel.json` has `"tenant": "consumers"`, so Microsoft itself accepts only personal accounts at the sign-in.

## Contents

1. [How the jobs sign in](#1-how-the-jobs-sign-in)
2. [Register the app with the Azure CLI](#2-register-the-app-with-the-azure-cli)
3. [Sign in once](#3-sign-in-once)
4. [Store the secrets in GitHub](#4-store-the-secrets-in-github)
5. [Check it](#5-check-it)
6. [Renewing the sign-in (every 80 days)](#6-renewing-the-sign-in-every-80-days)
7. [App-only sign-in (not for a personal OneDrive)](#7-app-only-sign-in-not-for-a-personal-onedrive)
8. [Without OneDrive](#8-without-onedrive)
9. [Errors and what to do](#9-errors-and-what-to-do)
10. [Reference](#10-reference)

---

## 1. How the jobs sign in

You sign in once, on your own computer, with your personal Microsoft account. That gives a refresh token, which the jobs keep as a GitHub secret and use to open your OneDrive on every run.

| | |
| --- | --- |
| Account | Your personal Microsoft account: the one whose OneDrive gets the videos |
| What you store | A refresh token from a one-time sign-in, and the app's id |
| Maintenance | **Sign in again every 80 days** (section 6) |
| Permission | `Files.ReadWrite`: the files of the account that signed in, nothing else |

`config/channel.json` says which storage and sign-in the jobs use:

```json
"storage": {
  "backend": "onedrive",
  "root": "YouTube Shorts",
  "localDir": "out/storage",
  "onedrive": {"auth": "delegated", "tenant": "consumers", "drive": "me"}
}
```

`"tenant": "consumers"` lets only personal Microsoft accounts sign in. Leave it as it is.

## 2. Register the app with the Azure CLI

You need the Azure CLI (`az`, version 2.60 or newer; `az upgrade` updates it). [Azure Cloud Shell](https://shell.azure.com) (choose Bash) has `az` already installed.

An app registration lives in a directory (a "tenant"). Your personal account needs one of its own: the one that comes with any Azure account you create with it. If you have never used Azure with your personal account, create a free Azure account at <https://azure.microsoft.com/free> with that same personal address. An app registration costs nothing.

Sign in with **your personal account** and check where you are:

```bash
az login --allow-no-subscriptions
az account show --query "{tenant: tenantId, signedInAs: user.name}" -o table
```

`signedInAs` must be your personal address. If it shows your work or school address, or the tenant belongs to your employer, run `az logout`, then sign in again choosing your personal account (`az login --tenant <the tenant id of your own directory>` if you have several).

Create the app. It is a public client (an app that runs on your computer and in GitHub Actions and keeps no secret), and personal Microsoft accounts can sign in to it:

```bash
APP_ID=$(az ad app create \
  --display-name "YouTube Shorts storage" \
  --sign-in-audience AzureADandPersonalMicrosoftAccount \
  --requested-access-token-version 2 \
  --is-fallback-public-client true \
  --query appId -o tsv)
echo "$APP_ID"
```

`--is-fallback-public-client true` is the "Allow public client flows" switch: the device-code sign-in and its refresh token need it. `--requested-access-token-version 2` is required by Microsoft for any app that personal accounts can sign in to. (On an older `az` that does not know `--requested-access-token-version`, run `az upgrade`.)

Declare the two permissions the jobs ask for, looked up by name so no id can be mistyped:

```bash
GRAPH=00000003-0000-0000-c000-000000000000
FILES=$(az ad sp show --id $GRAPH --query "oauth2PermissionScopes[?value=='Files.ReadWrite'].id | [0]" -o tsv)
OFFLINE=$(az ad sp show --id $GRAPH --query "oauth2PermissionScopes[?value=='offline_access'].id | [0]" -o tsv)
az ad app permission add --id "$APP_ID" --api $GRAPH --api-permissions "$FILES=Scope" "$OFFLINE=Scope"
```

- `Files.ReadWrite`: read and write the files of the account that signs in, nothing else.
- `offline_access`: lets the jobs stay signed in with a refresh token.

You will be asked to agree to both when you sign in (step 3). Nothing needs an admin's consent.

Keep the value of `$APP_ID`: it is the `ONEDRIVE_CLIENT_ID`.

## 3. Sign in once

On your own computer, in this repository (`npm ci` done):

```bash
npx tsx scripts/onedrive-auth.ts --client-id <the APP_ID from step 2>
```

1. The script prints a short code and the address `https://microsoft.com/devicelogin`. Open that address on your phone or any browser, enter the code.
2. Sign in with **your personal Microsoft account**, the one whose OneDrive the videos go to. Microsoft asks you to sign in a second time; that is how this kind of sign-in works for personal accounts. A work or school account is refused here, because the sign-in accepts personal accounts only.
3. You see "YouTube Shorts storage" asking to read and write your files and to keep access. If the app is marked unverified, that is because it is your own new app. Accept.
4. Back in the terminal the script checks that it can write to your OneDrive, makes the `YouTube Shorts` folder, and prints:

```
Connected. OneDrive of <your name> (personal, ...): folder "YouTube Shorts" is ready, 4.2 GB free.

Refresh token. Treat it like a password: it is shown once and saved nowhere.

  M.C5xx_BAY.0.U....

What to do with it, on GitHub > your repository > Settings > Secrets and variables > Actions:
  ...
       ONEDRIVE_SIGNED_IN       2026-11-29
```

The first line must say `personal`. If it says `business`, you signed in with a work or school account: the script then shows no token. Sign in again with your personal account.

Things to know:

- The script writes nothing to disk. Close the terminal before copying the token and you sign in again.
- It refuses to run when its output is redirected or piped, and in CI, because the last thing it prints is the token.
- To skip `--client-id`, put `ONEDRIVE_CLIENT_ID=...` in `.env` (which git ignores).

## 4. Store the secrets in GitHub

GitHub > your repository > **Settings** > **Secrets and variables** > **Actions**.

On the **Secrets** tab, **New repository secret**, twice:

| Name | Value |
| --- | --- |
| `ONEDRIVE_CLIENT_ID` | The app id from step 2 |
| `ONEDRIVE_REFRESH_TOKEN` | The token the script printed |

On the **Variables** tab, **New repository variable**:

| Name | Value |
| --- | --- |
| `ONEDRIVE_SIGNED_IN` | The date the script printed, for example `2026-11-29` |

The variable is not a secret: it is the date of the sign-in, so the jobs can warn you before it runs out (section 6). With the GitHub CLI the same is `gh secret set ONEDRIVE_REFRESH_TOKEN` (it asks for the value) and `gh variable set ONEDRIVE_SIGNED_IN --body 2026-11-29`.

Never commit these values, put them in `config/channel.json`, or paste them into a chat or an issue. For runs on your own computer the same names go into `.env`.

## 5. Check it

On your computer, with the three values in `.env`:

```bash
npm run yts -- storage
```

It prints the owner of the OneDrive, whether it is a personal or a business one (it must be personal), that the root folder is ready, and how long the sign-in has left. On GitHub, start **Actions** > **Weekly Shorts** > **Run workflow** with **Free preview** switched on: it makes previews without a voice and stores nothing, and shows that the workflow runs. A first real week is the same without the switches.

## 6. Renewing the sign-in (every 80 days)

What Microsoft documents about refresh tokens (Microsoft identity platform, "Refresh tokens", read 2026-11-29):

- A refresh token of this kind of app lives **90 days**.
- Every time it is used, Microsoft hands back a **new** refresh token. The old one is not revoked by that: it keeps working until its own 90 days are up.
- A refresh token can be revoked earlier: when the account's password is changed, or when you remove the app's access.

What that means here: the token stored as `ONEDRIVE_REFRESH_TOKEN` is never replaced by the newer ones Microsoft hands out during a run (a workflow cannot rewrite its own secrets without a far more powerful token). So the stored one runs out **about 90 days after you ran the script**, however often the jobs use it, and earlier if you change your password.

So:

1. **Sign in again every 80 days.** Put a reminder in your calendar for 80 days after the date the script printed. The script itself prints the date to renew by.
2. With `ONEDRIVE_SIGNED_IN` set, every weekly and publish run writes a warning from two weeks before the end, the week's `README.txt` in OneDrive says it too, and `npm run yts -- week status` shows it. From a week before the end, the weekly run is marked failed (with the week made as usual), so that GitHub emails you.
3. To renew: run step 3 again with your personal account, replace the `ONEDRIVE_REFRESH_TOKEN` secret, and set `ONEDRIVE_SIGNED_IN` to the new date. Nothing else changes.

If it does run out, nothing bad happens to your channels: the weekly job stops before it spends any voice credits, and the publish job stops before it uploads anything, both with a message that says `AADSTS700082` (expired) or `AADSTS50173` (password changed) and these renewal steps. Approved videos whose time passes while the sign-in is dead are missed, not posted late, so renew on time.

## 7. App-only sign-in (not for a personal OneDrive)

This section does not apply to the channel's setup. Microsoft does not let an app sign in as itself to a personal OneDrive: app-only sign-in works only for OneDrive for Business or SharePoint in a Microsoft 365 tenant. It is kept here in case the channel ever moves to a Microsoft 365 tenant of **its own** (for its own domain), never an employer's. With a federated credential there is no secret anywhere and nothing expires.

Create the app in that tenant, give it Graph's `Files.ReadWrite.All` application permission and an admin's consent:

```bash
az login --tenant <the channel's own tenant id>
APP_ID=$(az ad app create --display-name "YouTube Shorts storage (app)" --sign-in-audience AzureADMyOrg --query appId -o tsv)
az ad sp create --id "$APP_ID"
GRAPH=00000003-0000-0000-c000-000000000000
FILES_ALL=$(az ad sp show --id $GRAPH --query "appRoles[?value=='Files.ReadWrite.All'].id | [0]" -o tsv)
az ad app permission add --id "$APP_ID" --api $GRAPH --api-permissions "$FILES_ALL=Role"
az ad app permission admin-consent --id "$APP_ID"
```

`Files.ReadWrite.All` as an application permission reaches the files of **every** user of that tenant. In a tenant only you use that is your own files. If others use it, use `Sites.Selected` instead and grant the app write access to one site only (Microsoft's "Sites.Selected" documentation shows the grant); the drive in `config/channel.json` must then be that site's, `sites/<site id>` or `drives/<drive id>`, because `Sites.Selected` does not reach a user's OneDrive by `users/<name>`.

Then one of:

- **No secret.** A federated credential for this repository's default branch. Replace `OWNER/REPO` and `main`:

  ```bash
  az ad app federated-credential create --id "$APP_ID" --parameters '{
    "name": "github-default-branch",
    "issuer": "https://token.actions.githubusercontent.com",
    "subject": "repo:OWNER/REPO:ref:refs/heads/main",
    "audiences": ["api://AzureADTokenExchange"]
  }'
  ```

  The workflows must then be allowed to ask GitHub for that token: add `id-token: write` under `permissions:` in `.github/workflows/weekly.yml` and `publish.yml`. They do not have it by default, because the personal-account setup does not need it. Runs from other branches are refused by Entra, which is what you want.

- **A client secret.** `az ad app credential reset --id "$APP_ID" --display-name github-actions --years 1 --query password -o tsv` prints it once. Store it as `ONEDRIVE_CLIENT_SECRET`, and renew it before the year is up with the same command plus `--append`.

Store the secrets `ONEDRIVE_CLIENT_ID` (`$APP_ID`) and `ONEDRIVE_TENANT_ID` (`az account show --query tenantId -o tsv`), and tell the jobs whose OneDrive to use. In `config/channel.json`:

```json
"onedrive": {"auth": "app", "tenant": "consumers", "drive": "users/you@yourdomain.com"}
```

(`ONEDRIVE_TENANT_ID` takes the place of `tenant`.) To keep your address out of the repository, leave `drive` as it is and set the repository variable `ONEDRIVE_DRIVE` to `users/you@yourdomain.com`. The user's OneDrive must exist (sign in to OneDrive once in a browser) before an app can write to it.

## 8. Without OneDrive

With `"backend": "local"` the same folders are made under `localDir` (default `out/storage`) on the machine that runs the job. On your own computer, point `localDir` at a folder the OneDrive app syncs and you get OneDrive without any sign-in, for runs on that computer. In GitHub Actions a local folder disappears with the runner, so use OneDrive there.

## 9. Errors and what to do

| You see | Meaning | Do this |
| --- | --- | --- |
| `ONEDRIVE_CLIENT_ID, ONEDRIVE_REFRESH_TOKEN are not set` | The secrets are missing where the job runs | Section 4 |
| `invalid_grant AADSTS700082`, "has expired" | The stored sign-in is 90 days old | Sign in again (section 6) |
| `AADSTS50173`, "password ... was changed" | A password change cancelled the sign-in | Sign in again (section 6) |
| `AADSTS50076` / `50079`, "extra verification step" | The account now needs multi-factor at sign-in | Sign in again (section 6) |
| `AADSTS7000218`, "does not allow public client flows" | The app is not a public client | `az ad app update --id <app id> --is-fallback-public-client true` |
| `AADSTS700016`, "is not known in the ... directory" | Wrong `ONEDRIVE_CLIENT_ID` | Check the id |
| `AADSTS50020` / `500200`, "This kind of account cannot sign in" | A personal account and an app registered for work accounts only | `az ad app update --id <app id> --sign-in-audience AzureADandPersonalMicrosoftAccount` (after `--requested-access-token-version 2`) |
| The sign-in page refuses your account, or the script says the OneDrive is `business` | You used a work or school account | Sign in with your personal Microsoft account |
| `403 accessDenied` | The sign-in may not write there | Sign in again and accept the permission |
| `507` / `quotaLimitReached` | The OneDrive is full | Empty the recycle bin; delete the `Posted` folders of old weeks |
| "Could not reach OneDrive ... This looks temporary" | Network or Microsoft trouble after six tries | Run the job again; it continues where it stopped |
| `AADSTS7000215` / `7000222`, `AADSTS700213` | App-only only (section 7): a wrong or expired client secret, or a federated credential that does not match the run | Section 7 |

## 10. Reference

**Commands**

```bash
npx tsx scripts/onedrive-auth.ts [--client-id <id>]   # one-time sign-in with your personal account, on your own computer
npm run yts -- storage                                # check the storage and the sign-in's age
```

**Secrets:** `ONEDRIVE_CLIENT_ID`, `ONEDRIVE_REFRESH_TOKEN`. **Variable:** `ONEDRIVE_SIGNED_IN`. (App-only, section 7: `ONEDRIVE_TENANT_ID`, and `ONEDRIVE_CLIENT_SECRET` or a federated credential; variable `ONEDRIVE_DRIVE`.)

**Network.** The jobs talk to `login.microsoftonline.com` (sign-in), `graph.microsoft.com` (files), and the upload and download addresses Graph hands out (`*.1drv.com` for a personal OneDrive). GitHub-hosted runners reach all of them.

**What the jobs keep in the folder.** One folder per week, and while a publish run is going, a small file in `.publish-lock`: it keeps two publish runs (one on GitHub, one on a computer) from uploading at the same time. Leave it alone; a run removes its own file when it ends, and one left by a run that died expires after 30 minutes.

**How files are moved** (Microsoft Graph v1.0): folders are made one level at a time with `conflictBehavior: fail`, so an existing folder is never replaced or duplicated; files up to 4 MiB go up in one request; videos go up in an upload session, in fragments of 5 MiB (a multiple of the required 320 KiB), sent in order and without the access token, and a fragment that fails is sent again from the byte the session says it expects; a folder's listing is read page by page; a move is a change of the file's parent; throttling (429, 503) is waited out for as long as `Retry-After` says.

**Sources (read on 2026-11-29)**

- Refresh tokens (lifetime, rotation, revocation): <https://learn.microsoft.com/entra/identity-platform/refresh-tokens>
- Device authorization grant (`/consumers` for personal accounts): <https://learn.microsoft.com/entra/identity-platform/v2-oauth2-device-code>
- Upload sessions: <https://learn.microsoft.com/graph/api/driveitem-createuploadsession>
- Simple upload: <https://learn.microsoft.com/graph/api/driveitem-put-content>
- Create folder: <https://learn.microsoft.com/graph/api/driveitem-post-children>
- List children and paging: <https://learn.microsoft.com/graph/api/driveitem-list-children>
- Move: <https://learn.microsoft.com/graph/api/driveitem-move>
- `az ad app`: <https://learn.microsoft.com/cli/azure/ad/app>
