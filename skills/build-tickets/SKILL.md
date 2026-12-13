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
- **Task graph, scheduled autonomously within a frozen run scope.** Respect `Blocked by` edges and work the unblocked **frontier** strictly from the ticket IDs pinned in step 2 (plus any Bucket 3 admissions). Choose the execution order and batching yourself, without asking the user. Prioritise tickets on the critical path (the ones that unblock the most downstream work), and group low-overlap tickets together when more than `maxBuilders` are ready.
- **3-bucket rule for mid-run discoveries (no ticket bloat).** Builders **never** create GitHub or tracker issues—they report out-of-scope discoveries with concrete evidence back to this orchestrator, which sorts them into three strict buckets:
  1. **Drop (`Leave`):** immaterial findings (synthetic/extreme inputs, theoretical races, safe-failure polish, minor cosmetic hints, or speculative cleanup) → dropped, **never** ticketed.
  2. **Defer (`follow-up`):** real non-blocking out-of-scope bugs, pre-existing flakes, refactors, post-deploy cleanup, or nice-to-have improvements → deduplicate against open issues first (comment on an existing issue instead of duplicating), then file **one `follow-up` issue per root cause** linked to the surfacing ticket. Never auto-dispatch it in this run, and skip `follow-up`-labelled tickets in future runs unless explicitly requested. If a single run exceeds ~20 `follow-up` issues, append any extras as checklist lines on one `"Follow-ups from <run>"` digest issue.
  3. **Admit into THIS run (two separate, bounded budgets + 1-generation cap):**
     - **P1 & missing glue (admitted immediately mid-run):** ONLY genuine **P1s** (blocks an in-scope ticket, crashes in normal use, loses/corrupts data, or opens a security/auth hole) or **missing glue** directly required for an in-scope ticket to work end-to-end. Separate budget: `min(8, max(2, ceil(0.15 * pinnedCount)))` (frozen denominator `pinnedCount` from step 2). Past that cap, hold further P1 admissions and ask the user while independent pinned work continues.
     - **Finish gaps (evaluated once in an automatic finish pass right after the last pinned ticket merges, before step 6):** non-P1 defects discovered in this feature that pass **all 5 tests**:
       1. *Defect, not addition:* something this run shipped shows or does the wrong thing (*"would be better if"* → `follow-up`).
       2. *Evidence in one line:* a quoted spec line, acceptance criterion, or established invariant it violates, plus normal-use triggering steps (expected vs. actual). No evidence → `follow-up`.
       3. *Inside what this run built:* touches only screens, flows, or data paths pinned tickets created or changed, and is not deliberately deferred or already resolved by a later pinned ticket.
       4. *One obvious fix:* two reasonable behaviours → hold for the user (`Held for your call`), never guess.
       5. *Small and not high-risk:* reviews at `trivial` or `standard` (Tier 0/1); Tier 2 / high-risk → hold for the user (`Held for your call`).
       Budget: `min(8, ceil(pinnedCount / 5))`, ranked best-first (with one batched read-only `buildTicketsAdvisor` check that **defaults to Park** unless it can name the violated requirement). Overflow, Tier 2 items, and undecided-policy items never pause mid-run—they land in step 6's **Held for your call** table.
     - **1-generation & second-pass cap:** neither P1/glue admissions nor finish-pass tickets may admit further finish gaps or second-generation tickets (except a literal crash/data-loss/security P1, which still consumes a slot under the global P1 cap). If the user opts into a second pass on specific IDs at step 6, carry an explicit second-pass flag: it runs no finish pass and never offers a third pass.
- **3-tier outside-review ladder & clean quota fallback.** (Applies inside `build-tickets` only; standalone `/outside-review` always runs all saved reviewers.) Classify every code ticket's review tier in step 2—**never** let the builder self-certify a ticket as trivial:
  - **Tier 0 (`trivial`):** copy/text tweaks, pure CSS/layout polish, docs/config, or tiny mechanical renames (labelled `trivial` at planning time or classified by this orchestrator at step 2) → **0 outside reviewers** (Builder → `code-review` 2 self-review subagents → done). Protected by a **diff tripwire**: if the finished diff touches logic, state, data, auth, schema, or APIs, or exceeds ~80 changed lines or 3 non-doc files, escalate automatically to **Tier 1 (1 outside reviewer)**.
  - **Tier 1 (`standard`):** normal UI components/states, straightforward wiring/plumbing, or isolated bug fixes → **1 outside reviewer**, chosen **round-robin** across the resolved `review` models so weekly quota drains evenly (falling back to the next reviewer if one hits quota).
  - **Tier 2 (`high-risk`):** auth/permissions, security/crypto, payments/billing, DB schema/migrations, data deletion/retention, sync/concurrency/queues, public API contracts, core domain logic, or large cross-cutting changes → **all saved outside reviewers**.
  - **Quota fallback:** if a reviewer hits quota/rate limits mid-run and another reviewer is available, finish Tier 1 tickets with the remaining reviewer and **never** create a post-merge "owed review" queue. Only pause/flag to the user on a Tier 2 ticket where a reviewer could not run.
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

1. Read the spec, the tickets (GitHub or tracker issues, or `.scratch/<slug>/issues/*.md`) and any planning context from this thread. Read enough to build the dependency graph and identify every unblocked **frontier** ticket.
   - Honour any ticket subset passed in the arguments.
   - **Skip `follow-up`-labelled tickets by default** unless the user explicitly requested them (by ticket ID or label) in the arguments.
   - **Pin the run's ticket IDs** (the frozen scope) and record `pinnedCount` (which freezes the two Bucket 3 budgets: P1/glue cap `min(8, max(2, ceil(0.15 * pinnedCount)))`, finish-pass cap `min(8, ceil(pinnedCount / 5))`). Record whether this is a first-pass run or an explicit second-pass run (second-pass runs skip the finish pass and never offer a third pass).
2. **Assign each code ticket's review tier** (`trivial`, `standard`, or `high-risk`) using the 3-tier ladder above, honouring any `trivial` label from planning. For `standard` tickets (and as the diff-tripwire fallback for `trivial` tickets), assign reviewers **round-robin** across the resolved `review` models.
3. **Preflight umbrella-epic check (once before dispatching).** Scan the pinned tickets for any that look like an **un-sliced umbrella epic** (a large multi-feature ticket not yet broken into concrete implementation tickets) or **depend on an unapproved design**. If any exist, flag them once up front and ask whether to build as-is, split first, or park as `follow-up` before starting builders.
4. Pin the **integration branch**: the current feature branch. If you're on `main` or `master`, create a feature branch first. Record its name and `HEAD` SHA.

**Done when:** the frozen ticket set, review tiers, initial frontier and integration branch are pinned, and any preflight umbrella-epic flags are resolved.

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
- **Resolved models & review tier:** the ticket's assigned review tier (`trivial`, `standard`, or `high-risk`) and its resolved reviewer(s) from step 2 (for `trivial`, state that outside review is skipped unless the diff tripwire triggers, and include the single round-robin fallback reviewer; for `standard`, include the assigned round-robin reviewer plus any backup reviewer for quota fallback; for `high-risk`, include all resolved reviewers). A builder never asks the user, never changes preferences, and **never creates GitHub or tracker issues**; if anything is missing it reports a blocker.
- **Skill names:** the exact names recorded in step 1 for `tdd` and `code-review`.
- **Outside-review & queue files:** the absolute paths to `queue.mjs` (from this skill's folder) and to `SKILL.md`, `BRIEF-TEMPLATE.md` and `example-findings.md` in outside-review's folder.
- **Authorisation:** state plainly that the builder is authorised, and required, to spawn subagents and delegates for its code review and (when applicable) its outside reviews.
- **The required workflow, in exactly this order:**
  1. **Build test-first (targeted checks only, through `queue.mjs`).** Call the Skill tool with the recorded `tdd` name and follow it for this ticket. Take the seams to test from the ticket and spec, and don't pause to confirm them with the user; a builder never asks the user anything.
     - **Write first, then queue:** finish writing your code and tests before grabbing a queue slot rather than running checks after every tiny edit.
     - **Run only targeted checks** (the test files, typecheck, and lint covering what you changed). Never run the full test suite—the orchestrator runs it once at merge.
     - **Wrap every local build, test, typecheck, lint, or simulator/emulator command in `queue.mjs`:** `node "<queue.mjs>" light --label "<ticket> <check>" -- <cmd>` for targeted tests/typecheck/lint, or `heavy` for full builds/simulators/emulators (and shut down any simulator or emulator before exiting).
  2. **Commit** the ticket work, staging files by path, so the review sees a non-empty `base...HEAD`.
  3. **Self-review.** Call the Skill tool with the recorded `code-review` name, with the ticket's base SHA as the fixed point. Point it at the ticket and spec in this brief as the source of truth, rather than at an issue-tracker setup. Fix every valid finding, re-run the affected targeted checks through `queue.mjs`, and commit.
  4. **Outside review (by tier).**
     - **If assigned `trivial`:** inspect `git diff --stat <base>...HEAD` and the changed files against the **diff tripwire**. If the diff stays purely trivial (copy/CSS/docs/config/mechanical, no logic, state, data, auth, schema, or API changes, and at most ~80 changed lines across at most 3 non-doc files), skip outside review and go straight to step 5. If it trips, escalate automatically to `standard` using the provided single fallback reviewer and run outside review below.
     - **If assigned `standard`, `high-risk`, or escalated from `trivial`:** read outside-review's `SKILL.md` at the absolute path given, and follow its steps 0 to 5 for this ticket, using the ticket's base SHA and the assigned reviewer(s). Because you're a builder and not the main thread, these overrides apply:
       - Launch the reviews with `isolation: "shared"` so they read your worktree.
       - Tell reviewers to inspect code and diffs rather than running full test suites; if a reviewer needs to run a targeted test to verify a suspected bug, it must run through `node "<queue.mjs>" light -- <cmd>` (never a full suite).
       - Don't end your turn while the reviews run. Wait until every one has finished.
       - **Hard cap of 3 rounds max** (never a 4th round; round-2+ fixes never spin off non-P1 tickets).
       - **Quota fallback:** if a reviewer fails due to quota/rate limits, never invent a post-merge owed review—for `standard`, retry once with the backup reviewer if one was provided; for `high-risk`, finish with the remaining reviewer(s) and flag the quota-skipped reviewer in your report.
       - Don't run the grilling session and don't ask the user anything. Finish and commit every **Fix** first (re-running targeted checks through `queue.mjs`). Classify immaterial noise as **Leave** (never ticketed), already-tracked items as **Decline**, real non-blocking out-of-scope discoveries as **Follow-up** (never create tracker issues yourself), and only genuine in-scope direction choices (or blocking P1s) as **Steer** with your recommended direction.
       - Stage the findings files with the fix commit, so the worktree ends clean.
  5. **Report back** in place of outside-review's step 6. Include:
     - the worktree path, branch name and commit SHAs;
     - the review tier actually run (noting if the diff tripwire escalated a `trivial` ticket, and any quota-skipped reviewer);
     - the check counts;
     - one line per finding: `<reviewer>:<ID> — <Fix|Leave|Decline|Follow-up|Steer> — <brief note or reason>`;
     - the finding count per reviewer (or `self-review only` for untripped `trivial`);
     - any `Follow-up` items (root cause, file/location, and—if it violates an approved spec line, another ticket's acceptance criterion, or an established invariant—quote that source with the triggering scenario and expected vs. actual; do not lobby for nice-to-have improvements);
     - any potential **P1 / missing-glue** blocker (if one stops an in-scope ticket from working end-to-end);
     - any open in-scope **Steer** findings.

### 4b. Design brief (`paper` tickets)

The design worker follows `design-in-paper` in its **worker** role. Give it:

- the ticket identifier or path, the spec, and any decisions from this thread;
- the Paper link, and its page name (`<ticket id> · <short title>`);
- all screens and states in viewing order, section headings for related scenarios and where genuine alternatives belong. Use one frame for a single design and 2–4 for each comparison. Mix both in the same flow as needed.
- for revisions, the earlier deck, PNGs, choices, flags and all scoped feedback, including comments on approved screens, pins, flow feedback and legacy notes. Keep stable IDs, include previous images and notes, and keep the full flow available.
- what's already approved and where (artboards to duplicate);
- instructions to return `{ pageName, pageUrl, deckPath, artboards }` with the resolution of each feedback item and any blockers. Never ask the user or run `review.mjs` as the worker.

There is no worktree, commit, `code-review` or `outside-review` for a design ticket.

### 5. Integrate completions, handle steers, advance the frontier

**A design worker** returns a review deck, verified edits or a blocker. Resolve blockers such as a missing link with the user and re-dispatch. Follow design-in-paper's parent steps 5 and 6. For each review, tell the user which page to open, then call the Skill tool for `rafpot-skills:pick-design` (or `pick-design`). Check both the submitted `review.outcome` and the resolution of every feedback item before closing the ticket.

- Resolve every submitted comment, note and pin, including legacy feedback and items on approved screens. Answer questions and have the worker address concerns and draw requested interactions, alternatives or flows. The checkbox is optional. Design feedback alone does not authorize production work.
- Preserve settled choices. Show all new decisions and unseen interactions or flows in Pick Design for every outcome. For `approved` and `approve-with-changes`, only straightforward verified edits with no new decision or unseen flow can skip repeat review. `revise` requires review of the revised flow. `feedback` keeps approval open.
- Keep dependent work blocked while feedback or design decisions remain open. Continue independent tickets. After approval and verification that every item is resolved, record the final artboards and page link on the ticket, mark it complete and advance as in point 4 below.

As each **code builder** completes:

1. **Read** its final report in full.
2. **Merge & verify worktree cleanup (batched when multiple finish together).** If several builders finished around the same time, merge all of their ready branches into the integration branch before running verification checks so the batch is checked once instead of once per ticket.
   - If a `trivial` ticket skipped outside review, spot-check its diff against the tripwire first; if it tripped and wasn't escalated, run a focused 1-reviewer pass before merging.
   - Merge by fast-forward or merge commit. If concurrent tickets touched overlapping files, resolve conflicts cleanly.
   - Run the affected checks on the integration branch through `queue.mjs`, **one stage per call** (`light` for lint/typecheck/targeted tests, `heavy` for full test suites/builds) so the queue is released between stages and quick builder checks aren't stuck behind a long merge check.
   - Confirm the commits are on the integration branch, then explicitly remove each merged builder's worktree and temporary branch (`git worktree remove <path>`, `git branch -d <branch>`, and `git worktree prune`), and verify with `git worktree list` that each merged worktree is gone—report immediately if removal fails.
3. **Mid-run discoveries, P1 admissions, and steers.** Process everything the builder reported without breaking the scope freeze:
   - **`Leave` and `Decline`:** closed—never file a ticket.
   - **`Follow-up` (Bucket 2, zero mid-run pause):** for each real non-blocking out-of-scope discovery, search open tracker issues first and comment on an existing issue if it's the same root cause. Otherwise file **one issue per root cause** labelled `follow-up` and linked to the surfacing ticket—never add it to the active mid-run frontier. Once a run has filed ~20 `follow-up` issues, append any extras as checklist lines on a single `"Follow-ups from <run>"` digest issue. If a discovery cites a violated spec line, acceptance criterion, or invariant inside this feature (and this is a first-pass run), also note it on the **finish-pass candidate queue** to be evaluated once after the last pinned ticket merges.
   - **P1 / missing-glue admissions (Bucket 3a, immediate):** if a builder reports a genuine P1 (blocks an in-scope ticket, normal-use crash, data loss/corruption, security/auth hole) or missing end-to-end glue (use `buildTicketsAdvisor` if borderline, defaulting to Park without concrete evidence), check the **P1 cap** (`p1Admitted < min(8, max(2, ceil(0.15 * pinnedCount)))`). Under the cap, file/pin the ticket (or promote an existing issue, counting it against the cap) and admit it to the active frontier autonomously. Once the cap is reached, hold any further P1 admissions and add them to the user question queue while independent pinned tickets keep running.
   - **In-scope questions, `Steer` findings, and Tier 2 quota flags:** classify each against the agreed spec:
     - **Stays within the agreed spec** (small ambiguities, sensible defaults, internal edge cases, naming or wiring details, minor reviewer disagreements where every option still honours the spec): batch all in-spec questions from the current completion into one read-only **advisor** `delegate_task` on `buildTicketsAdvisor` (`role: "general"`, `isolation: "shared"`, `title`: `Advisor: <ticket>`). Point it at the spec, ticket, ADRs, the finding/question, and the options, and ask for a decisive answer with a one-line rationale. Apply its answer on the integration branch (directly if trivial, or through a focused builder), post a one-line status note of the call it made, and record it for step 6. Do not interrupt the user for these.
     - **Drifts significantly from the agreed spec** (changing user-facing behaviour or contracts, cutting or adding real scope, overturning a recorded decision, breaking schemas/APIs/security boundaries, costly/irreversible trade-offs, or a Tier 2 ticket where a reviewer hit quota): put these to the user in one short grilling pass, batching any that finish together.
       - Call the Skill tool twice, first for the recorded `grilling` name, then for `domain-modeling`.
       - Each question names the finding, why it drifts from the spec (or hit a cap/quota), and your recommended direction.
       - **Keep advancing unrelated work** while waiting for the user (including overnight): hold only tickets that depend on the pending decision, and keep dispatching independent unblocked tickets up to `maxBuilders`.
       - Once the user decides, apply the decisions on the integration branch (directly if trivial, or through a focused builder) before unlocking dependent tickets.
4. **Advance.** Mark the ticket complete in the tracker or local ticket file, recompute the unblocked frontier **strictly from the pinned ticket set** (plus any admitted Bucket 3a tickets—never `follow-up`s), and dispatch new builders and design workers straight away, keeping no more than `maxBuilders` active.
   - End the turn whenever builders are still running.
   - **Overnight / idle consolidation:** if no unblocked pinned tickets remain and one or more user questions (spec-drift steers, P1-cap holds, or Tier 2 quota holds) are still unanswered, post **one clean consolidated summary** of every pending question and wait for the user.
5. **Automatic finish pass (first-pass runs only, once the last pinned ticket merges).** Before running step 6, if the finish-pass queue has any recorded items:
   - First drop anything already fixed by a later pinned ticket, deliberately deferred by the spec, or failing any of the 5 finish-gap tests.
   - Run one batched read-only `buildTicketsAdvisor` pass over the remaining items with the 5 tests, instructing it to **default to Park** unless it can produce the exact one-line evidence (violated spec/ticket/invariant + scenario).
   - Separate any qualifying items that are **Tier 2 / high-risk** or **need a product decision** (two reasonable behaviours) into step 6's **Held for your call** table—never auto-build them and never pause mid-run.
   - Rank the remaining Tier 0/1 qualifying finish gaps best-first up to `min(8, ceil(pinnedCount / 5))` (any qualifying overflow also goes to **Held for your call**). Build and merge those finish-pass tickets using the normal builder workflow and 3-tier ladder (enforcing the 1-generation cap: they may not trigger another finish pass or admit further non-P1 tickets).

### 6. Final verification and summary

Once every pinned code ticket (plus any admitted P1/glue and finish-pass tickets) is merged, every design ticket approved, and every steer decision resolved:

1. Run the repo's full check suite (typecheck, lint, tests, build) once on the integration branch through `queue.mjs`, one stage per call (`light` for typecheck/lint, `heavy` for full test suite/build).
2. Confirm no builder worktrees are left over (`git worktree list`).
3. Report to the user, leading with the integration branch name, its `HEAD` SHA, the final check counts, and any unresolved release hold, followed by:
   - one line per code ticket: the ticket name, its review tier (noting any tripwire escalation or quota-skipped reviewer), the builder thread `link` verbatim, the commits merged, and a summary of its outside review (finding counts per reviewer, and how many were fixed, left, declined, marked follow-up and steered);
   - one line per advisor decision (if any);
   - one line per design ticket: the ticket name, the worker thread `link`, the Paper page, and the approved artboards;
   - up to **four clean Markdown tables** for all mid-run discoveries (omit any empty table, and list each root cause once):
     1. **Added & built automatically** *(Bucket 3 P1/glue and finish-pass tickets already merged, FYI)*: `Ticket | What it fixed | Evidence (requirement or failure)`
     2. **Held for your call** *(qualifying finish gaps that were Tier 2, needed a product decision, or exceeded the finish-pass cap)*: `Ticket | What's wrong | Why held | Recommendation`
     3. **Nice to have later** *(optional user-facing polish parked in `follow-up`)*: `Ticket | What it adds | Effort (S/M/L)`
     4. **Follow-up backlog** *(internal, refactors, post-deploy cleanup, rare edge cases parked in `follow-up`; past ~10 rows, link the digest issue)*: `Ticket | Summary | Category`
4. **Optional second pass (first-pass runs only, when Held for your call or Nice to have later is non-empty and no release hold is unresolved).** End with one short line: *"Everything in the last two tables is parked and won't auto-build. Reply with IDs from **Held for your call** or **Nice to have later** for one optional second pass, or continue to deploy/merge."* If the user replies with IDs, start a fresh frozen run on exactly those ticket IDs with the explicit **second-pass flag** active (no finish pass, and never offer a third pass).
