---
name: build-tickets
description: Build a planned ticket graph with parallel builders (1–10), risk-based reviews, structural checks and verification every five merges or sooner. Tickets labelled `paper` are drawn in Paper. Needs T3 Code.
disable-model-invocation: true
argument-hint: "[setup | tickets … | builders <n> | builder|advisor|design|orchestrate <model> <level> | reviewers|structural <model> <level>, …]"
---

# Build tickets

Orchestrate the implementation of a planned spec or ticket graph from this main thread. You coordinate the task graph, dispatch builder subagents, integrate finished branches, resolve steer decisions with the user, and verify the integrated result. Leave the ticket coding to the builders.

This skill needs T3 Code (`orchestrator_capabilities` and `delegate_task`), the `outside-review` and `rafpot-preferences` skills from the same package (plus `design-in-paper` and `pick-design` for `paper` tickets), and four skills from [Matt Pocock's skills](https://github.com/mattpocock/skills): `tdd`, `code-review`, `grilling` and `domain-modeling`.

## Arguments

Any mix of these, in any order:

- `setup` opens the browser editor for all build settings, including the design model and structural review order. Continue preflight after Save or Done.
- **tickets**: ticket numbers or paths, to build only that subset of the graph;
- **`builders <n>`**: how many builders may run at once, for this run only, for example `builders 2`;
- **`builder <model> <level>`**: the builder model for this run only, for example `builder opus 5.5 high`;
- **`reviewers <model> <level>, …`**: the reviewers for this run only, for example `reviewers 6.2 sol xhigh, gemini 4 neon high`;
- **`structural <model> <level>, …`** overrides the ordered structural reviewer chain for this run only.
- **`advisor <model> <level>`**, **`design <model> <level>`** and **`orchestrate <model> <level>`**: the advisor model for in-spec questions, the design model, or the model this thread is checked against, for this run only.

Settings typed here are never saved. If an argument is ambiguous, ask once before starting.

## Defaults and invariants

- **One builder per ticket, at most `maxBuilders` running at once.** `maxBuilders` is the user's saved setting (1–10) or this run's `builders <n>`; step 1 resolves it. Thinking happens in the cloud; local CPU/RAM is protected automatically by `queue.mjs`.
- **One check plan.** Builders own targeted checks. The orchestrator owns comprehensive verification on the integration branch. Keep each code ticket open as **Merged · awaiting verification** until technical verification and structural review clear that ticket. Keep its dependents blocked until then and respect manual checkpoints. See step 5.
- **Independent structural review.** Read [STRUCTURAL-REVIEW.md](STRUCTURAL-REVIEW.md) before dispatch. It defines shared ownership, required evidence, review reuse, selective holds and repairs. Structural blockers stay with the affected builders. Unrelated existing structural debt goes in the report only, outside the discovery buckets.
- **Shared local queue.** Give these same rules to every builder, repair worker and reviewer. Use `node "<queue.mjs>" <lane> --run <run> --label "<ticket or batch> <check>" -- <cmd>` with `light` or `heavy` and the step 2 run ID. Use `--sh "<command>"` for a shell command. Release the slot between stages.
  - **Run directly** for ordinary file reads and edits, searches, inspecting logs, normal Git operations (including diff, commit and merge), tracker work and the batch helper. Never queue an entire session, a wait, or a chain of unrelated steps. Split out resource-intensive commands even inside scripts.
  - **Light** for focused tests, scoped typechecks, changed-file lint, fast guards and routine isolated installs such as `pnpm install --frozen-lockfile` after checking lifecycle scripts. A browser check must use one spec, one worker, one engine, private resources and inexpensive setup to qualify.
  - **Heavy** for full suites, broad typechecks, builds, expensive installs, simulators, Docker, multi-engine runs and anything provisioning a backend, even for one spec. Stop temporary services afterwards. When a small check might conflict with shared state, schedule it and any conflicting work as exclusive heavy jobs.
  - **Exclusive by default.** Only add `--isolated` to a heavy command approved in the check plan. Both jobs need independent ports, services, data, caches and writable outputs in different Git worktrees. Fixed ports, unknown setup or stricter project rules mean no overlap. Always run the queue from the actual checkout used by the command.
  - **Only the orchestrator** uses `--priority`, for heavy checks required to release a pinned batch. A label grants no priority. After a jump the waiting builder gets the next turn. For example, `node "<queue.mjs>" heavy --run <run> --priority --label "batch tests" -- npm test`. Add `--isolated` before the separator only with separate evidence.
  - Automatic permits two isolated heavy checks on a strong machine with spare capacity. Other profiles and Conservative use one. Mid and strong machines retain one light slot during heavy work. `node "<queue.mjs>" status` shows the effective limit. Never bypass it or change the user's setting.
- **Task graph, scheduled autonomously within a frozen run scope.** Respect `Blocked by` edges and work the unblocked **frontier** strictly from the ticket IDs pinned in step 2 (plus any Bucket 3 admissions). Choose the execution order yourself and follow the verification triggers in step 5. Prioritise tickets on the critical path (the ones that unblock the most downstream work), and group low-overlap tickets together when more than `maxBuilders` are ready.
- **3-bucket rule for mid-run discoveries (no ticket bloat).** Builders **never** create GitHub or tracker issues—they report out-of-scope discoveries with concrete evidence back to this orchestrator, which sorts them into three strict buckets:
  1. **Drop (`Leave`):** immaterial findings (synthetic/extreme inputs, theoretical races, safe-failure polish, minor cosmetic hints, or speculative cleanup) → dropped, **never** ticketed.
  2. **Defer (`follow-up`):** real non-blocking out-of-scope bugs, pre-existing flakes, post-deploy cleanup, or nice-to-have improvements → deduplicate against open issues first (comment on an existing issue instead of duplicating), then file **one `follow-up` issue per root cause** linked to the surfacing ticket. Never auto-dispatch it in this run, and skip `follow-up`-labelled tickets in future runs unless explicitly requested. If a single run exceeds ~20 `follow-up` issues, append any extras as checklist lines on one `"Follow-ups from <run>"` digest issue.
  3. **Admit into THIS run (two separate, bounded budgets + 1-generation cap):**
     - **P1 & missing glue (admitted immediately mid-run):** ONLY genuine **P1s** (blocks an in-scope ticket, crashes in normal use, loses/corrupts data, or opens a security/auth hole) or **missing glue** directly required for an in-scope ticket to work end-to-end. Separate budget: `min(8, max(2, ceil(0.15 * pinnedCount)))` (frozen denominator `pinnedCount` from step 2). Past that cap, hold further P1 admissions and ask the user while independent pinned work continues.
     - **Finish gaps (evaluated once in an automatic finish pass after the last pinned ticket is verified, before step 6):** non-P1 defects discovered in this feature that pass **all 5 tests**:
       1. *Defect, not addition:* something this run shipped shows or does the wrong thing (*"would be better if"* → `follow-up`).
       2. *Evidence in one line:* a quoted spec line, acceptance criterion, or established invariant it violates, plus normal-use triggering steps (expected vs. actual). No evidence → `follow-up`.
       3. *Inside what this run built:* touches only screens, flows, or data paths pinned tickets created or changed, and is not deliberately deferred or already resolved by a later pinned ticket.
       4. *One obvious fix:* two reasonable behaviours → hold for the user (`Held for your call`), never guess.
       5. *Small and not high-risk:* reviews at `trivial` or `standard` (Tier 0/1); Tier 2 / high-risk → hold for the user (`Held for your call`).
       Budget: `min(8, ceil(pinnedCount / 5))`, ranked best-first (with one batched read-only `buildTicketsAdvisor` check that **defaults to Park** unless it can name the violated requirement). Overflow, Tier 2 items, and undecided-policy items never pause mid-run—they land in step 6's **Held for your call** table.
     - **1-generation & second-pass cap:** neither P1/glue admissions nor finish-pass tickets may admit further finish gaps or second-generation tickets (except a literal crash/data-loss/security P1, which still consumes a slot under the global P1 cap). If the user opts into a second pass on specific IDs at step 6, carry an explicit second-pass flag: it runs no finish pass and never offers a third pass.
- **3-tier ordinary outside-review ladder & clean quota fallback.** (Applies inside `build-tickets` only; standalone `/outside-review` uses its resolved ordinary reviewers. The structural gates apply independently.) Classify every code ticket's review tier in step 2—**never** let the builder self-certify a ticket as trivial:
  - **Tier 0 (`trivial`)** gets both `code-review` self-review agents and zero ordinary outside reviewers if the final diff qualifies. Copy, docs, config and tiny mechanical renames keep the size limit of about 80 changed lines and 3 non-doc files. Exceeding either limit escalates to Tier 1, except on the visual path below.
  - **Visual-only Tier 0** has no line or file limit for local presentation changes (layout, CSS, markup and corresponding visual tests). Assign this path explicitly. Require targeted tests, relevant theme guards and actual rendered inspection against the intended design, including relevant states, responsive layouts and light/dark modes. Record the reference, views inspected, evidence and any gaps. In a design system also name the token roles and justify any raw values. Missing inspection means **escalate to an outside reviewer** and flag the gap through the final report. Required acceptance checks still apply.
  - **Both Tier 0 paths:** inspect the actual diff. Any change to behaviour, accessibility (including semantics, keyboard or focus), shared components or theme, logic, state, data, auth, schema, APIs or test coverage weakened by the change disqualifies Tier 0. Escalate to the appropriate tier below, even for a small diff. Never weaken tests to qualify.
  - **Tier 1 (`standard`):** normal UI components/states, straightforward wiring/plumbing, or isolated bug fixes → **1 outside reviewer**, chosen **round-robin** across the resolved `review` models so weekly quota drains evenly (falling back to the next reviewer if one hits quota).
  - **Tier 2 (`high-risk`):** auth/permissions, security/crypto, payments/billing, DB schema/migrations, data deletion/retention, sync/concurrency/queues, public API contracts, core domain logic, or large cross-cutting changes → **all saved outside reviewers**.
  - **Quota fallback:** if a reviewer hits quota/rate limits mid-run and another reviewer is available, finish Tier 1 tickets with the remaining reviewer and **never** create a post-merge "owed review" queue. For an ordinary Tier 2 quota loss ask the user. A required structural review follows its own ordered chain and cannot be skipped.
- **Sparse context pointers.** Pass builders pointers to the spec, ticket, ADRs, research notes and relevant commits rather than duplicating prose.
- **The orchestrator:** this main thread should run on the user's `buildTicketsOrchestrate` model from `rafpot-preferences`. A skill can't choose its own thread's model, so step 1 checks it.
- **In-spec questions vs. spec drift:** minor questions and steer findings that stay within the agreed spec go to a read-only **advisor** subagent (`buildTicketsAdvisor`) rather than interrupting the user. Only questions that drift significantly from the agreed spec go to the user.
- **Two kinds of ticket.** A ticket with the label `paper` (or a `Labels:` line containing `paper` in a local ticket file) is a **design ticket**: it is drawn in Paper, not coded (step 4b). Every other ticket is a **code ticket** (step 4a). Nothing else, not the words "design" or "prototype", makes a ticket a design ticket.

## Process

### 1. Preflight

Do all of this before any builder starts.

1. **Resolve the settings.** Call the Skill tool for `rafpot-skills:rafpot-preferences` (or `rafpot-preferences`) for `buildTicketsOrchestrate`, `buildTicketsAdvisor`, `build`, `review` and `maxBuilders`. Include `structuralReview` for code and `design` for `paper` tickets. Include `queueMode` in explicit setup only. The queue reads it automatically during builds. Honour per-run overrides. Unless the user requested `setup`, open the browser editor only for missing or invalid required settings, together in one session. Wait for confirmed settings before dispatch. Builders report blockers to you and never open the editor. Resolve and check each `delegate_task` target as described in that skill.
2. **The orchestrator check.** Call `orchestrator_capabilities`. If this thread isn't on the `buildTicketsOrchestrate` model, show the warning from `rafpot-preferences` as its own message, then carry on. Don't stop or ask.
3. **Find outside-review and the local helpers.** Record the absolute paths to `queue.mjs` and `batch.mjs` beside this skill. Then look for the folder containing outside-review's `SKILL.md`, `BRIEF-TEMPLATE.md` and `STRUCTURE.md` in this order:
   - `../outside-review/` beside this skill's folder;
   - `.claude/skills/outside-review/` and `.agents/skills/outside-review/` in the project;
   - `~/.claude/skills/outside-review/`, `~/.agents/skills/outside-review/` and `~/.gemini/config/skills/outside-review/`;
   - the `outside-review` folder of the installed `rafpot-skills` plugin.

   Read the resolved `STRUCTURE.md` and record the **absolute** paths. If it's missing, stop: "build-tickets needs outside-review from the same package. Install it too."
4. **Check Matt's skills.** Your skill list must show `tdd`, `code-review`, `grilling` and `domain-modeling`.
   - Prefer the plugin-namespaced names (`mattpocock-skills:tdd` and so on) when they're listed.
   - Claude Code has a built-in `/code-review` that is a different skill. Use `code-review` only if it is Matt's: its description mentions reviewing along the two axes, Standards and Spec.
   - Record the exact names to call. If any is missing, stop and tell the user to install Matt Pocock's skills (`npx skills add mattpocock/skills`, or his plugin).

5. **Design tickets only.** If any ticket is labelled `paper`, do design-in-paper's parent steps 1 to 3 now: get the Paper link, check the connection, and check the right file is open.

**Done when:** the settings are resolved and available, the orchestrator check is shown if needed, absolute paths for both local helpers and outside-review are known, Matt's skill names are recorded, and, for `paper` tickets, Paper is connected to the right file.

### 2. Map the frontier and pin the branch

1. Read the spec, the tickets (GitHub or tracker issues, or `.scratch/<slug>/issues/*.md`) and any planning context from this thread. Read enough to build the dependency graph and identify every unblocked **frontier** ticket.
   - Honour any ticket subset passed in the arguments.
   - **Skip `follow-up`-labelled tickets by default** unless the user explicitly requested them (by ticket ID or label) in the arguments.
   - **Pin the run's ticket IDs** (the frozen scope) and record `pinnedCount` (which freezes the two Bucket 3 budgets: P1/glue cap `min(8, max(2, ceil(0.15 * pinnedCount)))`, finish-pass cap `min(8, ceil(pinnedCount / 5))`). Record whether this is a first-pass run or an explicit second-pass run (second-pass runs skip the finish pass and never offer a third pass).
   - **Pin human checkpoints** from the plan as hard dependencies, including those in prose. For “try the first journey before repeating it”, wait for actual user confirmation before dispatching any repetitions. Keep independent work moving.
   - **Map overlaps** across pinned tickets and existing code. Choose one owner per shared rule, interface or pattern and assign consumer dependencies before starting builders. Apply [the coordination rules](STRUCTURAL-REVIEW.md) to later admissions too.
2. **Assign review tiers** (`trivial`, `standard` or `high-risk`) using the ladder above. Treat planning labels as inputs and record visual-only assignments explicitly. Assign Tier 1 reviewers round-robin, including a fallback for every Tier 0 ticket. Reserve all saved reviewers for Tier 2.
3. **Preflight umbrella-epic check (once before dispatching).** Scan the pinned tickets for any that look like an **un-sliced umbrella epic** (a large multi-feature ticket not yet broken into concrete implementation tickets) or **depend on an unapproved design**. If any exist, flag them once up front and ask whether to build as-is, split first, or park as `follow-up` before starting builders.
4. Pin the **integration branch**. Use the current feature branch, creating one first if on `main` or `master`. Record its name and HEAD. For code work, run `node "<batch.mjs>" start` here once and retain the returned `run` ID through compaction, reloads, repairs and the finish pass. Only the orchestrator writes this run's record, serially, in the integration checkout. It lives in Git's private directory. `node "<batch.mjs>" <run> status` recovers the immutable `startSha`, technical `base`, `reportsDir`, pending merges, structural holds, verification point, repair attempts and totals.
5. **Assign each required check once.** Read the project instructions, scripts and ticket acceptance criteria. List the exact commands owned by each builder, each batch, and final verification. Treat general "before handback" requirements as the orchestrator's responsibility before closing those tickets. Keep explicit per-worktree, per-ticket, pre-push and release requirements at their specified boundaries. Include every required check and flag genuine conflicts. Give builders the resolved assignment instead of copying generic full-suite boilerplate into every brief.
   - For each command record its lane, required browsers and any evidence for `--isolated`. Inspect setup, teardown, port allocation, shared services and output paths, including nested scripts. Recheck if any of these change. The queue checks worktree identity and machine health. The orchestrator checks resource isolation.

**Done when:** the ticket set, manual checkpoints, owners, tiers, frontier and integration branch are pinned and code work has a run ID and check plan, and any preflight umbrella-epic flags are resolved.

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
- **Reuse and ownership.** Pass the shared-work map, owners, consumers, planned siblings, manual gates and any pending interfaces. Before coding, search for the actual flow, helper, component, tests and related patterns. Record paths, what to reuse and why anything new is needed. Share rules that must evolve together. Only generalize for existing or explicitly planned consumers. Explain new layout and behaviour modes. If overlap emerges, notify the orchestrator immediately or return an early handoff before duplicating work.
- **Resolved models & review tier:** the assigned tier, applicable escalation rules above, round-robin reviewer and quota backup for Tier 1, and resolved reviewers for a possible Tier 2 escalation. For visual-only work, include design references, required views and the evidence to return. A builder never asks the user, changes preferences or opens or closes issues. Report missing inputs to the orchestrator.
- **Skill names:** the exact names recorded in step 1 for `tdd` and `code-review`.
- **Review files and checks:** absolute paths for outside-review's `SKILL.md`, `BRIEF-TEMPLATE.md`, `STRUCTURE.md` and `example-findings.md`, plus the absolute queue path, actual run ID and queue rules above. List each targeted command with its assigned lane, approved flags and browser coverage, specific exceptions and which checks the orchestrator will run. Pass the division of work and queue rules to both self-review agents and outside reviewers.
- **Authorisation:** state plainly that the builder is authorised, and required, to spawn subagents and delegates for its code review and (when applicable) its outside reviews.
- **The required workflow, in exactly this order:**
  1. **Build test-first.** Call the Skill tool with the recorded `tdd` name and follow it for this ticket. Take the seams to test from the ticket and spec. Report blockers to the orchestrator.
     - Preserve equivalent or stronger coverage. For a changed default add or identify a test that actually exercises it without overrides or helper navigation. Check token meaning in projects with a design system.
     - Run focused tests, changed-file lint, fast applicable guards and a scoped typecheck if available. Defer whole-project checks to the orchestrator unless explicitly assigned at step 2. After fixes rerun affected checks and rerun when impact is uncertain. Never repeat a suite just because a review finished. Never share results between tickets.
     - While iterating, start with Chromium where applicable. Test the relevant engine earlier for browser-specific work and honour any stricter requirements. Cover every required browser on the final ticket revision before handing back, including after fixes. Keep required integrated checks in the batch plan.
     - Hold a queue slot only while a check runs. Use the assigned run ID for every queued command and run ordinary file and Git work directly.
  2. **Commit** the ticket work, staging files by path, so the review sees a non-empty `base...HEAD`.
  3. **Self-review.** Call the Skill tool with the recorded `code-review` name, with the ticket's base SHA as the fixed point. Point it at the ticket and spec in this brief as the source of truth, rather than at an issue-tracker setup. Give both self-reviewers the structural checklist and sibling context. Fix every valid finding, re-run the affected targeted checks through `queue.mjs`, and commit.
  4. **Ordinary outside review (by tier).** The orchestrator handles the independent specialist, including when a builder flags a trigger.
     - **If assigned `trivial`:** check `git diff --stat <base>...HEAD` and the full diff against the assigned path. For visual-only changes, inspect the rendered result after the last visual fix and supply the evidence above. Skip to reporting only if all conditions hold. Otherwise flag the reason, escalate to Tier 1 or Tier 2 as appropriate and run that review. Never self-assign the visual exemption.
     - **If assigned `standard`, `high-risk`, or escalated from `trivial`:** read outside-review's `SKILL.md` at the absolute path given, and follow its steps 0 to 5 for this ticket, using the ticket's base SHA and the assigned reviewer(s). Because you're a builder and not the main thread, these overrides apply:
       - Launch the reviews with `isolation: "shared"` so they read your worktree.
       - In the brief's ground rules, allow direct source and diff inspection and only targeted queued checks to verify suspected bugs. Include the run ID and flag any missing visual verification. No full suites.
       - Follow T3 completion instructions. Resume on completion and finish all required reviews before reporting success.
       - **Hard cap of three shared rounds** across ordinary, structural and repair reviews of the same work. Carry prior counts through handoffs. Never generate non-P1 tickets from later rounds.
       - **Quota fallback:** if a reviewer fails due to quota/rate limits, never invent a post-merge owed review—for `standard`, retry once with the backup reviewer if one was provided; for `high-risk`, finish with the remaining reviewer(s) and flag the quota-skipped reviewer in your report.
       - Don't run the grilling session and don't ask the user anything. Finish and commit ordinary **Fix** items first (re-running targeted checks through `queue.mjs`). Send every S finding, disputed or accepted, to the orchestrator for independent triage. Keep unrelated structural debt as **Report only**. Classify immaterial noise as **Leave** (never ticketed), already-tracked items as **Decline**, real non-blocking out-of-scope discoveries as **Follow-up** (never create tracker issues yourself), and only genuine in-scope direction choices (or blocking P1s) as **Steer** with your recommended direction.
       - Stage the findings files with the fix commit, so the worktree ends clean.
  5. **Report back** in place of outside-review's step 6. Include:
     - the worktree path, branch name and commit SHAs;
     - search results, new shared interfaces and consumers, trigger assessment, structural findings, tests of the default path, remaining blockers and review rounds used;
     - the actual review tier, any escalation reason and any quota-skipped reviewer;
     - targeted commands, lanes, browsers, tested revisions, results and counts, changes since each check, deferred batch requirements and any missing checks. For visual work include inspection evidence or the explicit gap. State any early verification trigger, including shared changes and blocking dependencies.
     - one line per finding: `<reviewer>:<ID> — <Structural fix|Report only|Fix|Leave|Decline|Follow-up|Steer> — <brief note or reason>`;
     - the finding count per reviewer (or `no ordinary outside review` for confirmed Tier 0);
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

As each **code builder** completes, prefix each batch command below with `node "<batch.mjs>" <run>`. For example, run `node "<batch.mjs>" <run> add "42" --review "<ticket-report>" --shared` after merging a significant shared change. The helper records progress. You run checks and manage Git, tickets and builders.

1. **Check before merging.** Handle early handoffs by updating ownership and steering affected builders. Read the full report and confirm the targeted checks and review evidence against the actual diff. Escalate any incorrect Tier 0 exemption before merging. Resolve blocking steers under point 3 before integrating the affected ticket. Retain its builder thread, branch, worktree and check plan until released.
   - **Independently triage** every actual diff using the resolved `STRUCTURE.md`. Follow [STRUCTURAL-REVIEW.md](STRUCTURAL-REVIEW.md) to launch and adjudicate a pre-merge specialist on any trigger. Resolve structural harm before merge, even on a green build. Record new shared patterns for subsequent builders.
2. **Group ready work.** Identify independent tickets that are fully reviewed and ready now. Where safe, merge ordinary ready tickets first and the ticket that triggers verification last. Never wait for an unfinished review to fill a batch. Stop at the first verification trigger, even with more tickets ready.
   - Merge each ticket by fast-forward or merge commit, resolving overlaps. Immediately record its own integration HEAD with `add "<ticket>" --review "<ticket-report>"` for significant work or `add "<ticket>" --routine "<reason>"` for a documented no-trigger decision. Supply all applicable flags:
   - `--shared` for significant cross-cutting effects such as a schema, authentication, public contract or foundational component change affecting several callers. Routine styling alone does not qualify. Structural review triggers remain independent.
   - `--unblocks` only when a **named, in-scope dependent** could start immediately after verification of the pending set. Confirm all other dependencies and human gates are clear, dispatch is enabled and a builder slot is available. Record the dependent ID.
   - `--visual` only for a confirmed visual-only exemption with rendered and token evidence and no ordinary outside review.
   - Run affected targeted checks immediately on the integrated code. On failure, pin with `check` and use the recovery procedure below. Keep the ticket open as **Merged · awaiting verification**. Free its builder slot for independent work.
3. **Mid-run discoveries, P1 admissions, and steers.** Process everything the builder reported without breaking the scope freeze:
   - **`Structural fix` and `Report only`** follow the structural rules above, never the ticket admission or follow-up buckets.
   - **`Leave` and `Decline`:** closed—never file a ticket.
   - **`Follow-up` (Bucket 2, zero mid-run pause):** for each real non-blocking out-of-scope discovery, search open tracker issues first and comment on an existing issue if it's the same root cause. Otherwise file **one issue per root cause** labelled `follow-up` and linked to the surfacing ticket—never add it to the active mid-run frontier. Once a run has filed ~20 `follow-up` issues, append any extras as checklist lines on a single `"Follow-ups from <run>"` digest issue. If a discovery cites a violated spec line, acceptance criterion, or invariant inside this feature (and this is a first-pass run), also note it on the **finish-pass candidate queue** to be evaluated once after the last pinned ticket is verified.
   - **P1 / missing-glue admissions (Bucket 3a, immediate):** if a builder reports a genuine P1 (blocks an in-scope ticket, normal-use crash, data loss/corruption, security/auth hole) or missing end-to-end glue (use `buildTicketsAdvisor` if borderline, defaulting to Park without concrete evidence), check the **P1 cap** (`p1Admitted < min(8, max(2, ceil(0.15 * pinnedCount)))`). Under the cap, file/pin the ticket (or promote an existing issue, counting it against the cap) and admit it to the active frontier autonomously. Once the cap is reached, hold any further P1 admissions and add them to the user question queue while independent pinned tickets keep running.
   - **In-scope questions, `Steer` findings, and Tier 2 quota flags:** classify each against the agreed spec:
     - **Stays within the agreed spec** (small ambiguities, sensible defaults, internal edge cases, naming or wiring details, minor reviewer disagreements where every option still honours the spec): batch all in-spec questions from the current completion into one read-only **advisor** `delegate_task` on `buildTicketsAdvisor` (`role: "general"`, `isolation: "shared"`, `title`: `Advisor: <ticket>`). Point it at the spec, ticket, ADRs, the finding/question, and the options, and ask for a decisive answer with a one-line rationale. Apply its answer on the integration branch (directly if trivial, or through a focused builder), post a one-line status note of the call it made, and record it for step 6. Do not interrupt the user for these.
     - **Drifts significantly from the agreed spec** (changing user-facing behaviour or contracts, cutting or adding real scope, overturning a recorded decision, breaking schemas/APIs/security boundaries, costly/irreversible trade-offs, or a Tier 2 ticket where a reviewer hit quota): put these to the user in one short grilling pass, batching any that finish together.
       - Call the Skill tool twice, first for the recorded `grilling` name, then for `domain-modeling`.
       - Each question names the finding, why it drifts from the spec (or hit a cap/quota), and your recommended direction.
       - **Keep advancing unrelated work** while waiting for the user (including overnight): hold only tickets that depend on the pending decision, and keep dispatching independent unblocked tickets up to `maxBuilders`.
       - Once the user decides, apply the decisions on the integration branch (directly if trivial, or through a focused builder) before unlocking dependent tickets.
4. **Verify and advance.** The helper returns `next: verify` at **five merged code tickets** or immediately for `--shared` or `--unblocks`. Verify before the next merge. For smaller pending batches use `check` to trigger verification when the same immediate-dispatch test becomes true, before a required handoff or push, when no independent work is running or ready, and at the end of each pass. Record batch size and the reason for any early check in the verification notes. Never wait for a fifth ticket that cannot start.
   - Recompute the frontier after each completion, design approval or decision. Dispatch independent pinned work and admitted tickets up to `maxBuilders` while checks or repairs run. Branch new independent work from the latest verified base (or the initial base) while a batch is pending so unverified changes do not leak into its worktree. Hold further merges while verifying or repairing. Never dispatch follow-ups, dependents of pending or held tickets, or work behind an unconfirmed manual gate.
   - Finish any due verification or dispatch before yielding to running builders.
   - **Overnight / idle consolidation:** if no unblocked pinned tickets remain and one or more user questions (spec-drift steers, P1-cap holds, or Tier 2 quota holds) are still unanswered, post **one clean consolidated summary** of every pending question and wait for the user.
5. **Automatic finish pass (first-pass runs only, once all pinned tickets are verified and clear of holds).** Before running step 6, if the finish-pass queue has any recorded items:
   - First drop anything already fixed by a later pinned ticket, deliberately deferred by the spec, or failing any of the 5 finish-gap tests.
   - Run one batched read-only `buildTicketsAdvisor` pass over the remaining items with the 5 tests, instructing it to **default to Park** unless it can produce the exact one-line evidence (violated spec/ticket/invariant + scenario).
   - Separate any qualifying items that are **Tier 2 / high-risk** or **need a product decision** (two reasonable behaviours) into step 6's **Held for your call** table—never auto-build them and never pause mid-run.
   - Rank the remaining Tier 0/1 qualifying finish gaps best-first up to `min(8, ceil(pinnedCount / 5))` (any qualifying overflow also goes to **Held for your call**). Build and merge those finish-pass tickets using the normal builder workflow and 3-tier ladder (enforcing the 1-generation cap: they may not trigger another finish pass or admit further non-P1 tickets).

#### Batch verification and recovery

1. **Pin and verify.** Use the returned `checkSha`. If the tip changed, run `check` to pin it again. On this clean integration commit, run the full project typecheck, repository-wide guards and the union of all suites required by these tickets, one queued stage per call. Pass `--priority` for those heavy stages. Include required whole suites even for a visual change. Reserve unrelated suites and production builds for step 6 unless required earlier. Record commands, outcomes and SHA. Never close on a partial, failed or stale result.
   - **In parallel** check cumulative changes since `startSha` (including test suites), and run the [batch structural review](STRUCTURAL-REVIEW.md) or confirm safe single-ticket reuse. Re-pin and refresh evidence for any changed integration result.
2. **If a check fails**, keep the whole batch pending. Reproduce the failing check and compare against the previous verified `base` (or initial base). Test only that check at the recorded ticket boundaries in a disposable checkout to locate the first bad merge or interaction. Leave active worktrees untouched and remove the diagnostic checkout afterwards. Distinguish existing failures, flaky tests and infrastructure faults from regressions. Investigate those separately and require a valid pass or explicitly report a blocker.
   - **For any overlapping check**, record suspected contention only with evidence such as a port collision or resource exhaustion. The orchestrator may repeat a safe test once alone as a diagnostic. Keep the original failure visible and investigate even on a pass. Never replay a command with side effects. On confirmed contention remove isolation approval for the affected check across all workers for this run and schedule it exclusively. A diagnostic pass alone cannot clear verification.
3. **Repair a regression.** Run `fail "<ticket>"` for the responsible pending ticket. When `next` is `repair`, return the reproducer, failing SHA and evidence to the original builder using `t3_thread_send` on its finished thread. Record the returned task ID. The builder fast-forwards its clean branch to the failed integration tip and uses that SHA as the review base. Fix, run targeted checks, commit and review the repair under step 4a, respecting the existing review cap. Recheck any affected visual evidence. Keep within `maxBuilders`. Merge the fix into the same batch without another `add`. Run `check`, retest the failure and verify the revised batch. After **three automatic repair attempts** a further failure returns `escalate`. The orchestrator investigates, using a focused replacement builder if necessary, including if the original is unavailable. Avoid retry loops and ask the user only about genuine blockers or product decisions.
4. **After technical success** run `pass <checked-sha> "<batch-report>"` on the exact SHA tested, or `pass <checked-sha> --reuse` for confirmed reuse. Close only the returned `lastVerified` IDs in the tracker or local ticket files, citing both checks and review evidence. Release dependents only when all their other gates have cleared. Confirm each builder's commits landed, then remove its clean worktree and merged temporary branch (`git worktree remove <path>`, `git branch -d <branch>`). Verify with `git worktree list` and report cleanup failures. Preserve any uncommitted work.
5. **Structural holds.** Retain the worktrees for `held` IDs. Let unrelated work integrate. Follow [the repair procedure](STRUCTURAL-REVIEW.md) with the original builders and a fresh specialist. After merging those fixes, run `repair <held-id> …` and verify the new boundary. Never use technical `fail` for a structural finding.

### 6. Final verification and summary

Once all pinned, admitted and finish-pass code tickets are verified (`status` shows both `pending` and `held` empty for a code run), every design is approved with its feedback resolved and every steer decision is resolved:

1. For runs containing code, verify the final integration HEAD with the repo's **complete** check suite (typecheck, guards, lint, all tests and build). Queue each stage separately. Reuse only successful identical checks just run on that exact commit under the same conditions. Fix failures and reverify the resulting HEAD before declaring success.
2. Confirm no builder worktrees are left over (`git worktree list`).
3. Report to the user, leading with the integration branch name, its `HEAD` SHA, the final check counts, and any unresolved release hold, followed by:
   - for **all code runs**, a compact **Structural health** table with `Affected tickets | Problem caught | Fix or shared implementation | Remaining concern`. Include report-only debt here. Give actual specialist launches, rounds, reuse and quota fallbacks. Reconcile with `status.reviews` (accepted reports only). Flag partial history. If blocked, show unresolved holds in the interim report too.
   - for **10 or more code tickets**, a short efficiency summary. Combine `status` totals (verified code tickets, verification batches, visual-only exemptions, batches automatically repaired) with `node "<queue.mjs>" stats --run <run>` and verification notes. Include batch sizes and reasons for early checks, total jobs, median and longest waits by heavy builder and integration group, heavy jobs that overlapped, suspected contention with evidence, and light jobs over 90 seconds. Investigate slow light jobs before changing their lane. A failure during overlap alone does not prove contention. Use human-readable durations. Mark missing measurements or legacy jobs without categories as partial. Never substitute global history or invent savings.
   - one line per code ticket with its name, actual tier, escalations, skipped reviewers, any visual verification gaps, the builder thread `link` verbatim, merged commits and outside review counts by reviewer and outcome.
   - one line per advisor decision (if any);
   - one line per design ticket: the ticket name, the worker thread `link`, the Paper page, and the approved artboards;
   - up to **four clean Markdown tables** for all mid-run discoveries (omit any empty table, and list each root cause once):
     1. **Added & built automatically** *(Bucket 3 P1/glue and finish-pass tickets already merged, FYI)*: `Ticket | What it fixed | Evidence (requirement or failure)`
     2. **Held for your call** *(qualifying finish gaps that were Tier 2, needed a product decision, or exceeded the finish-pass cap)*: `Ticket | What's wrong | Why held | Recommendation`
     3. **Nice to have later** *(optional user-facing polish parked in `follow-up`)*: `Ticket | What it adds | Effort (S/M/L)`
     4. **Follow-up backlog** *(internal defects, post-deploy cleanup, rare edge cases parked in `follow-up`; past ~10 rows, link the digest issue)*: `Ticket | Summary | Category`
4. **Optional second pass (first-pass runs only, when Held for your call or Nice to have later is non-empty and no release hold is unresolved).** End with one short line: *"Everything in the last two tables is parked and won't auto-build. Reply with IDs from **Held for your call** or **Nice to have later** for one optional second pass, or continue to deploy/merge."* If the user replies with IDs, start a fresh frozen run on exactly those ticket IDs with the explicit **second-pass flag** active (no finish pass, and never offer a third pass).
