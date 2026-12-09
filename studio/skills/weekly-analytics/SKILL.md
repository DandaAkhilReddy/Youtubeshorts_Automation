---
name: weekly-analytics
description: How to read the channels' weekly numbers (views, average percentage viewed, viewed versus swiped away, subscribers gained per video), where the data comes from, how to compare videos fairly per language channel, per narrator and per series, how to track progress toward 100,000 subscribers, and how to write the Monday report with what to make more and less of. Read it for the Monday report or any question about performance.
---

# Reading the weekly numbers

The report exists to change next week's plan. Every line in it should either inform a decision or be cut.

## Where the data comes from

Use the first source that exists, and say in the report which one you used:

1. **The analytics workflow** (`analytics.yml`), when the repository has it: it exports last week's YouTube Analytics per video and per channel as a run artifact. Download the newest successful run's artifact (github-workflows skill). It may not exist yet; agents never hold YouTube credentials, so this workflow is the only automatic source.
2. **A YouTube Studio export** the owner attached to your task (Studio, Analytics, Advanced mode, Export current view). One file per channel.
3. **The ledger only.** `content/ledger.json` on the default branch says what was published, when and where, with links. Without metrics, report what was published and what is missing, and stop there.

Never estimate a metric you do not have. Write "missing" and say what would provide it.

## The numbers that matter for Shorts

| Metric | What it tells you |
|---|---|
| Viewed versus swiped away | Whether the first second (the first frame, the hook, the first movement) stops the scroll. The most direct signal about the opening |
| Average percentage viewed and average view duration | Whether the explanation holds people to the end. For a 59-second video this is the core quality signal |
| Views | Reach. Driven by the two above; on its own it says little |
| Subscribers gained (and lost) per video | Whether the video makes people want the series. This is the goal metric |
| Likes, comments, shares | Engagement. Shares are the strongest sign that a video taught something |
| Traffic source and search terms | Shorts feed against search and browse. A video found by search is a topic people look for; the SEO specialist needs the search terms |

## How to compare fairly

- **Per channel, never across them.** English, Hindi and Telugu are different audiences of different sizes. Compare each video with the median of its own channel's last four weeks.
- **Same age.** Compare videos at the same age (first 48 hours, first 7 days). A video posted yesterday is not worse than one from last week.
- **Small numbers are noise.** With a few hundred views, a five-point difference means nothing. Say so instead of drawing a conclusion.
- **A pattern needs three videos.** One video that took off is an outlier until two more like it do the same. Name outliers as outliers.
- **Group what the plan can change:** narrator (the storyboard's `persona` per language, or the `persona-` tag on the upload; no persona means the default teacher), series, visual type, and the owner's Sunday videos, which are their own group and never compared with the pipeline's.
- **Look for the cause in the video.** For a high or low performer, open its storyboard (`get_storyboard`): the hook, the visual type, the narrator, the title. Name what differs from the median video, and say how sure you are.

## Progress toward the goal

The goal is 100,000 subscribers in total across the channels within a year of the start date on the company goal in Paperclip. That is about 1,900 a week on average, though growth is usually slow at first and faster later. Every report shows:

- subscribers per channel and in total, and the change this week;
- the weekly pace needed from now: (100,000 minus the current total) divided by the weeks left;
- the trend of the last four weeks, and plainly whether the channels are on track, behind or ahead.

## The report

Save it as the `report` document on your routine's task, in this shape:

1. **Summary:** three lines a busy owner reads on a phone.
2. **Goal:** the progress block above.
3. **Per channel:** a table of last week's videos (day, topic, narrator, views, viewed versus swiped away, average percentage viewed, subscribers gained) with the channel median for comparison.
4. **By narrator, series and visual type:** only where there are at least three videos in a group.
5. **The owner's Sunday video:** its numbers, against the owner's earlier Sunday videos.
6. **What worked and what did not:** the top and bottom videos per channel with the likely reason and your confidence.
7. **Make more of / make less of:** at most three of each, each tied to the evidence above.
8. **Experiments for next week:** one or two, each a single change measured on a single metric (for example "open with the failure, not the problem, on three days; watch viewed versus swiped away").
9. **Data gaps:** what was missing and how to get it.

## Never

- Recommend anything that games YouTube: fake engagement, misleading titles or thumbnails, reposting the same video, splitting one explanation into parts to farm views, or chasing trends the channels cannot explain correctly.
- Put personal details of viewers or commenters in a report.
