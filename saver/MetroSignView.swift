// macOS screen saver: the Moscow Metro countdown sign, drawn natively.
//
// The fonts, layout and train simulation are the web page's own JavaScript, run here in
// JavaScriptCore (metro-sign.js, bundled from ../src). This file asks it for the LED matrix and
// draws the dots, the glow and the housing with Core Graphics. There is no web view: web views
// inside screen savers go blank on recent macOS.

import AppKit
import JavaScriptCore
import ScreenSaver

@objc(MetroSignView)
final class MetroSignView: ScreenSaverView {
    // MARK: Settings

    private static let moduleName = Bundle(for: MetroSignView.self).bundleIdentifier ?? "com.github.osteotek.MetroSignSaver"
    private let defaults = ScreenSaverDefaults(forModuleWithName: MetroSignView.moduleName)

    /// Test hooks for saver/render-test.swift: freeze the countdown ("02:48", "none") and the clock.
    @objc dynamic var debugFixedCountdown: String? {
        didSet { if context != nil { configure() } }
    }
    @objc dynamic var debugNow: NSNumber?
    /// Settings to use instead of the saved ones (same keys), and the display to act as (1, 2, …).
    @objc dynamic var debugSettings: NSDictionary? {
        didSet { if context != nil { configure() } }
    }
    @objc dynamic var debugDisplay: NSNumber?
    /// How many times the LED matrix has changed since the view was created.
    @objc dynamic private(set) var debugChangedFrames = 0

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
    private var lastSecond = -1
    private var stopped = false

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

    // Housing size in LED pitches, as in the page's styles.css.
    private let housing = CGSize(width: 284, height: 134)
    private let glass = CGRect(x: 0, y: 0, width: 284, height: 124)
    private let panelOrigin = CGPoint(x: 14, y: 13)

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
    }

    /// Recent macOS keeps a dismissed saver's view alive; stop working once it is told to go.
    @objc private func screenSaverWillStop() {
        stopped = true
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
        cols = Int(api.forProperty("width").toInt32())
        rows = Int(api.forProperty("height").toInt32())
        configure()
    }

    // Saved settings. "line" and "station" are for every display; "line.2" and "station.2"
    // override them on the second display, and so on. The rest apply everywhere.
    private func setting(_ key: String) -> Any? {
        if let debugSettings { return debugSettings[key] }
        return defaults?.object(forKey: key)
    }

    /// Which display this view is on, counting from 1 in the system's order (the preview acts as 1).
    private var displayNumber: Int {
        if let debugDisplay { return debugDisplay.intValue }
        guard !isPreview, let screen = window?.screen, let index = NSScreen.screens.firstIndex(of: screen) else { return 1 }
        return index + 1
    }

    /// The line and station chosen for a display: its own if it has them, otherwise the shared ones.
    private func station(forDisplay display: Int) -> (line: String?, station: String?) {
        if let line = setting("line.\(display)") as? String, let station = setting("station.\(display)") as? String {
            return (line, station)
        }
        return (setting("line") as? String, setting("station") as? String)
    }

    /// Applies the saved settings (or the defaults) to the sign.
    private func configure() {
        guard let api else { return }
        var options: [String: Any] = [:]
        let chosenStation = station(forDisplay: displayNumber)
        if let line = chosenStation.line { options["line"] = line }
        if let station = chosenStation.station { options["station"] = station }
        // No headway, or 0: trains as far apart as is usual at each time of day.
        if let headway = setting("headway") as? NSNumber, headway.intValue > 0 { options["headway"] = headway.intValue }
        if let hours = setting("hours") as? NSNumber { options["hours"] = hours.boolValue }
        if let brightness = setting("brightness") as? NSNumber { options["brightness"] = brightness.intValue }
        if let languages = setting("languages") as? String { options["languages"] = languages }
        if let arrival = setting("arrival") as? String { options["arrival"] = arrival }
        if let cars = setting("cars") as? NSNumber { options["cars"] = cars.boolValue }
        if let fixed = debugFixedCountdown { options["fixed"] = fixed }
        let chosen = api.invokeMethod("configure", withArguments: [options])
        // The colour of every palette index the frames use; index 0 is an unlit LED.
        palette.removeAll()
        for (index, hex) in (chosen?.forProperty("palette").toArray() ?? []).enumerated() {
            if let hex = hex as? String, let rgb = Self.rgb(hex) { palette[UInt8(index)] = rgb }
        }
        configuredDisplay = displayNumber
        sprites.removeAll()
        panelLeds.removeAll()
        glowLeds.removeAll()
        lastSecond = -1
    }

    private var configuredDisplay = 0

    /// Reads the LED matrix for this instant. Returns true if it differs from the last one read.
    private func readFrame() -> Bool {
        loadLogic()
        guard let api, let ctx = context else { return false }
        guard let result = api.invokeMethod("frame", withArguments: [nowMs]), result.isObject,
              let data = result.forProperty("data"), data.isObject else { return false }
        sliding = result.forProperty("sliding").toBool()
        let ref = ctx.jsGlobalContextRef
        let count = JSObjectGetTypedArrayLength(ref, data.jsValueRef, nil)
        guard count == cols * rows, let bytes = JSObjectGetTypedArrayBytesPtr(ref, data.jsValueRef, nil) else { return false }
        let fresh = [UInt8](UnsafeBufferPointer(start: bytes.assumingMemoryBound(to: UInt8.self), count: count))
        if fresh == leds { return false }
        leds = fresh
        return true
    }

    override func animateOneFrame() {
        guard !stopped else { return }
        if context != nil, configuredDisplay != displayNumber {   // its window has reached its screen
            configure()
            leds.removeAll()
        }
        // The screen changes once a second, except while the train strip slides.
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

        let panelRect = CGRect(x: layout.origin.x + panelOrigin.x * u, y: layout.origin.y + panelOrigin.y * u,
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
            Self.draw(overlay, in: CGRect(x: layout.origin.x, y: layout.origin.y, width: glass.width * u, height: glass.height * u), ctx)
        }
    }

    /// Works out the LED size for this view and rebuilds the cached layers if it changed.
    private func prepare(size: CGSize, scale: CGFloat) {
        guard size.width > 0, size.height > 0 else { layout = nil; return }
        let fit = min(size.width * 0.94 / housing.width, size.height * 0.9 / housing.height)
        let pitch = max(1, Int(floor(fit * scale)))     // whole device pixels per LED keeps dots crisp
        let u = CGFloat(pitch) / scale
        let snap = { (v: CGFloat) in (v * scale).rounded() / scale }
        let origin = CGPoint(x: snap((size.width - housing.width * u) / 2), y: snap((size.height - housing.height * u) / 2))
        let next = Layout(size: size, scale: scale, pitch: pitch, u: u, origin: origin)
        guard next != layout else { return }
        layout = next
        backdrop = Self.render(size: size, scale: scale) { self.drawBackdrop($0, next) }
        overlay = Self.render(size: CGSize(width: glass.width * u, height: glass.height * u), scale: scale) { self.drawOverlay($0, u) }
        panel = Self.bitmap(width: cols * pitch, height: rows * pitch)
        panelLeds.removeAll()
        sprites.removeAll()
        glowLeds.removeAll()
    }

    private func glassPath(_ layout: Layout) -> CGPath {
        let u = layout.u
        let rect = CGRect(x: layout.origin.x, y: layout.origin.y, width: glass.width * u, height: glass.height * u)
        return CGPath(roundedRect: rect, cornerWidth: 21 * u, cornerHeight: 21 * u, transform: nil)
    }

    // MARK: LED matrix

    /// One LED cell: the panel's black with a dot in the given colour (nil: an unlit LED).
    private func sprite(_ rgb: (CGFloat, CGFloat, CGFloat)?, pitch p: Int) -> CGImage? {
        guard let ctx = Self.bitmap(width: p, height: p) else { return nil }
        let cell = CGRect(x: 0, y: 0, width: p, height: p)
        ctx.setFillColor(Self.color(0x040405))
        ctx.fill(cell)
        if let rgb {
            ctx.setFillColor(CGColor(srgbRed: rgb.0, green: rgb.1, blue: rgb.2, alpha: 1))
        } else {
            ctx.setFillColor(Self.color(0x111216, alpha: 0.35))
        }
        if p < 3 {
            if rgb != nil { ctx.fill(cell) }
            return ctx.makeImage()
        }
        let gap = max(1, Int((Double(p) * 0.2).rounded()))
        let dotSize = CGFloat(p - gap)
        // The dot sits towards the cell's top-left, as on the page; this context's y runs upwards.
        let dot = CGRect(x: CGFloat(gap / 2), y: CGFloat(p - gap / 2) - dotSize, width: dotSize, height: dotSize)
        let path = CGPath(roundedRect: dot, cornerWidth: dotSize * 0.28, cornerHeight: dotSize * 0.28, transform: nil)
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

        // Bracket arm running off to the left wall.
        let arm = CGRect(x: -o.x, y: 52 * u, width: o.x + 12 * u, height: 13 * u)
        Self.fill(arm, [(0x0d0d0e, 1, 0), (0x222326, 1, 0.55), (0x0b0b0c, 1, 1)], ctx)

        // The steel box behind the glass; its lower edge shows under the front.
        let box = CGRect(x: 9 * u, y: 30 * u, width: 266 * u, height: 104 * u)
        let boxPath = CGPath(roundedRect: box, cornerWidth: 5 * u, cornerHeight: 5 * u, transform: nil)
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

        // Glass front: a lighter line under its lower edge, a grey rim, then black.
        let front = CGRect(x: 0, y: 0, width: glass.width * u, height: glass.height * u)
        let rounded = { (rect: CGRect, radius: CGFloat) in CGPath(roundedRect: rect, cornerWidth: max(0, radius), cornerHeight: max(0, radius), transform: nil) }
        ctx.addPath(rounded(front.offsetBy(dx: 0, dy: u), 21 * u))
        ctx.setFillColor(Self.color(0x3a3c40))
        ctx.fillPath()
        ctx.addPath(rounded(front, 21 * u))
        ctx.setFillColor(Self.color(0x1c1d20))
        ctx.fillPath()
        ctx.addPath(rounded(front.insetBy(dx: 1.2 * u, dy: 1.2 * u), 19.8 * u))
        ctx.setFillColor(Self.color(0x000000))
        ctx.fillPath()
        ctx.addPath(rounded(front.insetBy(dx: 1.7 * u, dy: 1.7 * u), 19.3 * u))
        ctx.setFillColor(Self.color(0x050506))
        ctx.fillPath()
    }

    /// What lies over the LEDs: the two pictograms with the light sensor, and the reflections.
    private func drawOverlay(_ ctx: CGContext, _ u: CGFloat) {
        let front = CGRect(x: 0, y: 0, width: glass.width * u, height: glass.height * u)
        ctx.addPath(CGPath(roundedRect: front, cornerWidth: 21 * u, cornerHeight: 21 * u, transform: nil))
        ctx.clip()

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

        // Reflections: the bright ceiling with its panel joints, and a glint. Coordinates are
        // in LED pitches, as in the page's SVG.
        ctx.scaleBy(x: u, y: u)
        let ceiling = CGMutablePath()
        ceiling.addLines(between: [CGPoint(x: 0, y: 0), CGPoint(x: 284, y: 0), CGPoint(x: 284, y: 40),
                                   CGPoint(x: 206, y: 58), CGPoint(x: 120, y: 50), CGPoint(x: 0, y: 66)])
        ceiling.closeSubpath()
        ctx.saveGState()
        ctx.addPath(ceiling)
        ctx.clip()
        if let g = Self.gradient([(0xffffff, 0.11, 0), (0xffffff, 0.04, 0.7), (0xffffff, 0.015, 1)]) {
            ctx.drawLinearGradient(g, start: .zero, end: CGPoint(x: 71, y: 66), options: [.drawsAfterEndLocation])
        }
        ctx.restoreGState()
        ctx.setStrokeColor(CGColor(gray: 0, alpha: 0.55))
        ctx.setLineWidth(0.6)
        for (a, b) in [(CGPoint(x: 92, y: 0), CGPoint(x: 78, y: 53)), (CGPoint(x: 176, y: 0), CGPoint(x: 163, y: 54)),
                       (CGPoint(x: 246, y: 0), CGPoint(x: 240, y: 49))] {
            ctx.move(to: a)
            ctx.addLine(to: b)
        }
        ctx.strokePath()
        let glint = CGMutablePath()
        glint.addLines(between: [CGPoint(x: 150, y: 0), CGPoint(x: 172, y: 0), CGPoint(x: 128, y: 124), CGPoint(x: 106, y: 124)])
        glint.closeSubpath()
        ctx.addPath(glint)
        ctx.clip()
        if let g = Self.gradient([(0xffffff, 0, 0), (0xffffff, 0.056, 0.5), (0xffffff, 0, 1)]) {
            ctx.drawLinearGradient(g, start: CGPoint(x: 106, y: 0), end: CGPoint(x: 172, y: 0), options: [])
        }
    }

    // MARK: Options sheet

    private var sheet: NSWindow?
    private var displayPopup: NSPopUpButton?
    private var linePopup: NSPopUpButton?
    private var stationPopup: NSPopUpButton?
    private var headwayPopup: NSPopUpButton?
    private var languagesPopup: NSPopUpButton?
    private var brightnessPopup: NSPopUpButton?
    private var hoursCheck: NSButton?
    private var arrivalCheck: NSButton?
    private var carsCheck: NSButton?
    private var lineList: [(id: String, name: String, stations: [String])] = []
    private var stationChoices: [Int: (line: String, station: String)] = [:]   // by display; 0 = all
    private var shownDisplay = 0

    private static let headways: [(title: String, seconds: Int)] =
        [("By time of day", 0), ("1.5 minutes", 90), ("2 minutes", 120), ("3 minutes", 180), ("4 minutes", 240), ("5 minutes", 300), ("8 minutes", 480)]
    private static let brightnessLevels = [100, 75, 50, 30]
    private static let languageChoices: [(title: String, value: String)] =
        [("Russian and English", "ru,en"), ("Russian", "ru"), ("English", "en")]

    override var hasConfigureSheet: Bool { true }

    override var configureSheet: NSWindow? {
        loadLogic()
        lineList = (api?.invokeMethod("lines", withArguments: [])?.toArray() ?? []).compactMap { item in
            guard let d = item as? [String: Any], let id = d["id"] as? String, let name = d["name"] as? String,
                  let stations = d["stations"] as? [String] else { return nil }
            return (id, name, stations)
        }
        let displays = max(1, NSScreen.screens.count)
        // What is saved now: the shared station, and any display's own.
        stationChoices = [0: (setting("line") as? String ?? "11", setting("station") as? String ?? "Народное Ополчение")]
        for display in 1...displays {
            if let line = setting("line.\(display)") as? String, let station = setting("station.\(display)") as? String {
                stationChoices[display] = (line, station)
            }
        }

        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 460, height: 382), styleMask: [.titled], backing: .buffered, defer: false)
        var y: CGFloat = 340
        func row(_ title: String, _ control: NSView) {
            let label = NSTextField(labelWithString: title)
            label.alignment = .right
            label.frame = NSRect(x: 16, y: y + 4, width: 110, height: 20)
            control.frame = NSRect(x: 134, y: y, width: 306, height: 26)
            window.contentView?.addSubview(label)
            window.contentView?.addSubview(control)
            y -= 36
        }
        func popup(_ titles: [String], _ action: Selector?) -> NSPopUpButton {
            let button = NSPopUpButton(frame: .zero)
            button.addItems(withTitles: titles)
            button.target = self
            button.action = action
            return button
        }

        let display = popup(["All displays"] + (1...displays).map { "Display \($0)" }, #selector(displayChanged))
        let lines = popup(lineList.map { "\($0.id) · \($0.name)" }, #selector(lineChanged))
        let stations = popup([], #selector(stationChanged))
        let headway = popup(Self.headways.map(\.title), nil)
        let languages = popup(Self.languageChoices.map(\.title), nil)
        let brightness = popup(Self.brightnessLevels.map { "\($0)%" }, nil)
        let hours = NSButton(checkboxWithTitle: "Follow the metro’s first and last trains", target: nil, action: nil)
        let arrival = NSButton(checkboxWithTitle: "Show “Train arrived” while a train is at the platform", target: nil, action: nil)
        let cars = NSButton(checkboxWithTitle: "Show how full the cars are", target: nil, action: nil)
        row("Display:", display)
        row("Line:", lines)
        row("Station:", stations)
        row("Train every:", headway)
        row("Languages:", languages)
        row("Brightness:", brightness)
        for box in [hours, arrival, cars] {
            box.frame = NSRect(x: 134, y: y + 4, width: 306, height: 20)
            window.contentView?.addSubview(box)
            y -= 28
        }
        let ok = NSButton(title: "OK", target: self, action: #selector(closeSheetSaving))
        ok.frame = NSRect(x: 354, y: 14, width: 90, height: 30)
        ok.keyEquivalent = "\r"
        let cancel = NSButton(title: "Cancel", target: self, action: #selector(closeSheet))
        cancel.frame = NSRect(x: 258, y: 14, width: 90, height: 30)
        cancel.keyEquivalent = "\u{1b}"
        window.contentView?.addSubview(cancel)
        window.contentView?.addSubview(ok)

        displayPopup = display
        linePopup = lines
        stationPopup = stations
        headwayPopup = headway
        languagesPopup = languages
        brightnessPopup = brightness
        hoursCheck = hours
        arrivalCheck = arrival
        carsCheck = cars
        display.isEnabled = displays > 1            // one display: there is only "all"
        shownDisplay = 0
        showStation(forDisplay: 0)
        let seconds = (setting("headway") as? NSNumber)?.intValue ?? 0
        headway.selectItem(at: Self.headways.firstIndex { $0.seconds == seconds } ?? 0)
        let percent = (setting("brightness") as? NSNumber)?.intValue ?? 100
        brightness.selectItem(at: Self.brightnessLevels.firstIndex(of: percent) ?? 0)
        hours.state = (setting("hours") as? NSNumber)?.boolValue == false ? .off : .on
        let language = setting("languages") as? String ?? "ru,en"
        languages.selectItem(at: Self.languageChoices.firstIndex { $0.value == language } ?? 0)
        arrival.state = (setting("arrival") as? String) == "blank" ? .off : .on
        cars.state = (setting("cars") as? NSNumber)?.boolValue == true ? .on : .off
        sheet = window
        return window
    }

    /// Puts a display's station in the line and station menus (its own, or the shared one).
    private func showStation(forDisplay display: Int) {
        guard let linePopup, let stationPopup else { return }
        let choice = stationChoices[display] ?? stationChoices[0] ?? ("11", "Народное Ополчение")
        linePopup.selectItem(at: lineList.firstIndex { $0.id == choice.line } ?? 0)
        fillStations()
        if stationPopup.itemTitles.contains(choice.station) { stationPopup.selectItem(withTitle: choice.station) }
    }

    private func fillStations() {
        guard let linePopup, let stationPopup, lineList.indices.contains(linePopup.indexOfSelectedItem) else { return }
        stationPopup.removeAllItems()
        stationPopup.addItems(withTitles: lineList[linePopup.indexOfSelectedItem].stations)
    }

    /// Remembers what the menus show as the choice for the display being edited.
    private func noteStation() {
        guard let linePopup, let stationPopup, lineList.indices.contains(linePopup.indexOfSelectedItem),
              let station = stationPopup.titleOfSelectedItem else { return }
        stationChoices[shownDisplay] = (lineList[linePopup.indexOfSelectedItem].id, station)
    }

    @objc private func displayChanged() {
        shownDisplay = displayPopup?.indexOfSelectedItem ?? 0
        showStation(forDisplay: shownDisplay)
    }

    @objc private func lineChanged() {
        fillStations()
        noteStation()
    }

    @objc private func stationChanged() {
        noteStation()
    }

    @objc private func closeSheetSaving() {
        if let defaults {
            let displays = max(1, NSScreen.screens.count)
            if let shared = stationChoices[0] {
                defaults.set(shared.line, forKey: "line")
                defaults.set(shared.station, forKey: "station")
            }
            for display in 1...max(displays, 8) {
                // A display keeps its own station only if one was chosen for it and it differs from the shared one.
                if let own = stationChoices[display], display <= displays, own.line != stationChoices[0]?.line || own.station != stationChoices[0]?.station {
                    defaults.set(own.line, forKey: "line.\(display)")
                    defaults.set(own.station, forKey: "station.\(display)")
                } else {
                    defaults.removeObject(forKey: "line.\(display)")
                    defaults.removeObject(forKey: "station.\(display)")
                }
            }
            if let headwayPopup, Self.headways.indices.contains(headwayPopup.indexOfSelectedItem) {
                defaults.set(Self.headways[headwayPopup.indexOfSelectedItem].seconds, forKey: "headway")
            }
            if let languagesPopup, Self.languageChoices.indices.contains(languagesPopup.indexOfSelectedItem) {
                defaults.set(Self.languageChoices[languagesPopup.indexOfSelectedItem].value, forKey: "languages")
            }
            if let brightnessPopup, Self.brightnessLevels.indices.contains(brightnessPopup.indexOfSelectedItem) {
                defaults.set(Self.brightnessLevels[brightnessPopup.indexOfSelectedItem], forKey: "brightness")
            }
            defaults.set(hoursCheck?.state != .off, forKey: "hours")
            defaults.set(arrivalCheck?.state == .off ? "blank" : "message", forKey: "arrival")
            defaults.set(carsCheck?.state != .off, forKey: "cars")
            defaults.synchronize()
            configure()
            leds.removeAll()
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

    /// Fills a rectangle with a top-to-bottom gradient.
    private static func fill(_ rect: CGRect, _ stops: [(Int, CGFloat, CGFloat)], _ ctx: CGContext) {
        guard let g = gradient(stops) else { return }
        ctx.saveGState()
        ctx.clip(to: rect)
        ctx.drawLinearGradient(g, start: CGPoint(x: rect.minX, y: rect.minY), end: CGPoint(x: rect.minX, y: rect.maxY), options: [])
        ctx.restoreGState()
    }

    /// "#RRGGBB" → components in 0…1.
    private static func rgb(_ hex: String) -> (CGFloat, CGFloat, CGFloat)? {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard digits.count == 6, let value = Int(digits, radix: 16) else { return nil }
        return (CGFloat((value >> 16) & 0xff) / 255, CGFloat((value >> 8) & 0xff) / 255, CGFloat(value & 0xff) / 255)
    }
}
