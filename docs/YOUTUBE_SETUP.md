# YouTube setup

This is the one-time work that lets the daily job upload to your three channels without you. It takes about 45 minutes, most of it clicking through Google Cloud. At the end you have:

- five secrets in GitHub: `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN_EN`, `YT_REFRESH_TOKEN_HI`, `YT_REFRESH_TOKEN_TE`
- the three channel ids filled into `config/channel.json`
- uploads arriving as **private** until you decide to switch them to public

Until the channel ids are filled in, the uploader only accepts private uploads. It refuses to publish or schedule a video for a channel it cannot identify.

Everything here was checked against Google's documentation on 2026-11-28. Several rules changed during 2026, so older blog posts and videos about "YouTube API upload" are often wrong; where that matters it is pointed out. Where Google does not document something, this guide says so instead of guessing.

Google renames its console screens often. If a button label differs from what is written here, the section names (**Audience**, **Clients**, **Library**) are the stable part.

## Contents

1. [Before you start: accounts and channels](#1-before-you-start-accounts-and-channels)
2. [Create the Google Cloud project and enable the API](#2-create-the-google-cloud-project-and-enable-the-api)
3. [The consent screen: which user type](#3-the-consent-screen-which-user-type)
4. [Create the Desktop client](#4-create-the-desktop-client)
5. [Verify each channel by phone](#5-verify-each-channel-by-phone)
6. [Run the auth script once per channel](#6-run-the-auth-script-once-per-channel)
7. [Store the secrets in GitHub](#7-store-the-secrets-in-github)
8. [Fill in config/channel.json](#8-fill-in-configchanneljson)
9. [Turn off automatic dubbing](#9-turn-off-automatic-dubbing)
10. [First upload, and going from private to public](#10-first-upload-and-going-from-private-to-public)
11. [Quotas and limits](#11-quotas-and-limits)
12. [When a token dies](#12-when-a-token-dies)
13. [Staying on the right side of YouTube's policies](#13-staying-on-the-right-side-of-youtubes-policies)
14. [Error messages and what to do](#14-error-messages-and-what-to-do)
15. [Reference](#15-reference)

---

## 1. Before you start: accounts and channels

**Use one Google Account that owns all three channels.** Sign in to YouTube with it, open <https://www.youtube.com/channel_switcher>, and create the English, Hindi and Telugu channels there if they do not exist yet. The reasons for one account:

- Every token is created by signing in as the account that owns the channel. One account means one sign-in to remember.
- YouTube's developer policies allow exactly one Cloud project per application. You cannot work around account boundaries by making a project per account.

Two things to know:

- **Creating a second and third channel is an "Advanced feature".** YouTube's feature table lists "Add additional channels to your account" under features that need either some channel history or ID/video verification. If the channel switcher will not let you create another channel, go to YouTube Studio > Settings > Channel > Feature eligibility and complete the verification it offers.
- **The channels can instead belong to different Google Accounts.** That works, but it limits your choice in step 3 (only "External" is possible), and each account signs in separately in step 6.

### Do you want three channels at all?

The pipeline is built for one channel per language, and this guide assumes that. You should still know the alternative before you commit:

- YouTube's own answer to "same video, several languages" is **multi-language audio**: one video, several audio tracks. It needs Advanced features and can only be added by hand in Studio on a computer. There is no API for it, so the daily job cannot use it.
- **One channel with three playlists** also works with this pipeline as it is: run the auth script once, store the same token under all three `YT_REFRESH_TOKEN_*` names, and put the same channel id in all three places in the config. Each language still gets its own playlist.
- Three channels means three refresh tokens, three phone verifications, and three places where a policy strike can land. See [section 13](#13-staying-on-the-right-side-of-youtubes-policies) for what YouTube says about groups of similar channels.

## 2. Create the Google Cloud project and enable the API

Sign in to <https://console.cloud.google.com> with the Google Account from step 1.

1. Click the project name at the top of the page, then **New project**.
2. Name it something you will recognise, for example `system-design-shorts`. Leave "Organization" as it is. Click **Create**, wait a few seconds, and select the new project in the same menu.
3. Open the menu (top left) > **APIs & Services** > **Library**.
4. Search for `YouTube Data API v3`, open it, click **Enable**.

Use this one project for everything. Do not create a second project "for testing": the policy is one project per application, and each project has its own quota that Google can take away if the project sits unused for 90 days.

You do not need billing, an API key, or a service account. YouTube does not accept service accounts at all.

## 3. The consent screen: which user type

Open the menu > **Google Auth Platform** and click **Get started**. Google asks for an app name (anything, for example `Shorts uploader`), a support email (yours), and then the **audience**, also called the user type. This choice matters and one of the options cannot be undone.

| User type | What Google documents | What it means for you |
| --- | --- | --- |
| **Personal** | No verification, no "unverified app" warning, refresh tokens do not expire after 7 days, no user cap. Only the Google Account that created the project can sign in; anyone else gets `client_user_mismatch`, even project owners. **It is a one-time choice and cannot be converted.** | The simplest option if it works for your channels. See the open question below. |
| **External, published ("In production")** | Refresh tokens do not expire after 7 days. Until Google verifies the app, the sign-in shows a "Google hasn't verified this app" warning and at most 100 Google Accounts can ever sign in. Google lists personal-use apps with fewer than 100 users as exempt from verification. | Works for any Google Account. You click through one warning per channel in step 6, once. You never need verification. |
| **External, "Testing"** | Refresh tokens **expire 7 days after you sign in**. | Never leave the app in this state. The daily job would stop after a week. New External apps start here, so you must publish (below). |

**What is not documented.** When one Google Account owns several channels, the additional ones are normally "Brand Account" channels. Google's documentation says a Brand Account can sign in to an app in *Testing* if a listed test user manages it. It says nothing either way about Brand Accounts and *Personal*. It also does not describe the step where you pick which channel a token is for; in practice Google shows a list of your channels after you choose the account, and the token belongs to the one you pick. The auth script in step 6 prints which channel each token landed on, so you never have to trust this blindly.

**Recommendation for three channels: choose External, then publish it.** It is the mode with no documented restriction on who signs in, and its only cost is a warning screen you click through three times, once. Personal is a one-way door whose behaviour with Brand Account channels nobody has written down; if it turned out not to work you would have to delete the project and start again, because Personal cannot be converted and you may not keep two projects.

Choose **Personal** only if you run a single channel that is the main channel of your own Google Account (the "one channel, three playlists" setup from step 1).

### If you chose External

1. Finish the wizard (contact email, agree to the policy, **Create**).
2. Open **Google Auth Platform** > **Audience**.
3. Under "Publishing status" it says **Testing**. Click **Publish app** and confirm. It must now say **In production**.
4. Ignore the offers to "prepare for verification". You do not need it.

### If you chose Personal

Finish the wizard. There is nothing to publish. Direct link to this setup: <https://console.cloud.google.com/auth/overview/personal>.

## 4. Create the Desktop client

1. **Google Auth Platform** > **Clients** > **Create client**.
2. Application type: **Desktop app**. Name: anything, for example `uploader`. Click **Create**.
3. A box shows the **Client ID** and the **Client secret**. Copy both now into your password manager.

**The secret is shown only at this moment.** Google no longer lets you view it later. If you lose it, open the client, add a new secret, and update `YT_CLIENT_SECRET`. Tokens belong to the client rather than to one secret, so the three refresh tokens should keep working; if the job reports `invalid_grant` afterwards, repeat step 6. If you create a whole new client instead, step 6 has to be repeated for all three channels.

Do not download the JSON file into this repository. If you do download it, keep it outside the project folder. (`.gitignore` blocks `client_secret*.json` as a safety net, not as a place to keep it.)

## 5. Verify each channel by phone

Do this for each of the three channels: switch to the channel in YouTube, then open <https://www.youtube.com/verify> and enter the code Google sends to your phone.

Why it matters:

- Channels that are not verified get a lower daily upload limit.
- Custom thumbnails need a verified channel.

## 6. Run the auth script once per channel

This step creates the refresh token: the long-lived key that lets the daily job upload to one channel. It has to run **on your own computer**, because Google sends your browser back to a port on the same machine. It cannot run in GitHub Actions or in a Claude Code cloud session.

You need Node.js 22 or newer and this repository:

```bash
git clone <your repository URL>
cd Youtubeshorts_Automation
npm ci
```

Then, for the English channel:

```bash
npx tsx scripts/youtube-auth.ts --language en
```

What happens:

1. The script asks for the Client ID and the Client secret from step 4. The secret is not shown while you type or paste it. (To skip the questions, set `YT_CLIENT_ID` and `YT_CLIENT_SECRET` in your shell or in a `.env` file first. `.env` is ignored by git.)
2. It prints a long link starting with `https://accounts.google.com/`. Open it in a browser on the same computer.
3. Google asks which account to use, every time, even if you are already signed in. Choose the Google Account that owns the channel.
4. If Google shows a list of channels, **pick the English channel**. This is the step where the three runs differ; the two after it look the same each time.
5. If you chose External in step 3, you now see "Google hasn't verified this app". Click **Advanced**, then **Go to Shorts uploader (unsafe)**. This is your own app; the warning is about apps from strangers.
6. Google lists one permission, about your YouTube videos, comments and captions. Leave it ticked and click **Continue** / **Allow**. The wording is broad and mentions deleting; that is how Google describes the only permission that can add captions. The uploader never deletes or edits existing videos.
7. The browser shows "Connected". Back in the terminal the script prints:

```
Connected.

  Channel      <the channel's name>
  Channel id   UCxxxxxxxxxxxxxxxxxxxxxx
  Language     English (en)

Refresh token. Treat it like a password: it is shown once and saved nowhere.

  1//0g...
```

**Check the channel name.** If it is not the English channel, do not store the token. Run the command again and pick the right channel.

Copy the token and the channel id (you need both in the next two steps), then repeat for the other two channels:

```bash
npx tsx scripts/youtube-auth.ts --language hi
npx tsx scripts/youtube-auth.ts --language te
```

Things to know:

- The script writes nothing to disk. If you close the terminal before copying the token, run it again.
- The script asks for a single permission scope, `youtube.force-ssl`. It covers uploading, captions and playlists. The narrower `youtube.upload` scope cannot add captions.
- Do not run it more often than needed. Google keeps at most 100 live refresh tokens per account for one client and silently cancels the oldest when you go over. A few extra runs are harmless; a script that re-runs it daily is not.
- Run it directly in a terminal window. It refuses to start if its output is redirected to a file or piped into another program, because the last thing it prints is the token.
- If the script says the port is busy, run it again without `--port`.
- If the browser shows a Google error page instead of the consent screen, the terminal keeps waiting: press Ctrl+C. `invalid_client` on that page means the Client ID was pasted wrong. `redirect_uri_mismatch` means the client from step 4 is not of type **Desktop app**; create a new one with that type.
- If Google says `client_user_mismatch`, you chose Personal in step 3 and are signed in as a different Google Account than the one that created the project.
- If the script says Google did not accept the sign-in code, run it again and finish the consent screen in one go. The code works once and only for a few minutes.
- If the script says the channel could not be read, it does not show the token. The message says why; the usual cause is that the YouTube Data API is not enabled yet (step 2). Fix that and run it again.

## 7. Store the secrets in GitHub

On GitHub open your repository > **Settings** > **Secrets and variables** > **Actions** > **New repository secret**. Create these five, with exactly these names:

| Name | Value |
| --- | --- |
| `YT_CLIENT_ID` | Client ID from step 4 |
| `YT_CLIENT_SECRET` | Client secret from step 4 |
| `YT_REFRESH_TOKEN_EN` | Token printed by `--language en` |
| `YT_REFRESH_TOKEN_HI` | Token printed by `--language hi` |
| `YT_REFRESH_TOKEN_TE` | Token printed by `--language te` |

Paste each value without quotes and without a line break at the end. (The uploader trims stray spaces and line breaks, but it cannot fix a token pasted into the wrong box.)

Never commit any of these values, put them in `config/channel.json`, or paste them into a chat or an issue. If one leaks, see [section 12](#12-when-a-token-dies) for how to cancel it.

For a run on your own computer, the same five names go into the `.env` file in the project folder, one `NAME=value` per line.

## 8. Fill in config/channel.json

Open `config/channel.json` and find the `youtube` block:

```json
"youtube": {
  "privacyStatus": "private",
  "publishAfterHours": null,
  "categoryId": "27",
  "containsSyntheticMedia": false,
  "notifySubscribers": true,
  "uploadCaptions": true,
  "channels": {
    "en": {"channelId": "UC...", "playlistId": "PL...", "handle": "@yourchannel"},
    "hi": {"channelId": "UC...", "playlistId": "PL...", "handle": "@yourchannel-hindi"},
    "te": {"channelId": "UC...", "playlistId": "PL...", "handle": "@yourchannel-telugu"}
  }
}
```

| Field | What to put | Why |
| --- | --- | --- |
| `channels.<language>.channelId` | The "Channel id" the auth script printed for that language. Starts with `UC`. | **This is the safety lock.** Before every upload the uploader asks YouTube which channel the token belongs to and refuses if it is not this one. Without it, a token stored under the wrong secret name would publish Hindi videos on the English channel. While it is `null`, only plain private uploads go through (with a warning that names the id to fill in); public, unlisted and scheduled uploads are refused. |
| `channels.<language>.playlistId` | Optional. In YouTube Studio for that channel: Content > Playlists > New playlist. Open the playlist; the id is the part of the address after `list=`. Starts with `PL`. | Every upload in that language is added to it. A series playlist is also what makes the videos read as a series. `null` skips it. |
| `channels.<language>.handle` | The channel's handle, for example `@systemdesign59`. | Shown on the end card of the video. |
| `privacyStatus` | `"private"` to begin with. Later `"public"` or `"unlisted"`. | See [section 10](#10-first-upload-and-going-from-private-to-public). The uploader refuses to run if this is missing or misspelt, because YouTube now treats a missing value as **public**. |
| `publishAfterHours` | `null` to begin with. Later a number of hours, for example `6` (minimum `0.25`). | Only used while `privacyStatus` is `"private"`. Each upload is then scheduled: YouTube makes it public by itself that many hours after the upload. `null` means the video stays private until you publish it by hand. The line must stay in the file; the config is rejected if it is missing. |
| `categoryId` | `"27"` (Education) or `"28"` (Science & Technology). | These ids come from community lists; Google publishes no table. If YouTube answers `invalidCategoryId`, the error message tells you where to look up the ids for your country. |
| `containsSyntheticMedia` | `false` for a stock text-to-speech voice over animated diagrams. | YouTube requires the "altered or synthetic content" label for *realistic* synthetic content. It lists animation and AI-assisted scripts as not needing it; a stock synthetic voice is in neither list, so `false` is a reading of the rule, not a quote from it. Set it to `true` if you ever use AI-generated music or realistic generated footage. A cloned voice of a real person (your own, for example) is labelled without this setting: mark that voice `"clone": true` in `voice` (README, "Your own voice"), and every video narrated in it is uploaded with the label whatever this field says; the uploader refuses such a video if its request leaves the label out. Labelling does not reduce reach. |
| `notifySubscribers` | `true` or `false`. | Whether subscribers get a notification for each upload. With one Short a day either is reasonable. |
| `uploadCaptions` | `true` | Uploads the subtitle file as a real caption track in the video's language. Costs 400 quota units per video, which fits (section 11). |

The uploader also sets, on every video, without a config field: "not made for kids", "no paid product placement", and the video's language (`en`, `hi` or `te`). None of these has a safe default: since 16 November 2026 YouTube no longer treats a missing paid-placement answer as "no", and a missing audience answer falls back to whatever the channel default happens to be. If one of your videos ever is a paid promotion, declare that by hand on the video in YouTube Studio; the uploader always says "no".

## 9. Turn off automatic dubbing

YouTube now dubs new uploads automatically for eligible channels, and it is on by default. An English Short can get machine-made Hindi and Telugu audio tracks, which would compete with your own Hindi and Telugu videos and sound nothing like them. (The other direction is narrower: Hindi originals are dubbed only into Bengali and English, Telugu originals only into English.)

There is no API for this setting. For **each channel**:

1. YouTube Studio > **Settings** > **Channel** > **Advanced settings**.
2. Untick **Allow automatic dubbing**. Save.

While you are in Settings, open **Upload defaults** > **Advanced settings** and set **Video language** to the channel's language. The uploader sends the language with each video, but Google does not document whether the spoken-language field is honoured on upload; if it is not, the uploader's result carries a warning that says so, and this channel default covers it.

## 10. First upload, and going from private to public

Keep `"privacyStatus": "private"` for the first runs.

1. Run the daily job by hand (GitHub > Actions > **Daily Shorts** > **Run workflow**), or locally upload one video you have already produced:
   ```bash
   npm run yts -- upload load-balancing --language en --yes
   ```
2. Open YouTube Studio for each channel and check the new video: it is vertical and listed under Shorts, the title and description read correctly in that language, subtitles are present, it is in the playlist, and the audience is "not made for kids".
3. Read the warnings in the job log. They are written to be acted on. Each starts with the language, as in `[hi] upload warning: ...`, and before anything is produced the log says where each language will go: `[hi] uploads go to "<channel title>" (<channel id>)`.

What the uploader does on every run, so you know what the log lines mean:

1. Checks the request before sending anything: privacy present, title within 100 characters, description within 5000 bytes, file exists.
2. Asks YouTube which channel the token belongs to, and stops if it is not the one in the config. If the config has no channel id for that language, it stops unless the upload is plain private.
3. Looks at the channel's recent uploads for a video with **exactly the same title** (one marked as another language does not count). If there is one, it does not upload again; it reports that video instead. This is what makes a re-run safe after a crash. To replace a video, delete it in Studio first, then run the upload again.
4. Uploads. If the upload fails in a way that proves nothing arrived, it tries again, three times at most. If the connection drops or YouTube answers with a server error, it does not blindly send the file again: it waits 20 seconds and looks for the video on the channel. Found: it carries on with that video. Not found after a dropped connection: it stops with `upload-outcome-unknown`, and the next run looks again before uploading.
5. Reads the video back and fails loudly if YouTube rejected it, stored a different visibility than requested, or reports it on a different channel. It watches processing for up to a minute to catch "duplicate" and "damaged file" rejections.
6. Adds captions and the playlist entry. If either fails, the upload still counts and you get a warning.

### Switching to public

**In review mode (`"mode": "review"`, the default)** none of this section's settings are used: the publish job uploads each video you approved as private with its slot's time as the publish time, and YouTube makes it public then ([WEEKLY_REVIEW.md](WEEKLY_REVIEW.md)). It needs all three `channelId` values (section 8), because a scheduled upload is refused for a channel the config does not name. After each slot's time it looks the video up, and if YouTube left it private the run fails once with what to do, which is the check the last paragraphs below ask you to make by hand. The two ways below are for the daily job (`"mode": "auto"`) and for `npm run yts -- upload`.

First make sure all three `channelId` values are filled in (section 8). Then pick one of two ways:

- **With a review window (recommended).** Leave `privacyStatus` on `"private"` and set `publishAfterHours`, for example to `6`. Each video is uploaded private and YouTube publishes it by itself six hours later. If you watch it and something is wrong, open it in Studio and change the visibility back to Private, or delete it, before the time is up. If you do nothing, it goes public.
- **Immediately.** Change `privacyStatus` to `"public"`. From the next run, videos are public the moment they finish uploading. `publishAfterHours` is ignored in this mode.

Commit the change to `config/channel.json`; the daily job reads the file from the repository.

One thing to watch on the first public run. Until **2 November 2026**, YouTube forced every upload from an unverified API project to private, and the only cure was an audit. That rule was reversed: the API documentation now says no audit is needed to upload public or unlisted videos within the default quota. The reversal is recent, and one Help Center page still describes the old lock. The uploader does not assume: after each upload it reads the video back, and if you asked for public and YouTube stored private, the job fails with a message saying so. If that happens, the video is safe (nobody can see it), and it is a sign that your project is still being held to the old rule. Try to make it public in Studio. Under the old rule YouTube did not allow that for a locked video and offered no appeal; the way out was to upload the file by hand in Studio (the job keeps each video for 14 days under Actions > the run > Artifacts) and to keep `privacyStatus` on `"private"` until the lock is gone.

With the review window, the read-back cannot see this, because private is what was asked for. Check that the first scheduled video really went public at its time.

If you prefer that nothing goes public without you, leave `privacyStatus` on `"private"` and `publishAfterHours` on `null`, and publish by hand in Studio (the video > Visibility > Public). This is slower and is also the strongest of the practices in section 13.

Existing private videos are not changed when you edit the config. Publish those by hand.

## 11. Quotas and limits

There are two separate limits. They have different error messages and different cures.

### The Cloud project's API quota

| Bucket | Daily allowance | What uses it |
| --- | --- | --- |
| Video uploads | 100 calls | One per upload attempt, including failed attempts |
| Everything else | 10,000 units | See below |

One video costs about 460 units: 400 for the caption track, 50 for the playlist entry, and a handful of 1-unit lookups (channel check, duplicate check, read-back). Three videos a day use 3 of the 100 upload calls and under 1,400 of the 10,000 units.

- The quota resets at **midnight Pacific Time**, which is 1:30 pm in India (12:30 pm while the US is on summer time).
- A request that YouTube rejects still costs quota. The uploader checks what it can before sending, and never tries an upload more than three times.
- You do not need the "audit" that older guides mention. It is now only for asking for more quota than the default.
- If a project makes no API calls for 90 days, Google may reduce its quota.

When it runs out you see `quotaExceeded`. Wait for the reset. If it happens with three uploads a day, something is looping: check Google Cloud console > APIs & Services > YouTube Data API v3 > Quotas.

### The channel's own daily upload limit

Each channel has a cap on uploads per day that YouTube does not publish. It counts uploads from the app, Studio and the API together, and depends on the channel's country and history. One Short a day is far below it, but a new unverified channel has the lowest cap, which is one more reason for step 5.

When you hit it you see `uploadLimitExceeded`. Wait 24 hours. More API quota does not help.

## 12. When a token dies

**What you see:** the job fails with `invalid_grant` and a message that the refresh token for one language no longer works.

**Why it happens.** Google cancels a refresh token when:

- you removed the app's access at <https://myaccount.google.com/connections>
- the token was not used for six months
- more than 100 newer tokens were created for the same account and client (the oldest is cancelled without notice)
- the app's publishing status is "Testing" (tokens last 7 days; fix it in step 3)
- access was granted for a limited time and that time has run out (if the consent screen ever offers a duration, pick the one without an end date)

**What to do:**

1. On your own computer: `npx tsx scripts/youtube-auth.ts --language <en|hi|te>` for the language named in the error.
2. Check the channel name it prints.
3. Replace that one GitHub secret (`YT_REFRESH_TOKEN_EN`, `_HI` or `_TE`) with the new token.
4. Run the workflow again. Videos that were already uploaded are found by their title and are not uploaded twice.

The other two channels are not affected.

### `invalid_client`: the client itself is gone or wrong

This means `YT_CLIENT_ID` or `YT_CLIENT_SECRET` is wrong, or the OAuth client was deleted. Google deletes clients that have had no token request for six months (it emails the project owner 30 days before). A deleted client can be restored for about 30 days under **Google Auth Platform** > **Clients**. After that, create a new Desktop client (step 4), update the two client secrets in GitHub, and run step 6 again for all three channels.

A daily job keeps both the client and the tokens in use, so neither six-month timer starts unless the job is switched off for half a year.

### If a token or the client secret leaks

- Token: remove the app at <https://myaccount.google.com/connections> (this cancels every token of that account for this app), then run step 6 again for the affected channels.
- Client secret: **Google Auth Platform** > **Clients** > your client > add a new secret and delete the old one, then update `YT_CLIENT_SECRET`. If the job reports `invalid_grant` afterwards, run step 6 again. A refresh token is useless to anyone without the client secret, so if both leaked, do both.

## 13. Staying on the right side of YouTube's policies

Read this section before the first public upload. It is the part of the project that code cannot guarantee.

### What the policies say

- **Spam policy** (a violation can end in channel termination, not just lost revenue). It prohibits mass-produced content made with automation, described as "using automated tools or AI to churn out high volumes of similar content with minimal changes". Its own example is a channel that reads out an AI-generated script over repetitive AI imagery with the same background music in every video. It also covers groups of channels that post the same kind of content in a coordinated way.
- **Monetisation policy, "inauthentic content"** (renamed in July 2025). Content that is templated, repetitive or mass-produced cannot earn money. The same page says what is allowed: a shared intro and outro, and a series in which each video has its own focus and real educational value. If you use templates or automated tools, "the final product must still demonstrate your creative vision and provide educational or entertainment value".
- **AI disclosure.** Required for realistic altered or synthetic content. Not required for clearly animated content or for AI help with scripts and captions. The spam policy page adds that creators should disclose when content is generated or meaningfully altered with AI.
- **Shorts and music claims.** A Short longer than one minute with any Content ID claim is blocked worldwide. These videos are 59 seconds, which keeps them under that line; keep the music claim-free anyway.

### Where this project is exposed

A naive version of this pipeline is close to the spam policy's example: a daily, automated, AI-scripted video with a synthetic voice and the same layout. Three channels that publish the same concept on the same day in three languages add a second question, and **YouTube does not say either way whether translated versions on sister channels count as repetitive content.** Treat that as an open risk, not as permission.

What works in the project's favour: each video teaches a different concept, the diagram is built for that concept, the narration is written for that language (not machine-dubbed), and the three channels serve three different audiences.

### Practices that keep it that way

1. **You choose the topics.** `content/curriculum.json` is your syllabus. The list that ships in this repository was drafted and cross-checked by Claude as a starting point, which is exactly the kind of wholesale-generated backlog to be careful with: read it, cut and reorder it, and put the key points in your own words before the job runs unattended.
2. **Watch every video before it is public, at least for the first weeks.** Keep `privacyStatus` on `"private"`, watch on your phone, publish by hand. A confident wrong explanation is the fastest way to turn "educational" into "low value". When you do switch to automatic public uploads, still watch each one the same day and take down anything wrong.
3. **Edit the storyboards.** They are plain JSON files in `content/storyboards/`. When the script is flat or the diagram is generic, fix it and render again. Your edits are the "creative vision" the policy asks for.
4. **Vary what the viewer sees and hears.** Use different diagram types across the week (boxes and arrows, sequence, hash ring, logs). The built-in background bed (`audio.music: "pad"`) is generated differently for each topic, but it is the same kind of sound every time; if the videos start to sound alike, set `audio.music` to `"none"` or rotate tracks you own. "Same background music" is named in YouTube's example.
5. **One video per channel per day.** Do not upload a backlog in one burst, and do not post the same language to more than one channel.
6. **Keep each channel distinct.** Its own name, description and handle, in its own language. Say in the channel description that the series is produced with animation software and a synthetic voice.
7. **Be present.** Reply to comments, pin corrections, remove videos that turned out wrong. A channel with a person behind it does not look like a content farm, because it is not one.
8. **Do not copy.** Scripts must be original explanations, not paraphrases of someone else's video or article.
9. **Use the AI label when it applies.** Stock voice over diagrams: `containsSyntheticMedia: false`. AI-generated music or realistic generated footage: `true`. A cloned voice of a real person: mark the voice `"clone": true` in `config/channel.json`, and its videos carry the label automatically.
10. **If one channel gets a warning or a strike, pause all three** and read what YouTube sent before the next upload. Do not let the job keep running into it.

Monetisation is a separate decision by YouTube when a channel applies to the Partner Programme. Following these practices improves the odds; nothing guarantees approval for a series that is largely automated.

## 14. Error messages and what to do

The uploader prints the reason YouTube gave and what to do next. This table is the same information in one place.

| You see | Meaning | Do this |
| --- | --- | --- |
| `YT_... is not set` | A secret is missing where the job runs. | Section 7. |
| `Refusing to upload ... privacyStatus is missing` | The config has no valid `youtube.privacyStatus`. YouTube would publish as public, so the uploader stops. | Set it to `private`, `unlisted` or `public`. |
| `channel-mismatch` / "the token belongs to the channel ..." | The token for this language is for a different channel than the config expects. Nothing was uploaded. | The token is under the wrong secret name, or the wrong channel was picked at sign-in. Run step 6 for that language. |
| `channel-unconfirmed` / "Refusing to upload ... channelId is not set" | You asked for a public, unlisted or scheduled upload, but the config has no channel id for that language, so the uploader cannot tell whether the token is for the right channel. Nothing was uploaded. | The message names the channel the token belongs to. If it is the right one, copy its id into `youtube.channels.<language>.channelId` (section 8) and run again. |
| `invalid_grant` | The refresh token is dead. | Section 12. |
| `invalid_client` | Client id or secret wrong, or the client was deleted. | Section 12. |
| `accessNotConfigured` | The YouTube Data API is not enabled in the project. | Section 2, step 4. Wait a few minutes after enabling. |
| `insufficientPermissions` | The token was created without the YouTube permission. | Run step 6 again and leave the permission ticked. |
| `youtubeSignupRequired` | The Google Account has no YouTube channel. | Create the channel, then step 6. |
| `quotaExceeded` | The project's daily API quota is used up. | Wait for midnight Pacific Time. Section 11. |
| `uploadLimitExceeded` | The channel's own daily upload cap. | Wait 24 hours. Verify the channel (step 5). |
| `invalidCategoryId` | `youtube.categoryId` is not valid for the channel's country. | Try `"27"` or `"28"`; otherwise look the id up with the link in the error. |
| `forbiddenPrivacySetting` | The channel may not use that visibility. | Check the channel for restrictions in Studio. |
| `privacy-mismatch` | The video exists but YouTube stored a different visibility than requested. | Open the Studio link in the message and set the visibility by hand. Section 10. |
| `rejected-duplicate` | YouTube found the same video already on the channel. | Delete the new copy in Studio; keep the earlier one. |
| `rejected-...`, `failed-...` | YouTube rejected or could not process the file. | The message names the reason. Fix, render again, upload again. |
| `upload-outcome-unknown` | The connection dropped or YouTube failed during the upload, and the video could not be found on the channel afterwards. It was not sent a second time. | Run the job again in a few minutes. It picks the video up by its title if it arrived, and uploads it if it did not. |
| `unverified` | The upload went through but the video could not be read back to confirm its visibility. | Open the Studio link in the message and check it. Then run the job again. |
| Warning: "The scheduled publish time ... passed while the video was uploading" | The upload took longer than `publishAfterHours`, so YouTube published the video straight away. | Nothing to fix. Use a longer `publishAfterHours` if you want the review window. |
| Warning: "A video titled ... is already on the channel" | The duplicate check found the video, so nothing was uploaded. | Usually correct after a re-run. To replace the video, delete it in Studio and run again. |
| Warning: "The captions were not added" / "not added to the playlist" | The video is fine; the extra step failed. | Add the `.srt` file in Studio > Subtitles, or add the video to the playlist by hand. Or just run the upload again: it completes what is missing without uploading the video twice. |

## 15. Reference

**Commands**

```bash
npx tsx scripts/youtube-auth.ts --language <en|hi|te>   # one-time sign-in for one channel, on your own computer
npm run yts -- upload <topic> --language <en|hi|te> --yes   # upload one produced video
npm run daily                                           # what the scheduled job runs
```

**Secrets:** `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN_EN`, `YT_REFRESH_TOKEN_HI`, `YT_REFRESH_TOKEN_TE`.

**Network.** The job talks to two Google hosts: `youtube.googleapis.com` (API and uploads) and `oauth2.googleapis.com` (refreshing the access token). If it runs somewhere with an outbound allowlist, both must be on it. `accounts.google.com` is only used by your browser during step 6.

**Limits the uploader enforces before sending**

| Field | Limit |
| --- | --- |
| Title | 100 characters, no `<` or `>` |
| Description | 5000 bytes, no `<` or `>`. Hindi and Telugu letters take 3 bytes each, so about 1,660 letters. |
| Tags | 500 characters for the whole list; the commas between tags count, and a tag containing a space counts 2 extra |

Titles and descriptions that are too long are shortened at a word or syllable boundary and end in "…"; `<` and `>` are replaced with `‹` and `›`; the hashtags and the episode line at the end of the description are always kept.

**Sources (read on 2026-11-28)**

- API revision history: <https://developers.google.com/youtube/v3/revision_history>
- Quota costs: <https://developers.google.com/youtube/v3/determine_quota_cost>
- Audits and quota extensions: <https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits>
- Video resource and its limits: <https://developers.google.com/youtube/v3/docs/videos>
- API errors: <https://developers.google.com/youtube/v3/docs/errors>
- OAuth for installed apps: <https://developers.google.com/youtube/v3/guides/auth/installed-apps>
- Refresh token expiry: <https://developers.google.com/identity/protocols/oauth2>
- User types and publishing status: <https://support.google.com/cloud/answer/15549945>
- OAuth clients, secrets and deletion of unused clients: <https://support.google.com/cloud/answer/15549257>
- Developer policies (one project per application): <https://developers.google.com/youtube/terms/developer-policies>
- Channel feature eligibility and verification: <https://support.google.com/youtube/answer/9890437>
- Automatic dubbing: <https://support.google.com/youtube/answer/15569972>
- Multi-language audio: <https://support.google.com/youtube/answer/13338784>
- Spam, deceptive practices and scams policy: <https://support.google.com/youtube/answer/2801973>
- Channel monetisation policies: <https://support.google.com/youtube/answer/1311392>
- Disclosing altered or synthetic content: <https://support.google.com/youtube/answer/14328491>
- Three-minute Shorts and claims: <https://support.google.com/youtube/answer/15424877>
