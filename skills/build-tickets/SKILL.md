---
name: build-tickets
description: Build a planned ticket graph with parallel builder subagents (you choose how many, 1–5). Each builds its ticket test-first, reviews it, and gets an outside-review; tickets labelled `paper` are drawn in Paper instead. Needs T3 Code.
disable-model-invocation: true
argument-hint: "[setup | tickets … | builders <n> | builder|advisor|design|orchestrate <model> <level> | reviewers <model> <level>, …]"
---

# Build tickets

Orchestrate the implementation of a planned spec or ticket graph from this main thread. You coordinate the task graph, dispatch builder subagents, integrate finished branches, resolve steer decisions with the user, and verify the integrated result. Leave the ticket coding to the builders.

This skill needs T3 Code (`orchestrator_capabilities` and `delegate_task`), the `outside-review` and `rafpot-preferences` skills from the same package (plus `design-in-paper` and `pick-design` for `paper` tickets), and four skills from [Matt Pocock's skills](https://github.com/mattpocock/skills): `tdd`, `code-review`, `grilling` and `domain-modeling`.

## Arguments

Any mix of these, in any order:

- `setup`: change the saved builders-at-once, build model, review models, design model, advisor model (`buildTicketsAdvisor`) and build-tickets orchestrator (`buildTicketsOrchestrate`) with `rafpot-preferences` (its Edit role), then continue;
- **tickets**: ticket numbers or paths, to build only that subset of the graph;
- **`builders <n>`**: how many builders may run at once, for this run only, for example `builders 2`;
- **`builder <model> <level>`**: the builder model for this run only, for example `builder opus 5.5 high`;
- **`reviewers <model> <level>, …`**: the reviewers for this run only, for example `reviewers 6.2 sol xhigh, gemini 4 neon high`;
- **`advisor <model> <level>`**, **`design <model> <level>`** and **`orchestrate <model> <level>`**: the advisor model for in-spec questions, the design model, or the model this thread is checked against, for this run only.

Settings typed here are never saved. If an argument is ambiguous, ask once before starting.

## Defaults and invariants

- **One builder per ticket, at most `maxBuilders` running at once.** `maxBuilders` is the user's saved setting (1–5) or this run's `builders <n>`; step 1 resolves it. Thinking happens in the cloud; local CPU/RAM is protected automatically by `queue.mjs`.
- **Shared local queue (`queue.mjs`, 100% automatic).** Every builder, reviewer, and this orchestrator runs local builds, tests, typechecks, linters, and simulators/emulators through `queue.mjs` beside this `SKILL.md`:
  - `node "<queue.mjs>" light [--label "<name>"] -- <cmd>` (or `--sh "<cmd>"`) for single test files, targeted unit tests, typecheck, and lint;
  - `node "<queue.mjs>" heavy [--label "<name>"] -- <cmd>` for full test suites, full builds, simulators, emulators, and Docker.
  It auto-sizes concurrency to the machine's CPU, RAM, and load (`heavy` is always 1 at a time; `light` scales 1–3 by machine power), keeps Macs awake while running, and cleans up dead PIDs automatically. No configuration or user prompt needed.
- **Task graph, scheduled autonomously.** Respect `Blocked by` edges and work the unblocked **frontier**. Choose the execution order and batching yourself, without asking the user. Prioritise tickets on the critical path (the ones that unblock the most downstream work), and group low-overlap tickets together when more than `maxBuilders` are ready.
- **Sparse context pointers.** Pass builders pointers to the spec, ticket, ADRs, research notes and relevant commits rather than duplicating prose.
- **The orchestrator:** this main thread should run on the user's `buildTicketsOrchestrate` model from `rafpot-preferences`. A skill can't choose its own thread's model, so step 1 checks it.
- **In-spec questions vs. spec drift:** minor questions and steer findings that stay within the agreed spec go to a read-only **advisor** subagent (`buildTicketsAdvisor`) rather than interrupting the user. Only questions that drift significantly from the agreed spec go to the user.
- **Two kinds of ticket.** A ticket with the label `paper` (or a `Labels:` line containing `paper` in a local ticket file) is a **design ticket**: it is drawn in Paper, not coded (step 4b). Every other ticket is a **code ticket** (step 4a). Nothing else, not the words "design" or "prototype", makes a ticket a design ticket.

## Process

### 1. Preflight

Do all of this before any builder starts.

1. **Resolve the settings.** Get `buildTicketsOrchestrate`, `buildTicketsAdvisor`, `build`, `review` and `maxBuilders` from `rafpot-preferences` (plus `design` if any ticket is labelled `paper`); values typed in the arguments override them for this run. For any key still missing, use `rafpot-preferences` in its Edit role now; this is the thread the user talks to, and builders never ask. Turn each model into a `delegate_task` target as `rafpot-preferences` describes. Each target must be available.
2. **The orchestrator check.** Call `orchestrator_capabilities`. If this thread isn't on the `buildTicketsOrchestrate` model, show the warning from `rafpot-preferences` as its own message, then carry on. Don't stop or ask.
3. **Find outside-review and `queue.mjs`.** Record the **absolute** path to `queue.mjs` beside this `SKILL.md`. Then look for the folder containing outside-review's `SKILL.md` and `BRIEF-TEMPLATE.md`, in this order:
   - `../outside-review/` beside this skill's folder;
   - `.claude/skills/outside-review/` and `.agents/skills/outside-review/` in the project;
   - `~/.claude/skills/outside-review/`, `~/.agents/skills/outside-review/` and `~/.gemini/config/skills/outside-review/`;
   - the `outside-review` folder of the installed `rafpot-skills` plugin.

   Record its **absolute** path. If it's missing, stop: "build-tickets needs outside-review from the same package. Install it too."
4. **Check Matt's skills.** Your skill list must show `tdd`, `code-review`, `grilling` and `domain-modeling`.
   - Prefer the plugin-namespaced names (`mattpocock-skills:tdd` and so on) when they're listed.
   - Claude Code has a built-in `/code-review` that is a different skill. Use `code-review` only if it is Matt's: its description mentions reviewing along the two axes, Standards and Spec.
   - Record the exact names to call. If any is missing, stop and tell the user to install Matt Pocock's skills (`npx skills add mattpocock/skills`, or his plugin).

5. **Design tickets only.** If any ticket is labelled `paper`, do design-in-paper's parent steps 1 to 3 now: get the Paper link, check the connection, and check the right file is open.

**Done when:** the settings are resolved and available, the orchestrator check is shown if needed, `queue.mjs` and outside-review's absolute paths are known, Matt's skill names are recorded, and, for `paper` tickets, Paper is connected to the right file.

### 2. Map the frontier and pin the branch

1. Read the spec, the tickets (GitHub or tracker issues, or `.scratch/<slug>/issues/*.md`) and any planning context from this thread. Read enough to build the dependency graph and identify every unblocked **frontier** ticket. Honour any ticket subset passed in the arguments.
2. Pin the **integration branch**: the current feature branch. If you're on `main` or `master`, create a feature branch first. Record its name and `HEAD` SHA.

**Done when:** the ticket graph, initial frontier and integration branch are pinned.

### 3. Dispatch frontier builders (at most `maxBuilders` active)

For each unblocked ticket, up to `maxBuilders - active_builders` (design workers count too), call `delegate_task`:

- **Code ticket:** `target` the build model; `mode: "async"`, `isolation: "worktree"`, `runtimeMode: "full-access"`; `title` `Ticket <id>: <ticket title>`; `task` the **builder brief** in step 4a.
- **Design ticket** (`paper`): `target` the design model; `mode: "async"`, `isolation: "shared"` (it draws in Paper and changes no code); `title` `Design <id>: <ticket title>`; `task` the **design brief** in step 4b.

Post a short status update naming the launched tickets, with each child thread's `link` verbatim, and end the turn to wait for completions.

### 4a. Builder brief (code tickets)

Builders start with no history from this thread, so the brief must carry everything:

- **Pointers:**
  - the ticket identifier or path, the spec or plan path, the integration branch name and the ticket's **base SHA**;
  - the key docs: `AGENTS.md`, `CONTEXT.md`, ADRs, research notes;
  - any decisions made in this thread that aren't written in the ticket yet.
- **Resolved models:** the review models from step 1, written as the run's typed reviewers (model and level), so the builder's outside-review uses exactly these. A builder never asks the user and never changes preferences; if anything is missing it reports a blocker.
- **Skill names:** the exact names recorded in step 1 for `tdd` and `code-review`.
- **Outside-review & queue files:** the absolute paths to `queue.mjs` (from this skill's folder) and to `SKILL.md`, `BRIEF-TEMPLATE.md` and `example-findings.md` in outside-review's folder.
- **Authorisation:** state plainly that the builder is authorised, and required, to spawn subagents and delegates for its code review and its outside reviews.
- **The required workflow, in exactly this order:**
  1. **Build test-first (targeted checks only, through `queue.mjs`).** Call the Skill tool with the recorded `tdd` name and follow it for this ticket. Take the seams to test from the ticket and spec, and don't pause to confirm them with the user; a builder never asks the user anything.
     - **Write first, then queue:** finish writing your code and tests before grabbing a queue slot rather than running checks after every tiny edit.
     - **Run only targeted checks** (the test files, typecheck, and lint covering what you changed). Never run the full test suite—the orchestrator runs it once at merge.
     - **Wrap every local build, test, typecheck, lint, or simulator/emulator command in `queue.mjs`:** `node "<queue.mjs>" light --label "<ticket> <check>" -- <cmd>` for targeted tests/typecheck/lint, or `heavy` for full builds/simulators/emulators (and shut down any simulator or emulator before exiting).
  2. **Commit** the ticket work, staging files by path, so the review sees a non-empty `base...HEAD`.
  3. **Self-review.** Call the Skill tool with the recorded `code-review` name, with the ticket's base SHA as the fixed point. Point it at the ticket and spec in this brief as the source of truth, rather than at an issue-tracker setup. Fix every valid finding, re-run the affected targeted checks through `queue.mjs`, and commit.
  4. **Outside review.** Read outside-review's `SKILL.md` at the absolute path given, and follow its steps 0 to 5 for this ticket, using the ticket's base SHA and the reviewers given. Because you're a builder and not the main thread, these overrides apply:
     - Launch the reviews with `isolation: "shared"` so they read your worktree.
     - Tell reviewers to inspect code and diffs rather than running full test suites; if a reviewer needs to run a targeted test to verify a suspected bug, it must run through `node "<queue.mjs>" light -- <cmd>` (never a full suite).
     - Don't end your turn while the reviews run. Wait until every one has finished.
     - Don't run the grilling session and don't ask the user anything. Finish and commit every **Fix** first (re-running targeted checks through `queue.mjs`), then list each **Steer** finding with your recommended direction in your report, so the orchestrator can resolve it with the user.
     - Stage the findings files with the fix commit, so the worktree ends clean.
  5. **Report back** in place of outside-review's step 6. Include:
     - the worktree path, branch name and commit SHAs;
     - the check counts;
     - one line per finding: `<reviewer>:<ID> — <Fix|Leave|Decline|Steer> — <brief note or reason>`;
     - the finding count per reviewer;
     - any open **Steer** findings.

### 4b. Design brief (`paper` tickets)

The design worker follows `design-in-paper` in its **worker** role. Give it:

- the ticket identifier or path, the spec, and any decisions from this thread;
- the Paper link, and its page name (`<ticket id> · <short title>`);
- the question the ticket answers and how many options to draw (2–4), or, if the ticket only asks for one finished design, what it must show;
- what's already approved and where (artboards to duplicate);
- the rule: never ask the user, never run `review.mjs`; return `{ pageName, pageUrl, deckPath, artboards }` or a blocker.

There is no worktree, commit, `code-review` or `outside-review` for a design ticket.

### 5. Integrate completions, handle steers, advance the frontier

**A design worker** completes with a deck (or a blocker). Do design-in-paper's parent steps 5 and 6: tell the user which Paper page to open, run `pick-design` with them, and send picks and notes to a new worker round if anything needs redrawing. The ticket is **done when the user approves** a design; record the approved artboards and the page link on the ticket, mark it complete, and advance as in point 4 below. A blocker (no link, wrong file open) is fixed here with the user, then the worker is re-dispatched.

As each **code builder** completes:

1. **Read** its final report in full.
2. **Merge (batched when multiple finish together).** If several builders finished around the same time, merge all of their ready branches into the integration branch before running verification checks so the batch is checked once instead of once per ticket.
   - Merge by fast-forward or merge commit. If concurrent tickets touched overlapping files, resolve conflicts cleanly.
   - Run the affected checks on the integration branch through `queue.mjs`, **one stage per call** (`light` for lint/typecheck/targeted tests, `heavy` for full test suites/builds) so the queue is released between stages and quick builder checks aren't stuck behind a long merge check.
   - Confirm the commits are on the integration branch, then remove each merged builder's finished worktree and temporary branch.
3. **Questions and steer findings.** Whenever a builder reports steers—or any other question arises mid-build that would normally need the user—classify each one against the agreed spec:
   - **Stays within the agreed spec** (small ambiguities, sensible defaults, internal edge cases, naming or wiring details, minor reviewer disagreements where every option still honours the spec): batch all in-spec questions from the current completion into one read-only **advisor** `delegate_task` on `buildTicketsAdvisor` (`role: "general"`, `isolation: "shared"`, `title`: `Advisor: <ticket>`). Point it at the spec, ticket, ADRs, the finding/question, and the options, and ask for a decisive answer with a one-line rationale. Apply its answer on the integration branch (directly if trivial, or through a focused builder), post a one-line status note of the call it made, and record it for step 6. Do not interrupt the user for these.
   - **Drifts significantly from the agreed spec** (changing user-facing behaviour or contracts, cutting or adding real scope, overturning a recorded decision, breaking schemas/APIs/security boundaries, or costly/irreversible trade-offs): put these to the user in one short grilling pass, batching any that finish together.
     - Call the Skill tool twice, first for the recorded `grilling` name, then for `domain-modeling`.
     - Each question names the finding, why it drifts from the spec, and your recommended direction.
     - **Keep advancing unrelated work** while waiting for the user: hold only tickets that depend on the pending decision, and keep dispatching independent unblocked tickets up to `maxBuilders`.
     - Once the user decides, apply the decisions on the integration branch (directly if trivial, or through a focused builder) before unlocking dependent tickets.
4. **Advance.** Mark the ticket complete in the tracker or local ticket file, recompute the unblocked frontier, and dispatch new builders and design workers straight away, keeping no more than `maxBuilders` active. End the turn whenever builders are still running.

### 6. Final verification and summary

Once every code ticket is merged, every design ticket approved, and every steer decision resolved:

1. Run the repo's full check suite (typecheck, lint, tests, build) once on the integration branch through `queue.mjs`, one stage per call (`light` for typecheck/lint, `heavy` for full test suite/build).
2. Confirm no builder worktrees are left over (`git worktree list`).
3. Report to the user:
   - one line per code ticket: the ticket name, the builder thread `link` verbatim, the commits merged, and a summary of its outside review (finding counts per reviewer, and how many were fixed, left, declined and steered);
   - one line per advisor decision (if any): the ticket, question/finding, chosen answer, and rationale;
   - one line per design ticket: the ticket name, the worker thread `link`, the Paper page, and the approved artboards;
   - the integration branch name, its `HEAD` SHA, and the final check counts.
