#!/usr/bin/env bash
# Print the @version from the userscript header.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(sed -n 's#^// @version[[:space:]]*\([^[:space:]]*\).*#\1#p' clean-x.user.js | head -n1)
[[ -n "$version" ]] || { echo "no @version in clean-x.user.js" >&2; exit 1; }
echo "$version"
