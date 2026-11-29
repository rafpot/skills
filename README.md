# rafpot skills

Four agent skills I use every day: building a planned ticket graph with parallel builders, getting outside reviews from other models, picking between drawn designs, and seeing progress at a glance. They're built on [Matt Pocock's skills](https://github.com/mattpocock/skills), and most of them are designed for [T3 Code](https://github.com/pingdotgg/t3code), which can run Claude, Codex and Gemini agents side by side.

## Install

Pick **one** route per app. Installing both gives you every skill twice.

### Claude Code

```bash
claude plugin marketplace add rafpot/skills
claude plugin install rafpot-skills@rafpot
```

Updates itself when a new version is released. The skills appear as `/build-tickets` (or `/rafpot-skills:build-tickets` if another skill already has that name).

### Codex

```bash
codex plugin marketplace add rafpot/skills
codex plugin add rafpot-skills@rafpot
```

### Everyone else (skills.sh)

```bash
npx skills add rafpot/skills        # into the current project
npx skills add rafpot/skills -g     # for all projects
```

skills.sh copies the files, so updates are manual: run `npx skills update`. If you pick individual skills, install `outside-review` together with `build-tickets`.

### Prerequisite: Matt Pocock's skills

`build-tickets` and `outside-review` call four of his skills: `tdd`, `code-review`, `grilling` and `domain-modeling`. Install them the way his README describes, for example:

```bash
npx skills add mattpocock/skills
```

## The skills

### You start these

| Skill | What it does | Needs |
|---|---|---|
| **`/build-tickets`** | Builds a planned ticket graph with parallel builder subagents (you choose how many, 1–5). Each builds its ticket test-first, reviews its own work with `code-review`, and gets an outside review. You resolve only the decisions that need you. | T3 Code, Claude (builders), the reviewers' providers, Matt's skills, `outside-review` |
| **`/outside-review`** | Writes a review brief for the work just built in this chat. One or more outside models review it independently, and the skill fixes the findings that matter and asks you about the rest. | T3 Code, Codex and/or Antigravity (or whichever reviewer models you choose), Matt's skills |
| **`/progress-report`** | The work this conversation is running, as one progress bar (`/progress-report kinds` for the split by kind). It also reads maps made with Matt's `wayfinder` skill, but doesn't need them. | Node. Best in T3 Code (`html_render`); prints a text bar elsewhere |

### The agent can start this one itself

| Skill | What it does | Needs |
|---|---|---|
| **`pick-design`** | When an agent has drawn design options in [Paper](https://paper.design), it opens a click-through page where you pick one option per question and leave notes. Your answers go straight back to the agent. | Paper, Node. Optional native macOS window (needs Swift to build) |

![pick-design showing one question with three options](docs/pick-design.png)

## Choosing models

The first time you run `/build-tickets` or `/outside-review`, the skill asks for its settings: for build-tickets, **how many builders may run at once** (1–5) and the **builder** model; for both, one or more **reviewers**, each with a reasoning level. It only offers models your T3 Code actually has. Your choices are saved in `~/.config/rafpot-skills/settings.json`, and updates never touch that file.

- Change the saved choice with `/outside-review setup` or `/build-tickets setup`.
- Name settings after the command to use them **for one run only**, without saving them:
  ```
  /outside-review 6.2 sol xhigh, gemini 4 neon high
  /build-tickets builders 2 builder opus 5.5 high reviewers 6.2 sol xhigh
  ```
- If a chosen model isn't available, the skill stops and tells you. It never quietly swaps in another model.

**The setup I use:** a **Claude Fable 5.2 (High)** main thread runs `/build-tickets`. It starts **Claude Opus 5.5 (High)** builders, and each builder gets outside reviews from **GPT-6.2 Sol (xHigh)** and **Gemini 4 Neon (High)**. If you run build-tickets from another model, it shows a clear warning first and then carries on.

## pick-design's optional Mac app

```bash
bash app/build.sh    # run from the pick-design skill folder
```

This builds `Pick Design.app` into `~/Library/Application Support/PickDesign/`, so updating the skill doesn't remove it. Without it, reviews open in your browser. See [skills/pick-design/README.md](skills/pick-design/README.md).

## Working on this repo

See [AGENTS.md](AGENTS.md). `scripts/link.sh` symlinks the skills into `~/.claude/skills` and `~/.agents/skills` for development. `scripts/check.mjs` runs the checks, and `scripts/release.sh` cuts a release. The changes are in [CHANGELOG.md](CHANGELOG.md).

## Credits

`build-tickets` and `outside-review` stand on [Matt Pocock's skills](https://github.com/mattpocock/skills): the test-first loop, the two-axis code review and the grilling sessions are his, and this repo's layout and install routes follow his. Thank you, Matt.

## Licence

[MIT](LICENSE)
