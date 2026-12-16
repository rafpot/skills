# Rafpot Preferences

Run `/rafpot-preferences` in T3 Code to open the local browser editor with your saved settings and available models. Use `/rafpot-preferences review` to edit just the reviewers.

- Choose a model and its reasoning level side by side. Search by model or provider, or choose **Custom model** for exact IDs.
- Use **Next** to move through the sections. **⌘ Enter** or **Ctrl Enter** activates the main action, including Save on the last screen.
- Open a reasoning menu and use the arrow keys or type the start of a level. **Enter** chooses it and **Escape** closes the menu.
- **Use recommended** previews the library’s suggestions for the available models. The same action beside a role changes only that role.
- **Workload limits** shows this machine’s profile. Use `/rafpot-preferences queueMode` to choose **Automatic** for up to two isolated heavy checks on strong hardware or **Conservative** for one on any machine. The change applies across projects to waiting and future checks as soon as you save. Active checks finish normally.
- **Review & save** compares old and new settings. **Save preferences** sets your personal defaults for future runs on this device. Reopen `/rafpot-preferences` to change them. Closing the tab or choosing **Cancel** discards the draft.

The recommendations shared with everyone are defined in [options.mjs](options.mjs). Updating them requires a library release. A release preserves each user’s saved preferences.

See the [main guide](../../README.md#rafpot-preferences-choose-which-model-does-what) for commands and the [earlier video guide](https://player.mediadelivery.net/play/826626/c6fcf5b1-c318-4f77-897e-69dd369dd065) for the roles.

## Local editor

From this directory, `node prefs.mjs edit` starts the standalone editor with offline suggestions. Append keys to limit the session, for example `node prefs.mjs edit build maxBuilders`. T3 supplies a live catalog with `--catalog` as described in [SKILL.md](SKILL.md). The browser talks only to the local helper on a random loopback port. For an isolated demo, set `RAFPOT_PREFS_DIR` to a temporary folder.

Run `node test.mjs` for the dependency-free checks. With Playwright and Chromium available, `node test-editor.mjs --browser` also exercises the browser against temporary settings.
