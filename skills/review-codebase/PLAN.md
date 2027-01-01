# Prepare a review

Run with Node 22+ from the same project directory throughout. Replace `<helper>` with the absolute path to [plan.mjs](plan.mjs). Keep the input and generated reports outside the project.

```sh
node "<helper>" inventory app tests
node "<helper>" prepare "<private-temp-dir>/spec.json"
node "<helper>" coverage "<folder returned by prepare>"
```

`inventory` takes optional roots and defaults to the whole directory. In Git it lists tracked files and non-ignored untracked files. Outside Git it walks regular project directories, skipping VCS metadata and `node_modules`. Check for ignored source separately. Run separate plans inside submodules or other roots if needed.

Use the same roots in `spec.json`. Example for an app with two features and a shared client:

```json
{
  "roots": ["app", "tests"],
  "mode": "fix",
  "boundary": "Review the client and its tests. Use the service contract as a reference. Backend changes are out of scope.",
  "models": {
    "reviewCodebaseLead": {"provider":"codex","model":"gpt-6.3-astra","level":"xhigh"},
    "reviewCodebaseReviewers": [
      {"provider":"claudeAgent","model":"claude-opus-5-6","level":"high"},
      {"provider":"antigravity","model":"gemini-4-neon","level":"high"}
    ]
  },
  "exclude": [{"path":"app/generated","reason":"Generated bindings. Check their callers."}],
  "areas": [
    {"name":"Shared client","brief":"Check session changes, retries and stale responses.","paths":["app/client","tests/client"]},
    {"name":"Search","brief":"Trace input, result ordering and empty states.","paths":["app/search","tests/search"]},
    {"name":"Saved items","brief":"Check offline saves and conflicts after reconnecting.","paths":["app/saved","tests/saved"]}
  ]
}
```

- Always set `mode` explicitly. Use `fix` for a normal invocation or `review only` for a read-only request. `models` takes the resolved portable values from Preferences, including run overrides. Keep provider instance IDs out of the plan.
- Paths are literal project-relative files or directory prefixes. Use `.` for the whole tree. No globs. `exclude` defaults to `[]` and takes precedence. Every exclusion must match a file **inside the selected roots**. Describe references and boundaries outside those roots in `boundary` and `context.md`.
- Exclude secrets, generated artifacts, vendored code and unrelated data with reasons. Resolve or list unavailable entries such as links or deleted files explicitly. Account for exclusions in the report.
- `prepare` requires exactly one owner per included file. It returns the private run folder, counts and mode. `plan.json` records the starting revision, assignments, exclusions and content hashes of the current files. `map.html` is the interactive plan. Each numbered area folder has a `files.json` with local IDs. The helper never copies the source. Do not change the inventory or file numbering while reviews run.
- Each lead saves `summary.md` and each configured reviewer writes `review-1.md`, `review-2.md`, … in its area folder. The final `Reviewed:` line in each report is an attestation. Inspect the evidence as well. If a coverage line is missing, ask the reviewer to correct its report. Never infer IDs from an assignment.
- Run `coverage` after the reports arrive and **before** fixing anything. Exit 0 means every assigned file has an attestation from each reviewer and there is no detected drift. Exit 2 lists gaps, partial reviews, changed or missing files, and additions. Exit 1 signals an input or tool error. Save the result alongside the reports. For stale or new files, prepare a follow-up plan scoped to those paths and record removed files separately. Retain original results and link the follow-up.
- The folder is local temporary storage. Keep it available through rechecks. Copy the final report and map to the user's requested destination if one was specified.
