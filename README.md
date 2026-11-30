# rafpot skills

Seven agent skills I use every day: planning big work with a wayfinder map, building a planned ticket graph with parallel builders, getting outside reviews from other models, designing in Paper, and seeing progress at a glance, with one place to choose which model does each job. They're built on [Matt Pocock's skills](https://github.com/mattpocock/skills), and most of them are designed for [T3 Code](https://github.com/pingdotgg/t3code), which can run Claude, Codex and Gemini agents side by side.

## Install

Pick **one** route per app. Installing both gives you every skill twice.

### Claude Code

```bash
claude plugin marketplace add rafpot/skills
claude plugin install rafpot-skills@rafpot
```

The skills appear as `/build-tickets` (or `/rafpot-skills:build-tickets` if another skill already has that name).

**Updates:** Claude Code doesn't auto-update plugins from marketplaces like this one unless you turn it on. Either turn it on once (`/plugin` → **Marketplaces** → `rafpot` → enable auto-update), or update by hand and restart Claude Code:

```bash
claude plugin marketplace update rafpot
claude plugin update rafpot-skills@rafpot
```

### Codex

```bash
codex plugin marketplace add rafpot/skills
codex plugin add rafpot-skills@rafpot
```

**Updates:** `codex plugin marketplace upgrade rafpot`, then restart Codex.

### Everyone else (skills.sh)

```bash
npx skills add rafpot/skills        # into the current project
npx skills add rafpot/skills -g     # for all projects
```

skills.sh copies the files, so updates are manual: run `npx skills update`. If you pick individual skills, always include `preferences`; install `outside-review` together with `build-tickets`, and `design-in-paper` and `pick-design` with `navigator`.

### Prerequisite: Matt Pocock's skills

`build-tickets` and `outside-review` call four of his skills: `tdd`, `code-review`, `grilling` and `domain-modeling`. `navigator` runs his `wayfinder` and uses `research`, with his issue-tracker setup (`/setup-matt-pocock-skills`). Install them the way his README describes, for example:

```bash
npx skills add mattpocock/skills
```

## How they fit together

- **Planning something big** (a brand, a website, a product): `/navigator <idea>` charts a wayfinder map and works it. Each decision ticket gets its own session: a thread you talk to when it needs you, or a 🚷 background agent when it doesn't (research, tasks). Visual decisions are drawn in Paper with `design-in-paper` and put to you with `pick-design`.
- **Building a feature:** Matt's `grill-with-docs` → `to-spec` → `to-tickets`, then `/build-tickets`. Code tickets are built test-first, reviewed, and get an `/outside-review` from other models; tickets labelled `paper` are drawn instead and done when you approve them.
- **Throughout:** `/preferences` says which model does which job; `/progress-report` shows where things stand.

## The skills

### You start these

| Skill | What it does | Needs |
|---|---|---|
| **`/navigator`** | Runs a wayfinder map end to end: charts it from an idea (or picks up an existing map), starts a session per ticket up to your limit, collects their reports and keeps the map up to date. Running it is your go-ahead for it to open those threads. | T3 Code, Matt's `wayfinder` and `research`, `preferences`, `design-in-paper` |
| **`/build-tickets`** | Builds a planned ticket graph with parallel builder subagents (you choose how many, 1–5). Each builds its ticket test-first, reviews its own work with `code-review`, and gets an outside review. You resolve only the decisions that need you. | T3 Code, Claude (builders), the reviewers' providers, Matt's skills, `outside-review` |
| **`/outside-review`** | Writes a review brief for the work just built in this chat. One or more outside models review it independently, and the skill fixes the findings that matter and asks you about the rest. | T3 Code, Codex and/or Antigravity (or whichever reviewer models you choose), Matt's skills |
| **`/preferences`** | Shows and changes which model does each job, and how many builders and sessions run at once. The other skills also ask for anything missing the first time they need it. | T3 Code |
| **`/progress-report`** | The work this conversation is running, as one progress bar (`/progress-report kinds` for the split by kind). It also reads maps made with Matt's `wayfinder` skill, but doesn't need them. | Node. Best in T3 Code (`html_render`); prints a text bar elsewhere |

### The agent can start these itself

| Skill | What it does | Needs |
|---|---|---|
| **`design-in-paper`** | How design work is drawn in [Paper](https://paper.design): the thread you talk to connects to Paper and checks the right file is open; a worker on your design model draws the options on its own page; you choose with pick-design. | Paper, T3 Code |
| **`pick-design`** | When an agent has drawn design options in [Paper](https://paper.design), it opens a click-through page where you pick one option per question and leave notes. Your answers go straight back to the agent. | Paper, Node. Optional native macOS window (needs Swift to build) |

![pick-design showing one question with three options](docs/pick-design.png)

## Choosing models

The first time a skill needs a model or limit you haven't chosen, it asks, offering suggested options to click (only ones your T3 Code actually has). Your choices are saved in `~/.config/rafpot-skills/preferences.json`, and updates never touch that file. Change them any time with `/preferences`.

| Job | Suggested (first is the default) |
|---|---|
| Orchestrate (the thread running navigator or build-tickets) | Fable 5.2 High · Gemini 4 Neon High · GPT-6.2 Astra High |
| Build | Opus 5.5 High · Gemini 4 Neon High |
| Review (one or more) | Sol 6.2 xHigh · Opus 5.5 High · Gemini 4 Neon High |
| Design | Opus 5.5 High · Fable 5.2 High · Gemini 4 Neon High |
| Research (one or more) | Opus 5.5 High · Sol 6.2 High · Terra 6.1 xHigh · Gemini 4 Neon High |
| Builders at once | 5 · 3 · 2 · 1 |
| Sessions at once (navigator) | 3 · 2 · 1 · 5 |

- `/preferences show` prints what's saved; `/preferences review sol xhigh, neon high` sets one job directly.
- Name models after a command to use them **for one run only**, without saving them:
  ```
  /outside-review 6.2 sol xhigh, gemini 4 neon high
  /build-tickets builders 2 builder opus 5.5 high reviewers 6.2 sol xhigh
  /navigator <map> sessions 2 design gemini 4 neon high
  ```
- A skill can't switch the model of the thread you run it in, so navigator and build-tickets check it against your orchestrate choice and show a clear warning if they differ.
- If a chosen model isn't available, the skill stops and tells you. It never quietly swaps in another model.

**The setup I use:** a **Claude Fable 5.2 (High)** main thread runs `/navigator` or `/build-tickets`. Builders run on **Claude Opus 5.5 (High)**, design on **Gemini 4 Neon (High)**, and outside reviews come from **GPT-6.2 Sol (xHigh)** and **Gemini 4 Neon (High)**.

## pick-design's optional Mac app

```bash
bash app/build.sh    # run from the pick-design skill folder
```

This builds `Pick Design.app` into `~/Library/Application Support/PickDesign/`, so updating the skill doesn't remove it. Without it, reviews open in your browser. See [skills/pick-design/README.md](skills/pick-design/README.md).

## Working on this repo

See [AGENTS.md](AGENTS.md). `scripts/link.sh` symlinks the skills into `~/.claude/skills` and `~/.agents/skills` for development. `scripts/check.mjs` runs the checks, and `scripts/release.sh` cuts a release. The changes are in [CHANGELOG.md](CHANGELOG.md).

## Credits

`navigator`, `build-tickets` and `outside-review` stand on [Matt Pocock's skills](https://github.com/mattpocock/skills): wayfinder, the test-first loop, the two-axis code review and the grilling sessions are his, and this repo's layout and install routes follow his. Thank you, Matt.

## Licence

[MIT](LICENSE)
