---
name: design-in-paper
description: How design work is done in Paper (paper.design) for this package. It covers connecting to Paper's MCP, making sure the right file is open, giving each session its own page, and reviewing single screens, alternatives, ordered flows and revisions with pick-design. Use whenever screens, layouts, visual prototypes or other design options are to be drawn in Paper.
---

# Design in Paper

Design work is drawn in [Paper](https://paper.design) through its MCP server. There are two roles; work out which one you are before doing anything:

- **Parent**: a thread the user is talking to. That's `navigator`, a navigator session, `build-tickets`, or the user's own thread. The parent owns everything that involves the user: the Paper link, the connection, the open file, and the review.
- **Worker**: a delegated subagent that draws. It never talks to the user.

When you are a parent with no worker, you do both roles yourself.

**Act on every submitted comment, note and pin.** This applies to both roles, including approved screens, approved sessions and older feedback. The **Request a change** checkbox is optional. Approval preserves settled choices. It never cancels feedback or grants permission to implement production code.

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
4. **Dispatch the worker.** Use the design model already resolved for this run if supplied. Otherwise call the Skill tool for `rafpot-skills:rafpot-preferences` (or `rafpot-preferences`) to look up `design`. If missing or invalid, open the browser editor for `design` alone and wait for confirmation. Only the parent does this, and only when delegating. Check availability before calling `delegate_task`. Give the worker:
   - the Paper link;
   - its **page name**, named after the ticket or topic;
   - the order in which the user should see each screen and state, which scenarios belong together and where the user has a choice between designs.
   - for a revision, the last submitted deck and its answers file, original PNGs, outcome, picks, flags and all submitted feedback, including unresolved earlier items. Keep the original wording, scope, option IDs and pin coordinates.
   - what's already decided, and any approved artboards to start from;
   - the rules in the Worker section below.
5. **Review.** For a revision, check that the new deck's `previousRound` points to the last submitted deck. When the worker returns a deck for review, tell the user which Paper page to open. Paper can't switch the page they're looking at. Call the Skill tool for `rafpot-skills:pick-design` (or `pick-design` if unnamespaced) and follow its launch and submission steps.
6. **Resolve every item before closing the design.** Read all screen and flow feedback, including comments, requests, pins and legacy notes. Answer questions in chat. Send the worker every design concern and requested interaction, alternative or flow. Check each item against the worker's result and tell the user what changed or remains blocked. Never ask them to retag or repeat feedback.
   - For any outcome, use step 5 to present new choices and previously unseen interactions or flows. Keep approved choices settled. If a comment on an approved supplier screen asks to see editing, have the worker draw the edit and save sequence and show it in Pick Design.
   - For `approved` and `approve-with-changes`, skip a repeat review only for straightforward, verified edits that leave no new decision or unseen flow. For `revise`, reopen the full revised flow. For `feedback`, act on the feedback and keep approval open.
   - Record the outcome, page link and approved artboards where the work is tracked. Keep unresolved items and new decisions open.

## Worker

- **Never ask the user anything.** If the link is missing, Paper's tools aren't there, or the wrong file is open, stop and return a blocker to your parent saying exactly what's missing.
- **Re-check the open file** with `get_basic_info` before every change and every export. The user may have switched files while you were drawing.
- **Draw on your own page**, named as your brief says. Create it if it doesn't exist. Prefix every artboard with the page name. To build on an approved artboard from another page, duplicate it onto your page and leave the original alone.
- **Draw the journey.** Use one frame per screen or state. At a real choice, duplicate the same base into 2–4 alternatives and change only what differs. Never fabricate a second alternative for a single design. Arrange every state in a single viewing order, including error and recovery states. Group related screens with the same `section` label. **Next** follows the visible list. Linked rounds skip settled screens by default.
- **Prepare the review.** Call the Skill tool for `rafpot-skills:pick-design` (or `pick-design`), using only steps 1 and 2. Export PNGs with their actual numeric scale, artboard IDs and links. For animated comparisons, pass the original animated PNGs as option images so the reviewer can pause, scrub and compare the same moment. Keep recommendations and reasoning in the hidden recommendation fields. Never launch the viewer.
- **Resolve all submitted feedback.** Read both `comment` and `request` items and legacy notes, including those on approved screens. Match each to its flow, transition, screen, alternative or normalized pin. Return answers to questions to the parent, address concerns in Paper and draw requested interactions, alternatives and flows. Preserve approved choices and verify each edit.
- **Revisions.** Give the next deck a new filename. Set its top-level `"previousRound": "round-1.json"` to the relative path of the last submitted deck. Preserve the prior deck, answers, artboards and PNGs. Keep the whole journey and stable IDs. Reuse unchanged winning images at the same scale and export changed frames separately. Pick Design preserves prior decisions and scoped feedback. Include new choices and unseen flows even after approval. For straightforward approved edits with no new decision or unseen flow, return the updated artboards and verification.
- **Return** `{ "pageName", "pageUrl", "deckPath", "artboards": [{ "id", "name" }] }` with a brief account of how each item was resolved, what needs review and any blockers. Keep recommendations out of the parent’s opening message.

## Tips

Lessons that made design sessions go better. Add to this list as you learn more.

- Say what's being decided in plain words, with a real example, before showing any drawing.
- Judge small things (icons, marks, fine lines, small text) at real size on a normal 1x screen as well as zoomed in. Fine gaps fill in at small sizes.
- Keep rounds few: decide what the approved direction already decides, and bring the user only the choices that are really theirs.
- When a choice depends on something another open ticket will settle, make it provisional and say so.
