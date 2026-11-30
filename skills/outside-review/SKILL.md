---
name: outside-review
description: Brief one or more outside models (your review models from rafpot-preferences) on the work just built in this chat, have each review it independently, then act on their combined findings. Needs T3 Code.
disable-model-invocation: true
argument-hint: "[setup | <model> <level>, …]"
---

An outside review of the work this chat just built, usually the last ticket or feature. You write one **brief**. Each chosen reviewer reviews against it independently and writes its own **findings** file. You then sort every finding from every file and fix the **material** ones. The brief carries what only this chat knows: what was decided, what was retired, and where the risk sits.

This skill needs T3 Code (`orchestrator_capabilities` and `delegate_task`) and the `rafpot-preferences` skill from the same package. The files it uses sit beside this `SKILL.md`: `BRIEF-TEMPLATE.md` and `example-findings.md`.

## 0. Resolve the reviewers

The arguments to this skill are `setup`, a list of reviewer models with levels (for this run only, never saved), or nothing.

- **Reviewers were given** (typed with the command, or written into a builder's brief): use exactly those.
- **`setup`:** change the saved `review` models with `rafpot-preferences` (its Edit role), then use them.
- **Otherwise:** get `review` from `rafpot-preferences` (its Lookup role). If it's missing and the user is talking to this thread, fill it with `rafpot-preferences`' Edit role. If you're a builder or any thread the user isn't talking to, never ask: report a blocker instead.

Turn each reviewer into a `delegate_task` target as `rafpot-preferences` describes, and check each is available. The result is one or more reviewers, each with a model, a level and a resolved provider instance.

Each reviewer gets a **slug**, its model id and level (for example `gpt-6.2-sol-xhigh`), which names its findings file and prefixes its finding IDs.

## Material

The reviewers are for important bugs. A finding is **material** when one of these holds:

- a real user of this product would plausibly hit it in normal use;
- it loses or corrupts data;
- it lets someone do or see what they shouldn't.

Judge by who really uses the product and how many of them there are. A reviewer's P1 or P2 is its opinion; whether a finding is material is your call. A correct finding can be immaterial: a theoretical race, an input nobody produces, polish on a path that already fails safely. When reviewers rank the same issue differently, that doesn't decide anything. Apply the material bar yourself.

## 1. Pin the work

- Find the commits this chat produced, and the **base**: the commit before the first of them. Confirm `git diff <base>...HEAD` is non-empty. Commit any of this chat's uncommitted work first, staging its files by path.
- Note the ticket(s) (`#N`), spec, plan sections and ADRs the work implemented.
- Run the repo's checks fresh (type check, lint, tests, build) and record their counts.

## 2. Write the brief

Write `docs/review/<YYYY-MM-DD>-<slug>-review-brief.md`, using today's date and a `<slug>` that names the work. Each reviewer's findings file is the same path ending `-<reviewer slug>-review-findings.md` in place of `-review-brief.md`.

Start from the newest `*-review-brief.md` in `docs/review/`: carry over its standing decisions, ground rules, severity and reply format, refreshing whatever has changed. With no earlier brief, use [BRIEF-TEMPLATE.md](BRIEF-TEMPLATE.md). The reply format is the shape of the findings file; [example-findings.md](example-findings.md) shows a good result.

The brief is shared by every reviewer, so it must not name a single findings path. Its reply section tells each reviewer to write to the path its task names.

The brief is done when a reviewer with no access to this chat could:

- pin the exact range and its commits;
- find every source of truth (ticket, spec, plan sections, legacy reference, conventions, ADRs);
- tell a defect from a **decision**: every choice made in this chat, every behaviour deliberately retired or deferred, and every open question already put to the user. Each is listed so it's raised only if it breaks the spec or ticket;
- see where to look hardest: the guarantees, races, limits and edge cases this work carries;
- name the product's real users and how many there are, and rank by the material bar. Take section 5 of [BRIEF-TEMPLATE.md](BRIEF-TEMPLATE.md) as the brief's severity section, also when you start from an older brief;
- write the findings file in the reply format.

Commit the brief: `docs: review brief for <work> (#N)`.

## 3. Hand it to the reviewers

Make one `delegate_task` call per reviewer, all in the same turn so the reviews run in parallel. Each call uses:

- `target`: `{ "providerInstanceId": <resolved>, "model": <model>, "options": { <the model's level option>: <level> } }`, exactly as resolved in step 0, with nothing else in `options`;
- `role`: `"review"`, `mode`: `"async"`, `runtimeMode`: `"full-access"` (they run tests; the brief's ground rules keep them read-only);
- `title`: `<Model name> review: <work>`;
- `task`: "Read the review brief at `<absolute brief path>` and follow it exactly. The worktree is `<absolute repo path>`. Write your findings to `<absolute findings path for this reviewer>`. Do not read or write any other reviewer's findings file. End by replying with that path and your count per severity."

Tell the user which reviews are running, then end the turn. Each reviewer's completion wakes this thread. Until every reviewer has finished, note who has and end the turn again. A reviewer that fails, is cancelled, or finishes without writing its file is reported to the user. Ask whether to rerun it or continue with the findings that exist.

## 4. Act on the findings

Read every findings file in full. Merge them into one list. Where reviewers report the same defect, treat it as one finding and cite every ID (for example `gpt-6.2-sol:P1-1 / gemini-4-neon:P2-3`). Agreement between reviewers is evidence, not proof. With a single reviewer, its list is the merged list. Then sort every finding (P1, P2, P3 and each "Question for the authors"):

- **Fix**: the finding is material, and the fix restores what the spec, plan, ticket, legacy reference or a standing decision already says. No new direction. Fix it, with a regression test where the finding names a scenario.
- **Leave**: the finding is correct but immaterial. Note in one line why nobody would meet it; no code change.
- **Decline**: the finding contradicts a recorded decision, or doesn't reproduce. Note why; no code change.
- **Steer**: acting on it means choosing a new direction. That covers changing spec or plan behaviour, overturning a decision, trading one product behaviour against another, and pulling in another ticket's scope. The reviewers' open questions land here unless the sources already answer them. When reviewers recommend conflicting fixes for the same finding, that's a steer too, unless the sources settle it.

Make each fix **minimal**: the smallest change that satisfies its finding, touching only what the finding names. Push back freely. When a finding asks for more than its sources call for, decline it with the reason, or treat the extra as a steer, rather than widening the change.

Make every **fix** without asking the user. When there are **steer** findings, run a short grilling session on those findings alone. Call the Skill tool twice: first for `grilling`, then for `domain-modeling`. Use the plugin-namespaced names `mattpocock-skills:grilling` and `mattpocock-skills:domain-modeling` when your skill list shows them. These come from [Matt Pocock's skills](https://github.com/mattpocock/skills); if they're missing, ask the steer questions directly instead. Keep it to one round if you can, with each question naming the finding and your recommended direction. Once the user has decided, implement the decisions.

Step 4 is done when:

- every finding from every file has an outcome: fixed, left, declined, or decided and implemented;
- the plan and docs describe the code as it now stands;
- the checks from step 1 pass again.

Commit: `fix: act on the external review of #N`, staging files by path.

## 5. Decide on another round

One round is the default. Whether to run another is your decision, without asking the user.

Run another only when a fix from step 4 was itself risky: it changed who may do what, what gets deleted, the schema, or a design decision. Then repeat steps 1 to 4 over the fix commits alone, with a brief that points to this one, and with the same reviewers. A small fix with its own test is finished as it stands.

The review is finished when every material finding is fixed, whether or not a reviewer would find more.

## 6. Report

Tell the user, one line per merged finding: its ID(s), which reviewer(s) raised it, its outcome, and for leaves and declines the reason. Then:

- the count per reviewer;
- how many findings more than one reviewer raised;
- how many rounds ran;
- which commits the reviewers haven't seen;
- the check counts;
- the commit.
