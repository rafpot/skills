---
name: build-tickets
description: Build planned tickets with parallel builders, independent code reviews and verification in batches of up to five. Tickets labelled paper go to Paper. Needs T3 Code.
disable-model-invocation: true
argument-hint: "[setup | tickets … | builders <n> | builder|advisor|design|orchestrate <model> <level> | reviewers <model> <level>, …]"
---

# Build tickets

Coordinate from this thread. Builders own their code and corrections. You own dependencies, decisions, integration, verification and the tracker. Keep unrelated work moving while a check or decision is pending.

## 1. Resolve the tools and people

- Accept ticket IDs or paths. `builders <n>` (1–10), `builder`, `advisor`, `design`, `orchestrate` and comma-separated `reviewers` override the corresponding settings for this run only. Each model takes its reasoning level. Ignore the retired `structural` option. Clarify ambiguous arguments once.
- Call the Skill tool with `rafpot-skills:rafpot-preferences` or `rafpot-preferences`. Resolve `buildTicketsOrchestrate`, `buildTicketsAdvisor`, `maxBuilders`, plus `build` and `review` for code and `design` for Paper. For `setup` open all build settings including `queueMode`, otherwise open the editor only for missing or invalid required settings. Only this thread asks the user. Check `orchestrator_capabilities`, resolve exact targets and honour per-run overrides. Show the prescribed orchestrator mismatch warning separately and continue.
- For code, resolve `queue.mjs` and `batch.mjs` beside this skill. Find `outside-review` in a sibling directory, project or user skills folders (`.claude/skills`, `.agents/skills`, `~/.gemini/config/skills`), or the installed plugin. Read its `SKILL.md` and resolve `BRIEF-TEMPLATE.md`, `STRUCTURE.md` and `example-findings.md`. Use absolute paths. If a dependency is missing, tell the user which package to install before dispatch.
- Resolve Matt Pocock's `tdd`, `code-review`, `grilling` and `domain-modeling` from the skill list. Prefer `mattpocock-skills:` names. Check that `code-review` is Matt’s two-agent Standards and Spec review. If missing, point to `npx skills add mattpocock/skills` or his plugin.
- Only the `paper` label (including a local `Labels:` line) selects design work. Call the Skill tool for `rafpot-skills:design-in-paper` or `design-in-paper` and do parent steps 1–3 before dispatch.

## 2. Plan once

Read the spec, decisions, project rules and tracker or local tickets. Pin the requested IDs, count and whether this is an explicit second pass. Exclude `follow-up` unless requested. Flag unsliced epics and unapproved design dependencies together up front. Ask whether to split, park or proceed. Respect explicit approvals.

Map dependencies and overlap. Assign one owner for each shared rule or interface and tell consumers who owns it. Parallel worktrees cannot see one another’s unmerged changes. Resolve overlap before anyone duplicates work. Keep this map, the check plan, budgets, decisions, open gates and builder links across handoffs.

Record exactly what each proof blocks. “Try the first journey before repeating” needs real confirmation before repetitions. A release-only provider or device check can wait for release. Keep explicit acceptance, security and merge gates in force. Prepare independent pieces and describe any missing proof.

For code, use the current feature branch or create one off `main` or `master`. In the integration checkout run `node "<batch.mjs>" start` once. Preserve the run ID through reloads and repairs. Only this orchestrator writes the record, one command at a time. Below, prefix batch commands with `node "<batch.mjs>" <run>`. On resume read `status` and reconcile Git, tracker, approvals and active builders before dispatch. See [batch commands and older runs](README.md#verification-helpers).

### Checks and capacity

Assign each check an owner and a time using project scripts, instructions and acceptance criteria. Preserve explicit per-ticket, worktree, pre-review, handback, push and release requirements at their stated boundaries. Give each builder its exact commands, lanes, check names, browser coverage and queue settings.

- **During development** the builder runs focused checks and proves the changed behaviour before review. Run a broader check early if required or if the result guides the next edit, for example to reproduce a failure or test an uncertain shared contract.
- **After review** the builder runs remaining broad checks needed for that ticket once on its finished revision. Reserve these for explicit requirements and risks that need proof before merge.
- **On the merged batch** the orchestrator runs shared regression suites once wherever project rules allow. Keep these out of individual builder assignments. Cover general handback requirements before closing tickets.

**Plan lint before dispatch.** Inspect each package’s lint scripts and configuration. Prefer a documented fast check. Otherwise, for type-aware ESLint using the default flat config, resolve `lint.mjs` beside this skill and queue `node "<lint.mjs>" plan -- <representative-files>` once per configuration from the package directory. Only use the helper for a `two-stage` result. If unsupported, uncertain or missing, keep the normal project command. Reassess changes to lint setup. See [two-stage lint](README.md#two-stage-lint).

- **Quick lint** during edits checks explicit changed files, including new ones. Give builders the exact fast command or `node "<lint.mjs>" quick -- <files>` with its absolute helper path. Use quick for small isolated work under 30 seconds, otherwise light for focused work. Keep the normal checks for other file types. Fix findings. If the helper returns 2, switch to normal lint in its proper lane.
- **Deep lint** stays mandatory. Assign the unmodified project lint command in heavy once after review fixes on the finished ticket, or once over the combined scope on the pinned batch where allowed. Preserve all required types, formatting, flags, file coverage and earlier gates. Run it early too if investigating a type-aware failure. Quick results never satisfy deep lint.

- From the assigned Git checkout run `node "<queue.mjs>" submit <lane> --run <run> --ticket <id|batch> --kind <name> -- <command>`, then `node "<queue.mjs>" wait <job-id>` there. Keep the printed ID. Use one shared queue across projects and worktrees. Never override queue directories, hardware readings or limits. Group related paths, one stage per reservation. No hidden parallel jobs or floods of shards. Normal Git work, searches and edits run directly.
- Give distinct commands and scopes separate stable `--kind` names so their timings stay independent. Use `lint-plan`, `lint-fast-focused` and `lint-fast-feature` for the new helper. Keep existing names for unchanged commands. Never include paths, ticket IDs or secrets, or rename a slow check to reset its history.
- **Quick** is for small, isolated checks expected to take under 30 seconds, such as changed-file lint or a fast guard. **Light** covers focused unit tests, scoped type checks and routine isolated installs after checking lifecycle scripts. A browser spec qualifies as light only with one worker, one engine, cheap setup and private resources. The queue can move slow checks out of quick or into heavy. Investigate light checks over 90 seconds.
- **Heavy** includes project-wide type checks, full suites, broad groups of tests even with a path filter, builds, expensive installs, backend startup, containers, simulators, multiple browsers or conflicting resources. Only the orchestrator uses `--priority` for heavy checks that release a pinned batch.
- Inspect ports, services, writable caches, outputs, credentials, fixtures and teardown early. Give tests disposable homes and private data. If isolation fails, diagnose the collision and assign one owner to make a safe local fix under section 5. Prove safe pairing in separate worktrees before allowing `--isolated` for either command. Recheck changed setup. Keep unknown jobs exclusive. Preserve the queue’s machine limits and mode. See [queue rules](README.md#sharing-this-computer).

## 3. Dispatch

Prioritise the tickets that unblock the most work. Fill up to `maxBuilders` active slots including design workers and repairs. Use `delegate_task` with the resolved target, `mode: "async"` and `runtimeMode: "full-access"`. Use `isolation: "worktree"` for `Ticket <id>: <title>` and `"shared"` for `Design <id>: <title>`. Give each child its brief, save its thread link and worktree, and post concise progress using the returned links verbatim. Follow the runtime's completion instructions. Finish ready dispatches and verification before yielding.

**When a builder finishes or the run resumes**, reconcile the result before counting active slots. T3’s Done badge means the turn ended. If the handoff promises later results or lacks assigned checks, check the child’s pending tasks, `node "<queue.mjs>" jobs --run <run>` by ticket and revision, then `status` for active legacy checks and wait reasons. A waiting line in an old log does not show that the job is still running.

- Follow a live task’s completion instructions. If the builder ended without a callback and has no unresolved decision, resume the same thread with `t3_thread_send` within the builder limit. Record the returned task ID. Have it reconnect with `wait` in the original checkout and investigate failures. Explicitly check for `interrupted` jobs, even if a background wait was promised. Match run, ticket, kind and revision against newer jobs. Recover a missing, stale or interrupted check only after ruling out a live or successful replacement and confirming the intended revision. Respect explicit stops. Preserve its worktree and reviews. Never duplicate a running check. If recovery stalls again, report the blocker.
- If the original builder is unavailable, use the recovery path in section 5. Count only active work against capacity. Surface unresolved blockers, keep the ticket unmerged and respect any user pause.

**Starting early.** A builder’s worktree starts at the parent commit. Record its actual base and any pending IDs it includes. Never assume it starts at the last verified commit. For independent work needing a clean baseline, have the builder select the verified base in its fresh, untouched worktree before coding.

A direct dependent may start once its prerequisite is reviewed, merged and locally green, with a stable interface and all other gates clear. Start at the integration commit containing that prerequisite and name it in the brief. Limit this to one unverified dependency level. **Sensitive work** includes access control, security, payments, data loss or migration, concurrency, public contracts and shared infrastructure or state whose failure could affect other tickets. Wait for verification before building on sensitive or uncertain changes. If early work encounters a prerequisite defect, report it to the owner. After any prerequisite repair, reconcile the affected branches forward, recheck the dependent’s changes and rerun affected tests before acceptance. Never close it ahead of its prerequisites.

## 4a. Code builder brief

Give the original builder these instructions with the ticket, spec, actual base, integration branch, relevant docs and decisions, owners, sibling changes, pending dependencies, approvals, check plan, queue and run ID. Include the resolved skill names, absolute review paths and **all** configured reviewer targets. Explicitly authorise and require the self-review subagents and outside review delegates. Builders never ask the user, edit the tracker or change settings. Report blockers to the orchestrator.

1. **Understand the domain.** Read applicable guidance, `CONTEXT.md` and relevant architecture decisions. Check nearby implementations and reuse what genuinely fits. Keep exploration proportional to the task. Avoid speculative abstractions, forced sharing and unrelated refactors. Flag new overlaps early. If a hidden requirement would surprise the next builder, leave one concise pointer beside the relevant code or in existing docs. Coordinate shared edits with the owner.
2. **Implement.** Call the Skill tool with Matt's resolved `tdd` name. Take agreed test boundaries from the supplied ticket and spec. Return real ambiguities to the orchestrator. Work test-first, typecheck where scoped and lint changed files using the assigned development check. Inspect the actual diff for shared registries, interfaces and helpers. Find their consumers and tests that enumerate or enforce them, even outside the feature folder. Run affected tests and fast guards. Justify every exception. Never weaken a test or bypass a safeguard.
3. **Verify the experience.** Exercise changed defaults without navigation shortcuts. For visual changes inspect rendered results at relevant sizes, themes and interaction states. Check accessibility and token meaning. Iterate in Chromium where appropriate. Preserve evidence and disclose gaps. Collect focused results before committing or starting reviews in this checkout.
4. **Self-review.** Commit by path. Call the Skill tool with Matt's `code-review` against the fixed ticket base. Give both parallel agents the brief's spec and project standards directly, using these in place of interactive tracker setup. Resolve valid findings, retest affected paths and commit corrections.
5. **Outside review.** Follow the resolved `outside-review/SKILL.md` in builder mode on the whole corrected ticket. Launch every configured reviewer independently in parallel. Supply queue instructions to all reviewers. The same builder combines findings, fixes valid in-scope issues, tests and commits corrections. No automatic review loop. Ask for a focused second opinion only on a specific unresolved risk.
6. **Verify the finished ticket.** Commit review reports and corrections first. Resolve any actual conflict or prerequisite repair. Once focused checks pass, run the remaining assigned ticket checks once on that revision, including ticket-level deep lint and every required browser. Report quick and deep results separately. Name any deep lint assigned to the orchestrator as pending.
7. **Hand back** the branch and worktree, base, reviewed and final SHAs, findings and outcomes, checks with tested revisions, visual evidence, shared changes, deferred checks and blockers. Include any quota loss and follow-ups with evidence. Recheck after fixes when affected or unsure. Avoid repeating a suite solely because review ended.

**At every stage**, keep the checkout stable and stay in the turn until each submitted job returns through `wait <id>` there. A background wait cannot guarantee another turn. If interrupted, leave job IDs, revision and outstanding checks. On return inspect `jobs --run <run>` and reconnect before resubmitting. Submitting on a new commit retires older waiting checks for that run, ticket and checkout as `stale`. Account for every required check on the intended revision, even when its replacement has a different name. Never count stale results or retry failures automatically. Cancel manually only after an explicit stop.

## 4b. Design brief

Use the `design-in-paper` worker role. Give the ticket, spec, decisions, Paper link, page name (`<id> · <title>`), approved artboards to duplicate, ordered screens, section headings, scenarios and alternatives. Use one frame per design or two to four per comparison. For revisions supply the earlier deck, PNGs, choices, flags and all feedback. Keep stable IDs, previous images and notes and the whole flow.

The worker returns `{ pageName, pageUrl, deckPath, artboards }`, resolutions and blockers. No code, commits or code review. Only the parent talks to the user and runs review. Follow the design parent steps 5–6 and call the Skill tool for `rafpot-skills:pick-design` or `pick-design`. Name the page to open.

Read the outcome and resolve every submitted note, question, pin and comment, including legacy feedback on approved work, regardless of checkbox. Preserve settled choices. Draw requested interactions. Always show new choices and unseen flows. Only straightforward verified edits with `approved` or `approve-with-changes` may skip another review. `revise` requires a revised review. `feedback` keeps approval open. Resume the worker on blockers. Close and unblock only after approval and resolution, recording the Paper page and final artboards. Design feedback alone never authorises production changes.

## 5. Integrate, verify and recover

### Merge ready work

Inspect the ticket diff, check results and review outcomes. Read `git diff <reviewed-sha>..<final-sha>` for corrections made after review. Resolve blockers before merge. Check interacting siblings for incompatible contracts, drift or duplicate ownership. Give one builder any necessary reconciliation.

When `status.next` is `collect`, merge ready tickets one by one and immediately run `add "<ticket>"` after each. Run affected integration checks. Keep tickets **Merged · awaiting verification**. Free their builder slots and retain their thread links, tested commits and clean worktrees through final verification. Keep dispatching eligible work.

**When to verify**

- At five merges the helper pins automatically. Never merge a sixth first.
- If an otherwise ready ticket is waiting solely on a sensitive prerequisite, collect already-ready independent merges first within the limit. Use `add "<ticket>" --shared` on the blocking merge or `check sensitive` if already merged. Simply touching shared code or enabling safe early work is insufficient.
- For a partial batch, use `check idle` when no builder is still working and no eligible work can start. A momentary gap between completions is normal. Flush any remainder at pass end or before a required handoff, push or human checkpoint. Pin immediately on an integrated check failure.

While pinned or under repair, hold further merges. Work elsewhere can continue. On the clean `checkSha` run full typecheck, repository guards, assigned deep lint and the union of required suites once. Include committed conflict resolutions and all mandatory tests. Skip unrelated broad suites until final verification unless required earlier. Record exact commands, results and SHA. Confirm deep lint covers all two-stage work before `pass <checked-sha>`. Close only the returned `lastVerified` IDs whose prerequisites, checks, decisions and acceptance gates are satisfied. Check prerequisite IDs first. A technical pass never waives missing approvals. Retain open tickets and their evidence until cleared.

### A failure needs an owner

1. Keep the gate red. Reproduce the specific failure, allowing one safe focused retry for suspected interference. Compare the failing case on the pinned revision, previous verified `base` and run `startSha` in clean isolation. Inspect commit history if the case is new, inconsistent or missing at baseline. Use individual merge boundaries to locate interactions. A failure on the previous batch alone cannot prove it predates the run. A passing isolated retry alone cannot clear a required suite failure. Establish the cause, fix the fault or test conditions and reverify the required scope. Never rerun a whole suite looking for a lucky pass.
2. For a defect introduced or worsened in this run, use `fail "<responsible-id>"` even if that ticket is already verified. Give the original builder the failure, reproduction and failed commit via `t3_thread_send` on its thread. One owner fixes it forward with regression coverage. For a genuinely combined fault use `fail --integration` with one assigned owner. Track repairs against existing work without a new ticket or scope charge.
3. Automatically correct small, obvious pre-existing blockers (`fail --baseline`) and local test isolation issues. Limit these to safe test, fixture and development setup changes. Assign one owner, keep them separate and require evidence that assertions, coverage, product behaviour and production settings are intact. For issues discovered before a batch, handle the fix in the affected ticket. Escalate broader changes and decisions. Never touch real services or credentials. For transient infrastructure faults restore safe conditions and verify again with evidence. Reserve `fail` for faults requiring a commit.
4. Resume in the original clean checkout and fast-forward to the failed integration commit. If it was cleaned up, restore a clean checkout for that thread through the host where supported. If unavailable, give a replacement builder the original brief, decisions, evidence and history. Respect the builder limit. Avoid resets, duplicate fixes and history rewrites. Run targeted checks, inspect the correction and recheck affected visuals. Use focused reviewer input only for a concrete uncertainty.
5. Merge the repair into the same verification without another `add`. Run `check` to pin the corrected commit, retest the failure and verify the revised batch. If `next` is `escalate` after three unsuccessful technical repairs, stop automatic retries and investigate the cause. This limit applies only to failing checks. Reconcile consumers before continuing. Never accept partial, stale or failed checks.

### Decisions and scope

- Send small in-spec uncertainties together to a read-only `delegate_task` targeting `buildTicketsAdvisor` in shared isolation. Give sources, options and the issue. Apply its ruling via the owner and report it briefly. For changes to intent, risk, contracts, irreversible decisions or missing approvals, ask the user with a recommendation by calling the Skill tool with the resolved `grilling` and `domain-modeling` names. Only affected work waits. Consolidate unanswered questions when idle.
- Builders report discoveries. Only the orchestrator updates the tracker. Drop immaterial findings and declined suggestions. For real non-blocking discoveries, deduplicate by root cause, link the source ticket and file or update one `follow-up` per cause. After about 20, use one digest for overflow. Never auto-dispatch the backlog.
- Admit new urgent blockers, normal-use crashes, data loss, security defects or essential missing connections immediately up to `min(8, max(2, ceil(0.15 * pinnedCount)))`. Record admissions. Hold excess for the user while independent work continues. No recursive additions from admitted or finish work except actual crash, data loss or security issues within that cap.
- **One automatic finish pass** after pinned and urgent work clears. For possible gaps surfaced by the original tickets, have the advisor check them together. Require an actual defect in a changed flow, a cited requirement or invariant and normal-use reproduction, one obvious small safe fix and no prior resolution or deliberate deferral. Park unsupported items. Hold sensitive changes and product choices for the user. Build the best qualifying fixes up to `min(8, ceil(pinnedCount / 5))` using the same workflow. Keep overflow for the user.

## 6. Finish

Flush outstanding work. Require empty `pending`, `repairs` and `held`, resolved decisions, design approvals and satisfied acceptance checks. On final integration HEAD verify typecheck, guards, lint, all test suites and build. Reuse only identical successful checks just run on that exact commit under the same conditions. If a final check fails, follow section 5 even after all tickets passed. Rerun final verification on the corrected HEAD.

Confirm every builder's work landed. Remove only clean, merged temporary worktrees and branches belonging to this run. Preserve user changes and report cleanup problems. Check `git worktree list`.

Lead with the branch, final SHA, checks and any release-only conditions still outstanding. Include concise ticket results with worker links, commits or Paper artboards, review outcomes, skipped reviewers, visual gaps and advisor decisions. For 10+ code tickets, include batch sizes and early reasons, repairs and `queue.mjs stats --run <run>` waits, quick starts within a minute, overlap, extra light admissions (`extraLight`), slow light checks and suspected contention. Mark partial history. Never add overlapping waits as savings.

Group discoveries once each in up to four tables, omitting empty ones. **Added & built automatically** includes evidence, **Held for your call** gives the reason and recommendation, **Nice to have later** shows benefit and effort, and **Follow-up backlog** groups internal work with a digest link if long.

If release gates are clear and the first pass has held or optional work, offer one optional second pass by explicit IDs. Freeze those IDs as a new run. Skip the finish pass and never offer a third pass.
