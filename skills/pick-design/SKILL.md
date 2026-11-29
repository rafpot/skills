---
name: pick-design
description: Present visual design options from Paper one question at a time in a local click-through review page and collect structured picks and notes. Use whenever you have drawn visual options in Paper and need the user to choose between them.
---

# Pick Design

Use this skill whenever you have drawn visual options in Paper and need the user to choose between them. `review.mjs`, `review.html` and `app/` sit beside this `SKILL.md`; every path below is relative to this skill's folder.

## 1. Frame every question visually

- Every question put through this tool must be a choice between **drawn frames**: two to four options, each one frame, each duplicated from the same base and changed only where the option differs.
- Give each option a clear short label (`A`, `B`, `C`, …), mark one `recommended: true` when you have a clear recommendation, and add a one-line `cost` describing what that option trades off.
- A single frame with "as drawn, or change it?" is not a question. Draw a real alternative beside it, so the user chooses between two things they can see. `review.mjs` refuses a question with fewer than two options.
- If a question cannot be drawn as concrete frames (for example, a pure product policy or copy question with nothing visual to compare), do **not** put it in the deck. Ask it directly in chat instead.

## 2. Export PNGs from Paper and write the deck

Paper Desktop exposes its local MCP server at `http://127.0.0.1:29979/mcp` while Paper is open.

- Export all option artboards in one call with Paper's `export` tool as PNGs (`type: "image"`, `nodes: { "<nodeId>": [{ "format": "png", "scale": "2x" }] }`), then copy the exported PNGs into a `shots/` folder beside your deck. Use `"2x"` for mobile or small frames and dense UI text, and `"1x"` for very tall desktop frames if file size matters.
- Write `<round>.json` beside `shots/` using this shape:
  ```json
  {
    "title": "Pages list · round two",
    "from": "Pages, Navigation, Business Info and Redirects screens",
    "questions": [
      {
        "id": "q1",
        "title": "How the Pages list shows its levels",
        "context": "One or two sentences on what is being decided. Optional.",
        "options": [
          {
            "id": "A",
            "label": "Indented tree with every address",
            "cost": "Shows all URLs at once, gets denser on deep sites.",
            "image": "shots/q1-a.png",
            "link": "https://app.paper.design/file/<fileId>/<pageId>",
            "recommended": true
          },
          {
            "id": "B",
            "label": "A plain table",
            "image": "shots/q1-b.png"
          }
        ]
      }
    ]
  }
  ```
  Image paths resolve relative to the deck file's folder (absolute paths also work). `example/deck.json` in this skill's folder is a complete working deck.

## 3. Launch the review and wait

Run `review.mjs` from this skill's folder as a **background command**, so the thread wakes automatically when the user submits:

```bash
node "<this skill's folder>/review.mjs" <path/to/deck.json>
```

- Tell the user in **one short line** that the review is open. On macOS it opens in the native Pick Design window when the optional app is built (see `README.md`); otherwise, or with `--browser`, it opens in their default browser. Do not paste all the images and numbered questions into chat.
- Progress is saved continuously to `<deck name>.answers.json` beside the deck; re-running the same command resumes where they left off (pass `--fresh` only to discard saved progress).
- When they click **Submit**, the command exits `0` and prints the answers JSON document on `stdout` (everything else goes to `stderr`). In the app, the window closes automatically a moment after submitting.
- Give the background command the longest time limit the harness allows (for example two hours, `timeout: 7200000`). A review is done only when the command exits `0` with the answers on `stdout`. If it is stopped at the time limit, or exits any other way, the user has not abandoned it: their answers so far are saved. Run the same command again, without `--fresh`, so the review reopens where they left off, and tell them in one line that it is open again. Never act on a `<deck name>.answers.json` whose `submittedAt` is `null`; those answers are unfinished.

## 4. Apply the answers

Read the JSON document from `stdout` (or `<deck name>.answers.json`):

```json
{
  "deck": "Pages list · round two",
  "submittedAt": "2026-11-22T14:03:00Z",
  "answers": [
    { "id": "q1", "pick": "A", "note": "make the rows shorter" },
    { "id": "q2", "pick": null, "note": "Neither. Put the title above the picture." }
  ]
}
```

- **Pick with no note:** the question is settled; keep that option as the winner.
- **Pick with a note:** keep that option as the winner and apply the requested change to it.
- **No pick (`null`) with a note:** none of the options won; treat the note as direction for what to draw next.
- **No pick (`null`) and empty note:** left unanswered; carry forward or ask briefly if it blocks the next step.
