---
name: rafpot-update
description: Update installed rafpot skills (github.com/rafpot/skills) across Claude Code, Codex and skills.sh, sync Pick Design on Mac, and clean up retired skills.
disable-model-invocation: true
---

Update the user's installed `rafpot/skills` (`github.com/rafpot/skills`) to the latest version. Work through these steps in order.

1. **Fetch the latest manifest.**
   - Read `https://raw.githubusercontent.com/rafpot/skills/main/.claude-plugin/plugin.json`. Its `version` is the latest version and its `skills` list names every current skill.
   - Read `https://raw.githubusercontent.com/rafpot/skills/main/CHANGELOG.md` to see what changed since the user's installed version.
   - Read the `## Retired skills` section of `https://raw.githubusercontent.com/rafpot/skills/main/skills/rafpot-update/SKILL.md` so even an older installed copy catches skills retired in newer releases. Fall back to the `## Retired skills` list at the bottom of this file if it cannot be fetched.

2. **Inspect installed routes.** Run each check below and record every route that has `rafpot/skills` installed (a missing command simply means that route is unused):
   - **Claude Code plugin:** `claude plugin list --json` — look for `"rafpot-skills@rafpot"` and its version.
   - **Codex plugin:** `codex plugin list --json` — look for `"rafpot-skills"` under `"installed"` and its version.
   - **skills.sh:** `npx -y skills ls -g --json` (global) and `npx -y skills ls --json` (this project) — look for skills whose `"source"` is `"rafpot/skills"`.
   - **Local clone:** skills from step 1 that appear with no `"source"`, such as symlinks into a git checkout. Leave them untouched and note the clone path so the user can run `git pull` there.

   If every installed route already matches the latest version with every current skill present and zero retired `rafpot/skills` skills left, skip to step 5. The Mac app may still need its first install or an update.

   Otherwise, show the user what was found (installed routes, current vs. latest version, any retired skills to remove) and the exact commands you are about to run. Wait for their go-ahead before step 3.

3. **Update each installed route.**
   - **Claude Code:** `claude plugin marketplace update rafpot`, then `claude plugin update rafpot-skills@rafpot`.
   - **Codex:** `codex plugin marketplace upgrade rafpot`. If `codex plugin list --json` still shows an older version, run `codex plugin add rafpot-skills@rafpot`.
   - **skills.sh** (in each scope where `rafpot/skills` was found; pass `-g` for global): run `npx -y skills add rafpot/skills -a claude-code codex antigravity gemini-cli -s '*' -y` (with `-g` if global; omit `claude-code` or `codex` from `-a` only if that app already uses the plugin route, to avoid duplicate skills). Then remove any skill that appears in both the retired list and that scope with `"source": "rafpot/skills"`, using `npx -y skills remove <name> -y` (with `-g` if global). Remove only entries whose `"source"` is `"rafpot/skills"`.
   - Leave `~/.config/rafpot-skills/preferences.json` untouched; saved choices carry over automatically.

4. **Verify.** Re-run the step 2 checks for every updated route. This step is complete only when every updated route reports the latest version and every current skill, and zero retired `rafpot/skills` skills remain.

5. **Sync Pick Design on macOS.** This is part of the update. Run it once per Mac, even when the skills are already current. Skip it if the user wants browser-only reviews or did not install `pick-design`.
   - Locate the newest verified `rafpot/skills` copy of `pick-design` from the routes above. For skills.sh use the listed path (typically `~/.agents/skills/pick-design` or the project's `.agents/skills/pick-design`). For a plugin use `skills/pick-design` inside its installed version directory. For a symlink to a local clone, use its installer only if it matches the latest release. Leave the checkout untouched.
   - Run `node "<absolute path to that pick-design folder>/app/install.mjs"`. It checks the packaged version and installs the matching verified release without opening a window. Use only the installer from that verified route. Never quit a running review, compile the app for the user or override macOS protections.
   - Read its JSON result. Report the version for `installed`, `updated`, `current` or `newer`. Respect `custom` and `browser`. On `deferred`, the next compatible review retries. On `unavailable` or a missing installer, mention the reason and browser fallback. Unsupported Macs use the browser.

6. **Report.**
   - Summarize what was updated where, the version change, and any local clone left for `git pull`.
   - Include a short **What's new** section summarizing the updates and new features from `CHANGELOG.md` between the user's previous version and the latest version (or the latest release if the previous version wasn't known). Write it in plain, everyday English—short bullets, no jargon, easy to understand at a glance.
   - Tell the user to restart Claude Code or Codex, and to start new threads in T3 Code, so any new slash commands load—or run `/rafpot-reload` inside an already-running thread to pick up updated instructions without restarting it. If only the Claude Code and/or Codex plugins are installed (with no global `skills.sh` install), note in one line that Gemini/Antigravity threads won't see the skills unless they switch to the all-provider global `skills.sh` route. If the Claude Code plugin is installed, remind them once that auto-update can be enabled under `/plugin` → **Marketplaces** → `rafpot` → enable auto-update.

## Retired skills

- `preferences` (renamed to `rafpot-preferences` in 1.3.0)
