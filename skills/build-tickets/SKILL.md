---
name: build-tickets
description: Build a planned ticket graph with parallel builder subagents (you choose how many, 1–5). Each builds its ticket test-first, reviews it, and gets an outside-review. Needs T3 Code.
disable-model-invocation: true
argument-hint: "[setup | tickets … | builders <n> | builder <model> <level> | reviewers <model> <level>, …]"
---

# Build tickets

Orchestrate the implementation of a planned spec or ticket graph from this main thread. You coordinate the task graph, dispatch builder subagents, integrate finished branches, resolve steer decisions with the user, and verify the integrated result. Leave the ticket coding to the builders.

This skill needs T3 Code (`orchestrator_capabilities` and `delegate_task`), the `outside-review` skill from the same package, and four skills from [Matt Pocock's skills](https://github.com/mattpocock/skills): `tdd`, `code-review`, `grilling` and `domain-modeling`.

## Arguments

Any mix of these, in any order:

- `setup`: re-open the picker (number of builders, builder model, reviewers) and save the choice;
- **tickets**: ticket numbers or paths, to build only that subset of the graph;
- **`builders <n>`**: how many builders may run at once, for this run only, for example `builders 2`;
- **`builder <model> <level>`**: the builder model for this run only, for example `builder opus 5.5 high`;
- **`reviewers <model> <level>, …`**: the reviewers for this run only, for example `reviewers 6.2 sol xhigh, gemini 4 neon high`.

Settings typed here are never saved. If an argument is ambiguous, ask once before starting.

## Defaults and invariants

- **One builder per ticket, at most `maxBuilders` running at once.** `maxBuilders` is the user's saved setting (1–5) or this run's `builders <n>`; step 1 resolves it. More builders finish sooner but slow the machine down.
- **Task graph, scheduled autonomously.** Respect `Blocked by` edges and work the unblocked **frontier**. Choose the execution order and batching yourself, without asking the user. Prioritise tickets on the critical path (the ones that unblock the most downstream work), and group low-overlap tickets together when more than `maxBuilders` are ready.
- **Sparse context pointers.** Pass builders pointers to the spec, ticket, ADRs, research notes and relevant commits rather than duplicating prose.
- **Recommended orchestrator:** Claude Fable 5.2 at `high`, the author's choice, running this main thread. A skill can't choose its own thread's model, so step 1 checks it.

## Process

### 1. Preflight

Do all of this before any builder starts.

1. **The orchestrator notice.** Call `orchestrator_capabilities` and read `inheritedModel` and `inheritedOptions`. If this thread isn't on `claude-fable-5-2` at `high`, your **first output is this warning, as its own message, before anything else**:

   > ⚠️ **build-tickets is designed to run from Claude Fable 5.2 (High). This thread is on `<model>` (`<level>`).** Builders and reviews will still work. For the recommended setup, stop and restart this in a Fable 5.2 (High) thread.

   Then continue. Don't stop or ask.
2. **Find outside-review.** Look for the folder containing its `SKILL.md`, `SETTINGS.md` and `BRIEF-TEMPLATE.md`, in this order:
   - `../outside-review/` beside this skill's folder;
   - `.claude/skills/outside-review/` and `.agents/skills/outside-review/` in the project;
   - `~/.claude/skills/outside-review/` and `~/.agents/skills/outside-review/`;
   - the `outside-review` folder of the installed `rafpot-skills` plugin.

   Record its **absolute** path. If it's missing, stop: "build-tickets needs outside-review from the same package. Install it too."
3. **Resolve the settings.** Follow `SETTINGS.md` from that folder for the `maxBuilders`, `builder` and `reviewers` settings, with this skill's arguments. The result is how many builders may run at once, one builder target, and one or more reviewer targets, each checked as available.
4. **Check Matt's skills.** Your skill list must show `tdd`, `code-review`, `grilling` and `domain-modeling`.
   - Prefer the plugin-namespaced names (`mattpocock-skills:tdd` and so on) when they're listed.
   - Claude Code has a built-in `/code-review` that is a different skill. Use `code-review` only if it is Matt's: its description mentions reviewing along the two axes, Standards and Spec.
   - Record the exact names to call. If any is missing, stop and tell the user to install Matt Pocock's skills (`npx skills add mattpocock/skills`, or his plugin).

**Done when:** the orchestrator check is shown if needed, outside-review's absolute path is known, `maxBuilders` is set, the builder and reviewer targets are resolved and available, and Matt's skill names are recorded.

### 2. Map the frontier and pin the branch

1. Read the spec, the tickets (GitHub or tracker issues, or `.scratch/<slug>/issues/*.md`) and any planning context from this thread. Read enough to build the dependency graph and identify every unblocked **frontier** ticket. Honour any ticket subset passed in the arguments.
2. Pin the **integration branch**: the current feature branch. If you're on `main` or `master`, create a feature branch first. Record its name and `HEAD` SHA.

**Done when:** the ticket graph, initial frontier and integration branch are pinned.

### 3. Dispatch frontier builders (at most `maxBuilders` active)

For each unblocked ticket, up to `maxBuilders - active_builders`, call `delegate_task` with:

- `target`: the resolved builder target;
- `mode: "async"`, `isolation: "worktree"`, `runtimeMode: "full-access"`;
- `title`: `Ticket <id>: <ticket title>`;
- `task`: the **builder brief** below, filled in with exact pointers for this ticket.

Post a short status update naming the launched tickets, with each child thread's `link` verbatim, and end the turn to wait for completions.

### 4. Builder brief (the contract sent to every builder)

Builders start with no history from this thread, so the brief must carry everything:

- **Pointers:**
  - the ticket identifier or path, the spec or plan path, the integration branch name and the ticket's **base SHA**;
  - the key docs: `AGENTS.md`, `CONTEXT.md`, ADRs, research notes;
  - any decisions made in this thread that aren't written in the ticket yet.
- **Resolved models:** the reviewer targets from step 1, written as the run's typed reviewers (model and level), so the builder's outside-review uses exactly these, never prompts, and never writes the settings file.
- **Skill names:** the exact names recorded in step 1 for `tdd` and `code-review`.
- **Outside-review files:** the absolute paths to `SKILL.md`, `SETTINGS.md`, `BRIEF-TEMPLATE.md` and `example-findings.md` in outside-review's folder.
- **Authorisation:** state plainly that the builder is authorised, and required, to spawn subagents and delegates for its code review and its outside reviews.
- **The required workflow, in exactly this order:**
  1. **Build test-first.** Call the Skill tool with the recorded `tdd` name and follow it for this ticket. Take the seams to test from the ticket and spec, and don't pause to confirm them with the user; a builder never asks the user anything. Typecheck and run single test files regularly, and run the full test suite once at the end.
  2. **Commit** the ticket work, staging files by path, so the review sees a non-empty `base...HEAD`.
  3. **Self-review.** Call the Skill tool with the recorded `code-review` name, with the ticket's base SHA as the fixed point. Point it at the ticket and spec in this brief as the source of truth, rather than at an issue-tracker setup. Fix every valid finding, re-run the checks, and commit.
  4. **Outside review.** Read outside-review's `SKILL.md` at the absolute path given, and follow its steps 0 to 5 for this ticket, using the ticket's base SHA and the reviewers given. Because you're a builder and not the main thread, these overrides apply:
     - Launch the reviews with `isolation: "shared"` so they read your worktree.
     - Don't end your turn while the reviews run. Wait until every one has finished.
     - Don't run the grilling session and don't ask the user anything. Finish and commit every **Fix** first, then list each **Steer** finding with your recommended direction in your report, so the orchestrator can resolve it with the user.
     - Stage the findings files with the fix commit, so the worktree ends clean.
  5. **Report back** in place of outside-review's step 6. Include:
     - the worktree path, branch name and commit SHAs;
     - the check counts;
     - one line per finding: `<reviewer>:<ID> — <Fix|Leave|Decline|Steer> — <brief note or reason>`;
     - the finding count per reviewer;
     - any open **Steer** findings.

### 5. Integrate completions, handle steers, advance the frontier

As each builder completes:

1. **Read** its final report in full.
2. **Merge** its branch into the integration branch, by fast-forward or merge commit.
   - If concurrent tickets touched overlapping files, resolve the conflicts cleanly and re-run the affected checks.
   - Confirm the commits are on the integration branch, then remove the builder's finished worktree and temporary branch.
3. **Steer findings.** If the builder reported steers, put them to the user in one short grilling pass, batching the steers from builders that finish together.
   - Call the Skill tool twice, first for the recorded `grilling` name, then for `domain-modeling`.
   - Each question names the finding and your recommended direction.
   - Once the user decides, apply the decisions on the integration branch: directly if trivial, or through a focused builder. Do this before unlocking tickets that depend on that decision.
4. **Advance.** Mark the ticket complete in the tracker or local ticket file, recompute the unblocked frontier, and dispatch new builders straight away, keeping no more than `maxBuilders` active. End the turn whenever builders are still running.

### 6. Final verification and summary

Once every ticket in the graph is merged and every steer decision is resolved:

1. Run the repo's full check suite (typecheck, lint, tests, build) once on the integration branch.
2. Confirm no builder worktrees are left over (`git worktree list`).
3. Report to the user:
   - one line per ticket: the ticket name, the builder thread `link` verbatim, the commits merged, and a summary of its outside review (finding counts per reviewer, and how many were fixed, left, declined and steered);
   - the integration branch name, its `HEAD` SHA, and the final check counts.
