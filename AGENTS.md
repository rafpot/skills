# Working on this repo

This repo publishes agent skills. Each skill is a folder under `skills/<name>/` with a `SKILL.md`.

- **This repo is the only copy.** The maintainer's machine uses symlinks into it (`scripts/link.sh`). Never copy a skill out to edit it elsewhere.
- **Every skill has `agents/openai.yaml`** (Codex metadata). Keep it in step with `SKILL.md`: a skill with `disable-model-invocation: true` has `policy.allow_implicit_invocation: false`, and the other way round.
- **Adding, renaming or removing a skill** also means updating `.claude-plugin/plugin.json`'s `skills` list, `skills/rafpot-help/SKILL.md`, the README and the CHANGELOG, and adding a renamed or removed skill's old name to the retired list in `skills/rafpot-update/SKILL.md`. A rename or removal is a breaking change: bump the major version.
- **Releases** go through `scripts/release.sh`. Plugin installs only update when `version` in `.claude-plugin/plugin.json` changes. Note every change under `## Unreleased` in `CHANGELOG.md` as you make it.
- **Follow up after local changes.** Recommend the next step. When an update is ready to publish, suggest a version and ask whether to release it. If the user already asked to publish, proceed and verify the GitHub release and CI.
- **No personal details.** No absolute paths, no names, no private project names, no real client data in examples. `node scripts/check.mjs` enforces this, and CI runs it with `--history`.
- **Paths inside skills** are relative to the skill's own folder ("beside this SKILL.md"). Don't rely only on `${CLAUDE_SKILL_DIR}`; Codex doesn't expand it.
- **Calling other skills.** Tell the agent to call the Skill tool with the skill's name, preferring a plugin-namespaced name such as `mattpocock-skills:tdd` when the skill list shows one. A skill with `disable-model-invocation: true` can't be called this way, so three skills read another skill's files from disk at an absolute path they resolve first: `build-tickets` reads `outside-review`, `navigator` reads Matt's `wayfinder`, and `rafpot-reload` reads updated active `rafpot/skills` `SKILL.md` files from the newest installed version folder on disk so running threads can pick up skill updates live. Those are the only cross-skill file reads; don't add more without a reason recorded here. (`navigator` reaches `research-panel` through the Skill tool, which needs no exception.)
- **Preferences** are read and written only through `skills/rafpot-preferences/prefs.mjs`. Builders and subagents only read (Lookup); only a thread the user is talking to asks and saves (Edit).
- **Messages that start a thread** (`t3_thread_launch`) must not begin with `/` or `$`: a leading command hides T3's instructions and the sender line on some providers.
- **Checks before committing:** `node scripts/check.mjs`, `node skills/build-tickets/test.mjs`, `node skills/pick-design/test.mjs` and `node skills/rafpot-preferences/test.mjs`.
