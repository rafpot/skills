---
name: rafpot-reload
description: Reload saved rafpot-preferences in a running thread and adjust active work accordingly. Use when the user says they changed their preferences, models, or limits and wants the current thread to pick up the new settings.
---

Reload the user's saved `rafpot-preferences` and apply them to whatever work is running in this thread (`navigator`, `build-tickets`, `outside-review`, `research-panel`, `design-in-paper`, or a plain thread).

1. **Re-read saved preferences.** Call the Skill tool for `rafpot-preferences` (preferring `rafpot-skills:rafpot-preferences` when listed) in its **Lookup** role and read every key relevant to this thread with `prefs.mjs get` (or `prefs.mjs show` if unsure which keys apply). Read-only: leave `~/.config/rafpot-skills/preferences.json` untouched.

2. **Resolve targets.** Call `orchestrator_capabilities` and turn every reloaded model relevant to this thread into its `delegate_task` / `t3_thread_launch` target as `rafpot-preferences` describes. If any chosen model or level is unavailable, stop and name it rather than substituting another.

3. **Adjust this thread's active work.** Replace both previously loaded preferences and any per-run overrides for this thread with the reloaded values:
   - **Future dispatches:** use the reloaded models and levels for every builder, reviewer, design worker, research panel, and navigator peer session started from now on.
   - **In-flight work:** leave already-running subagents and peer sessions running unless the user explicitly asked to cancel or restart them.
   - **Concurrency limits (`maxBuilders`, `maxSessions`):** if the cap increased and unblocked work is waiting, dispatch up to the new cap now; if the cap decreased, hold new dispatches until active workers drop below the new cap.
   - **This thread's own model:** a thread cannot switch its own model. If `buildTicketsOrchestrate` (in `build-tickets`) or `navigatorOrchestrate` (in `navigator`) now differs from this thread's model, note that in one line.

4. **Confirm and continue.** Report in a few lines what changed (`old -> new`, or that saved values already match), any immediate action taken (such as newly dispatched tickets), and any orchestrator mismatch, then continue the active workflow.
