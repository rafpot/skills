---
name: outside-review
description: Have independent reviewers check this chat’s work against the spec, real user behaviour and existing architecture. Resolve material findings. Needs T3 Code.
disable-model-invocation: true
argument-hint: "[setup | <model> <level>, …]"
---

# Outside review

Get independent feedback on the work this thread just built. The original builder decides how to address findings, makes the corrections and verifies them. Use the same process standalone and inside `build-tickets`.

## 1. Resolve reviewers

Use the reviewers and levels supplied in the command or builder brief for this run. Ignore the retired `structural` option. Otherwise call the Skill tool with `rafpot-skills:rafpot-preferences` or `rafpot-preferences` for `review`. Use `setup` to edit that list explicitly. Only the user-facing thread can open the editor for missing or invalid choices. Builders report blockers to the orchestrator.

Check `orchestrator_capabilities` and resolve every configured provider, model and reasoning level as described in preferences. Never silently substitute. Use each exact target once. Keep the chosen list for this review.

## 2. Prepare one brief

- Identify this work's base commit and commit only your own changes by path. Pin the exact reviewed SHA. Confirm `git diff <base>...<reviewed-sha>` is non-empty and covers the whole ticket after self-review. A builder uses the supplied base.
- Standalone, run the repo’s applicable checks, including typecheck, lint, tests and build. In a ticket run, collect pre-review checks and run `node "<queue.mjs>" quiet` in the shared checkout before writing the brief. Label quick lint explicitly and identify where deep lint is due. Report results, failures and visual evidence separately from checks planned for the finished ticket and the merged batch.
- Write and commit `docs/review/<YYYY-MM-DD>-<work>-review-brief.md` from [the template](BRIEF-TEMPLATE.md). Include the exact range, sources and relevant sibling changes. Separate user requirements from implementation choices reviewers can challenge. Point to [the architecture checklist](STRUCTURE.md) by absolute path.
- Use a distinct findings path per reviewer beside the brief, ending `-<model>-<level>-review-findings.md`. Use safe filename characters and disambiguate collisions, including earlier reports. Pin the code revision before the brief-only commit.

## 3. Run all reviewers together

Launch a fresh `delegate_task` for **each** resolved reviewer in parallel. Use the exact `target`, `role: "review"`, `mode: "async"`, `isolation: "shared"`, `runtimeMode: "full-access"` and title `<model> review: <work>`. Supply absolute paths for the worktree, brief and that reviewer’s findings file. Include these instructions and any queue details:

> Review the pinned work independently using the brief and its architecture checks. Read sources directly. Look beyond the suggested risks. Write only your own findings file. Never consult another reviewer’s report, change the code, commit, contact live services or deploy. Use focused tests only to verify suspected defects. Return the path and counts.

In a ticket run, supply the queue path, run ID and permitted focused check rows from the run brief. Give each reviewer a distinct temporary findings path outside the checkout. Have each collect its checks before returning. Once every reviewer finishes, check `quiet` and have the builder place the reports at their assigned paths together. No heavy or comprehensive runs by reviewers. Tell the caller which reviews started. Follow T3’s completion instructions and collect all results before editing.

**Require at least one completed, usable report for this revision.** If some reviewers hit an explicit quota or rate limit, use the completed reviews and disclose the omissions. If none completes, keep the work unmerged and alert the user through the orchestrator or directly when standalone. A crash, cancellation, wrong revision or missing report is a blocker to resolve, never a quota exception. Do not create an owed-review backlog.

## 4. Resolve the combined findings

Read each report including questions. Merge duplicates, retain source IDs, and judge evidence independently of severity or consensus. Use [example findings](example-findings.md) as a guide.

- **Fix** real in-scope defects, violations of agreed behaviour, data loss, access failures and concrete harm to the architecture or test coverage introduced or worsened here. Make the smallest effective correction without asking for routine approval. Preserve or strengthen tests.
- **Leave** immaterial polish and hypothetical problems. **Decline** unsupported or already resolved proposals with a reason. Do not file issues for either. Record unrelated existing architecture debt only if useful.
- **Follow-up** for a real separate defect. Give its location, root cause, scenario and any violated requirement. Flag genuine blockers immediately. In a build, send discoveries to the orchestrator for scope and repair decisions. Never create tracker issues as a builder.
- **Steer** when the sources cannot settle a product choice, conflict or change of direction. Builders send the options to the orchestrator. Standalone, ask only about unresolved decisions, using Matt's `grilling` and `domain-modeling` skills via the Skill tool when available.

The original builder commits the completed reports by path, even when no fixes are needed. Inspect and commit corrections, then retest affected paths. If a specific uncertainty warrants a focused second opinion, get it on the corrected range now. Finish that review, resolve findings, commit reports and corrections and retest affected paths before final verification. No automatic repeat reviews.

In a ticket run, return to the builder's final verification step for remaining checks. Leave shared batch verification to the orchestrator. Standalone, verify the final result here. Honour all assigned and project-required gates.

Report the reviewed and final SHAs, changes reviewers have not seen, checks and gaps, counts and skipped reviewers. Give each distinct finding one outcome with its source IDs and a short reason. Keep material unresolved issues visible and block acceptance until resolved.
