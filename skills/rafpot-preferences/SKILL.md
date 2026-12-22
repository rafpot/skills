---
name: rafpot-preferences
description: Open Rafpot Preferences in the browser to choose models, reasoning, reviewer order, workload limits and local queue mode for rafpot skills. Also handles read-only settings lookups for navigator, build-tickets, outside-review, design-in-paper and research-panel, and direct setting commands. Never for app settings or the user's general preferences.
argument-hint: "[show | <key> [value]]"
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
| `queueMode` | `auto` or `conservative` | build-tickets heavy checks across projects on this machine |
| `maxBuilders` | 1–10 | build-tickets: builders running at once |
| `maxSessions` | 1–5 | navigator: sessions and workers running at once |

A model is `{"provider": "<driverKind>", "model": "<model id>", "level": "<reasoning level>"}`. The provider is T3's `driverKind` (`claudeAgent`, `codex`, `antigravity`, …), never a machine-specific instance id.

## Suggestions

The table reflects the presets in [options.mjs](options.mjs). The editor suggests the first available model and level for a single role, the first two available for a parallel panel, and the full available chain for structural review. Saved choices take precedence. The count defaults are five builders and three sessions.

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
| `queueMode` | one | Automatic (default) or Conservative |
| `maxBuilders` | one | 1–10, default 5 |
| `maxSessions` | one | 1–5, default 3 |

### Workload limits

`/rafpot-preferences queueMode` shows the machine profile and the heavy check limit. **Automatic** allows up to two isolated heavy checks when a strong machine has spare capacity. Smaller machines keep one. **Conservative** keeps one on any machine. Saving applies to waiting and future checks across projects. Let active jobs finish. Builder and session counts stay separate.

Missing `queueMode` means Automatic without writing a file or opening setup. An unreadable setting warns and keeps the queue at one. For a direct request, use `node prefs.mjs set queueMode '"conservative"'` or `node prefs.mjs set queueMode '"auto"'`. Never save a mode during Lookup.

### Structural review order

The editor offers available entries in the order above as one suggested chain. It also supports a single model or a custom ordered list. Save the exact approved order as a non-empty JSON array of distinct targets. An existing install missing this key can keep all other settings. Example command `/rafpot-preferences structuralReview opus 5.5 high, fable 5.2 high, neon 4 high`.

Resolve the targets at preflight. Launch **one** fresh specialist on the first target, even if the same model has another role. Only an explicit quota or rate-limit failure authorizes the next listed target, in order, once each. Record attempts, reasons and the actual reviewer. Never use this chain as a parallel panel or change the saved order. Unavailable models, cancellation, crashes and missing reports are errors, not quota. On exhaustion hold affected work, report the blocker and keep independent work moving. Ordinary review and research settings are separate.

## Using preferences

### Lookup: read only

For another skill that needs values, and always for builders, subagents and any thread that isn't talking to the user.

1. Run `prefs.mjs get <keys>`.
2. Return the values. Report `missing` and `invalid` keys as they are.
3. **Never ask the user or run `edit` or `set` during Lookup.** A builder or subagent reports missing or invalid required keys to its parent.

### When another skill needs settings

Apply explicit choices for this run first, including models assigned in a parent brief. An explicit `rafpot-reload` replaces run overrides with saved settings. Use **Lookup** for the remaining required keys. If all are valid, continue without opening the editor. Otherwise the thread talking to the user opens **Edit in the browser** once with just the required keys in `missing` or `invalid`. Never pass an empty list to `edit` because that opens every setting. Explicit `setup` commands use their full scope below.

Wait for the result before starting dependent work. After Save or Done, look up the settings requested in the editor again. If a key is still unresolved, report it and pause the affected work. On cancellation or expiry, keep existing settings and leave the editor closed. An unavailable model is a separate issue. Follow the availability check below.

### Edit in the browser

Only a thread talking to the user opens an editor or saves settings. For interactive setup, open the browser directly. Skip the chat questionnaire and T3 question forms.

- `/rafpot-preferences` opens all sections with saved choices loaded. `/rafpot-preferences <key>` opens just that setting.
- For `/outside-review setup` pass `review structuralReview`. For `/build-tickets setup` pass `buildTicketsOrchestrate buildTicketsAdvisor build review structuralReview design maxBuilders queueMode`. When another skill needs missing or invalid settings, pass only those keys.
- `/rafpot-preferences show` stays read-only. Summarize `prefs.mjs show` and give the path from `prefs.mjs path`.
- An explicit key **and** value, such as `/rafpot-preferences review sol xhigh, neon high`, remains a direct edit. Resolve names and supported levels with `orchestrator_capabilities` (use `search` when needed), check counts are whole numbers within their range in the first table, then use `prefs.mjs set` once. For an ambiguous choice, open the focused editor.

#### Launch and wait

1. For settings limited to counts or queue mode run `node "<this skill's folder>/prefs.mjs" edit <keys…>` without a catalog and continue at step 3. For models get the current `orchestrator_capabilities`. Include all models with reasoning options on providers with `canRunChildTask: true`. If the list is truncated, search for missing saved or suggested models before opening. Retain the exact driver kind, model ID, reasoning values and default from `reasoningEffort`, `effort` or `thought_level`. Never send credentials or machine-specific instance IDs.
2. Start the command below with a long timeout. Replace the example rows with the actual catalog. Append any scoped keys after the dash and before the input redirection. Pass the JSON via standard input, or pass a temporary JSON file in place of `-`. The helper also understands the T3 `{"providers":[…]}` shape. No build or separate app install is needed.

```bash
node "<this skill's folder>/prefs.mjs" edit --catalog - <<'MODELS'
[
  ["claudeAgent", "claude-opus-5-5", "low medium high", "medium", "Claude Opus 5.5"],
  ["codex", "gpt-6.2-sol", "low medium high xhigh", "low", "GPT-6.2 Sol"]
]
MODELS
```

3. Tell the user the editor is open. If automatic opening fails, give them the local session link printed on stderr. The user can search models, enter a custom provider, model ID and reasoning, reorder backups, or preview the recommended setup. **Review & save** shows the draft. Only **Save preferences** commits changes. **Done** confirms unchanged settings.
4. Wait for the JSON result on stdout. On `saved`, re-read the relevant keys with `prefs.mjs get` and report changes briefly. The helper already saved the approved changes in one write. Never replay individual saves. Check any `custom` targets outside the supplied catalog with `orchestrator_capabilities` search before using them. If unavailable, say which saved choice needs attention and offer a focused edit. Never substitute. On `cancelled` or `expired`, leave preferences alone and pause dependent setup. Closing the tab discards its draft. A session expires after two hours of inactivity.
5. If no browser is available or the user explicitly wants text setup, use the table above with available models and supported levels. Accept typed choices or lists and validate before using `set`. On exit code 2, report the file error. Never overwrite a broken or newer file.

## Per-run overrides

Skills accept values typed after their command for one run only, without saving them:

- `orchestrate <model> <level>` (the orchestrator of the skill being run), `advisor <model> <level>` (for `build-tickets`' in-spec question subagent), `builder <model> <level>`, `design <model> <level>`;
- for `navigator`: `session-model <model> <level>` (its sessions);
- `reviewers <model> <level>, …`, `structural <model> <level>, …` (the ordered structural review chain) and `research <model> <level>, …`;
- for `research-panel`: `lead <model> <level>` (the panel's orchestrator, whichever of the two keys applies) and `models <model> <level>, …` (its researchers, in place of `research`);
- `builders <n>` and `sessions <n>`.

They take precedence over saved values. A typed model with no level gets the level of its first suggestion in the table above, else the provider's default.

## Turning a saved model into a target

- **Find the instance.** Find an enabled provider instance with the model's `driverKind` and `canRunChildTask: true` that lists the model and supports the chosen reasoning level. If several match, use the calling thread's own instance (`inheritedProviderInstanceId`) when it's one of them, else the first.
- **Set the level.** Put `level` into the model's reasoning option, whichever of `reasoningEffort`, `effort` or `thought_level` it has. Set no other options, and in particular no `serviceTier`.
- **The two shapes:**
  - `delegate_task` takes `target: { "providerInstanceId": <instance>, "model": <model>, "options": { <reasoning option>: <level> } }`.
  - `t3_thread_launch` takes `modelSelection: { "provider": <driverKind>, "instanceId": <instance>, "model": <model>, "options": { <reasoning option>: <level> } }`.
- **Unavailable models.** If a model or level isn't available, stop and say which one. Never substitute another model, level or provider. The approved structural chain only handles runtime quota or rate limits on an available model.

## The orchestrator check

A skill can't choose the model of the thread it runs in. `build-tickets` compares `buildTicketsOrchestrate`, and `navigator` compares `navigatorOrchestrate`, with the current thread's model (`inheritedModel` and the effort in `inheritedOptions` from `orchestrator_capabilities`). If they differ, build-tickets' next output is one loud warning, as its own message, and then it carries on. `navigator` stops instead and waits for the user to say resume (its preflight step 2).

> ⚠️ **This skill is set to run from `<orchestrator model>` (`<level>`), and this thread is on `<model>` (`<level>`).** Everything still works. For your chosen setup, restart this in a thread on that model, or change it with `/rafpot-preferences buildTicketsOrchestrate …`.
