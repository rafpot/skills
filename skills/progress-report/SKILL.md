---
name: progress-report
description: Progress of the work this conversation is running, as one bar. Add "kinds" for the split by kind.
argument-hint: "[kinds]"
disable-model-invocation: true
---

Show where the work this conversation is running stands, as the page `render.mjs` builds from `template.html` (both in this skill's folder).

1. **Count.** Take every item of the work, ones added later included, and put each in exactly one state:
   - **done** means complete. For `build-tickets` code tickets, require a passing batch. For design tickets, require approval and resolved feedback.
   - **verifying** means **Merged · awaiting verification**. Keep pending code tickets here through any repairs. Safe dependents may start early. Neither early work nor an unverified prerequisite counts as done. Preserve unresolved acceptance and approval gates.
   - **waiting**: it cannot move until the user approves or decides something;
   - **building**: someone is working on it now;
   - **not-started**: everything else, items blocked by other work included.

   For `build-tickets`, use the latest integration report or `node "<batch.mjs>" <run> status` from the active run. Count `pending` IDs as verifying even if the tracker still shows them as open. If a builder ended promising later results, check live tasks and `node "<queue.mjs>" jobs --run <run>` by ticket before counting it as building. Use `status` for current waits and legacy jobs. A completed check alone never verifies a ticket. Flag missing handoffs to the orchestrator. Use explicit counts or a ticket list if the map lacks live states. Ordinary work outside a build can count landed or resolved items as done.

   The items are the work's tickets. A thread with no tickets, such as one long grilling session, counts the questions or topics on its agenda instead and passes `--unit question`.

2. **Render**, by the cheapest of these that fits:
   - **A wayfinder map:** `node render.mjs --wayfinder <map.md>`. It reads the map's `issues/` folder and counts for you.
   - **Counts alone:** `node render.mjs --counts done=37,verifying=3,building=2,waiting=16,not-started=1`.
   - **A list**, needed only for the split by kind: write `[{ "name", "kind", "state" }, …]` to a temp file and run `node render.mjs <file>`.

   Add `--kinds` when the argument is `kinds` or the user asked for the split by kind. `--rename Prototype=Design` shows a kind under the name the user uses for it. The command prints the page's `path` and `height`.

3. **Show.** Pass that `path` and `height` to `html_render`, titled `Progress`. Where there is no `html_render` tool, run the same command with `--text` and print its output in a code block.

That is the whole report: the page or the bar, with no lists or commentary beside it. Close with whatever end-of-turn section the project's instructions require.
