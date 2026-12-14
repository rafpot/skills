# Structural review

Use this checklist for every ordinary review and the separate specialist task. In a ticket run, the **orchestrator** owns the decision, dispatch and outcome. Standalone, the **calling thread** applies the same rules. Never let a builder's brief narrow the review.

## When to call the specialist

Record the actual base and head and check the diff against **each** trigger. One match requires a fresh specialist. Include the trigger and paths in the task. The caller records a specific reason when none apply. An ordinary reviewer can escalate a missed trigger.

- A new layout or behaviour mode on a shared component.
- A second implementation of an existing business flow, rule or interaction.
- A change in behaviour of a shared test helper, fixture setup or default navigation.
- A new reusable abstraction or architectural pattern.
- Substantial growth of an already unusually large component, module, function or test suite, including incremental growth since the start of this run.
- Changes to shared state, data contracts or infrastructure.

A typo or local restyle alone needs no individual specialist. Apply explicit project limits. Otherwise compare size and growth with peers, excluding generated files, static data and fixture bulk. Name the responsibilities added. No universal line or prop cap. Size warrants inspection and cannot by itself justify splitting code.

In a build, also review the integrated batch for interactions and cumulative drift. Reuse a single ticket's report only under the exact conditions in the build instructions. For standalone work apply the triggers once at the pinned revision and again to any new risk introduced by fixes.

## Independent task

Launch a **new** review delegate on the active `structuralReview` target, even if that model already has a regular review role. Supply this file, the absolute checkout, fixed base and head, relevant plan and user decisions, project conventions, ticket IDs, known owners, existing and planned consumers, plus the assigned output path. For builds include the initial run SHA, siblings, any pending shared work, run ID and targeted check rules. Give the specialist its own task. It may question every implementation choice. Respect explicit user requirements and recorded product decisions. A requirement for two entry points leaves open whether they share a rule.

Read entire changed source and test files, their callers, earlier implementations and related helpers. Search the repository independently. Check sibling work and relevant upcoming tickets. For batch review use previous findings to focus on interactions, cumulative growth and unexamined changes. Compare `git diff --numstat <startSha> <head>` with this batch, then inspect recurring files, including tests, for new responsibilities, repeated modes and drift. For a recheck read the prior finding, the fix and its affected callers. No broad new review of unchanged decisions. Never edit product files, run comprehensive suites in a build, delegate or write anything except the assigned report.

## Checklist

1. **Shared behaviour.** Trace the same user action across entry points, including wording, permissions, state transitions and failure paths. Consolidate rules that must change together when the second copy appears. Similar-looking controls may evolve independently. Require real or explicitly planned consumers for a general abstraction.
2. **Responsibilities.** Examine flags, combinations of props, independent screens and growth across siblings. Require a rationale for a new mode and compare with composition or a smaller shared core. Consider reducing complexity by deleting unnecessary layers, configuration, redundant state or speculative code.
3. **Tests.** Follow helpers through to the view actually exercised. Require equivalent or stronger coverage for any displaced path. For a changed default, require at least one test exercising it without a switch, override or setup shortcut, even if the helper itself stayed unchanged. Flag weakening as blocking.
4. **Design system.** Where one exists, match token meaning as well as appearance, check repeated raw values and verify the roles in relevant themes. This includes visual-only work.
5. **Discoverability.** Check that significant shared patterns have a concise source of truth linked from `AGENTS.md` or the project's equivalent. Give the orchestrator the owner, interface and examples that subsequent builders need.

## Decisions and evidence

**S — structural blocker.** Name the harm this work introduces or worsens, cite files and lines, and show the concrete maintenance failure, coverage loss or broken project rule. Compare the smallest effective change with leaving it alone, including complexity added and why the benefit is worth it. Passing tests do not settle this question. A signal, aesthetic preference or hypothetical future use alone is insufficient.

Example — two screens format the same approval result differently because both compute the same business rule. Cite both implementations and the diverging case. Share the rule and test both entry points. Keep unrelated layouts separate.

**Report only.** Record genuine unrelated pre-existing structural debt in the findings. No cleanup issue, automatic work or follow-up for it. Drop speculative suggestions. Existing behaviour, data or security defects still follow ordinary triage.

Standalone, use the Markdown findings format with a distinct `-structural-r<round>` suffix. During builds, write **one JSON report** in the supplied Git-private directory using the format in the build instructions. State what was actually examined even on a clean result. Missing evidence, unresolved structural harm and exhausted quota never count as approval.
