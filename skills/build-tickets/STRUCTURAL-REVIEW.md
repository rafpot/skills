# Structural review during a build

The orchestrator owns specialist selection, dispatch, evidence and triage. Use [the outside-review checklist](../outside-review/STRUCTURE.md) from the resolved installation for the triggers, examination and harm standard. Give its absolute path to builders and reviewers. Keep technical verification and structural outcomes separate.

## 1. Prevent parallel duplication

Before dispatch, record a short shared-work map in run context. Include the existing implementation or planned interface, one owning ticket, paths, consumers and readiness. For example, three screens restoring the same list position get one owner for restoration, with the other two consuming it. Add real `Blocked by` edges for consumers that need the owner's work. A planned manual check is another explicit graph node, with a source, required user evidence and dependent IDs. Only the user's confirmation releases that node. Preserve this map and open gates on handoff.

Reconcile this map with builder search results and newly introduced helpers. When an overlap appears mid-build, notify affected builders immediately using an available steering channel. Where a worker cannot notify its parent directly, it returns an early handoff with the shared need, paths and completed work. Coordinate ownership before continuing that part. Resume the original builder with updated pointers. Keep unrelated work going. Isolated worktrees cannot discover pending sibling changes through local search.

The orchestrator chooses whether to extend or replace an implementation. Get specialist input for uncertain trade-offs. Where a builder disputes a finding, send both arguments and code evidence to a fresh read-only advisor using `buildTicketsAdvisor`. Record the advisor's recommendation and the orchestrator's decision. Involve the user for real product or lasting architectural choices. Preserve explicit constraints.

Update shared architecture guidance once per meaningful change. The orchestrator coordinates a single writer before the batch is pinned. Link a short section describing the owner, contract, usage and exceptions from `AGENTS.md` or the equivalent. Use the project's existing docs where possible. Avoid parallel edits and catalogues of every helper.

## 2. Run a specialist

**Before merging** inspect the final diff in the builder checkout against each trigger in `STRUCTURE.md`. Check the actual review base against the integration branch with `git merge-base`. Record a concrete reason for routine changes. Any trigger or credible escalation requires a specialist before merge. A regular review by the same model never substitutes for this task.

**At each batch** compare `startSha` with `checkSha`, including recurring source and spec growth. Look beyond the last five merges. Check related earlier and pending siblings, not just files that now cross a threshold. Run the specialist alongside technical checks on the pinned commit. Give it previous findings and focus on interactions, new changes and accumulated harm.

**Reuse once** when the batch contains one already reviewed ticket, the reviewed base equals the batch base, the integrated tree is identical and the run-wide and sibling context examined by the specialist is still current. Confirm the context explicitly. Use `pass <checked-sha> --reuse`. A new consumer, changed plan, conflict edit, earlier baseline, repair or second ticket requires a fresh batch report. Reuse never skips technical checks.

For each specialist launch a new `delegate_task` (role `review`, shared checkout, async) using the first configured structural target. Pass the independent task in `STRUCTURE.md`, the actual worktree, project context, fixed SHAs, run ID, ticket set, review round and a unique absolute output path in `reportsDir` from the batch helper. Include queue rules and targeted checks only. Follow T3's completion instructions. Never poll. Only quota or rate-limit failures permit advancing through the approved `structuralReview` chain. Record attempts and blockers. Missing, malformed or stale evidence, crashes and exhausted fallbacks cannot count as a pass. Keep the affected work pending.

### Evidence contract

The delegate writes **one JSON file per review**, including clean reviews, outside the working tree. Supply all identifiers. Replace placeholders with the exact values, using full Git SHAs and string ticket IDs.

```json
{
  "run": "<run>",
  "scope": "batch",
  "tickets": ["42", "43"],
  "base": "<base-sha>",
  "head": "<checked-sha>",
  "reviewer": "<actual model and level>",
  "round": 1,
  "checked": ["List state in both views and the shared navigation helper", "Cumulative growth of list tests since startSha"],
  "summary": "Both views now implement restoration. One shared helper would remove the divergent behaviour.",
  "holds": [
    {"ticket": "43", "round": 1, "reason": "S-1. views/search.ts:31 resets selection while views/results.ts:52 restores it. Reuse the existing helper in search and test both entry points. One import replaces two separate rules."}
  ]
}
```

- **Ticket** — `scope` is `ticket`, a single ticket ID, the merge base and exact builder tip. Give the reviewer the cumulative run context too. The tip must land by fast-forward or as the second parent of a normal merge. Require `holds: []` before merge. Keep reports outside Git so recording findings leaves the reviewed code unchanged.
- **Batch** — `scope` is `batch`, the exact pending set, previous technical `base` and pinned `checkSha`. Each affected ticket appears once in `holds` with all its reasons and its own round. The report round is the highest across the reviewed work. A hold without an explicit round inherits that number. List only affected pending IDs. For harm spanning older work, assign the consolidation to the current owner, reference earlier callers and coordinate fixes across them. Include all affected pending consumers. Use `holds: []` for a clean result.
- Record evidence for S findings, decisions and unchanged debt in `summary`, `checked` and hold reasons. Review the contents yourself against the actual diff and delegate identity. The helper validates scope and freshness, stores the report snapshot and cannot attest to review quality. If the advisor rejects a reported blocker on evidence, retain the original report and record the reason and ruling alongside the adjudicated outcome. Never invent a review or erase disagreement.

## 3. Close or repair

**Before merge**, route confirmed blockers straight back to the original builder with the affected paths, failing example, required outcome and remaining review budget. Require a fresh focused specialist recheck of the corrected tip. Keep unrelated builders and merges going. Re-evaluate triggers after ordinary fixes.

**After integration**, technical failures keep the entire batch pending under the normal recovery rules. When technical checks pass, record the exact batch report even if it lists structural holds. Close only `lastVerified` IDs. Keep `held` tickets open, their worktrees available and dependent tickets blocked. Independent tickets can now merge. Track dependencies on held code explicitly, since it is present in the technically checked tree. Never ship with open holds.

Send each held issue to its original builder. Assign one owner across affected tickets and coordinate consumers. Use a focused replacement if the original builder or a previous worktree is unavailable. Update against the latest technical base, fix the demonstrated harm and run targeted checks. Flush other pending tickets before merging the repair. Immediately run `repair <held-id> [<held-id> …]` to pin its new integration commit. Re-run required technical verification and a fresh, focused batch specialist on the revised range and listed IDs. Only a checked pass with cleared holds releases them.

**Three rounds total for the same work.** Initial ordinary, specialist and interaction checks of the same revision share a round. A review of a fix advances the round across roles. Carry the highest relevant round into the report, including reviews of technical repairs. Keep unrelated repairs separate if their budgets differ. Never grant a new three rounds per model, stage or role. The technical retry counter governs failed commands separately and grants no extra review rounds. At round three escalate unresolved findings to the orchestrator and independent advisor. Keep unresolved work held and surface the concrete decision needed. Never count reaching the cap as approval.

Only if the escalation **overturns** a round-three finding on already verified code, record the independent ruling, its source and evidence with `adjudicate <held-id> <current-checked-base-sha> "<ruling>"`. Use a clean technical baseline with no pending batch. Close only the returned ID and include the decision in the report. This cannot approve a new patch or waive unresolved harm.
