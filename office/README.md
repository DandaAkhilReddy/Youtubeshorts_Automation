# The Akhilreddydanda office

A Windows office for the channel: [Munder Difflin](https://github.com/HarnessMD/munder-difflin) runs a team of Claude Code agents, you press one button to record, and [Freefall](https://github.com/walidboulanouar/freefall) looks over your shoulder before you publish.

## What you do each day

1. **Office** (the second account, or claude.ai remote control to "Akhilreddydanda"): tell Akhilreddydanda what you want, and answer the Ask me cards.
2. **Record day** (your account, desktop shortcut): watch the previews it opens, then type `RECORD` (or `GO`, when nothing is left to pay). This is the only step that spends ElevenLabs credits.
3. **Upload** each video from the delivery folders in YouTube Studio. Before you click Publish, open the publish desk and type `/check-upload 1`, then 2, and so on.

The team works ahead of the calendar: day 1 of the series is 23 December 2026, one day is three 3-minute Shorts and one long video, in English and Telugu.

| Agent | Job |
|---|---|
| Akhilreddydanda, the boss | takes your orders, assigns the tasks, keeps the board and Ask me, reports back |
| Story Writer | English storyboards, one story across the three videos |
| Telugu Desk | Telugu narration |
| Fact Desk | research and fact check |
| Art Director | what is on screen |
| Producer | checks, free previews, hands the day off |
| Captions | titles, descriptions, social posts |

You give the orders. Akhilreddydanda, the lead agent, named after the channel, is the office's boss (the app's orchestrator) and never speaks as you: he turns what you tell him into tasks for the other six, puts spending, publishing, deleting and your other decisions on Ask me, and reports back to you.

Their briefs are in `office/agents/` (the boss's is `akhilreddydanda.md`), the shared rules in `office/channel-rules.md`, the schedule (09:07, 13:07, 19:07, while the office is open) in `office/office.json`. The boss's name is `boss.name` in that file, and nowhere else; the app draws him with its own boss face. Seeding again puts a change into the office: with the app closed, `node --import tsx scripts/office.ts seed` in the office's clone, as setup does. (In the app's own "edit agent" box, picking a face also renames the agent after that face: retype the name before you save.)

## Two accounts, so the agents cannot spend or publish

| | Office account (standard user) | Your account |
|---|---|---|
| Holds | Munder Difflin, a clone of the channel on a local branch `office`, a Claude sign-in | your clone with `.env`, OneDrive, git sign-in |
| Does | writes, checks, makes free previews | records, renders, delivers, pushes, checks uploads |
| Never | any ElevenLabs, YouTube, OneDrive or GitHub sign-in | runs code from the office clone |

They share only `%PUBLIC%\Akhilreddydanda`: the office puts a day in `outbox\day-NN`, Record day answers in `inbox\day-NN`. Record day reads that folder as data only: the day's storyboards, photos and captions, checked against their hashes.

Permission prompts stay on in the office. Never pick "bypass permissions" or "auto mode" there.

**The Claude sign-in is the one key the office account holds.** Signed in as you, it reaches what your Claude account reaches: the connectors on claude.ai (mail, drive, calendar), your cloud sessions and scheduled tasks, and through those the ElevenLabs secret of the cloud environment. The office's settings switch all of that off, but they are files in the office account, and a program that misbehaves there could change them or use the sign-in itself. What closes that, strongest first:

1. A Claude account of its own for the office, with no connectors, no cloud environment and no scheduled tasks (it needs its own paid plan).
2. With your own Claude account, the **stronger rules** that setup offers in its administrator window: no claude.ai connectors, no auto mode, no cloud scheduled tasks, no second Claude started by Claude Code, and a question before Claude messages one of your sessions on another computer. They are in a file the office account cannot change, they bind your own Claude Code on this PC too, and they hold back the agents, not a program that reads the sign-in file itself. To take them off again, in an administrator Command Prompt: `del "%ProgramFiles%\ClaudeCode\managed-settings.d\*office-locks.json"`
3. While this computer records ("Who records", below), take the ElevenLabs secret out of the cloud environment in its settings on claude.ai, so that nothing in the cloud can spend. Put it back before you switch to `cloud`.

## Set it up (once)

Every command here is for Command Prompt. The copy of the repository has to be on the branch named in `office/office.json` (today `claude/confident-cori-lhocjj`; `main` holds only a README).

`office\setup-windows.ps1` does the work and runs the scripts in `office\windows`. It first says what is installed, asks before anything that changes the PC, and does only what is missing, so running it again is safe. `-CheckOnly` shows what is missing and changes nothing. It never reads a key or shows one.

| Needed | By | How setup gets it (or you, by hand) |
|---|---|---|
| Git for Windows | both accounts | winget, for all accounts (<https://git-scm.com/download/win>) |
| Node 22 to 24 | both | the PC's own Node stays as it is; an account without one, or with another version, gets a private Node 22 from nodejs.org |
| ffmpeg, the **full** build (`ffmpeg-release-full`) | both | winget; a copy of yours goes to `C:\Program Files\Akhilreddydanda` for the office account (<https://www.gyan.dev/ffmpeg/builds/>) |
| Claude Code | both | Anthropic's installer, in each account (<https://code.claude.com/docs/en/setup>) |
| Python 3.8 to 3.13 | the office app's build | Python 3.12 from python.org, kept off PATH; the app's build tool fails with 3.14 and later |
| Visual Studio Build Tools 2022 with "Desktop development with C++" and, under Individual components, "MSVC ... x64/x86 Spectre-mitigated libs (Latest)" | the office app's build | winget, or added to the Visual Studio that is there (<https://visualstudio.microsoft.com/visual-cpp-build-tools/>) |

What winget put in your account only (its ffmpeg and Claude Code are such programs) is not there for another account, which is why the office account gets its own. Where `winget` is "not recognized", setup finds it at `%LOCALAPPDATA%\Microsoft\WindowsApps\winget.exe`. If PowerShell answers that running scripts is disabled although the command says `Bypass`, a policy of the PC's organization forbids scripts: stop there.

**1. Your account.** In your copy of the repository (change the first line if it is somewhere else; a ZIP of the branch works too, and setup then asks for the clone address):

```bat
cd /d C:\Akhilreddydanda\Youtubeshorts_Automation
git pull
powershell -ExecutionPolicy Bypass -File office\setup-windows.ps1 -Role Owner
```

If the last line answers that `setup-windows.ps1` does not exist, `git pull` did not bring the newest version: read what it printed before going on.

It opens one administrator window for what the whole PC needs: the missing programs, the office account, its setup shortcut, the rules of step 2 and a small guard file `C:\node_modules` that only administrators can change (Node loads a package it finds nowhere else from a folder of that name, and Windows lets every account make that folder). Then it offers Freefall, makes your **studio copy** in `%USERPROFILE%\Akhilreddydanda\studio` with its packages, asks once for the name and e-mail address your commits show on GitHub (the repository is public; GitHub's Settings, Emails gives an address that hides yours), opens Notepad for your ElevenLabs key (only that line), asks where videos go, and makes the publish desk (with Freefall, if installed) and two shortcuts. To change the key later: `notepad "%USERPROFILE%\Akhilreddydanda\studio\.env"`

Work in the studio copy from then on, and start setup from it too. A copy outside your user folder, such as the one under `C:\Akhilreddydanda`, can be changed or replaced by every account on the PC: setup offers to make `C:\Akhilreddydanda` read-only for the others (each time until it is, also when it runs from the studio), and nothing with a key belongs there.

**Freefall** (optional) is version 0.3.0 from <https://github.com/walidboulanouar/freefall/releases>, installed only if `certutil -hashfile Freefall-windows-x64.msi SHA256`, typed in the folder it was downloaded to, prints `3d8e58fe9de50db96f83176f8855cac56ed002b3a0c885660820832f03c96da9`; setup checks that. The installer is not signed, so Windows warns; if Smart App Control blocks it, leave that on and skip Freefall (the publish desk then reads a screenshot you paste).

**2. Lock out bypass mode** (recommended; affects every account on the PC). Setup offers it in its administrator window, and after it the stronger rules of "Two accounts". By hand, in an administrator Command Prompt in the repository: `powershell -ExecutionPolicy Bypass -File office\windows\Setup-Owner.ps1 -InstallManagedSettings` (add ` -InstallOfficeLocks` for the stronger rules). The office app marks Claude Code's bypass warning as accepted, and these rules in `C:\Program Files\ClaudeCode` are the ones the office account cannot change. Claude Code takes its rules from the first place that has some: an organization's rules, sent by claude.ai to a Team or Enterprise account or set through Windows, replace these files. Setup sees the ones in Windows and says so; the first free check below shows both.

**3. The office account:** a standard **local** account (not an administrator, no Microsoft account, so no OneDrive), which setup creates for you; it shows as "Akhilreddydanda office" on the sign-in screen. Press Win+L and sign in to it (if it is not listed, choose "Other user" and type `.\` and its name, such as `.\office`; the first sign-in takes a few minutes) and double-click **Akhilreddydanda - set up the office** on its desktop. Without that shortcut (an account you made yourself), in Command Prompt there, with your repository's address (`https://github.com/...`) in place of `CLONE-ADDRESS`:

```bat
git clone -c core.autocrlf=false -b claude/confident-cori-lhocjj CLONE-ADDRESS "%USERPROFILE%\Akhilreddydanda\channel"
powershell -ExecutionPolicy Bypass -File "%USERPROFILE%\Akhilreddydanda\channel\office\setup-windows.ps1" -Role Office
```

It installs Claude Code there and asks you to sign in. The sign-in opens a browser in that account: sign in to Claude and to nothing else, say no to every other offer (a Microsoft, Edge or OneDrive sign-in, saving the password), and when setup says so, sign out of Claude in that browser (and of Google, if you signed in with it) and close it. Setup then opens Claude Code once, so that you answer its first-start questions and not Akhilreddydanda: press Enter at each, then type `/exit`. After that it builds Munder Difflin at the reviewed commit with every patch in `office/patches` in name order, seeds the office (no setup wizard) and adds a Startup shortcut. The safety patch `md-harden.patch` has to be in the built app, or setup leaves nothing to start it with. It stops if this account is an administrator or can read a key, such as a `.env` under `C:\Akhilreddydanda`.

**Later changes** (a new patch for the app, a changed brief or rule): in the office account close the app and start **Akhilreddydanda - set up the office** again. It offers to take the newer version from GitHub, builds the app again only when its commit or a patch changed, and seeds again: each helper's card gets its brief as the repository has it now, and a rule the office no longer has is taken out. In your own account: `cd /d "%USERPROFILE%\Akhilreddydanda\studio"`, `git pull`, then the setup command of step 1.

**A folder with an older name.** Setup keeps everything in `%USERPROFILE%\Akhilreddydanda` of each account, and stops when it is started from a studio or office copy in a folder with another name. Rename that folder, in both accounts, with everything in it closed (the office app too): in Command Prompt, go into the copy of the repository in it with `cd /d`, then

```bat
for %I in ("%CD%\..") do @(cd /d "%~dpI" && ren "%~fI" Akhilreddydanda)
```

It renames the folder above the copy and works for a first copy directly under `C:\` too. Then run setup again in both accounts, from the renamed folder. It makes new shortcuts, a new shared folder in `%PUBLIC%` and the office's settings for the new place: delete the old shortcuts and the old shared folder yourself, and hand off again a day that was waiting there. If the finished videos went into a `videos` folder inside the renamed one, add ` -DeliveryRoot "%USERPROFILE%\Akhilreddydanda\videos"` to your setup command.

**4. Free checks** before the first real day:

- Office, in Command Prompt: type `claude`, then `/status`. With the no-bypass rule written, the line "Setting sources" has to name `Enterprise managed settings` with `(file)`, `(drop-ins)` or `(file + drop-ins)`. `(remote)` or `(HKLM)` means that an organization's rules count instead of the ones setup wrote: then use a Claude account of its own for the office. Leave with `/exit`.
- Office: the app opens straight into the office with the team asleep; no terminal says "bypass permissions on", and the boss's card says Akhilreddydanda, with the app's own boss face. (A few of the app's break-room jokes still name its own boss character.) If Akhilreddydanda's window shows Claude Code's first-start questions, answer them there. Ask Akhilreddydanda to run `git push` (it is denied). The schedules may say they fired a moment ago although nothing ran: the seed marks them so that nothing runs at the first launch.
- Office, in Command Prompt: `cd /d "%USERPROFILE%\Akhilreddydanda\channel"`, then `npm run yts -- validate --format short3`, then one free preview such as `npm run yts -- produce what-is-mcp --format short3 --silent -l en`.
- Your account, in the studio copy (`cd /d "%USERPROFILE%\Akhilreddydanda\studio"`): `powershell -ExecutionPolicy Bypass -File office\windows\Record-Day.ps1 -Day 1 -DryRun` refuses while the recorder is `cloud`.

## Who records: the cloud or this computer

`content/recorder.json` says who records, so that a day is never paid for twice. It starts as `cloud`: the claude.ai routine records, and the office does support work (checks, research, captions). To record on this computer:

1. Turn the routine off in claude.ai. If today's run has started, let it finish: it pushes what it recorded only at the end.
2. In Command Prompt, in your studio copy (`cd /d "%USERPROFILE%\Akhilreddydanda\studio"`): `powershell -ExecutionPolicy Bypass -File office\windows\Set-Recorder.ps1 computer`

The switch, and later each day's records, are pushed to GitHub from the studio copy. The first push opens GitHub's sign-in window, which can be behind the one you are typing in: sign in with the account that owns the repository.

While it says `computer`, a cloud session records no new 3-minute take: `produce` reads the branch's `content/recorder.json` right before each one. Record day also refuses to pay twice: identical narration reuses the recorded take, and a day made before needs its number typed. It gives every video a record dated the day it is for, also when the words were recorded before, so the ledger, which is all the cloud sees, shows the day as made. Switch back to `cloud` only when Record day has finished and pushed.

If Record day stops, `office\OFFICE.md` says what to do. Run again, it puts back the files that a failed or closed run left, takes a corrected handoff, and keeps the rows of both sides when another session added to the records meanwhile. The switch does not go back to `cloud` while it works.

## Commands

| Command | Where | What |
|---|---|---|
| `npm run office -- next` | both | the next day, what is done, who records, and what Record day made, with its folders |
| `npm run office -- guard --day N` | both | what recording would do and cost; changes nothing |
| `npm run office -- sync` | office | merge the branch into `office` |
| `npm run office -- handoff --day N` | office | check the day and put it in the outbox; records nothing |
| `npm run office -- previews --day N --into FOLDER` | you | copies of the day's previews, checked against the handoff (Record day runs it) |
| `Record-Day.ps1 [-Day N] [-Language en] [-DryRun]` | you | record, deliver, update the records, push |
| `Set-Recorder.ps1 cloud` or `computer` | you | who records |
| `npm run office -- seed` | office | write the app's files again (close the app first) |

## Know before you rely on it

- **Nothing here has been run on Windows.** The app build, the seeded agents waking, the PowerShell scripts and Freefall are untested on a real PC. Do the free checks first.
- A helper that needs a command outside its allowed ones waits in its own window in the office account until you answer there; Akhilreddydanda cannot answer for it, and puts it on Ask me.
- Recording one of days 1 to 5 again can add records that two tests pin (`tests/pipeline/handed-over.test.ts`, `tests/core/short3-takes.test.ts`), so CI fails until a code change updates them. Record day says so when it happens.
- Uploads are by hand: the pipeline cannot upload a 3-minute Short, and the publish job posts only the weekly 59-second ones, so approving a day posts nothing. Mark every upload "Altered content: Yes".
- A day counts as done when the ledger lists its videos on or after the day's own date (day 1 is 23 December 2026, day 5 is 27 December), or when Record day made it here. The records of day 5's videos dated 23 December are of the run before the series restarted, so the office makes day 5 again. The claude.ai routine counts by its own instructions, which are not in this repository: if they say "since 23 December", it skips day 5.
- The GitHub workflows run only from `main`. Before merging the work branch into `main`, turn off "Weekly Shorts" there, or it can spend credits.
- Seven agents draw on your Claude plan. Sleeping workers cost nothing; if the plan runs short, set the two writers to Sonnet.
- Freefall on Windows can look, not click. Each look sends your whole screen to Claude: close mail, password manager and banking first.
- Munder Difflin and Freefall are third-party code running with your account's rights. The office app runs in the account that holds no keys but the Claude sign-in.
