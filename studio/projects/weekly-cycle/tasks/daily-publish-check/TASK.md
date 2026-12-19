---
name: Daily publish check
slug: daily-publish-check
assignee: publisher
project: weekly-cycle
recurring: true
---

Check what the publish workflow did in the last 24 hours, and tell the owner only what needs them. Follow your instructions and the github-workflows skill.

1. Find the runs of the publish workflow in the last 24 hours. No run at all is a finding.
2. List what was uploaded (day, topic, language, scheduled time, link) and what was skipped, missed or refused, with the reason quoted from the log. Compare with `content/ledger.json` on the default branch.
3. Check tomorrow: is a video approved for every language, apart from the owner's Sunday slot? A missing one is a finding for the owner.
4. Write a short report on this task. If the owner must act (an expired token, a quota error, a refused video, a scheduled video that stayed private, nothing approved for tomorrow), create a task assigned to the owner with the exact steps from docs/YOUTUBE_SETUP.md.
5. If a run failed for a temporary reason, the next scheduled run tries again within six hours. When a video's time is closer than that, tell the owner they can start the publish workflow by hand. Never suggest it after a refusal. You cannot start a workflow yourself.

When everything went as planned, the report is one line and nothing else is needed.
