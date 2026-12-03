Update my rafpot skills (github.com/rafpot/skills) to the latest version. Work through these steps in order. Show me what you found and what you're about to run before step 3.

1. **The latest version.** Read https://raw.githubusercontent.com/rafpot/skills/main/.claude-plugin/plugin.json. Its "version" is the latest version, and its "skills" list names every current skill.

2. **Where they're installed.** Run each command below and note which ones show rafpot skills. A command that doesn't exist just means that route isn't used.
   - Claude Code plugin: `claude plugin list --json`. Look for an entry with id "rafpot-skills@rafpot".
   - Codex plugin: `codex plugin list --json`. Look for "rafpot-skills" under "installed".
   - skills.sh: `npx -y skills ls -g --json` (global) and `npx -y skills ls --json` (this project). Look for skills whose "source" is rafpot/skills.
   - A local clone: skills from step 1 that show up with no source, such as symlinks into a git checkout. Leave these alone, and tell me to run `git pull` in that clone.

3. **Update each route you found.**
   - Claude Code: `claude plugin marketplace update rafpot`, then `claude plugin update rafpot-skills@rafpot`.
   - Codex: `codex plugin marketplace upgrade rafpot`. If `codex plugin list --json` still shows an older version, run `codex plugin add rafpot-skills@rafpot`.
   - skills.sh, in each scope you found (add `-g` for global): `npx -y skills add rafpot/skills --skill '*' -y`. Then remove any **retired** rafpot skill still installed, with `npx -y skills remove <name> -y`. Remove only names on the retired list below, and only when their "source" is rafpot/skills. Never remove anything else.

   Retired skills: `preferences` (renamed to `rafpot-preferences` in 1.3.0).

4. **Check.** Run the step 2 commands again. Confirm that every route you updated shows the latest version and every current skill, and that no retired rafpot skill is left.

5. **Report.** Tell me what was updated where, and the version. Tell me to restart Claude Code or Codex, and to start new threads in T3 Code, so the update loads. Leave `~/.config/rafpot-skills/preferences.json` untouched: my saved choices carry over by themselves.

If I use the Claude Code plugin, remind me once that I can skip all this next time by turning on auto-update: `/plugin` → Marketplaces → `rafpot` → enable auto-update.
