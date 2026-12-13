---
name: pick-design
description: Review Paper designs in a local keyboard-accessible viewer. Present screens, alternatives or flows, collect design approval, act on every submitted note and pin, and show revisions.
---

# Pick Design

Use this when the user needs to review work drawn in Paper. Paths below are relative to this skill's folder. The parent runs the review. A drawing worker stops after step 2.

## 1. Choose what to show

A deck is one review session. Mix any of these in it.

- **Review one design.** Use a single option. Never invent or duplicate a second option just to show a frame.
- **Compare alternatives.** Draw 2–4 real alternatives on the same base. Give each a short, distinct label and a one-line trade-off in `cost`. The sidebar uses the label to identify the selection. Clicking a design or pressing its number previews it. **Select** and **Deselect** (`A`) change the saved choice. When you have a recommendation, mark one option `recommended: true` and give its reasoning in `rationale`. Keep recommendations out of titles, context, labels and chat so the user can reveal them on demand.
- **Walk a flow.** Arrange every screen and state in one viewing order. **Next** and **Back** move one row at a time through the sidebar. Keep related states together and use short section headings when the scenario changes. Use one option per step unless the user needs to choose between designs for that step.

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
      "section": "Checkout",
      "title": "Choose delivery",
      "context": "How should the delivery times appear?",
      "options": [
        { "id": "A", "label": "List", "image": "shots/list.png", "scale": 2, "cost": "Longer lists need scrolling." },
        { "id": "B", "label": "Calendar", "image": "shots/calendar.png", "scale": 2, "cost": "Needs more width.", "recommended": true, "rationale": "Days are easier to compare." }
      ]
    },
    {
      "id": "pay",
      "section": "Checkout",
      "title": "Payment",
      "options": [{ "id": "card", "label": "Card details", "image": "shots/pay.png", "artboardId": "12A", "scale": 2 }]
    },
    {
      "id": "declined",
      "section": "Payment retry",
      "title": "Card declined",
      "options": [{ "id": "retry", "label": "Declined card", "image": "shots/retry.png" }]
    },
    {
      "id": "done",
      "section": "Payment retry",
      "title": "Order confirmed",
      "options": [{ "id": "receipt", "label": "Receipt", "image": "shots/done.png" }]
    }
  ]
}
```

- Give each screen a unique stable string ID and each option a unique ID within the screen. Image paths are relative to the deck or absolute. `scale` defaults to 1.
- Write `questions` in sidebar order. Repeat the same optional `section` string on consecutive screens to show one heading above them. Omit it for an ungrouped screen. The example runs delivery → pay → declined → done.
- Existing decks with `branches` open in their original sidebar order automatically. When making a new revision of one, preserve that order and the screen IDs, and use `section` for the group labels.
- **Revisions** get a new deck filename and new PNGs. Keep the whole flow and the same logical IDs. Put `"previous": { "image": "shots/pay-old.png", "scale": 2 }` on each changed option and `"previousFeedback": ["Keep the total visible above Pay."]` on its screen. Include earlier comments and requests with their scope. The previous frame enables **Original**, **Updated** and **Compare** for that alternative. If several alternatives revise one original, reference the same previous image on each. Use `"changed": true` for a new step with no previous image. Keep settled steps as single frames. A new review opens at the first update.
- See `example/flow.json` for a working mixed review and `example/deck.json` for a comparison-only deck.

## 3. Launch the review and wait

Run this as a background command with the longest timeout available (for example 7200000 ms).

```bash
node "<this skill's folder>/review.mjs" <path/to/deck.json>
```

Tell the user in one short line that the review is open and `?` shows the keyboard controls. Don't paste the deck in chat. The optional Mac app opens automatically when installed. Otherwise the viewer uses the default browser. Use `--browser` to force it.

Answers and unfinished feedback autosave to `<round>.answers.json`. On timeout or interruption, relaunch the same command without `--fresh` and tell the user it reopened. If validation fails, correct the deck first. Use `--fresh` only to deliberately discard progress. Wait for exit 0 and the submitted JSON on stdout. Never act on a draft with `submittedAt: null`.

## 4. Act on every submitted comment

**Every submitted comment, note and pin requires action, even on an approved screen or in an approved session.** The **Request a change** checkbox is optional. Read both `kind: "comment"` and `kind: "request"` in full. Never ask the user to retag or repeat feedback.

1. Read every `answers[].feedback[]`, every nonempty legacy `answers[].note` and all of `review.feedback[]`. Check earlier submissions and `previousFeedback` for unresolved items. Preserve the original text and scope across rounds. Avoid redoing work already verified.
2. Match each item to its flow, screen, transition (source screen to `to`), alternative (`optionId`) or pin (`point`). Match `artboardId` when present. Multiply normalized `x` and `y` by the Paper frame's width and height from the top left. Keep feedback on an unselected alternative attached to that design. Explain its resolution without silently applying it to the winner.
3. Answer questions, address concerns in the design, and draw requested interactions, alternatives and flows in Paper. A request to **see** an interaction requires a drawing. Verify each change, tell the user what was resolved and identify any remaining blocker.

**Approval preserves settled choices.** Use `review.outcome` to decide what still needs review. Design feedback and approval alone do not authorize production implementation.

| Outcome | Next step after reading all feedback |
|---|---|
| `approved` or `approve-with-changes` | Keep the approved direction. Only straightforward, verified edits that leave no new decision or unseen interaction can skip repeat review. |
| `revise` | Redraw and present the complete revised flow in Pick Design for approval. |
| `feedback` | Resolve the feedback while keeping approval open. Show any new visual work in Pick Design. |

For **every** outcome, present new choices and previously unseen interactions or flows in Pick Design. Include settled screens as single frames for continuity. For example, “I need to see how this is edited” on an approved supplier screen means draw the edit, save and return steps and show them in Pick Design. Keep the approved supplier screen.

Match each answer to its screen by `id`. Use `pick`, `decision`, `seen` and `flagged` to track choices and open decisions. A single frame can be approved with `pick: null`. A rejected comparison has no winner. Carry unresolved choices and flags forward. Approval of unseen screens in the submitted deck requires `review.acknowledgeUnseen` and covers only those frames.

When `review` is absent, use the legacy convention of pick = winner, pick plus note = adjust winner, note alone = redraw, neither = unanswered. The same feedback rules apply.
