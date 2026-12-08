#!/bin/sh
# Builds the macOS screen saver with the command line tools alone (no Xcode project).
#
#   saver/build.sh             → saver/build/MetroSign.saver
#   saver/build.sh --install   → also copies it to ~/Library/Screen Savers
#
# Set VERSION (e.g. VERSION=1.4) to stamp the bundle with a version; releases do.
#
# The result is signed ad hoc: fine on the Mac that built it. On another Mac, build it there,
# or copy the bundle and allow it once in System Settings → Privacy & Security.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$here")
out="$here/build"
bundle="$out/MetroSign.saver"
sdk=$(xcrun --show-sdk-path)
swiftlibs="$(dirname "$(dirname "$(xcrun --find swiftc)")")/lib/swift/macosx"

rm -rf "$bundle"
mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources"

# The sign's logic: the page's own modules, packed into one script for JavaScriptCore.
(cd "$root" && node tools/bundle.mjs saver/entry.js "$bundle/Contents/Resources/metro-sign.js" MetroSign)

# The view, for both Mac architectures.
for arch in arm64 x86_64; do
  target="$arch-apple-macos13.0"
  swiftc -swift-version 5 -O -target "$target" -sdk "$sdk" -module-name MetroSignSaver -parse-as-library \
    -emit-object "$here/MetroSignView.swift" -o "$out/MetroSignView-$arch.o"
  clang -bundle -target "$target" -isysroot "$sdk" -o "$out/MetroSign-$arch" "$out/MetroSignView-$arch.o" \
    -framework ScreenSaver -framework AppKit -framework JavaScriptCore \
    -L "$swiftlibs" -L "$sdk/usr/lib/swift" -Wl,-rpath,/usr/lib/swift
done
lipo -create "$out/MetroSign-arm64" "$out/MetroSign-x86_64" -output "$bundle/Contents/MacOS/MetroSign"
rm -f "$out"/MetroSignView-*.o "$out"/MetroSign-arm64 "$out"/MetroSign-x86_64

cp "$here/Info.plist" "$bundle/Contents/Info.plist"
if [ -n "${VERSION:-}" ]; then
  /usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VERSION" -c "Set :CFBundleVersion $VERSION" "$bundle/Contents/Info.plist"
fi

# The picture System Settings shows for the saver in its list: the saver's own drawing of the
# sign, made small. Without thumbnail.png the list shows a generic picture. (Apple's own are
# 90 × 58 points; these are larger so they stay sharp in the bigger tiles of recent systems.)
swiftc -swift-version 5 -O "$here/render-test.swift" -o "$out/render-test"
"$out/render-test" "$bundle" "$out/thumbnail-full.png" 1440 928 1 02:48 "$(node -e 'console.log(Date.parse("2026-12-03T19:11:24Z"))')" >/dev/null
sips -z 232 360 "$out/thumbnail-full.png" --out "$bundle/Contents/Resources/thumbnail.png" >/dev/null
sips -z 464 720 "$out/thumbnail-full.png" --out "$bundle/Contents/Resources/thumbnail@2x.png" >/dev/null
rm -f "$out/thumbnail-full.png"

# The bundle's icon: the sign in miniature, in every size an .icns holds. Finder shows it once
# it has been attached to an installed copy (--install does that).
iconset="$out/MetroSign.iconset"
rm -rf "$iconset" && mkdir -p "$iconset"
(cd "$root" && node tools/make-icons.mjs --mac-icon "$out/icon-1024.png")
for size in 16 32 128 256 512; do
  sips -z $size $size "$out/icon-1024.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) "$out/icon-1024.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$bundle/Contents/Resources/MetroSign.icns"
rm -rf "$iconset" "$out/icon-1024.png"
codesign --force --sign - "$bundle" >/dev/null
echo "built $bundle"

if [ "${1:-}" = "--install" ]; then
  dest="$HOME/Library/Screen Savers"
  mkdir -p "$dest"
  rm -rf "$dest/MetroSign.saver"
  cp -R "$bundle" "$dest/"
  # Finder shows the bundle's icon only if it is attached to the installed copy (see set-icon.swift).
  swiftc -swift-version 5 -O "$here/set-icon.swift" -o "$out/set-icon"
  "$out/set-icon" "$dest/MetroSign.saver" "$dest/MetroSign.saver/Contents/Resources/MetroSign.icns" || echo "the Finder icon could not be set"
  echo "installed to $dest/MetroSign.saver"
fi
