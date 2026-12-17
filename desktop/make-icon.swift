// Draws Party Line Office's app icon (Dock, Finder, app switcher) into an .iconset folder for iconutil.
//   xcrun swift desktop/make-icon.swift <out.iconset>
// The look of the chatroom's favicon (static/icon.svg): a Win95 chat window on a teal tile, with the
// running chat's coloured lines. It is pixel art, so every edge lands on a whole device pixel:
// - 64 px and up: drawn on a 32-unit grid, each edge rounded to a whole pixel at that size. The tile sits
//   on Apple's macOS icon grid (an 824/1024 body, 100 px in from each side), so the mask macOS 26 and later
//   put on older icons fits it without rescaling it, and the carpet stays inside that mask and its rim.
// - 16 and 32 px: drawn pixel by pixel (the maps below), with 1-px bevels, a title bar with only its
//   close box, and two chat lines, because the big drawing turns to mush that small.
import AppKit

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AppIcon.iconset"
try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)

func hex(_ s: String) -> NSColor {
    let v = Int(s.dropFirst(), radix: 16)!
    return NSColor(srgbRed: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255,
                   blue: CGFloat(v & 255) / 255, alpha: 1)
}

/// The tile's outline: a superellipse (|x|^5 + |y|^5 = 1), close to the rounded square of Apple's grid.
func squircle(_ r: NSRect, power n: CGFloat = 5) -> NSBezierPath {
    let path = NSBezierPath()
    for i in 0..<720 {
        let t = CGFloat(i) / 720 * 2 * .pi, c = cos(t), s = sin(t)
        let p = NSPoint(x: r.midX + r.width / 2 * copysign(pow(abs(c), 2 / n), c),
                        y: r.midY + r.height / 2 * copysign(pow(abs(s), 2 / n), s))
        if i == 0 { path.move(to: p) } else { path.line(to: p) }
    }
    path.close()
    return path
}

/// The teal tile on Apple's grid: 100/1024 of the canvas in from each side, rounded down to whole pixels.
func drawTile(_ px: Int) -> NSRect {
    let m = CGFloat(px * 100 / 1024), side = CGFloat(px) - 2 * m
    let body = NSRect(x: m, y: m, width: side, height: side)
    NSGradient(starting: hex("#0a9a9a"), ending: hex("#006b6b"))!.draw(in: squircle(body), angle: -90)
    return body
}

func draw(_ px: Int, _ paint: (Int) -> Void) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8,
                               samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .calibratedRGB,
                               bytesPerRow: 0, bitsPerPixel: 0)!
    rep.size = NSSize(width: px, height: px)   // one point per pixel
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    paint(px)
    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

// ---- 64 px and up
func drawLarge(_ px: Int) {
    let size = CGFloat(px), u = size / 32   // one grid unit
    // A rect in grid units, measured from the top left, with each edge on the nearest whole pixel.
    func fill(_ c: String, _ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) {
        let x0 = (x * u).rounded(), x1 = ((x + w) * u).rounded(), y0 = (y * u).rounded(), y1 = ((y + h) * u).rounded()
        hex(c).setFill()
        NSRect(x: x0, y: size - y1, width: x1 - x0, height: y1 - y0).fill()
    }
    let body = drawTile(px)

    // A faint carpet dither below the window, like the office floor: two rows of grid cells, only where a
    // cell lies wholly inside the system's mask (a rounder squircle, measured on macOS 27 as about
    // |x|^4.2 + |y|^4.2 = 1) less its rim, so neither cuts into it.
    let half = body.width / 2 - 0.012 * body.width
    func inMask(_ x: CGFloat, _ y: CGFloat) -> Bool {
        pow(abs(x * u - size / 2) / half, 4) + pow(abs(y * u - size / 2) / half, 4) <= 1
    }
    for i in 3..<29 {
        for (row, dark) in [(CGFloat(25.5), i % 2 == 1), (CGFloat(26.5), i % 2 == 0)] where dark {
            let x = CGFloat(i)
            if inMask(x, row) && inMask(x + 1, row) && inMask(x, row + 1) && inMask(x + 1, row + 1) {
                fill("#006262", x, row, 1, 1)
            }
        }
    }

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
}

// ---- 16 and 32 px: one character per pixel, over the tile ("." leaves the tile showing)
let palette: [Character: String] = [
    "w": "#ffffff", "g": "#c0c0c0", "d": "#808080", "s": "#004d4d", "n": "#000080",
    "r": "#b3001b", "u": "#1f4fa3", "h": "#f3cfa6", "k": "#202020",
]
let map32 = [
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    ".......wwwwwwwwwwwwwwwwww.......",
    ".......wnnnnnnnnnnnnnggnds......",
    ".......wnnnnnnnnnnnnnggnds......",
    ".......wggggggggggggggggds......",
    ".......wgddddddddddddddgds......",
    ".......wgdwwwwwwwwwwwwwgds......",
    ".......wgdwhwwwwwwwwwwwgds......",
    ".......wgdwrwkkkkkkkkwwgds......",
    ".......wgdwwwwwwwwwwwwwgds......",
    ".......wgdwhwwwwwwwwwwwgds......",
    ".......wgdwuwnnnnnnwwwwgds......",
    ".......wgdwwwwwwwwwwwwwgds......",
    ".......wggggggggggggggggds......",
    ".......dddddddddddddddddds......",
    "........ssssssssssssssssss......",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
]
let map16 = [
    "................",
    "................",
    "................",
    "...wwwwwwwwww...",
    "...wnnnnnnngds..",
    "...wnnnnnnnnds..",
    "...wgwwwwwwgds..",
    "...wgrwkkkwgds..",
    "...wgwwwwwwgds..",
    "...wguwnnwwgds..",
    "...wggggggggds..",
    "...dddddddddds..",
    "....ssssssssss..",
    "................",
    "................",
    "................",
]

func drawSmall(_ px: Int) {
    let map = px == 16 ? map16 : map32
    precondition(map.count == px && map.allSatisfy { $0.count == px }, "the \(px) px map must be \(px)x\(px)")
    _ = drawTile(px)
    for (y, row) in map.enumerated() {
        for (x, ch) in row.enumerated() {
            guard let c = palette[ch] else { continue }
            hex(c).setFill()
            NSRect(x: x, y: px - 1 - y, width: 1, height: 1).fill()
        }
    }
}

for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128),
                   ("128x128@2x", 256), ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
    try! draw(px, px <= 32 ? drawSmall : drawLarge).write(to: URL(fileURLWithPath: "\(out)/icon_\(name).png"))
}
