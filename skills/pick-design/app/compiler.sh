#!/usr/bin/env bash
# Sourced by build.sh. Fetch a pinned standalone compiler
# only when it isn't installed. Never modify the user's Blood defaults.
version=0.0.26
if [[ "$(uname -sm)" != "Darwin arm64" || "$(sw_vers -productVersion | cut -d. -f1)" -lt 15 ]]; then
  echo "The native build requires Apple Silicon and macOS 15+. Use --browser on this machine." >&2
  exit 1
fi
compiler="${BLOOD_BIN:-$(command -v blood || true)}"
if [[ -z "$compiler" || "$("$compiler" --version)" != "blood $version "* ]]; then
  toolchain="$HOME/Library/Caches/PickDesign/blood-$version"
  compiler="$toolchain/blood"
  if [[ ! -x "$compiler" ]]; then
    archive="$tmp/blood.tar.gz"
    echo "Downloading the Blood $version compiler for this build…"
    curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 \
      "https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-macos-arm64.tar.gz" -o "$archive"
    echo "d057a989731a975d68da322a5cee546b72dff5a0553ae9a7df0bf3cdbe2bf028  $archive" | shasum -a 256 -c -
    mkdir -p "$tmp/toolchain" "$(dirname "$toolchain")"
    tar -xzf "$archive" -C "$tmp/toolchain"
    [[ -x "$tmp/toolchain/blood" ]]
    mv "$tmp/toolchain" "$toolchain"
  fi
fi
[[ "$("$compiler" --version)" == "blood $version "* ]] || { echo "Expected Blood $version" >&2; exit 1; }
