# rafpot skills

Fourteen agent skills I use to plan projects, build tickets, review individual changes or entire apps, research questions, design in Paper and share progress. They're built on [Matt Pocock's skills](https://github.com/mattpocock/skills), and most are designed for [T3 Code](https://github.com/pingdotgg/t3code), which runs Claude, Codex and Gemini agents side by side.

[![Watch the 2-minute tour](docs/tour-thumbnail.png)](https://player.mediadelivery.net/play/826626/ecdbab97-d89a-428a-95d7-8e3bed6b0322)

## Which skill do I use?

| I want to… | Use | Start it with | Video |
|---|---|---|---|
| Plan something big and still foggy (a brand, a website, a product's direction) | **navigator** | `/navigator <your idea>` or `/navigator <map link>` | [▶ 2:37](https://player.mediadelivery.net/play/826626/3cca744a-121f-4ea5-ac4e-46a84a7edc46) |
| Turn a feature idea into a spec and tickets | Matt's **grill-with-docs** → **to-spec** → **to-tickets** | `/grill-with-docs` | |
| Build a spec's tickets | **build-tickets** | `/build-tickets` | [▶ 2:39](https://player.mediadelivery.net/play/826626/195494c6-21d7-4043-9843-275a2a74da8b) |
| Switch a build that's already under way to build-tickets | **build-tickets** | see [Switching mid-build](#switching-a-build-thats-already-under-way) | [▶ 2:39](https://player.mediadelivery.net/play/826626/195494c6-21d7-4043-9843-275a2a74da8b) |
| Get an independent review of what this chat just built | **outside-review** | `/outside-review` | [▶ 2:31](https://player.mediadelivery.net/play/826626/6946ee52-59b4-494e-8255-496ebd4fd48a) |
| Review a whole app or a large implementation, even without tickets | **review-codebase** | `/review-codebase` | |
| Have several models research the same question, and get one merged answer | **research-panel** | `/research-panel <question>` | [▶ 2:13](https://player.mediadelivery.net/play/826626/0d79fdbf-3956-43a2-8a65-028e9cc9cec0) |
| Review designs and flows drawn in Paper | **design-in-paper** (and pick-design) | ask for designs, or `/design-in-paper` | [▶ 2:12](https://player.mediadelivery.net/play/826626/c33d7622-5979-41c7-acec-042ce61a7071) |
| See how far along the work is | **progress-report** | `/progress-report` | [▶ 1:41](https://player.mediadelivery.net/play/826626/9a3e4e62-88c0-4336-943e-22d3d2175a1a) |
| Find a YouTube story in what I worked on this week | **youtube-stories** | `/youtube-stories` | |
| Turn a review, investigation or plan into a spoken MP3 briefing | **audio-briefing** | ask for an audio briefing, or `/audio-briefing` | |
| Choose models, reasoning and limits in your browser | **rafpot-preferences** | `/rafpot-preferences` | [▶ Model roles · 2:25](https://player.mediadelivery.net/play/826626/c6fcf5b1-c318-4f77-897e-69dd369dd065) |
| Pick up changed preferences or updated skills in a running thread | **rafpot-reload** | say you changed preferences or updated skills, or `/rafpot-reload` | |
| Update rafpot skills to the latest version | **rafpot-update** | `/rafpot-update` | |
| See a quick table of all rafpot skills | **rafpot-help** | `/rafpot-help` | |

## Install

Install globally once for all providers (Claude Code, Codex, Antigravity and Gemini CLI):

```bash
npx -y skills add rafpot/skills -g -a claude-code codex antigravity gemini-cli -s '*' -y
```

This puts the skills in `~/.agents/skills/` (Codex and Gemini CLI) and symlinks them into `~/.claude/skills/` (Claude Code) and `~/.gemini/config/skills/` (Antigravity / Gemini), so every provider in T3 Code sees the exact same skills with no duplicates.

*For a single project, drop `-g`. If you pick individual skills, always include `rafpot-preferences`. Install `outside-review` with `build-tickets`, `research-panel` with `navigator` or `review-codebase`, and both `design-in-paper` and `pick-design` for design work.*

On a supported Mac, the first compatible review [installs Pick Design automatically](#pick-designs-optional-mac-app). Other systems use your browser.

### Or paste this into a new thread

Let an agent clean up any old Claude/Codex plugin installs, install globally for all providers, and verify every provider has the skills:

````text
Set up rafpot/skills (github.com/rafpot/skills) globally for all providers (Claude Code, Codex, Antigravity and Gemini CLI). Work through these steps in order:

1. Check for old provider-specific plugin installs and remove them so there are no duplicates (skip any command that isn't installed):
   - Claude Code: check `claude plugin list --json` for `rafpot-skills@rafpot`. If found, run `claude plugin uninstall rafpot-skills@rafpot` and `claude plugin marketplace remove rafpot`.
   - Codex: check `codex plugin list --json` for `rafpot-skills`. If found, run `codex plugin remove rafpot-skills@rafpot` and `codex plugin marketplace remove rafpot`.
   - If any rafpot skills are symlinked to a local git clone, stop and ask me before changing them.

2. Install all rafpot skills globally for every provider with one command:
   `npx -y skills add rafpot/skills -g -a claude-code codex antigravity gemini-cli -s '*' -y`
   Remove any retired rafpot skill (`preferences`) if its source is `rafpot/skills` (`npx -y skills remove preferences -g -y`). Leave `~/.config/rafpot-skills/preferences.json` untouched.

3. Verify all providers have every current skill:
   - Read `https://raw.githubusercontent.com/rafpot/skills/main/.claude-plugin/plugin.json` for the latest version and skill list.
   - Confirm every skill in that list exists in:
     - `~/.agents/skills/` (Codex & Gemini CLI)
     - `~/.claude/skills/` (Claude Code)
     - `~/.gemini/config/skills/` (Antigravity / Gemini)
   - Confirm neither `claude plugin list --json` nor `codex plugin list --json` still lists `rafpot-skills`.

4. On macOS, run `node "$HOME/.agents/skills/pick-design/app/install.mjs"` from the verified install to sync Pick Design without opening it. Report its version or the browser fallback. Leave any open reviews alone.

5. Report what was removed, what version and skills are installed, confirm whether all providers match, and remind me to start new threads in T3 Code (or restart Claude Code / Codex) so the skills load.
````

### Prerequisite: Matt Pocock's skills

- `build-tickets` and `outside-review` call his `tdd`, `code-review`, `grilling` and `domain-modeling`.
- `navigator` runs his `wayfinder`, and needs his issue-tracker setup (`/setup-matt-pocock-skills`).

```bash
npx -y skills add mattpocock/skills -g -a claude-code codex antigravity gemini-cli -s '*' -y
```

### Updating

Run `/rafpot-update` in T3 Code, Claude Code or Codex. It updates your skills and the Pick Design Mac app, removes retired skills and summarizes what's new. You can also rerun the install command. Pick Design will check for the matching Mac app on your next review.

```bash
npx -y skills add rafpot/skills -g -a claude-code codex antigravity gemini-cli -s '*' -y
```

What changed in each version is in the [CHANGELOG](CHANGELOG.md) and on the [releases page](https://github.com/rafpot/skills/releases).

## The skills

### navigator: plan big, foggy work

▶ [Watch the 2:37 video](https://player.mediadelivery.net/play/826626/3cca744a-121f-4ea5-ac4e-46a84a7edc46)

**What it does.** It runs one of Matt's [wayfinder](https://github.com/mattpocock/skills) maps from start to finish.
- **Gets a map.** It charts the map from your idea, or picks up a map you already have.
- **Starts sessions.** It starts a session for each decision that's ready, up to your sessions-at-once limit:
  - decisions that need you open as **separate threads you talk to**;
  - research runs as a **🚷 research panel** (see below), and other work that doesn't need you runs as **🚷 background agents**.
- **Collects reports.** Each session reports back when its ticket closes, and navigator keeps the map up to date. It's the only one that edits the map.
- **Handles design.** Visual decisions are drawn in Paper and put to you with pick-design.

**Use it when:**
- the work is too big for one conversation;
- many decisions depend on each other;
- you can't yet see the way from here to the finish. Examples: a brand, a website, a new product's direction.

**Don't use it for** a feature whose scope is already clear. Use `grill-with-docs` → `to-spec` → `to-tickets` → `build-tickets` instead.

**Start:** `/navigator <idea>`, or `/navigator <map URL | issue number | path to map.md>`. Running it is your go-ahead for it to open the session threads.

**Before starting sessions**, Navigator checks the models for planning, sessions, research, design and building, plus the session limit. The browser editor opens only for missing or invalid choices.

**When it's done** it gives you the decisions and the hand-off, usually a spec ready for `to-spec` and `to-tickets`.

### build-tickets: build a spec's tickets

▶ [Watch the 2:39 video](https://player.mediadelivery.net/play/826626/195494c6-21d7-4043-9843-275a2a74da8b)

**What it does.** One orchestrator runs 1–10 parallel builders. It assigns owners for shared work and turns manual checkpoints in the plan into explicit dependencies. It assigns required checks before anyone starts, including any checks your project explicitly requires per ticket or before a push.

- **Builders** work test-first in separate worktrees. They check existing patterns, guard tests and relevant consumers. Visual changes also get rendered checks for appearance, accessibility and interaction.
- **Every code ticket** gets Matt Pocock’s Standards and Spec self-reviews, then all your configured outside reviewers work in parallel on the corrected ticket. They check behaviour, architecture and tests. The original builder resolves findings and retests. A specific uncertainty can get a focused second opinion.
- **Verification** covers up to five merged tickets at a time. A batch also runs when work drains, a sensitive dependency blocks a ready ticket or a required checkpoint is due. Safe dependents may start one level early. Tickets stay **Merged · awaiting verification** until checks pass. The final integration commit gets the complete suite and build.
- **Failed checks** are traced against the previous verified batch and the start of the run. The original builder repairs regressions even from earlier tickets. One owner addresses safe local test or isolation blockers. The orchestrator investigates repeated technical failures.
- **Local checks.** Builders and the orchestrator use one [check plan](skills/build-tickets/README.md#one-check-plan). Builders prove the changed behaviour, finish reviews and commit fixes and reports. The queue runs quick prerequisites first. Once they pass, the remaining independent checks go in together. Before reusing a checkout, agents check for running or waiting jobs there.
- **[Verification before merge](skills/build-tickets/README.md#final-checks).** New runs check the committed review files and the assigned final results for the exact ticket revision. The integrated batch must pass its own checks before tickets close. Existing runs keep their original verification commands.
- **[Two-stage lint](skills/build-tickets/README.md#two-stage-lint).** On supported projects, builders catch simple mistakes as they edit. Where project rules allow, the orchestrator runs deep lint once on each merged batch. A batch with this requirement needs a passing result on its exact commit. Earlier mandatory checks and full final verification still apply.
- **When code changes**, submitting a check on the new commit clears outdated waiting checks for the same run, ticket and checkout. Running checks finish. Only valid results count. Focused and feature-wide checks use separate names so slow runs of one don't delay the other.
- **Shared queue.** Checks run independently of the terminal. Builders reconnect by job ID, and the queue detects changed code before accepting results. Automatic reserves capacity for quick checks on strong machines, learns which checks run slowly and rotates between projects. The optional T3 Load Queue tab shows current work and recent bottlenecks. Strong machines can run two isolated heavy checks together when there’s enough spare capacity. On these machines Automatic can also run two light checks alongside one heavy check. Smaller machines and Conservative mode keep their existing limits. Pinned batch checks may move ahead once, then a waiting builder gets a turn. Runs with at least 10 code tickets report batch sizes, early checks, repairs, waits, overlap and slow light checks. See [queue rules](skills/build-tickets/README.md#sharing-this-computer).
- **Frozen scope, automatic finish pass & clean follow-up tables.** At preflight it pins the exact ticket IDs for the run (flagging any un-sliced umbrella epics up front and skipping `follow-up` issues unless requested). Immaterial noise is dropped (`Leave`, never ticketed); genuine P1s and missing glue admit immediately behind a bounded cap; and once all pinned tickets are verified, an automatic **finish pass** fixes small, evidence-backed spec/invariant defects inside this feature (capped at `min(8, ceil(pinned / 5))`, with sensitive changes or unresolved product choices held for your call). Other material out-of-scope defects are parked in `follow-up` and summarized at the end in scannable Markdown tables (**Added & built automatically**, **Held for your call**, **Nice to have later**, **Follow-up backlog**).
- **Merging & decisions.** The orchestrator checks for incomplete handoffs, resumes the original builder for missing results and retains worktrees through final verification. Minor in-spec questions and steers go to the **advisor** subagent (`buildTicketsAdvisor`); questions for you, missing reviews and human checkpoints pause dependent tickets while independent work keeps moving overnight.
- **Tickets labelled `paper`** are design tickets. A design worker draws them in Paper, you review screens or flows with pick-design, and the ticket is done once you've approved the design and the team has resolved all feedback. There's no code review for these.

**Use it when** you have a spec and tickets with "Blocked by" links, as Matt's `to-spec` → `to-tickets` produce, as GitHub issues or local ticket files.

**Don't use it for:**
- unplanned work: plan it first;
- a one-line fix: just ask your agent.

**Start:**
- `/build-tickets` builds everything open and unblocked;
- `/build-tickets 12 13 15` builds only those tickets;
- `/build-tickets builders 2` limits this run to two builders.

**Before building**, the browser editor opens for any missing or invalid build settings. Code tickets use your saved reviewers. Paper tickets require a design model. Use `/build-tickets setup` to review all build settings before continuing.

#### Switching a build that's already under way

You can move an existing build over to build-tickets at any point:
1. **Stop the other build's thread**, so two orchestrators don't work on the same branch.
2. **Commit or stash** any half-done work.
3. **Mark tickets that are already finished as done or closed**, so they're skipped.
4. **Run `/build-tickets`** on your current feature branch, or name the tickets you want.

### outside-review: get other models to check your work

▶ [Watch the 2:31 video](https://player.mediadelivery.net/play/826626/6946ee52-59b4-494e-8255-496ebd4fd48a)

**What it does.**
- **Writes a brief** separating your requirements from the builder's implementation choices. Reviewers can challenge the latter.
- **Independent reviewers** each check the same revision against your spec and the [architecture checklist](skills/outside-review/STRUCTURE.md). Each writes a separate findings file in `docs/review/`.
- **The original builder** combines duplicates, fixes meaningful in-scope problems, tests the corrections and explains what changed after review. It raises decisions that need you and leaves speculative cleanups alone.

**Use it when** you've just finished a feature or ticket in a chat and want an independent check before moving on. `build-tickets` includes this process for every code ticket.

For code built elsewhere or a review across the whole app, use `/review-codebase`.

**Start:**
- `/outside-review` uses your saved review models;
- `/outside-review 6.2 sol xhigh, gemini 4 neon high` uses those models for this run only.

**Before review**, the browser editor opens for any missing or invalid reviewers. Use `/outside-review setup` to edit your reviewer list.

### Review a whole app with review-codebase

Use [`/review-codebase`](skills/review-codebase/SKILL.md) after a big build, even if it started with a few prompts and has no tickets. It works from the implementation, your requirements and any references you give it.

1. **See the plan.** The coordinator groups files by feature and shared systems, then shows an interactive map. Select an area to read its brief. Reviews start automatically.
2. **Review each area.** An Astra 6.3 Extra High lead gives Opus 5.6 High and Neon High the same files. Each reviews independently. The lead checks evidence and settles disagreements. The coordinator checks how areas work together.
3. **Get verified fixes.** The coordinator verifies findings against the current code, fixes confirmed issues, runs checks and flags product choices for you. The report identifies skipped files, missing reviews and code that changed during the review.

```text
/review-codebase
/review-codebase review only
/review-codebase Review the desktop client against the web app. Leave server logic untouched.
/review-codebase setup
```

**Review only** leaves project files untouched. **Setup** opens the area lead and reviewer settings in Rafpot Preferences. These settings are separate from ticket reviews and general research. The map and reports live in a private temporary folder. Save a copy if you want to keep them long term.

Requires Git for Git projects, Node 22 or later, and T3 Code with nested delegation. Each area uses one lead plus one task per reviewer. The coordinator starts a few areas at a time.

### research-panel: several models research the same question

▶ [Watch the 2:13 video](https://player.mediadelivery.net/play/826626/0d79fdbf-3956-43a2-8a65-028e9cc9cec0)

**What it does.**
- **Starts a panel.** Your thread starts a 🚷 panel subagent for the question and carries on working.
- **Sends one brief to every model.** The panel writes one brief and sends it to each model in your research list. Each researches independently, read-only, and writes its own findings file.
- **Merges the answers.** The panel notes where the models agree, checks the sources itself where they disagree, and writes `summary.md` to `docs/research/<date>-<topic>/`. Your thread gets one answer: what was found, how sure the panel is, and what's still open. Nothing is committed.

**Use it when** getting the answer wrong would be costly, or the question needs real digging: why something is slow, how a system really behaves, what an API or platform allows. Two separate problems get two panels, running side by side.

**Don't use it for** a question one quick look answers, or a follow-up the last summary already covers.

**Start:**
- `/research-panel <question>` uses your saved models;
- `/research-panel lead <model> <level>, models <model> <level>, …: <question>` picks the models for this run only.

**It also starts by itself.** A thread you're talking to may start a panel when it hits a question that isn't answered yet, needs real investigation, and the work depends on it. It tells you in one line and says how many runs that is. navigator handles its research tickets this way. Builders and other background agents never start panels.

**Before dispatch**, the browser editor opens for missing or invalid research models and the lead this panel needs. You can choose different leads for panels you start and panels a thread starts automatically.

### design-in-paper: draw design options in Paper

▶ [Watch the 2:12 video](https://player.mediadelivery.net/play/826626/c33d7622-5979-41c7-acec-042ce61a7071)

**What it does.** It's the way design work is done in [Paper](https://paper.design):
- **Your thread handles the setup:** the thread you talk to gets the Paper link, connects to Paper, and checks the right file is open.
- **A worker draws** single screens, 2–4 alternatives for real choices, or a full journey on its own page using your **design** model. If that setting is missing or invalid, the browser editor opens for the design model alone. Section headings group related screens.
- **Review with pick-design.** Pin feedback, compare revisions or approve the flow in one go.

Agents use it by themselves whenever something needs to be drawn: navigator sessions, build-tickets' `paper` tickets, or your own request.

**Use it when** you want to see options before deciding how something looks: screens, layouts, brand pieces.

**Start:** just ask for designs, or `/design-in-paper` in a thread of its own.

**Needs:** the Paper app open. It will open Paper and connect it if it can.

<a id="pick-design-choose-between-drawn-options"></a>
### pick-design — review designs and flows

Review a single Paper screen, choose alternatives or walk an entire journey in the same window. **Next** and the arrow keys follow the visible sidebar rows. Linked rounds keep unchanged approvals and open on new, changed or unresolved screens. Press `U` for the full flow. Click an alternative to preview it. Use **Select** or **Deselect** to change your choice. Pin feedback to a frame or use **Compare** to see the original and updated design together. Press `?` for shortcuts.

`design-in-paper` opens the native Mac app or your browser. **Every submitted comment and pin gets addressed, even when you approve.** The **Request a change** checkbox is optional. Approval keeps your choices settled. The agent answers questions, verifies straightforward edits and shows new design choices or flows in Pick Design.

[Try the demo and see all controls](skills/pick-design/README.md) · [Original comparison walkthrough](https://player.mediadelivery.net/play/826626/58250e49-9ee2-4f0b-bfe0-0928e25a1ec0)

![Pick Design showing a revised screen, feedback and two sections in the sidebar](docs/pick-design.png)

### progress-report: see where things stand

▶ [Watch the 1:41 video](https://player.mediadelivery.net/play/826626/9a3e4e62-88c0-4336-943e-22d3d2175a1a)

**What it does.** Shows the work in one bar with counts for done, in progress, waiting for you and not started. During a build, **Merged · awaiting verification** appears separately until the batch passes.

**Use it when** a build or a map has been running for a while and you want the picture at a glance.

**Start:** `/progress-report`, or `/progress-report kinds` to split the bar by kind of ticket. It works for build-tickets runs and for wayfinder maps.

### youtube-stories

**Manual only.** Start a review with `/youtube-stories` or select `$youtube-stories` in Codex. You can follow up in the same conversation. The skill disables automatic invocation in hosts that support it and checks for an explicit user request before gathering material in any host.

Run `/youtube-stories` to look back over seven local calendar days of development conversations across T3 projects. It traces decisions, surprises and changes of mind, then looks for public questions and similar videos. You get a short recommendation with a scene to show, audience evidence and private links back to the work. The first review also explains which stories it passed over, why, and which projects it only saw by title. If a missing outcome could change the lead, it asks about it and revisits the picks when you reply. A quiet week can come back empty.

- `/youtube-stories just these threads` limits the review to the threads you attach.
- `/youtube-stories this project since Monday` narrows the scope.
- `/youtube-stories develop the second story` reconstructs the sequence and what to show.

No channel setup is required. An optional local `YOUTUBE.md` in the working directory can describe your audience, tone and exclusions. The skill uses general descriptions for public research and keeps the report in chat by default. Outside T3, supply notes or project history. Audience checks need web access. Running the skill does not schedule future reviews or publish anything.

### audio-briefing: turn reviews and plans into spoken MP3 briefings

**What it does.** Rewrites a review, investigation, plan or document as a conversational script. It separates findings from suggestions and explains tables, links and code in plain speech. ElevenLabs voices the script, with lookahead limited to splits inside a paragraph. The skill delivers one chaptered MP3 in `~/Downloads` and reports the actual credits from `character-cost` headers.

**How it checks the joins.** Word timings and the recording guide each edit. The generator removes clearly separated stray sounds, counts existing silence toward each pause and balances the full track to `-16 LUFS`. It checks every join and chapter time in the encoded MP3. An uncertain cut stops delivery and identifies what to review. Use `--cache-only` to recheck saved chunks without calling ElevenLabs.

**Safe key setup.** No raw API keys ever touch chat, repos, logs or shell history. On first run, the skill stores only a non-secret 1Password (`op://`) or macOS Keychain pointer plus your chosen default voice ID in `~/.config/audio-briefing/config.json` (`0600`), fetching the key into memory at runtime. See [setup guide](skills/audio-briefing/references/setup.md).

**Use it when** you'd rather listen to a clear spoken walkthrough of a long review, investigation or plan than read walls of text.

**Start:** ask for an audio briefing / spoken walkthrough, or run `/audio-briefing`.

**Needs:** Node.js 22+, `ffmpeg`, `ffprobe`, an ElevenLabs API key (Text to Speech permission) stored in 1Password (`op`) or macOS Keychain, and your preferred ElevenLabs voice ID. Optional: `whisper-cli` with a local model for transcript verification.

### rafpot-preferences: choose which model does what

▶ [Watch the earlier guide to model roles (2:25)](https://player.mediadelivery.net/play/826626/c6fcf5b1-c318-4f77-897e-69dd369dd065)

**What it does.** Choose which model does each job and how many builders and sessions run at once. Interactive setup opens a local browser editor with your current choices. Other skills open it only for missing or invalid settings they need after applying your one-run choices. Background agents only read preferences.

**Start:**
- `/rafpot-preferences` opens the editor. Choose a model and reasoning level together, then use **Next** or jump to a section.
- `/rafpot-preferences build` opens only the builder setting.
- `/rafpot-preferences queueMode` opens **Workload limits** for this computer. **Automatic** can run two isolated heavy checks with spare capacity on machines with at least 15 logical CPUs and more than 32 GB of memory. **Conservative** limits heavy checks to one across projects. Saving affects waiting jobs immediately. Running checks finish normally.
- `/rafpot-preferences show` prints what's saved.
- `/rafpot-preferences review sol xhigh, neon high` changes the code reviewers.

### rafpot-reload: pick up changed preferences or updated skills mid-run

**What it does.** Reloads saved preferences and updated instructions for active skills. If the work needs a missing or invalid setting, the browser editor opens for just those choices. Cancelling leaves the running work unchanged. Once settings are ready, the thread applies new rules, switches affected workers to their new models and adjusts concurrency limits. A plain chat with no active work only reads preferences.

**Start:** tell the thread you changed your preferences or updated your rafpot skills, or run `/rafpot-reload` (optionally naming a skill).

### rafpot-update: update rafpot skills

**What it does.** Checks the latest release on GitHub, detects every route where `rafpot/skills` is installed (Claude Code plugin, Codex plugin, skills.sh global/project, or a local git clone), shows you what it found and what it will run, updates each installed route, removes any retired `rafpot/skills` skills, verifies the result, gives you a short plain-English summary of what's new, and leaves `~/.config/rafpot-skills/preferences.json` untouched.

**Start:** `/rafpot-update`

### rafpot-help: list all rafpot skills

**What it does.** Prints a quick reference table of every rafpot skill, its command, and when to use it.

**Start:** `/rafpot-help`

## Choosing models

Your choices are saved in `~/.config/rafpot-skills/preferences.json`, and updates never touch that file. Choices from earlier versions are imported automatically. The editor lists models and reasoning levels from T3 Code. **Custom model** accepts a provider, model ID and level outside that list. T3 checks those choices before use.

**Use recommended** previews the defaults for the open settings. A single role gets the first available suggestion. Reviewers and researchers get the first two available suggestions. You can undo the preview, change individual choices, or restore a saved value. **Review & save** shows changes before you commit them. Cancel leaves your settings untouched.

| Job | Suggestions in preference order |
|---|---|
| Orchestrator for /build-tickets (the thread you run it in) | Fable 5.2 High · Gemini 4 Neon High · GPT-6.2 Astra High |
| Advisor for /build-tickets (in-spec questions & minor steers) | Fable 5.2 Medium · Gemini 4 Neon Medium · GPT-6.2 Astra Medium · Opus 5.5 Medium |
| Orchestrator for /navigator (the thread you run it in) | Fable 5.2 High · Gemini 4 Neon High · GPT-6.2 Astra High |
| navigator's sessions (the threads it opens for you) | Gemini 4 Neon High · Fable 5.2 High · GPT-6.2 Sol xHigh · Opus 5.5 High |
| Build | Opus 5.5 High · Gemini 4 Neon High |
| Review (one or more) | Sol 6.2 xHigh · Opus 5.5 High · Gemini 4 Neon High |
| Codebase area lead | Astra 6.3 Extra High |
| Codebase area reviewers | Opus 5.6 High · Gemini 4 Neon High |
| Design | Opus 5.5 High · Fable 5.2 High · Gemini 4 Neon High |
| Research (one or more) | Opus 5.5 High · Sol 6.2 High · Terra 6.1 xHigh · Gemini 4 Neon High |
| Research orchestrator, when you start a panel | Fable 5.2 High · Opus 5.5 High · GPT-6.2 Astra High · Gemini 4 Neon High |
| Research orchestrator, when a thread starts one | Opus 5.5 High · Fable 5.2 High · GPT-6.2 Astra High · Gemini 4 Neon High |
| Heavy checks on this computer | Automatic (default) or Conservative |
| Builders at once | 1–10, default 5 |
| Sessions at once (navigator) | 1–5, default 3 |

- **For one run only:** name models after a command and they're used without being saved:
  ```
  /outside-review 6.2 sol xhigh, gemini 4 neon high
  /review-codebase lead astra 6.3 xhigh reviewers opus 5.6 high, neon high
  /build-tickets builders 2 builder opus 5.5 high advisor fable 5.2 medium reviewers 6.2 sol xhigh
  /navigator <map> sessions 2 session-model fable 5.2 high design gemini 4 neon high
  /research-panel lead opus 5.5 high, models sol 6.2 xhigh, neon 4 high: why is PDF reading slow?
  ```
- **Your thread's own model:** a skill can't switch the model of the thread you run it in. navigator and build-tickets each compare it with their own orchestrator choice. If they differ, navigator stops before starting anything: switch the thread's model and say **resume**, or just say **resume** to carry on. build-tickets shows a clear warning and carries on.
- **Reviewers** run together. If a reviewer hits quota or a rate limit, at least one completed review is required to proceed. If none completes, the affected work waits for your decision. The editor preserves old specialist settings for compatibility while current reviews ignore them.
- **Unavailable models:** if a chosen model isn't available, the skill stops and tells you. It never quietly swaps in another model.

**The setup I use:**
- a **Claude Fable 5.2 (High)** main thread runs `/navigator` or `/build-tickets`;
- **Claude Fable 5.2 (Medium)** handles in-spec questions as `/build-tickets`' advisor;
- navigator's sessions run on **Gemini 4 Neon (High)**;
- builders run on **Claude Opus 5.5 (High)**;
- design runs on **Gemini 4 Neon (High)**;
- outside reviews come from **GPT-6.2 Sol (xHigh)** and **Gemini 4 Neon (High)**.

## pick-design's optional Mac app

On **Apple Silicon with macOS 15 or later**, `/rafpot-update` installs Pick Design for you. If you update through a plugin or skills.sh, the next PNG, APNG or JPEG review does the same check. You need Node.js 22 or later. The Mac app comes prebuilt.

The installer verifies the download from GitHub Releases, keeps your saved answers and waits for open reviews to finish. The app is ad-hoc signed and unnotarized. If installation or launch fails, the review opens in your browser. To always use the browser, set `PICK_DESIGN_BROWSER=1`. [Install details and shortcuts](skills/pick-design/README.md).

## Working on this repo

See [AGENTS.md](AGENTS.md).
- `scripts/link.sh` symlinks the skills into `~/.claude/skills` and `~/.agents/skills` for development.
- `scripts/check.mjs` runs the checks.
- For native changes, increase the app version and build number in `skills/pick-design/app/build.sh`. On Apple Silicon, run `node scripts/package-pick-design.mjs vX.Y.Z` with the upcoming skills tag, test the package and commit `app/release.json`. Keep the generated zip in the ignored build directory for the release script. Other releases reuse the existing download.
- `scripts/release.sh` cuts a release.

## Credits

`navigator`, `build-tickets` and `outside-review` stand on [Matt Pocock's skills](https://github.com/mattpocock/skills). wayfinder, the test-first loop, the two-axis code review and the grilling sessions are his, and this repo's layout and install routes follow his. Thank you, Matt.

## Licence

[MIT](LICENSE)
