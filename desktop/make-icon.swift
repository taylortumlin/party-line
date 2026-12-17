// Draws Party Line Office's app icon (Dock and app switcher) into an .iconset folder for iconutil.
//   xcrun swift desktop/make-icon.swift <out.iconset>
// The look of the chatroom's favicon (static/icon.svg): a Win95 window on teal, on Apple's icon grid
// (an 824/1024 rounded tile), with the running chat's coloured lines. Everything sits on a 32-unit
// pixel grid, so it stays crisp like the office's pixel art.
import AppKit

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AppIcon.iconset"
try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)

func hex(_ s: String) -> NSColor {
    let v = Int(s.dropFirst(), radix: 16)!
    return NSColor(srgbRed: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255,
                   blue: CGFloat(v & 255) / 255, alpha: 1)
}

func draw(_ px: Int) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8,
                               samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .calibratedRGB,
                               bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let u = CGFloat(px) / 32   // one grid unit
    // A rect in grid units, measured from the top left.
    func r(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> NSRect {
        NSRect(x: x * u, y: (32 - y - h) * u, width: w * u, height: h * u)
    }
    func fill(_ c: String, _ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) { hex(c).setFill(); r(x, y, w, h).fill() }

    // The tile: 26 of 32 units (Apple's 824 of 1024), teal, a touch lighter at the top.
    let tile = NSBezierPath(roundedRect: r(3, 3, 26, 26), xRadius: 5.8 * u, yRadius: 5.8 * u)
    NSGradient(starting: hex("#0a9a9a"), ending: hex("#006b6b"))!.draw(in: tile, angle: -90)
    NSGraphicsContext.current?.saveGraphicsState()
    tile.addClip()
    // A faint carpet dither along the bottom, like the office floor.
    for i in stride(from: 3, to: 29, by: 2) { fill("#006262", CGFloat(i), 27, 1, 1); fill("#006262", CGFloat(i + 1), 28, 1, 1) }
    NSGraphicsContext.current?.restoreGraphicsState()

    // The window, with a hard pixel shadow.
    fill("#004d4d", 8, 10, 18, 14)
    fill("#c0c0c0", 7, 9, 18, 14)
    fill("#ffffff", 7, 9, 18, 0.5); fill("#ffffff", 7, 9, 0.5, 14)            // light bevel
    fill("#808080", 7, 22.5, 18, 0.5); fill("#808080", 24.5, 9, 0.5, 14)      // dark bevel
    fill("#000080", 7.5, 9.5, 17, 2.5)                                         // title bar
    fill("#1084d0", 7.5, 9.5, 17, 0.5)
    for (i, x) in [18.5, 20.5, 22.5].enumerated() {                            // _ □ ×
        fill("#c0c0c0", CGFloat(x), 10, 1.5, 1.5)
        fill(i == 2 ? "#000000" : "#404040", CGFloat(x) + 0.5, 10.5, 0.5, 0.5)
    }
    fill("#ffffff", 8, 12.5, 16, 9.5)                                          // the room log
    fill("#808080", 8, 12.5, 16, 0.5); fill("#808080", 8, 12.5, 0.5, 9.5)
    // Three chat lines: a little person in the sender's colour, then what they said.
    let lines: [(String, CGFloat)] = [("#b3001b", 11), ("#1f4fa3", 8), ("#087a2a", 10)]
    for (k, (c, len)) in lines.enumerated() {
        let y = 14 + CGFloat(k) * 2.5
        fill(c, 9.5, y, 1, 1.5)
        fill("#f3cfa6", 9.5, y, 1, 0.5)
        fill(k == 1 ? "#000080" : "#202020", 11.5, y + 0.5, len, 0.75)
    }
    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128),
                   ("128x128@2x", 256), ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
    try! draw(px).write(to: URL(fileURLWithPath: "\(out)/icon_\(name).png"))
}
