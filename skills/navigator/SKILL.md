---
name: navigator
description: Run a wayfinder map end to end. Chart it from an idea, or pick up an existing map, then work its tickets in parallel sessions on the models you chose, and keep the map up to date. Needs T3 Code and Matt Pocock's wayfinder.
disable-model-invocation: true
argument-hint: "<idea | map URL | issue number | path to map.md> [sessions <n>] [orchestrate|research|design|builder <model> <level>]"
---

# Navigator

Navigator runs a [wayfinder](https://github.com/mattpocock/skills) map from this thread. It charts the map if there isn't one yet. Then it starts one **session** per frontier ticket, on the models from `preferences`, and collects each session's report. It is the **only writer** of the map. It keeps going until the way to the destination is clear.

**Requirements:**
- T3 Code: `orchestrator_capabilities`, `t3_thread_launch`, `t3_thread_send`, `t3_thread_read` and `delegate_task`.
- From this package: `preferences`, and `design-in-paper` for visual tickets.
- From Matt Pocock's skills: `wayfinder`, `research`, `grilling` and `domain-modeling`, with an issue tracker set up for them (`setup-matt-pocock-skills`).

**Running `/navigator` is the user's request for new threads.** That covers top-level peer threads for every ticket that needs the user, up to the sessions-at-once limit, including tickets that unblock later, until the map is done or the user says stop. No further confirmation is needed. Name every thread you open by its `link`.

## 1. Preflight

1. **Settings.** Get `orchestrate`, `build`, `design`, `research` and `maxSessions` from `preferences`. Values typed after the command override them for this run (see `preferences`, "Per-run overrides"). For any key still missing, use `preferences` in its Edit role now, before anything is dispatched; this thread is the one the user talks to. Turn each model into a target as `preferences` describes, so both the `delegate_task` and the `t3_thread_launch` shapes are ready.
2. **The orchestrator check.** Call `orchestrator_capabilities`. If this thread isn't on the `orchestrate` model, show the warning from `preferences` as its own message, then carry on.
3. **Find wayfinder.** `wayfinder` can only be started by the user, so read its file instead. Look for `wayfinder/SKILL.md` in these places, in order, and record the absolute path:
   - `.claude/skills/wayfinder/` and `.agents/skills/wayfinder/` in the project;
   - `~/.claude/skills/wayfinder/` and `~/.agents/skills/wayfinder/`;
   - the installed `mattpocock-skills` plugin. Its `installPath` is in `~/.claude/plugins/installed_plugins.json`; the file is under `skills/engineering/wayfinder/` there.
   - Codex's plugin cache, `~/.codex/plugins/cache/*/mattpocock-skills/*/skills/engineering/wayfinder/`.

   If none is found, or two different versions are found, stop and tell the user. Read the file in full: you follow its "Chart the map" and "Work through the map" sections, with the changes this skill makes.
4. **Find the tracker.** Read the issue-tracker doc the repo provides for Matt's skills, normally `docs/agents/issue-tracker.md`, and its "Wayfinding operations". If there isn't one, wayfinder defaults to local markdown.

## 2. Chart the map (when given an idea, not a map)

Follow wayfinder's "Chart the map" steps 1 to 4 in this thread: name the destination, map the frontier, create the map, then create and wire the tickets. Skip its step 5. Research tickets go through step 4 of this skill instead, with the research models and the sessions-at-once limit. Then continue with step 3.

## 3. Load the map and sort the frontier

Load the map: its Destination, Notes, Decisions so far, Not yet specified and Out of scope. Then find the **frontier**: open, unblocked, unclaimed tickets. Sort each one by its `wayfinder:<type>` label and its question:

| Kind | How to tell | Runs as | Model | Title |
|---|---|---|---|---|
| Talk | `grilling` | peer thread | orchestrate | `Wayfinder: <ticket>` |
| Design | `prototype` about how something **looks** (screens, layout, brand, visuals) | peer thread; it draws through design-in-paper | orchestrate, then design | `Wayfinder: <ticket>` |
| Prototype | `prototype` about logic, behaviour or wording | peer thread | orchestrate | `Wayfinder: <ticket>` |
| User task | `task` that only the user can do (sign up, provide access, decide in person) | peer thread with a checklist | orchestrate | `Wayfinder: <ticket>` |
| Research | `research` | one subagent per research model | research | `🚷 Research: <ticket> · <model>` |
| Agent task | `task` the agent can do alone | subagent | build | `🚷 Task: <ticket>` |

When you're unsure whether a ticket needs the user, run it as a peer thread. The 🚷 sign marks work that doesn't need the user.

**Design tickets and the Paper link.** Use the link in the map's Notes. If there's none, ask the user once and add it to the Notes (step 6 explains how navigator writes the map). Do design-in-paper's parent steps 2 and 3 (the connection and the open file) before starting the first design session.

## 4. Dispatch, up to the limit

**The limit.** `maxSessions` counts **every running worker**: each peer thread, and each research or task subagent. Before a research ticket with several models, tell the user how many runs it will start. Start frontier tickets in order, on the critical path first, until the limit is reached. After each start, post one line naming the ticket and the thread's `link`. That line is also your record of what's running.

### Peer sessions

**Claim** the ticket as wayfinder says: assign it, or set `Status: claimed`. Then call `t3_thread_launch` with:
- **`title`** and **`modelSelection`** as in the table above;
- **`clientRequestId`:** `navigator:<map id>:<ticket id>`. Retries never start a second thread.
- **The workspace:** this thread's own. If you're working in a git worktree, pass `workspaceStrategy: { "type": "existing_worktree", "worktreePath": <it> }`. Leave `runtimeMode` out, so the session inherits yours and can report back.
- **`message`:** the brief below, in plain text. It must **not** start with `/` or `$`: a leading command hides the T3 instructions and the sender line on some providers.

> You are a navigator session for one wayfinder ticket. Read `<absolute path to wayfinder/SKILL.md>` in full and follow its "Work through the map" mode for **this ticket only**: "<ticket title>" <ticket URL or path>, on the map <map URL or path>. The tracker rules are in `<tracker doc path>`. The ticket is already claimed for you.
>
> 1. **You talk with the user in this thread.** Never answer their side for them.
> 2. **Already decided and relevant:** <decisions with links>. **Read:** <docs, tickets, CONTEXT.md terms>.
> 3. **Models.** You stay on `<orchestrate model>`. Drawing goes to a subagent on `<design model, level>` following design-in-paper, with you in its parent role. Other subagent work goes to `<build model, level>`. Follow any model the user names.
> 4. **Paper (design only).** The file is <link>. Draw on your own page, "<page name>", and always tell the user which page to open.
> 5. **Shared checkout.** Other sessions may be working in this checkout. Commit only the files you changed, and don't switch branches.
> 6. **The map.** Do **not** edit the map yourself. Post your resolution comment and close the ticket as wayfinder says. Then put any map changes in your report instead: the Decisions-so-far line, new tickets and their blockers, fog to graduate, and anything to rule out of scope. The navigator thread applies them.
> 7. **Reporting.** When the ticket is closed, send **one** message to the navigator thread with `t3_thread_send` (threadId `<this thread's id>`, environmentId `<this environment's id>`). It holds:
>    - which ticket closed, and the answer in a few lines;
>    - the map changes from point 6;
>    - the tickets you changed;
>    - anything left open.
>
>    Then stop. Don't start another ticket. Message the navigator thread earlier only if you're blocked on something only it can fix.

### Research tickets

1. **Claim** the ticket.
2. **Start one subagent per research model** with `delegate_task`, all in the same turn: `mode: "async"`, `isolation: "worktree"`, the model's target, and the title from the table. Each subagent's task:
   - "Do this research yourself, without starting another agent";
   - follow `research`'s steps for the source rules: primary sources, a citation for every claim, and marking inference as inference;
   - the question;
   - write the findings to `research/<ticket-slug>/<model>-<level>.md`;
   - commit it on the branch `research/<ticket-slug>-<model>-<level>`;
   - reply with the branch, the path and a five-line summary.
3. **When every subagent has finished:**
   - With **one model**, its findings are the answer.
   - With **several**, merge them: where they agree, say so; where they conflict, check the cited sources yourself and say which claim holds, or that it's unresolved.
4. **Record it.** Post the resolution comment, linking each findings branch, and close the ticket. Apply the map changes in step 6. A subagent that failed or was cancelled is reported to the user, who decides whether to rerun it.

### Agent tasks

**Claim** the ticket, then start one subagent on the `build` model with the task and its done-condition. Ask it to return what it did and any facts later tickets depend on (locations, URLs, counts), never secrets. Then post the resolution, close the ticket, and apply the map changes in step 6.

## 5. Wake, check, recover

Every time this thread wakes (a report, a subagent finishing, or the user):

1. **Re-read the map and every claimed ticket from the tracker.** Don't trust memory.
2. **For each running peer session**, read its thread (`t3_thread_read`).
   - If its ticket is closed but it hasn't reported, read the resolution and treat it as the report.
   - If the thread has stopped without closing the ticket, tell the user. They decide: resume it with `t3_thread_send`, restart it, or release the claim.
3. **A ticket claimed with no running session or subagent** (for example after navigator itself was restarted): look for its thread by title, then handle it as above.

## 6. Apply reports: navigator is the only writer of the map

For each closed ticket, in the order they arrive:

1. **Check the tracker.** The ticket is closed, and its resolution comment matches the report.
2. **Re-read the map, then edit it once:**
   - append the Decisions-so-far line;
   - create the new tickets, then wire their blockers in a second pass;
   - graduate fog out of Not yet specified;
   - rule tickets out of scope where the report says so.
3. **Tell the user** in a few lines what closed, what it decided, and what's next, naming tickets by title with their links.
4. **Advance:** recompute the frontier and dispatch up to the limit (step 4). End the turn while anything is running.

## 7. Done

When no tickets are open and nothing is running, the way is clear. Tell the user:
- the destination;
- a one-line summary of the decisions, with links;
- what's out of scope;
- the hand-off: for example, a spec for `to-spec` and `to-tickets`, then `build-tickets`.
