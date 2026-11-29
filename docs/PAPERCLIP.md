# Running the studio with Paperclip

[Paperclip](https://github.com/paperclipai/paperclip) runs a "company" of AI agents: an org chart, tasks, approvals, schedules, budgets and a dashboard you can use from your phone. The `studio/` folder of this repository is such a company, ready to import: AgentChains Studio, the team behind the agentchains.ai channels. It has 17 agents, 11 skills that teach them this project, 14 scheduled routines that make up the week, and two one-time tasks to get started.

This guide says what Paperclip adds, what it does not, how to run it on your computer or on Azure, how to import the studio and connect it to the pipeline, how to give the agents a model, and what it all costs. Paths marked "(Paperclip)" are files in the Paperclip repository; they were checked against its commit `629281b1` of 28 November 2026.

## What Paperclip adds, and what it does not

**It adds:**

- **A weekly plan you approve from your phone.** Every Friday the CEO proposes next week's seven topics, the narrator of each video and the ElevenLabs budget. You approve, reject or ask for changes in Paperclip's approval inbox. Only a person on the board can decide an approval; no agent can approve its own request.
- **A team that writes and checks every storyboard.** The Writer writes each storyboard in English, Hindi and Telugu, the Designer improves the picture, and the Judge brings in the Hindi and Telugu reviewers, the Researcher, Compliance and the Marketer, checks everything again and commits what passes.
- **Production started only after your approval.** The Producer starts `weekly.yml` once the plan is approved and every storyboard has passed. The Judge then checks the run before the CEO tells you the week is ready to review.
- **Somebody watching.** The Publisher checks every evening what the publish workflow did and tells you only what needs you. The Analyst reports every Monday on views, retention, swipe-aways and subscribers per video and per narrator.
- **Drafts for everything outside the videos.** Comment replies, posts for Instagram Reels, LinkedIn and X, the weekly agentchains.ai newsletter and episode pages, outreach to sponsors: all drafted for you to approve item by item, and posted or sent by you.
- **Your Sunday video, prepared.** Every Wednesday the Writer and the Designer prepare a kit for the video you record on camera on Sunday: talking points, the diagram as a silent video and stills, the title and the thumbnail text. The plan leaves that slot free.
- **Budgets and a record.** Every agent has a monthly spending limit, and every run, approval and change is logged.

**It does not:**

- **Make or publish videos.** The GitHub Actions workflows of this repository do that, with the ElevenLabs, YouTube and OneDrive credentials stored as GitHub secrets. No agent holds any of those credentials.
- **Keep the channels running.** Publishing never depends on Paperclip being up: the publish workflow uploads what you moved into the OneDrive Approved folders on its own schedule. If Paperclip is down for a week, the only things that do not happen by themselves are the Friday plan and the production it starts; you can start `weekly.yml` by hand from the repository's Actions tab after checking the topics yourself.
- **Post or send anything.** Every reply, post, page, newsletter and email is a draft until you post or send it yourself.
- **Grow the channels by itself.** 100,000 subscribers in a year is about 1,900 new subscribers a week. What moves that is whether people stop scrolling, how long they watch, regular posting and topics people search for. The studio measures these and plans from them; it cannot buy them, and the agents are told never to fake them.

## Your week

| When (India time) | What happens | What you do |
|---|---|---|
| Friday 09:13 | The CEO plans next week and asks you to approve seven topics, the narrators and about 19,000 ElevenLabs credits | Approve, reject or comment, in Paperclip |
| Friday | The storyboards are written, designed and checked in all three languages | Nothing |
| After your approval | The Producer starts `weekly.yml`; the week's 20 videos land in the OneDrive Review folders; the Judge checks the run | Nothing |
| Saturday 10:07 | The CEO sends you one review task for the week | Watch the videos, and move each one that may be posted into its Approved folder |
| Sunday | Your own video, from the kit prepared on Wednesday | Record it if you want to, and upload it yourself |
| Every day | The publish workflow uploads one approved video per channel at its time; the Publisher checks at 21:43 | Act only if the Publisher asks |
| During the week | Drafts arrive on item-by-item cards: comment replies, social posts, the newsletter | Approve what you like, then post it yourself |
| Monday 09:37 | The Analyst's report | Read it (two minutes) |

Two decisions a week are yours alone: approving Friday's plan and budget, and moving videos into Approved over the weekend. Nothing is spent and nothing is posted without them.

## The team

The org chart, the principles and who decides what are in `studio/COMPANY.md`. In short:

| Agent | Job | Reports to | GitHub | Never |
|---|---|---|---|---|
| CEO | Plans the week, asks for approval, creates the week's tasks, signs off on what reaches you | You | studio-content: commits approved curriculum and week changes | Start a workflow, commit storyboards, approve its own requests |
| Strategist | Growth strategy, series and narrators, weekly brief, monthly goals | CEO | None | Change the configuration or the channels |
| Marketer | Titles, descriptions, hashtags; weekly cross-posting drafts | Strategist | None | Post, schedule or boost anything |
| SEO | Keywords per language, title ideas, playlist names | Marketer | None | Change titles or playlists itself |
| Web editor | agentchains.ai episode pages and newsletter drafts | Marketer | None | Publish or send |
| Community | Comment reply drafts, questions worth a video | Strategist | None | Post, like, pin or hide |
| Partnerships | Media kit, partner list, outreach drafts | Strategist | None | Contact anyone |
| Researcher | Weekly trend scan with sources; fact-checks every storyboard | CEO | None | Edit storyboards |
| Writer | Storyboards in three languages; your Sunday outline | CEO | None | Record a voice, commit |
| Producer | Starts `weekly.yml` for an approved week and reports the result | CEO | studio-ops: starts `weekly.yml` | Start it without your approval, or twice |
| Designer | Diagram quality, first frame, thumbnail spec, your Sunday diagram | Producer | None | Change narration or the look of the channel |
| Publisher | Checks the daily publish runs | Producer | studio-ops: re-runs a failed publish-only run once a day | Upload anything, decide what posts |
| Judge | Independent final check of every storyboard and every production run | CEO | studio-content: commits passed storyboards | Rewrite a storyboard, pass one unseen |
| Hindi reviewer, Telugu reviewer | Their language against the English, line by line | Judge | None | Edit the storyboard |
| Compliance | YouTube policies, AI and paid-promotion disclosure, employer confidentiality | CEO | None | Change anything itself |
| Analyst | Monday report and the progress toward 100,000 | CEO | studio-ops: downloads analytics exports | Guess a number |

The Judge reports to the CEO rather than to anyone whose work it checks, and the language reviewers report to the Judge, so nobody grades their own work. Their instructions are in `studio/agents/*/AGENTS.md`; the skills they share are in `studio/skills/`.

## What it costs

These are estimates. The Costs page in Paperclip shows the real figures after the first week; adjust from there.

**ElevenLabs.** About 850 credits per video per language, one per character of narration. A week of 20 pipeline videos is about 17,000 credits, or about 74,000 a month (77,000 if the pipeline also makes the Sunday slot). That needs the Creator plan or above, as the README's cost table says. A narration recorded before is reused for free; recording a changed narration costs again.

**The agents' model use.** Each agent run is a Claude Code session that reads instructions, files and preview frames. A rough estimate for this team's week (seven storyboards, each written, designed and checked in three languages, plus the routines) is **about $200 to $450 a month**, depending on which models you choose: the top of the range with a top model for every agent, the bottom with smaller models for the light agents. The Writer, the Judge and the Designer are about two thirds of it, because they write long storyboards and look at many frames. The first weeks cost more than later ones: more storyboards are written from scratch, and more go back for repairs.

The package sets a monthly limit per agent: Writer $120, Judge $110, Designer $60, CEO $50, Researcher $35, Hindi reviewer $25, Telugu reviewer $25, Marketer $25, Strategist $20, Compliance $20, Producer $15, Analyst $15, Publisher $12, Web editor $12, SEO $10, Community $10, Partnerships $5: $569 in total. A limit is a hard stop that pauses the agent until you raise it or the month ends (Paperclip: `docs/guides/board-operator/costs-and-budgets.md`), so set a company budget too, and start lower if you like. Per-token prices are on [the pricing page](https://platform.claude.com/docs/en/about-claude/pricing); Azure AI Foundry bills the same list prices through Azure.

Paperclip's budgets are in dollars, not tokens: they count what metered token use costs. Use through a Claude subscription login is recorded at $0 and is not limited by them (see "Giving the agents a model"). Each agent also has a cap on turns and minutes per run in `studio/.paperclip.yaml`.

**Hosting.** On your own computer: nothing extra, but the computer must be on and Paperclip running at the routine times. On Azure: roughly $35 to $80 a month for one small Linux VM, or roughly $70 to $150 a month for a container with a managed database (Paperclip's own AWS guide puts the same pieces at about $110 a month). Price your choice with the [Azure pricing calculator](https://azure.microsoft.com/en-us/pricing/calculator/). Use an Azure subscription you may use for this project: a personal subscription, or credits whose terms allow personal projects. An employer's subscription usually does not.

**GitHub Actions.** Free on a public repository. On a private one, a week of production and the daily publish runs use a few hundred minutes a month, inside the free allowance of a personal account.

Nothing here is unlimited. The budgets in Paperclip are the limits that actually hold.

## 1. Run Paperclip

### On your computer (start here)

You need Node.js 24.11 or newer (Paperclip's requirement; this project runs on Node 22 or newer), git, the [GitHub CLI](https://cli.github.com) (`gh`), Claude Code (`npm install -g @anthropic-ai/claude-code`), and what this project needs to render frames: ffmpeg and the render browser (`npx remotion browser ensure`).

```bash
npx paperclipai onboard
```

Onboarding sets Paperclip up with its own embedded database, offers to install it as a background service, and opens it at http://localhost:3100. Without the service, start it later with `npx paperclipai run` (Paperclip: `docs/start/quickstart.md`, `doc/INSTALLING.md`). The default mode, `local_trusted`, needs no login and only listens on your computer (Paperclip: `docs/deploy/deployment-modes.md`).

To use the dashboard from your phone, run Paperclip in `authenticated` mode with `private` exposure and reach it over Tailscale (Paperclip: `docs/deploy/tailscale-private-access.md`).

Routines fire only while Paperclip runs. If your computer is off at a routine's time, the routine runs once when Paperclip starts again.

### On Azure (always on)

**Option A: one small Linux VM (recommended).** It runs exactly what "On your computer" describes, keeps Paperclip's embedded database on its disk, renders frames without a custom image, and is reached privately over Tailscale. With the Azure CLI, signed in to your own subscription:

```bash
az login
az account set --subscription "<your personal subscription>"
az group create --name agentchains-studio --location centralindia
az vm create --resource-group agentchains-studio --name studio \
  --image Ubuntu2404 --size Standard_B2ms --os-disk-size-gb 64 \
  --admin-username studio --generate-ssh-keys
az vm show -d --resource-group agentchains-studio --name studio --query publicIps -o tsv
```

If your Azure CLI does not know the `Ubuntu2404` alias, use the image `Canonical:ubuntu-24_04-lts:server:latest`. Then, on the VM (`ssh studio@<that address>`):

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs git gh ffmpeg
sudo npm install -g @anthropic-ai/claude-code
curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up
git clone https://github.com/<you>/<this repository>.git ~/studio-workspace
cd ~/studio-workspace && npm ci && npx remotion browser ensure
npx paperclipai onboard
```

In onboarding, choose `authenticated` and `private`, bind to the tailnet, and let it install the background service (Paperclip: `docs/deploy/deployment-modes.md`, `doc/INSTALLING.md`). If rendering complains about a missing library, install what [Remotion's Linux dependencies page](https://www.remotion.dev/docs/miscellaneous/linux-dependencies) lists. Once Tailscale works, close the VM's public SSH port in its network security group. Back up `~/.paperclip` (the database and the secrets key) regularly.

**Option B: a container and a managed database.** The pieces map one to one onto Paperclip's AWS guide (Paperclip: `docs/deploy/aws-ecs.md` and its task definition `docker/ecs-task-definition.json`):

| Piece | Azure service | Notes |
|---|---|---|
| The Paperclip server | Azure Container Apps, exactly one replica, never scaled to zero | Scaled to zero, nothing runs on schedule. 2 vCPU and 4 GiB, as in the AWS task definition, because the Writer, the Designer and the Judge render preview frames |
| The image | Your own image built on `ghcr.io/paperclipai/paperclip:latest` (Paperclip: `doc/CHANNELS.md`), in Azure Container Registry | The stock image has Node, git, `gh` and Claude Code, but not ffmpeg or the libraries of the render browser. Add those, or the agents cannot render frames (Paperclip: `Dockerfile`, `docs/deploy/docker.md`) |
| The database | Azure Database for PostgreSQL, flexible server, the newest PostgreSQL version Azure offers (Paperclip's own setups use 17) | One Paperclip process can open up to 73 connections; choose a tier whose `max_connections` allows that, or lower `DATABASE_DEDICATED_CONNECTION_MAX` (Paperclip: `docs/deploy/database.md`) |
| Persistent files | An Azure Files share mounted at `/paperclip` | `PAPERCLIP_HOME`: agent workspaces, the secrets key file, uploads. Back it up |
| Secrets | Azure Key Vault, referenced by the container app | `DATABASE_URL`, `BETTER_AUTH_SECRET`, `PAPERCLIP_SECRETS_MASTER_KEY`, and the model credentials if you set them on the server |

The container's environment, as in the AWS task definition: `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=3100`, `SERVE_UI=true`, `PAPERCLIP_HOME=/paperclip`, `PAPERCLIP_INSTANCE_ID=default`, `PAPERCLIP_CONFIG=/paperclip/instances/default/config.json`, `PAPERCLIP_DEPLOYMENT_MODE=authenticated`, `PAPERCLIP_DEPLOYMENT_EXPOSURE=public`, `PAPERCLIP_PUBLIC_URL=https://<your address>`, `PAPERCLIP_MIGRATION_AUTO_APPLY=true` and `HEARTBEAT_SCHEDULER_ENABLED=true`, plus the secrets above. Health probe: `/api/health` on port 3100. Container Apps can serve the app on a subdomain of agentchains.ai with a managed certificate; that address is then `PAPERCLIP_PUBLIC_URL`. After you have created your own account, add `PAPERCLIP_AUTH_DISABLE_SIGN_UP=true` so nobody else can sign up. Keep a copy of the secrets master key outside Azure too: without it, the secrets stored in Paperclip cannot be read (Paperclip: `docs/deploy/secrets.md`, `docs/deploy/environment-variables.md`).

**Never make the Paperclip machine a self-hosted GitHub Actions runner** for this repository. Runner jobs receive the ElevenLabs, YouTube and OneDrive secrets on the machine they run on, and that is the machine where the agents work. `weekly.yml` and the publish workflow stay on GitHub's runners.

## 2. Import the studio

On the machine where Paperclip runs, from the root of this repository:

```bash
npx paperclipai company import ./studio --dry-run
npx paperclipai company import ./studio
```

For a Paperclip on Azure behind a public address, sign the command line in first with `npx paperclipai auth login --api-base https://<your address>` and add `--api-base https://<your address>` to both commands (Paperclip: `doc/CLI.md`). Or zip the `studio` folder and upload it under Company Settings, Import, with **Start imported agents and routines paused** left on.

What to expect (Paperclip: `docs/guides/board-operator/importing-and-exporting.md`):

- 1 company, 17 agents, 11 skills, 2 projects, 14 routines and 2 one-time tasks.
- **The routines arrive paused and the one-time tasks in the backlog,** whichever way you import, because the package says so. Nothing fires until you activate it.
- The web importer also parks the agents. The command line has no such option: its agents arrive active, but with no timer heartbeats, every routine paused and both one-time tasks in the backlog, they have nothing to do until you start something.
- The preview warns that the package "declares schemaVersion 5". It concerns task history (comments, attachments) that this package does not carry; ignore it. The preview also lists the environment inputs each agent can be given (the GitHub tokens and the private word list); they are optional at import and set in step 3.
- Paperclip's import guide shows agents as `AGENT.md`; its importer reads `AGENTS.md`, which is what the package uses.

## 3. After the import

1. **Add the goal.** Paperclip does not create goals from a package. Under Goals, add: "Grow the agentchains.ai channels in English, Hindi and Telugu toward 100,000 subscribers in total within a year by publishing three good Shorts a day, one per language", with the date you start. The Analyst measures from that date.
2. **Set a company budget** under Costs, Budgets. $600 a month covers the agents' limits; start lower if you prefer.
3. **Give both projects a workspace.** Open Weekly cycle and Growth and add a workspace with this repository's URL, which Paperclip clones, or the path of a separate clone on the same machine (Paperclip: `docs/guides/board-operator/execution-workspaces-and-runtime-services.md`). Its dependencies must be installed: give the workspace the setup command `npm ci`, or run `npm ci` once in the checkout (and `npx remotion browser ensure` if the render browser is not on the machine yet).
   - **The workspace must not contain a `.env` with keys.** The project's MCP server and command line read `.env`; a `.env` holding the ElevenLabs key, YouTube tokens or OneDrive tokens would hand the agents the power to spend and publish. Never point a workspace at your own working copy if it has a filled `.env`.
   - Keep the projects on Paperclip's default shared workspace, and leave the experimental isolated workspaces off. The agents hand storyboards to each other through the shared checkout.
   - If the repository is private, Paperclip also needs a company secret named `GH_TOKEN` to clone it; the studio-content token of the next step will do.
4. **Create two GitHub tokens** (fine-grained, at github.com, Settings, Developer settings), each for this repository only, with an expiry date you will remember:
   - **studio-content**: Contents read and write, Actions read. For the CEO and the Judge, who commit approved and checked files.
   - **studio-ops**: Actions read and write, Contents read. For the Producer, the Publisher and the Analyst, who start or read workflows.

   Neither gets the Workflows permission, so no agent can change a workflow, and neither can touch secrets. Store each token as a company secret, then, in each of those five agents' Environment variables, bind `GH_TOKEN` to its secret and set `GH_REPO` to `owner/name` of this repository (Paperclip: `docs/deploy/secrets.md`). The other twelve agents get no token.
5. **The private word list (recommended).** Store a company secret with the words that must never appear in anything public, separated by commas: your employer's name, its products, projects and internal names. Bind it as `CONFIDENTIAL_TERMS` to the Judge and to Compliance. They search every storyboard for those words without ever printing them. The list never goes into this repository.
6. **Give the agents a model** (next section).
7. **Decide who starts production.** If `weekly.yml` has a Friday schedule of its own, it spends credits whether or not you approved the plan in Paperclip. For the approval to be the gate, remove that schedule and let the Producer start it; if you keep the schedule, the Paperclip approval only chooses the topics. The setup check in the next step tells you whether the schedule is there.
8. **Resume the agents, then run the setup check.** Open the task "Check the studio's tools" (assigned to the Producer) and move it to Todo; if the Producer does not pick it up, wake it from its page. It checks the workspace, the MCP server, rendering, GitHub, which kind of model credential the agents use, and that no pipeline credential is within the agents' reach, and tells you what to fix. It spends nothing.
9. **Ask for the channel recommendation.** Move "Recommend the channel setup" (assigned to the Strategist) to Todo: three channels or one, names and handles, the language label and the agentchains.ai mark on the first frame and thumbnail, the first playlists.
10. **Activate the routines in steps** (next section but one), and try one week by hand first: run "Plan next week" once from its page and watch the plan, the approval request and the storyboard tasks appear. Reject the approval if you are not ready to spend.

## Connecting the project's MCP server

There is nothing to register in Paperclip. The agents run Claude Code inside the project workspace, which is a checkout of this repository. Claude Code reads the repository's `CLAUDE.md` and starts the `youtube-shorts` MCP server listed in `.mcp.json`; in a non-interactive run it loads a project's servers without asking. That is why the workspace needs `npm ci`, and why the agents' instructions begin by checking that they are in the checkout and that `list_topics` answers.

If the setup check reports that the youtube-shorts tools are missing:

- **Do not attach Paperclip-managed MCP connections (Tools and Access) to these agents.** When an agent has one, Paperclip starts Claude Code with a strict MCP configuration that leaves out the repository's own server (Paperclip: `packages/adapters/claude-local/src/server/execute.ts`).
- **Give the model credential as an environment variable** (next section) rather than through a saved connection in Paperclip's AI connection picker. With a saved connection, Paperclip's Claude CLI engine starts Claude Code with user settings only, which also leaves out the project's servers.
- The agents can still work through the command line (`npm run yts -- validate`, `stills`, `topics`), which the skills give as a fallback, but the MCP tools are the intended way.

The tools that spend or publish fail safely in any case. `produce_short` with a real voice refuses without `confirmSpend` and needs the ElevenLabs key; `upload_short` and `approve_slots` need `confirm: true` and credentials the agents do not have. The agents are also told never to call them.

## Giving the agents a model

Every agent runs Claude Code (Paperclip's `claude_local` adapter, set in `studio/.paperclip.yaml`; Paperclip: `docs/adapters/claude-local.md`). No model is named in the package; choose one per agent on its configuration page, or leave Paperclip's default. Claude Code needs one of these credentials:

1. **An Anthropic API key** from the [Claude Console](https://console.anthropic.com). Store it as a company secret and bind it as `ANTHROPIC_API_KEY` in each agent's Environment variables. Paperclip's budgets count this use.
2. **Azure AI Foundry** (Microsoft Foundry), with an Azure subscription you may use for this project. Deploy Anthropic's models in a Foundry resource, then give Claude Code these variables, on the server or per agent:
   - `CLAUDE_CODE_USE_FOUNDRY=1`;
   - `ANTHROPIC_FOUNDRY_RESOURCE`, the resource name alone (not a URL);
   - `ANTHROPIC_FOUNDRY_API_KEY` as a secret, or no key and Microsoft Entra ID instead (`az login` on a VM, a managed identity in a container, with the Foundry User role on the resource);
   - the model-pinning variables that [Claude Code's Foundry page](https://code.claude.com/docs/en/microsoft-foundry) lists, set to the deployment names you created, so it uses exactly the models you deployed.

   Foundry bills through Azure at Anthropic's list prices. The project's own storyboard writer can use the same resource (README, "Posting every day").
3. **A Claude chat subscription is not an API key.** Claude Code can sign in with a Claude plan, and Paperclip's adapter can use that login, but Paperclip records subscription use as $0, so the budgets above cannot limit it, and the plan's usage limits are shared with your own use of Claude. Seventeen agents on schedules are not what a personal plan is for; check Anthropic's terms for your plan. Use option 1 or 2 for the studio. GitHub Actions cannot use a subscription either.

   On your own computer this matters even if you choose nothing: when you are signed in to Claude Code with a plan and an agent has neither an API key nor the Foundry settings, it uses your login. Each agent's "Test Environment" button shows which credential it will use, and the setup check reports it.

Never paste a key into a chat, a task or a comment; store it as a Paperclip secret. A key that was ever pasted somewhere else should be revoked and replaced.

Choose stronger models for the Writer, the Judge and the Designer, where accuracy and the picture are made, and smaller, cheaper ones for the Publisher, Community, SEO, Partnerships and the Web editor.

## Rolling it out in steps

All 14 routines arrive paused. Turn them on in three steps, so that the cost grows with what you actually use:

1. **Making the videos** (first week): "Plan next week", "Weekend review reminder", "Daily publish check", and "Monthly compliance audit". These need the CEO, Writer, Designer, Judge, both language reviewers, Researcher, Compliance, Marketer, Producer and Publisher.
2. **Learning** (once videos are public): "Monday analytics report", "Trend scan", "Keyword brief", "Strategy brief", "Monthly strategy review", and "Sunday video kit" when you start recording on Sundays.
3. **Reaching out** (when you are ready to review drafts every week): "Promo pack", "Newsletter draft", "Comment replies" and, once a channel has an audience, "Partnerships review".

A routine whose first scheduled time passed while it was paused runs once as soon as you activate it. That is harmless: nothing is spent, and a plan that runs early only asks for your approval. Do not turn on timer heartbeats for the agents: routines and assignments wake them, and idle wake-ups cost tokens.

## Approvals, budgets and hard stops

| Risk | What stops it |
|---|---|
| Spending ElevenLabs credits | Agents hold no ElevenLabs key. The only way to record voices is `weekly.yml`, which only the Producer starts, after reading your approval of that exact week and budget. Only a board user can decide a Paperclip approval |
| Publishing | Agents hold no YouTube or OneDrive credentials. Only the publish workflow uploads, and only what you moved into Approved |
| Posting, sending, replying | Agents hold no social media or email credentials. Every draft comes to you on an item-by-item card, and you post or send it |
| Hiring more agents | `requireBoardApprovalForNewAgents` is on: a new agent needs your approval. Only the CEO may ask; the other agents cannot create agents or skills |
| Runaway model use | A monthly limit per agent, a company limit you set, a cap on turns and minutes per run, and one run at a time per agent (two for the Writer and the Judge) |
| Changing the pipeline | The GitHub tokens have no Workflows permission, and the agents are told never to edit code, workflows or `config/channel.json` |
| Your employer and day job | Every agent's rules forbid it; Compliance and the Judge check every storyboard, with your private word list when you set it |
| Hostile comments | Comments are data in every agent's rules. For a stronger fence, put Community on Paperclip's `low_trust_review` preset, scoped to the Growth project (Paperclip: `doc/LOW-TRUST-PRESETS.md`) |

**An optional hard stop in GitHub.** Agent instructions are strong, but they are instructions. If you want a stop no agent can talk its way past, put the job of `weekly.yml` that records voices in a GitHub environment with yourself as required reviewer (repository Settings, Environments), and move the ElevenLabs secret into that environment. Every production run then waits for one more tap from you in the GitHub app. Do not do this for the publish workflow, or it will wait every day.

## What is still missing

The studio is ready to import, but parts of the loop depend on work outside this package:

- **`weekly.yml` and the publish workflow** come with the weekly automation (Friday production into the OneDrive Review folders, daily publishing of what you approved). Until they are in this repository, the Producer has nothing to start, and the older `daily.yml`, which makes and uploads in one run, keeps working as before; the agents never start it. The Producer reads `weekly.yml`'s inputs before every run. It needs a way to make exactly the approved topics (an input, or `content/weeks/overrides.json`, which the CEO commits) and to leave out your Sunday slot; the setup check reports what the workflow offers.
- **Analytics.** The Analyst can only read YouTube Analytics through a workflow, because agents hold no YouTube credentials. That needs an `analytics.yml` workflow that exports last week's per-video numbers as an artifact, and YouTube tokens with read access to analytics: the tokens made by `scripts/youtube-auth.ts` have only the `youtube.force-ssl` scope, which is not among the scopes the YouTube Analytics API lists. Until then, attach a YouTube Studio export to the Monday task, or the report covers only what was published.
- **Comments.** Likewise, Community needs a `comments.yml` workflow that exports new comments. Until then, paste the comments you want answered into its task.
- **The language label and the agentchains.ai mark.** Every first frame and thumbnail should say English, हिंदी or తెలుగు and carry the agentchains.ai mark. Storyboard text cannot do that (it is plain Latin and the same in every language), so the video template has to draw them. The Designer checks for them and writes the proposal; until the template draws them, they are missing.
- **Thumbnails.** The pipeline does not make or set thumbnails. The Designer writes a thumbnail spec per video and language, with a frame of the video, for you to apply in YouTube Studio wherever YouTube lets a Short have one.
- **Narrators.** The plan names a narrator per language (the calm teacher or the roasting senior engineer). The storyboard records it in its `persona` field and the voice-over uses that narrator's voice once the narrator work is in this repository; until then every video is the default voice, in the teacher tone.
- **Title convention.** The storyboard guide asks for Hindi and Telugu titles in Latin letters with the concept name in English. The SEO specialist proposes titles in native script with English keywords as an alternative; the guide's rule stands until you approve a change in a weekly plan.

## Changing the studio

Edit the files in `studio/` and import again into the same company, or change agents and routines in Paperclip and export the company to compare. Keep `studio/.paperclip.yaml` in Paperclip's simple YAML: two-space indentation, lists two spaces under their key, one value per line, no comments after a value, and double quotes around a value with a colon in a list. The shared rules block at the end of every `AGENTS.md` is the same in all seventeen; change it everywhere at once.

## Paperclip documents used

All in https://github.com/paperclipai/paperclip at commit `629281b1e8a4bae014d682a99aa6cd790508414d`:

- Package format: `docs/companies/companies-spec.md`, and the reader it describes: `server/src/services/company-portability.ts`, `packages/shared/src/validators/company-portability.ts`
- Running it: `docs/start/quickstart.md`, `doc/INSTALLING.md`, `docs/deploy/deployment-modes.md`, `docs/deploy/tailscale-private-access.md`, `doc/CLI.md`, `doc/CHANNELS.md`
- Deploying it: `Dockerfile`, `docs/deploy/docker.md`, `docs/deploy/database.md`, `docs/deploy/aws-ecs.md`, `docker/ecs-task-definition.json`, `docs/deploy/environment-variables.md`, `docs/deploy/secrets.md`
- Operating it: `docs/guides/board-operator/importing-and-exporting.md`, `docs/guides/board-operator/approvals.md`, `docs/guides/board-operator/costs-and-budgets.md`, `docs/guides/board-operator/managing-agents.md`, `docs/guides/board-operator/managing-tasks.md`, `docs/guides/board-operator/org-structure.md`, `docs/guides/board-operator/execution-workspaces-and-runtime-services.md`, `docs/api/approvals.md`, `docs/api/routines.md`, `docs/adapters/claude-local.md`, `doc/agent-personas.md`, `doc/LOW-TRUST-PRESETS.md`
