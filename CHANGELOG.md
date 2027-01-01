# Changelog

Every release bumps `version` in `.claude-plugin/plugin.json`; plugin installs update only when it changes. Breaking changes (a skill renamed or removed, a deck or settings format changed) bump the major version.

## Unreleased

## 1.26.0 (2027-01-01)

- Pick Design 2.1.0 for Mac runs a Blood review engine with native controls and direct image rendering. Existing decks, saved answers and the browser viewer still work.
- On Apple Silicon with macOS 15 or later, `/rafpot-update` installs or updates Pick Design automatically. Direct plugin and skills.sh installs get it on the first compatible review. The installer checks the download, leaves open reviews alone and needs no compiler. The Mac app is ad-hoc signed and unnotarized. If it cannot install or launch, the review opens in the browser.
- Animated PNGs gain synchronized playback, scrubbing in either direction, speed controls, replay and frame stepping. The Mac app keeps nearby alternatives ready and preserves playback position when switching views.
- Pick Design starts animations automatically and loops the comparison in sync. Change **Autoplay** and **Loop** beside the speed control or use **Shift A** and **Shift L**. Both viewers remember the settings on this device. Reduce Motion defaults to a paused start.
- Pick Design’s native tests render in memory and check that the test process stays hidden and inactive.
- Pick Design for Mac prepares sidebar previews in the background and reuses them when you scroll back through a review.
- Submit from the keyboard in either viewer. Press **R**, choose **1**, **2** or **3**, then press **⌘ Enter** or **Ctrl Enter**. **⌘ K** in the Mac app searches available actions, including feedback editing and pin navigation.

## 1.25.0 (2027-01-01)

- New `/review-codebase` maps a whole implementation into review areas, shows a clickable plan, then starts independent panels. It verifies, fixes and retests confirmed issues by default. Use `/review-codebase review only` for findings without project edits.
- File assignments and reviewer reports are checked separately. The coordinator reports skipped files, missing reports and code changes during the review.
- `/review-codebase setup` configures area leads and reviewers independently in Rafpot Preferences. Each area starts with Astra 6.3 Extra High leading Opus 5.6 High and Neon High. Existing ticket and research settings stay unchanged.
- Fixed a keyboard issue in Preferences where closing the model picker could dismiss the reasoning menu that had just opened.

## 1.24.0 (2026-12-31)

- Pick Design can link a revision to a submitted deck with `previousRound`. Unchanged approvals and winners carry forward, including single screens approved without a note. Review new, changed and unresolved screens first, or press `U` to see the whole flow and undo a decision. Earlier feedback keeps its scope.

## 1.23.0 (2026-12-30)

- Added `youtube-stories`, a manually invoked skill that finds video ideas in recent T3 Code projects or supplied work, checks public audience interest and traces each recommendation back to its sources. It works without a channel profile and accepts an optional local `YOUTUBE.md` brief.
- The first story review also explains which stories were set aside, separates unread projects from evaluated ideas and asks about missing outcomes that could change the recommendation.

## 1.22.0 (2026-12-24)

- Build tickets now shares one check plan across builders and the orchestrator. Where the project allows, deep lint runs once per merged batch and the batch helper requires a passing result on the exact commit.
- Final checks run quick prerequisites first, so a failed formatting or lint check can stop a costly run before it starts. The new queue `quiet` command flags pending checks before a checkout is changed or reused. Existing runs keep their verification settings.

## 1.21.0 (2026-12-24)

- Audio briefings now limit lookahead to splits inside a paragraph, remove detached sounds, measure pauses and balance the complete track. Every join and chapter time is checked in the encoded MP3. Uncertain edits stop for review, and `--cache-only` rechecks saved audio without spending credits.

## 1.20.0 (2026-12-24)

- Build tickets submits independent final checks together on committed code and collects every result. Proven isolation stays with a light check if it moves to heavy. Any needed extra opinion now comes before final checks.
- New runs verify existing review files and queue results before recording a merge and check the pinned batch results before passing. Running builds keep their existing records and commands.

## 1.19.0 (2026-12-23)

- Build tickets now uses quick lint during development when the project supports it. The normal lint command still runs on finished work, with all type-aware checks, formatting and project requirements intact. Unsupported projects keep their normal command.

## 1.18.1 (2026-12-23)

- Restored normal app priority for macOS checks submitted through the queue. The temporary launcher still detaches checks from the terminal and the same machine limits apply.
- Queue placement ignores timings from the throttled macOS launcher and older Mac timings whose origin can no longer be verified. Historical results and statistics remain available.

## 1.18.0 (2026-12-23)

- Builders prove changed behaviour before review and run remaining broad ticket checks once after committing review fixes and reports. The orchestrator handles shared suites on the merged batch where allowed. All required checks still apply.
- Submitting on a new commit marks older waiting checks for the same run, ticket and checkout as stale. Running tests finish, and a delayed submission cannot displace current work.
- Focused and feature-wide checks now get distinct names so the queue learns their timings independently.

## 1.17.0 (2026-12-23)

- A heavy check can start after two light checks on a healthy strong machine, with the same three-job ceiling. A temporary macOS launcher separates new submissions from the builder session. Builders stay with outstanding checks, and orchestrators check for interruptions before recovering work.

- Build tickets reserves room for quick checks on strong machines, adjusts slow checks using recent durations and shares turns across projects. Compatible checks can pass a blocked job once. Repeated overlapping failures temporarily reduce concurrency.
- Builders can reconnect to running checks and collect private results after a terminal closes. Changed commits or local edits invalidate a pass. Verified results expire after 24 hours. Reload and progress reporting use job IDs to distinguish live work from missing checks.
- Queue status and run statistics explain waits and track quick starts. The optional T3 Load dashboard can read these records locally.

## 1.16.0 (2026-12-23)

- **Build Tickets** checks for missing results when a builder finishes or a run resumes. The original builder collects live results and finishes missing checks. A passing isolated retry alone cannot clear a required suite failure.
- **Shared queue** can run a second light check beside one heavy check on a strong machine in Automatic mode when CPU and memory allow. A compatible heavy check has priority. Smaller machines and Conservative mode keep their limits. The check plan separates broad suites and project-wide type checks from short work. `queue.mjs stats --run` now reports extra light admissions.
- **Reload and Progress Report** distinguish completed builder turns from finished tickets.

## 1.15.0 (2026-12-23)

- **Build Tickets** keeps Matt Pocock’s two self-reviewers and sends every code ticket to all configured outside reviewers in parallel. The original builder handles corrections, including defects discovered after an earlier batch passed. Reviewers check architecture and coverage in the same pass. Review tiers, the separate specialist and mandatory repeat reviews are retired.
- **Verification** groups up to five merges. Builders can start safe dependent work early, while sensitive dependencies and explicit approvals stay protected. Targeted tests include shared guards. The orchestrator checks for isolation conflicts early and traces failures to both the previous batch and the start of the run. Existing queue limits stay in place.
- **Outside Review** uses the same independent review and focused repair process when called directly. **Rafpot Preferences** removes the specialist picker and preserves old settings. Existing run records, review evidence and unresolved holds remain available on reload.

## 1.14.0 (2026-12-22)

- **rafpot-preferences:** Choose up to 10 parallel builders for **build-tickets**, up from 5. The default stays at 5, and saved settings are unchanged. Navigator's sessions still go up to 5. If you share settings with an older install, update it before saving more than 5.

## 1.13.0 (2026-12-17)

- **audio-briefing:** New skill that rewrites technical reviews, investigations, plans and documents into conversational ElevenLabs MP3 briefings with embedded chapters in `~/Downloads`. Includes a disclosure check before sending text to ElevenLabs, spoken-text and secret preflight lint (`--dry-run` / `--strict-script`), rolling `previous_request_ids` and `next_text` continuity with stale-ID fallback to `previous_text`, zero-rebill chunk caching on resume, FFmpeg loudness balancing (`-16 LUFS`), completeness verification, actual credit summing from `character-cost` headers, and runtime-only secret lookup via 1Password (`op`) or macOS Keychain configured in `~/.config/audio-briefing/config.json`.

## 1.12.0 (2026-12-16)

- **Build Tickets** can run two explicitly isolated heavy checks on strong machines when CPU and memory allow. Smaller machines keep one. Final batch checks can move ahead once, then a waiting builder gets a turn.
- **Rafpot Preferences** shows this machine’s limits under Workload limits. Choose Conservative to limit new heavy checks to one across projects, including queued work. Existing settings work without setup.
- Builders use focused checks while editing and cover every required browser on the final revision. The orchestrator combines ready work before verification and checks that a dependent can actually start. Required reviews and full verification stay in place.
- The run summary separates builder and integration waits, counts overlapping checks and flags slow light jobs. New queue history omits commands and labels.

## 1.11.1 (2026-12-15)

- **Pick Design** keeps matching frames aligned when you switch alternatives, even if a caption wraps or only some options have a previous version or Paper link. The fix applies to the Mac app and browser viewer.

## 1.11.0 (2026-12-14)

- **rafpot-preferences** opens a local browser editor. Choose a model and reasoning level together, search or enter custom models, order backups, and preview recommendations before saving your personal defaults. The editor has keyboard-friendly menus and follows system appearance and reduced motion.
- **build-tickets, navigator, outside-review, research-panel, design-in-paper and rafpot-reload** open the editor for just the missing or invalid settings their work needs. Cancelling leaves preferences untouched. Background agents stay read-only.
- Fixing a setting in the editor now works even if a separate setting outside the current session is invalid. Your existing preferences, direct commands and one-run overrides still work.

## 1.10.0 (2026-12-14)

- **build-tickets** assigns owners for shared work, honours manual checkpoints in plans and checks significant changes before merge. Batch reviews look for duplication and growing complexity across the entire run. An unchanged single-ticket batch can reuse an equivalent review.
- **Structural holds** keep affected tickets and dependents open while independent work continues. The batch helper checks review evidence against the actual work. Fixes get focused rechecks within a shared three-round limit. The final report includes structural findings, shared implementations and review costs.
- **outside-review** separates user requirements from builder choices. Reviewers can block demonstrated structural harm, including lost default-path coverage. Unrelated inherited debt stays in the report without creating cleanup tickets.
- **rafpot-preferences** adds an ordered `structuralReview` setting. The suggested order is Opus 5.5 High → Fable 5.2 High → Gemini 4 Neon High. Only quota or rate limits activate a backup. Existing settings are preserved.

## 1.9.0 (2026-12-14)

- **build-tickets** verifies every five code merges, sooner for shared changes or waiting dependents, and at the end of each pass. Builders run focused checks. The orchestrator runs the full typecheck, repository guards and relevant suites per batch, then completes all checks and the build on the final commit. Explicit project requirements still apply.
- **build-tickets** records merge commits locally, keeps tickets open until verification passes and routes regressions to the original builder for up to three automatic repairs. Runs of 10 or more code tickets report batches, repairs, visual-only exemptions and queue waits.
- **Visual-only reviews** can skip outside review regardless of size after two self-reviews, targeted checks and rendered inspection. Missing evidence, behavioural changes, accessibility changes and shared UI changes require outside review.
- **Local queue** keeps one heavy job at a time and allows a light check alongside it on capable machines even when another heavy job is waiting. Isolated single-worker browser specs use the light lane. Ordinary file and Git work bypasses the queue.
- **progress-report** shows **Merged · awaiting verification** separately. **rafpot-reload** preserves pending batches and their run ID.

## 1.8.6 (2026-12-13)

- **pick-design** and **design-in-paper** now require action on every submitted comment, note and pin, including older feedback and comments on approved designs. The viewer, **build-tickets** and **navigator** reflect the same rule. New choices and unseen flows return for review while settled choices stay approved.
- **pick-design** separates previewing from choosing. Click a design or press its number to preview it. Use **Select** or **Deselect** (`A`) to change the choice. The sidebar names the selected design. Wide windows show alternatives side by side automatically, and **Show all** returns from a temporary preview.
- **pick-design** displays the number of alternatives and offers **Original**, **Updated** and **Compare** directly. Single screens have an explicit **Undo approval** action.
- The repository's maintainer instructions now prompt agents to recommend a release when local updates are ready.

## 1.8.5 (2026-12-12)

- **pick-design** removes feedback immediately when you activate **Remove** and keeps the panel open.
- **pick-design** opens feedback smoothly and respects Reduce Motion. Notes have one optional **Request a change** checkbox. Select a pin to read its note or a note number to find its pin. The sidebar shows note counts, the screen counter opens search and the summary links to unseen screens and unresolved decisions.
- **pick-design** keeps the current design visible while the next one loads and preserves sidebar thumbnails during navigation.
- **pick-design** now visits every screen in sidebar order with one counter. Section headings replace the branch menu and return steps. Existing decks keep their sidebar order and saved feedback. Updated the examples, **design-in-paper**, **build-tickets** and **rafpot-help** to describe the new sequence.

## 1.8.0 (2026-12-12)

- **pick-design** now reviews single frames, comparisons and branching flows together. The redesigned viewer uses a Graphite accent in both system themes, supports keyboard-only use, remembers layouts and compares revisions at synchronized zoom. Pin feedback, distinguish comments from change requests, flag screens and explicitly approve a whole flow. Older decks and saved picks remain readable.
- **design-in-paper**, **build-tickets**, **navigator** and **rafpot-help** now describe the expanded review workflow, including when to redraw and when approval allows work to proceed.

## 1.7.1 (2026-12-10)

- **build-tickets — automatic finish pass, bounded caps & scannable Step 6 tables**:
  - Removed the `candidate` label (which tended to over-tag nice-to-have items) and tightened the builder brief & `outside-review` handoff so builders report concrete spec/invariant evidence instead of lobbying for optional improvements.
  - Split Bucket 3 into two bounded, 1-generation-capped budgets so finish work never starves P1s and big runs never balloon: **P1 & missing glue** admit immediately up to `min(8, max(2, ceil(15% of pinned)))`, and **finish gaps** run once automatically right after the last pinned ticket merges up to `min(8, ceil(pinned / 5))` (ranked best-first, requiring all 5 evidence/scope/risk tests, with `buildTicketsAdvisor` defaulting to Park). High-risk (Tier 2), undecided-policy, or over-cap finish gaps never pause mid-run and land in **Held for your call**.
  - Step 6 now presents all mid-run discoveries in up to four clean Markdown tables (omitting empty ones): **Added & built automatically**, **Held for your call**, **Nice to have later** (with S/M/L effort), and **Follow-up backlog**, with one optional second-pass offer (hard-capped at one second pass).

## 1.7.0 (2026-12-09)

- **build-tickets — frozen scope & 3-bucket anti-bloat rules**:
  - Preflight now pins the exact ticket IDs for the run (skipping `follow-up`-labelled tickets unless explicitly requested) and flags any un-sliced umbrella epics or tickets waiting on an unapproved design once up front.
  - Builders are forbidden from creating tracker issues. Mid-run out-of-scope discoveries sort strictly into three buckets: **Drop (`Leave`)** for immaterial noise (never ticketed); **Defer (`follow-up` + optional `candidate`)** deduplicated and filed automatically at merge time (one issue per root cause, overflowing past ~20 into a single digest issue, with genuinely helpful feature improvements tagged `candidate` for one optional second-pass offer at Step 6, hard-capped at one second pass); and **Admit (P1 / missing end-to-end glue only)** autonomously behind a hard circuit breaker (`max(3, ceil(15% of pinned))`).
  - When a run finishes all unblocked work with unanswered overnight spec-drift or circuit-breaker questions, it consolidates every pending question into one clean summary.
  - Step 5.2 now explicitly runs `git worktree remove` + `git worktree prune` and verifies via `git worktree list` that merged worktrees are gone.
- **build-tickets — 3-tier outside-review ladder & clean quota fallback**:
  - Orchestrator classifies each code ticket at preflight (never self-certified by builders): **Tier 0 (`trivial`)** runs Builder + `code-review` (2 self-review subagents) with 0 outside reviewers, protected by a diff tripwire that escalates automatically to Tier 1 if the diff touches logic/state/data/auth/schema/APIs or exceeds ~80 lines / 3 non-doc files; **Tier 1 (`standard`)** runs 1 outside reviewer round-robin across saved `review` models; **Tier 2 (`high-risk`)** runs all saved reviewers. (Standalone `/outside-review` always runs all saved reviewers.)
  - Quota or rate-limit failures no longer spawn post-merge "owed review" queues: Tier 1 finishes with the remaining reviewer, and only Tier 2 flags the user.
- **outside-review — cleaner sorting & 3-round hard cap**:
  - Separated out-of-scope findings out of `Steer` into a dedicated `Follow-up` outcome (with already-tracked items going to `Decline` and immaterial noise firmly dropped in `Leave` and never ticketed).
  - Hard-capped review loops at **3 rounds max** per ticket/batch (default 1; rounds 2–3 only for risky fixes; round-2+ fixes never spawn active-run tickets unless P1), added clean quota-fallback handling, and tightened `BRIEF-TEMPLATE.md` to keep reviewers focused on the diff.

## 1.6.2 (2026-12-09)

- **All-provider install & update (Claude + Codex + Gemini/Antigravity)**: updated the `README.md` install and updating guides to lead with the single global `skills.sh` command (`npx -y skills add rafpot/skills -g -a claude-code codex antigravity gemini-cli -s '*' -y`) so Gemini/Antigravity threads see the skills too. Updated `rafpot-update` to pass all four agents (avoiding duplicates with existing plugins) and warn plugin-only users about Gemini coverage.
- **Gemini/Antigravity skill paths**: added `~/.gemini/config/skills/` to the skill lookup paths in `rafpot-reload`, `build-tickets`, `navigator`, and `scripts/link.sh`.

## 1.6.1 (2026-12-09)

- **rafpot-reload**: now also reloads updated `rafpot/skills` instructions from disk inside already-running threads—detects active skills from the thread (or arguments), finds the newest installed copy across skills.sh, local clones, and Claude Code/Codex plugin caches, adopts updated rules and helper scripts (such as `queue.mjs`), prompts once for any newly added preference key, and steers active builders/peers with new mid-flight rules without losing work.
- **rafpot-update** & **rafpot-help**: updated post-update guidance and the help table to mention running `/rafpot-reload` in already-running threads.

## 1.6.0 (2026-12-09)

- **build-tickets**: added a 100% automatic, zero-dependency local queue (`skills/build-tickets/queue.mjs`) so parallel builders stop overloading your laptop's CPU and RAM when running tests, builds, or simulators/emulators. It auto-sizes concurrency to the machine (`heavy` lane is always 1 at a time; `light` lane scales 1–3 by CPU cores and RAM), waits on high CPU load or memory pressure, keeps Macs awake (`caffeinate`), reaps crashed holders by PID, and logs wait/run times. Builders now run targeted checks only (write first, then queue), reviewers stay off full test runs, and the orchestrator batches finished branches and releases the queue between check stages.

## 1.5.2 (2026-12-05)

- **rafpot-update**: now fetches `CHANGELOG.md` and finishes every update with a short, plain-English **What's new** summary covering the updates and new features since your previous version.

## 1.5.1 (2026-12-05)

- **rafpot-help** (new): run `/rafpot-help` to print a quick table of all rafpot skills, their commands, and when to use each one.

## 1.5.0 (2026-12-05)

- **build-tickets**: minor questions and steer findings that stay within the agreed spec are now answered by a read-only **advisor** subagent (`buildTicketsAdvisor`, default Claude Fable 5.2 Medium) and summarized at the end of the build, instead of interrupting you mid-run. Only questions that materially drift from the agreed spec are put to you, while unrelated unblocked tickets keep running. Override for one run with `advisor <model> <level>`.
- **rafpot-preferences**: added `buildTicketsAdvisor` (suggested Claude Fable 5.2 Medium, Gemini 4 Neon Medium, GPT-6.2 Astra Medium, Claude Opus 5.5 Medium). Existing saved files keep every value and prompt once for `buildTicketsAdvisor` the first time `/build-tickets` needs it.

## 1.4.3 (2026-12-03)

- **rafpot-reload**: now also updates active peer threads, running subagents, and the orchestrator thread itself in place via `t3_thread_configure` and `t3_thread_send` without losing work—idle peers switch silently, running workers pause at a safe point (committing WIP) before switching models and resuming, and downstream model changes (such as `review` or `design`) are steered mid-flight.

## 1.4.2 (2026-12-03)

- **rafpot-reload** (new): tell any running thread you changed your preferences—or run `/rafpot-reload`—and it re-reads `rafpot-preferences`, validates the updated targets, and adjusts upcoming dispatches and concurrency limits accordingly without interrupting in-flight workers.

## 1.4.1 (2026-12-03)

- **rafpot-update** (new): run `/rafpot-update` to check how your rafpot skills are installed, update them to the latest version across Claude Code, Codex and skills.sh, and clean up retired rafpot skills.
- **Release notes**: removed `docs/update-prompt.md` and the appended update prompt from GitHub release notes now that `/rafpot-update` handles updating.

## 1.4.0 (2026-12-03)

- **rafpot-preferences**: the orchestrator choice is split in two: one for `/build-tickets` (`buildTicketsOrchestrate`) and one for `/navigator` (`navigatorOrchestrate`). A saved `orchestrate` choice carries over to both, so nobody is asked again.
- **navigator**: the threads it opens for you (talk, design, prototype and user-task tickets) have their own model choice, `navigatorSession`, suggested Gemini 4 Neon High. It's asked for once, the first time navigator needs it. `session-model <model> <level>` overrides it for one run.
- **Updating with your agent**: paste [the update prompt](docs/update-prompt.md) into T3 Code or any coding agent. It checks how you installed and updates that, including removing renamed skills. Every release's notes now end with it.

## 1.3.1 (2026-12-01)

- **navigator**: when the thread isn't on your orchestrate model, it now stops before starting anything. Switch the thread's model and say **resume**, or just say **resume** to carry on with the current one. (build-tickets still warns and carries on.)
- **navigator**: every session it opens is told to load `design-in-paper` before drawing anything, and gets the Paper link and its own page, so a conversation that turns visual can draw straight away.

## 1.3.0 (2026-11-30)

- **research-panel** (new): research one problem with several models at once. Your thread starts a panel subagent, which sends the same brief to every model in your `research` list, merges their findings (agreements, conflicts checked against the sources, open questions) into `summary.md`, and reports one answer. Ask for one with `/research-panel <question>`, or let a thread start one by itself when a question it can't yet answer needs real investigation. One panel per problem.
- **rafpot-preferences** (renamed from `preferences`): the command is now `/rafpot-preferences`, so it doesn't clash with other packages' skills. Your saved choices stay where they were and carry over. It also has two new choices: the research orchestrator when **you** start a panel (`researchOrchestrate`, suggested Fable 5.2 High) and when **a thread** starts one by itself (`researchOrchestrateAuto`, suggested Opus 5.5 High).
- **If you installed with skills.sh**, run `npx skills add rafpot/skills` again (with `-g` if you installed globally) to get the two new skills, then `npx skills remove preferences` to remove the old copy. Plugin installs do this by themselves. This is a minor release despite the rename, because nothing you saved changes.
- **A narrated video guide for every skill** (about 2 minutes each, covering every command and option). They're linked from each skill's `README.md` and from the main README.
- **navigator**: each research ticket is handled by one research panel, which counts as one session. It no longer needs Matt's `research` skill.

## 1.2.0 (2026-11-30)

- **navigator** (new): runs a wayfinder map end to end. It charts the map from an idea or picks up an existing one, starts one session per ticket (peer threads for tickets that need you, 🚷 background subagents for research and agent tasks) on your chosen models, collects their reports, and is the only writer of the map.
- **preferences** (new): one place for which model does what (orchestrate, build, review, design, research) and how many builders and sessions run at once. Suggested options appear as clickable choices. Saved in `~/.config/rafpot-skills/preferences.json` through a small tested helper; your choices from `settings.json` are imported once, and that file is left untouched so older installs keep working.
- **design-in-paper** (new): how design work is done in Paper. The thread you talk to handles the link, the connection and the open file and runs pick-design; a drawing worker on your design model draws on its own page and returns a deck.
- **build-tickets**: models come from preferences; tickets labelled `paper` go to a design worker and are done when you approve the design, with no code review.
- **outside-review**: reviewers come from preferences; findings files are named by model and level.
- README rewritten as a guide: a link to the 2-minute narrated tour, "which skill do I use?", and for each skill what it does, when to use it and when not to, plus switching a build that's already under way.
- README: how to update each install route. Claude Code doesn't auto-update third-party marketplaces unless you turn it on (the README wrongly said it did).
- `SETTINGS.md` is gone (replaced by preferences). `/outside-review setup` and `/build-tickets setup` still work.

## 1.1.0 (2026-11-29)

- **build-tickets**: asks on first run how many builder subagents may run at once (1–5, suggested 5) and saves it as `maxBuilders` in `~/.config/rafpot-skills/settings.json`. `/build-tickets setup` changes it; `/build-tickets builders <n>` overrides it for one run. Existing settings files without it get the question once.

## 1.0.0 (2026-11-29)

First public release.

- **outside-review**: brief one or more outside models on the work just built, have each review it independently, then fix the material findings. Reviewers are chosen on first run and saved in `~/.config/rafpot-skills/settings.json`.
- **build-tickets**: build a ticket graph with up to 5 parallel builders; each builds test-first, self-reviews with `code-review`, and gets an outside review.
- **pick-design**: a local click-through page for choosing between design options drawn in Paper, with an optional native macOS window.
- **progress-report**: the work in a conversation as one progress bar.
