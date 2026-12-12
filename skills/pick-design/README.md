# Pick Design

Review a single screen, compare alternatives and walk a journey with optional branches in one session. The viewer follows your system appearance in the browser and in the optional Mac window. Paper images keep their original colours.

![Reviewing a flow](../../docs/pick-design.png)

## Try it locally

Run from the skill folder with Node.js 22 or later. No packages are needed.

```bash
node review.mjs example/flow.json
node review.mjs example/deck.json
```

The first demo starts on the updated business form. Press **D** to see the previous version, then **D** again to compare both. Use **G** to jump to Organize pages and **B** to explore the optional state. The second demo uses the original comparison format. Both use a fictional bakery.

The viewer serves only the review on a token-protected localhost URL. It saves progress to `<deck>.answers.json`, including flags, feedback drafts and the current screen. Reopen using the same command to resume. After sending, the command prints the submitted JSON and exits. Layout, sidebar visibility and synchronization preferences are local to this device.

| Option | Effect |
|---|---|
| `--browser` | Always use the default browser |
| `--no-open` | Print the address to stderr without opening a window |
| `--port <n>` | Use a particular localhost port |
| `--fresh` | Start over, replacing saved progress on the next save |

## Controls

Use **Tab** and **Shift Tab** to focus controls and **Enter** or **Space** to activate them. The viewer leaves text editing and selection keys alone. Press **?** for the shortcut list.

| Keys | Action |
|---|---|
| ← → | Previous or next screen, even during zoom and comparisons |
| B | Explore a branch. Its last step returns to the fork |
| T / G | Toggle thumbnails or jump by title or number |
| L / J | Flag a screen or visit the next flagged screen |
| 1–9 / [ ] | Choose an option or just preview adjacent alternatives |
| M | Reveal or hide the recommendation and reasoning |
| A / X | Approve a screen or request changes. X rejects all alternatives in a comparison |
| V | Cycle focus, side by side and grid. The layout menu also offers automatic sizing |
| Space | Enter or leave distraction-free view |
| + / − / 0 | Zoom in, zoom out or fit the design |
| F / Z | Fit width or see the original Paper dimensions |
| Shift + arrows / Y | Pan or toggle synchronized scrolling and zoom |
| D / , / . | Cycle after, before and both, or jump to the previous or next revision |
| C / N | Show feedback and previous notes or start a new comment |
| P | Start a pin. Click a spot or use W A S D, hold Shift for fine movement and press Enter |
| Esc | Leave a view or save nonempty feedback and close the editor. Cancel discards the edit |
| R | Open the summary and choose a review outcome |
| ⌘ Enter or Ctrl Enter | Save a draft or send the selected outcome from the summary |

Use the feedback editor to choose **Comment** or **Request change** and its scope. A comment provides context. A request asks for an edit. Press **N** in the summary to add feedback for the whole flow.

Viewing a step never approves it. The summary lets you approve the flow once, apply requests without another round, ask for a revised review, or send feedback only. Resolve flags and missing choices before approval. Confirm explicitly to include unseen screens.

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

Run `node test.mjs` for the server and model checks. With Playwright and its Chromium and WebKit browsers available, `node test.mjs --ui` adds keyboard walkthroughs. The [original comparison walkthrough](https://player.mediadelivery.net/play/826626/58250e49-9ee2-4f0b-bfe0-0928e25a1ec0) shows the earlier interface.
