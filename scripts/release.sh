#!/usr/bin/env bash
# Cut a release: ./scripts/release.sh 3.1.0
#
#  1. checks the tree is clean, on main, and in sync with origin
#  2. checks the version is newer and CHANGELOG.md has [Unreleased] notes
#  3. runs the tests
#  4. bumps @version, turns [Unreleased] into [x.y.z] - today, updates compare links
#  5. commits, creates a signed tag vX.Y.Z, and pushes both atomically
#
# Pushing the tag triggers .github/workflows/release.yml, which publishes the release.
set -euo pipefail
cd "$(dirname "$0")/.."

new="${1:-}"
repo="https://github.com/redbullmarx/clean-x"
die() { echo "error: $*" >&2; exit 1; }

[[ "$new" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "usage: $0 X.Y.Z"
[[ -z "$(git status --porcelain)" ]] || die "working tree is not clean"
[[ "$(git branch --show-current)" == main ]] || die "not on main"
git fetch --quiet origin main
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || die "main is not in sync with origin/main"
git rev-parse -q --verify "refs/tags/v$new" >/dev/null && die "tag v$new already exists"

old=$(scripts/version.sh)
[[ "$(printf '%s\n%s\n' "$old" "$new" | sort -V | tail -n1)" == "$new" && "$old" != "$new" ]] \
  || die "$new is not newer than $old"
scripts/changelog.sh Unreleased >/dev/null || die "add notes under ## [Unreleased] first"

node --check clean-x.user.js
node --test

# perl rather than sed: identical behaviour on macOS and Linux
today=$(date +%Y-%m-%d)
OLD="$old" NEW="$new" perl -pi -e 's{^(// \@version\s+)\Q$ENV{OLD}\E\b}{$1$ENV{NEW}}' clean-x.user.js
OLD="$old" NEW="$new" TODAY="$today" REPO="$repo" perl -pi -e '
  s{^## \[Unreleased\]\s*$}{## [Unreleased]\n\n## [$ENV{NEW}] - $ENV{TODAY}\n};
  s{^\[Unreleased\]: .*$}{[Unreleased]: $ENV{REPO}/compare/v$ENV{NEW}...HEAD\n[$ENV{NEW}]: $ENV{REPO}/compare/v$ENV{OLD}...v$ENV{NEW}};
' CHANGELOG.md
[[ "$(scripts/version.sh)" == "$new" ]] || die "failed to bump @version"

echo "Release notes for v$new:"
scripts/changelog.sh "$new" | sed 's/^/  /'

git commit --quiet -am "Release v$new"
git tag -s "v$new" -m "v$new"
git push --atomic origin main "v$new"
echo "Pushed v$new. Watch the release build with: gh run watch"
