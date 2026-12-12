---
name: pick-design
description: Review Paper designs in a local keyboard-accessible viewer. Present one screen, compare drawn alternatives, or walk a flow with optional branches. Collect explicit approval, pins, comments and change requests, then compare revisions.
---

# Pick Design

Use this when the user needs to review work drawn in Paper. Paths below are relative to this skill's folder. The parent runs the review. A drawing worker stops after step 2.

## 1. Choose what to show

A deck is one review session. Mix any of these in it.

- **Review one design.** Use a single option. Never invent or duplicate a second option just to show a frame.
- **Compare alternatives.** Draw 2–4 real alternatives on the same base. Give each a short label and a one-line trade-off in `cost`. When you have a recommendation, mark one option `recommended: true` and give its reasoning in `rationale`. Keep recommendations out of titles, context, labels and chat so the user can reveal them on demand.
- **Walk a flow.** Put screens in journey order. Use one option per step unless there's a real design choice there. Name optional paths at the point where they diverge. Leave the user free to move through the main path and approve the whole flow once.

Ask purely nonvisual questions directly in chat.

## 2. Export frames and write the deck

Use Paper's `export` tool in one call for the artboards (`type: "image"`, `nodes: { "<nodeId>": [{ "format": "png", "scale": "2x" }] }`). Copy the PNGs into a `shots/` folder beside a new `<round>.json`. Use 2x for small frames or dense text and 1x for very large frames. Set the numeric `scale` to match the export so actual size is correct. Include the Paper `artboardId` and a page or frame `link` when available.

```json
{
  "title": "Checkout",
  "from": "Order review",
  "questions": [
    {
      "id": "delivery",
      "title": "Choose delivery",
      "context": "How should the delivery times appear?",
      "options": [
        { "id": "A", "label": "List", "image": "shots/list.png", "scale": 2, "cost": "Longer lists need scrolling." },
        { "id": "B", "label": "Calendar", "image": "shots/calendar.png", "scale": 2, "cost": "Needs more width.", "recommended": true, "rationale": "Days are easier to compare." }
      ]
    },
    {
      "id": "pay",
      "title": "Payment",
      "options": [{ "id": "card", "label": "Card details", "image": "shots/pay.png", "artboardId": "12A", "scale": 2 }],
      "branches": [{ "label": "Card declined", "steps": ["declined"] }]
    },
    {
      "id": "declined",
      "title": "Try again",
      "options": [{ "id": "retry", "label": "Declined card", "image": "shots/retry.png" }]
    },
    {
      "id": "done",
      "title": "Order confirmed",
      "options": [{ "id": "receipt", "label": "Receipt", "image": "shots/done.png" }]
    }
  ]
}
```

- Give each screen a unique stable string ID and each option a unique ID within the screen. Image paths are relative to the deck or absolute. `scale` defaults to 1.
- The main path follows `questions` order, skipping screens named in `branches[].steps`. A branch visits those IDs in order, then returns to its fork. Each branch step belongs to one branch only. No cycles. In this example the main journey is delivery → pay → done.
- **Revisions** get a new deck filename and new PNGs. Keep the whole flow and the same logical IDs. Put `"previous": { "image": "shots/pay-old.png", "scale": 2 }` on each changed option and `"previousFeedback": ["Keep the total visible above Pay."]` on its screen. Include earlier comments and requests with their scope. The previous frame marks a screen updated automatically. Use `"changed": true` for a new step with no previous image. Keep settled steps as single frames. The review opens at the first update with before/after comparison and shortcuts to the other changes.
- See `example/flow.json` for a working mixed review and `example/deck.json` for a comparison-only deck.

## 3. Launch the review and wait

Run this as a background command with the longest timeout available (for example 7200000 ms).

```bash
node "<this skill's folder>/review.mjs" <path/to/deck.json>
```

Tell the user in one short line that the review is open and `?` shows the keyboard controls. Don't paste the deck in chat. The optional Mac app opens automatically when installed. Otherwise the viewer uses the default browser. Use `--browser` to force it.

Answers and unfinished feedback autosave to `<round>.answers.json`. On timeout or interruption, relaunch the same command without `--fresh` and tell the user it reopened. If validation fails, correct the deck first. Use `--fresh` only to deliberately discard progress. Wait for exit 0 and the submitted JSON on stdout. Never act on a draft with `submittedAt: null`.

## 4. Interpret the submitted review

**Use `review.outcome` for the whole session.** A visit, a pick, a comment or a flag alone never authorizes implementation.

| Outcome | Next step |
|---|---|
| `approved` | Proceed with the selected designs and the approved single frames. |
| `approve-with-changes` | Apply the explicit requests to the approved direction, verify them and proceed without another review. |
| `revise` | Redraw the requested changes, keep the full flow and present a new round for approval. |
| `feedback` | Keep approval open. Record feedback and resolve outstanding decisions before proceeding. |

- Each `answers[]` entry has its screen `id`, `pick`, `decision`, `seen`, `flagged`, `feedback` and legacy `note`. A single frame can be approved with `pick: null`. A rejected comparison has no winner. Carry unresolved choices and flags forward. Approving unseen screens requires explicit acknowledgement, recorded in `review.acknowledgeUnseen`.
- Read screen feedback and `review.feedback` for the whole flow. Only `kind: "request"` instructs an edit. Treat `comment` as context. Respect `scope` — `flow`, `screen`, `transition` (source screen to `to`), `option` (`optionId`) or `point` (option plus normalized `x` and `y` from the top left). Multiply by the Paper frame's width and height for local coordinates. Match `artboardId` where present. Never transfer an alternative's request to a different winner without direction.
- For older answers, a nonempty `note` contains the original change direction. Only when `review` is absent, use the old convention of pick = winner, pick plus note = adjust winner, note alone = redraw, neither = unanswered.
