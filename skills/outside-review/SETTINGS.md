# Settings

Shared by `outside-review` and `build-tickets`. Resolve the settings for this run with the steps below before anything is dispatched. These steps use T3 Code's `orchestrator_capabilities` tool. If it isn't available, stop and tell the user that this skill needs T3 Code.

## The settings file

`${XDG_CONFIG_HOME:-~/.config}/rafpot-skills/settings.json`, shared by both skills and kept outside every install folder, so updating the skills never touches it:

```json
{
  "version": 1,
  "maxBuilders": 5,
  "builder": { "provider": "claudeAgent", "model": "claude-opus-5-5", "level": "high" },
  "reviewers": [{ "provider": "codex", "model": "gpt-6.2-sol", "level": "xhigh" }]
}
```

- `provider` is the provider's `driverKind` from `orchestrator_capabilities` (`codex`, `claudeAgent`, `antigravity`, …). Never store a `providerInstanceId`; those differ between machines.
- `level` is the value for the model's reasoning option, whatever that option is called. It's `reasoningEffort` for Codex, `effort` for Claude and `thought_level` for Antigravity: use the option whose values include `level`. Set no other options. In particular, don't set `serviceTier`.
- `maxBuilders` (a whole number, 1–5) and `builder` are only used by `build-tickets`. `maxBuilders` is how many builder subagents may run at once.

## Author's defaults

These are the skill author's own choices. They're pre-selected suggestions in the picker, and they're never applied without being chosen or typed.

| Setting | Choice | Level |
|---|---|---|
| Builders at once (`build-tickets`) | 5 | |
| Builder (`build-tickets`) | Claude Opus 5.5 (`claudeAgent`, `claude-opus-5-5`) | `high` |
| Reviewer | GPT-6.2 Sol (`codex`, `gpt-6.2-sol`) | `xhigh` |
| Second reviewer, when the user wants two | Gemini 4 Neon (`antigravity`, `gemini-4-neon`) | `high` |

## Resolve the settings for this run

Take each setting this skill needs (`reviewers`, plus `maxBuilders` and `builder` for `build-tickets`) from the first source that has it:

1. **`setup` was passed as the argument.** Run the picker for every needed setting, save, and continue with the new values.
2. **Settings typed with the command**, for example `/outside-review 6.2 sol xhigh, gemini 4 neon high` or `/build-tickets builders 2`. Use them for this run only, and never save them. Resolve each named model against `orchestrator_capabilities` (use its `search` for names outside the short list). A model typed without a level gets its level from the defaults table above, or the provider's default if it isn't in the table.
3. **The settings file.**
4. **None of the above.** Run the picker for that setting. If the user doesn't choose, stop: the skill asks again on its next run.

Typed settings can cover some settings and the saved file others. Ask only for what is still missing.

## The picker

**Number of builders** (`build-tickets` only, asked first): "How many builder subagents may run at once? More finish sooner but slow your machine down." Offer 1 to 5, with the author's default (5) as the suggestion. A question tool fits four options, so offer `5`, `3`, `2` and `1`, and the user can type `4` through "Other". In a numbered list, show all five. Accept only whole numbers from 1 to 5; ask again for anything else.

**Models:**

1. Call `orchestrator_capabilities`. The candidates are models on providers whose `canRunChildTask` is `true`, favourites first. Offer search for anything else the user names.
2. Ask with your harness's question tool.
   - **If it supports multi-select** (for example `AskUserQuestion` with `multiSelect: true`), use checkboxes for the reviewers and a single choice for the builder. At most four options fit in one question: show the author's defaults that are available first, then other favourites. The user can type any other model through "Other".
   - **Otherwise** (Codex, or a harness with no question tool), post a numbered list in chat and ask the user to reply with numbers, for example `1, 3`.
3. Ask for each chosen model's level as a further step, offering that model's option values with the author's default first.
4. Save the file, creating the folder if needed. If the file can't be written, for example in a sandbox, continue the run and tell the user the exact JSON and path to save themselves.

## Check before dispatch

`maxBuilders` must be a whole number from 1 to 5; if the saved file holds anything else, run the picker for it. For every resolved model, find an enabled provider instance whose `driverKind` matches, with `canRunChildTask: true`, that lists the model and accepts the level. If any model or level is unavailable, stop and tell the user which one. Never substitute a different model, level or provider.
