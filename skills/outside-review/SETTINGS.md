# Model settings

Shared by `outside-review` and `build-tickets`. Resolve the models for this run with the steps below before anything is dispatched. These steps use T3 Code's `orchestrator_capabilities` tool. If it isn't available, stop and tell the user that this skill needs T3 Code.

## The settings file

`${XDG_CONFIG_HOME:-~/.config}/rafpot-skills/settings.json`, shared by both skills and kept outside every install folder, so updating the skills never touches it:

```json
{
  "version": 1,
  "builder": { "provider": "claudeAgent", "model": "claude-opus-5-5", "level": "high" },
  "reviewers": [{ "provider": "codex", "model": "gpt-6.2-sol", "level": "xhigh" }]
}
```

- `provider` is the provider's `driverKind` from `orchestrator_capabilities` (`codex`, `claudeAgent`, `antigravity`, …). Never store a `providerInstanceId`; those differ between machines.
- `level` is the value for the model's reasoning option, whatever that option is called. It's `reasoningEffort` for Codex, `effort` for Claude and `thought_level` for Antigravity: use the option whose values include `level`. Set no other options. In particular, don't set `serviceTier`.
- `builder` is only used by `build-tickets`.

## Author's defaults

These are the skill author's own choices. They're pre-selected suggestions in the picker, and they're never applied without being chosen or typed.

| Role | Model | Level |
|---|---|---|
| Builder (`build-tickets`) | Claude Opus 5.5 (`claudeAgent`, `claude-opus-5-5`) | `high` |
| Reviewer | GPT-6.2 Sol (`codex`, `gpt-6.2-sol`) | `xhigh` |
| Second reviewer, when the user wants two | Gemini 4 Neon (`antigravity`, `gemini-4-neon`) | `high` |

## Resolve the models for this run

Take each setting this skill needs (`reviewers`, plus `builder` for `build-tickets`) from the first source that has it:

1. **`setup` was passed as the argument.** Run the picker for every needed setting, save, and continue with the new values.
2. **Models typed with the command**, for example `/outside-review 6.2 sol xhigh, gemini 4 neon high`. Use them for this run only, and never save them. Resolve each named model against `orchestrator_capabilities` (use its `search` for names outside the short list). A model typed without a level gets its level from the defaults table above, or the provider's default if it isn't in the table.
3. **The settings file.**
4. **None of the above.** Run the picker for that setting. If the user doesn't choose, stop: the skill asks again on its next run.

Typed models can cover some settings and the saved file others. Ask only for what is still missing.

## The picker

1. Call `orchestrator_capabilities`. The candidates are models on providers whose `canRunChildTask` is `true`, favourites first. Offer search for anything else the user names.
2. Ask with your harness's question tool.
   - **If it supports multi-select** (for example `AskUserQuestion` with `multiSelect: true`), use checkboxes for the reviewers and a single choice for the builder. At most four options fit in one question: show the author's defaults that are available first, then other favourites. The user can type any other model through "Other".
   - **Otherwise** (Codex, or a harness with no question tool), post a numbered list in chat and ask the user to reply with numbers, for example `1, 3`.
3. Ask for each chosen model's level as a second step, offering that model's option values with the author's default first.
4. Save the file, creating the folder if needed. If the file can't be written, for example in a sandbox, continue the run and tell the user the exact JSON and path to save themselves.

## Check before dispatch

For every resolved model, find an enabled provider instance whose `driverKind` matches, with `canRunChildTask: true`, that lists the model and accepts the level. If any model or level is unavailable, stop and tell the user which one. Never substitute a different model, level or provider.
