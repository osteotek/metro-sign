## Installing

The Moscow Metro countdown sign as a screen saver. Both run the same code as [the web page](https://osteotek.github.io/metro-sign/) and draw the sign natively, with no web view. Arrivals are simulated.

**macOS — `MetroSign-macOS.zip`.** Unzip it and double-click `MetroSign.saver`, or move it to `~/Library/Screen Savers`, then choose "Metro Sign" in System Settings → Wallpaper → Screen Saver; Options picks the line and station. Apple silicon and Intel, macOS 13 or later. It is signed ad hoc, not by a registered developer, so a downloaded copy has to be allowed once under System Settings → Privacy & Security.

**Windows — `MetroSign-Windows.zip`.** Unzip it, right-click `MetroSign.scr` and choose Install; Settings in the Screen Saver dialog picks the line and station. One 64-bit file with its own .NET runtime. It is not signed, so Windows will warn about an unknown publisher. If it fails, it writes the reason to `%TEMP%\MetroSign.log`.

These files are built and published automatically from each change to `main`. The automated build runs the tests and checks that the Mac saver loads and draws a frame; nobody runs either saver on a real screen before it is published, and the Windows saver's window handling has not been tested on Windows at all.
