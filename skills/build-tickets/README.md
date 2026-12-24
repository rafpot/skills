# build-tickets: build a spec's tickets

[![Watch the 2:39 video guide to build-tickets](../../docs/videos/build-tickets.png)](https://player.mediadelivery.net/play/826626/195494c6-21d7-4043-9843-275a2a74da8b)

**[▶ Watch the 2:39 video guide](https://player.mediadelivery.net/play/826626/195494c6-21d7-4043-9843-275a2a74da8b)**: everything build-tickets does and how to use it, from start to finish. The written guide is in the [main README](../../README.md#build-tickets-build-a-specs-tickets).

### Verification helpers

The orchestrator runs `batch.mjs` from the integration checkout. It writes a small JSON record under the checkout's Git directory, outside the source tree. Only the orchestrator updates it. Each run has its own ID, shared by all of its queued commands. A run can span multiple sessions.

| Command | Effect |
| --- | --- |
| `node batch.mjs start --batch-lint` | Start once in the integration checkout and require deep lint on each batch. Use plain `start` for runs without shared lint. Save the run ID and original `startSha`. |
| `node batch.mjs <run> ready <ticket> <final-sha> --checks <kinds> --reviews <path> …` | Before merging, verify the ticket’s final results and committed outside findings. Use comma-separated check kinds, or `none` if all remaining checks belong to integration. |
| `node batch.mjs <run> add <ticket> [--shared]` | Immediately after a fast-forward or two-parent merge of the exact ready tip, recheck the evidence and record HEAD. Five pending tickets pin the batch. Use `--shared` only when a sensitive dependency must clear before a ready consumer can start. |
| `node batch.mjs <run> check [reason]` | Pin a partial batch or the corrected commit after a fix. Give a short reason such as `idle`, `sensitive` or `end`. |
| `node batch.mjs <run> fail <ticket>` | Attribute a diagnosed failure requiring a fix to any ticket in this run, including a verified ticket. For a confirmed pre-existing blocker or cross-ticket fault use `--baseline` or `--integration` in place of the ID. |
| `node batch.mjs <run> pass <checked-sha> --checks <kinds>` | Confirm all listed batch checks passed on this clean pinned revision. Only `lastVerified` is eligible for closure. Repaired earlier tickets are never counted twice. |
| `node batch.mjs <run> status` | Read baselines, trigger, pending work, next action, holds, repair and verification state without writing. |
| `node queue.mjs quiet` | Check this checkout before review writes, branch switches or reuse. Busy checkouts return exit 1 and list job IDs across tickets and runs. |
| `node queue.mjs stats --run <run>` | Show waits, failures during overlap, slow light checks and extra light admissions. |

The helper records boundaries. The orchestrator checks review evidence, runs tests, manages Git and updates the tracker. Use `status.next` before merging. **collect** allows another merge. **verify** means run checks at `checkSha`. **repair** means give the original builder the reproducer and `failedSha`. **escalate** signals three unsuccessful technical repairs and calls for investigation before a further fix. After a committed fix run `check` and verify again. A failure during final verification can use `fail` at the verified tip with no open batch. Its repair verification adds no tickets.

Pass the build run ID to every queued check. Each submission returns its own job ID. From the checkout under test, using the resolved queue helper path, run the following commands.

```sh
job=$(node "$queue" submit quick --run "$run" --ticket 42 --kind syntax-focused -- node --check src/view.mjs)
node "$queue" wait "$job"
```

- Give different workloads distinct, stable names. For example, use `lint-fast-focused` for a few files and `lint-fast-feature` for a feature so each has its own timing history. Reuse each name for equivalent checks across tickets and integration. For integration use `--ticket batch`. Use `--sh` for shell syntax. Never put secrets in job metadata or output.
- Submitting a check for the current commit marks waiting jobs from a different commit in the same run, ticket and checkout as `stale`. A late submission for an old commit becomes stale itself. Running jobs finish normally. Two jobs with the same name on the current commit both stay in the queue. A new submission does not prove that it covers every retired check. Reconcile outstanding checks against the plan.
- Each check runs in its own detached process. On macOS a short-lived launcher in the user's login session starts the runner and is removed after handoff. No persistent service is installed. The request travels over a private local connection. If the session is unavailable before handoff, the queue warns and starts a detached runner directly. If acknowledgement is uncertain, inspect existing jobs before doing anything else. A disconnected client can find the ID with `node "$queue" jobs --run "$run"` and repeat `wait` without restarting the command. Output is returned on completion with the command's exit code. Keep the builder in its turn while it waits. A background process finishing does not guarantee a new turn. The original builder investigates failures. Verify that existing work has stopped before replacing a missing result. `cancel <id>` only removes explicitly stopped waiting work.
- The queue compares the commit, index, tracked edits and untracked files at submission, start and finish. Collect from the original worktree. A pass is checked again then. Keep fixtures, outputs and dependency state isolated. Git-ignored inputs and external services are outside this comparison. Exit 125 with a queue status of stale, interrupted or cancelled means the check is incomplete.
- Local receipts and output live in the private `jobs` directory under the queue cache. They become eligible for cleanup 24 hours after verification. Open and held tickets retain their results. Old synchronous `light` and `heavy` calls remain supported, without reconnectable output.

### One check plan

Keep one table in the run brief. Use the same rows for dispatch, examples and integration. Record the exact project commands and distinguish workloads by scope. Here is a sample for a project that requires a ticket type check and permits shared lint.

| Owner and stage | Command | Lane | Kind | Isolation |
| --- | --- | --- | --- | --- |
| Builder, prerequisite | `npm run format:check` | light, `--first` | `format` | `--isolated`, private files, read only |
| Builder, ticket | `npm run typecheck` | heavy | `types-app` | Unverified cache, run alone |
| Builder, ticket | `node --test test/view.test.mjs` | light | `unit-focused` | `--isolated`, private fixtures |
| Orchestrator, batch | `npm run lint` | heavy | `lint-deep` | Unverified memory use, run alone |

Use `--isolated` on every proven row, including light checks that might move to heavy. Keep quick lint and deep lint under distinct names. Use the same name for equivalent checks on retries and new tickets. Avoid ticket, round and merge prefixes.

Separate modes that use different resources. A single mocked local screenshot with private outputs can qualify for light after a bounded test in two separate checkouts verifies port fallback, worker count, peak resource use and output isolation. Keep it separate from same-checkout tasks that regenerate its inputs. Shared development servers, publishing and private local previews need distinct rows. Keep shared or uncertain work exclusive. A short runtime alone cannot establish isolation.

### Final checks

Commit the fixes and review files. From the builder checkout, submit independent checks in a single call. Each row uses the same arguments as `submit` with the common run and ticket supplied once.

```sh
node "$queue" final --run "$run" --ticket 42 <<'CHECKS'
[
  ["light", "--first", "--isolated", "--kind", "format", "--", "npm", "run", "format:check"],
  ["heavy", "--kind", "types-app", "--", "npm", "run", "typecheck"],
  ["light", "--isolated", "--kind", "unit-focused", "--", "node", "--test", "test/view.test.mjs"]
]
CHECKS
```

The queue validates the group and runs every `quick` and `--first` row first, even when listed last. Put formatting and fast lint here. If any fails, the remaining rows never start. Each receipt lists the full group, so a partial run cannot pass. After the prerequisites pass, the queue submits all remaining independent checks on the same revision. It prints each ID, collects every submitted result and propagates failure. Each command keeps its own machine reservation.

Separate commands that could interfere in the same checkout. For further stages use another `final` group or `submit <lane> --committed` followed by `wait`. After interruption, inspect `jobs --run <run>`, collect with `wait <id> …` in the original checkout and reconcile rows still missing. The submitting process must stay alive to launch later stages. `quiet` is an availability check only. It neither locks files nor collects finished results.

In the integration checkout, use the same ticket ID, the builder's full final commit ID and the actual report paths relative to the repo root.

```sh
node "$batch" "$run" ready 42 "$tip" --checks format,types-app,unit-focused --reviews "$firstReport" "$secondReport"
# After a successful ready check, merge that tip and resolve any conflicts.
node "$batch" "$run" add 42
```

The helper checks for new, nonempty `docs/review/*-review-findings.md` files, unfinished jobs and passing committed results for the specified kinds on that exact revision. Use a distinct kind for each command and scope. A failed latest attempt blocks acceptance. Compare the list with the assignments yourself, including reviewer coverage, earlier checks, quota exceptions and decisions. A review may cover an earlier revision because its own report and corrections advance the tip.

For pinned verification use `final --run "$run" --ticket batch` at `checkSha`. Include every batch kind in `pass`, for example `node "$batch" "$run" pass "$checkSha" --checks lint-deep,guards,server-suite`. Leave unrelated untracked integration files untouched. Builder checkouts must be clean, including untracked files. Development checks can still run against uncommitted edits.

### Two-stage lint

The orchestrator picks the lint commands before dispatch. A project’s documented fast check takes precedence. Otherwise, the bundled helper can use the package’s installed flat ESLint and `typescript-eslint` with its `disableTypeChecked` preset. It adds an in-memory override for one process. It never installs packages, edits config, caches results or fixes files.

Run from the package directory through the queue as above. Set `$lint` to the absolute path of `lint.mjs` beside this guide. Pass existing, lintable files as separate literal arguments. Include new files and use the current names of renamed files. Omit deleted and ignored files.

| Stage | Command inside the reservation | What to do |
| --- | --- | --- |
| Plan | `node "$lint" plan -- src/view.ts` | Try representative files once per setup. Only `two-stage` enables the helper. `normal` keeps the existing workflow. |
| Edit | `node "$lint" quick -- src/view.ts src/view.test.ts` | Check the changed files. Exit 1 means fix errors. Exit 2 means use the normal command in a separate reservation. |
| Verify | The project's normal lint command | Run with all required options, wrappers and formatting on the finished revision. Use heavy for deep lint. |

Plan and edit use separate check names. A small check can use the quick lane. Use light for larger focused checks. Keep normal lint for other tools, legacy configs, custom config selection or incompatible plugins. A quick pass can catch unused imports while missing an unhandled promise. Only the normal command counts for verification.

When sharing is allowed, choose `start --batch-lint`. Omit deep lint from routine ticket and merge checks. At each pinned batch, submit the normal command as `heavy --kind lint-deep` under `--ticket batch`. Cover the changes since the previous verified base, including conflict resolutions and repairs. Keep project-wide commands project-wide. For scoped commands use the current paths of changed and new files. Respect earlier or per-ticket requirements. Final integration still requires full lint.

With `batchLint: true`, `pass` requires `lint-deep` in its list and a matching, successful heavy result for the pinned commit. After a correction, pin and verify the new commit. A run started without the flag retains its existing rules. For prior runs, check lint coverage manually.

### Continuing an older run

Keep the ID, integration checkout and original evidence. If `status` has no `ready` field, verify evidence manually, skip the `ready` command and keep `add <ticket>` and `pass <checked-sha>` without `--checks` for the whole run. You can still group new checks with `final`. Reconcile pending reviews and approvals before passing any batch. Earlier reports stay on disk. Calls from older threads with `--routine`, `--review`, `--visual` or a report argument to `pass` still work. Supplied reports are checked under their original format. The old `--unblocks` flag alone no longer pins. Use `check sensitive` when necessary. Earlier runs with incomplete history expose `historyPartial`.

Previously held tickets remain on hold. Finish unrelated pending work, fix the recorded problem, inspect the change and run `node batch.mjs <run> repair <held-id> …` at the corrected commit. Verify and pass that tip. No new specialist report is required. An existing third-round hold overturned by an explicit independent ruling can still use `adjudicate <held-id> <checked-sha> "<ruling>"` on the unchanged, clean, verified tip. Never clear a valid issue by relabelling it.

### Sharing this computer

Run each command from the checkout it uses. Use `quick` for cheap, independent checks expected to finish in under 30 seconds. Use `light` for other focused checks and routine isolated installs. A full project type check or suite belongs in heavy even when a builder calls it. Give independent commands their own reservations. Unmarked heavy checks run one at a time. Pass `--isolated` only after checking the underlying command has private ports, services, data and outputs. Even a single browser test belongs in heavy if it starts a backend. Small checks with shared state also need exclusive access.

- **Automatic** can pair two marked heavy checks in different Git worktrees on machines with at least 15 logical CPUs and more than 32 GB of memory. The first gets a five-second head start. The queue checks the load limit, memory and a recent three-second CPU sample with at least half the CPU idle. Missing readings keep the second slot closed.
- On a strong machine Automatic reserves a light slot for quick checks. Ordinary checks get the next shared turn after three quick passes. With one heavy and one light running, a single quick check can use spare capacity after a recent sample shows normal memory and at least 25% CPU idle. The first heavy check can also start alongside two already running light checks when the load and memory gates pass and at least half the CPU is idle. Extra ordinary light work needs the same headroom and gives a compatible heavy check first choice. The normal ceiling is three jobs total. Smaller machines keep their existing ceilings.
- **Conservative** keeps one heavy check across projects and disables the extra light slot. Save it under **Workload limits** in `/rafpot-preferences` to change the next admission without stopping running checks.
- Use `--priority` only for heavy verification of a pinned batch. Projects rotate within a priority group. If a compatible or priority check passes a blocked builder, that builder owns the next turn. An overlap failure requires investigation. Two in a minute temporarily suspend extra admissions. Running work continues.
- Per project and kind, the last ten successful light submissions from the past 30 days guide placement. A run of 30 seconds or longer loses quick priority. Two over 90 seconds move the check to heavy. Pass `--isolated` on quick or light only with the same proof required for heavy. A reclassified check retains that permission. Unmarked checks stay exclusive on heavy. Three consecutive results under 30 seconds restore eligibility. Explicit heavy checks stay heavy. History never grants permission to overlap.
- On macOS, new submissions run at normal app priority. Checks already launched keep their original priority. Placement ignores timings from the throttled launcher in v1.17.0 and v1.18.0, including old Mac samples with no remaining record of how they ran. This leaves statistics and test results intact.
- `node queue.mjs status` shows the current queue, machine limits and reasons for waiting. `stats --run <run>` reports quick waits and starts within one minute, reclassification, slow light checks, extra light admissions, overlap and failures. The optional **Queue** tab in T3 Load shows resource use and recent bottlenecks across projects. No queue controls or output are exposed there.
