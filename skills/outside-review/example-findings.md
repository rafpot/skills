# Review findings: Invite links and waitlist (#42)

<!-- A made-up example of a good findings file. The app, code and numbers are invented. What makes it good:
     each finding names the file and line, gives the steps a real user would take, shows the evidence the reviewer
     actually ran or read, and proposes the smallest fix. "Checked and fine" says what was examined, so the
     author knows what the review covered. -->

Reviewer: gpt-6.2-sol, 3 March 2026. Reviewed: 1a2b3c4...9f8e7d6.

## Summary

I found **1 structural blocker, 1 P1 and 1 P2**. The P1 matters most: an invite link can be redeemed twice when two people open it at the same moment, which takes the club past its member cap. The P2 is a missing test for the cap itself. All 412 tests, the type check, lint and the build pass.

## Structural review

**S-1 — the new default is no longer exercised.** The ticket makes the pending list the default. `tests/invites/open.ts:14` now clicks “All” in the common setup, so every test in `tests/invites/list.spec.ts:20–95` would still pass with an empty pending screen. Move the switch into the tests that need “All” and assert the pending rows directly after navigation in one test. This adds one explicit setup step for the alternate path and restores coverage without duplicating the suite.

**Report only.** The untouched export screens each build the same column list. This work does not affect either copy.

## P1

### P1-1 One invite link can be redeemed twice at the same moment

- **Where:** `src/server/invites/redeem.ts:31–48` (`4d5e6f7`).
- **What's wrong:** Redemption reads the invite, checks `usedAt === null`, then writes `usedAt` in a separate statement. Two requests that both read before either writes both succeed, so one single-use link creates two memberships.
- **Scenario:** A member posts their invite link in a group chat. Two friends tap it within the same second. Both join, and the club now has 51 members against its cap of 50. The admin page shows the cap as broken, and the next real invite is refused.
- **Evidence:** A temporary test firing two `redeem()` calls with `Promise.all` against the test database creates two `membership` rows for one invite (log: `/tmp/review-invites/race.log`). The ticket says "each link works exactly once" (#42, acceptance criteria 2).
- **Suggested fix:** Make the claim atomic: `UPDATE invites SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id`, and create the membership only when a row comes back. Add the `Promise.all` regression.

## P2

### P2-1 The member cap has no test at its boundary

- **Where:** `src/server/clubs/cap.ts:12`; no test in `tests/clubs/`.
- **What's wrong:** The plan's guarantee "a club never exceeds 50 members" (`docs/plans/invites.md:88`) has no test at 49 → 50 → 51. The comparison uses `<=`, which is correct today, but nothing would catch an off-by-one later.
- **Scenario:** Not reachable today; a later refactor to `<` would silently allow 51.
- **Evidence:** `grep -rn "50\|cap" tests/clubs/` finds no boundary case.
- **Suggested fix:** Add one test that joins the 50th member successfully and refuses the 51st.

## P3 (optional)

- `redeem.ts:52` logs the full invite token; logging the invite id would be enough.

## Checked and fine

- Pinned the non-empty range above and read the brief, #42 with its comments, `docs/plans/invites.md` and ADR 0007.
- Expired and revoked links are refused before any write, with the copy the ticket specifies.
- The waitlist keeps its order across restarts, and promoting from it respects the cap.
- Admin screens check the admin role on the server, not only in the UI.
- Fresh checks: `pnpm test` **412 passed**; `pnpm check` **0 errors**; `pnpm lint` **clean**; `pnpm build` **passed**.
- No files were edited apart from this findings file. Nothing was committed or pushed, and no live service was called.

## Questions for the authors

- Should a revoked link show "ask for a new invite" or the generic "link not valid"? The ticket doesn't say, and both are implemented in different places.
