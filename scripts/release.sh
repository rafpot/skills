#!/usr/bin/env bash
# Cut a release. Plugin installs only update when plugin.json's version changes, so every release
# that should reach users goes through here.
#
#   scripts/release.sh patch | minor | major | X.Y.Z
#
# semver: major = something breaks (a skill renamed or removed, a deck or settings format changed),
#         minor = something new, patch = a fix.
#
# Before running: on main, working tree clean, and CHANGELOG.md has a "## Unreleased" section listing
# the changes. The script:
#   1. runs the checks (scripts/check.mjs and pick-design's tests);
#   2. bumps "version" in .claude-plugin/plugin.json;
#   3. renames "## Unreleased" to "## X.Y.Z (YYYY-MM-DD)" and starts a new empty "## Unreleased";
#   4. commits "chore: release vX.Y.Z", tags vX.Y.Z, pushes both;
#   5. creates the GitHub Release with that CHANGELOG section as its notes.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"
BUMP="${1:?usage: scripts/release.sh patch|minor|major|X.Y.Z}"

[ "$(git branch --show-current)" = "main" ] || { echo "release from main"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "working tree not clean"; exit 1; }
grep -q '^## Unreleased' CHANGELOG.md || { echo 'CHANGELOG.md needs a "## Unreleased" section'; exit 1; }

CURRENT="$(node -p "require('./.claude-plugin/plugin.json').version")"
NEXT="$(node -e '
  const [cur, bump] = process.argv.slice(1);
  if (/^\d+\.\d+\.\d+$/.test(bump)) { console.log(bump); process.exit(0); }
  let [a, b, c] = cur.split(".").map(Number);
  if (bump === "major") { a++; b = 0; c = 0; }
  else if (bump === "minor") { b++; c = 0; }
  else if (bump === "patch") { c++; }
  else { console.error("unknown bump " + bump); process.exit(1); }
  console.log([a, b, c].join("."));
' "$CURRENT" "$BUMP")"
git rev-parse -q --verify "refs/tags/v$NEXT" >/dev/null && { echo "tag v$NEXT already exists"; exit 1; }
DATE="$(date +%Y-%m-%d)"
echo "Releasing $CURRENT -> $NEXT"

node scripts/check.mjs >/dev/null || { node scripts/check.mjs; exit 1; } # check passes against the old version first
node skills/pick-design/test.mjs >/dev/null
node skills/rafpot-preferences/test.mjs >/dev/null

node -e '
  const fs = require("fs"); const [next, date] = process.argv.slice(1);
  const p = ".claude-plugin/plugin.json"; const j = JSON.parse(fs.readFileSync(p, "utf8"));
  j.version = next; fs.writeFileSync(p, JSON.stringify(j, null, 2) + "\n");
  const c = fs.readFileSync("CHANGELOG.md", "utf8");
  fs.writeFileSync("CHANGELOG.md", c.replace(/^## Unreleased[ \t]*$/m, "## Unreleased\n\n## " + next + " (" + date + ")"));
' "$NEXT" "$DATE"
node scripts/check.mjs

NOTES="$(awk -v v="## $NEXT " 'index($0, v) == 1 {on = 1; next} /^## / && on {exit} on' CHANGELOG.md)"
# Every release's notes end with the update prompt (docs/update-prompt.md), for people to paste into their agent.
NOTES="$NOTES

### Update with your agent

Paste this into T3 Code (or any coding agent) and it updates whichever way you installed:

\`\`\`\`text
$(cat docs/update-prompt.md)
\`\`\`\`"
git add .claude-plugin/plugin.json CHANGELOG.md
git commit -m "chore: release v$NEXT"
git tag -a "v$NEXT" -m "v$NEXT"
git push origin main "v$NEXT"
gh release create "v$NEXT" --title "v$NEXT" --notes "$NOTES"
echo "Released v$NEXT"
