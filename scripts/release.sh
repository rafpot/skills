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
#   5. creates the GitHub Release with that CHANGELOG section and any new Mac package.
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

release_args=("v$NEXT" --title "v$NEXT")
manifest=./skills/pick-design/app/release.json
if [[ "$(node -p "require('$manifest').tag")" == "v$NEXT" ]]; then
  asset="./skills/pick-design/app/build/$(node -p "require('$manifest').asset")"
  echo "$(node -p "require('$manifest').sha256")  $asset" | shasum -a 256 -c -
  release_args+=("$asset")
elif ! git diff --quiet "v$CURRENT" HEAD -- "$manifest"; then
  echo "Pick Design package targets a different release. Package it for v$NEXT first." >&2
  exit 1
fi

node scripts/check.mjs >/dev/null || { node scripts/check.mjs; exit 1; } # check passes against the old version first
node skills/build-tickets/test.mjs >/dev/null
node skills/pick-design/test.mjs >/dev/null
node skills/rafpot-preferences/test.mjs >/dev/null
node --test skills/review-codebase/test.mjs >/dev/null
node --test skills/youtube-stories/scripts/test.mjs >/dev/null
node --test skills/audio-briefing/scripts/test.mjs >/dev/null

node -e '
  const fs = require("fs"); const [next, date] = process.argv.slice(1);
  const p = ".claude-plugin/plugin.json"; const j = JSON.parse(fs.readFileSync(p, "utf8"));
  j.version = next; fs.writeFileSync(p, JSON.stringify(j, null, 2) + "\n");
  const c = fs.readFileSync("CHANGELOG.md", "utf8");
  fs.writeFileSync("CHANGELOG.md", c.replace(/^## Unreleased[ \t]*$/m, "## Unreleased\n\n## " + next + " (" + date + ")"));
' "$NEXT" "$DATE"
node scripts/check.mjs

NOTES="$(awk -v v="## $NEXT " 'index($0, v) == 1 {on = 1; next} /^## / && on {exit} on' CHANGELOG.md)"
git add .claude-plugin/plugin.json CHANGELOG.md
git commit -m "chore: release v$NEXT"
git tag -a "v$NEXT" -m "v$NEXT"
git push origin main "v$NEXT"
gh release create "${release_args[@]}" --notes "$NOTES"
echo "Released v$NEXT"
