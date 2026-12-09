#!/usr/bin/env bash
# Dev only, for working on this repo. Not an installer: users install with the plugin or skills.sh
# (see README.md).
#
# Symlinks every skills/<name>/ into ~/.claude/skills (Claude Code), ~/.agents/skills (Codex and
# Gemini CLI), and ~/.gemini/config/skills (Antigravity / Gemini), so edits in this repo are live
# in the next session.
#
#   scripts/link.sh            create or refresh the links
#   scripts/link.sh --unlink   remove the links this script made
#
# It never replaces anything it didn't create: an existing folder, file or symlink pointing elsewhere
# is reported and left alone. Don't also install this repo with the plugin or skills.sh on the same
# machine, or every skill loads twice.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DESTS=("$HOME/.claude/skills" "$HOME/.agents/skills" "$HOME/.gemini/config/skills")
MODE="${1:-link}"
refused=0

for DEST in "${DESTS[@]}"; do
  # If the destination itself resolves into this repo, links would be written back into the repo.
  if [ -L "$DEST" ]; then
    resolved="$(cd "$DEST" && pwd -P)"
    case "$resolved" in "$REPO"|"$REPO"/*) echo "skip $DEST: it resolves into this repo"; continue ;; esac
  fi
  mkdir -p "$DEST"
  for src in "$REPO"/skills/*/; do
    src="${src%/}"
    name="$(basename "$src")"
    target="$DEST/$name"
    if [ -L "$target" ]; then
      current="$(readlink "$target")"
      if [ "$current" = "$src" ]; then
        if [ "$MODE" = "--unlink" ]; then rm "$target"; echo "unlinked $target"; else echo "ok       $target"; fi
        continue
      fi
      echo "REFUSED  $target is a symlink to $current (not this repo); left alone"; refused=1; continue
    fi
    if [ -e "$target" ]; then
      echo "REFUSED  $target already exists and isn't a link to this repo; left alone"; refused=1; continue
    fi
    if [ "$MODE" = "--unlink" ]; then continue; fi
    ln -s "$src" "$target"
    echo "linked   $target -> $src"
  done
done

if [ "$refused" = 1 ]; then
  echo
  echo "Some entries were left alone. Remove or rename them yourself if they're old copies, then run this again."
  exit 1
fi
