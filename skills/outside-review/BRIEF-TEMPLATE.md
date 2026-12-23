# Review brief for <work> (#<ticket>)

Review this change independently. Check what a real user can do, what could break and how the change fits the codebase.

## Scope and evidence

- Users and normal scenarios: <who, scale and workflows>
- Worktree, base and reviewed SHA: <absolute path and full commit IDs>
- Sources: <ticket and comments, spec sections, design, decisions, standards, reference behaviour>
- Requirements: <explicit user constraints, approved changes and deferrals with sources>
- Builder choices open to challenge: <approach, trade-offs, existing alternatives and shared owners>
- Related changes: <sibling implementations, pending consumers and affected contracts>
- Evidence: <checks run on this SHA, visual evidence, missing and deferred checks>
- Risks worth attention: <guarantees, failure cases, permissions, races and limits>
- Architecture checklist: <absolute path to STRUCTURE.md>
- Permitted focused checks: <commands, queue path and run ID when applicable>

Run `git log --oneline <base>..<reviewed-sha>` and `git diff <base>...<reviewed-sha>`. Inspect whole affected files and related implementations at that revision. Verify requirements against their sources. Check existing users for regressions, realistic failure paths, data integrity, permissions and coverage. Apply the architecture checklist. Search independently beyond the builder’s suggestions.

Write only the assigned findings file. Never read another reviewer’s findings. No source edits, live services, deployments, commits or pushes. Use only the permitted focused checks.

## Findings format

Name your model, reviewed range and verdict. For each distinct issue give an ID, file and line, triggering scenario, expected and actual behaviour, evidence from code or tests, source for any claimed requirement, impact and smallest effective fix. Rank by practical consequence.

- **P1** — normal use breaks, an important guarantee fails, data is lost or someone gains unintended access.
- **P2** — a limited defect, lost coverage, documented rule violation or concrete maintenance problem.
- **P3** — optional minor observations. Skip speculation.

Include **Checked and fine** with what you actually inspected or ran, limitations and any **Questions for the authors**. Identify unrelated older problems separately. Evidence determines whether a fix is needed.
