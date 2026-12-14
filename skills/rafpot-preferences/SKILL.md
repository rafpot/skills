---
name: rafpot-preferences
description: The models and limits the rafpot skills use (orchestrators, build-tickets advisor, navigator's sessions, build, review, structural review, design, research, research orchestrators, builders at once, sessions at once). Use to look one up for navigator, build-tickets, outside-review, design-in-paper or research-panel, or when the user wants to see or change them. Never for app settings or the user's general preferences.
argument-hint: "[show | <key> <value>]"
---

# rafpot-preferences

These are the models and limits used by `navigator`, `build-tickets`, `outside-review`, `design-in-paper` and `research-panel`. They're saved in one file, read and written only through `prefs.mjs` beside this `SKILL.md`. Never edit the file by hand.

```bash
node "<this skill's folder>/prefs.mjs" get build review maxBuilders   # {"values":{…},"missing":[…],"invalid":[…]}
node "<this skill's folder>/prefs.mjs" set review '[{"provider":"codex","model":"gpt-6.2-sol","level":"xhigh"}]'
node "<this skill's folder>/prefs.mjs" show
```

| Key | Holds | Used by |
|---|---|---|
| `buildTicketsOrchestrate` | one model | the thread running build-tickets (checked, not chosen: see below) |
| `buildTicketsAdvisor` | one model | build-tickets' subagent for answering in-spec questions and minor steers without interrupting the user |
| `navigatorOrchestrate` | one model | the thread running navigator (checked, not chosen: see below) |
| `navigatorSession` | one model | the peer threads navigator opens for talk, design, prototype and user-task tickets |
| `build` | one model | build-tickets' builders, navigator's agent tasks |
| `review` | one or more models | ordinary outside reviewers |
| `structuralReview` | ordered list, one active at a time | the independent structural reviewer for build-tickets and significant standalone outside-reviews |
| `design` | one model | design-in-paper's drawing workers |
| `research` | one or more models | research-panel's researchers (also for navigator's research tickets) |
| `researchOrchestrate` | one model | a research panel the **user** started with `/research-panel` |
| `researchOrchestrateAuto` | one model | a research panel a **thread** started by itself, including navigator's |
| `maxBuilders` | 1–5 | build-tickets: builders running at once |
| `maxSessions` | 1–5 | navigator: sessions and workers running at once |

A model is `{"provider": "<driverKind>", "model": "<model id>", "level": "<reasoning level>"}`. The provider is T3's `driverKind` (`claudeAgent`, `codex`, `antigravity`, …), never a machine-specific instance id.

## Suggestions

The author keeps this table up to date. The first option is the suggested default. Options are offered as model and level together.

| Key | Pick | Options |
|---|---|---|
| `buildTicketsOrchestrate` | one | Claude Fable 5.2 High (`claudeAgent`, `claude-fable-5-2`, `high`) · Gemini 4 Neon High (`antigravity`, `gemini-4-neon`, `high`) · GPT-6.2 Astra High (`codex`, `gpt-6.2-astra`, `high`) |
| `buildTicketsAdvisor` | one | Claude Fable 5.2 Medium (`claudeAgent`, `claude-fable-5-2`, `medium`) · Gemini 4 Neon Medium (`antigravity`, `gemini-4-neon`, `medium`) · GPT-6.2 Astra Medium (`codex`, `gpt-6.2-astra`, `medium`) · Claude Opus 5.5 Medium (`claudeAgent`, `claude-opus-5-5`, `medium`) |
| `navigatorOrchestrate` | one | Claude Fable 5.2 High · Gemini 4 Neon High · GPT-6.2 Astra High |
| `navigatorSession` | one | Gemini 4 Neon High · Claude Fable 5.2 High · GPT-6.2 Sol xHigh (`codex`, `gpt-6.2-sol`, `xhigh`) · Claude Opus 5.5 High |
| `build` | one | Claude Opus 5.5 High (`claudeAgent`, `claude-opus-5-5`, `high`) · Gemini 4 Neon High |
| `review` | several | GPT-6.2 Sol xHigh (`codex`, `gpt-6.2-sol`, `xhigh`) · Claude Opus 5.5 High · Gemini 4 Neon High |
| `structuralReview` | ordered chain | Claude Opus 5.5 High (`claudeAgent`, `claude-opus-5-5`, `high`) → Claude Fable 5.2 High (`claudeAgent`, `claude-fable-5-2`, `high`) → Gemini 4 Neon High (`antigravity`, `gemini-4-neon`, `high`) |
| `design` | one | Claude Opus 5.5 High · Claude Fable 5.2 High · Gemini 4 Neon High |
| `research` | several | Claude Opus 5.5 High · GPT-6.2 Sol High (`codex`, `gpt-6.2-sol`, `high`) · GPT-6.1 Terra xHigh (`codex`, `gpt-6.1-terra`, `xhigh`) · Gemini 4 Neon High |
| `researchOrchestrate` | one | Claude Fable 5.2 High · Claude Opus 5.5 High · GPT-6.2 Astra High · Gemini 4 Neon High |
| `researchOrchestrateAuto` | one | Claude Opus 5.5 High · Claude Fable 5.2 High · GPT-6.2 Astra High · Gemini 4 Neon High |
| `maxBuilders` | one | 5 · 3 · 2 · 1 (4 can be typed) |
| `maxSessions` | one | 3 · 2 · 1 · 5 (4 can be typed) |

### Structural review order

Offer the available entries in the order above as one suggested chain. Allow a single model or a custom ordered list. Save the exact approved order as a non-empty JSON array of distinct targets. An existing install missing this key can keep all other settings. Example command `/rafpot-preferences structuralReview opus 5.5 high, fable 5.2 high, neon 4 high`.

Resolve the targets at preflight. Launch **one** fresh specialist on the first target, even if the same model has another role. Only an explicit quota or rate-limit failure authorizes the next listed target, in order, once each. Record attempts, reasons and the actual reviewer. Never use this chain as a parallel panel or change the saved order. Unavailable models, cancellation, crashes and missing reports are errors, not quota. On exhaustion hold affected work, report the blocker and keep independent work moving. Ordinary review and research settings are separate.

## Two ways to use this skill

### Lookup: read only

For another skill that needs values, and always for builders, subagents and any thread that isn't talking to the user.

1. Run `prefs.mjs get <keys>`.
2. Return the values. Report `missing` and `invalid` keys as they are.
3. **Never ask the user, and never run `set`.** A builder or subagent with a missing value returns a blocker to its parent instead.

### Edit: ask and save

Only in a thread the user is talking to. This covers `/rafpot-preferences`, `/rafpot-preferences <key> <value>`, `/outside-review setup`, `/build-tickets setup`, and a parent skill filling a missing key before it dispatches anything.

- **`/rafpot-preferences`:** run `show`, then go through every key in the table order. Show the saved choice and offer to keep it or change it.
- **`/rafpot-preferences show`:** print what's saved, in plain words, plus the file's path (`prefs.mjs path`).
- **`/rafpot-preferences <key> <value>`**, for example `/rafpot-preferences review sol xhigh, neon high`: resolve and save that key with no questions.
- **Filling missing keys:** ask only for the keys the calling skill needs.

**How to ask**, for each key:

1. **Find what's available.** Call T3 Code's `orchestrator_capabilities`. A suggestion counts as available when an enabled provider of its `driverKind` with `canRunChildTask: true` lists the model and accepts the level. Hide any suggestion that isn't available.
2. **Ask** with your harness's question tool.
   - If it supports multi-select (Claude Code's `AskUserQuestion` with `multiSelect: true`), use checkboxes for `review` and `research`, an ordered choice for `structuralReview` (offer the whole suggested chain, primary alone, or custom order), and a single choice for the rest.
   - A question fits at most four options, so show the first four available suggestions. "Other" takes anything typed.
   - With no question tool (for example Codex), post a numbered list in chat and ask for the numbers, such as `1, 3`.
3. **A typed model** ("Other") is resolved with `orchestrator_capabilities`, using its `search` for names outside the short list. Then ask its level from that model's option values.
4. **Counts** must be whole numbers from 1 to 5; ask again for anything else.
5. **Save each answer** with `prefs.mjs set`. If `set` exits with code 2, show the user its message, use the answer for this run only, and tell them the file needs fixing.

## Per-run overrides

Skills accept values typed after their command for one run only, without saving them:

- `orchestrate <model> <level>` (the orchestrator of the skill being run), `advisor <model> <level>` (for `build-tickets`' in-spec question subagent), `builder <model> <level>`, `design <model> <level>`;
- for `navigator`: `session-model <model> <level>` (its sessions);
- `reviewers <model> <level>, …`, `structural <model> <level>, …` (the ordered structural review chain) and `research <model> <level>, …`;
- for `research-panel`: `lead <model> <level>` (the panel's orchestrator, whichever of the two keys applies) and `models <model> <level>, …` (its researchers, in place of `research`);
- `builders <n>` and `sessions <n>`.

They take precedence over saved values. A typed model with no level gets the level of its first suggestion in the table above, else the provider's default.

## Turning a saved model into a target

- **Find the instance.** Find an enabled provider instance with the model's `driverKind` and `canRunChildTask: true` that lists the model. If several match, use the calling thread's own instance (`inheritedProviderInstanceId`) when it's one of them, else the first.
- **Set the level.** Put `level` into the model's reasoning option, whichever of `reasoningEffort`, `effort` or `thought_level` it has. Set no other options, and in particular no `serviceTier`.
- **The two shapes:**
  - `delegate_task` takes `target: { "providerInstanceId": <instance>, "model": <model>, "options": { <reasoning option>: <level> } }`.
  - `t3_thread_launch` takes `modelSelection: { "provider": <driverKind>, "instanceId": <instance>, "model": <model>, "options": { <reasoning option>: <level> } }`.
- **Unavailable models.** If a model or level isn't available, stop and say which one. Never substitute another model, level or provider. The approved structural chain only handles runtime quota or rate limits on an available model.

## The orchestrator check

A skill can't choose the model of the thread it runs in. `build-tickets` compares `buildTicketsOrchestrate`, and `navigator` compares `navigatorOrchestrate`, with the current thread's model (`inheritedModel` and the effort in `inheritedOptions` from `orchestrator_capabilities`). If they differ, build-tickets' next output is one loud warning, as its own message, and then it carries on. `navigator` stops instead and waits for the user to say resume (its preflight step 2).

> ⚠️ **This skill is set to run from `<orchestrator model>` (`<level>`), and this thread is on `<model>` (`<level>`).** Everything still works. For your chosen setup, restart this in a thread on that model, or change it with `/rafpot-preferences buildTicketsOrchestrate …`.
