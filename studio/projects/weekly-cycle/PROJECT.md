---
name: Weekly cycle
slug: weekly-cycle
description: Plan, write, check and produce each week's videos, prepare the owner's Sunday video, remind the owner to review the week, watch the daily publishing, and audit compliance every month.
owner: ceo
---

The studio's main loop. Every Friday the CEO plans the next seven topics and asks the owner to approve them with their voice budget. The Writer, the Designer and the Judge, with the Hindi and Telugu reviewers, the Researcher, Compliance and the Marketer, get the storyboards ready and put the ones that pass on the week's branch of the studio's fork. When the week is ready, the Producer checks it, the owner merges the week's pull request and starts `weekly.yml`, which puts the week's videos into the OneDrive Review folders, and the Producer and the Judge follow and check the run. On Saturday the owner is reminded to move what may be posted into the Approved folders; every evening the Publisher checks what the publish workflow did. On Wednesdays the Writer and the Designer prepare the kit for the owner's own Sunday video.

Every routine here arrives paused. Activate them once the setup in docs/PAPERCLIP.md is done.

This project's workspace must be a checkout of the YouTube Shorts repository with its dependencies installed and no `.env` file holding credentials (docs/PAPERCLIP.md explains how to set it up). Agents run their tasks inside that checkout, which is how they get the repository's youtube-shorts MCP tools. Keep Paperclip's default shared workspace: the agents hand storyboards to each other through it.
