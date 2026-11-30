# pick-design

[![Watch the 1:46 video guide to pick-design](../../docs/videos/pick-design.png)](https://player.mediadelivery.net/play/826626/58250e49-9ee2-4f0b-bfe0-0928e25a1ec0)

**[▶ Watch the 1:46 video guide](https://player.mediadelivery.net/play/826626/58250e49-9ee2-4f0b-bfe0-0928e25a1ec0)**: everything pick-design does and how to use it, from start to finish. The details are below, and the overview is in the [main README](../../README.md#pick-design-choose-between-drawn-options).

A local, zero-dependency click-through review page for choosing between design options one question at a time.

When an agent finishes drawing options in Paper, it exports PNGs, writes a small JSON deck, and runs `review.mjs`. The script serves a calm single-question review page on `127.0.0.1`, saves every answer immediately so nothing is lost on refresh or crash, and prints the final answers JSON to `stdout` when you press **Submit**.

All commands below run from this skill's folder (wherever your installer put it).

## Run the demo

Requires Node.js 22 or later, with no npm packages.

```bash
node review.mjs example/deck.json
```

Flags:

- `--browser`: open in the default browser even when the Mac app is built
- `--no-open`: print the URL to `stderr` without launching the app or browser
- `--port <n>`: bind a specific localhost port instead of a free port
- `--fresh`: ignore any saved `<deck>.answers.json` progress

Run the automated checks:

```bash
node test.mjs
```

## Optional Mac app (`Pick Design.app`)

On macOS, `review.mjs` opens reviews in a native AppKit + `WKWebView` window when the app is built, and falls back to your default browser when it isn't. Building needs Xcode or the Swift command line tools; there are no package dependencies.

```bash
bash app/build.sh
```

This builds and ad-hoc signs `~/Library/Application Support/PickDesign/Pick Design.app`. That folder sits outside the skill, so updating the skill doesn't remove the app. Nothing is installed into `/Applications` or login items. Set `PICK_DESIGN_APP_DIR` to build somewhere else, or `PICK_DESIGN_APP` to point `review.mjs` at a specific app bundle.

- **Multiple reviews:** two or more threads can have reviews open at once. Each gets its own window titled with the deck's title, and the Dock icon shows how many reviews are waiting.
- **Closing without submitting:** `review.mjs` keeps running and keeps the saved answers. Clicking the Dock icon reopens a window for every review still waiting.
- **After Submit:** the window shows "Sent to the thread. Closing…" and closes itself. The app quits when its last window closes after a submit.
- **External links:** "Open in Paper" and any non-localhost links open in your default browser.

## Keyboard shortcuts

- `1`–`9` or option letter (`A`, `B`, `C`, …): pick an option
- Click image or `Space`: open full-size preview (`←`/`→` or `1`–`9` flip options at the same position and zoom, `Esc` closes)
- `N`: focus the note field (`Esc` leaves the note field)
- `←` / `→` or `Enter`: previous / next question
- In the app: standard `⌘C`, `⌘V`, `⌘X`, `⌘A`, `⌘Z` in notes, `⌘+` / `⌘-` / `⌘0` page zoom, `⌘W` close window, `⌘Q` quit

## Deck and answers format

See `SKILL.md` sections 2 and 4, and `example/deck.json` for a complete deck. The example screens show a made-up bakery. Their HTML sources are in `example/source/`, and `scripts/render-example-shots.sh` at the repo root re-renders them with headless Chrome.
