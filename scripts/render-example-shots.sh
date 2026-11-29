#!/usr/bin/env bash
# Screenshot every skills/pick-design/example/source/*.html into
# skills/pick-design/example/shots/<same-name>.png with headless Chrome.
# Usage: scripts/render-example-shots.sh   (set CHROME=/path/to/chrome to override)
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
src_dir="$repo_root/skills/pick-design/example/source"
out_dir="$repo_root/skills/pick-design/example/shots"
chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

if [[ ! -x "$chrome" ]]; then
  echo "Chrome not found at: $chrome (set CHROME to override)" >&2
  exit 1
fi

shopt -s nullglob
sources=("$src_dir"/*.html)
if (( ${#sources[@]} == 0 )); then
  echo "No HTML files in $src_dir" >&2
  exit 1
fi

mkdir -p "$out_dir"
profile_dir="$(mktemp -d)"
trap 'rm -rf "$profile_dir"' EXIT

for src in "${sources[@]}"; do
  name="$(basename "$src" .html)"
  out="$out_dir/$name.png"
  "$chrome" --headless=new --disable-gpu --hide-scrollbars \
    --window-size=1440,900 --force-device-scale-factor=1 \
    --user-data-dir="$profile_dir" --no-first-run --no-default-browser-check \
    --screenshot="$out" "file://$src" >/dev/null 2>&1
  if [[ ! -s "$out" ]]; then
    echo "Failed to render $src" >&2
    exit 1
  fi
  echo "$name.png  $(wc -c < "$out" | tr -d ' ') bytes"
done
