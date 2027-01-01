---
name: review-codebase
description: Review a whole app, codebase or large implementation by area after a long build, even without tickets or a clean diff. Show an interactive plan, run independent review panels, then verify, fix and retest confirmed defects. Supports review only. Use for broad implementation reviews in T3 Code, not a single ticket, PR or general research question.
---

# Review codebase

This thread coordinates. Each area gets one lead and the same set of independent reviewers. Only the coordinator can change the project. The user can steer while reviews are running.

Use `/review-codebase` for a full review or `/review-codebase review only <scope>` for findings without edits. Use `/review-codebase setup` to change the team.

## 1. Establish the scope and team

- A direct `/review-codebase` runs through fixes and retests. **Review only** (including a request for findings only, no edits or a read-only audit) leaves the project untouched. Keep reports outside the project in both modes. Honour a narrower instruction throughout, including after a handoff.
- Read project guidance, the original request, relevant design or product decisions, and enough of the implementation to understand what it should do. Identify the actual code under review, the environment, comparable implementations and explicit exclusions. A reference can explain a contract without becoming a review or edit target. Ask only if a material ambiguity prevents safe progress.
- Call the Skill tool for `rafpot-skills:rafpot-preferences` (short name `rafpot-preferences`). `setup` opens only `reviewCodebaseLead reviewCodebaseReviewers` and ends after setup. Otherwise use Lookup for these keys. Apply explicit `lead` and `reviewers` overrides for just this run. Defaults are Astra 6.3 Extra High for each lead, then Opus 5.6 High and Neon High as independent reviewers.
- Resolve all targets with `orchestrator_capabilities` as Preferences describes. Check T3 supports nested `delegate_task` and the chosen models and reasoning. Name any unavailable target or missing skill. Never count an unavailable reviewer or silently substitute a model.

## 2. Map the implementation before dispatch

Run [plan.mjs](plan.mjs) beside this file from the project root. Use a private temporary file outside the project for the input. See [PLAN.md](PLAN.md) for the format and commands.

1. Inventory the whole agreed scope, including local changes, tests, build settings and shared helpers. Split by user journeys and technical responsibilities that emerge from the code. Keep areas small enough to read completely. Give shared systems one owner and tell the other panels which boundaries to trace. A file has one primary area and may be read from others as context.
2. Write one plain-language brief per area describing what to verify. Give exclusions reasons. Inspect the inventory for ignored source, submodules and links. Reconcile it with the project layout. Never quietly trim scope to make it fit.
3. Run `prepare`. Correct gaps or overlaps. Inspect `plan.json` to confirm the actual assignments, reviewer order and mode. Record shared requirements, reference paths, prohibited changes, and the checks to run in `context.md` in the returned folder. Keep secrets out of all artifacts.
4. Show the generated `map.html` inline using `html_preview` followed by `html_render` with the returned height. If inline display is unavailable, link the self-contained file and give a short area list. State the mode, scope, exclusions, assigned file count, models and total planned leads and reviews. The map describes a plan, not completed work. **Start immediately** unless the user requested a pause.

## 3. Review in parallel

Call the Skill tool for `rafpot-skills:research-panel` (or `research-panel`) in **review-codebase mode**. Reuse its dispatch, independent reports, retry and reconciliation steps for each area. Pass the resolved targets, the absolute path to [AREA.md](AREA.md), the project root, `context.md`, and each area's name, brief and prepared numbered directory. Each lead must be allowed to start its own reviewers. Use `review-1`, `review-2`, … as labels in configured order.

Start a few independent areas at a time within available capacity. Refill as panels return. Record area IDs, task IDs and outcomes in the run folder to resume without duplicate launches. Keep the same file assignments and review mode across compaction. No source edits during this pass. Follow each task's continuation instructions. Do not mistake a progress message for a finished report.

## 4. Verify and act

- Read each area summary and the underlying evidence. Check the joins between areas yourself, especially shared contracts, transitions, failure paths and duplicated implementations. Merge repeated findings by root cause. Trace each actionable claim to current source and expected behaviour. A lone valid finding counts even if everyone else missed it.
- Run `coverage` before edits. Resolve missed files or missing reports with the affected panel where possible. Recheck changed and newly added code against the current revision. Keep original results separate from later rechecks. Report any remaining gaps, failed models or stale evidence explicitly. A plan or a count alone cannot prove anyone read a file.
- **Review only ends with the report.** Do not edit project files, install dependencies, run commands with side effects, commit or open tickets.
- **Fix mode.** Reproduce or otherwise verify defects, prioritising data loss, broken workflows and regressions. Fix confirmed in-scope issues at their cause using existing conventions. Preserve unrelated work and user decisions. Leave speculative cleanups and new product behaviour for the user. Ask about genuine product choices without stalling unrelated fixes. No pushes, deployment, production changes or ticket creation unless requested.
- **Fix mode only.** Add or update relevant regression tests, run focused checks and the project's required checks. Recheck the final code against the reported problem. Get a fresh read-only check of consequential or disputed fixes from the affected lead. Keep rechecks separate from the initial coverage record. If a check fails or cannot run, say so and leave the fix unverified.

## 5. Report

Write `report.md` in the run folder. Lead with the highest-impact results. Distinguish fixed and tested, unverified, still open, and decisions needed. For each material issue give its effect, evidence (`path:line`), action and result. Include actual coverage, exclusions, disagreements, checks and links to the area reports. Give the user a short summary with the map and report links. On an incomplete run, state exactly what remains.
