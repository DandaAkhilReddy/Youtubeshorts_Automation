---
name: Plan next week
slug: plan-next-week
assignee: ceo
project: weekly-cycle
recurring: true
---

Plan next week's topics (Monday to Sunday, one topic a day, each made in every language the channels publish in, English alone for now, with the owner's own video in one language on Sunday), get the owner's approval for the topics and their ElevenLabs budget, and hand the finished week to the owner to merge and make. Follow the weekly-planning skill.

1. Read where the series stands: the unpublished topics and their storyboard states, the Analyst's newest `report`, the Researcher's `scan`, the SEO `keywords`, the Strategist's `brief`, and what the owner said about last week. Say which of these were missing.
2. Choose the week's topics (seven, or six when every channel keeps the Sunday free, as English alone does), a visual type and a narrator per language for each, the owner's slot as `config/channel.json` keeps it free and a topic to suggest for the owner's own video, and any news topic worth adding (with its source). Run `week plan` with them: the channel with the kept slot runs behind the others, so say which topics each channel shows.
3. Count the credits: exactly for the storyboards that exist, 850 per language for the ones that do not, and none for the owner's kept slot. Ask for the estimate plus ten percent, rounded up to the next thousand. A full week of 20 pipeline videos is about 17,000 credits; six English videos alone, about 5,000.
4. Save the plan as this task's `plan` document.
5. Create one `request_board_approval` approval for the topics and the budget, linked to this task, whose title and summary state the week, the seven topic ids in day order, each channel's own topics when they differ, the owner's slot and the budget (skill, section 5), check it with `--draft` first, and put this task in review.
6. For every planned topic, as children of this task: a Writer task when the storyboard is missing, invalid, lacks a language or needs another narrator; a Designer task, blocked by the Writer's when there is one, except for a topic whose videos wait on another channel (weekly-planning skill, section 6); a Judge task with the week, blocked by the Designer's (or the Writer's).
7. Each time you are woken again:
   - the approval is approved: check it, then put the week's `overrides.json` entry and any curriculum change on the week's branch of the studio's fork (skill, section 7);
   - approved and every Judge passed: read the week's branch back at its head commit (skill, section 7), then create the Producer's readiness task with the approval id, the week, the topic ids in day order, the owner's slot, the credit budget, the read-back and a link to the plan;
   - the Producer reported the week ready: check that the branch's head is still the commit the Producer checked, then create the owner's task "Merge and make the week of" the Monday's date, with that commit, the compare link and the run to start (skill, section 7), and the Producer's follow-up task, blocked by it. From then on nothing goes on the week's branch;
   - the Producer reported the run: create the Judge's task to check it;
   - the Judge's check of the run is in: close this task with a one-paragraph summary;
   - the owner rejected the plan or asked for changes: revise it and ask again;
   - still waiting: say what for in one line and end the run.

Never start a workflow, and never put on the week's branch anything the owner has not approved.
