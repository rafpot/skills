---
name: rafpot-reload
description: Reload saved rafpot-preferences and/or updated rafpot skill instructions in a running thread and adjust active work accordingly. Use when the user says they changed their preferences, models, or limits, or updated rafpot skills, and wants the current thread to pick up the changes.
argument-hint: "[<skill name> …]"
---

Reload the user's saved `rafpot-preferences` and/or updated `rafpot/skills` instructions and apply them to whatever work is running in this thread (`navigator`, `build-tickets`, `outside-review`, `review-codebase`, `research-panel`, `design-in-paper`, or a plain thread), including active peer threads and subagents, without losing work.

1. **Identify what to reload.**
   - Check whether the user changed preferences, updated rafpot skills, or both (when unsure, reload both).
   - List every rafpot skill active in this thread from conversation history (for example: `build-tickets` plus `outside-review` and `rafpot-preferences`; `navigator` plus `research-panel`, `design-in-paper`, and `rafpot-preferences`), plus any skill named in the arguments. In a plain chat with no active rafpot skill, reload preferences only.

2. **Re-read updated skill files from disk (when skills were updated or named).**
   - Resolve the **newest installed copy** of each active skill so plugin updates read the new version folder rather than an older cached path:
     - **Claude Code plugin:** read `~/.claude/plugins/installed_plugins.json` for `rafpot-skills@rafpot`'s current `installPath` (`<installPath>/skills/<skill>/`).
     - **Codex plugin:** check `codex plugin list --json` or the highest semver folder under `~/.codex/plugins/cache/*/rafpot-skills/*/skills/<skill>/`.
     - **skills.sh / local clone:** check `.claude/skills/<skill>/`, `.agents/skills/<skill>/`, `~/.claude/skills/<skill>/`, `~/.agents/skills/<skill>/`, and `~/.gemini/config/skills/<skill>/`.
     - If multiple routes exist, prefer the one matching the current harness (or the highest version in its sibling `.claude-plugin/plugin.json`).
   - Re-read each active skill's `SKILL.md` in full, and record the **absolute** paths of any helper scripts beside it (such as `queue.mjs` and `batch.mjs` in `build-tickets` or `prefs.mjs` in `rafpot-preferences`).
   - Adopt the updated rules and script paths for all upcoming steps and dispatches in this thread.
   - For a live `build-tickets` run, keep its ID. Read `node "<batch.mjs>" <run> status` in the integration checkout and reconcile Git, tracker, owners, builder links, worktrees, pending dependencies, approved scope, decisions, manual gates and assigned checks. Preserve the start and verified revisions, pinned SHA, repairs, prior reviews and open holds. Follow the updated helper README for legacy holds. Never clear them or reopen completed work merely because the rules changed. Honour completed reviews and in-flight assignments. Reconcile unfinished handoffs using the updated dispatch instructions once settings are ready. Keep job IDs and inspect `node "<queue.mjs>" jobs --run <run>` and `status` before replacing any check. Reconnect using `wait <id>` from its original checkout. Existing queue processes keep their loaded code. New commands use the updated helper. Apply the single review pass to new work. Ignore the retired reviewer setting. Keep unmarked jobs exclusive and recheck isolation before allowing overlap. For older runs with `historyPartial`, inspect the earlier range when known and disclose gaps. If there is no run ID, verify outstanding merges before starting at the current tip. Mark prior statistics partial.

   - Refresh the build's check table for upcoming work. Reconcile copied examples with the actual commands, lanes, stable names, isolation evidence and prerequisites. Preserve `batchLint` from `status`. Where shared lint is allowed, keep it at batch verification only and verify it manually if the older record lacks enforcement. Collect checks before changing a checkout and use `quiet` there before reuse.

3. **Re-read saved preferences.**
   - For `review-codebase` use `reviewCodebaseLead` and `reviewCodebaseReviewers`. Keep the original scope, mode, reports and file assignments. Let already assigned panels finish with their original lineup. If the lineup changes, use a separate plan for the remaining areas and reconcile coverage across both plans.
   - Use the newest `prefs.mjs get` for the keys required by the active work, including any newly introduced keys. Call the Skill tool for `rafpot-skills:rafpot-preferences` (or `rafpot-preferences`) for **Lookup** if its path isn't known. In a plain chat with no active work, use `prefs.mjs show` and stay read-only.
   - Only if required settings are missing or invalid, use that skill's browser editor for those keys together. Only the thread talking to the user may open it. Background agents report blockers to their parent. Wait for Save or Done and re-read the settings before switching models or limits. On cancellation or expiry, leave the current run and workers unchanged.

4. **Resolve targets.** Call `orchestrator_capabilities` and turn every reloaded model relevant to this thread into both target shapes (`delegate_task` `target` and `t3_thread_launch` / `t3_thread_configure` `modelSelection`) as `rafpot-preferences` describes. If any chosen model or level is unavailable, stop and name it rather than substituting another.

5. **Adjust this thread and every active peer or subagent.** Replace previously loaded preferences, per-run overrides, and stale skill rules for this thread with the reloaded ones:
   - Leave in-flight `review-codebase` leads and reviewers on their assigned targets as described in step 3. Apply the rules below to other active workers.
   - **This thread's own model** (`buildTicketsOrchestrate` in `build-tickets`, `navigatorOrchestrate` in `navigator`): if it changed and `t3_thread_configure` is available, call `t3_thread_configure({ modelSelection })` (omitting `threadId`) so this thread switches cleanly on its next turn. Otherwise note the mismatch in one line.
   - **Active peer threads and subagents whose own model or level changed** (requires T3 Code's `t3_thread_configure` and `t3_thread_send`):
     - **Idle / waiting thread** (for example, a peer session waiting for the user): call `t3_thread_configure({ threadId, modelSelection })` directly so its next turn uses the new model without waking it up.
     - **Running thread or subagent:**
       1. Send `t3_thread_send({ threadId, mode: "steer", message: "Pause your work at the next safe point with no data loss (commit any WIP in your worktree or finish your current atomic step) and end your turn so your model can be updated." })`.
       2. End this turn and wait for the thread's turn to finish (never poll).
       3. Once it pauses cleanly, call `t3_thread_configure({ threadId, modelSelection })`.
       4. Resume it with `t3_thread_send({ threadId, message: "Continue from where you paused." })` (including any updated downstream models, reloaded skill rules, or helper script paths in that message too, and recording the new `taskId` returned for a child thread).
   - **Active peer threads and subagents whose own model stayed the same, but whose downstream models or active skill rules changed** (for example, `review` for a running builder, `research` for a panel lead, `design` / `build` for a peer session, or a new mid-flight rule such as queuing targeted checks with `--run <run>` and leaving full suites to the orchestrator): send `t3_thread_send` (`mode: "steer"` if running, `mode: "auto"` if idle) with only the changed models or rules. For an idle peer session, tell it to acknowledge briefly and wait for the user rather than answering for them. Leave unrelated idle peers untouched.
   - **Future dispatches:** use the reloaded skill rules, helper script paths, models, and levels for every builder, advisor, reviewer, design worker, research panel, and navigator peer session started from now on.
   - **Local heavy checks** use the saved `queueMode` at admission, including waiting jobs. No reload, redispatch or worker interruption is needed for a mode change alone. A missing key defaults to Automatic.
   - **Concurrency limits (`maxBuilders`, `maxSessions`):** if the cap increased and unblocked work is waiting, dispatch up to the new cap now; if the cap decreased, leave active workers running and hold new dispatches until active workers drop below the new cap.
   - **Non-T3 harnesses:** where `t3_thread_configure` and `t3_thread_send` are absent, apply the reloaded skill rules and preferences to future dispatches and note that running workers stay on their current models.

6. **Confirm and continue.** Report in a few lines what changed (reloaded skills and key rule changes, preference `old -> new`, or that everything already matched), which active peer threads or subagents were updated, steered, or paused for a model switch, and any newly dispatched work. If skills were reloaded, note in one line that any *brand-new* slash command still needs a new thread to appear in `/`. Then continue the active workflow.
