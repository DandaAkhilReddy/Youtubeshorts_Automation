# Your Akhilreddydanda office

Seven AI helpers get each day of the channel ready on your PC. **Akhilreddydanda**, the agent named after the channel, is their boss: you tell him what you want, he gives the tasks to the other six and reports back to you. They write the English stories and the Telugu, check the facts, look after the pictures, make free previews and write the titles and captions. They work in an app called Munder Difflin. Freefall (optional) lets Claude look at your screen and check an upload before you press Publish.

**What keeps you safe:** the office has its own Windows account with no keys and one sign-in, Claude. Its helpers cannot spend your voice credits, publish or push, and they ask before they delete. Only you record, which is the one step that costs money, and only you upload.

**The Claude sign-in is itself a key.** Signed in as you, it reaches what your Claude account reaches: your connectors on claude.ai (mail, drive, calendar), your cloud sessions and scheduled tasks. The office's settings switch those off, but a program that misbehaves in that account could switch them on again. Safest is a Claude account of its own for the office, with nothing connected. With your own account, say yes to the **stronger rules** in step 1.

## Set it up once

Everything you type goes into Command Prompt.

1. In your own account, paste these three lines, one after the other. They go to your copy of the repository, fetch its newest version and start the setup. (If your copy is in another folder, change the first line. A ZIP of the branch `claude/confident-cori-lhocjj` from GitHub works too: skip `git pull`, and setup asks for the repository's clone address.)

   ```bat
   cd /d C:\Akhilreddydanda\Youtubeshorts_Automation
   git pull
   powershell -ExecutionPolicy Bypass -File office\setup-windows.ps1 -Role Owner
   ```

   If the last line answers that `setup-windows.ps1` does not exist, `git pull` did not bring the newest version: stop and paste what `git pull` printed to Claude.

   It first lists what is installed and what is missing, and it asks before every change: type `y` and press Enter for yes. What to answer:

   - **The name for the office account:** letters and digits, no spaces, or just Enter.
   - **In the administrator window** it opens (Windows asks for your OK): yes to the missing programs and to the new account, whose password you choose there. Yes to **no bypass mode**, which keeps the office's helpers asking, and to the **guard** file, which keeps other accounts out of your programs. Yes to the **stronger rules** if the office will use your own Claude account (they apply to your own Claude Code on this PC too).
   - **Back in the first window:** yes to making `C:\Akhilreddydanda` read-only for other accounts. It then makes your own working copy, the **studio**, in `%USERPROFILE%\Akhilreddydanda\studio`, asks for the name and e-mail address to show on GitHub, opens Notepad for your ElevenLabs key and asks where the finished videos go.
2. Press Win+L and sign in to the new account. It shows as **Akhilreddydanda office**, and its first sign-in takes a few minutes. (Not listed? Choose **Other user** and type `.\` and the name you gave it, such as `.\office`, then its password.) On its desktop, double-click **Akhilreddydanda - set up the office**. What to answer:

   - **Use the ffmpeg that is there, install Claude Code:** yes to both.
   - **Sign in to Claude:** yes. A browser opens: sign in to Claude and to nothing else, and say no to everything else that browser or Windows offers. When setup says so, sign out of Claude in that browser and close it.
   - **Open Claude Code once:** yes. Press Enter at its first questions, then type `/exit`.
   - **Build and seed the office:** yes. It takes 10 minutes or more.
3. When it says Done, start **Akhilreddydanda Office** on that desktop. The boss shows as Akhilreddydanda with the app's own boss face; a few break-room jokes still name the app's own boss character.

Running setup again is safe: it only does what is missing. Once the studio is there, start it from the studio, not from the first copy:

```bat
cd /d "%USERPROFILE%\Akhilreddydanda\studio"
git pull
powershell -ExecutionPolicy Bypass -File office\setup-windows.ps1 -Role Owner
```

**If your copy is in a folder with an older name** (`C:\` or your user folder, then a name other than `Akhilreddydanda`), rename that folder first. Close everything that is open in it, go into the copy of the repository in it with `cd /d`, and type this line as it is:

```bat
for %I in ("%CD%\..") do @(cd /d "%~dpI" && ren "%~fI" Akhilreddydanda)
```

Do the same in the office account, then run setup again in both: `office\README.md` ("A folder with an older name") says what else to know.

Add ` -CheckOnly` to the setup line to see what is missing without changing anything.

## A day

- Sign in to the office account. The office opens by itself. Akhilreddydanda opens the day at 9:07, checks at 13:07 and wraps up at 19:07 (your PC's clock). If you come later, one missed by under 6 hours still runs, or tell him "open the day".
- To tell Akhilreddydanda something: click him, type in the box that says **Message Akhilreddydanda** and press **send**. He turns it into tasks for the team and tells you when it is done. Before anything that costs money, publishes or deletes, he asks you under **Ask me**.
- A helper that needs your OK for a command waits in its own window: click its card and answer there. Akhilreddydanda cannot answer for it; he tells you under Ask me which helper waits.
- From your phone: type `/remote-control` in Akhilreddydanda's window, then open claude.ai/code (needs a paid Claude plan).
- **Who records today:** the claude.ai routine. The office checks its work, researches ahead and helps you upload. To have the office make the days instead, first turn that routine off (and if today's run has started, let it finish), then, in your own account, run `cd /d "%USERPROFILE%\Akhilreddydanda\studio"` and `powershell -ExecutionPolicy Bypass -File office\windows\Set-Recorder.ps1 computer` in Command Prompt. The first time, GitHub's sign-in window opens (it can be behind the one you type in). Never both, or a day is paid for twice.

## If Record day stops

Read its last lines: they say what to do. Nothing is paid twice, and what was recorded is kept.

- **A recording failed or came out too long:** tell Akhilreddydanda what it said. When the team has handed the day off again, run Record day again: it takes the corrected version by itself and pays only for new words.
- **You closed its window halfway:** run it again. If it says another Record day is running, paste the `del` line it shows into Command Prompt first.
- **"Not pushed":** the videos are made. Run it again later; it offers to push first.
- **"Changed the same lines":** open Claude Code in the folder it names and paste those lines there.

## What it asks you (cards under "Ask me")

| Card | What you do |
|---|---|
| Day N is ready to record, about X credits | In your own account open **Akhilreddydanda - Record day** and type the day number. Watch the previews it opens, then type `RECORD` (it asks for `GO` instead when nothing is left to pay). Or answer "Changes first" or "Skip". |
| Upload: folders, titles, times | Upload each video by hand in YouTube Studio (a day is 8: four in English, four in Telugu); "Altered content" is **Yes**. Before Publish, open **Akhilreddydanda - Publish desk** and type `/check-upload 1`, then 2, and so on. |
| A helper waits for your OK | Go to that helper's window in the office account, read the command and answer there. Say no if you are not sure. |
| Money, accounts, installs, code changes, deleting | Read it. Say no if you are not sure. |

An answer is a decision, not a permission: a command that needs your OK still asks in its window.

## Stop it

- Close the Munder Difflin window and confirm. Nothing runs while it is closed.
- So that it does not open by itself: in the office account press Win+R, type `shell:startup` and delete **Akhilreddydanda Office**.
- The shortcut **Akhilreddydanda - set up the office** shows on every account's desktop. It only works in the office account, and you can delete it from your own account once the office runs (Windows asks for your OK); setup offers to put it back the next time you run it.
- If something looks wrong: close it, run `claude auth logout` in the office account, and delete that account (Settings, Accounts, Other users). Your keys and videos are in your own account; the office's unfinished drafts go with its account.

## Know this first

- None of this has been run on a Windows PC yet. Do the free checks in `office\README.md` (step 4) before the first real day.
- Nothing uploads or posts these videos for you, even after you approve: you upload every one by hand. (The GitHub publish job posts only the weekly 59-second Shorts.)
- A copy of the repository under `C:\Akhilreddydanda` can be read, changed and replaced by every account on the PC, the office's too. Keep no `.env` file there, let setup make `C:\Akhilreddydanda` read-only for the other accounts, and after setup work in the studio copy and start setup from it.
- If your Claude account is a Team or Enterprise one, its organization's rules can replace the ones setup writes on this PC. The first free check in `office\README.md` (step 4) shows which rules count.
- While this PC records, take the ElevenLabs secret out of the cloud environment on claude.ai, so that nothing in the cloud can spend; put it back before the cloud records again.
- When Freefall looks, a picture of your whole screen goes to Claude: close mail, your password manager and banking first.
- The helpers use your Claude plan; a sleeping helper uses nothing.
