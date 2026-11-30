---
name: design-in-paper
description: How design work is done in Paper (paper.design) for this package. It covers connecting to Paper's MCP, making sure the right file is open, giving each session its own page, and showing the user drawn options with pick-design. Use whenever screens, layouts, visual prototypes or other design options are to be drawn in Paper.
---

# Design in Paper

Design work is drawn in [Paper](https://paper.design) through its MCP server. There are two roles; work out which one you are before doing anything:

- **Parent**: a thread the user is talking to. That's `navigator`, a navigator session, `build-tickets`, or the user's own thread. The parent owns everything that involves the user: the Paper link, the connection, the open file, and the review.
- **Worker**: a delegated subagent that draws. It never talks to the user.

When you are a parent with no worker, you do both roles yourself.

## Parent

1. **The Paper link.** Use the Paper project or page link from your brief or from the map's Notes. Otherwise ask the user to paste the link to the Paper project (or page) to design in. One Paper file serves one map or one build; parallel sessions share it, each on its own page.
2. **The connection.** Check that Paper's tools are available to you (for example `get_basic_info`). If they aren't:
   - **Paper closed (macOS).** If it's installed but not running, open it: `open -a Paper`. Its MCP server (`http://127.0.0.1:29979/mcp`) only runs while the app is open.
   - **MCP not registered.** Register it:
     - inside T3 Code, call `t3_mcp_server_update` with `name: "paper"` and `server: { "url": "http://127.0.0.1:29979/mcp" }`;
     - outside T3 Code, run `claude mcp add --transport http --scope user paper http://127.0.0.1:29979/mcp` (Claude Code) or `codex mcp add paper --url http://127.0.0.1:29979/mcp` (Codex).
   - **A new registration only reaches new sessions and new workers.** The tools won't appear in this turn. Dispatch the worker after registering, or tell the user to start a fresh thread if you need the tools yourself.
   - **Anything else** (Paper not installed, the port refusing, an error you can't fix): tell the user the exact steps and stop.
3. **The open file.** Paper's MCP works on whichever file is open in the Paper app, not on the link. Call `get_basic_info` and compare the open file with the link. If they differ, ask the user to open the right file, and wait.
4. **Dispatch the worker** with `delegate_task`. Use the `design` model from `rafpot-preferences` (Lookup), and give it:
   - the Paper link;
   - its **page name**, named after the ticket or topic;
   - the question to answer and how many options to draw (2–4);
   - what's already decided, and any approved artboards to start from;
   - the rules in the Worker section below.
5. **Review.** When the worker returns its deck, run `pick-design` with the user. Before you do, tell them which Paper page to open. Paper can't switch the page they're looking at.
6. **Next round.** Send the picks and notes to a new worker round if anything needs redrawing. Record the outcome where your work is tracked (the ticket's resolution, the build report), linking the page and the approved artboards.

## Worker

- **Never ask the user anything.** If the link is missing, Paper's tools aren't there, or the wrong file is open, stop and return a blocker to your parent saying exactly what's missing.
- **Re-check the open file** with `get_basic_info` before every change and every export. The user may have switched files while you were drawing.
- **Draw on your own page**, named as your brief says. Create it if it doesn't exist. Prefix every artboard with the page name. To build on an approved artboard from another page, duplicate it onto your page and leave the original alone.
- **One frame per option.** Draw each option as its own frame, duplicated from the same base and changed only where the option differs, so the user compares like with like.
- **Prepare the review.** Export each option as a PNG with Paper's `export` tool and write a `pick-design` deck: see the `pick-design` skill's step 2 for the format. Don't run `review.mjs` yourself; that's the parent's job.
- **Return:** `{ "pageName", "pageUrl", "deckPath", "artboards": [{ "id", "name" }] }`, plus one line per option on what it trades off.

## Tips

Lessons that made design sessions go better. Add to this list as you learn more.

- Say what's being decided in plain words, with a real example, before showing any drawing.
- Judge small things (icons, marks, fine lines, small text) at real size on a normal 1x screen as well as zoomed in. Fine gaps fill in at small sizes.
- Keep rounds few: decide what the approved direction already decides, and bring the user only the choices that are really theirs.
- When a choice depends on something another open ticket will settle, make it provisional and say so.
