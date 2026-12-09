// Loads the built screen saver bundle and renders frames to PNG files, without the system's
// screen saver host. Used to check the drawing.
//
//   saver/build.sh builds it as saver/build/render-test (it also draws the saver's thumbnail)
//   saver/build/render-test saver/build/MetroSign.saver OUT.png [WIDTH HEIGHT SCALE [FIXED [NOW_MS]]]
//
// FIXED freezes the sign ("02:48", "none" for a train at the platform, "closed" for the hours
// with no trains; "run" leaves it running); NOW_MS the clock.
//
// With the environment variable SOAK=N it then steps the clock through N thirtieths of a
// second, as the screen saver host would, and reports what the view did.
// SETTINGS (JSON, the saver's own keys) and DISPLAY (1, 2, …) stand in for the saved settings
// and the display the view is on. With LIVE_WAIT=N, and settings that ask for live data, it
// first waits up to N seconds for the view to fetch that data and says what the sign made of it.

import AppKit
import ScreenSaver

let args = CommandLine.arguments
guard args.count >= 3 else {
    print("usage: render-test BUNDLE OUT.png [WIDTH HEIGHT SCALE [FIXED [NOW_MS]]]")
    exit(2)
}
let width = args.count > 3 ? Double(args[3]) ?? 1728 : 1728
let height = args.count > 4 ? Double(args[4]) ?? 1117 : 1117
let scale = args.count > 5 ? Double(args[5]) ?? 2 : 2

guard let bundle = Bundle(path: args[1]), bundle.load() else {
    print("could not load \(args[1])")
    exit(1)
}
guard let type = bundle.principalClass as? ScreenSaverView.Type,
      let view = type.init(frame: NSRect(x: 0, y: 0, width: width, height: height), isPreview: false) else {
    print("the bundle's principal class is not a screen saver view")
    exit(1)
}
if let display = ProcessInfo.processInfo.environment["DISPLAY"].flatMap({ Int($0) }) {
    view.setValue(NSNumber(value: display), forKey: "debugDisplay")
}
if let json = ProcessInfo.processInfo.environment["SETTINGS"]?.data(using: .utf8),
   let settings = try? JSONSerialization.jsonObject(with: json) as? NSDictionary {
    view.setValue(settings, forKey: "debugSettings")
} else {
    view.setValue(NSDictionary(), forKey: "debugSettings") // never the user's own saved settings
}
if args.count > 6, args[6] != "run" { view.setValue(args[6], forKey: "debugFixedCountdown") }
if args.count > 7, let now = Double(args[7]) { view.setValue(NSNumber(value: now), forKey: "debugNow") }

view.startAnimation()
view.animateOneFrame()     // loads the script and applies the settings, as the host's first frame does
if let wait = ProcessInfo.processInfo.environment["LIVE_WAIT"].flatMap({ Double($0) }), wait > 0 {
    let deadline = Date().addingTimeInterval(wait)
    while Date() < deadline, view.value(forKey: "debugLiveNote") as? String == "none" {
        RunLoop.main.run(mode: .default, before: Date().addingTimeInterval(0.2))
    }
    let note = view.value(forKey: "debugLiveNote") as? String ?? "?"
    print("live: \(note.isEmpty ? "taken by the sign" : note)")
}
view.animateOneFrame()
let started = Date()
let selector = NSSelectorFromString("debugWritePNG:scale:")
guard view.responds(to: selector) else {
    print("the view has no debugWritePNG:scale:")
    exit(1)
}
typealias Writer = @convention(c) (AnyObject, Selector, NSString, NSNumber) -> Bool
let write = unsafeBitCast(view.method(for: selector), to: Writer.self)
let ok = write(view, selector, args[2] as NSString, NSNumber(value: scale))
print(ok ? "wrote \(args[2]) (\(Int(width * scale)) × \(Int(height * scale)) px) in \(Int(Date().timeIntervalSince(started) * 1000)) ms" : "rendering failed")
// The options sheet: built, with its menus (sign, display, line, station, the sign's settings) and checkboxes.
if let sheet = view.configureSheet, let content = sheet.contentView {
    let menus = content.subviews.compactMap { $0 as? NSPopUpButton }
    let boxes = content.subviews.compactMap { $0 as? NSButton }.filter { !($0 is NSPopUpButton) && $0.title != "OK" && $0.title != "Cancel" }
    print("options sheet: \(menus.map { "\($0.numberOfItems): \($0.titleOfSelectedItem ?? "")" }.joined(separator: " | ")) | checkboxes \(boxes.map { $0.state == .on ? "on" : "off" }.joined(separator: ","))")
}

if let steps = ProcessInfo.processInfo.environment["SOAK"].flatMap({ Int($0) }), steps > 0 {
    let t0 = (args.count > 7 ? Double(args[7]) : nil) ?? Date().timeIntervalSince1970 * 1000
    var redraws = 0, longestRun = 0, run = 0
    let begun = Date()
    for i in 0..<steps {
        view.setValue(NSNumber(value: t0 + Double(i) * 1000 / 30), forKey: "debugNow")
        let before = view.value(forKey: "debugChangedFrames") as? Int ?? 0
        view.animateOneFrame()
        // A view outside a window never reports needsDisplay, so ask it how often the matrix changed.
        if (view.value(forKey: "debugChangedFrames") as? Int ?? 0) > before {
            redraws += 1
            run += 1
            longestRun = max(longestRun, run)
            if redraws % 40 == 0 { _ = write(view, selector, "/dev/null" as NSString, NSNumber(value: scale)) }
        } else {
            run = 0
        }
    }
    let seconds = Double(steps) / 30
    print(String(format: "soak: %.0f s of sign time in %.1f s; %d redraws (%.2f per second); longest run of consecutive redraws %d frames",
                 seconds, Date().timeIntervalSince(begun), redraws, Double(redraws) / seconds, longestRun))
}
exit(ok ? 0 : 1)
