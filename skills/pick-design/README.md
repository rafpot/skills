# Pick Design

Review a single screen, compare alternatives and walk through a complete journey in one session. The viewer follows your system appearance in the browser and in the optional Mac window. Paper images keep their original colours.

![Reviewing a flow](../../docs/pick-design.png)

## Try it locally

Run from the skill folder with Node.js 22 or later. No packages are needed.

```bash
node review.mjs example/flow.json
node review.mjs example/deck.json
```

The first demo starts on the updated business form. Click **Compare** to see it beside the original. Use **G** to jump to Organize pages and **→** to step through all five screens. The second demo uses the original comparison format. Both use a fictional bakery.

The viewer serves only the review on a token-protected localhost URL. It saves progress to `<deck>.answers.json`, including flags, feedback drafts and the current screen. Reopen using the same command to resume. After sending, the command prints the submitted JSON and exits. Layout, sidebar visibility and synchronization preferences are local to this device.

| Option | Effect |
|---|---|
| `--browser` | Always use the default browser |
| `--no-open` | Print the address to stderr without opening a window |
| `--port <n>` | Use a particular localhost port |
| `--fresh` | Start this round over, restoring any linked approvals and replacing current progress on the next save |

## Review a revision

In the new deck, add `"previousRound": "round-1.json"` alongside `title`. The path is relative to the new deck. Keep the earlier deck, its submitted answers and its original exports together. Keep the same screen IDs across rounds. The viewer checks the actual images and scale. It can recognize a winning design even when the next round shows only that option.

**To review** opens on the first new, changed or unresolved screen. **All** shows the full journey, including screens marked **Approved earlier**. Press **U** to switch lists. To revisit a decision, choose **Undo approval** or **Deselect**. Reopening this round restores your progress, including decisions you cleared. If every screen is already approved, the viewer opens **All**.

Even a small visual edit brings a screen back into review with **Changed since approval**. Press **D** to compare versions. **Feedback** includes read-only earlier notes and pins. A pin can be located on its original image when available. Earlier comments stay attached to their original options and transitions.

Pick Design records image fingerprints in new answers files. Older submissions rely on the original, unmodified exports. Use a new filename for each revised image. If the earlier deck has only a draft, finish that round first or open an unlinked deck.

## Controls

Use **Tab** and **Shift Tab** to focus controls and **Enter** or **Space** to activate them. The viewer leaves text editing and selection keys alone. Press **?** for the shortcut list.

**Next** moves down one visible sidebar row and **Back** moves up one. Section headings group related screens. Click the counter to jump anywhere in the full flow. The last visible screen leads to the summary, where **Unseen** and **Needs attention** jump to the first screen in each group. Older decks keep their original sidebar order and saved feedback automatically.

**Alternatives.** The heading shows how many designs you can choose from. Automatic layout puts them side by side when space allows. Click an image or its name to preview it, then **Show all** to return. Previewing leaves your choice and saved layout alone. **Select** saves your choice by name in the sidebar. **Deselect** clears it and keeps your feedback. On a single design, use **Approve** or **Undo approval**.

**Versions.** On a revised design, **Original** shows the previous round for reference. **Updated** shows the new work. **Compare** puts the original beside the alternative you're viewing. You can switch alternatives while comparing. Only the updated design can be selected.

| Keys | Action |
|---|---|
| ← → | Previous or next screen in sidebar order, even during zoom and comparisons |
| U | Switch between **To review** and **All** in a linked round |
| T / G | Toggle thumbnails or jump by title, section or number. Use ↑ ↓ and Enter to choose a result |
| L / J | Flag a screen or visit the next flagged screen |
| 1–9 / [ ] | Preview an alternative by number or move between previews |
| M | Reveal or hide the recommendation and reasoning |
| A | Select or deselect the active alternative. On a single design, approve or undo approval |
| X | Request changes to one screen, or reject all alternatives in a comparison |
| V | Cycle focus, side by side and grid. The layout menu also offers automatic sizing |
| Space | Enter or leave distraction-free view |
| + / − / 0 | Zoom in, zoom out or fit the design |
| F / Z | Fit width or see the original Paper dimensions |
| Shift + arrows / Y | Pan or toggle synchronized scrolling and zoom |
| D / , / . | Cycle Updated, Original and Compare, or jump to the previous or next revision |
| C / N | Open feedback or start a new note. If there’s no feedback yet, both open the editor |
| P | Start a pin. Click a spot or use W A S D, hold Shift for fine movement and press Enter |
| Esc | Leave a preview or version comparison, or save nonempty feedback and close the editor. Cancel discards the edit |
| R | Open the summary and choose a review outcome |
| ⌘ Enter or Ctrl Enter | Save a draft or send the selected outcome from the summary |

**Every submitted note and pin gets addressed, even if you approve.** The optional **Request a change** checkbox highlights an explicit edit in the summary. You never need to retag an older comment. Use the menu above the text to choose what the note applies to. Press **N** in the summary for feedback on the whole flow.

Select a saved pin to read its note. **Edit** lets you change the wording or toggle the request. Select a note’s number to find its pin on the design. The panel follows your system’s Reduce Motion setting.

Viewing a step never approves it. The summary lets you approve, ask to see revisions or send feedback while keeping approval open. Resolve flags and missing choices before approval. Confirm explicitly to include unseen screens.

Approval keeps your design choices settled. The agent answers questions and makes straightforward edits without another round. New choices, interactions and flows come back to Pick Design. For example, “I need to see how this is edited” on an approved screen gets you the editing flow. Design approval alone doesn't authorize production work.

## Optional Mac app (`Pick Design.app`)

On macOS 13 or later, the optional app opens reviews in a native window. After the [global skills install](../../README.md#install), run this once from any directory.

```bash
bash "$HOME/.agents/skills/pick-design/app/build.sh"
```

For a plugin or project install, run `bash app/build.sh` inside the installed `pick-design` folder. Apple’s Command Line Tools are enough. If missing, run `xcode-select --install` and finish the installer before building.

The next review opens in the Mac app automatically. If you skip this step, reviews open in your browser. If you already have the app, updating the skill gives you the new viewer without rebuilding.

The build script creates and ad-hoc signs `~/Library/Application Support/PickDesign/Pick Design.app`. That folder sits outside the skill, so updating the skill doesn't remove the app. Nothing is installed into `/Applications` or login items. Set `PICK_DESIGN_APP_DIR` to build somewhere else, or `PICK_DESIGN_APP` to point `review.mjs` at a specific app bundle.

- **Multiple reviews:** two or more threads can have reviews open at once. Each gets its own window titled with the deck's title, and the Dock icon shows how many reviews are waiting.
- **Closing without submitting:** `review.mjs` keeps running and keeps the saved answers. Clicking the Dock icon reopens a window for every review still waiting.
- **After Submit:** the window shows “Review sent” and closes itself. The app quits when its last window closes after a submit.
- **External links:** "Open in Paper" and any non-localhost links open in your default browser.

## Decks and testing

[SKILL.md](SKILL.md) describes the deck format, revision handoff and outcome rules. The two example decks share the images in `example/shots/`. The demo sources are in `example/source/`. Run `scripts/render-example-shots.sh` from the repository root to regenerate them.

Run `node test.mjs` for the server and model checks. With Playwright and its Chromium and WebKit browsers available, `node test.mjs --ui` adds keyboard, navigation, feedback and motion checks. The [original comparison walkthrough](https://player.mediadelivery.net/play/826626/58250e49-9ee2-4f0b-bfe0-0928e25a1ec0) shows the earlier interface.
