#!/bin/sh
# Checks that the saver can fetch live data inside the sandbox the system runs screen savers in.
#
#   saver/build.sh && saver/sandbox-test.sh [SIGN]
#
# SIGN is the sign whose live data is asked for: nyc (the default) or london.
#
# The system's host for third-party savers (legacyScreenSaver) is sandboxed with, among others,
# com.apple.security.app-sandbox and com.apple.security.network.client. This runs the built
# saver through render-test twice in a process signed with the same two: once as the host has
# them, when the sign must take the live data, and once without the network one, when the
# fetch must fail and the sign must carry on. The second run shows the sandbox is really on.
#
# It talks to the real feed (the MTA's, or TfL's for london), so it needs a connection. Each run leaves an empty container
# folder in ~/Library/Containers (local.metrosign.sandboxtest.with and .without), which the
# system only lets Finder remove.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
sign=${1:-nyc}
bundle="$here/build/MetroSign.saver"
work=$(mktemp -d -t metro-sign-sandbox)
trap 'rm -rf "$work"' EXIT
[ -x "$here/build/render-test" ] && [ -d "$bundle" ] || { echo "build the saver first: saver/build.sh"; exit 2; }

run() { # run with|without → what the sign made of the live data
  app="$work/Sandbox-$1.app"
  mkdir -p "$app/Contents/MacOS"
  cp "$here/build/render-test" "$app/Contents/MacOS/render-test"
  cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>local.metrosign.sandboxtest.$1</string>
  <key>CFBundleExecutable</key><string>render-test</string>
  <key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST
  network=""
  [ "$1" = with ] && network="<key>com.apple.security.network.client</key><true/>"
  cat > "$work/$1.entitlements" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>com.apple.security.app-sandbox</key><true/>
  $network
  <key>com.apple.security.temporary-exception.files.absolute-path.read-only</key><array><string>/</string></array>
</dict></plist>
PLIST
  codesign --force --sign - --entitlements "$work/$1.entitlements" "$app" >/dev/null 2>&1
  LIVE_WAIT=30 SETTINGS="{\"sign\":\"$sign\",\"$sign.live\":\"1\"}" "$app/Contents/MacOS/render-test" "$bundle" /dev/null 1400 660 1 run 2>&1 | sed -n 's/^live: //p'
}

allowed=$(run with)
denied=$(run without)
echo "sandboxed, with the host's network entitlement:  ${allowed:-no answer}"
echo "sandboxed, without it:                           ${denied:-no answer}"
[ "$allowed" = "taken by the sign" ] && [ "$denied" = "could not be fetched" ] && { echo "ok: the saver's live data works in the screen saver sandbox, and only because of that entitlement"; exit 0; }
echo "FAILED"
exit 1
