---
name: Monthly compliance audit
slug: monthly-compliance-audit
assignee: compliance
project: weekly-cycle
recurring: true
---

Audit last month's output as a whole for YouTube policy, disclosure and confidentiality risks. Follow the compliance-check skill, section 5.

1. Gather last month's published videos from `content/ledger.json`, their storyboards, and the week records in `content/weeks/` when they exist.
2. Check variety: topics, visual types, narrators, title patterns, and descriptions that are not copies of each other. Anything close to mass-produced or repetitive is a finding.
3. Check disclosure: the `youtube.containsSyntheticMedia` setting in `config/channel.json` against the voices in use, the disclosure line in each channel description (ask the owner for the current text if you cannot see it), and any paid promotion.
4. Search last month's storyboards for the owner's private list of confidential words, when it is set, without printing any of them.
5. Note any warning, strike or removed video the owner reported, and what changed since.
6. Save the `audit` document: the findings, the biggest risk now, and what you recommend. Ask the owner, with an interaction only a person can answer, about anything that needs their decision. Then close this task.

Change nothing yourself.
