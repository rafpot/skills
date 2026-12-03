# rafpot-reload: pick up changed preferences mid-run

Tell any running thread you changed your preferences—or run `/rafpot-reload`—and it re-reads `~/.config/rafpot-skills/preferences.json`, resolves the new targets, updates upcoming dispatches and concurrency limits, and safely updates active peer threads and subagents in place (pausing running ones at a safe point, switching their model with `t3_thread_configure`, and resuming with no lost work).

The written guide is in the [main README](../../README.md#rafpot-reload-pick-up-changed-preferences-mid-run).
