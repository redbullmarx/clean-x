#!/usr/bin/env bash
# Print the CHANGELOG.md section for a version (default: Unreleased).
# Fails if the section is missing or empty, so CI can enforce release notes.
set -euo pipefail
cd "$(dirname "$0")/.."
version="${1:-Unreleased}"
notes=$(awk -v v="$version" '
  /^## \[/ { p = (index($0, "[" v "]") > 0); next }  # start/stop at "## [x]" headings
  /^\[[^]]+\]: / { p = 0 }                           # stop at the link references
  p { lines[++n] = $0 }
  END {                                              # print without leading/trailing blank lines
    first = 1; while (first <= n && lines[first] ~ /^[[:space:]]*$/) first++
    last = n;  while (last >= first && lines[last] ~ /^[[:space:]]*$/) last--
    for (i = first; i <= last; i++) print lines[i]
  }
' CHANGELOG.md)
[[ -n "$notes" ]] || { echo "CHANGELOG.md has no notes for [$version]" >&2; exit 1; }
echo "$notes"
