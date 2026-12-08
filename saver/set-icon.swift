// Gives an installed screen saver its icon in Finder.
//
//   set-icon BUNDLE ICON.icns
//
// Finder does not use a .saver bundle's own icon file, so the picture is attached the way a
// custom folder icon is. saver/build.sh --install does this to the installed copy only: the
// attachment is extra data on the bundle, which a strictly checked code signature does not
// allow, so the built bundle and the released zip are left without it.

import AppKit

let args = CommandLine.arguments
guard args.count == 3, let image = NSImage(contentsOfFile: args[2]) else {
    print("usage: set-icon BUNDLE ICON.icns")
    exit(2)
}
exit(NSWorkspace.shared.setIcon(image, forFile: args[1], options: []) ? 0 : 1)
