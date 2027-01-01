---
name: research-panel
description: Research one problem with several models at once. A panel subagent sends the same brief to every research model, merges their findings and reports one answer. Use when the user asks for a research panel or multi-model research, or when a thread the user is talking to hits an open question that needs real investigation. Needs T3 Code.
argument-hint: "[lead <model> <level>] [models <model> <level>, …:] <question>"
---

# Research panel

A **panel** answers one problem. Your thread starts it as a subagent and keeps working. The panel writes one brief, sends it to one **researcher** per research model, merges their findings and reports one answer back to you:

```
your thread ─→ panel (one per problem) ─→ researcher · researcher · researcher
```

Needs T3 Code (`orchestrator_capabilities`, `delegate_task`) and `rafpot-preferences` from the same package. The panel's own instructions are in [PANEL.md](PANEL.md), beside this `SKILL.md`. You hand the panel its absolute path; read it yourself only when you're the panel.

## Who starts panels

Only a thread the user is talking to, `navigator` or the `review-codebase` coordinator. A builder or other background subagent does its own quick research or reports a blocker to its parent instead.

**Review-codebase mode** applies only to a prepared area from that skill. Each area is one panel. Use the supplied lead and reviewer targets, numbered folder, `review-1`, `review-2`, … labels and scope. Skip general research selection and setup. Dispatch the coordinator's current group via step 4 with shared isolation. Include “Review-codebase mode”, the supplied absolute `AREA.md` path, `context.md` path, project root and area brief in each lead's task. The lead follows `PANEL.md` with the supplied area instructions and may start the specified reviewers. The coordinator handles announcements, remaining areas and final reporting.

There are two ways a panel starts, and they decide which orchestrator model it runs on:

- **The user started it**: they ran `/research-panel`, or asked in their own words for a research panel. Always start one. Its orchestrator is `researchOrchestrate`.
- **The thread started it by itself**: start one only when **all three** hold. Its orchestrator is `researchOrchestrateAuto`. navigator's research tickets count as this.
  1. **Unanswered.** No `summary.md` from an earlier panel, no findings file and nothing in this conversation answers it.
  2. **Real investigation.** It needs more than a few minutes of reading code, docs or data, or one model getting it wrong would be costly.
  3. **The work depends on it.** It's a question the next decision or change hangs on.

A follow-up such as "explain again why it was slow" fails test 1: answer it from the existing `summary.md`.

## 1. Split into problems

One panel per **distinct problem**. A request holding two problems ("why is it slow" and "why does it show errors when it looks fine") gets two panels, each with its own folder and summary, running in parallel.

## 2. Resolve the models

- **Orchestrator:** `researchOrchestrate` or `researchOrchestrateAuto`, as above. `lead <model> <level>` typed with the command overrides it for this run.
- **Researchers:** the `research` list. `models <model> <level>, …:` typed with the command overrides it for this run.

Keep models supplied for this run, including those resolved by `navigator`. For the remaining choices call the Skill tool for `rafpot-skills:rafpot-preferences` (or `rafpot-preferences`). Look up only the researchers and the lead for this type of panel. The thread talking to the user opens one browser editor for any missing or invalid required settings and waits for confirmation. Background agents report blockers to their parent. Resolve each `delegate_task` target and check availability before dispatch. An unavailable model stops the run with a message naming it.

## 3. Write each panel's scope

The panel and its researchers can't ask anyone anything, so the scope is **self-contained**. Someone with no access to this conversation could start work from it. It holds:

- **The question(s)**, and the decision or change the answer feeds.
- **What's known and ruled out**, with evidence, so researchers don't repeat it.
- **Where to look:** files, docs, URLs, data sources, logs, the environment (for example "the dev deployment").
- **Boundaries:** researchers are read-only by default (see PANEL.md). Add anything the user explicitly allowed beyond that, in their words.
- **The folder:** `docs/research/<YYYY-MM-DD>-<topic-slug>/` under the project root, or the place this repo already keeps research notes. Give its absolute path.

## 4. Announce and dispatch

Post one line before dispatching: the panel(s), the researcher models, and the total runs, which is panels × (1 + researchers).

Then one `delegate_task` per panel, all in the same turn:

- `target`: the orchestrator target; `role`: `"research"`; `mode`: `"async"`;
- `isolation`: `"shared"` (navigator: `"worktree"`, see below);
- `title`: `🚷 Research panel: <topic>`;
- `task`: plain text, not starting with `/` or `$`:

  > You are a research panel. Read `<absolute path to PANEL.md>` and follow it exactly. Started by: <the user | this thread by itself>, in <this thread's link>. Researchers (one `delegate_task` each, these targets exactly): <JSON list of targets, each with a short label like `opus-5.5-high`>. Folder: `<absolute folder path>`. Scope:
  >
  > <the scope from step 3>

End the turn. The panel's completion wakes this thread once it has merged everything.

## 5. Answer the user

Read the panel's `summary.md` in full and answer in your own words: the answer, how sure the panel is, where the researchers disagreed and how that was settled, and what's still open. Link the folder. Later questions on the same problem are answered from that summary (test 1 above).

A panel that reports failure (no researcher produced findings) is reported to the user with its reasons. They decide whether to rerun it.

## navigator's research tickets

navigator starts one panel per research ticket, as a thread starting it by itself (`researchOrchestrateAuto`). The differences:

- **One session.** The panel counts as one session against `maxSessions`, however many researchers it starts.
- **Its own worktree.** Dispatch with `isolation: "worktree"`, and add to the task: "navigator mode: commit the folder on the branch `research/<ticket-slug>` and include the branch in your report."
- **The folder** is `docs/research/<ticket-slug>/` (or the repo's research place).
- **The ticket's resolution** links that branch and summarises `summary.md`.
