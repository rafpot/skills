# build-tickets: build a spec's tickets

[![Watch the 2:39 video guide to build-tickets](../../docs/videos/build-tickets.png)](https://player.mediadelivery.net/play/826626/195494c6-21d7-4043-9843-275a2a74da8b)

**[▶ Watch the 2:39 video guide](https://player.mediadelivery.net/play/826626/195494c6-21d7-4043-9843-275a2a74da8b)**: everything build-tickets does and how to use it, from start to finish. The written guide is in the [main README](../../README.md#build-tickets-build-a-specs-tickets).

### Verification helpers

The orchestrator runs `batch.mjs` from the integration checkout. It writes a small JSON record under the checkout's Git directory, outside the source tree. Only the orchestrator updates it. Each run has its own ID, shared by all of its queued commands. A run can span multiple sessions.

| Command | Effect |
| --- | --- |
| `node batch.mjs start` | Start once in the integration checkout. Save the run ID and original `startSha`. |
| `node batch.mjs <run> add <ticket> [--shared]` | Record HEAD immediately after merging one reviewed ticket. Five pending tickets pin the batch. Use `--shared` only when a sensitive dependency must clear before a ready consumer can start. |
| `node batch.mjs <run> check [reason]` | Pin a partial batch or the corrected commit after a fix. Give a short reason such as `idle`, `sensitive` or `end`. |
| `node batch.mjs <run> fail <ticket>` | Attribute a diagnosed failure requiring a fix to any ticket in this run, including a verified ticket. For a confirmed pre-existing blocker or cross-ticket fault use `--baseline` or `--integration` in place of the ID. |
| `node batch.mjs <run> pass <checked-sha>` | Confirm all required checks passed on this clean pinned revision. Only `lastVerified` is eligible for closure. Repaired earlier tickets are never counted twice. |
| `node batch.mjs <run> status` | Read baselines, trigger, pending work, next action, holds, repair and verification state without writing. |
| `node queue.mjs stats --run <run>` | Show waits, failures during overlap, slow light checks and extra light admissions. |

The helper records boundaries. The orchestrator checks review evidence, runs tests, manages Git and updates the tracker. Use `status.next` before merging. **collect** allows another merge. **verify** means run checks at `checkSha`. **repair** means give the original builder the reproducer and `failedSha`. **escalate** signals three unsuccessful technical repairs and calls for investigation before a further fix. After a committed fix run `check` and verify again. A failure during final verification can use `fail` at the verified tip with no open batch. Its repair verification adds no tickets.

Give each queued check the same ID, for example `node queue.mjs light --run <run> --label "42 unit" -- node --test tests/view.test.mjs`.

### Continuing an older run

Keep the ID, integration checkout and original evidence. The current commands work with prior records. Reconcile pending reviews and approvals before passing any batch. Earlier reports stay on disk. Calls from older threads with `--routine`, `--review`, `--visual` or a report argument to `pass` still work. Supplied reports are checked under their original format. The old `--unblocks` flag alone no longer pins. Use `check sensitive` when necessary. Earlier runs with incomplete history expose `historyPartial`.

Previously held tickets remain on hold. Finish unrelated pending work, fix the recorded problem, inspect the change and run `node batch.mjs <run> repair <held-id> …` at the corrected commit. Verify and pass that tip. No new specialist report is required. An existing third-round hold overturned by an explicit independent ruling can still use `adjudicate <held-id> <checked-sha> "<ruling>"` on the unchanged, clean, verified tip. Never clear a valid issue by relabelling it.

### Sharing this computer

Run each command from the checkout it uses. Keep short, independent checks in the light lane. A full project type check or suite belongs in heavy even when a builder calls it. Give independent commands their own reservations. Unmarked heavy checks run one at a time. Pass `--isolated` only after checking the underlying command has private ports, services, data and outputs. Even a single browser test belongs in heavy if it starts a backend. Small checks with shared state also need exclusive access.

- **Automatic** can pair two marked heavy checks in different Git worktrees on machines with at least 15 logical CPUs and more than 32 GB of memory. The first gets a five-second head start. The queue checks the load limit, memory and a recent three-second CPU sample with at least half the CPU idle. Missing readings keep the second slot closed.
- Alongside **one heavy check**, Automatic on a strong machine can admit a second light check under the same health conditions, measured after both running jobs started. A compatible waiting heavy check gets first choice. With two heavy checks, only one light check can run. The total stays at three jobs or fewer.
- **Conservative** keeps one heavy check across projects and disables the extra light slot. Save it under **Workload limits** in `/rafpot-preferences` to change the next admission without stopping running checks.
- Use `--priority` only for heavy verification of a pinned batch. After it passes a waiting builder, that builder goes next. Within a group, a competing project gets a chance before one project takes both slots. An older incompatible check gets time for the machine to drain.
- `node queue.mjs status` shows the machine profile and current queue. Completed history records timing, run ID, lane, priority, overlap and exit code. Older entries contribute to total waits, with unclassified heavy checks counted separately. `stats --run <run>` counts extra light admissions separately as `extraLight`. A slow light check (over 90 seconds) warrants inspection, and an overlap failure warrants investigation. Neither triggers automatic retries or reclassification.
