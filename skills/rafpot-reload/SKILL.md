---
name: rafpot-reload
description: Reload saved rafpot-preferences in a running thread and adjust active work accordingly. Use when the user says they changed their preferences, models, or limits and wants the current thread to pick up the new settings.
---

Reload the user's saved `rafpot-preferences` and apply them to whatever work is running in this thread (`navigator`, `build-tickets`, `outside-review`, `research-panel`, `design-in-paper`, or a plain thread), including active peer threads and subagents, without losing work.

1. **Re-read saved preferences.** Call the Skill tool for `rafpot-preferences` (preferring `rafpot-skills:rafpot-preferences` when listed) in its **Lookup** role and read every key relevant to this thread with `prefs.mjs get` (or `prefs.mjs show` if unsure which keys apply). Read-only: leave `~/.config/rafpot-skills/preferences.json` untouched.

2. **Resolve targets.** Call `orchestrator_capabilities` and turn every reloaded model relevant to this thread into both target shapes (`delegate_task` `target` and `t3_thread_launch` / `t3_thread_configure` `modelSelection`) as `rafpot-preferences` describes. If any chosen model or level is unavailable, stop and name it rather than substituting another.

3. **Adjust this thread and every active peer or subagent.** Replace both previously loaded preferences and any per-run overrides for this thread with the reloaded values:
   - **This thread's own model** (`buildTicketsOrchestrate` in `build-tickets`, `navigatorOrchestrate` in `navigator`): if it changed and `t3_thread_configure` is available, call `t3_thread_configure({ modelSelection })` (omitting `threadId`) so this thread switches cleanly on its next turn. Otherwise note the mismatch in one line.
   - **Active peer threads and subagents whose own model or level changed** (requires T3 Code's `t3_thread_configure` and `t3_thread_send`):
     - **Idle / waiting thread** (for example, a peer session waiting for the user): call `t3_thread_configure({ threadId, modelSelection })` directly so its next turn uses the new model without waking it up.
     - **Running thread or subagent:**
       1. Send `t3_thread_send({ threadId, mode: "steer", message: "Pause your work at the next safe point with no data loss (commit any WIP in your worktree or finish your current atomic step) and end your turn so your model can be updated." })`.
       2. End this turn and wait for the thread's turn to finish (never poll).
       3. Once it pauses cleanly, call `t3_thread_configure({ threadId, modelSelection })`.
       4. Resume it with `t3_thread_send({ threadId, message: "Continue from where you paused." })` (including any updated downstream models in that message too, and recording the new `taskId` returned for a child thread).
   - **Active peer threads and subagents whose own model stayed the same, but whose downstream models changed** (for example, `review` for a running builder, `research` for a panel lead, or `design` / `build` for a peer session): send `t3_thread_send` (`mode: "steer"` if running, `mode: "auto"` if idle) with only the updated downstream models. For an idle peer session, tell it to acknowledge briefly and wait for the user rather than answering for them. Leave unrelated idle peers untouched.
   - **Future dispatches:** use the reloaded models and levels for every builder, advisor, reviewer, design worker, research panel, and navigator peer session started from now on.
   - **Concurrency limits (`maxBuilders`, `maxSessions`):** if the cap increased and unblocked work is waiting, dispatch up to the new cap now; if the cap decreased, leave active workers running and hold new dispatches until active workers drop below the new cap.
   - **Non-T3 harnesses:** where `t3_thread_configure` and `t3_thread_send` are absent, apply the reloaded values to future dispatches and note that running workers stay on their current models.

4. **Confirm and continue.** Report in a few lines what changed (`old -> new`, or that saved values already match), which active peer threads or subagents were updated or paused for a model switch, and any newly dispatched work, then continue the active workflow.
