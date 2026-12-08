#!/bin/sh
# Builds the Windows screen saver. Works on macOS, Linux or Windows: it needs Node and the
# .NET SDK, not Windows itself.
#
#   windows/build.sh   → windows/build/MetroSign.scr  (one file, 64-bit Windows)
#
# The PC it runs on needs the .NET Desktop Runtime, version 11 or later, x64:
# https://dotnet.microsoft.com/download/dotnet/11.0
#
# Set VERSION (e.g. VERSION=1.4) to stamp the program with a version; releases do.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$here")
out="$here/build"
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1

# The sign's logic: the page's own modules, packed into one script for the Jint engine.
(cd "$root" && node tools/bundle.mjs saver/entry.js "$here/MetroSign.Core/metro-sign.js" MetroSign)

# Check the logic and renderer on this machine before packaging them.
dotnet build "$here/MetroSign.Render" -c Release -v quiet --nologo >/dev/null
check=$(mktemp -t metro-sign-check)
dotnet "$here/MetroSign.Render/bin/Release/net11.0/MetroSign.Render.dll" "$check" 640 360 02:48 2026-12-03T19:11:42Z
rm -f "$check"

rm -rf "$out"
dotnet publish "$here/MetroSign.Scr" -c Release -o "$out/publish" -v quiet --nologo ${VERSION:+-p:Version="$VERSION"}
mv "$out/publish/MetroSign.exe" "$out/MetroSign.scr"   # a screen saver is an .exe by another name
rm -rf "$out/publish"
echo "built $out/MetroSign.scr"
