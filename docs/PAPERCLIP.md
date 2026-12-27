# Running the studio with Paperclip

[Paperclip](https://github.com/paperclipai/paperclip) runs a "company" of AI agents: an org chart, tasks, approvals, schedules, budgets and a dashboard you can use from your phone. The `studio/` folder of this repository is such a company, ready to import: Akhilreddydanda Studio, the team behind the Akhilreddydanda channels. It has 17 agents, 11 skills that teach them this project, 14 scheduled routines that make up the week, and two one-time tasks to get started.

This guide says what Paperclip adds, what it does not, what actually protects you, how to run it on your computer or on Azure, how to import the studio and connect it to the pipeline, how to give the agents a model, and what it all costs. Paths marked "(Paperclip)" are files in the Paperclip repository; they were checked against its commit `629281b1` of 28 November 2026.

## What Paperclip adds, and what it does not

**It adds:**

- **A weekly plan you approve from your phone.** Every Friday the CEO proposes next week's seven topics, the narrator of each video and the ElevenLabs budget. You approve, reject or ask for changes in Paperclip's approval inbox; the card shows the week, the topics in day order (each channel's own when they differ), your Sunday slot and the budget.
- **A team that writes and checks every storyboard.** The Writer writes each storyboard in English, Hindi and Telugu, the Designer improves the picture, and the Judge brings in the Hindi and Telugu reviewers, the Researcher, Compliance and the Marketer, checks everything again and collects what passes for you.
- **A finished week handed to you in two taps.** When every storyboard has passed and the Producer has checked that one production run would make exactly what you approved, you get one task: merge the week's pull request at the commit the Producer checked, then start `weekly.yml`. The Producer and the Judge then check the run before the CEO tells you the week is ready to review.
- **Somebody watching.** The Publisher checks every evening what the publish workflow did and tells you only what needs you. The Analyst reports every Monday on views, retention, swipe-aways and subscribers per video and per narrator.
- **Drafts for everything outside the videos.** Comment replies, posts for Instagram Reels, LinkedIn and X, the weekly Akhilreddydanda newsletter and episode pages, outreach to sponsors: all drafted for you to approve item by item, and posted or sent by you.
- **Your Sunday video, prepared.** Every Wednesday the Writer and the Designer prepare a kit for the video you record on camera on Sunday: talking points, the diagram as a silent video and stills, the title and the thumbnail text. The pipeline keeps that slot free.
- **Budgets and a record.** Every agent has a monthly spending limit (enforced once you have run the step in "After the import"), and every run, approval and change is logged.

**It does not:**

- **Make or publish videos.** The GitHub Actions workflows of this repository do that, with the ElevenLabs, YouTube and OneDrive credentials stored as GitHub secrets. No agent holds any of those credentials, and no agent can start a workflow.
- **Keep the channels running.** Publishing never depends on Paperclip being up: the publish workflow uploads what you moved into the OneDrive Approved folders on its own schedule. If Paperclip is down for a week, the only things that do not happen by themselves are the Friday plan and the checked storyboards; you can start `weekly.yml` yourself from the repository's Actions tab, and it writes the missing storyboards with the project's own writer.
- **Post or send anything.** Every reply, post, page, newsletter and email is a draft until you post or send it yourself.
- **Grow the channels by itself.** 100,000 subscribers in a year is about 1,900 new subscribers a week. What moves that is whether people stop scrolling, how long they watch, regular posting and topics people search for. The studio measures these and plans from them; it cannot buy them, and the agents are told never to fake them.

## Your week

| When (India time) | What happens | What you do |
|---|---|---|
| Friday 09:13 | The CEO plans next week and asks you to approve seven topics, the narrators and about 19,000 ElevenLabs credits | Approve, reject or comment, in Paperclip. Nothing is spent yet |
| Friday | The storyboards are written, designed and checked in all three languages, and collected on the week's branch of the studio's fork | Nothing |
| When the week is ready, usually Friday evening | The Producer checks the week; you get one task with the week's pull request and the run to start | Merge the pull request, then start Weekly Shorts in the Actions tab. This is when credits are spent |
| After your run | The week's 20 videos land in the OneDrive Review folders; the Producer and the Judge check the run | Nothing |
| Saturday 10:07 | The CEO sends you one review task for the week | Watch the videos, and move each one that may be posted into its Approved folder |
| Sunday | Your own video, from the kit prepared on Wednesday | Record it if you want to, and upload it yourself. Only when it is on a topic that channel has not shown yet: run `npm run yts -- own <topic> -l <language>` and commit `content/own-videos.json` |
| Every day | The publish workflow uploads one approved video per channel at its time; the Publisher checks at 21:43 | Act only if the Publisher asks |
| During the week | Drafts arrive on item-by-item cards: comment replies, social posts, the newsletter | Approve what you like, then post it yourself |
| Monday 09:37 | The Analyst's report | Read it (two minutes) |

With English alone (`languages` in `config/channel.json`), the week is six topics and six videos, about 5,000 credits, written and checked in English only.

Three decisions a week are yours alone: approving Friday's plan and budget, merging the week and starting its production, and moving videos into Approved over the weekend. Nothing is spent and nothing is posted without them.

## The team

The org chart, the principles and who decides what are in `studio/COMPANY.md`. In short:

| Agent | Job | Reports to | GitHub | Never |
|---|---|---|---|---|
| CEO | Plans the week, asks for approval, creates the week's tasks, hands you the finished week | You | studio-read; studio-fork for the week's plan files | Start a workflow, approve its own requests |
| Strategist | Growth strategy, series and narrators, weekly brief, monthly goals | CEO | None | Change the configuration or the channels |
| Marketer | Titles, descriptions, hashtags; weekly cross-posting drafts | Strategist | None | Post, schedule or boost anything |
| SEO | Keywords per language, title ideas, playlist names | Marketer | None | Change titles or playlists itself |
| Web editor | Akhilreddydanda episode pages and newsletter drafts | Marketer | None | Publish or send |
| Community | Comment reply drafts, questions worth a video | Strategist | None | Post, like, pin or hide |
| Partnerships | Media kit, partner list, outreach drafts | Strategist | None | Contact anyone |
| Researcher | Weekly trend scan with sources; fact-checks every storyboard | CEO | None | Edit storyboards |
| Writer | Storyboards in three languages; your Sunday outline | CEO | None | Record a voice, commit |
| Producer | Checks that the week is ready and that one run would make exactly what you approved; follows your run | CEO | studio-read | Start a workflow |
| Designer | Diagram quality, first frame, thumbnail spec, your Sunday diagram | Producer | None | Change narration or the look of the channel |
| Publisher | Checks the daily publish runs | Producer | studio-read | Upload anything, decide what posts |
| Judge | Independent final check of every storyboard and every production run | CEO | studio-read; studio-fork for passed storyboards | Rewrite a storyboard, pass one unseen |
| Hindi reviewer, Telugu reviewer | Their language against the English, line by line | Judge | None | Edit the storyboard |
| Compliance | YouTube policies, AI and paid-promotion disclosure, employer confidentiality | CEO | None | Change anything itself |
| Analyst | Monday report and the progress toward 100,000 | CEO | studio-read | Guess a number |

The Judge reports to the CEO rather than to anyone whose work it checks, and the language reviewers report to the Judge, so nobody grades their own work. Their instructions are in `studio/agents/*/AGENTS.md`; the skills they share are in `studio/skills/`.

## What actually protects you

Read this before you give the studio anything.

The agents run Claude Code without permission prompts and with a shell (Paperclip: `docs/adapters/claude-local.md`, `dangerouslySkipPermissions` is on by default), as the same operating-system user as Paperclip itself. Whatever Paperclip can read, an agent can read: its secrets key, `~/.paperclip/instances/default/secrets/master.key`, which decrypts every secret stored in Paperclip, including the tokens bound to other agents; and its database, which on your computer and on the VM is an embedded PostgreSQL on the same machine with a fixed local password (Paperclip: `docs/deploy/secrets.md`, `server/src/index.ts`). Paperclip's own documentation says that private file modes do not isolate agents running as the same OS user (Paperclip: `doc/connections/AI-CONNECTIONS.md`). Its only confinement, `filesystemScope` and `networkScope`, works only on Linux and only on its Claude CLI engine, and is off by default (Paperclip: `doc/spec/agent-runs.md`); that engine also leaves out this repository's MCP server ("Connecting the project's MCP server").

Paperclip's approvals, per-agent secret bindings, permissions and budgets are enforced through Paperclip's own interface. They stop mistakes and keep a record, and they are worth setting up. They do not stop an agent that a web page, a comment or a workflow log has talked into misbehaving, because such an agent can go around that interface. So the studio is set up so that nothing within its reach can spend, publish or change what the pipeline runs:

- **No pipeline credential where the agents run.** The ElevenLabs, YouTube and OneDrive credentials live only in GitHub secrets. On your own computer Paperclip runs under a user account of its own, which cannot read your working copy and its `.env`. Every agent runs `scripts/studio-check-credentials.sh` at the start of every run (it is in the rules all seventeen share), and so does the setup check: it looks for those credentials, for model keys other than the agents' own in `.env` files and in other accounts' shell profiles, for GitHub and Paperclip logins, and for any other account's home folder it can open, or enter without listing it (as `chmod 711` or `751` leaves a home to other accounts: a file there whose path can be guessed, such as your working copy's `.env`, is still readable), and stops the run when it finds one.
- **No GitHub power that matters.** The studio's two tokens read this repository and write only to the studio's own fork. Neither can change this repository or start a workflow, so storyboards reach the repository only through the pull request you merge, and production runs only when you start it. Never sign in to GitHub on the Paperclip machine (`gh auth login`, stored git passwords) and never leave a Paperclip board login there: an agent could use either.
- **Limits outside Paperclip.** A monthly spend limit on the Claude Console workspace of the agents' model key, and a credit limit on the ElevenLabs key that GitHub uses (ElevenLabs lets you set one per key), hold whatever happens inside Paperclip.

Treat every secret you store in Paperclip as available to every agent, and store only ones whose full power you accept without being asked.

## What it costs

These are estimates. The Costs page in Paperclip shows the real figures after the first week; adjust from there.

**ElevenLabs.** About 850 credits per video per language, one per character of narration. A week of 20 pipeline videos is about 17,000 credits, or about 74,000 a month (77,000 if the pipeline also makes the Sunday slot). That needs the Creator plan or above, as the README's cost table says. A narration recorded before is reused for free; recording a changed narration costs again. Put a credit limit on the key you store in GitHub, a little above a month of production, so that no mistake anywhere can spend more.

**The agents' model use.** Each agent run is a Claude Code session that reads instructions, files and preview frames. A rough estimate for this team's week (seven storyboards, each written, designed and checked in three languages, plus the routines) is **about $200 to $450 a month**, depending on which models you choose: the top of the range with a top model for every agent, the bottom with smaller models for the light agents. The Writer, the Judge and the Designer are about two thirds of it, because they write long storyboards and look at many frames. The first weeks cost more than later ones: more storyboards are written from scratch, and more go back for repairs.

The package sets a monthly limit per agent: Writer $120, Judge $110, Designer $60, CEO $50, Researcher $35, Hindi reviewer $25, Telugu reviewer $25, Marketer $25, Strategist $20, Compliance $20, Producer $15, Analyst $15, Publisher $12, Web editor $12, SEO $10, Community $10, Partnerships $5: $569 in total. **The import alone does not enforce them.** It keeps each number on its agent but creates no budget policy, and only a budget policy pauses an agent (Paperclip: `server/src/services/company-portability.ts`, `server/src/modules/agent-lifecycle/adapters/records.ts`, `server/src/services/budgets.ts`). The script in "After the import", step 2, saves them; from then on a limit is a hard stop that pauses the agent until you raise it or the month ends (Paperclip: `docs/guides/board-operator/costs-and-budgets.md`). The same script sets a company budget of $600. Per-token prices are on [the pricing page](https://platform.claude.com/docs/en/about-claude/pricing); Azure AI Foundry bills the same list prices through Azure.

Paperclip's budgets are in dollars, not tokens: they count what metered token use costs. Use through a Claude subscription login is recorded at $0 and is not limited by them (see "Giving the agents a model"). Each agent also has a time limit per run in `studio/.paperclip.yaml` (`timeoutSec`), which holds on every engine; its turn limit (`maxTurnsPerRun`) only applies on Paperclip's Claude CLI engine, not on the default engine, ACP (Paperclip: `packages/adapters/claude-local/src/server/execute.ts`). Because Paperclip's budgets are guards rather than walls ("What actually protects you"), also set a monthly spend limit on the Claude Console workspace that the agents' key belongs to (Console, Workspaces, the workspace, Spend limits). Give the studio a workspace of its own for that.

**Hosting.** On your own computer: nothing extra, but the computer must be on and Paperclip running at the routine times. On Azure: roughly $35 to $80 a month for one small Linux VM, or roughly $70 to $150 a month for a container with a managed database (Paperclip's own AWS guide puts the same pieces at about $110 a month). Price your choice with the [Azure pricing calculator](https://azure.microsoft.com/en-us/pricing/calculator/). Use an Azure subscription you may use for this project: a personal subscription, or credits whose terms allow personal projects. An employer's subscription usually does not.

**GitHub Actions.** Free on a public repository. On a private one, a week of production and the daily publish runs use a few hundred minutes a month, inside the free allowance of a personal account.

Nothing here is unlimited. The limits that actually hold are the ones outside Paperclip: the ElevenLabs key's credit limit and the Console workspace's spend limit.

## 1. Run Paperclip

For real use, run Paperclip on a small VM of its own (Option A below): nothing of yours is on it. Your own computer is fine for trying the studio out, set up as this section says.

### On your computer

You need Node.js 24.11 or newer (Paperclip's requirement; this project runs on Node 22 or newer), git, the [GitHub CLI](https://cli.github.com) (`gh`), Claude Code (`npm install -g @anthropic-ai/claude-code`), and what this project needs to render frames: ffmpeg and the render browser (`npx remotion browser ensure`).

1. **Give Paperclip a user account of its own.** Create a standard (not administrator) user on your computer, for example `studio`, and install and run Paperclip as that user. It must not be able to read your own files: your working copy of this repository and its `.env`, your GitHub and Paperclip logins, your browser. On Windows, a standard user cannot open another user's folder. On macOS, other users can read your home folder by default, apart from folders such as Documents and Desktop; on Linux it depends on the distribution. On both, close it with `chmod 700 ~`, run as yourself: `chmod 711` or `751` hides only the listing, and a file at a path that can be guessed stays readable. Every agent run, and the setup check, reports any other home folder the studio account can open or enter, and the `.env` files and shell profiles it can read there. Running Paperclip under your own account would put everything you can read within every agent's reach.
2. **Start it in authenticated mode.** As that user:

   ```bash
   npx paperclipai onboard
   ```

   Onboarding sets Paperclip up with its own embedded database and offers to install it as a background service. Without the service, start it later with `npx paperclipai run` (Paperclip: `docs/start/quickstart.md`, `doc/INSTALLING.md`). Choose **Advanced setup**, then at **Reachability** either **Custom**, with **Auth mode** Authenticated, **Exposure profile** Private network and **Bind host** `127.0.0.1` (this computer only; Paperclip's address is then `http://localhost:3100`), or **Tailnet**, to reach it from your phone too (next paragraph). Both are `authenticated` mode with `private` exposure; **Quickstart** and **Trusted local** set up `local_trusted`, which you do not want. In `local_trusted` mode any request from your computer counts as you, the owner, unless Paperclip can tell that it comes from an agent run (Paperclip: `docs/deploy/deployment-modes.md`, `server/src/middleware/auth.ts`). On native Windows it cannot tell at all, so an agent's request could approve its own spending request; on macOS and Linux it recognises agent processes by markers in their environment, which a process an agent starts in the background with a clean environment does not carry (Paperclip: `server/src/middleware/local-agent-process-boundary.ts`).
3. **Sign the command line in from your own account,** not from the studio account: `npx paperclipai auth login --api-base <Paperclip's address>`, for example `http://localhost:3100`. The login is then stored in your home folder, out of the agents' reach.

To use the dashboard from your phone, install Tailscale on the computer and the phone, start it, and choose **Tailnet** in onboarding: Paperclip then listens on the computer's Tailscale address only, so its address is `http://<the computer's Tailscale IP>:3100` everywhere, on the computer itself too, where nothing answers at `localhost` (`tailscale ip -4` prints the IP). While Tailscale is off, Paperclip does not start at all (Option A below says more). For its Tailscale name instead (MagicDNS, such as `http://my-laptop.<your tailnet>.ts.net:3100`), allow the name: when onboarding asks for allowed private hostnames, or later with `npx paperclipai allowed-hostname <name>` as the studio user and a restart of Paperclip (Paperclip: `docs/deploy/tailscale-private-access.md`).

Routines fire only while Paperclip runs. If your computer is off at a routine's time, the routine runs once when Paperclip starts again.

### On Azure (always on)

**Option A: one small Linux VM (recommended).** It keeps Paperclip's embedded database on its disk, renders frames without a custom image, holds nothing of yours, and is reached privately over Tailscale. With the Azure CLI, signed in to your own subscription:

```bash
az login
az account set --subscription "<your personal subscription>"
az group create --name akhilreddydanda-studio --location centralindia
az vm create --resource-group akhilreddydanda-studio --name studio \
  --image Ubuntu2404 --size Standard_B2ms --os-disk-size-gb 64 \
  --admin-username studio --generate-ssh-keys
az vm show -d --resource-group akhilreddydanda-studio --name studio --query publicIps -o tsv
```

If your Azure CLI does not know the `Ubuntu2404` alias, use the image `Canonical:ubuntu-24_04-lts:server:latest`. Then, on the VM (`ssh studio@<that address>`):

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs git gh ffmpeg
sudo npm install -g @anthropic-ai/claude-code
curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up
npx paperclipai onboard --bind tailnet
```

Tailscale is started before onboarding, and onboarding uses the Tailnet setting (`--bind tailnet`, or **Advanced setup** and **Reachability: Tailnet**). Paperclip then requires a login (`authenticated` mode, `private` exposure) and listens only on the address Tailscale gives the VM, on port 3100, over plain http, which Tailscale encrypts between your devices. It looks for that address at every start, and without one it does not start at all: it stops with "server.bind=tailnet requires a detected Tailscale address" (Paperclip: `server/src/config.ts`, `packages/shared/src/network-bind.ts`). So Tailscale must be up whenever Paperclip starts, after every reboot of the VM too: `sudo systemctl enable --now tailscaled` makes sure it starts with the VM, and `sudo tailscale up` signs the VM in once. Let onboarding install the background service, and answer yes when it asks whether Paperclip may keep running after logout, so that the service starts with the VM rather than at your next login. The service starts Paperclip again five seconds after it stops, but gives up after five tries within a minute (Paperclip: `cli/src/services/service-manager.ts`); when Tailscale came up later than that, run `npx paperclipai service start` as the studio user once it is up (`npx paperclipai service status` and `service logs` say whether Paperclip runs, and why not). Paperclip's address is then `http://<the VM's Tailscale IP>:3100`; `tailscale ip -4` on the VM prints the IP. To use the VM's Tailscale name instead (MagicDNS, such as `http://studio.<your tailnet>.ts.net:3100`), allow the name: when **Advanced setup** asks for allowed private hostnames, or later on the VM with `npx paperclipai allowed-hostname <name>` and a restart of Paperclip; until then Paperclip refuses requests to that name (Paperclip: `docs/deploy/tailscale-private-access.md`, `docs/deploy/deployment-modes.md`, `doc/INSTALLING.md`, `cli/src/config/server-bind.ts`, `server/src/middleware/private-hostname-guard.ts`). Paperclip clones this repository into the agents' workspace itself (step 3 of "After the import"), so there is nothing to clone by hand. Do not run `gh auth login` on the VM, store no git passwords there, and run the board-level commands of this guide (`auth login`, the import, the board key) from your own computer with `--api-base http://<the VM's Tailscale IP or allowed name>:3100`: anything signed in on the VM is within the agents' reach. Keep nothing else on the VM and give it no Azure role or managed identity: the agents run as its user, which may use `sudo`. In Tailscale's access controls, tag the VM (for example `tag:studio`) and let your own devices reach it but not the VM reach them; the default policy lets every device reach every other, which would put your other devices within the agents' reach. If rendering complains about a missing library, install what [Remotion's Linux dependencies page](https://www.remotion.dev/docs/miscellaneous/linux-dependencies) lists. Once Tailscale works, close the VM's public SSH port in its network security group. Back up `~/.paperclip` (the database and the secrets key) regularly.

**Option B: a container and a managed database.** The pieces map one to one onto Paperclip's AWS guide (Paperclip: `docs/deploy/aws-ecs.md` and its task definition `docker/ecs-task-definition.json`):

| Piece | Azure service | Notes |
|---|---|---|
| The Paperclip server | Azure Container Apps, exactly one replica, never scaled to zero | Scaled to zero, nothing runs on schedule. 2 vCPU and 4 GiB, as in the AWS task definition, because the Writer, the Designer and the Judge render preview frames |
| The image | Your own image built on `ghcr.io/paperclipai/paperclip:latest` (Paperclip: `doc/CHANNELS.md`), in Azure Container Registry | The stock image has Node, git, `gh` and Claude Code, but not ffmpeg or the libraries of the render browser. Add those, or the agents cannot render frames (Paperclip: `Dockerfile`, `docs/deploy/docker.md`) |
| The database | Azure Database for PostgreSQL, flexible server, the newest PostgreSQL version Azure offers (Paperclip's own setups use 17) | One Paperclip process can open up to 73 connections; choose a tier whose `max_connections` allows that, or lower `DATABASE_DEDICATED_CONNECTION_MAX` (Paperclip: `docs/deploy/database.md`) |
| Persistent files | An Azure Files share mounted at `/paperclip` | `PAPERCLIP_HOME`: agent workspaces, the secrets key file, uploads. Back it up. `npm ci` in a workspace creates symbolic links in `node_modules/.bin`, which an SMB share only stores when it is mounted with the `mfsymlinks` option. Use an NFS share (Paperclip's AWS guide uses EFS, which is NFS), or mount the SMB share with `mfsymlinks`; otherwise the workspace's setup command fails |
| Secrets | Azure Key Vault, referenced by the container app | `DATABASE_URL`, `BETTER_AUTH_SECRET`, `PAPERCLIP_SECRETS_MASTER_KEY`, and the model credentials if you set them on the server |

The container's environment, as in the AWS task definition: `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=3100`, `SERVE_UI=true`, `PAPERCLIP_HOME=/paperclip`, `PAPERCLIP_INSTANCE_ID=default`, `PAPERCLIP_CONFIG=/paperclip/instances/default/config.json`, `PAPERCLIP_DEPLOYMENT_MODE=authenticated`, `PAPERCLIP_DEPLOYMENT_EXPOSURE=public`, `PAPERCLIP_PUBLIC_URL=https://<your address>`, `PAPERCLIP_MIGRATION_AUTO_APPLY=true` and `HEARTBEAT_SCHEDULER_ENABLED=true`, plus the secrets above. Health probe: `/api/health` on port 3100. Container Apps can serve the app on a subdomain of the channel's own domain with a managed certificate; that address is then `PAPERCLIP_PUBLIC_URL`. After you have created your own account, add `PAPERCLIP_AUTH_DISABLE_SIGN_UP=true` so nobody else can sign up. Keep a copy of the secrets master key outside Azure too: without it, the secrets stored in Paperclip cannot be read (Paperclip: `docs/deploy/secrets.md`, `docs/deploy/environment-variables.md`). Here too the agents run as the server's user, so "What actually protects you" applies unchanged; keep every agent on the default engine, which passes the agents only a short list of the server's environment variables, while the Claude CLI engine passes them `DATABASE_URL` and `BETTER_AUTH_SECRET` as well (Paperclip: `packages/adapter-utils/src/acpx-engine/execute.ts`, `packages/adapter-utils/src/server-utils.ts`).

**Never make the Paperclip machine a self-hosted GitHub Actions runner** for this repository. Runner jobs receive the ElevenLabs, YouTube and OneDrive secrets on the machine they run on, and that is the machine where the agents work. `weekly.yml` and the publish workflow stay on GitHub's runners.

## 2. Import the studio

From the root of your own working copy of this repository, with the command line signed in as in section 1 (add `--api-base` with Paperclip's address when it is not `http://localhost:3100`: `http://<the VM's Tailscale IP or allowed name>:3100` for the VM of Option A, or the computer's own Tailscale address with the Tailnet setting, and `https://<your address>` for the container of Option B; Paperclip: `doc/CLI.md`):

```bash
npx paperclipai company import ./studio --dry-run
npx paperclipai company import ./studio
```

Or zip the `studio` folder and upload it under Company Settings, Import, with **Start imported agents and routines paused** left on.

What to expect (Paperclip: `docs/guides/board-operator/importing-and-exporting.md`):

- 1 company, 17 agents, 11 skills, 2 projects, 14 routines and 2 one-time tasks.
- **The routines arrive paused and the one-time tasks in the backlog,** whichever way you import, because the package says so. Nothing fires until you activate it.
- The web importer also parks the agents. The command line has no such option: its agents arrive active, but with no timer heartbeats, every routine paused and both one-time tasks in the backlog, they have nothing to do until you start something.
- The preview warns that the package "declares schemaVersion 5". It concerns task history (comments, attachments) that this package does not carry; ignore it. The preview also lists the environment inputs each agent can be given (the GitHub tokens and the list of public names); they are optional at import and set in step 5.
- Paperclip's import guide shows agents as `AGENT.md`; its importer reads `AGENTS.md`, which is what the package uses.

## 3. After the import

1. **Add the goal.** Paperclip does not create goals from a package. Under Goals, add: "Grow the Akhilreddydanda channels in English, Hindi and Telugu toward 100,000 subscribers in total within a year by publishing three good Shorts a day, one per language", with the date you start. The Analyst measures from that date.
2. **Make the settings the import cannot carry.** The import leaves the agents' monthly limits unenforced (see "What it costs"), and gives every agent the grants `agents:configure` (change any other agent's configuration and instructions), `skills:create` and `skills:suggest-changes` (Paperclip: `server/src/lib/agent-permissions.ts`). The package's `canCreateSkills: false` denies nothing: Paperclip lets every agent create and edit company skills unless a company skill policy says otherwise, and a policy that only denies by default still lets through an agent holding `skills:create` or `skills:suggest-changes` (Paperclip: `doc/CLI.md`, `doc/company-skill-policy.md`, `server/src/services/company-skill-policy.ts`). One script fixes all of it, from your own working copy:

   ```bash
   npx paperclipai company list                                          # the studio's company id
   npx paperclipai token board create --name studio-setup --ttl-days 1   # prints a board key and its id
   read -r PAPERCLIP_BOARD_KEY && export PAPERCLIP_BOARD_KEY             # paste the key, then Enter
   PAPERCLIP_API_BASE=http://localhost:3100 npx tsx scripts/studio-after-import.ts --company <company id>   # or Paperclip's address, such as http://<the VM's Tailscale IP>:3100
   npx paperclipai token board revoke <the key's id>
   ```

   It saves each agent's limit as an enforced budget, sets a company budget of $600 (`--company-budget 400` for $400), adds a skill policy rule that refuses every skill change by an agent (you can still change skills, and import again), and removes those three grants from every agent. It prints what it did, and what it could not do. Run it again after you import the studio again.
3. **Give both projects a workspace.** Open Weekly cycle and Growth and add a workspace with this repository's URL, which Paperclip clones (Paperclip: `docs/guides/board-operator/execution-workspaces-and-runtime-services.md`). Give it the setup command `npm ci && npx remotion browser ensure`, or run those once in the checkout.
   - **The workspace must not contain a `.env` with keys.** The project's MCP server and command line read `.env`; a `.env` holding the ElevenLabs key, YouTube tokens or OneDrive tokens would hand the agents the power to spend and publish. Never point a workspace at your own working copy.
   - Keep the projects on Paperclip's default shared workspace, and leave the experimental isolated workspaces off. The agents hand storyboards to each other through the shared checkout, and keep it up to date with `scripts/studio-sync-checkout.sh`.
   - If the repository is private, Paperclip needs a company secret named `GH_TOKEN` to clone it: store the studio-read token of step 5 under that name. The agents themselves sign git in with the studio-read token bound to them; git does not read `GH_TOKEN` by itself, and the script does it for them.
4. **Create the studio's fork.** The studio never writes to this repository. The week's checked storyboards and plan files reach it as one pull request a week that you merge, from a copy of the repository (a fork) that the studio may write to. The fork belongs to a separate GitHub account, so that no token for it can reach this repository:
   - **Public repository:** create a free organization (GitHub, Your organizations, New organization, Free), and fork the repository into it.
   - **Private repository:** a free organization cannot hold a fork of a private repository. Create a second GitHub account for the studio (GitHub allows one machine account per person), invite it as a collaborator on this repository, and fork the repository while signed in as that account. A collaborator on a personal repository can push to it, so keep that account's password and two-factor sign-in to yourself, use it only to fork and to create the studio-fork token, and never sign in to it on the Paperclip machine or give it a classic token.
5. **Create two GitHub tokens** (fine-grained, at github.com, Settings, Developer settings, Personal access tokens, Fine-grained tokens), with an expiry date you will remember:

   | Token | Repository | Permissions | Bound to |
   |---|---|---|---|
   | studio-read | this repository | Contents: read, Actions: read | CEO, Judge, Producer, Publisher, Analyst |
   | studio-fork | the studio's fork only | Contents: read and write | CEO, Judge |

   Create studio-read with your own account, for this repository only. Create studio-fork with the account that owns the fork (for an organization: your account, with the organization as resource owner), for the fork only. Neither gets any other permission: with Actions write a token could start any workflow, including the one that spends credits, and GitHub cannot limit it to one workflow; with Contents write on this repository it could change the code and the configuration that the workflows run with your secrets. On each token's page, check that the repository permissions list nothing else (GitHub adds Metadata: read). Store each token as a company secret, then, in the agents' Environment variables, bind `GH_TOKEN` to studio-read and set `GH_REPO` to `owner/name` of this repository for the five agents of the first row, and bind `GH_FORK_TOKEN` to studio-fork and set `GH_FORK_REPO` to `owner/name` of the fork for the CEO and the Judge (Paperclip: `docs/deploy/secrets.md`). The other agents get no token.
6. **The list of public names never to use (recommended).** Store a company secret with the names that must never appear in anything the studio makes and that are public already, separated by commas: your employer's name and the names of its public products. Bind it as `CONFIDENTIAL_TERMS` to the Judge and to Compliance. They search every storyboard for those names without ever printing them.

   Put nothing in it that is not public: no internal project names, codenames, unreleased products or internal tools, and keep them out of Paperclip altogether, in tasks, comments and documents too. The reason: every secret stored in Paperclip is within every agent's reach ("What actually protects you"), and the CEO, the Researcher and Community read web pages and comments, any of which could talk an agent into repeating what it can reach. A public name in the list gives nothing away; a list of internal names is exactly what must not leak. So check the week's pull request for internal names yourself, with a list that stays on your own computer, outside this repository and outside the Paperclip account's reach: in your working copy, `git fetch origin && git fetch origin pull/<number>/head && git diff origin/main...FETCH_HEAD | grep -n -i -F -f <your list file>` prints every changed line that contains one of its names, written one per line of the file, with no empty line (an empty line would match every line); no output means none. The list never goes into this repository.
7. **Give the agents a model** ("Giving the agents a model" below).
8. **Make your run the only thing that starts production.** `weekly.yml` comes with two schedules of its own (switched off since December 2026: skip this step while they are), Friday 21:07 and Saturday 09:07 India time; the Saturday one makes whatever the coming week is missing, which is the whole week when Friday's did not run. Either would spend credits whether or not you approved or merged anything. Delete the whole `schedule:` block of `weekly.yml`, both crons, and start it yourself after merging the week; to make what a stopped run left out, start it again. That changes a workflow file, which the studio cannot bring into its fork by itself: sync the fork once afterwards ("When the fork cannot be synced" below). The daily cron of `daily.yml` makes and uploads videos only while `config/channel.json` has `"mode": "auto"`; keep `"mode": "review"`. The setup check lists every cron it finds.
9. **Keep your Sunday slot free in the pipeline.** If you record your own Sunday video, add it to `config/channel.json` under `schedule.reserved`, for example `[{"weekday": "sunday", "languages": ["en"], "note": "owner's on-camera video"}]` (docs/WEEKLY_REVIEW.md, "Slots kept free for your own videos"). The weekly run then makes the other 20 videos of the week in one go, and the CEO plans around exactly that slot. Every channel keeps curriculum order, so the channel with the kept slot falls one more topic behind the other two for every slot you keep free. The week's topics reach the weekly run as a list (`content/weeks/overrides.json`); the other two channels show them day by day, and the kept channel gets first the topics it still lacks (that Sunday's topic of the other two, and any it lacked before), then the listed topics in order, as far as its days go. So its week is not theirs: the approval card lists each channel's topics on a line of its own, and the CEO and the Producer check the card against the weekly planner's own plan of the week (`npm run yts -- week plan --week <week> --topics <ids>` shows it). Your own video is extra, on a topic you choose; the plan suggests one that channel has shown already. If you make it on a topic that channel has not shown yet, record it once it is out (`npm run yts -- own <topic> -l <language> --video <its address>`, then commit `content/own-videos.json`), so the series does not make that topic there as well, and skip the series' video of it that `own` names.
10. **Resume the agents, then run the setup check.** Open the task "Check the studio's tools" (assigned to the Producer) and move it to Todo; if the Producer does not pick it up, wake it from its page. It checks that nothing within the agents' reach could spend or publish, the workspace, the MCP server, rendering, GitHub, the schedules, your Sunday slot, the budgets and the skill rule, and which kind of model credential the agents use, and tells you what to fix. It spends nothing.
11. **Ask for the channel recommendation.** Move "Recommend the channel setup" (assigned to the Strategist) to Todo: three channels or one, names and handles, the language label and the Akhilreddydanda mark on the first frame and thumbnail, the first playlists.
12. **Activate the routines in steps** ("Rolling it out in steps" below), and try one week by hand first: run "Plan next week" once from its page and watch the plan, the approval request and the storyboard tasks appear. Reject the approval if you are not ready to spend; even an approved plan spends nothing until you merge the week and start its run.

### When the fork cannot be synced

Each week's branch starts from this repository's default branch as it is then, so the studio first brings its fork level with this repository (GitHub's "sync fork"). When that fails, the CEO or the Judge stops, creates no branch, and tells you what GitHub said; a week's branch on an older base would conflict with the weeks you merged since. GitHub refuses the sync in two cases:

- **This repository changed a file under `.github/workflows`** (step 8 does, and so does any change to the workflows) and the studio-fork token may not write workflow files. Sync the fork yourself: open the fork on GitHub, **Sync fork**, **Update branch**. For a fork in an organization, do it as its owner; for the fork of a private repository, sign in as the studio's account, on your own computer and never on the Paperclip machine, and sign out afterwards.

  Or give the studio-fork token the **Workflows** permission as well (GitHub offers it only as read and write), on the fork only; the sync then brings workflow changes over by itself. What that allows: the token can create and change workflow files on any branch of the fork, which is what a sync of a workflow change needs. What it does not allow: anything on this repository, which the token cannot reach; starting, re-running or cancelling a workflow, which needs Actions write, a permission the studio never gets; reading or setting a secret. GitHub runs no workflows in a fork until its owner turns Actions on in the fork's Actions tab; leave them off. The one thing it adds: the studio could put a workflow change on the week's branch, which reaches this repository only in the pull request you merge, outside the paths you accept, so refuse such a pull request; it would also change what CI runs on it, the "Studio paths" check included ("Approvals, budgets and hard stops"). Without the permission the studio cannot put a workflow change on its branch at all, which is why step 5 leaves it out.
- **The fork's default branch has commits of its own.** The studio never commits there. Look at them before anything else; **Sync fork** then offers to discard them.

Then ask the agent to carry on.

**Not tried against GitHub yet.** The calls the studio makes to its fork (merge-upstream to sync it, creating `studio/<week>`, reading and writing files there) and the cross-fork compare link were tested only against a stand-in that answers as GitHub's documentation says, not against GitHub itself, and neither was the fork of a private repository through a second account. If one behaves differently, the agents stop and tell you; to find out before a real week, try them once after step 8, before you activate "Plan next week", on your own computer and never on the Paperclip machine:

1. In a new terminal, give that one shell the two tokens and names, pasting each token where `read` waits: `read -rs GH_TOKEN && export GH_TOKEN` (studio-read), `read -rs GH_FORK_TOKEN && export GH_FORK_TOKEN` (studio-fork), then `export GH_REPO=<owner/name of this repository> GH_FORK_REPO=<owner/name of the fork>`.
2. Save the first block of the github-workflows skill's "The week's branch on the fork" as a file `try.sh` in your working copy, with its first line changed to `WEEK="try-1"`, and run it in that terminal with `sh try.sh`. Do not paste the block into the terminal: when it stops, it ends with `exit 1`, which would close the terminal and forget the tokens. It must print `refs/heads/studio/try-1`, and on GitHub the fork's `studio/try-1` must be at the same commit as this repository's default branch. If it prints STOP, the sync was refused: sync the fork as above and run `sh try.sh` again. If the terminal closed all the same, open a new one and do step 1 again.
3. Put one file on that branch with the skill's next two blocks: create a file `try.txt` holding one word in your working copy, set `WEEK="try-1"` and `FILE="try.txt"`, and run them. The answer names the new commit. Delete `try.txt` afterwards.
4. Open the compare link of the skill's last block with `WEEK="try-1"`: GitHub must show the pull request page for the fork's branch. Do not create the pull request.
5. Delete `studio/try-1` on the fork's Branches page and `try.sh` in your working copy, and close the terminal, which forgets the tokens.

## Connecting the project's MCP server

There is nothing to register in Paperclip. The agents run Claude Code inside the project workspace, which is a checkout of this repository. Claude Code reads the repository's `CLAUDE.md` and starts the `youtube-shorts` MCP server listed in `.mcp.json`; in a non-interactive run it loads a project's servers without asking. That is why the workspace needs `npm ci`, and why the agents' instructions begin by checking that they are in the checkout and that `list_topics` answers.

**Keep every agent on Paperclip's default engine for Claude Code, ACP.** Paperclip attaches MCP servers of its own to task runs, its project and connection tools (Paperclip: `server/src/services/heartbeat/runtime-execution.ts`), and on its Claude CLI engine it then starts Claude Code with a strict MCP configuration, which leaves out the repository's own server, whether or not you attached a connection (Paperclip: `packages/adapters/claude-local/src/server/execute.ts`). The default engine loads the project's servers. Switching an agent to the CLI engine, for example to turn on `filesystemScope`, which needs that engine, leaves it without the youtube-shorts tools: only the command line remains.

If the setup check reports that the youtube-shorts tools are missing:

- Check that the agent's engine is the default one.
- **Do not attach Paperclip-managed MCP connections (Tools and Access) to these agents.**
- **Give the model credential as an environment variable** (next section) rather than through a saved connection in Paperclip's AI connection picker. With a saved connection, Paperclip's Claude CLI engine starts Claude Code with user settings only, which also leaves out the project's servers.
- The agents can still work through the command line (`npm run yts -- validate`, `stills`, `topics`), which the skills give as a fallback, but the MCP tools are the intended way.

The tools that spend or publish fail safely in any case. `produce_short` with a real voice refuses without `confirmSpend` and needs the ElevenLabs key; `upload_short` and `approve_slots` need `confirm: true` and credentials the agents do not have. The agents are also told never to call them.

## Giving the agents a model

Every agent runs Claude Code (Paperclip's `claude_local` adapter, set in `studio/.paperclip.yaml`; Paperclip: `docs/adapters/claude-local.md`). No model is named in the package; choose one per agent on its configuration page, or leave Paperclip's default. Claude Code needs one of these credentials:

1. **An Anthropic API key** from the [Claude Console](https://console.anthropic.com), made in a Console workspace of its own with a monthly spend limit. Store it as a company secret and bind it as `ANTHROPIC_API_KEY` in each agent's Environment variables. Paperclip's budgets count this use.
2. **Azure AI Foundry** (Microsoft Foundry), with an Azure subscription you may use for this project. Deploy Anthropic's models in a Foundry resource, then give Claude Code these variables, on the server or per agent:
   - `CLAUDE_CODE_USE_FOUNDRY=1`;
   - `ANTHROPIC_FOUNDRY_RESOURCE`, the resource name alone (not a URL);
   - `ANTHROPIC_FOUNDRY_API_KEY` as a secret, or no key and Microsoft Entra ID instead (`az login` on a VM, a managed identity in a container, with the Foundry User role on the resource);
   - the model-pinning variables that [Claude Code's Foundry page](https://code.claude.com/docs/en/microsoft-foundry) lists, set to the deployment names you created, so it uses exactly the models you deployed.

   Foundry bills through Azure at Anthropic's list prices. The project's own storyboard writer can use the same resource (README, "Posting every day"). An `az login` on the VM is within the agents' reach like any other login: give that identity the Foundry User role on the one resource and nothing more.
3. **A Claude chat subscription is not an API key.** Claude Code can sign in with a Claude plan, and Paperclip's adapter can use that login, but Paperclip records subscription use as $0, so the budgets above cannot limit it, and the plan's usage limits are shared with your own use of Claude. Seventeen agents on schedules are not what a personal plan is for; check Anthropic's terms for your plan. Use option 1 or 2 for the studio. GitHub Actions cannot use a subscription either.

   On your own computer this matters even if you choose nothing: when the studio account is signed in to Claude Code with a plan and an agent has neither an API key nor the Foundry settings, it uses that login. Each agent's "Test Environment" button shows which credential it will use, and the setup check reports it.

Never paste a key into a chat, a task or a comment; store it as a Paperclip secret. A key that was ever pasted somewhere else should be revoked and replaced.

Choose stronger models for the Writer, the Judge and the Designer, where accuracy and the picture are made, and smaller, cheaper ones for the Publisher, Community, SEO, Partnerships and the Web editor.

## Rolling it out in steps

All 14 routines arrive paused. Turn them on in three steps, so that the cost grows with what you actually use:

1. **Making the videos** (first week): "Plan next week", "Weekend review reminder", "Daily publish check", and "Monthly compliance audit". These need the CEO, Writer, Designer, Judge, both language reviewers, Researcher, Compliance, Marketer, Producer and Publisher.
2. **Learning** (once videos are public): "Monday analytics report", "Trend scan", "Keyword brief", "Strategy brief", "Monthly strategy review", and "Sunday video kit" when you start recording on Sundays.
3. **Reaching out** (when you are ready to review drafts every week): "Promo pack", "Newsletter draft", "Comment replies" and, once a channel has an audience, "Partnerships review".

A routine whose first scheduled time passed while it was paused runs once as soon as you activate it. That is harmless: nothing is spent, and a plan that runs early only asks for your approval. Do not turn on timer heartbeats for the agents: routines and assignments wake them, and idle wake-ups cost tokens.

## Approvals, budgets and hard stops

The first column is what could go wrong; the second is what stops it. "Paperclip guard" marks a stop that Paperclip enforces through its interface, which an agent on the same machine could go around ("What actually protects you"); the others hold anyway.

| Risk | What stops it |
|---|---|
| Spending ElevenLabs credits | No agent holds the ElevenLabs key or a token that can start a workflow. Voices are recorded only by `weekly.yml`, which you start yourself after merging the week's pull request. The ElevenLabs key's credit limit caps any mistake |
| Publishing | Agents hold no YouTube or OneDrive credentials. Only the publish workflow uploads, and only what you moved into Approved |
| Changing what the workflows run with your secrets | No studio token can write to this repository; everything the studio prepares reaches it as the pull request you merge, at the one commit the Producer checked. Your task to merge it names that commit, and the studio puts nothing more on the branch after that. Before merging, check that the pull request's last commit is that one and that it changes only plain files in `content/storyboards/`, `content/weeks/overrides.json` and, when the plan said so, `content/curriculum.json`; anything else, a symbolic link among them, is a reason not to merge. CI's "Studio paths" check (below) says the same on every pull request from a fork |
| Posting, sending, replying | Agents hold no social media or email credentials. Every draft comes to you on an item-by-item card, and you post or send it |
| Hiring more agents | `requireBoardApprovalForNewAgents` is on: a new agent needs your approval. Only the CEO may ask. Paperclip guard |
| Agents changing skills, or each other's instructions | The script of "After the import", step 2: a skill policy rule refuses every skill change by an agent, and no agent keeps `agents:configure`. Paperclip guard |
| Runaway model use | The Claude Console workspace's spend limit. Inside Paperclip: a monthly limit per agent and a company limit, once step 2 has saved them, a time limit per run, and one run at a time per agent (two for the Writer and the Judge). Paperclip guards |
| Your employer and day job | Every agent's rules forbid it; Compliance and the Judge check every storyboard, with your list of public names when you set it. Internal names and codenames never go into Paperclip: you check the week's pull request for them yourself (step 6 of "After the import") |
| Hostile comments | Comments are data in every agent's rules, and Community holds no token. For a stronger fence, put Community on Paperclip's `low_trust_review` preset, scoped to the Growth project (Paperclip: `doc/LOW-TRUST-PRESETS.md`). A low-trust agent may not assign a task to you, so Community then asks the Strategist to hand you the approved replies |

**The "Studio paths" check.** CI (`.github/workflows/ci.yml`) runs `scripts/studio-check-paths.sh` on every pull request from another repository. It fails when the pull request changes anything but plain files in those three places: another path, a deletion or a rename, a symbolic link, a submodule, an executable file. It takes the script from the branch the pull request would be merged into, never from the pull request, so a pull request into a branch without the script fails it, and it needs no secret and no permission beyond reading the repository. Red means do not merge; green is evidence, and the look at "Files changed" and at the commit stays yours. On a public repository GitHub holds the workflow runs of a first-time contributor's pull request until you approve them (**Awaiting approval**, then **Approve workflows to run**), so for the studio's first pull request look at "Files changed" first, then approve; those runs get a read-only token and no secrets. On a private repository, workflows run for pull requests from forks only once you turn on **Run workflows from fork pull requests** (Settings, Actions, General); leave **Send write tokens to workflows from pull requests** and **Send secrets to workflows from pull requests** off. A pull request that changes `.github/workflows` can change what CI runs on it, this check included, which is one more reason it is refused whatever the check says.

**An extra stop in GitHub, where your plan has it.** Put the job of `weekly.yml` that records voices in a GitHub environment with yourself as required reviewer (repository Settings, Environments), and move the ElevenLabs secret into that environment: every production run, however it was started, then waits for one more tap from you. GitHub offers required reviewers on the Free, Pro and Team plans only for public repositories; a private repository needs GitHub Enterprise for them, so on a private repository this stop is not available. If you use it, do the same for the job of `daily.yml`, which also records voices; do not do it for the publish workflow, or it will wait every day.

## What is still missing

The studio is ready to import, but parts of the loop depend on work outside this package:

- **`weekly.yml` and the publish workflow** come with the weekly automation (Friday production into the OneDrive Review folders, daily publishing of what you approved). Until they are in this repository, there is nothing for you to start after merging the week, and the older `daily.yml`, which makes and uploads in one run, keeps working as before; no agent can start it. The week's topics reach `weekly.yml` through `content/weeks/overrides.json` in the pull request you merge, and your Sunday slot through `schedule.reserved`, so a run with every field left empty makes exactly the approved week.
- **Analytics.** The Analyst can only read YouTube Analytics through a workflow, because agents hold no YouTube credentials. That needs an `analytics.yml` workflow that exports last week's per-video numbers as an artifact on its own schedule, and YouTube tokens with read access to analytics: the tokens made by `scripts/youtube-auth.ts` have only the `youtube.force-ssl` scope, which is not among the scopes the YouTube Analytics API lists. Until then, attach a YouTube Studio export to the Monday task, or the report covers only what was published.
- **Comments.** Likewise, Community needs a `comments.yml` workflow that exports new comments. Until then, paste the comments you want answered into its task.
- **The language label and the Akhilreddydanda mark.** Every first frame and thumbnail should say English, हिंदी or తెలుగు and carry the Akhilreddydanda mark. Storyboard text cannot do that (it is plain Latin and the same in every language), so the video template has to draw them. The Designer checks for them and writes the proposal; until the template draws them, they are missing.
- **Thumbnails.** The pipeline does not make or set thumbnails. The Designer writes a thumbnail spec per video and language, with a frame of the video, for you to apply in YouTube Studio wherever YouTube lets a Short have one.
- **Narrators.** The plan names a narrator per language (the calm teacher or the roasting senior engineer). The storyboard records it in its `persona` field and the voice-over uses that narrator's voice once the narrator work is in this repository; until then every video is the default voice, in the teacher tone.
- **Title convention.** The storyboard guide asks for Hindi and Telugu titles in Latin letters with the concept name in English. The SEO specialist proposes titles in native script with English keywords as an alternative; the guide's rule stands until you approve a change in a weekly plan.

## Changing the studio

Edit the files in `studio/` and import again into the same company, then run `scripts/studio-after-import.ts` again; or change agents and routines in Paperclip and export the company to compare. Keep `studio/.paperclip.yaml` in Paperclip's simple YAML: two-space indentation, lists two spaces under their key, one value per line, no comments after a value, and double quotes around a value with a colon in a list. The shared rules block at the end of every `AGENTS.md` is the same in all seventeen; change it everywhere at once. `npm test` checks the package's hard limits (`tests/studio/`): which tokens exist and what they may do, that no instruction starts a workflow or writes to this repository, the credential check, the approval check against the weekly planner, the read-back of the week's branch, the "Studio paths" check of the week's pull request, the checkout update and the settings script.

## Paperclip documents used

All in https://github.com/paperclipai/paperclip at commit `629281b1e8a4bae014d682a99aa6cd790508414d`:

- Package format: `docs/companies/companies-spec.md`, and the reader it describes: `server/src/services/company-portability.ts`, `packages/shared/src/validators/company-portability.ts`
- Running it: `docs/start/quickstart.md`, `doc/INSTALLING.md`, `docs/deploy/deployment-modes.md`, `docs/deploy/tailscale-private-access.md`, `doc/CLI.md`, `doc/CHANNELS.md`, `cli/src/prompts/server.ts`, `cli/src/config/server-bind.ts`, `server/src/middleware/private-hostname-guard.ts`
- Deploying it: `Dockerfile`, `docs/deploy/docker.md`, `docs/deploy/database.md`, `docs/deploy/aws-ecs.md`, `docker/ecs-task-definition.json`, `docs/deploy/environment-variables.md`, `docs/deploy/secrets.md`
- Operating it: `docs/guides/board-operator/importing-and-exporting.md`, `docs/guides/board-operator/approvals.md`, `docs/guides/board-operator/costs-and-budgets.md`, `docs/guides/board-operator/managing-agents.md`, `docs/guides/board-operator/managing-tasks.md`, `docs/guides/board-operator/org-structure.md`, `docs/guides/board-operator/execution-workspaces-and-runtime-services.md`, `docs/api/approvals.md`, `docs/api/routines.md`, `docs/adapters/claude-local.md`, `doc/agent-personas.md`, `doc/LOW-TRUST-PRESETS.md`, `doc/company-skill-policy.md`
- How agents run and what they can reach: `doc/spec/agent-runs.md`, `doc/connections/AI-CONNECTIONS.md`, `packages/adapters/claude-local/src/server/execute.ts`, `packages/adapter-utils/src/server-utils.ts`, `packages/adapter-utils/src/acpx-engine/execute.ts`, `server/src/services/heartbeat/runtime-execution.ts`, `server/src/middleware/auth.ts`, `server/src/middleware/local-agent-process-boundary.ts`, `server/src/index.ts`
- What the import leaves out: `server/src/modules/agent-lifecycle/adapters/records.ts`, `server/src/services/budgets.ts`, `server/src/lib/agent-permissions.ts`, `server/src/services/company-skill-policy.ts`, `server/src/routes/costs.ts`, `server/src/routes/company-skill-policy.ts`, `server/src/routes/agent-permission-grants.ts`
