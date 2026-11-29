---
name: Check the studio's tools
slug: check-studio-setup
assignee: producer
project: weekly-cycle
---

A one-time check that the studio can do its work, and cannot spend or publish on its own. It costs nothing: no voice is recorded, no workflow is started and nothing is uploaded. Report every step as pass or fail, with what the owner must fix for each failure.

1. **Workspace.** The working directory is a checkout of the YouTube Shorts repository: `CLAUDE.md`, `.mcp.json`, `content/curriculum.json` and `node_modules/` exist, and `git status` works.
2. **No pipeline credentials.** Run the credential check from the studio-pipeline skill. It must print nothing. If it prints anything, stop here and tell the owner first.
3. **Model credential.** Say which kind of credential your own run uses, without printing any value: `ANTHROPIC_API_KEY` set, `CLAUDE_CODE_USE_FOUNDRY` set, or neither (then Claude Code is using a subscription login, which Paperclip's budgets cannot limit; docs/PAPERCLIP.md explains).
4. **MCP tools.** `list_topics` with `limit: 3` answers, and `get_storyboard_guide` returns the guide.
5. **Command line.** `npm run yts -- validate` runs. Report its summary line, not its whole output.
6. **Rendering.** `preview_frames` for `load-balancing` in `en` with frames `[0, 900]` returns two images. Look at them and say whether they show the whiteboard diagram. If rendering fails, quote the error: it usually means ffmpeg or the render browser is missing on this machine.
7. **GitHub.** The check in the github-workflows skill prints the repository and its default branch, and `gh workflow list` shows the workflows. Say whether `weekly.yml` exists, list its inputs, say whether it also has a schedule of its own (the owner must decide which one starts production), and name the publish workflow and whether it is publish-only. Start nothing.
8. **What spending looks like.** Confirm in one line that you have no ElevenLabs, YouTube or OneDrive credential, and that the only way the studio spends credits is `weekly.yml` after an approved plan.

Close the task with the checklist. If anything failed, assign one short follow-up task to the owner listing exactly what to fix, in the order to fix it.
