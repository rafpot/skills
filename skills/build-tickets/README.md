# build-tickets: build a spec's tickets

[![Watch the 2:39 video guide to build-tickets](../../docs/videos/build-tickets.png)](https://player.mediadelivery.net/play/826626/195494c6-21d7-4043-9843-275a2a74da8b)

**[▶ Watch the 2:39 video guide](https://player.mediadelivery.net/play/826626/195494c6-21d7-4043-9843-275a2a74da8b)**: everything build-tickets does and how to use it, from start to finish. The written guide is in the [main README](../../README.md#build-tickets-build-a-specs-tickets).

### Verification helpers

The orchestrator runs `batch.mjs` from the integration checkout. It writes a small JSON record under the checkout's Git directory, outside the source tree. Only the orchestrator updates it. Each run has its own ID, shared by all of its queued commands. A run can span multiple sessions.

| Command | Effect |
| --- | --- |
| `node batch.mjs start` | Start once on the integration branch and save the returned run ID. |
| `node batch.mjs <run> add <ticket> (--review <report> or --routine <reason>) [--shared] [--unblocks] [--visual]` | Record HEAD after one merge. Significant shared changes, an immediately dispatchable dependent or the fifth ticket trigger verification. Use `--visual` for a verified visual-only exemption. |
| `node batch.mjs <run> check` | Pin the current HEAD for a partial batch or after a repair. |
| `node batch.mjs <run> fail <ticket>` | After isolating a regression, request repair or escalate after three attempts. |
| `node batch.mjs <run> pass <checked-sha> <batch-report>` | Confirm technical success and the exact structural report. Close only `lastVerified`. Keep `held` work open. |
| `node batch.mjs <run> pass <checked-sha> --reuse` | Confirm context is unchanged for an equivalent reviewed single-ticket batch. |
| `node batch.mjs <run> repair <held-id> …` | Pin a new integrated structural repair for checks and a focused re-review after flushing unrelated work. |
| `node batch.mjs <run> adjudicate <held-id> <checked-sha> <ruling>` | Record an independent ruling overturning a round-three hold on the checked code. |
| `node batch.mjs <run> status` | Recover initial and current baselines, held and pending tickets, reports directory, verification SHA, repair attempts and totals. |
| `node queue.mjs stats --run <run>` | Show waits by group, heavy checks that overlapped, failures during overlap and slow light checks for this run. |

Read [the review and evidence guide](STRUCTURAL-REVIEW.md) before using these commands. Structural evidence is scoped to a ticket or batch. The helper keeps the validated snapshot in the private run record. The orchestrator decides whether a trigger applies, checks the substance of each report and confirms any reuse is appropriate.

The tracker records verification decisions. The orchestrator executes checks, validates the results and closes tickets. Pass `--run <run>` on each queued check, for example `node queue.mjs light --run <run> --label "42 unit" -- node --test tests/view.test.mjs`. Existing untagged calls still work.

### Sharing this computer

Run each command from the checkout it uses. Unmarked heavy checks run one at a time. Pass `--isolated` only after checking the underlying command has private ports, services, data and outputs. Even a single browser test belongs in heavy if it starts a backend. Small checks with shared state also need exclusive access.

- **Automatic** can pair two marked heavy checks in different Git worktrees on machines with at least 15 logical CPUs and more than 32 GB of memory. The first gets a five-second head start. The queue checks the load limit, memory and a recent three-second CPU sample with at least half the CPU idle. Missing readings keep the second slot closed.
- **Conservative** keeps one heavy check across projects. Save it under **Workload limits** in `/rafpot-preferences` to change the next admission without stopping running checks.
- Use `--priority` only for heavy verification of a pinned batch. After it passes a waiting builder, that builder goes next. Within a group, a competing project gets a chance before one project takes both slots. An older incompatible check gets time for the machine to drain.
- `node queue.mjs status` shows the machine profile and current queue. Completed history records timing, run ID, lane, priority, overlap and exit code. Older entries contribute to total waits, with unclassified heavy checks counted separately. A slow light check (over 90 seconds) warrants inspection, and an overlap failure warrants investigation. Neither triggers automatic retries or reclassification.
