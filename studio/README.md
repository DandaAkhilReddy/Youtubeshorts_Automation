# Akhilreddydanda Studio

An agent company for [Paperclip](https://github.com/paperclipai/paperclip), in the Agent Companies package format (`agentcompanies/v1`): the team behind the Akhilreddydanda Shorts channels. It plans, writes, checks and promotes one 59-second system design Short a day in English, Hindi and Telugu. The GitHub Actions pipeline of this repository makes and publishes the videos; the owner approves every spend and every post.

How to run it, import it and what it costs: `docs/PAPERCLIP.md` in this repository.

## Contents

```text
COMPANY.md                       the company: goal, principles, the week, the team, who decides what
.paperclip.yaml                  Paperclip settings: adapters, budgets, permissions, env inputs, routine schedules
agents/                          17 agents (manager in brackets)
  ceo/                           owns the goal and the weekly plan, gives the final push      (owner)
  strategist/                    growth strategy, series and narrators, monthly goals          (CEO)
  marketer/                      titles, descriptions, hashtags, cross-posting drafts          (Strategist)
  seo/                           keywords per language, playlists and series names             (Marketer)
  web-editor/                    Akhilreddydanda episode pages and newsletter drafts            (Marketer)
  community/                     comment reply drafts, questions worth a video                 (Strategist)
  partnerships/                  media kit, partner list, outreach drafts                      (Strategist)
  researcher/                    weekly trend scan, fact-checks every storyboard               (CEO)
  writer/                        storyboards in three languages, the Sunday video outline      (CEO)
  producer/                      readies each approved week, follows the owner's weekly.yml run (CEO)
  designer/                      whiteboard look, layout, first frame and thumbnail            (Producer)
  publisher/                     checks the daily publishing, never uploads                    (Producer)
  judge/                         independent final check, puts what passes on the week branch  (CEO)
  hindi-reviewer/                Hindi narration and texts                                     (Judge)
  telugu-reviewer/               Telugu narration and texts                                    (Judge)
  compliance/                    YouTube policies, disclosure, employer confidentiality        (CEO)
  analyst/                       Monday report, progress toward 100,000 subscribers            (CEO)
projects/
  weekly-cycle/                  plan, write, check, produce, publish checks, Sunday kit
    tasks/plan-next-week                 routine, Fridays 09:13 India time
    tasks/weekend-review-reminder        routine, Saturdays 10:07
    tasks/daily-publish-check            routine, every day 21:43
    tasks/sunday-video-kit               routine, Wednesdays 15:07
    tasks/monthly-compliance-audit       routine, the 2nd of every month 10:29
    tasks/check-studio-setup             one-time setup check
  growth/                        numbers, research, strategy and drafts for the owner
    tasks/monday-analytics-report        routine, Mondays 09:37
    tasks/newsletter-draft               routine, Mondays 14:21
    tasks/trend-scan                     routine, Wednesdays 10:17
    tasks/keyword-brief                  routine, Thursdays 10:43
    tasks/strategy-brief                 routine, Thursdays 16:13
    tasks/promo-pack                     routine, Saturdays 12:19
    tasks/comment-replies                routine, Tuesdays, Thursdays, Saturdays 20:23
    tasks/monthly-strategy-review        routine, the 1st of every month 11:13
    tasks/partnerships-review            routine, the 15th of every month 11:47
    tasks/recommend-channel-setup        one-time recommendation
skills/
  studio-pipeline/               the MCP server and CLI: what is free, what spends, what publishes
  github-workflows/              reaching GitHub read-only, following runs, the week's branch on the fork
  weekly-planning/               choosing a week, counting credits, asking for approval, handing over
  storyboard-writing/            writing a storyboard (the guide in docs/ is the authority)
  frame-review/                  reviewing frames and facts in every language
  localization-review/           reviewing Hindi and Telugu against the English
  compliance-check/              policy, disclosure and employer confidentiality
  first-frame-and-thumbnail/     the first frame and the thumbnail say the topic and the language
  sunday-video-kit/              preparing the owner's on-camera Sunday video
  drafts-for-approval/           drafts in the Akhilreddydanda voice, approved item by item
  weekly-analytics/              reading the weekly numbers and writing the Monday report
```

## Import

From the repository root, with Paperclip running:

```bash
npx paperclipai company import ./studio --dry-run
npx paperclipai company import ./studio
```

Or zip this folder and upload it under Company Settings, Import, with "Start imported agents and routines paused" left on. Then follow "After the import" in `docs/PAPERCLIP.md`: the import leaves the agents' monthly limits unenforced and gives every agent the right to change skills and other agents, until you run `scripts/studio-after-import.ts`.
