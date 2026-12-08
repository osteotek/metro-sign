#!/bin/sh
# Builds both screen savers and zips them for a release. Needs macOS (the Mac saver can only
# be built there), Node and the .NET SDK.
#
#   tools/package.sh [VERSION]   → dist/MetroSign-macOS.zip, dist/MetroSign-Windows.zip
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
VERSION=${1:-${VERSION:-0.0}}
export VERSION

"$root/saver/build.sh"
"$root/windows/build.sh"

rm -rf "$root/dist"
mkdir -p "$root/dist"
# No resource forks or extended attributes: they would only carry the build machine's metadata.
ditto -c -k --keepParent --norsrc --noextattr "$root/saver/build/MetroSign.saver" "$root/dist/MetroSign-macOS.zip"
(cd "$root/windows/build" && zip -q -j "$root/dist/MetroSign-Windows.zip" MetroSign.scr)
echo "packaged version $VERSION:"
ls -l "$root/dist"
