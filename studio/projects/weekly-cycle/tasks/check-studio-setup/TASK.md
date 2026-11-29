---
name: Check the studio's tools
slug: check-studio-setup
assignee: producer
project: weekly-cycle
---

A one-time check that the studio can do its work, and cannot spend or publish on its own. It costs nothing: no voice is recorded, no workflow is started and nothing is uploaded. Report every step as pass or fail, with what the owner must fix for each failure.

1. **Nothing within reach that could spend or publish.** Run `sh scripts/studio-check-credentials.sh` from the root of the checkout (studio-pipeline skill). It must print no `FOUND` line. Then run `env -u GH_TOKEN -u GITHUB_TOKEN gh auth status`: it must say that no GitHub account is logged in, because a login kept in the system keychain does not show up as a file. If either finds something, stop here and tell the owner first, quoting the names and places it printed.
2. **Workspace.** The working directory is a checkout of the YouTube Shorts repository: `CLAUDE.md`, `.mcp.json`, `content/curriculum.json` and `node_modules/` exist, and `sh scripts/studio-sync-checkout.sh` brings it up to date.
3. **Model credential.** Say which kind of credential your own run uses, without printing any value: `ANTHROPIC_API_KEY` set, `CLAUDE_CODE_USE_FOUNDRY` set, or neither (then Claude Code is using a subscription login, which Paperclip's budgets cannot limit; docs/PAPERCLIP.md explains).
4. **MCP tools.** `list_topics` with `limit: 3` answers, and `get_storyboard_guide` returns the guide. If the tools are missing while the command line works, the agent probably runs on Paperclip's Claude CLI engine, which leaves out the repository's MCP server; docs/PAPERCLIP.md says to keep the default engine.
5. **Command line.** `npm run yts -- validate` runs. Report its summary line, not its whole output.
6. **Rendering.** `preview_frames` for `load-balancing` in `en` with frames `[0, 900]` returns two images. Look at them and say whether they show the whiteboard diagram. If rendering fails, quote the error: it usually means ffmpeg or the render browser is missing on this machine.
7. **GitHub.** The checks in the github-workflows skill print the repository, its default branch, and the studio's fork as a fork of it. `gh workflow list` shows the workflows. Say whether `weekly.yml` exists and list its inputs. Name the publish workflow and whether it is publish-only. Start nothing.
8. **Schedules.** List every `cron:` line of every workflow (github-workflows skill). For the owner's merge and run to be what starts production, `weekly.yml` must have none: neither its Friday run nor its Saturday one, which makes whatever the week is missing. Say which crons are there. For `daily.yml`, say what `"mode"` in `config/channel.json` is: its daily cron makes and uploads videos only in `"auto"` mode.
9. **The owner's Sunday slot.** Say what `schedule.reserved` in `config/channel.json` keeps free (docs/WEEKLY_REVIEW.md, "Slots kept free for your own videos"). If the owner records on Sundays and nothing is kept free, the weekly run would make that video too.
10. **Budgets and skill rules.** Read `$PAPERCLIP_API_URL/api/companies/$PAPERCLIP_COMPANY_ID/budgets/overview` with your Paperclip credentials. Every agent with a monthly limit needs an active agent budget policy of that amount, and the company needs an active company policy; the import does not create them, `scripts/studio-after-import.ts` does. Then read `.../skill-policy` from the same company: it must hold the rule `studio-agents-never-change-skills`. If Paperclip does not let you read one of them, say so; the owner checks it on the Costs page and in the company settings.
11. **What spending looks like.** Confirm in one line that you have no ElevenLabs, YouTube or OneDrive credential and no token that can change the repository or start a workflow, and that credits are spent only when the owner merges the week's pull request and starts `weekly.yml`.

Close the task with the checklist. If anything failed, assign one short follow-up task to the owner listing exactly what to fix, in the order to fix it.
