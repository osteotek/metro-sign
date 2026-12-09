// macOS screen saver: a metro platform sign (Moscow's countdown board, New York's countdown
// clock, …), drawn natively.
//
// The signs themselves — fonts, layout, trains, settings, even the shape of the housing — are
// the web page's own JavaScript, run here in JavaScriptCore (metro-sign.js, bundled from ../src).
// This file asks it for the LED matrix and draws the dots, the glow and the housing with Core
// Graphics; it knows nothing about any one sign. There is no web view: web views
// inside screen savers go blank on recent macOS.

import AppKit
import JavaScriptCore
import ScreenSaver

@objc(MetroSignView)
final class MetroSignView: ScreenSaverView {
    // MARK: Settings

    private static let moduleName = Bundle(for: MetroSignView.self).bundleIdentifier ?? "com.github.osteotek.MetroSignSaver"
    private let defaults = ScreenSaverDefaults(forModuleWithName: MetroSignView.moduleName)

    /// Test hooks for saver/render-test.swift: freeze the sign ("02:48", "none", "closed") and the clock.
    @objc dynamic var debugFixedCountdown: String? {
        didSet { if context != nil { configure() } }
    }
    @objc dynamic var debugNow: NSNumber?
    /// Settings to use instead of the saved ones (same names), and the display to act as (1, 2, …).
    @objc dynamic var debugSettings: NSDictionary? {
        didSet { if context != nil { configure() } }
    }
    @objc dynamic var debugDisplay: NSNumber?
    /// How many times the LED matrix has changed since the view was created.
    @objc dynamic private(set) var debugChangedFrames = 0
    /// What became of the last fetch of live data: "" if the sign took it, else why not ("none" before any).
    @objc dynamic private(set) var debugLiveNote = "none"

    /// The time the sign shows, in epoch milliseconds.
    private var nowMs: Double { debugNow?.doubleValue ?? Date().timeIntervalSince1970 * 1000 }

    // MARK: The sign's logic (JavaScript)

    private var context: JSContext?
    private var api: JSValue?
    private var cols = 256
    private var rows = 96
    private var leds = [UInt8]()                     // palette index per LED, as last read
    private var palette: [UInt8: (CGFloat, CGFloat, CGFloat)] = [:]
    private var sliding = false
    private var clockKey = ""                        // the time the clock's hands were last read for
    private var clockHands = [[CGPoint]]()           // the hands, as polygons in LED pitches from the housing's corner
    private var lastSecond = -1
    private var stopped = false

    // Live data, where the settings ask for it and the sign has it: the script says what to fetch
    // and how often, this view fetches it and hands it back. The screen saver host is sandboxed
    // but may make outgoing connections (com.apple.security.network.client).
    private var liveURLs: [URL] = []
    private var liveInterval: TimeInterval = 30
    private var liveTimer: Timer?
    private var liveRound = 0                        // goes up whenever fetching is stopped or started afresh
    private lazy var liveSession: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 20
        config.httpAdditionalHeaders = ["User-Agent": "MetroSign-screen-saver"]
        return URLSession(configuration: config)
    }()

    // MARK: Drawing caches (rebuilt when the view's size or scale changes)

    private struct Layout: Equatable {
        var size: CGSize
        var scale: CGFloat
        var pitch: Int          // device pixels per LED
        var u: CGFloat          // points per LED
        var origin: CGPoint     // top-left of the housing, in points
    }

    private var layout: Layout?
    private var backdrop: CGImage?                   // everything behind the LEDs
    private var overlay: CGImage?                    // reflections and pictograms, over the LEDs
    private var panel: CGContext?                    // the LED matrix at device resolution
    private var panelLeds = [UInt8]()                // what is currently drawn into `panel`
    private var sprites: [UInt8: CGImage] = [:]      // one LED cell per palette index
    private var glow: CGImage?
    private var glowLeds = [UInt8]()

    /// The box around the LED matrix as the sign's module describes it, in LED pitches.
    private struct Housing {
        var size = CGSize(width: 284, height: 134)
        var panel = CGPoint(x: 14, y: 13)
        var front = CGRect(x: 0, y: 0, width: 284, height: 124)
        var radius: CGFloat = 21
        var box: (rect: CGRect, radius: CGFloat)?        // the steel box behind the front
        var arm: (y: CGFloat, height: CGFloat)?          // a bracket arm to the wall on the left
        var poles: (x: [CGFloat], width: CGFloat)?       // poles up to the ceiling
        var pins = false                                 // the two pictograms under the screen
        var ceiling = [CGPoint](), glint = [CGPoint]()   // reflections, from the front's corner
        var seams = [(CGPoint, CGPoint)]()
        var gap = 0.2, corner: CGFloat = 0.28            // the LED dots: gap and roundness, in parts of a pitch
        var unlit = 0x111216, unlitAlpha: CGFloat = 0.35, back = 0x040405
        var frontColor: Int?                             // a painted metal face instead of black glass
        var windows: [CGRect]?                           // where the matrix has LEDs, in LEDs; nil: everywhere
        var labels = [(rect: CGRect, image: CGImage)]()  // words printed on the box, as pictures
        // An analogue clock in a box of its own beside the display: see src/core/analog-clock.js.
        var clock: (box: CGRect, centre: CGPoint, radius: CGFloat, dial: Int, ink: Int, marks: [[CGPoint]])?

        init() {}

        init(_ d: [AnyHashable: Any]) {
            func n(_ value: Any?) -> CGFloat { CGFloat((value as? NSNumber)?.doubleValue ?? 0) }
            func dict(_ value: Any?) -> [AnyHashable: Any]? { value as? [AnyHashable: Any] }
            func points(_ value: Any?) -> [CGPoint] {
                (value as? [[Any]] ?? []).filter { $0.count >= 2 }.map { CGPoint(x: n($0[0]), y: n($0[1])) }
            }
            func hex(_ value: Any?, _ fallback: Int) -> Int {
                guard let text = value as? String, let rgb = Int(text.dropFirst(), radix: 16) else { return fallback }
                return rgb
            }
            size = CGSize(width: n(d["width"]), height: n(d["height"]))
            if let p = dict(d["panel"]) { panel = CGPoint(x: n(p["x"]), y: n(p["y"])) }
            if let f = dict(d["front"]) {
                front = CGRect(x: n(f["x"]), y: n(f["y"]), width: n(f["width"]), height: n(f["height"]))
                radius = n(f["radius"])
                if f["color"] is String { frontColor = hex(f["color"], 0) }
            }
            if let c = dict(d["clock"]), let b = dict(c["box"]) {
                let marks = (c["marks"] as? [Any] ?? []).map { points($0) }
                clock = (CGRect(x: n(b["x"]), y: n(b["y"]), width: n(b["width"]), height: n(b["height"])),
                         CGPoint(x: n(c["cx"]), y: n(c["cy"])), n(c["radius"]), hex(c["dial"], 0xFFFFFF), hex(c["ink"], 0), marks)
            }
            for item in d["labels"] as? [Any] ?? [] {
                // A picture of one bit a pixel, kept as runs (see src/core/picture.js), in the label's colour.
                guard let l = dict(item), let p = dict(l["picture"]), let runs = p["runs"] as? String else { continue }
                let w = Int(n(p["width"])), h = Int(n(p["height"])), rgb = hex(l["color"], 0xFFFFFF)
                guard w > 0, h > 0 else { continue }
                var pixels = [UInt8](repeating: 0, count: w * h * 4)
                for (y, row) in runs.split(separator: ",", omittingEmptySubsequences: false).enumerated() where y < h {
                    var x = 0, lit = false
                    for run in row.split(separator: " ") {
                        let count = Int(run) ?? 0
                        if lit {
                            for i in x..<min(w, x + count) {
                                let o = (y * w + i) * 4
                                pixels[o] = UInt8((rgb >> 16) & 0xff); pixels[o + 1] = UInt8((rgb >> 8) & 0xff); pixels[o + 2] = UInt8(rgb & 0xff); pixels[o + 3] = 255
                            }
                        }
                        x += count
                        lit.toggle()
                    }
                }
                guard let provider = CGDataProvider(data: Data(pixels) as CFData),
                      let image = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4,
                                          space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                          bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                                          provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { continue }
                labels.append((CGRect(x: n(l["x"]), y: n(l["y"]), width: n(l["width"]), height: n(l["height"])), image))
            }
            if let list = d["windows"] as? [Any] {
                windows = list.compactMap { dict($0) }.map { CGRect(x: n($0["x"]), y: n($0["y"]), width: n($0["width"]), height: n($0["height"])) }
            }
            if let b = dict(d["box"]) {
                box = (CGRect(x: n(b["x"]), y: n(b["y"]), width: n(b["width"]), height: n(b["height"])), n(b["radius"]))
            }
            if let m = dict(d["mount"]) {
                if m["kind"] as? String == "arm" { arm = (n(m["y"]), n(m["height"])) }
                if m["kind"] as? String == "poles" { poles = ((m["x"] as? [Any] ?? []).map { n($0) }, n(m["width"])) }
            }
            pins = d["marks"] as? String == "pins"
            if let r = dict(d["reflection"]) {
                ceiling = points(r["ceiling"])
                glint = points(r["glint"])
                seams = (r["seams"] as? [[Any]] ?? []).filter { $0.count >= 4 }.map {
                    (CGPoint(x: n($0[0]), y: n($0[1])), CGPoint(x: n($0[2]), y: n($0[3])))
                }
            }
            if let led = dict(d["led"]) {
                gap = Double(n(led["gap"]))
                corner = n(led["corner"])
                unlit = hex(led["unlit"], unlit)
                unlitAlpha = n(led["unlitAlpha"])
                back = hex(led["back"], back)
            }
        }
    }

    private var housing = Housing()

    // MARK: Life cycle

    override init?(frame: NSRect, isPreview: Bool) {
        super.init(frame: frame, isPreview: isPreview)
        animationTimeInterval = 1.0 / 30.0
        DistributedNotificationCenter.default().addObserver(
            self, selector: #selector(screenSaverWillStop), name: Notification.Name("com.apple.screensaver.willstop"), object: nil)
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
    }

    deinit {
        DistributedNotificationCenter.default().removeObserver(self)
    }

    override var isFlipped: Bool { true }
    override var isOpaque: Bool { true }

    override func startAnimation() {
        super.startAnimation()
        stopped = false
        lastSecond = -1
        startLive()
    }

    override func stopAnimation() {
        super.stopAnimation()
        stopLive()
    }

    /// Recent macOS keeps a dismissed saver's view alive; stop working once it is told to go.
    @objc private func screenSaverWillStop() {
        stopped = true
        stopLive()
    }

    // MARK: JavaScript

    private func loadLogic() {
        guard context == nil else { return }
        guard let url = Bundle(for: MetroSignView.self).url(forResource: "metro-sign", withExtension: "js"),
              let source = try? String(contentsOf: url, encoding: .utf8),
              let ctx = JSContext() else {
            NSLog("MetroSign: metro-sign.js is missing from the bundle")
            return
        }
        ctx.exceptionHandler = { _, error in NSLog("MetroSign: JavaScript error: \(error?.toString() ?? "unknown")") }
        ctx.evaluateScript(source, withSourceURL: url)
        guard let api = ctx.objectForKeyedSubscript("MetroSign"), api.isObject else {
            NSLog("MetroSign: the script did not define MetroSign")
            return
        }
        context = ctx
        self.api = api
        configure()
    }

    // Saved settings are names and text values; what the names mean is the script's business
    // (saver/entry.js). Earlier versions saved numbers and booleans, which read as text too.
    private func storedValues() -> [String: Any] {
        if let debugSettings { return debugSettings as? [String: Any] ?? [:] }
        var stored: [String: Any] = [:]
        let names = api?.invokeMethod("storedNames", withArguments: [])?.toArray() ?? []
        for case let name as String in names {
            if let value = defaults?.object(forKey: name) { stored[name] = Self.text(value) }
        }
        return stored
    }

    private static func text(_ value: Any) -> String {
        if let string = value as? String { return string }
        if let number = value as? NSNumber { return number.stringValue }
        return "\(value)"
    }

    /// Which display this view is on, counting from 1 in the system's order (the preview acts as 1).
    private var displayNumber: Int {
        if let debugDisplay { return debugDisplay.intValue }
        guard !isPreview, let screen = window?.screen, let index = NSScreen.screens.firstIndex(of: screen) else { return 1 }
        return index + 1
    }

    /// Applies the saved settings (or the defaults) to the sign.
    private func configure() {
        guard let api else { return }
        guard let chosen = api.invokeMethod("configure", withArguments: [storedValues(), displayNumber, debugFixedCountdown ?? ""]),
              chosen.isObject else { return }
        cols = Int(chosen.forProperty("width").toInt32())
        rows = Int(chosen.forProperty("height").toInt32())
        housing = Housing(chosen.forProperty("housing").toDictionary() ?? [:])
        // The colour of every palette index the frames use; index 0 is an unlit LED.
        palette.removeAll()
        for (index, hex) in (chosen.forProperty("palette").toArray() ?? []).enumerated() {
            if let hex = hex as? String, let rgb = Self.rgb(hex) { palette[UInt8(index)] = rgb }
        }
        // Live data to fetch, if the settings ask for it.
        liveURLs = []
        if let live = chosen.forProperty("live"), live.isObject {
            liveURLs = (live.forProperty("urls").toArray() ?? []).compactMap { ($0 as? String).flatMap(URL.init(string:)) }
            liveInterval = max(10, live.forProperty("interval").toDouble())
        }
        if isAnimating || debugSettings != nil { startLive() } else { stopLive() }
        configuredDisplay = displayNumber
        layout = nil            // another sign has another size and another housing
        leds.removeAll()
        sprites.removeAll()
        panelLeds.removeAll()
        glowLeds.removeAll()
        lastSecond = -1
    }

    private var configuredDisplay = 0

    // MARK: Live data

    /// Fetches now and then every liveInterval seconds, until stopped.
    private func startLive() {
        stopLive()
        guard !liveURLs.isEmpty, !stopped else { return }
        fetchLive()
        let timer = Timer(timeInterval: liveInterval, repeats: true) { [weak self] _ in self?.fetchLive() }
        RunLoop.main.add(timer, forMode: .common)
        liveTimer = timer
    }

    private func stopLive() {
        liveTimer?.invalidate()
        liveTimer = nil
        liveRound += 1
    }

    /// Fetches every address and hands the lot to the script. Any failure leaves the sign as it
    /// is: without live data it shows simulated trains.
    private func fetchLive() {
        let urls = liveURLs, round = liveRound
        var bodies = [Data?](repeating: nil, count: urls.count)
        let group = DispatchGroup()
        let lock = NSLock()
        for (index, url) in urls.enumerated() {
            group.enter()
            liveSession.dataTask(with: url) { data, response, _ in
                if let data, (response as? HTTPURLResponse)?.statusCode == 200 {
                    lock.lock()
                    bodies[index] = data
                    lock.unlock()
                }
                group.leave()
            }.resume()
        }
        group.notify(queue: .main) { [weak self] in
            guard let self, round == self.liveRound, let api = self.api else { return }
            let fetched = bodies.compactMap { $0?.base64EncodedString() }
            guard fetched.count == urls.count else {
                self.debugLiveNote = "could not be fetched"
                return
            }
            self.debugLiveNote = api.invokeMethod("feed", withArguments: [fetched, self.nowMs])?.toString() ?? "no answer from the script"
            self.lastSecond = -1        // draw it at the next tick
        }
    }

    /// Reads the LED matrix for this instant. Returns true if it differs from the last one read.
    private func readFrame() -> Bool {
        loadLogic()
        guard let api, let ctx = context else { return false }
        guard let result = api.invokeMethod("frame", withArguments: [nowMs]), result.isObject,
              let data = result.forProperty("data"), data.isObject else { return false }
        sliding = result.forProperty("sliding").toBool()
        // A clock beside the sign: its hands, whenever they have moved.
        var handsMoved = false
        if let clock = result.forProperty("clock"), clock.isObject, let key = clock.forProperty("key")?.toString(), key != clockKey {
            clockKey = key
            clockHands = (clock.forProperty("hands")?.toArray() ?? []).map { hand in
                (hand as? [[Any]] ?? []).filter { $0.count >= 2 }.map { CGPoint(x: ($0[0] as? NSNumber)?.doubleValue ?? 0, y: ($0[1] as? NSNumber)?.doubleValue ?? 0) }
            }
            handsMoved = true
        }
        let ref = ctx.jsGlobalContextRef
        let count = JSObjectGetTypedArrayLength(ref, data.jsValueRef, nil)
        guard count == cols * rows, let bytes = JSObjectGetTypedArrayBytesPtr(ref, data.jsValueRef, nil) else { return false }
        let fresh = [UInt8](UnsafeBufferPointer(start: bytes.assumingMemoryBound(to: UInt8.self), count: count))
        if fresh == leds { return handsMoved }
        leds = fresh
        return true
    }

    override func animateOneFrame() {
        guard !stopped else { return }
        if context != nil, configuredDisplay != displayNumber {   // its window has reached its screen
            configure()
            leds.removeAll()
        }
        // The screen changes once a second, except while something on it is moving.
        let second = Int(nowMs / 1000)
        guard sliding || second != lastSecond || leds.isEmpty else { return }
        lastSecond = second
        if readFrame() {
            debugChangedFrames += 1
            needsDisplay = true
        }
    }

    // MARK: Drawing

    override func draw(_ rect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        if leds.isEmpty { _ = readFrame() }
        compose(in: ctx, size: bounds.size, scale: window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 2)
    }

    /// Draws the whole scene into a context whose origin is top-left and whose unit is a point.
    private func compose(in ctx: CGContext, size: CGSize, scale: CGFloat) {
        prepare(size: size, scale: scale)
        guard let layout else {
            ctx.setFillColor(CGColor(gray: 0, alpha: 1))
            ctx.fill(CGRect(origin: .zero, size: size))
            return
        }
        let u = layout.u
        if let backdrop { Self.draw(backdrop, in: CGRect(origin: .zero, size: size), ctx) }

        let panelRect = CGRect(x: layout.origin.x + housing.panel.x * u, y: layout.origin.y + housing.panel.y * u,
                               width: CGFloat(cols) * u, height: CGFloat(rows) * u)
        updatePanel()
        if let image = panel?.makeImage() {
            ctx.saveGState()
            ctx.interpolationQuality = .none
            Self.draw(image, in: panelRect, ctx)
            ctx.restoreGState()
        }
        updateGlow(u: u)
        if let glow {
            ctx.saveGState()
            ctx.addPath(glassPath(layout))
            ctx.clip()
            ctx.interpolationQuality = .high
            ctx.setBlendMode(.screen)
            ctx.setAlpha(u < 4 ? 0.7 : 0.5)
            Self.draw(glow, in: panelRect, ctx)
            ctx.restoreGState()
        }
        if let overlay {
            Self.draw(overlay, in: frontRect(layout), ctx)
        }
        if let clock = housing.clock {
            // The clock's hands, over the dial drawn with the housing.
            ctx.setFillColor(Self.color(clock.ink))
            for hand in clockHands where hand.count > 2 {
                ctx.addLines(between: hand.map { CGPoint(x: layout.origin.x + $0.x * u, y: layout.origin.y + $0.y * u) })
                ctx.closePath()
                ctx.fillPath()
            }
        }
    }

    /// Works out the LED size for this view and rebuilds the cached layers if it changed.
    private func prepare(size: CGSize, scale: CGFloat) {
        guard size.width > 0, size.height > 0 else { layout = nil; return }
        let fit = min(size.width * 0.94 / housing.size.width, size.height * 0.9 / housing.size.height)
        let pitch = max(1, Int(floor(fit * scale)))     // whole device pixels per LED keeps dots crisp
        let u = CGFloat(pitch) / scale
        let snap = { (v: CGFloat) in (v * scale).rounded() / scale }
        let origin = CGPoint(x: snap((size.width - housing.size.width * u) / 2), y: snap((size.height - housing.size.height * u) / 2))
        let next = Layout(size: size, scale: scale, pitch: pitch, u: u, origin: origin)
        guard next != layout else { return }
        layout = next
        backdrop = Self.render(size: size, scale: scale) { self.drawBackdrop($0, next) }
        overlay = Self.render(size: CGSize(width: housing.front.width * u, height: housing.front.height * u), scale: scale) { self.drawOverlay($0, u) }
        panel = Self.bitmap(width: cols * pitch, height: rows * pitch)
        panelLeds.removeAll()
        sprites.removeAll()
        glowLeds.removeAll()
    }

    /// The glass front, in the view's points.
    private func frontRect(_ layout: Layout) -> CGRect {
        let u = layout.u, f = housing.front
        return CGRect(x: layout.origin.x + f.minX * u, y: layout.origin.y + f.minY * u, width: f.width * u, height: f.height * u)
    }

    private func glassPath(_ layout: Layout) -> CGPath {
        CGPath(roundedRect: frontRect(layout), cornerWidth: housing.radius * layout.u, cornerHeight: housing.radius * layout.u, transform: nil)
    }

    // MARK: LED matrix

    /// One LED cell: the panel's black with a dot in the given colour (nil: an unlit LED).
    private func sprite(_ rgb: (CGFloat, CGFloat, CGFloat)?, pitch p: Int) -> CGImage? {
        guard let ctx = Self.bitmap(width: p, height: p) else { return nil }
        let cell = CGRect(x: 0, y: 0, width: p, height: p)
        ctx.setFillColor(Self.color(housing.back))
        ctx.fill(cell)
        if let rgb {
            ctx.setFillColor(CGColor(srgbRed: rgb.0, green: rgb.1, blue: rgb.2, alpha: 1))
        } else {
            ctx.setFillColor(Self.color(housing.unlit, alpha: housing.unlitAlpha))
        }
        if p < 3 {
            if rgb != nil { ctx.fill(cell) }
            return ctx.makeImage()
        }
        let gap = max(1, Int((Double(p) * housing.gap).rounded()))
        let dotSize = CGFloat(p - gap)
        // The dot sits towards the cell's top-left, as on the page; this context's y runs upwards.
        let dot = CGRect(x: CGFloat(gap / 2), y: CGFloat(p - gap / 2) - dotSize, width: dotSize, height: dotSize)
        let path = CGPath(roundedRect: dot, cornerWidth: dotSize * housing.corner, cornerHeight: dotSize * housing.corner, transform: nil)
        ctx.addPath(path)
        ctx.fillPath()
        if rgb != nil, p >= 6, let core = CGGradient(
            colorsSpace: CGColorSpace(name: CGColorSpace.sRGB),
            colors: [CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.55), CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 0)] as CFArray,
            locations: [0, 1]) {
            // A brighter core, as a lit LED die looks through its lens.
            ctx.addPath(path)
            ctx.clip()
            let centre = CGPoint(x: CGFloat(p) / 2, y: CGFloat(p) / 2)
            ctx.drawRadialGradient(core, startCenter: centre, startRadius: 0, endCenter: centre, endRadius: dotSize * 0.6, options: [])
        }
        return ctx.makeImage()
    }

    /// Repaints only the LEDs that changed since the panel was last drawn.
    private func updatePanel() {
        guard let panel, let layout, leds.count == cols * rows else { return }
        let p = layout.pitch
        let all = panelLeds.count != leds.count
        if all { panelLeds = [UInt8](repeating: 255, count: leds.count) }
        panel.interpolationQuality = .none
        for i in 0..<leds.count where leds[i] != panelLeds[i] {
            let value = leds[i]
            // Outside the housing's windows there are no LEDs: the panel stays clear there.
            if let windows = housing.windows, !windows.contains(where: { $0.contains(CGPoint(x: CGFloat(i % cols) + 0.5, y: CGFloat(i / cols) + 0.5)) }) {
                panelLeds[i] = value
                continue
            }
            if sprites[value] == nil { sprites[value] = sprite(value == 0 ? nil : palette[value] ?? (1, 1, 1), pitch: p) }
            guard let image = sprites[value] else { continue }
            // Bitmap contexts have their origin at the bottom-left.
            let x = (i % cols) * p
            let y = (rows - 1 - i / cols) * p
            panel.draw(image, in: CGRect(x: x, y: y, width: p, height: p))
            panelLeds[i] = value
        }
    }

    /// The glow: the lit LEDs as a tiny picture, blurred, later stretched over the panel.
    private func updateGlow(u: CGFloat) {
        guard leds.count == cols * rows, leds != glowLeds else { return }
        glowLeds = leds
        // Spread 1.3 LEDs, but never less than 5.2 points: tighter than that it cannot be seen.
        let sigma = max(1.3, 5.2 / Double(u))
        let radius = max(1, Int((sigma * 3).rounded(.up)))
        var kernel = (-radius...radius).map { exp(-Double($0 * $0) / (2 * sigma * sigma)) }
        let total = kernel.reduce(0, +)
        kernel = kernel.map { $0 / total }

        let n = cols * rows
        var src = [Float](repeating: 0, count: n * 4)   // premultiplied RGBA
        for i in 0..<n where leds[i] != 0 {
            let c = palette[leds[i]] ?? (1, 1, 1)
            src[i * 4] = Float(c.0); src[i * 4 + 1] = Float(c.1); src[i * 4 + 2] = Float(c.2); src[i * 4 + 3] = 1
        }
        var tmp = [Float](repeating: 0, count: n * 4)
        for y in 0..<rows {                               // horizontal pass
            for x in 0..<cols {
                for k in -radius...radius {
                    let xx = x + k
                    guard xx >= 0, xx < cols else { continue }
                    let w = Float(kernel[k + radius]), s = (y * cols + xx) * 4, d = (y * cols + x) * 4
                    guard src[s + 3] != 0 else { continue }
                    tmp[d] += src[s] * w; tmp[d + 1] += src[s + 1] * w; tmp[d + 2] += src[s + 2] * w; tmp[d + 3] += src[s + 3] * w
                }
            }
        }
        var out = [UInt8](repeating: 0, count: n * 4)
        for y in 0..<rows {                               // vertical pass
            for x in 0..<cols {
                var r: Float = 0, g: Float = 0, b: Float = 0, a: Float = 0
                for k in -radius...radius {
                    let yy = y + k
                    guard yy >= 0, yy < rows else { continue }
                    let w = Float(kernel[k + radius]), s = (yy * cols + x) * 4
                    r += tmp[s] * w; g += tmp[s + 1] * w; b += tmp[s + 2] * w; a += tmp[s + 3] * w
                }
                let d = (y * cols + x) * 4
                out[d] = UInt8(min(255, r * 255)); out[d + 1] = UInt8(min(255, g * 255))
                out[d + 2] = UInt8(min(255, b * 255)); out[d + 3] = UInt8(min(255, a * 255))
            }
        }
        guard let provider = CGDataProvider(data: Data(out) as CFData) else { return }
        glow = CGImage(width: cols, height: rows, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: cols * 4,
                       space: CGColorSpace(name: CGColorSpace.sRGB)!,
                       bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                       provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    }

    // MARK: Housing

    /// The room, the mount and the housing up to the glass: everything the LEDs sit on.
    private func drawBackdrop(_ ctx: CGContext, _ layout: Layout) {
        let size = layout.size, u = layout.u, o = layout.origin
        // Wall: lighter at the top centre, falling off to near black.
        ctx.setFillColor(Self.color(0x131416))
        ctx.fill(CGRect(origin: .zero, size: size))
        if let wall = Self.gradient([(0x3b3d42, 1, 0), (0x232427, 1, 0.45), (0x131416, 1, 1)]) {
            ctx.saveGState()
            ctx.translateBy(x: size.width / 2, y: 0)
            ctx.scaleBy(x: size.width * 1.2 / (size.height * 0.9), y: 1)
            ctx.drawRadialGradient(wall, startCenter: .zero, startRadius: 0, endCenter: .zero, endRadius: size.height * 0.9, options: [])
            ctx.restoreGState()
        }
        ctx.translateBy(x: o.x, y: o.y)

        // The mount: a bracket arm running off to the left wall, or poles up to the ceiling.
        let steel: [(Int, CGFloat, CGFloat)] = [(0x0d0d0e, 1, 0), (0x222326, 1, 0.55), (0x0b0b0c, 1, 1)]
        if let arm = housing.arm {
            Self.fill(CGRect(x: -o.x, y: arm.y * u, width: o.x + 12 * u, height: arm.height * u), steel, ctx)
        }
        if let poles = housing.poles {
            // Each runs from the top of the screen to just behind the front's upper edge.
            for x in poles.x {
                let pole = CGRect(x: (x - poles.width / 2) * u, y: -o.y, width: poles.width * u, height: o.y + (housing.front.minY + 2) * u)
                Self.fill(pole, steel, ctx, across: true)
            }
        }

        // The steel box behind the glass; its lower edge shows under the front.
        if let (rect, radius) = housing.box {
            let box = CGRect(x: rect.minX * u, y: rect.minY * u, width: rect.width * u, height: rect.height * u)
            let boxPath = CGPath(roundedRect: box, cornerWidth: radius * u, cornerHeight: radius * u, transform: nil)
            ctx.saveGState()
            // Shadow offsets are in device pixels, y up, whatever the current transform.
            ctx.setShadow(offset: CGSize(width: 0, height: -6 * u * layout.scale), blur: 14 * u * layout.scale, color: CGColor(gray: 0, alpha: 0.45))
            ctx.addPath(boxPath)
            ctx.setFillColor(Self.color(0x2c2e31))
            ctx.fillPath()
            ctx.restoreGState()
            ctx.saveGState()
            ctx.addPath(boxPath)
            ctx.clip()
            Self.fill(box, [(0x17181a, 1, 0), (0x2c2e31, 1, 0.78), (0x55585c, 1, 0.9), (0x1d1e20, 1, 1)], ctx)
            ctx.restoreGState()
        }

        let f = housing.front, r = housing.radius
        let front = CGRect(x: f.minX * u, y: f.minY * u, width: f.width * u, height: f.height * u)
        let rounded = { (rect: CGRect, radius: CGFloat) in CGPath(roundedRect: rect, cornerWidth: max(0, radius), cornerHeight: max(0, radius), transform: nil) }
        if let paint = housing.frontColor {
            // A painted metal face: a darker line under its lower edge, a darker rim, a darker
            // band along the top, and a dark-edged window wherever the matrix has LEDs.
            let shade = { (part: CGFloat) -> CGColor in
                CGColor(srgbRed: CGFloat((paint >> 16) & 0xff) / 255 * part, green: CGFloat((paint >> 8) & 0xff) / 255 * part,
                        blue: CGFloat(paint & 0xff) / 255 * part, alpha: 1)
            }
            ctx.addPath(rounded(front.offsetBy(dx: 0, dy: u), r * u))
            ctx.setFillColor(shade(0.4))
            ctx.fillPath()
            ctx.addPath(rounded(front, r * u))
            ctx.setFillColor(shade(0.55))
            ctx.fillPath()
            let face = rounded(front.insetBy(dx: 0.5 * u, dy: 0.5 * u), (r - 0.5) * u)
            ctx.addPath(face)
            ctx.setFillColor(shade(1))
            ctx.fillPath()
            ctx.saveGState()
            ctx.addPath(face)
            ctx.clip()
            ctx.setFillColor(shade(0.62))
            ctx.fill(CGRect(x: front.minX, y: front.minY, width: front.width, height: 4 * u))
            ctx.restoreGState()
            ctx.setFillColor(Self.color(0x0b0a09))
            for w in housing.windows ?? [] {
                ctx.fill(CGRect(x: (housing.panel.x + w.minX - 1) * u, y: (housing.panel.y + w.minY - 1) * u, width: (w.width + 2) * u, height: (w.height + 2) * u))
            }
            if let clock = housing.clock {
                // The clock's box, painted like the display's; its dial and marks.
                let box = CGRect(x: clock.box.minX * u, y: clock.box.minY * u, width: clock.box.width * u, height: clock.box.height * u)
                ctx.addPath(rounded(box.offsetBy(dx: 0, dy: u), r * u))
                ctx.setFillColor(shade(0.4))
                ctx.fillPath()
                ctx.addPath(rounded(box, r * u))
                ctx.setFillColor(shade(0.55))
                ctx.fillPath()
                let inner = rounded(box.insetBy(dx: 0.5 * u, dy: 0.5 * u), (r - 0.5) * u)
                ctx.addPath(inner)
                ctx.setFillColor(shade(1))
                ctx.fillPath()
                ctx.saveGState()
                ctx.addPath(inner)
                ctx.clip()
                ctx.setFillColor(shade(0.62))
                ctx.fill(CGRect(x: box.minX, y: box.minY, width: box.width, height: 4 * u))
                ctx.restoreGState()
                ctx.setFillColor(Self.color(clock.dial))
                ctx.fillEllipse(in: CGRect(x: (clock.centre.x - clock.radius) * u, y: (clock.centre.y - clock.radius) * u, width: 2 * clock.radius * u, height: 2 * clock.radius * u))
                ctx.setFillColor(Self.color(clock.ink))
                for mark in clock.marks where mark.count > 2 {
                    ctx.addLines(between: mark.map { CGPoint(x: $0.x * u, y: $0.y * u) })
                    ctx.closePath()
                    ctx.fillPath()
                }
            }
            ctx.interpolationQuality = .high
            for label in housing.labels {
                Self.draw(label.image, in: CGRect(x: label.rect.minX * u, y: label.rect.minY * u, width: label.rect.width * u, height: label.rect.height * u), ctx)
            }
            return
        }
        // Glass front: a lighter line under its lower edge, a grey rim, then black.
        ctx.addPath(rounded(front.offsetBy(dx: 0, dy: u), r * u))
        ctx.setFillColor(Self.color(0x3a3c40))
        ctx.fillPath()
        ctx.addPath(rounded(front, r * u))
        ctx.setFillColor(Self.color(0x1c1d20))
        ctx.fillPath()
        ctx.addPath(rounded(front.insetBy(dx: 1.2 * u, dy: 1.2 * u), (r - 1.2) * u))
        ctx.setFillColor(Self.color(0x000000))
        ctx.fillPath()
        ctx.addPath(rounded(front.insetBy(dx: 1.7 * u, dy: 1.7 * u), (r - 1.7) * u))
        ctx.setFillColor(Self.color(0x050506))
        ctx.fillPath()
    }

    /// What lies over the LEDs: the pictograms with the light sensor (where the sign has them),
    /// and the reflections. Drawn from the front's own corner.
    private func drawOverlay(_ ctx: CGContext, _ u: CGFloat) {
        let front = CGRect(x: 0, y: 0, width: housing.front.width * u, height: housing.front.height * u)
        ctx.addPath(CGPath(roundedRect: front, cornerWidth: housing.radius * u, cornerHeight: housing.radius * u, transform: nil))
        ctx.clip()
        if housing.pins { drawPins(ctx, u, front) }
        drawReflections(ctx, u)
    }

    private func drawPins(_ ctx: CGContext, _ u: CGFloat, _ front: CGRect) {

        // Pictograms: two map pins, 8 pitches square, with the sensor between them.
        let icon = 8 * u, sensor = 2.6 * u, gap = 3.2 * u
        let row = icon * 2 + sensor + gap * 2
        let top = front.height - 3.5 * u - icon
        var x = (front.width - row) / 2
        for kind in 0..<2 {
            ctx.saveGState()
            ctx.translateBy(x: x, y: top)
            ctx.scaleBy(x: icon / 24, y: icon / 24)
            let pin = CGMutablePath()
            pin.move(to: CGPoint(x: 12, y: 22))
            pin.addCurve(to: CGPoint(x: 5, y: 10.5), control1: CGPoint(x: 8, y: 17.4), control2: CGPoint(x: 5, y: 14))
            pin.addArc(center: CGPoint(x: 12, y: 10.5), radius: 7, startAngle: .pi, endAngle: 0, clockwise: false)
            pin.addCurve(to: CGPoint(x: 12, y: 22), control1: CGPoint(x: 19, y: 14), control2: CGPoint(x: 16, y: 17.4))
            pin.closeSubpath()
            if kind == 0 {
                pin.addEllipse(in: CGRect(x: 8.4, y: 6.9, width: 7.2, height: 7.2))
                pin.addEllipse(in: CGRect(x: 11, y: 9.5, width: 2, height: 2))
            } else {
                pin.addLines(between: [CGPoint(x: 8.3, y: 13.5), CGPoint(x: 9.8, y: 8), CGPoint(x: 12, y: 11.6),
                                       CGPoint(x: 14.2, y: 8), CGPoint(x: 15.7, y: 13.5)])
            }
            ctx.addPath(pin)
            ctx.setStrokeColor(Self.color(0x6d7076))
            ctx.setLineWidth(1.6)
            ctx.setLineCap(.round)
            ctx.setLineJoin(.round)
            ctx.strokePath()
            ctx.restoreGState()
            x += icon + gap
            if kind == 0 {
                let dot = CGRect(x: x, y: top + (icon - sensor) / 2, width: sensor, height: sensor)
                ctx.setFillColor(Self.color(0x16171a))
                ctx.fillEllipse(in: dot)
                ctx.setStrokeColor(CGColor(gray: 1, alpha: 0.06))
                ctx.setLineWidth(0.3 * u)
                ctx.strokeEllipse(in: dot)
                x += sensor + gap
            }
        }

    }

    /// Reflections: the bright ceiling with its panel joints, and a glint. Coordinates are in
    /// LED pitches, as in the page's SVG.
    private func drawReflections(_ ctx: CGContext, _ u: CGFloat) {
        func path(_ points: [CGPoint]) -> CGPath {
            let p = CGMutablePath()
            p.addLines(between: points)
            p.closeSubpath()
            return p
        }
        ctx.scaleBy(x: u, y: u)
        if housing.ceiling.count > 2 {
            // Brightest at the top left, fading down and a little to the right.
            let ceiling = path(housing.ceiling), box = ceiling.boundingBox
            ctx.saveGState()
            ctx.addPath(ceiling)
            ctx.clip()
            if let g = Self.gradient([(0xffffff, 0.11, 0), (0xffffff, 0.04, 0.7), (0xffffff, 0.015, 1)]) {
                ctx.drawLinearGradient(g, start: CGPoint(x: box.minX, y: box.minY), end: CGPoint(x: box.minX + box.width / 4, y: box.maxY),
                                       options: [.drawsAfterEndLocation])
            }
            ctx.restoreGState()
        }
        ctx.setStrokeColor(CGColor(gray: 0, alpha: 0.55))
        ctx.setLineWidth(0.6)
        for (a, b) in housing.seams {
            ctx.move(to: a)
            ctx.addLine(to: b)
        }
        ctx.strokePath()
        if housing.glint.count > 2 {
            let glint = path(housing.glint), box = glint.boundingBox
            ctx.addPath(glint)
            ctx.clip()
            if let g = Self.gradient([(0xffffff, 0, 0), (0xffffff, 0.056, 0.5), (0xffffff, 0, 1)]) {
                ctx.drawLinearGradient(g, start: CGPoint(x: box.minX, y: 0), end: CGPoint(x: box.maxX, y: 0), options: [])
            }
        }
    }

    // MARK: Options sheet
    //
    // Built from what the script says the chosen sign has: its lines and stations, and its
    // settings as menus and checkboxes. Nothing here is particular to a sign.

    private var sheet: NSWindow?
    private var sheetStored: [String: Any] = [:]     // the saved values the sheet was opened with
    private var signPopup: NSPopUpButton?
    private var displayPopup: NSPopUpButton?
    private var groupPopup: NSPopUpButton?
    private var stationPopup: NSPopUpButton?
    private var signIds: [String] = []
    private var shownSign = ""
    private var groupList: [(id: String, stations: [String])] = []
    private var placeChoices: [Int: (group: String, station: String)] = [:]   // by display; 0 = all
    private var shownDisplay = 0
    // Each setting's control with the values it stands for: a menu's choices in order, or a
    // checkbox's off and on.
    private var optionControls: [(key: String, control: NSControl, values: [String])] = []
    private var sheetWorded = false     // the choices' labels follow the shared station's line

    override var hasConfigureSheet: Bool { true }

    override var configureSheet: NSWindow? {
        loadLogic()
        sheetStored = storedValues()
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 520, height: 300), styleMask: [.titled], backing: .buffered, defer: false)
        sheet = window
        fillSheet(sign: nil)
        return window
    }

    /// Lays the sheet out for a sign (nil: the saved one).
    private func fillSheet(sign: String?) {
        guard let window = sheet, let content = window.contentView, let api else { return }
        let displays = max(1, NSScreen.screens.count)
        var arguments: [Any] = [sheetStored, displays]
        if let sign { arguments.append(sign) }
        guard let model = api.invokeMethod("dialog", withArguments: arguments)?.toDictionary() else { return }
        let signs = (model["signs"] as? [[String: Any]] ?? []).compactMap { item -> (id: String, name: String)? in
            guard let id = item["id"] as? String, let name = item["name"] as? String else { return nil }
            return (id, name)
        }
        signIds = signs.map(\.id)
        shownSign = model["sign"] as? String ?? ""
        groupList = (model["groups"] as? [[String: Any]] ?? []).compactMap { item in
            guard let id = item["id"] as? String, let stations = item["stations"] as? [String] else { return nil }
            return (id, stations)
        }
        let groupTitles = (model["groups"] as? [[String: Any]] ?? []).compactMap { $0["title"] as? String }
        placeChoices.removeAll()
        for (display, place) in (model["places"] as? [Any] ?? []).enumerated() {
            if let place = place as? [String: Any], let group = place["group"] as? String, let station = place["station"] as? String {
                placeChoices[display] = (group, station)
            }
        }
        sheetWorded = model["worded"] as? Bool ?? false
        let options = model["options"] as? [[String: Any]] ?? []
        let checks = options.filter { $0["kind"] as? String == "check" }
        let texts = options.filter { $0["kind"] as? String == "text" }
        let choices = options.filter { $0["kind"] as? String == "choice" }

        let credit = model["credit"] as? String ?? ""
        content.subviews.forEach { $0.removeFromSuperview() }
        let height = CGFloat(76 + (4 + choices.count + texts.count) * 36 + checks.count * 28 + (credit.isEmpty ? 0 : 38))
        window.setContentSize(NSSize(width: 520, height: height))
        var y = height - 42
        func row(_ title: String, _ control: NSView) {
            let label = NSTextField(labelWithString: title)
            label.alignment = .right
            label.frame = NSRect(x: 16, y: y + 4, width: 110, height: 20)
            control.frame = NSRect(x: 134, y: y, width: 366, height: 26)
            content.addSubview(label)
            content.addSubview(control)
            y -= 36
        }
        func popup(_ titles: [String], _ action: Selector?) -> NSPopUpButton {
            let button = NSPopUpButton(frame: .zero)
            button.addItems(withTitles: titles)
            button.target = self
            button.action = action
            return button
        }

        let signMenu = popup(signs.map(\.name), #selector(signChanged))
        signMenu.selectItem(at: signIds.firstIndex(of: shownSign) ?? 0)
        let display = popup(["All displays"] + (1...displays).map { "Display \($0)" }, #selector(displayChanged))
        display.isEnabled = displays > 1            // one display: there is only "all"
        let groups = popup(groupTitles, #selector(groupChanged))
        let stations = popup([], #selector(stationChanged))
        row("Sign:", signMenu)
        row("Display:", display)
        row("\(model["groupLabel"] as? String ?? "Line"):", groups)
        row("Station:", stations)
        optionControls.removeAll()
        for option in choices {
            guard let key = option["key"] as? String, let list = option["choices"] as? [[String: Any]] else { continue }
            let values = list.compactMap { $0["value"] as? String }
            let menu = popup(list.compactMap { $0["label"] as? String }, nil)
            // A saved value that is not on the list (set by hand) is shown as itself.
            var all = values
            if let value = option["value"] as? String, !all.contains(value) {
                menu.addItem(withTitle: value)
                all.append(value)
            }
            menu.selectItem(at: all.firstIndex(of: option["value"] as? String ?? "") ?? 0)
            row("\(option["label"] as? String ?? key):", menu)
            optionControls.append((key, menu, all))
        }
        for option in texts {
            // A line of text typed in (Berlin's running text): kept as it is, with no list of values.
            guard let key = option["key"] as? String else { continue }
            let field = NSTextField(string: option["value"] as? String ?? "")
            field.placeholderString = "none"
            row("\(option["label"] as? String ?? key):", field)
            optionControls.append((key, field, []))
        }
        for option in checks {
            guard let key = option["key"] as? String, let on = option["on"] as? String, let off = option["off"] as? String else { continue }
            let box = NSButton(checkboxWithTitle: option["label"] as? String ?? key, target: nil, action: nil)
            box.state = option["value"] as? String == on ? .on : .off
            box.frame = NSRect(x: 134, y: y + 4, width: 366, height: 20)
            content.addSubview(box)
            y -= 28
            optionControls.append((key, box, [off, on]))
        }
        if !credit.isEmpty {
            // Whose data the sign is made from, where its licence asks for that to be said.
            let note = NSTextField(wrappingLabelWithString: credit)
            note.font = NSFont.systemFont(ofSize: 10)
            note.textColor = .secondaryLabelColor
            note.frame = NSRect(x: 18, y: y - 6, width: 484, height: 30)
            content.addSubview(note)
            y -= 38
        }
        let ok = NSButton(title: "OK", target: self, action: #selector(closeSheetSaving))
        ok.frame = NSRect(x: 414, y: 14, width: 90, height: 30)
        ok.keyEquivalent = "\r"
        let cancel = NSButton(title: "Cancel", target: self, action: #selector(closeSheet))
        cancel.frame = NSRect(x: 318, y: 14, width: 90, height: 30)
        cancel.keyEquivalent = "\u{1b}"
        content.addSubview(cancel)
        content.addSubview(ok)

        signPopup = signMenu
        displayPopup = display
        groupPopup = groups
        stationPopup = stations
        shownDisplay = 0
        showStation(forDisplay: 0)
    }

    /// Puts a display's station in the line and station menus (its own, or the shared one).
    private func showStation(forDisplay display: Int) {
        guard let groupPopup, let stationPopup, let choice = placeChoices[display] ?? placeChoices[0] else { return }
        groupPopup.selectItem(at: groupList.firstIndex { $0.id == choice.group } ?? 0)
        fillStations()
        if stationPopup.itemTitles.contains(choice.station) { stationPopup.selectItem(withTitle: choice.station) }
    }

    private func fillStations() {
        guard let groupPopup, let stationPopup, groupList.indices.contains(groupPopup.indexOfSelectedItem) else { return }
        stationPopup.removeAllItems()
        stationPopup.addItems(withTitles: groupList[groupPopup.indexOfSelectedItem].stations)
    }

    /// Remembers what the menus show as the choice for the display being edited.
    private func noteStation() {
        guard let groupPopup, let stationPopup, groupList.indices.contains(groupPopup.indexOfSelectedItem),
              let station = stationPopup.titleOfSelectedItem else { return }
        placeChoices[shownDisplay] = (groupList[groupPopup.indexOfSelectedItem].id, station)
        if shownDisplay == 0 { wordOptions() }
    }

    /// A sign's choices can differ from station to station: other words (London's directions) or
    /// other choices (Berlin's platforms). Fills the menus already showing with the shared
    /// station's, keeping what was chosen where it is still on the list.
    private func wordOptions() {
        guard sheetWorded, let api, let shared = placeChoices[0],
              let lists = api.invokeMethod("wording", withArguments: [shownSign, shared.group, shared.station])?.toDictionary() else { return }
        for index in optionControls.indices {
            let (key, control, values) = optionControls[index]
            guard let menu = control as? NSPopUpButton, let list = lists[key] as? [[String: Any]] else { continue }
            let chosen = values.indices.contains(menu.indexOfSelectedItem) ? values[menu.indexOfSelectedItem] : ""
            let next = list.compactMap { $0["value"] as? String }
            menu.removeAllItems()
            menu.addItems(withTitles: list.compactMap { $0["label"] as? String })
            menu.selectItem(at: next.firstIndex(of: chosen) ?? 0)
            optionControls[index].values = next
        }
    }

    /// Another sign has other stations and other settings: lay the sheet out again for it.
    @objc private func signChanged() {
        guard let signPopup, signIds.indices.contains(signPopup.indexOfSelectedItem) else { return }
        fillSheet(sign: signIds[signPopup.indexOfSelectedItem])
    }

    @objc private func displayChanged() {
        shownDisplay = displayPopup?.indexOfSelectedItem ?? 0
        showStation(forDisplay: shownDisplay)
    }

    @objc private func groupChanged() {
        fillStations()
        noteStation()
    }

    @objc private func stationChanged() {
        noteStation()
    }

    @objc private func closeSheetSaving() {
        if let defaults, let api, let shared = placeChoices[0] {
            // The shared station first, then each display's own, or nothing where it has none.
            let displays = max(1, NSScreen.screens.count)
            var places: [Any] = [["group": shared.group, "station": shared.station]]
            for display in 1...displays {
                if let own = placeChoices[display] { places.append(["group": own.group, "station": own.station]) } else { places.append(NSNull()) }
            }
            var values: [String: String] = [:]
            for (key, control, list) in optionControls {
                if let field = control as? NSTextField, list.isEmpty {
                    values[key] = field.stringValue
                    continue
                }
                let index = (control as? NSPopUpButton)?.indexOfSelectedItem ?? ((control as? NSButton)?.state == .on ? 1 : 0)
                if list.indices.contains(index) { values[key] = list[index] }
            }
            // The script decides what is kept under which name.
            if let kept = api.invokeMethod("storing", withArguments: [shownSign, places, values])?.toDictionary() {
                for (name, value) in kept["set"] as? [String: Any] ?? [:] { defaults.set(Self.text(value), forKey: name) }
                for name in kept["remove"] as? [String] ?? [] { defaults.removeObject(forKey: name) }
                defaults.synchronize()
            }
            configure()
            needsDisplay = true
        }
        closeSheet()
    }

    @objc private func closeSheet() {
        guard let sheet else { return }
        if let parent = sheet.sheetParent { parent.endSheet(sheet) } else { sheet.close() }
        self.sheet = nil
    }

    // MARK: Testing

    /// Renders one frame to a PNG, for saver/render-test.swift. `scale` is device pixels per point.
    @objc func debugWritePNG(_ path: String, scale: NSNumber) -> Bool {
        _ = readFrame()
        let s = CGFloat(scale.doubleValue)
        guard let image = Self.render(size: bounds.size, scale: s, { self.compose(in: $0, size: self.bounds.size, scale: s) }) else { return false }
        let rep = NSBitmapImageRep(cgImage: image)
        guard let png = rep.representation(using: .png, properties: [:]) else { return false }
        return (try? png.write(to: URL(fileURLWithPath: path))) != nil
    }

    // MARK: Small helpers

    private static func bitmap(width: Int, height: Int) -> CGContext? {
        guard width > 0, height > 0 else { return nil }
        return CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                         space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    }

    /// Runs `body` on an offscreen context set up like a flipped view: top-left origin, points.
    private static func render(size: CGSize, scale: CGFloat, _ body: (CGContext) -> Void) -> CGImage? {
        guard let ctx = bitmap(width: Int((size.width * scale).rounded()), height: Int((size.height * scale).rounded())) else { return nil }
        ctx.translateBy(x: 0, y: CGFloat(ctx.height))
        ctx.scaleBy(x: scale, y: -scale)
        body(ctx)
        return ctx.makeImage()
    }

    /// Draws an image upright into a top-left-origin context.
    private static func draw(_ image: CGImage, in rect: CGRect, _ ctx: CGContext) {
        ctx.saveGState()
        ctx.translateBy(x: rect.minX, y: rect.maxY)
        ctx.scaleBy(x: 1, y: -1)
        ctx.draw(image, in: CGRect(origin: .zero, size: rect.size))
        ctx.restoreGState()
    }

    private static func color(_ hex: Int, alpha: CGFloat = 1) -> CGColor {
        CGColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: alpha)
    }

    private static func gradient(_ stops: [(Int, CGFloat, CGFloat)]) -> CGGradient? {
        CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB),
                   colors: stops.map { color($0.0, alpha: $0.1) } as CFArray, locations: stops.map { $0.2 })
    }

    /// Fills a rectangle with a gradient, top to bottom, or left to right with `across`.
    private static func fill(_ rect: CGRect, _ stops: [(Int, CGFloat, CGFloat)], _ ctx: CGContext, across: Bool = false) {
        guard let g = gradient(stops) else { return }
        ctx.saveGState()
        ctx.clip(to: rect)
        ctx.drawLinearGradient(g, start: CGPoint(x: rect.minX, y: rect.minY), end: across ? CGPoint(x: rect.maxX, y: rect.minY) : CGPoint(x: rect.minX, y: rect.maxY), options: [])
        ctx.restoreGState()
    }

    /// "#RRGGBB" → components in 0…1.
    private static func rgb(_ hex: String) -> (CGFloat, CGFloat, CGFloat)? {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard digits.count == 6, let value = Int(digits, radix: 16) else { return nil }
        return (CGFloat((value >> 16) & 0xff) / 255, CGFloat((value >> 8) & 0xff) / 255, CGFloat(value & 0xff) / 255)
    }
}
