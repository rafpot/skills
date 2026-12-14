---
name: outside-review
description: Get independent correctness and structural reviews of this chat's work and resolve material findings. Needs T3 Code.
disable-model-invocation: true
argument-hint: "[setup | <model> <level>, …] [structural <model> <level>, …]"
---

An outside review of the work this chat just built, usually the last ticket or feature. Ordinary reviewers share a brief and write independent findings. Significant work also gets a separate structural review. You then sort every finding from every file and fix the **material** ones. The brief carries what only this chat knows: what was decided, what was retired, and where the risk sits.

This skill needs T3 Code (`orchestrator_capabilities` and `delegate_task`) and the `rafpot-preferences` skill from the same package. The files it uses sit beside this `SKILL.md`: `BRIEF-TEMPLATE.md`, `example-findings.md` and [STRUCTURE.md](STRUCTURE.md). Read the structural checklist before classification.

## 0. Resolve the reviewers

Resolve ordinary reviewers below. An optional `structural <model> <level>, …` overrides only the specialist order for this run.

- **Reviewers supplied** by the command or a builder's brief take precedence for this run.
- **`setup`** opens the browser editor for `review` and `structuralReview` together. Wait for Save or Done before continuing.
- **Otherwise** look up `review` only if no reviewers were supplied. Resolve `structuralReview` the same way only when a standalone review needs the specialist.

For settings, call the Skill tool for `rafpot-skills:rafpot-preferences` (or `rafpot-preferences`). Outside explicit setup, open the browser editor only for missing or invalid required settings and wait for confirmation. Only the thread talking to the user may open it. Builders and other background agents report a blocker to the parent instead.

Turn each reviewer into a `delegate_task` target as `rafpot-preferences` describes, and check each is available. The result is one or more reviewers, each with a model, a level and a resolved provider instance.

Each reviewer gets a **slug**, its model id and level (for example `gpt-6.2-sol-xhigh`), which names its findings file and prefixes its finding IDs.

For **standalone** work, evaluate every [trigger](STRUCTURE.md) on the actual diff in step 1. Record why each applies or is absent. On any match, explicit request or reviewer escalation, resolve `structuralReview` through the same preference workflow and launch the specialist in step 3. In **build-tickets** the orchestrator owns the specialist and the final triage. Builders pass the checklist to ordinary reviewers, report triggers and S findings and never launch a second specialist themselves.

## Material

A finding is **material** when one of these holds:

- a real user of this product would plausibly hit it in normal use;
- it loses or corrupts data;
- it lets someone do or see what they shouldn't.
- it demonstrates structural harm introduced or worsened by this work under [STRUCTURE.md](STRUCTURE.md), including lost coverage. Classify as **S** even when behaviour passes today.

For behaviour, judge by who really uses the product and how many of them there are. A reviewer's P1 or P2 is its opinion; whether a finding is material is your call. A correct finding can be immaterial: a theoretical race, synthetic or extreme inputs nobody produces (such as multi-megabyte text fields or contrived clock jumps), browser-fallback or visual polish on a path that already fails safely, or speculative test/spec hygiene. When reviewers rank the same issue differently, that doesn't decide anything. Apply the material bar yourself.

**A `Leave` is closed and forgotten.** Never file a follow-up ticket for an immaterial finding "just in case".

## 1. Pin the work

- Find the commits this chat produced, and the **base**: the commit before the first of them. Confirm `git diff <base>...HEAD` is non-empty. Commit any of this chat's uncommitted work first, staging its files by path.
- Note the ticket(s) (`#N`), spec, plan sections and ADRs the work implemented.
- Standalone, run the repo's checks fresh (type check, lint, tests, build) and record their counts. In build-tickets follow the assigned check plan throughout, including after fixes. Run only targeted checks in the queue and record comprehensive batch checks as pending.
- Record the existing implementations searched, actual owners and intended consumers. Include previous decisions with sources and explain any new shared mode. Search for unmentioned alternatives.

## 2. Write the brief

Write `docs/review/<YYYY-MM-DD>-<slug>-review-brief.md`, using today's date and a `<slug>` that names the work. Each reviewer's findings file is the same path ending `-<reviewer slug>-review-findings.md` in place of `-review-brief.md`.

Start from [BRIEF-TEMPLATE.md](BRIEF-TEMPLATE.md) every time. Import relevant sourced facts from earlier briefs, leaving their old severity rules and exemptions behind. The reply format is the shape of the findings file; [example-findings.md](example-findings.md) shows a good result.

The brief is shared by the ordinary reviewers, so it must not name a single findings path. Its reply section tells each reviewer to write to the path its task names.

The brief is done when a reviewer with no access to this chat could:

- pin the exact range and its commits;
- find every source of truth (ticket, spec, plan sections, legacy reference, conventions, ADRs);
- distinguish explicit user/spec constraints from challengeable builder choices, including claims that two separate implementations are necessary;
- see where to look hardest: the guarantees, races, limits and edge cases this work carries;
- name the product's real users and how many there are, and rank by the material bar. Take section 5 of [BRIEF-TEMPLATE.md](BRIEF-TEMPLATE.md) as the brief's severity section, also when you start from an older brief;
- write the findings file in the reply format.

Commit the brief: `docs: review brief for <work> (#N)`.

## 3. Hand it to the reviewers

Pin the exact reviewed head. Make one fresh `delegate_task` per ordinary reviewer in parallel. For any required standalone specialist use the same call format with the **independent task** from [STRUCTURE.md](STRUCTURE.md), its own role-specific findings path and the project context. Launch it alongside ordinary reviewers when known up front. A later escalation still requires a completed report before approval. Each call uses:

- `target`: `{ "providerInstanceId": <resolved>, "model": <model>, "options": { <the model's level option>: <level> } }`, exactly as resolved in step 0, with nothing else in `options`;
- `role`: `"review"`, `mode`: `"async"`, `runtimeMode`: `"full-access"` (they run tests; the brief's ground rules keep them read-only);
- `title`: `<Model name> review: <work>`;
- Ordinary `task`: "Read the review brief at `<absolute brief path>` and follow it exactly. The worktree is `<absolute repo path>`. Write your findings to `<absolute findings path for this reviewer>`. Do not read or write any other reviewer's findings file. End by replying with that path and your count per severity."

Tell the user which reviews are running, then end the turn. Each reviewer's completion wakes this thread. Until every reviewer has finished, note who has and end the turn again.

- **Specialist failure.** Follow the approved ordered quota chain from `rafpot-preferences`. Record each attempt. Hold affected work on exhaustion, missing evidence or other failure. A completed ordinary review cannot replace this report.
- **Ordinary quota or rate-limit failure:** if a reviewer fails due to quota/rate limits and at least one other reviewer completed, **never** create a post-merge "owed review" backlog. On routine or standard work, proceed with the remaining reviewer(s) and note the skipped reviewer in the report. On high-risk work (auth/permissions, security/crypto, payments, DB schema/migrations, data deletion/retention, sync/concurrency, or public API contracts), report it to the user (or to the orchestrator when running as a builder) to decide whether to wait/rerun or accept the remaining review(s).
- **Other ordinary failures:** a reviewer that crashes, is cancelled, or finishes without writing its findings file is reported to the user (ask whether to rerun it or continue with the findings that exist; as a builder, report a blocker).

## 4. Act on the findings

Read every findings file in full. Merge them into one list. Where reviewers report the same defect, treat it as one finding and cite every ID (for example `gpt-6.2-sol:P1-1 / gemini-4-neon:P2-3`). Agreement between reviewers is evidence, not proof. With a single reviewer, its list is the merged list. Then sort every finding (S, P1, P2, P3 and each "Question for the authors"):

- **Structural fix** (S). Consolidate demonstrated duplication or simplify the affected responsibilities within this work. Record harm, evidence, scope, trade-off and resolution. Require equivalent or stronger test coverage. Builders forward every S and proposed response to the orchestrator for independent triage. In standalone reviews resolve it here. A builder preference, green tests or a later cleanup ticket cannot waive a blocker.
- **Report only** for unrelated existing structural debt. Keep it in the findings without an issue or extra work.
- **Fix**: the finding is material and in-scope, and the fix restores what the spec, plan, ticket, legacy reference or a standing decision already says. No new direction. Fix it, with a regression test where the finding names a scenario.
- **Leave**: the finding is correct but immaterial (synthetic/extreme inputs, theoretical races, polish on a path that already fails safely). Note in one line why nobody would meet it; no code change and **never file a ticket**.
- **Decline**: the finding contradicts an explicit requirement or approved decision, doesn't reproduce, or is **already covered by another planned ticket** (cite its ticket ID). Note why; no code change and no new ticket.
- **Follow-up**: the finding is real and material, but **out of scope** for this ticket or batch (a pre-existing defect in untouched code, a non-blocking P2 elsewhere, a pre-existing test flake, or a spec/invariant gap outside this ticket's contract) and does **not** block this work as a P1. Note its root cause, file/location, and—if it violates an approved spec line, another ticket's acceptance criterion, or an established invariant—quote that source with the triggering scenario (expected vs. actual). Never classify routine out-of-scope discoveries as `Steer`, never ask whether something "would be nice to improve", and when running as a builder never file tracker issues directly—hand the evidence back in your report.
- **Steer**: strictly **in-scope direction choices**—changing this work's spec or plan behaviour, overturning an approved decision, trading one product behaviour against another, resolving conflicting reviewer fixes on this work, or an out-of-scope **P1** that directly blocks this work. The reviewers' open questions land here only when they affect this work and the sources don't already answer them.

Choose the smallest effective fix. For S this can span the affected implementations and callers when a local patch would perpetuate the problem. Push back freely. When a finding asks for more than its sources call for, decline it with the reason, or treat the extra as a steer, rather than widening the change.

Make every **fix** without asking the user. When there are **steer** findings, run a short grilling session on those findings alone. Call the Skill tool twice: first for `grilling`, then for `domain-modeling`. Use the plugin-namespaced names `mattpocock-skills:grilling` and `mattpocock-skills:domain-modeling` when your skill list shows them. These come from [Matt Pocock's skills](https://github.com/mattpocock/skills); if they're missing, ask the steer questions directly instead. Keep it to one round if you can, with each question naming the finding and your recommended direction. Once the user has decided, implement the decisions.

Step 4 is done when:

- every finding has an outcome, including report-only debt and S findings forwarded to the build orchestrator;
- the plan and docs describe the code as it now stands;
- the assigned checks from step 1 pass again.

Commit: `fix: act on the external review of #N`, staging files by path.

## 5. Decide on another round

One initial round covers all reviewers of the same work. A fresh, focused specialist recheck is mandatory after a structural fix, including one raised by an ordinary reviewer. Apply the trigger checklist to any newly significant changes. During a build, hand these rechecks and rounds used back to the orchestrator.

- **Hard cap of three rounds.** Share the budget across ordinary, structural and repair reviews of the same work. A review of a fix consumes the next round. Never restart the counter for another role. Escalate remaining blockers at the cap.
- Repeat the ordinary review in round 2 or 3 only when a fix from step 4 was itself risky: it changed auth/permissions, security/crypto, what gets deleted, the schema/migrations, sync/concurrency, or a design decision. Then repeat steps 1 to 4 over the fix commits alone, with a brief that points to this one, and with the same reviewers. A small non-structural fix with its own test needs no additional ordinary review.
- **No follow-up chains:** fixes from round 2 or round 3 must never spawn active-run tickets unless a finding is a genuine P1 (blocks this work, normal-use crash, data loss/corruption, or security/auth bug).

Finish only when all required evidence is present and all material in-scope findings are resolved. At the cap report any unresolved work as blocked. In a build, return it for orchestrator and advisor adjudication.

## 6. Report

Tell the user, one line per merged finding: its ID(s), which reviewer(s) raised it, its outcome (`Structural fix`, `Report only`, `Fix`, `Leave`, `Decline`, `Follow-up`, or `Steer`), and for leaves, declines and follow-ups the reason or root cause. Then:

- the count per reviewer (noting any reviewer skipped due to quota/rate limits);
- how many findings more than one reviewer raised;
- how many rounds ran, the structural trigger decision, actual specialist attempts and any outstanding holds;
- which commits the reviewers haven't seen;
- any `Follow-up` items (root cause, location, and quoted spec/invariant evidence if applicable);
- the check counts;
- the commit.
