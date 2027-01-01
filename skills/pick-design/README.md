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

**Send a review entirely by keyboard.** Press **R** to open the summary. Choose **1** to approve, **2** to request revisions or **3** for feedback only. Press **⌘ Enter** or **Ctrl Enter** to send. If you choose approval, resolve flags, rejected alternatives and missing picks first. Use **U** only if you want to include unseen screens in your approval. The Mac summary also has **J** for the first blocker and **I** for the first unseen screen.

Press **?** for shortcuts. In the Mac app, **⌘ K** opens a searchable list of available actions. Type part of a name, navigate with **↑ ↓** and press **Return**. Use it while typing a note to change scope, or to find a pin, edit a comment or remove feedback. **⌘ Shift X** toggles a change request and **⌘ Esc** discards a draft. In the browser, use **Tab**, **Shift Tab**, **Enter** and **Space** to reach and activate controls.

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
| B / O | Show all alternatives / open the active Paper link |
| I / Shift I | Focus the next or previous pane for zooming and panning, including the original in Compare |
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

### Animated comparisons

Use the existing `image` and `scale` fields with an animated PNG (`.png` or `.apng`). Originals and alternatives share a timeline. They start automatically and loop together when the longest animation ends. Drag in either direction to pause and inspect a frame. Static screens have no playback bar.

Open **Playback options** beside the speed button to change either setting. **Autoplay on open** starts each new animated screen. It defaults to off when Reduce Motion is enabled. **Loop** repeats playback until you pause. Switch it off to stop on the last frame. Both viewers remember your choices on this device. The speed button cycles through 1×, 2×, 4×, ¼× and ½×.

| Keys | Action |
|---|---|
| K / Shift K | Pause or resume / replay |
| Shift A / Shift L | Toggle autoplay on open / loop playback |
| { / } | Step one frame backward or forward |
| S | Cycle playback speeds |
| ← / → with the browser timeline focused | Step one frame backward or forward |
| Home / End | First or last frame. Focus the timeline first in the browser |

**Every submitted note and pin gets addressed, even if you approve.** The optional **Request a change** checkbox highlights an explicit edit in the summary. You never need to retag an older comment. Use the menu above the text to choose what the note applies to. Press **N** in the summary for feedback on the whole flow.

Select a saved pin to read its note. **Edit** lets you change the wording or toggle the request. Select a note’s number to find its pin on the design. The panel follows your system’s Reduce Motion setting.

Viewing a step never approves it. The summary lets you approve, ask to see revisions or send feedback while keeping approval open. Resolve flags and missing choices before approval. Confirm explicitly to include unseen screens.

Approval keeps your design choices settled. The agent answers questions and makes straightforward edits without another round. New choices, interactions and flows come back to Pick Design. For example, “I need to see how this is edited” on an approved screen gets you the editing flow. Design approval alone doesn't authorize production work.

## Pick Design for Mac

On **Apple Silicon with macOS 15 or later**, `/rafpot-update` installs the app alongside the skill update. If your plugin manager or skills.sh updates the files directly, the next review containing only PNG, APNG or JPEG images checks for the app and updates it automatically. You need Node.js 22 or later. You don't need Xcode, Blood or administrator access.

The installer downloads the version pinned in `app/release.json` from GitHub Releases only when needed. It checks the archive's SHA-256 digest, app identity, build number and code signature before replacing `~/Library/Application Support/PickDesign/Pick Design.app`. It leaves newer versions alone. The app is ad-hoc signed and unnotarized. If the download fails or macOS blocks launch, the browser viewer remains available.

- **Open reviews** keep running. If an older version is open, new reviews use the browser until you quit the old app. The next native review retries automatically. Saved answers, linked approvals and layout settings stay in place.
- **Browser only** is available with `--browser` for one review or `PICK_DESIGN_BROWSER=1` for all reviews and updates. `--no-open` serves a review without installing or opening an app.
- **Check the installation** from the skill folder with `node app/install.mjs --check`. Run `node app/install.mjs` to retry without launching the app.
- **Custom installs** can set `PICK_DESIGN_APP_DIR` to change the install folder or `PICK_DESIGN_APP` to use a specific app bundle and manage updates themselves. No login item or background service is installed.

### Developer builds

The native app uses [Blood](https://github.com/anomalyco/blood) for decisions, keyboard commands, navigation, approval checks and timing. SwiftUI and AppKit draw the controls, ImageIO decodes the images and Core Animation displays them. Both viewers use the same local Node server.

To compile from source, install Apple’s Command Line Tools and run `bash app/build.sh`. The build uses Blood 0.0.26 from your PATH or `BLOOD_BIN`, or downloads and verifies the compiler into `~/Library/Caches/PickDesign/`. To use an updated server for an existing review, wait for **Saved**, stop its prior server and rerun the same command without `--fresh`.

### Working with Mac windows

- **Multiple reviews:** two or more threads can have reviews open at once. Each gets its own window titled with the deck's title, and the Dock icon shows how many reviews are waiting.
- **Closing without submitting:** `review.mjs` keeps running and keeps the saved answers. Clicking the Dock icon reopens a window for every review still waiting.
- **After Submit:** the window shows “Review sent” and closes itself. The app quits when its last window closes after a submit.
- **External links:** "Open in Paper" and any non-localhost links open in your default browser.

## Decks and testing

[SKILL.md](SKILL.md) describes the deck format, revision handoff and outcome rules. The two example decks share the images in `example/shots/`. The demo sources are in `example/source/`. Run `scripts/render-example-shots.sh` from the repository root to regenerate them.

Run `node test.mjs` for the server and model checks. With Playwright and its Chromium and WebKit browsers available, `node test.mjs --ui` adds headless keyboard, navigation, feedback and motion checks. On a Mac with the app installed, `node test.mjs --mac` sends AppKit keyboard events to an isolated test process. It renders snapshots in memory without showing a window, adding a Dock icon or taking focus. Set `PICK_DESIGN_APP` to test another build. Run `blood test` from `app/engine` for the engine tests. The [original comparison walkthrough](https://player.mediadelivery.net/play/826626/58250e49-9ee2-4f0b-bfe0-0928e25a1ec0) shows the earlier interface.
