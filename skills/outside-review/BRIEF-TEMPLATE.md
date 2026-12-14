# Review brief: <work> (#N)

Written <date> for <N> independent reviewing model(s) (<model names>), each working alone. Find real problems in this batch, ranked S, P1 or P2
and optionally P3, and reply with your own Markdown file in the format at the end.

## 1. Context in brief

<Two lines: what the app is, what this batch does.>

**Who uses it:** <the product's real users and how many they are, e.g. an invite-only group of at most 500 friends>

- **Spec / plan / ticket:** <paths and sections; `gh issue view N --comments`>
- **Reference behaviour:** <legacy files or prior implementation, if any>
- **Conventions:** `AGENTS.md`, `CONTEXT.md`, ADRs <numbers>
- **Worktree:** <absolute path>, branch <branch>

**User and spec requirements.** <Cite each explicit requirement, approved retirement, deferral and applicable ADR. Preserve those constraints. List outstanding product questions separately.>

**Builder choices open to challenge.** <List approaches, trade-offs, reasons for new modes and rejected alternatives. Check each independently against existing implementations and siblings.>

**Reuse and ownership.** <What was searched, paths found, what is shared or intentionally separate, who owns each change, known consumers and any new shared patterns. Include the structural trigger assessment.>

## 2. What to review

```sh
git -C "<worktree>" log <base>..HEAD --oneline
git -C "<worktree>" diff <base>...HEAD -- . <exclusions for generated files and lockfiles>
```

| Commit | What |
| --- | --- |
| `<sha>` | <summary> |

**Checks at HEAD:** <checks run and their results. For build-tickets, distinguish targeted checks from pending batch checks.>

<Any manual or deployed checks done, and what they showed.>

## 3. Where to look hardest

1. <guarantee, race, limit or edge case, with the files involved>

Also apply the structural checklist at <absolute STRUCTURE.md path>. Search independently beyond these suggestions. Verify the actual default path in tests, token roles where applicable and cumulative changes to responsibilities across siblings. Flag any missed specialist trigger.

## 4. Ground rules

- **Read-only.** Don't edit, commit, push or comment on GitHub. Don't run deploys or anything that
  calls a live external service.
- You may run <permitted checks>, `git` and `gh issue view`. <When called from build-tickets, give the exact queue path and run ID for focused checks only. Read files and inspect diffs directly.>
- Cite file and line for every code finding, and quote the plan, spec, ticket or reference file for
  every behaviour finding.

## 5. Severity

Rank by what happens in practice, for the users named in section 1.

- **S — structural blocker.** Demonstrate new or worsened structural harm. Include paths, overlapping owners or rules, impact, the smallest effective solution, its cost and why it pays off. Lost test coverage counts. Record unrelated inherited debt separately as report only.
- **P1:** material. One of these holds: a real user would plausibly hit it in normal use, such as
  wrong behaviour, a broken guarantee from the spec or ticket, or behaviour changed from the
  reference without a decision; it loses or corrupts data; it lets someone do or see what they
  shouldn't. Give the steps a real user would take to meet it. Must be fixed before the next batch.
- **P2:** a real defect with limited reach, a documented standard broken, a missing test for a
  guarantee, or misleading docs. Should be fixed soon.
- **P3 (optional):** one line each. A theoretical race, synthetic or extreme inputs nobody produces
  (such as multi-megabyte text fields or contrived clock jumps), polish on a path that already fails
  safely, clarity, naming, small simplifications.

Start with the diff in section 2. Inspect the whole changed files and related implementations. Prior behavioural defects belong in P2 or P3 unless they block this work, lose data or open a security hole. On a clean review list the checks and evidence under “Checked and fine”.

## 6. Reply format

Write your findings to the path named in your task (one file per reviewer; don't read any other reviewer's file):

```md
# Review findings: <work> (#N)

Reviewer: <model>, <date>. Reviewed: <base>...<HEAD sha>.

## Summary
<3–5 sentences: verdict, count per severity, the most important issue.>

## Structural review
- <S-1, location, concrete harm, evidence, proposed change and cost/benefit>
- <unchanged debt, report only>
- <escalations and reasons, if any>

## P1
### P1-1 <short title>
- **Where:** <file:line, commit, or doc section>
- **What's wrong:** <the defect, concretely>
- **Scenario:** <inputs/state → wrong outcome>
- **Evidence:** <what you ran or read; quote it>
- **Suggested fix:** <smallest fix>

## P2
### P2-1 …

## P3 (optional)
- <one line each>

## Checked and fine
- <areas examined and found sound>

## Questions for the authors
- <anything you couldn't decide without more context>
```
