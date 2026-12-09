## Installing

Metro platform signs as a screen saver: the Moscow Metro's countdown board and the New York City Subway's countdown clock. Both savers run the same code as [the web page](https://osteotek.github.io/metro-sign/) and draw the sign natively, with no web view. Trains are simulated from each system's timetable figures.

**macOS — `MetroSign-macOS.zip`.** Unzip it and double-click `MetroSign.saver`, or move it to `~/Library/Screen Savers`, then choose "Metro Sign" in System Settings → Wallpaper → Screen Saver; Options picks the sign, its line and station. Apple silicon and Intel, macOS 13 or later. It is signed ad hoc, not by a registered developer, so a downloaded copy has to be allowed once under System Settings → Privacy & Security.

**Windows — `MetroSign-Windows.zip`.** First install the **.NET Desktop Runtime, version 11 or later, x64**, which Windows does not include: [download page](https://dotnet.microsoft.com/download/dotnet/11.0) (".NET Desktop Runtime", x64), or the [installer directly](https://aka.ms/dotnet/11.0/windowsdesktop-runtime-win-x64.exe). Then unzip, right-click `MetroSign.scr` and choose Install; Settings in the Screen Saver dialog picks the sign, its line and station. It is not signed, so Windows will warn about an unknown publisher. If it fails, it writes the reason to `%TEMP%\MetroSign.log`.

These files are built and published automatically from each change to `main`. Before publishing, the automated build runs the tests, checks that the page and both savers draw the same frames of every sign, and runs this Windows saver on a Windows machine: full screen, as a preview, and with its settings dialog. The Mac saver is only checked to load and draw; nobody watches either saver on a real screen before it is published.
