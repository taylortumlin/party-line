// Party Line Office: the Party Line office in a window of its own.
//
// It shows http://127.0.0.1:8796/office.html (the Party Line server on this Mac) in one of two windows:
// a floating widget, a borderless panel that stays above other windows on every Space and never steals
// the active app; or, with "Keep above other windows" off, an ordinary Mac window that minimizes, zooms,
// goes full screen and keeps any size it is given. The page draws its own Win95 title bar; this shell
// makes that bar drag the window, sizes the window to the page, lets every edge resize it (the window
// follows the mouse, then eases to the nearest size where the art is a whole number of screen pixels per
// pixel), holds the text size (View > Bigger Text), and adds a menu-bar phone with a menu and a global hotkey, Control-Option-P, that shows the office with the
// message box open (or hides it). While the mouse is elsewhere it fades back (unless that is
// switched off), and it comes back to full when a session needs you or messages you; it can ding
// then too. The walk-in office (floor.html) opens in a second window, an ordinary one with a title bar,
// and the flat office steps aside while you are in there. Build with desktop/build.sh; install.sh does it.
import Cocoa
import WebKit
import Carbon.HIToolbox

let env = ProcessInfo.processInfo.environment
let defaultOfficeURL = URL(string: "http://127.0.0.1:8796/office.html")!
/// The page to show. A PARTY_LINE_OFFICE_URL that isn't an http(s) address is ignored.
let officeURL: URL = {
    if let s = env["PARTY_LINE_OFFICE_URL"], let u = URL(string: s), ["http", "https"].contains(u.scheme ?? ""), u.host != nil { return u }
    return defaultOfficeURL
}()
/// The server's address as people would type it ("127.0.0.1:8796"), for messages.
let serverAddress = (officeURL.host ?? "127.0.0.1") + (officeURL.port.map { ":\($0)" } ?? "")
/// Where the app writes files (the debug picture, the self-test's log): ~/.party-line, or PARTY_LINE_DATA.
let dataDir = (env["PARTY_LINE_DATA"].map { ($0 as NSString).expandingTildeInPath }) ?? NSHomeDirectory() + "/.party-line"
let defaults = UserDefaults.standard

/// The floating widget.
final class OfficePanel: NSPanel {
    override var canBecomeKey: Bool { true }      // so the message box can take typing
    override var canBecomeMain: Bool { false }
}

/// The ordinary window. It has no title bar of its own (the page draws one, and a native one would round
/// the Win95 corners), and AppKit turns the title bar's commands down for such a window, so they are
/// answered here.
final class OfficeWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
    override func performMiniaturize(_ sender: Any?) { if canMiniaturize { miniaturize(sender) } }
    override func performZoom(_ sender: Any?) { if canZoom { zoom(sender) } }
    private var canMiniaturize: Bool { !styleMask.contains(.fullScreen) && !isMiniaturized }
    private var canZoom: Bool { canMiniaturize && !AppDelegate.shared.isMini }
    override func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        switch menuItem.action {
        case #selector(performMiniaturize(_:)): return canMiniaturize
        case #selector(performZoom(_:)): return canZoom
        default: return super.validateMenuItem(menuItem)
        }
    }
}

/// Transparent strip over the page's title bar (but not its buttons): drags the window.
final class DragStrip: NSView {
    var onDoubleClick: (() -> Void)?
    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 { onDoubleClick?(); return }
        window?.performDrag(with: event)
    }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

/// Behind the page: the Win95 window face and its outer bevel. The page covers it exactly, so it only
/// shows in the moment between the window growing and the page filling the new space: a resize never
/// flashes the desktop through the (transparent) window, and the edge is always where the window is.
final class Backdrop: NSView {
    override var isFlipped: Bool { true }
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override func setFrameSize(_ newSize: NSSize) { super.setFrameSize(newSize); needsDisplay = true }
    override func draw(_ dirtyRect: NSRect) {
        let b = bounds, w = b.width, h = b.height
        func paint(_ hex: Int, _ rects: [NSRect]) {
            NSColor(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1).setFill()
            rects.forEach { $0.fill() }
        }
        // as .out in office.css: inset -1 -1 #000, 1 1 #fff, -2 -2 #808080, 2 2 #dfdfdf (first on top)
        paint(0xc0c0c0, [b])
        paint(0xdfdfdf, [NSRect(x: 0, y: 0, width: 2, height: h), NSRect(x: 0, y: 0, width: w, height: 2)])
        paint(0x808080, [NSRect(x: w - 2, y: 0, width: 2, height: h), NSRect(x: 0, y: h - 2, width: w, height: 2)])
        paint(0xffffff, [NSRect(x: 0, y: 0, width: 1, height: h), NSRect(x: 0, y: 0, width: w, height: 1)])
        paint(0x000000, [NSRect(x: w - 1, y: 0, width: 1, height: h), NSRect(x: 0, y: h - 1, width: w, height: 1)])
    }
}

/// Transparent layer over the whole window that answers only within a few points of an edge
/// (and in the size grip, bottom right): there it shows a resize cursor and resizes the window.
final class EdgeResizer: NSView {
    struct Edges: OptionSet, Hashable {
        let rawValue: Int
        static let left = Edges(rawValue: 1), right = Edges(rawValue: 2), top = Edges(rawValue: 4), bottom = Edges(rawValue: 8)
    }
    var enabled = true { didSet { updateTrackingAreas() } }
    var onStart: ((Edges) -> Void)?
    var onResize: ((CGFloat, CGFloat) -> Void)?
    var onEnd: (() -> Void)?
    private let band: CGFloat = 4, corner: CGFloat = 10, grip: CGFloat = 16
    private var startMouse = NSPoint.zero, pushed = false
    private(set) var active: Edges = []

    func edges(at p: NSPoint) -> Edges {
        let b = bounds
        if p.x > b.maxX - grip && p.y < b.minY + grip { return [.right, .bottom] }   // the Win95 size grip
        var e: Edges = []
        let nearL = p.x < b.minX + corner, nearR = p.x > b.maxX - corner
        let nearB = p.y < b.minY + corner, nearT = p.y > b.maxY - corner
        if p.x < b.minX + band || (nearL && (nearB || nearT) && (p.y < b.minY + band || p.y > b.maxY - band)) { e.insert(.left) }
        if p.x > b.maxX - band || (nearR && (nearB || nearT) && (p.y < b.minY + band || p.y > b.maxY - band)) { e.insert(.right) }
        if p.y > b.maxY - band || (nearT && (nearL || nearR) && (p.x < b.minX + band || p.x > b.maxX - band)) { e.insert(.top) }
        if p.y < b.minY + band || (nearB && (nearL || nearR) && (p.x < b.minX + band || p.x > b.maxX - band)) { e.insert(.bottom) }
        return e
    }
    override func hitTest(_ point: NSPoint) -> NSView? {
        guard enabled, !isHidden, let sv = superview else { return nil }
        return edges(at: convert(point, from: sv)).isEmpty ? nil : self
    }
    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        guard enabled else { return }
        let b = bounds, c = corner, w = band
        let zones: [(NSRect, Edges)] = [
            (NSRect(x: b.minX, y: b.minY + c, width: w, height: b.height - 2 * c), [.left]),
            (NSRect(x: b.maxX - w, y: b.minY + grip, width: w, height: b.height - grip - c), [.right]),
            (NSRect(x: b.minX + c, y: b.maxY - w, width: b.width - 2 * c, height: w), [.top]),
            (NSRect(x: b.minX + c, y: b.minY, width: b.width - c - grip, height: w), [.bottom]),
            (NSRect(x: b.minX, y: b.maxY - c, width: c, height: c), [.left, .top]),
            (NSRect(x: b.maxX - c, y: b.maxY - c, width: c, height: c), [.right, .top]),
            (NSRect(x: b.minX, y: b.minY, width: c, height: c), [.left, .bottom]),
            (NSRect(x: b.maxX - grip, y: b.minY, width: grip, height: grip), [.right, .bottom]),
        ]
        for (r, e) in zones {
            addTrackingArea(NSTrackingArea(rect: r, options: [.cursorUpdate, .activeAlways], owner: self, userInfo: ["e": e.rawValue]))
        }
    }
    override func cursorUpdate(with event: NSEvent) {
        guard let raw = event.trackingArea?.userInfo?["e"] as? Int else { return }
        cursor(for: Edges(rawValue: raw)).set()
    }
    func cursor(for e: Edges) -> NSCursor {
        if #available(macOS 15.0, *) {
            let pos: NSCursor.FrameResizePosition
            switch e {
            case [.left]: pos = .left
            case [.right]: pos = .right
            case [.top]: pos = .top
            case [.bottom]: pos = .bottom
            case [.left, .top]: pos = .topLeft
            case [.right, .top]: pos = .topRight
            case [.left, .bottom]: pos = .bottomLeft
            default: pos = .bottomRight
            }
            return NSCursor.frameResize(position: pos, directions: .all)
        }
        if e == [.left] || e == [.right] { return .resizeLeftRight }
        if e == [.top] || e == [.bottom] { return .resizeUpDown }
        return .crosshair
    }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    // A drag is begin, drag (the mouse's distance from where it went down, in points), end. The mouse
    // drives these, and so does the self-test.
    func begin(_ e: Edges) {
        guard !e.isEmpty else { return }
        active = e
        onStart?(e)
    }
    func drag(dx: CGFloat, dy: CGFloat) {
        guard !active.isEmpty else { return }
        onResize?(dx, dy)
    }
    func end() {
        guard !active.isEmpty else { return }
        active = []
        onEnd?()
    }
    /// Drops a drag without finishing it (the page went away under it).
    func cancel() { active = [] }
    override func mouseDown(with event: NSEvent) {
        startMouse = NSEvent.mouseLocation
        let e = edges(at: convert(event.locationInWindow, from: nil))
        guard !e.isEmpty else { return }
        cursor(for: e).push()
        pushed = true
        begin(e)
    }
    override func mouseDragged(with event: NSEvent) {
        let m = NSEvent.mouseLocation
        drag(dx: m.x - startMouse.x, dy: m.y - startMouse.y)
    }
    override func mouseUp(with event: NSEvent) {
        if pushed { NSCursor.pop(); pushed = false }
        end()
    }
}

final class OfficeWebView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }   // one click, not two
}

/// The walk-in office's window. A key the page has no use for makes no noise.
final class FloorPane: NSWindow {
    override func noResponder(for eventSelector: Selector) {
        if eventSelector != #selector(NSResponder.keyDown(with:)) { super.noResponder(for: eventSelector) }
    }
}

/// The office in 3D (floor.html): walk in, and the flat office steps aside; close the window (or press "Flat
/// office" in it), and it is back. The page lives only as long as the window, so afterwards it costs nothing.
final class Floor: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate {
    unowned let app: AppDelegate
    let url = URL(string: "floor.html", relativeTo: officeURL)!.absoluteURL
    var win: FloorPane?, web: OfficeWebView?
    var retry: Timer?, officeWasUp = false
    var mouseAsked = 0              // how often the page asked for the mouse (the self-test counts, and says no)
    init(_ app: AppDelegate) { self.app = app }

    var isOpen: Bool { win != nil }
    var isKey: Bool { win?.isKeyWindow ?? false }
    func isFloor(_ u: URL?) -> Bool {
        guard let u = u else { return false }
        return AppDelegate.sameServer(url, scheme: u.scheme, host: u.host, port: u.port) && u.path == url.path
    }
    func open() {
        if isOpen { front(); return }
        let room = (app.win.screen ?? NSScreen.main)?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let w = FloorPane(contentRect: NSRect(x: 0, y: 0, width: min(1180, room.width * 0.85), height: min(740, room.height * 0.85)),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        w.title = "Party Line: the walk-in office"
        w.isReleasedWhenClosed = false
        w.isRestorable = false
        w.collectionBehavior = [.managed, .participatesInCycle, .fullScreenPrimary]
        w.contentMinSize = NSSize(width: 560, height: 380)
        w.backgroundColor = NSColor(srgbRed: 0.08, green: 0.07, blue: 0.06, alpha: 1)
        w.setFrameOrigin(NSPoint(x: room.midX - w.frame.width / 2, y: room.midY - w.frame.height / 2))
        if app.selfTest == nil { w.setFrameAutosaveName("floor") }     // where you left it, the next time
        w.delegate = self
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()        // the same seats and settings as the flat office
        let v = OfficeWebView(frame: w.contentLayoutRect, configuration: config)
        v.navigationDelegate = self
        v.uiDelegate = self
        if #available(macOS 13.3, *) { v.isInspectable = true }
        w.contentView = v
        win = w
        web = v
        load()
        app.outOfFullScreen { [self] in
            officeWasUp = app.win.isVisible
            app.stepAside()
            front()
        }
    }
    func front() {
        guard let w = win else { return }
        if w.isMiniaturized { w.deminiaturize(nil) }
        if let t = app.selfTest, !t.takesMouse { w.orderFrontRegardless(); return }   // (a self-test never takes the keyboard, but for the one that has to)
        NSApp.activate(ignoringOtherApps: true)
        w.makeKeyAndOrderFront(nil)
        w.makeFirstResponder(web)
    }
    func close() { win?.performClose(nil) }
    func windowWillClose(_ note: Notification) {
        retry?.invalidate()
        web?.stopLoading()
        web?.navigationDelegate = nil
        web?.uiDelegate = nil
        win?.delegate = nil
        win?.contentView = NSView()     // the page ends here, sound and all
        web = nil
        win = nil
        if officeWasUp { app.show(compose: false) }
    }
    func load() {
        retry?.invalidate()
        var to = url
        if app.selfTest != nil, var c = URLComponents(url: url, resolvingAgainstBaseURL: true) { c.query = "hr=13"; to = c.url ?? url }
        web?.load(URLRequest(url: to, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10))
    }
    func offline(_ detail: String) {
        web?.loadHTMLString(app.offlinePage("The walk-in office didn't open.", detail, path: nil, again: 5, zoom: 1), baseURL: nil)
        retry?.invalidate()
        retry = Timer.scheduledTimer(withTimeInterval: 5, repeats: false) { [weak self] _ in self?.load() }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let to = action.request.url
        if isFloor(to) || to?.scheme == "about" { decisionHandler(.allow); return }
        decisionHandler(.cancel)
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            if to?.scheme == "party-line-office" { if to?.host == "retry" { self.load() } else { self.close() } }
            else if self.app.isOffice(to) { self.officeWasUp = true; self.close() }      // "Flat office"
            else if let u = to, ["http", "https"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }
        }
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard response.isForMainFrame, let r = response.response as? HTTPURLResponse, !(200..<300).contains(r.statusCode) else { decisionHandler(.allow); return }
        decisionHandler(.cancel)
        DispatchQueue.main.async { [weak self] in self?.offline("\(serverAddress) said HTTP \(r.statusCode). The server may be out of date: run ./install.sh in the party-line folder again.") }
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = action.request.url, ["http", "https"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }
        return nil
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let e = error as NSError
        if e.code == NSURLErrorCancelled || (e.domain == "WebKitErrorDomain" && e.code == 102) { return }    // turned away above
        offline("Nothing answered at \(serverAddress).")
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }
    /// WebKit asks the app before a page may hold the mouse (to look around with it), and without an answer it is a
    /// no. The question isn't in the public headers; where a macOS doesn't ask it, you look by dragging, as the page
    /// does wherever it can't have the mouse. Escape always gives it back, and so does going to another app.
    @objc(_webViewDidRequestPointerLock:completionHandler:)
    func mayHoldMouse(_ webView: WKWebView, _ answer: @escaping (Bool) -> Void) {
        mouseAsked += 1
        answer(app.selfTest?.takesMouse ?? true)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, NSMenuDelegate, NSMenuItemValidation {
    static var shared: AppDelegate!
    /// The window the office is in now: `widget` while it is kept above other windows, else `desk`.
    var win: NSWindow!
    lazy var widget: NSWindow = makeWidget()
    lazy var desk: NSWindow = makeDesk()
    var content: NSView!            // everything in the window; it moves between the two, page and all
    var web: OfficeWebView!
    var strip: DragStrip!
    var resizer: EdgeResizer!
    var statusItem: NSStatusItem!
    var retry: Timer?
    var turnedAway = false          // this load's office page came back as an HTTP error (see decidePolicyFor response)
    var hotKey: EventHotKeyRef?
    var hotKeyOK = false            // Control-Option-P is ours (not switched off, not taken by another app)
    var quietUntil = Date.distantPast   // the app was brought forward for the About panel, not the office
    var needs = 0, working = 0, connected = false, sawStatus = false
    // The line is down: not connected for 5 seconds (a restarting server is back sooner). lostSince is
    // when the page last heard from the server; nil when it never has.
    var lineDown = false, downTimer: Timer?, lostSince: Date?, everConnected = false
    var needList: [(sid: String, label: String)] = []
    // Fading: the window dims while the mouse is away and comes back on hover, or for a while
    // when a session needs you or writes to you. A message box left open keeps it up longer.
    var fade = defaults.object(forKey: "fade") == nil ? true : defaults.bool(forKey: "fade")
    var onTop = defaults.object(forKey: "onTop") == nil ? true : defaults.bool(forKey: "onTop")
    var everyDesktop = defaults.bool(forKey: "everyDesktop")   // the ordinary window, on every Space
    var ding = defaults.bool(forKey: "ding")
    let fadedAlpha: CGFloat = 0.6
    var lastInside = Date(), wakeUntil = Date.distantPast, dlgOpen = false, fadeTimer: Timer?
    var dragHeight: CGFloat = 23, buttonsWidth: CGFloat = 38
    // The page's layout: fixedW/fixedH are the window chrome around the art (180 x artH points at 1x)
    // and the running chat. At rest the window is fixedW + 180*scale wide, where scale (points per art
    // pixel) times the screen's backing scale is whole, so the art's pixels are whole screen pixels:
    // 1, 2, 3... on a plain screen, 1, 1.5, 2, 2.5... on a Retina one.
    let artW: CGFloat = 180, minScale: CGFloat = 1
    var artH: CGFloat = 112         // the page says how high its art is
    var minLog: CGFloat { 36 * ui }
    var fixedW = defaults.double(forKey: "fixedW") > 0 ? CGFloat(defaults.double(forKey: "fixedW")) : 10
    var fixedH = defaults.double(forKey: "fixedH") > 0 ? CGFloat(defaults.double(forKey: "fixedH")) : 78
    var isMini = false, pageRolled = false, miniSize = NSSize(width: 250, height: 26)
    var scale = CGFloat(defaults.double(forKey: "scale") > 0 ? defaults.double(forKey: "scale") : 2)
    var logH = defaults.double(forKey: "logH") > 0 ? CGFloat(defaults.double(forKey: "logH")) : 68
    var live = false, pageVisible = true, resnapPending = false
    /// The text size asked for (View > Bigger Text), and the one the page has it at: whole screen
    /// pixels, and less in a window too narrow for it.
    var textSize = defaults.double(forKey: "textSize") >= 1 ? min(3, CGFloat(defaults.double(forKey: "textSize"))) : 1
    var ui: CGFloat = 1
    /// The ordinary window has a size from outside (zoomed, tiled, set by another app): it keeps it, and
    /// the page fits the art inside. False: the size is the app's own, made to fit the art.
    var given = false
    var fullScreen = false, givenBefore = false, afterFullScreen: (() -> Void)?
    var placing = false             // the app itself is setting the window's frame
    var liveFrom: NSRect?           // where a drag on the system's own window edge began
    var unfolding = false           // small mode was given a size: the page is on its way back to the office
    var cardGrown = false           // the offline card made a smaller window bigger: not a size to remember
    var selfTest: SelfTest?
    lazy var walkIn = Floor(self)   // the walk-in office

    func applicationDidFinishLaunching(_ note: Notification) {
        AppDelegate.shared = self
        buildMainMenu()

        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "office")
        config.websiteDataStore = .default()          // keeps the office's seat plan between runs
        pageScripts = config.userContentController
        web = OfficeWebView(frame: NSRect(x: 0, y: 0, width: 370, height: 348), configuration: config)
        web.setValue(false, forKey: "drawsBackground")
        web.navigationDelegate = self
        web.uiDelegate = self
        web.autoresizingMask = [.width, .height]
        if #available(macOS 13.3, *) { web.isInspectable = true }

        content = NSView(frame: NSRect(x: 0, y: 0, width: 370, height: 348))
        let backdrop = Backdrop(frame: content.bounds)
        backdrop.autoresizingMask = [.width, .height]
        content.addSubview(backdrop)
        web.frame = content.bounds
        content.addSubview(web)
        strip = DragStrip(frame: .zero)
        strip.onDoubleClick = { [weak self] in self?.js("office.toggleMini()") }
        content.addSubview(strip)
        resizer = EdgeResizer(frame: content.bounds)
        resizer.autoresizingMask = [.width, .height]
        resizer.onStart = { [weak self] edges in self?.beginUserResize(edges) }
        resizer.onResize = { [weak self] dx, dy in self?.userResize(dx: dx, dy: dy) }
        resizer.onEnd = { [weak self] in self?.endUserResize() }
        content.addSubview(resizer)
        win = onTop ? widget : desk
        win.contentView = content
        layoutStrip()
        given = !onTop && defaults.bool(forKey: "sizeGiven")
        placeInitially()
        NotificationCenter.default.addObserver(self, selector: #selector(screensChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)

        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        let menu = NSMenu()
        menu.delegate = self
        statusItem.menu = menu
        setConnected(false)
        tellPage()
        // PARTY_LINE_OFFICE_HOTKEY=0 leaves Control-Option-P alone (for a second copy, while testing)
        if env["PARTY_LINE_OFFICE_HOTKEY"] != "0" { registerHotKey() }

        load()
        if !defaults.bool(forKey: "hidden") { win.orderFrontRegardless(); listWindow() }
        fadeTimer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.updateFade() }

        // `kill -USR1 <pid>` saves a picture of the page to ~/.party-line/office.png (for debugging).
        signal(SIGUSR1, SIG_IGN)
        snapSignal = DispatchSource.makeSignalSource(signal: SIGUSR1, queue: .main)
        snapSignal?.setEventHandler { [weak self] in self?.snapshot() }
        snapSignal?.resume()
        if let t = env["PARTY_LINE_OFFICE_SELFTEST"], !t.isEmpty { selfTest = SelfTest(self, modes: t) }
    }
    var snapSignal: DispatchSourceSignal?
    var launchedAt = Date()

    // ---------------------------------------------------------------- the two windows
    func makeWidget() -> NSWindow {
        let p = OfficePanel(contentRect: NSRect(x: 0, y: 0, width: 370, height: 348),
                            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        p.isFloatingPanel = true
        p.level = .floating
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        p.backgroundColor = .clear
        p.isOpaque = false
        p.hasShadow = false
        p.hidesOnDeactivate = false
        return prepared(p)
    }
    func makeDesk() -> NSWindow {
        let w = OfficeWindow(contentRect: NSRect(x: 0, y: 0, width: 370, height: 348),
                             styleMask: [.borderless, .resizable, .miniaturizable], backing: .buffered, defer: false)
        w.collectionBehavior = deskBehavior
        w.backgroundColor = NSColor(srgbRed: 0.753, green: 0.753, blue: 0.753, alpha: 1)   // the Win95 face
        w.hasShadow = true
        w.delegate = self
        return prepared(w)
    }
    var deskBehavior: NSWindow.CollectionBehavior {
        let b: NSWindow.CollectionBehavior = [.managed, .participatesInCycle, .fullScreenPrimary]
        return everyDesktop ? b.union(.canJoinAllSpaces) : b
    }
    /// What the two have in common.
    func prepared(_ w: NSWindow) -> NSWindow {
        w.title = "Party Line office"        // never drawn: the Window menu, Mission Control and VoiceOver say it
        w.isReleasedWhenClosed = false
        w.isRestorable = false
        w.animationBehavior = .none
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(moved(_:)), name: NSWindow.didMoveNotification, object: w)
        nc.addObserver(self, selector: #selector(resized(_:)), name: NSWindow.didResizeNotification, object: w)
        nc.addObserver(self, selector: #selector(windowPixelsChanged(_:)), name: NSWindow.didChangeBackingPropertiesNotification, object: w)
        nc.addObserver(self, selector: #selector(windowPixelsChanged(_:)), name: NSWindow.didChangeScreenNotification, object: w)
        nc.addObserver(self, selector: #selector(occlusionChanged), name: NSWindow.didChangeOcclusionStateNotification, object: w)
        return w
    }
    /// Moves the office to the other kind of window, in place. The view the page is in moves over as it
    /// is, so nothing reloads: an open dialog, a draft and the scroll position all stay.
    func host(in new: NSWindow) {
        guard let old = win, new !== old else { return }
        if let to = glideTarget { stopGlide(); setFrame(to) }
        let shown = old.isVisible || old.isMiniaturized, key = old.isKeyWindow
        win = new
        placing = true
        new.setFrame(old.frame, display: false)
        old.contentView = NSView()
        new.contentView = content
        placing = false
        new.alphaValue = old.alphaValue
        layoutStrip()
        new.makeFirstResponder(web)
        if shown {
            new.orderFrontRegardless()
            if key { new.makeKey() }
        }
        old.orderOut(nil)
        NSApp.removeWindowsItem(old)
        listWindow()
        occlusionChanged()
    }
    /// AppKit leaves windows without a title bar out of the Window menu, so the ordinary one is added by hand.
    func listWindow() {
        if win === desk && (win.isVisible || win.isMiniaturized) { NSApp.addWindowsItem(win, title: win.title, filename: false) }
        else { NSApp.removeWindowsItem(win) }
    }
    /// The ordinary window can only take the keyboard in the active app; the widget doesn't need that.
    func takeKeyboard() {
        if !onTop && selfTest == nil { NSApp.activate(ignoringOtherApps: true) }   // (a self-test never takes the keyboard)
        win.makeKey()
        lastInside = Date()
    }

    // Full screen (the ordinary window). AppKit gives the window the screen and puts its frame back after.
    func windowWillEnterFullScreen(_ note: Notification) {
        stopGlide()
        givenBefore = given
        fullScreen = true
        resizer.enabled = false
        strip.isHidden = true
    }
    func windowDidExitFullScreen(_ note: Notification) {
        fullScreen = false
        resizer.enabled = !isMini
        strip.isHidden = false
        given = givenBefore
        layoutStrip()
        let then = afterFullScreen
        afterFullScreen = nil
        then?()
        settle()
    }
    func windowDidFailToEnterFullScreen(_ window: NSWindow) { windowDidExitFullScreen(Notification(name: NSWindow.didExitFullScreenNotification)) }
    /// Runs `then` now, or once the window is out of full screen.
    func outOfFullScreen(_ then: @escaping () -> Void) {
        guard fullScreen else { then(); return }
        afterFullScreen = then
        win.toggleFullScreen(nil)
    }
    func windowWillUseStandardFrame(_ window: NSWindow, defaultFrame newFrame: NSRect) -> NSRect { selfTest?.zoomTo ?? newFrame }
    // The system has resize zones of its own at an ordinary window's edges. A drag there moves the window
    // by itself; when it ends, it eases to a size that fits the art like a drag on the page's own edges.
    func windowWillStartLiveResize(_ note: Notification) {
        if fullScreen || isMini || NSEvent.pressedMouseButtons & 1 == 0 { return }   // zooming says this too
        stopGlide()
        liveFrom = win.frame
        setLive(true)
    }
    func windowDidEndLiveResize(_ note: Notification) {
        guard let from = liveFrom else { return }
        liveFrom = nil
        let f = win.frame
        var e: EdgeResizer.Edges = []
        if abs(f.minX - from.minX) > 0.5 { e.insert(.left) } else if abs(f.maxX - from.maxX) > 0.5 { e.insert(.right) }
        if abs(f.minY - from.minY) > 0.5 { e.insert(.bottom) } else if abs(f.maxY - from.maxY) > 0.5 { e.insert(.top) }
        if e.isEmpty { setLive(false) } else { settle(edges: e) }
    }

    // ---------------------------------------------------------------- Dock and app switcher
    /// A click on the Dock icon brings the office up, hidden or not, with the keyboard.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if walkIn.isOpen { walkIn.front() } else { showFromSwitcher() }
        return false
    }
    /// Command-Tab to it does the same. Not at launch: a login start keeps the office as it was left.
    /// While you are in the walk-in office, that is the window you come back to.
    func applicationDidBecomeActive(_ note: Notification) {
        if walkIn.isOpen { if walkIn.win?.isMiniaturized == true { walkIn.front() }; return }
        if Date().timeIntervalSince(launchedAt) > 3 && selfTest == nil && Date() > quietUntil { showFromSwitcher() }
    }
    func showFromSwitcher() {
        show(compose: false)
        win.makeKeyAndOrderFront(nil)
        lastInside = Date()
    }
    func snapshot(to path: String = dataDir + "/office.png", then: (() -> Void)? = nil) {
        web.takeSnapshot(with: nil) { image, _ in
            if let tiff = image?.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
               let png = rep.representation(using: .png, properties: [:]) {
                try? png.write(to: URL(fileURLWithPath: path))
            }
            then?()
        }
    }

    // ---------------------------------------------------------------- the page
    func load() {
        retry?.invalidate()
        turnedAway = false
        web.load(URLRequest(url: officeURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10))
    }
    func js(_ code: String) { web.evaluateJavaScript(code, completionHandler: nil) }
    /// What the page needs to know of the app: it finds it in window.officeShell when it starts (so its
    /// first layout is already right), and hears of a change through office.shell.
    var pageScripts: WKUserContentController!
    func tellPage() {
        let info: [String: Any] = ["app": Bundle.main.infoDictionary?["PartyLineVersion"] as? String ?? "",
                                   "textSize": Double(textSize), "free": !onTop, "widget": onTop]
        guard let data = try? JSONSerialization.data(withJSONObject: info), let json = String(data: data, encoding: .utf8) else { return }
        pageScripts.removeAllUserScripts()
        pageScripts.addUserScript(WKUserScript(source: "window.officeShell = \(json);", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        js("window.office && typeof office.shell === 'function' && office.shell(\(json))")
    }
    /// The same server: scheme, host and port, where no port (nil, or WebKit's 0) means the scheme's own.
    static func sameServer(_ url: URL, scheme: String?, host: String?, port: Int?) -> Bool {
        func number(_ p: Int?) -> Int { p.flatMap { $0 > 0 ? $0 : nil } ?? (url.scheme?.lowercased() == "https" ? 443 : 80) }
        return url.scheme?.lowercased() == scheme?.lowercased() && url.host?.lowercased() == host?.lowercased() && number(url.port) == number(port)
    }
    func isOffice(_ url: URL?) -> Bool {
        guard let u = url else { return false }
        return AppDelegate.sameServer(officeURL, scheme: u.scheme, host: u.host, port: u.port) && u.path == officeURL.path
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if isOffice(url) || url?.scheme == "about" { decisionHandler(.allow); return }
        // The links on the "isn't running" page: party-line-office://retry and ://hide.
        if url?.scheme == "party-line-office" {
            decisionHandler(.cancel)
            switch url?.host {
            case "retry": load()
            case "hide": hide()
            default: break
            }
            return
        }
        if walkIn.isFloor(url) { decisionHandler(.cancel); DispatchQueue.main.async { self.walkIn.open() }; return }    // "Walk in"
        // Anything else (Party Line itself, a claude.ai session link) opens in the browser.
        if let u = url, ["http", "https"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }
        decisionHandler(.cancel)
    }
    /// The server answered the office page with an error (an old or broken server, say): say so
    /// instead of showing its error text in the window.
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, let r = response.response as? HTTPURLResponse, isOffice(r.url),
           !(200..<300).contains(r.statusCode) {
            turnedAway = true
            decisionHandler(.cancel)
            let code = r.statusCode
            DispatchQueue.main.async { [weak self] in
                self?.showOffline("Party Line answered, but not with the office.",
                                  "\(serverAddress) said HTTP \(code). The server may be out of date: run ./install.sh in the party-line folder again.")
            }
            return
        }
        decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = action.request.url, ["http", "https"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }
        return nil
    }
    /// A new page has no dialog open, and its first count of who is waiting is news to nobody.
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        dlgOpen = false
        sawStatus = false
        unfolding = false
        if isOffice(webView.url) { cardGrown = false }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // a fresh page: not live, and shown unless the window is hidden or covered
        live = false
        pageVisible = true
        occlusionChanged()
        if isOffice(webView.url) { tellPage(); tellDim(win.alphaValue < 0.99) }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }
    func failed(_ error: Error) {
        let e = error as NSError
        if e.code == NSURLErrorCancelled { return }
        // the response turned away by the policy above ("frame load interrupted"): showOffline is
        // already saying why. Any other 102 still gets the window below and its retry.
        if e.domain == "WebKitErrorDomain" && e.code == 102 && turnedAway { return }
        // at login the server starts along with the office: give it a moment before calling it down
        if !everConnected && Date().timeIntervalSince(launchedAt) < 12 {
            showOffline("Connecting to Party Line…", "Waiting for \(serverAddress) to answer.", again: 1)
            return
        }
        showOffline("Party Line isn't running.",
                    "Nothing answered at \(serverAddress). If this lasts, run ./install.sh in the party-line folder, or look in",
                    path: (dataDir as NSString).abbreviatingWithTildeInPath + "/server.log")
    }
    /// The "isn't running" card (instead of a blank window), trying again every few seconds. It is drawn
    /// in the window as it is; only a window smaller than the card (small mode) grows for it.
    func showOffline(_ headline: String, _ detail: String, path: String? = nil, again seconds: TimeInterval = 5) {
        setConnected(false)
        if drag != nil { drag = nil; resizer.cancel() }
        isMini = false
        resizer.enabled = false
        // the text size, as far as the card fits the window at it
        let z = max(1, min((textSize * backing).rounded() / backing, floor(win.frame.width / cardSize.width * backing) / backing))
        web.loadHTMLString(offlinePage(headline, detail, path: path, again: seconds, zoom: z), baseURL: nil)
        dragHeight = 23 * z
        buttonsWidth = 0
        layoutStrip()
        let f = glideTarget ?? win.frame
        if f.width < cardSize.width || f.height < cardSize.height {
            cardGrown = true
            resize(to: NSSize(width: max(f.width, cardSize.width), height: max(f.height, cardSize.height)), animated: false)
        }
        retry?.invalidate()
        retry = Timer.scheduledTimer(withTimeInterval: seconds, repeats: false) { [weak self] _ in self?.load() }
    }
    let cardSize = NSSize(width: 320, height: 150)
    /// `path` follows the detail (a file to look in).
    func offlinePage(_ headline: String, _ detail: String, path: String?, again seconds: TimeInterval, zoom: CGFloat) -> String {
        func esc(_ s: String) -> String {
            s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
             .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
        }
        let link = "color:#000080;text-decoration:underline;cursor:pointer;margin-right:14px"
        return """
        <!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;background:transparent;font:11px/1.35 Tahoma,Geneva,sans-serif;color:#000;overflow:hidden;-webkit-user-select:none">
        <div style="width:100vw;height:100vh;box-sizing:border-box;padding:3px;display:flex;flex-direction:column;background:#c0c0c0;box-shadow:inset -1px -1px #000,inset 1px 1px #fff,inset -2px -2px #808080,inset 2px 2px #dfdfdf">
        <div style="zoom:\(zoom);flex:none;background:linear-gradient(90deg,#000080,#1084d0);color:#fff;font-weight:bold;height:20px;padding:3px 5px;box-sizing:border-box;white-space:nowrap">📞 Party Line office</div>
        <div style="flex:1;min-height:0;display:flex;align-items:center;justify-content:center">
        <div style="zoom:\(zoom);max-width:420px;padding:0 6px;overflow-wrap:anywhere">
        <p style="margin:0;font-weight:bold">\(esc(headline))</p>
        <p style="margin:4px 0 0">\(esc(detail))\(path.map { " \(esc($0))." } ?? "")</p>
        <p style="margin:4px 0 0;color:#444">Trying again every \(seconds == 1 ? "second" : "\(Int(seconds)) seconds").</p>
        <p style="margin:8px 0 0"><a href="party-line-office://retry" style="\(link)">Try again now</a><a href="party-line-office://hide" style="\(link)">Hide this window</a></p>
        </div></div></div></body></html>
        """
    }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard AppDelegate.sameServer(officeURL, scheme: origin.protocol, host: origin.host, port: origin.port),
              let d = message.body as? [String: Any], let type = d["type"] as? String else { return }
        switch type {
        case "size":
            if let h = d["drag"] as? Double { dragHeight = CGFloat(h) }
            if let w = d["ctl"] as? Double { buttonsWidth = CGFloat(w) }
            // the chrome around the art; ignore sub-point wobble so a resize in flight keeps its target
            var chrome = false
            if let w = d["fixedW"] as? Double, w > 0, w < 400, abs(CGFloat(w) - fixedW) > 0.5 { fixedW = CGFloat(w); chrome = true }
            if let h = d["fixedH"] as? Double, h > 0, h < 1000, abs(CGFloat(h) - fixedH) > 0.5 { fixedH = CGFloat(h); chrome = true }
            if chrome { defaults.set(Double(fixedW), forKey: "fixedW"); defaults.set(Double(fixedH), forKey: "fixedH") }
            if let h = d["artH"] as? Double, h >= 100, h <= 220 { artH = CGFloat(h) }   // settle(), below, refits the window to it
            if let z = d["ui"] as? Double, z >= 1, z <= 4 { ui = CGFloat(z) }
            let mini = (d["mini"] as? Bool) ?? false
            if unfolding { if mini { return }; unfolding = false }
            pageRolled = (d["rolled"] as? Bool) ?? mini
            if mini, let w = d["w"] as? Double, let h = d["h"] as? Double, w > 50, h > 10 { miniSize = NSSize(width: ceil(w), height: ceil(h)) }
            if mini != isMini {
                isMini = mini
                given = false                 // out of small mode, too, the window is a size that fits the art
            }
            resizer.enabled = !mini && !fullScreen
            if !onTop { win.minSize = mini ? miniSize : NSSize(width: ceil(fixedW + artW * minScale), height: ceil(fixedH + artH * minScale + minLog)) }
            layoutStrip()
            selfTest?.report(d)
            if drag == nil { settle() }
        case "hide":
            hide()
        case "dlg":
            dlgOpen = (d["open"] as? Bool) ?? false
            if dlgOpen { lastInside = Date() }
        case "attn":
            attention()
        case "status":
            let was = needs
            needs = (d["needs"] as? Int) ?? 0
            working = (d["working"] as? Int) ?? 0
            setConnected((d["ok"] as? Bool) ?? false, lostAt: (d["lostSince"] as? Double).flatMap { $0 > 0 ? Date(timeIntervalSince1970: $0 / 1000) : nil })
            needList = ((d["needList"] as? [[String: Any]]) ?? []).compactMap { n in
                guard let sid = n["sid"] as? String, let label = n["label"] as? String else { return nil }
                return (sid, label)
            }
            if sawStatus && needs > was { attention() }   // not for the ones already waiting at launch
            if connected { sawStatus = true }
            updateStatusItem()
        default:
            break
        }
    }

    // ---------------------------------------------------------------- the window
    func layoutStrip() {
        guard let b = content?.bounds, strip != nil else { return }
        strip.frame = NSRect(x: 0, y: b.height - dragHeight, width: max(0, b.width - buttonsWidth), height: dragHeight)
    }
    var visible: NSRect { (win.screen ?? NSScreen.main)?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900) }
    /// Screen pixels per point where the window is: 2 on a Retina screen, 1 on most others.
    var backing: CGFloat { max(1, win.backingScaleFactor) }
    /// The biggest scale that fits the screen with room for the chat, in whole screen pixels.
    func maxScale() -> CGFloat {
        let v = visible, b = backing
        var k = floor((v.width - 20 - fixedW) / artW * b)
        while k > b && fixedH + artH * k / b + minLog > v.height - 20 { k -= 1 }
        return max(minScale, k / b)
    }
    /// The nearest scale with whole screen pixels per art pixel (a half goes down), within limits.
    func snapScale(_ s: CGFloat) -> CGFloat {
        let b = backing
        return min(max((s * b - 0.5).rounded(.up) / b, minScale), maxScale())
    }
    /// The full (not shrunk) window for the current scale and chat height, kept on screen.
    func fullSize() -> NSSize {
        let s = snapScale(scale)
        let stage = artH * s
        let lh = max(minLog, min(logH, visible.height - 20 - fixedH - stage))
        return NSSize(width: (fixedW + artW * s).rounded(), height: ceil(fixedH + stage + lh))
    }
    func setFrame(_ r: NSRect) {
        selfTest?.willFrame()
        placing = true
        win.setFrame(r, display: true)
        placing = false
        glider?.at = r
        layoutStrip()
        selfTest?.framed(r)
    }
    /// The page is told while the window is being resized (a drag, or easing to a size). It fits whole
    /// screen pixels to whatever size the window is, so this only marks the start and the end.
    func setLive(_ on: Bool) {
        if on == live { return }
        live = on
        js("window.office && office.live && office.live(\(on))")
    }


    // A drag on an edge. The window follows the mouse to the point; the page keeps the art at the most
    // whole screen pixels that fit and centres it, with a dark border for the rest. On release the
    // window eases to the nearest size with no border. Edges the drag didn't move stay put; the height
    // goes to the chat. It never grows past the screen on the side being dragged.
    // A window with a size from outside (`loose`) may have any shape: there only the dragged edges move,
    // until it is let go.
    struct Drag { var loose = false; var start: NSRect; var edges: EdgeResizer.Edges; var anchorTop: Bool; var roomW: CGFloat; var roomH: CGFloat; var logH: CGFloat; var minW: CGFloat; var maxW: CGFloat }
    var drag: Drag?
    func beginUserResize(_ e: EdgeResizer.Edges) {
        stopGlide()
        let f = win.frame, v = visible
        // the top stays put when the bottom is dragged, or (dragging sideways) when the window is in
        // the top half of the screen, so it grows toward the middle as before
        let anchorTop = e.contains(.bottom) || (!e.contains(.top) && f.midY > v.midY)
        let roomW = e.contains(.left) ? f.maxX - v.minX : e.contains(.right) ? v.maxX - f.minX : f.width
        let roomH = anchorTop ? f.maxY - v.minY : v.maxY - f.minY
        let box = (f.width - fixedW) / artW, rw = max(roomW, f.width), rh = max(roomH, f.height)
        // as big as the screen, the room on the dragged side and the height allow (never less than it was)
        let boxMax = max(minScale, box, min(maxScale(), (rw - fixedW) / artW, (rh - fixedH - minLog) / artH))
        drag = Drag(loose: given, start: f, edges: e, anchorTop: anchorTop, roomW: rw, roomH: rh, logH: max(minLog, f.height - fixedH - artH * box),
                    minW: fixedW + artW * minScale, maxW: fixedW + artW * boxMax)
        setLive(true)
        selfTest?.say("drag begin edges=\(e.rawValue) frame=\(SelfTest.fmt(f)), width \(Int(fixedW + artW * minScale))...\(Int(fixedW + artW * boxMax))")
    }
    func userResize(dx: CGFloat, dy: CGFloat) {
        guard let d = drag else { return }
        let e = d.edges, s0 = d.start
        if d.loose {
            let w = max(d.minW, min(d.roomW, s0.width + (e.contains(.left) ? -dx : e.contains(.right) ? dx : 0))).rounded()
            let h = max(ceil(fixedH + artH * minScale + minLog), min(d.roomH, s0.height + (e.contains(.top) ? dy : e.contains(.bottom) ? -dy : 0))).rounded()
            setFrame(NSRect(x: e.contains(.left) ? s0.maxX - w : s0.minX, y: e.contains(.bottom) ? s0.maxY - h : s0.minY, width: w, height: h))
            return
        }
        var w = s0.width
        if e.contains(.left) { w -= dx } else if e.contains(.right) { w += dx }
        w = min(max(w, d.minW), d.maxW).rounded()
        let box = (w - fixedW) / artW
        var lh = d.logH
        if e.contains(.top) { lh = s0.height + dy - fixedH - artH * box } else if e.contains(.bottom) { lh = s0.height - dy - fixedH - artH * box }
        lh = max(minLog, min(lh, d.roomH - fixedH - artH * box))
        let h = (fixedH + artH * box + lh).rounded()
        let x = e.contains(.left) ? s0.maxX - w : s0.minX
        let y = d.anchorTop ? s0.maxY - h : s0.minY
        setFrame(NSRect(x: x, y: y, width: w, height: h))
    }
    func endUserResize() {
        guard let d = drag else { return }
        drag = nil
        if d.loose { settle(edges: d.edges); return }
        let f = win.frame, b = backing
        let box = (f.width - fixedW) / artW
        // the nearest whole-screen-pixel scale that still fits the room the drag had
        var k = (box * b).rounded()
        while k > b * minScale && (fixedW + artW * k / b > d.roomW + 0.5 || fixedH + artH * k / b + minLog > d.roomH + 0.5) { k -= 1 }
        scale = min(max(k / b, minScale), maxScale())
        // a drag on the top or bottom keeps the height the mouse gave it (the chat takes the
        // difference); a drag sideways keeps the chat's height
        let vertical = d.edges.contains(.top) || d.edges.contains(.bottom)
        logH = max(minLog, min(vertical ? f.height - fixedH - artH * scale : d.logH, d.roomH - fixedH - artH * scale))
        let size = fullSize(), w = size.width, h = size.height
        let x = d.edges.contains(.left) ? f.maxX - w : f.minX
        let y = d.anchorTop ? f.maxY - h : f.minY
        selfTest?.say("drag end frame=\(SelfTest.fmt(f)) box=\(String(format: "%.3f", box)) -> scale \(scale)")
        glide(to: onScreen(NSRect(x: x, y: y, width: w, height: h)), duration: 0.16) { [weak self] in self?.saveSize() }
    }
    /// Eases a window of any shape, after a drag of these edges, to a size that fits the art: the nearest
    /// scale to what the dragged edges gave, sideways or in height. The edges that weren't dragged stay.
    func settle(edges e: EdgeResizer.Edges) {
        let f = win.frame, v = visible, b = backing
        let across = (f.width - fixedW) / artW, down = (f.height - fixedH - minLog) / artH
        let sideways = e.contains(.left) || e.contains(.right), upright = e.contains(.top) || e.contains(.bottom)
        scale = snapScale(sideways && upright ? min(across, down) : sideways ? across : (down * b).rounded(.down) / b)
        logH = max(minLog, f.height - fixedH - artH * scale)
        given = false
        let size = fullSize()
        let top = e.contains(.bottom) || (!e.contains(.top) && f.midY > v.midY)
        let x = e.contains(.left) || (!sideways && f.midX > v.midX) ? f.maxX - size.width : f.minX
        glide(to: onScreen(NSRect(x: x, y: top ? f.maxY - size.height : f.minY, width: size.width, height: size.height)), duration: 0.16) { [weak self] in self?.saveSize() }
    }
    func saveSize() {
        defaults.set(Double(scale), forKey: "scale")
        defaults.set(Double(logH), forKey: "logH")
        saveFrame()
    }
    /// Kept inside the screen's usable area (as far as it fits).
    func onScreen(_ r: NSRect) -> NSRect {
        let v = visible
        return NSRect(x: max(v.minX, min(r.minX, v.maxX - r.width)), y: max(v.minY, min(r.minY, v.maxY - r.height)), width: r.width, height: r.height)
    }
    /// Grows or shrinks toward the middle of the screen, so a window parked in a corner stays in it.
    func resize(to size: NSSize, animated: Bool = true) {
        let f = glideTarget ?? win.frame
        let x = f.midX > visible.midX ? f.maxX - size.width : f.minX
        let y = f.midY > visible.midY ? f.maxY - size.height : f.minY
        glide(to: onScreen(NSRect(x: x, y: y, width: size.width, height: size.height)), animated: animated)
    }
    /// The size the page asks for (small mode, or the office at the chosen scale), eased to. An ordinary
    /// window that was given a size keeps it. In full screen there is nothing to size, but small mode ends it.
    func settle() {
        if fullScreen {
            if isMini && afterFullScreen == nil { outOfFullScreen {} }
            return
        }
        if liveFrom != nil || (given && !isMini) { return }
        resize(to: isMini ? miniSize : fullSize())
        // already the small size, with the page waiting to fold: tell it the window is done
        if isMini && !pageRolled && glideTarget == nil { js("window.office && office.live && office.live(false)") }
    }

    // ---------------------------------------------------------------- easing between sizes
    // The window eases (ease-out, ~0.2 s) to a new frame one screen refresh at a time, the same way a
    // drag moves it: setFrame with edges rounded to whole points, so an edge that should stay put stays
    // exactly put, and the page fitting the art at every step. NSWindow's animator was the obvious tool,
    // but it gives no say over the steps and can't be redirected mid-way; this can (a new target starts
    // from wherever the window is). With Reduce Motion on, or the window hidden, sizes change at once.
    struct Glide { var from: NSRect; var to: NSRect; var at: NSRect; var t0: CFTimeInterval; var dur: CFTimeInterval; var done: (() -> Void)? }
    var glider: Glide?
    var ticker: AnyObject?
    var glideTarget: NSRect? { glider?.to }
    func glide(to target: NSRect, duration: CFTimeInterval = 0.2, animated: Bool = true, then: (() -> Void)? = nil) {
        func near(_ a: NSRect, _ b: NSRect) -> Bool { abs(a.minX - b.minX) < 0.5 && abs(a.minY - b.minY) < 0.5 && abs(a.width - b.width) < 0.5 && abs(a.height - b.height) < 0.5 }
        if let g = glider, near(g.to, target) { return }
        let f = win.frame
        if near(f, target) && glider == nil { layoutStrip(); then?(); if drag == nil { setLive(false) }; return }
        if !animated || !win.isVisible || NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            stopGlide()
            setFrame(target)
            saveFrame()
            then?()
            if drag == nil { setLive(false) }
            return
        }
        setLive(true)
        glider = Glide(from: f, to: target, at: f, t0: CACurrentMediaTime(), dur: duration, done: then)
        selfTest?.say("glide \(SelfTest.fmt(f)) -> \(SelfTest.fmt(target)) in \(Int(duration * 1000)) ms")
        if ticker == nil {
            if #available(macOS 14.0, *), let v = content {
                let link = v.displayLink(target: self, selector: #selector(stepGlide))
                link.add(to: .main, forMode: .common)
                ticker = link
            } else {
                let t = Timer(timeInterval: 1.0 / 60, repeats: true) { [weak self] _ in self?.stepGlide() }
                RunLoop.main.add(t, forMode: .common)
                ticker = t
            }
        }
    }
    @objc func stepGlide() {
        guard let g = glider else { stopGlide(); return }
        let p = min(1, (CACurrentMediaTime() - g.t0) / g.dur)
        let e = CGFloat(1 - pow(1 - p, 3))
        func mix(_ a: CGFloat, _ b: CGFloat) -> CGFloat { (a + (b - a) * e).rounded() }
        if p < 1 {
            let x0 = mix(g.from.minX, g.to.minX), x1 = mix(g.from.maxX, g.to.maxX)
            let y0 = mix(g.from.minY, g.to.minY), y1 = mix(g.from.maxY, g.to.maxY)
            setFrame(NSRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0))
            return
        }
        setFrame(g.to)
        stopGlide()
        saveFrame()
        g.done?()
        if glider == nil && drag == nil { setLive(false) }
    }
    func stopGlide() {
        glider = nil
        if #available(macOS 14.0, *), let link = ticker as? CADisplayLink { link.invalidate() }
        (ticker as? Timer)?.invalidate()
        ticker = nil
    }

    // ---------------------------------------------------------------- screens
    /// Moved to a screen with other pixels (Retina or not) or another size: back to whole pixels there.
    /// Waits for the mouse button, which may be dragging the window across.
    @objc func windowPixelsChanged(_ note: Notification) { if note.object as? NSWindow === win { pixelsChanged() } }
    func pixelsChanged() {
        if resnapPending { return }
        resnapPending = true
        func attempt() {
            if NSEvent.pressedMouseButtons & 1 != 0 || drag != nil {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { attempt() }
                return
            }
            resnapPending = false
            // `scale` stays the one that was chosen: fullSize() takes what this screen allows of it, and
            // it is back on a screen with room for it
            selfTest?.say("pixels changed: backing \(backing), scale \(scale)")
            js("window.office && office.live && office.live(false)")   // the page refits its whole pixels
            if !isMini && !cardGrown { settle() }
        }
        DispatchQueue.main.async { attempt() }   // a move to another screen sends two notifications
    }
    /// Hidden, or covered completely: the page stops drawing (a floating panel's page can't tell).
    @objc func occlusionChanged() { setPageVisible(win.isVisible && win.occlusionState.contains(.visible)) }
    func setPageVisible(_ on: Bool) {
        if on == pageVisible { return }
        pageVisible = on
        selfTest?.say("page told visible=\(on)")
        js("window.office && office.setVisible && office.setVisible(\(on))")
    }
    func placeInitially() {
        if let s = defaults.string(forKey: "frame") {
            let r = NSRectFromString(s)
            if r.width > 50, NSScreen.screens.contains(where: { $0.visibleFrame.intersects(r) }) {
                placing = true
                win.setFrame(r, display: false)
                placing = false
                layoutStrip()
                return
            }
        }
        snap("bottomRight")
    }
    func snap(_ corner: String) {
        guard !fullScreen, let screen = win.screen ?? NSScreen.main else { return }
        if let to = glideTarget { stopGlide(); setFrame(to); if drag == nil { setLive(false) } }
        let v = screen.visibleFrame, f = win.frame, m: CGFloat = 14
        let x = corner.hasSuffix("Left") ? v.minX + m : v.maxX - f.width - m
        let y = corner.hasPrefix("top") ? v.maxY - f.height - m : v.minY + m
        win.setFrameOrigin(NSPoint(x: x, y: y))
        saveFrame()
    }
    /// The window was moved by someone else: the title bar dragged, a window manager, macOS itself. An
    /// easing under way goes on from there.
    @objc func moved(_ note: Notification) {
        guard note.object as? NSWindow === win, !placing else { return }
        if let g = glider {
            let dx = win.frame.minX - g.at.minX, dy = win.frame.minY - g.at.minY
            glider?.from = g.from.offsetBy(dx: dx, dy: dy)
            glider?.to = onScreen(g.to.offsetBy(dx: dx, dy: dy))
            glider?.at = win.frame
        } else if drag == nil { saveFrame() }
    }
    /// The window was given a size by someone else: zoomed, tiled, full screen, another app. The ordinary
    /// window keeps it (the widget goes back to its own at the page's next report). In small mode, a new
    /// size means the office is wanted at it.
    @objc func resized(_ note: Notification) {
        guard note.object as? NSWindow === win, !placing else { return }
        layoutStrip()
        if onTop || drag != nil { return }
        stopGlide()
        let f = win.frame, own = isMini ? miniSize : fullSize()
        given = abs(f.width - own.width) > 0.5 || abs(f.height - own.height) > 0.5
        selfTest?.say("given \(SelfTest.fmt(f))\(given ? "" : ", its own size")")
        if liveFrom != nil || fullScreen { return }
        setLive(false)
        if given && isMini { isMini = false; unfolding = true; js("window.office && office.toggleMini()") }
        saveFrame()
    }
    func saveFrame() {
        if fullScreen || cardGrown { return }
        defaults.set(NSStringFromRect(win.frame), forKey: "frame")
        defaults.set(given, forKey: "sizeGiven")
    }
    @objc func screensChanged() {
        if !NSScreen.screens.contains(where: { $0.visibleFrame.intersects(win.frame) }) { snap("bottomRight") }
        pixelsChanged()
    }
    func show(compose: Bool) {
        if NSApp.isHidden { NSApp.unhideWithoutActivation() }
        if win.isMiniaturized { win.deminiaturize(nil) }
        win.orderFrontRegardless()
        listWindow()
        defaults.set(false, forKey: "hidden")
        lastInside = Date()
        occlusionChanged()
        if compose { takeKeyboard(); js("office.compose()") }
    }
    func hide() {
        outOfFullScreen { [self] in
            win.orderOut(nil)
            listWindow()
            defaults.set(true, forKey: "hidden")
            setPageVisible(false)
        }
    }
    /// Out of sight while you are in the walk-in office: not what "hidden" remembers for the next start.
    func stepAside() {
        win.orderOut(nil)
        listWindow()
        setPageVisible(false)
    }
    /// Show the office and run a page call (office.compose(), office.find(), ...), taking the keyboard.
    func show(then call: String) {
        show(compose: false)
        takeKeyboard()
        js("office.\(call)")
    }

    // ---------------------------------------------------------------- fading and attention
    /// Something for the room's owner: a session started waiting on you or wrote to you. Full strength
    /// for a while, and a ding if you asked for one.
    func attention() {
        wakeUntil = Date().addingTimeInterval(12)
        updateFade()
        if ding { NSSound(named: "Glass")?.play() }
    }
    func updateFade() {
        guard let p = win, p.isVisible else { return }
        let now = Date()
        if NSMouseInRect(NSEvent.mouseLocation, p.frame.insetBy(dx: -4, dy: -4), false) { lastInside = now }
        let away = now.timeIntervalSince(lastInside)
        let full = !fade || !connected || fullScreen || now < wakeUntil || away < (dlgOpen ? 45 : 1.5)
        let want: CGFloat = full ? 1 : fadedAlpha
        if abs(p.alphaValue - want) < 0.01 || fading == want { return }
        fading = want
        tellDim(want < 1)
        NSAnimationContext.runAnimationGroup({ ctx in
            ctx.duration = want > p.alphaValue ? 0.12 : 0.5
            p.animator().alphaValue = want
        }, completionHandler: { [weak self] in self?.fading = nil })
    }
    var fading: CGFloat?
    /// Faded, the page draws at its quiet rate.
    func tellDim(_ on: Bool) { js("window.office && office.dim && office.dim(\(on))") }

    // ---------------------------------------------------------------- menu bar and hotkey
    /// Connected or not, as the page (or its absence) says. The menu bar takes a loss up only after 5
    /// seconds, so a server that restarts doesn't make it flicker.
    func setConnected(_ on: Bool, lostAt: Date? = nil) {
        connected = on
        if on {
            everConnected = true
            lineDown = false
            lostSince = nil
            downTimer?.invalidate()
            downTimer = nil
        } else {
            if let t = lostAt { lostSince = t } else if lostSince == nil && everConnected { lostSince = Date() }
            if !lineDown && downTimer == nil {
                downTimer = Timer.scheduledTimer(withTimeInterval: 5, repeats: false) { [weak self] _ in
                    self?.downTimer = nil
                    self?.lineDown = true
                    self?.updateStatusItem()
                }
            }
        }
        updateStatusItem()
    }
    /// The phone in the menu bar and the badge on the Dock icon. With the line down the phone is hung up
    /// and there is no count: the last one is from before.
    func updateStatusItem() {
        guard let b = statusItem?.button else { return }
        let symbol = lineDown ? "phone.down" : needs > 0 ? "phone.badge.waveform.fill" : "phone"
        let words = lineDown ? "Party Line: not connected, trying again"
            : !everConnected ? "Party Line: connecting"
            : needs > 0 ? "Party Line: \(needs) waiting on you" : "Party Line: \(working) working"
        b.image = NSImage(systemSymbolName: symbol, accessibilityDescription: words) ?? NSImage(systemSymbolName: "phone", accessibilityDescription: words)
        b.image?.isTemplate = true
        b.imagePosition = .imageLeft
        let count = needs > 0 && !lineDown ? "\(needs)" : ""
        b.title = count.isEmpty ? "" : " " + count
        NSApp.dockTile.badgeLabel = count.isEmpty ? nil : count   // the same count on the Dock icon
        b.toolTip = words
        b.setAccessibilityLabel(words)
    }
    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        if menu === sizeMenu { fillSizes(menu); return }
        let since = lostSince.map { " since " + DateFormatter.localizedString(from: $0, dateStyle: Calendar.current.isDateInToday($0) ? .none : .short, timeStyle: .short) } ?? ""
        let head = NSMenuItem(title: lineDown ? "Not connected to Party Line" + since
                              : !everConnected ? "Connecting to Party Line…"
                              : needs > 0 ? "\(needs) waiting on you, \(working) working" : "\(working) working", action: nil, keyEquivalent: "")
        head.isEnabled = false
        menu.addItem(head)
        if !needList.isEmpty {
            let w = NSMenuItem(title: lineDown ? "Waiting on you when last seen:" : "Waiting on you (click to open):", action: nil, keyEquivalent: "")
            w.isEnabled = false
            menu.addItem(w)
        } else {
            menu.addItem(.separator())
        }
        if !needList.isEmpty {
            for n in needList {
                let i = item("    \(n.label)", #selector(openSession(_:)))
                i.representedObject = n.sid
                i.toolTip = "Open it in the office"
                if lineDown { i.action = nil; i.toolTip = nil }   // greyed: from before
                menu.addItem(i)
            }
            menu.addItem(.separator())
        }
        let toggle = item(win.isVisible ? "Hide the office" : "Show the office", #selector(toggleOffice), hotKeyOK ? "p" : "")
        if hotKeyOK { toggle.keyEquivalentModifierMask = [.control, .option] }
        menu.addItem(toggle)
        menu.addItem(item(walkIn.isOpen ? "Leave the walk-in office" : "Walk in (3D)", #selector(toggleFloor)))
        menu.addItem(item("Message a session…", #selector(composeFromMenu)))
        menu.addItem(item("Message every session…", #selector(everyoneFromMenu)))
        menu.addItem(item("Find in history…", #selector(findFromMenu)))
        menu.addItem(item("Today's digest", #selector(digestFromMenu)))
        menu.addItem(item("Open the chatroom in the browser", #selector(openRoom)))
        menu.addItem(.separator())
        menu.addItem(cornerItem())
        let sizes = NSMenuItem(title: "Size", action: nil, keyEquivalent: "")
        let sm = NSMenu()
        fillSizes(sm)
        sizes.submenu = sm
        menu.addItem(sizes)
        let texts = NSMenuItem(title: "Text size", action: nil, keyEquivalent: "")
        let tm = NSMenu()
        for s in textSteps {
            let i = item("\(times(s))\(s == 1 ? " (actual size)" : "")", #selector(pickTextSize(_:)))
            i.representedObject = Double(s)
            i.state = abs(s - shownText) < 0.01 ? .on : .off
            tm.addItem(i)
        }
        texts.submenu = tm
        menu.addItem(texts)
        let f = item("Fade when the mouse is away", #selector(toggleFade)); f.state = fade ? .on : .off; menu.addItem(f)
        menu.addItem(item("Keep above other windows", #selector(toggleOnTop)))
        menu.addItem(item("Show on every desktop", #selector(toggleEveryDesktop)))
        let g = item("Ding when a session needs you", #selector(toggleDing)); g.state = ding ? .on : .off; menu.addItem(g)
        menu.addItem(.separator())
        menu.addItem(item("Play a demo", #selector(demo)))
        menu.addItem(item("Reload", #selector(reload)))
        menu.addItem(.separator())
        menu.addItem(item("About Party Line Office", #selector(showAbout)))
        menu.addItem(item("Quit Party Line Office", #selector(quit), "q"))
    }
    func cornerItem() -> NSMenuItem {
        let corners = NSMenuItem(title: "Move to corner", action: nil, keyEquivalent: "")
        let cm = NSMenu()
        for (t, k) in [("Top left", "topLeft"), ("Top right", "topRight"), ("Bottom left", "bottomLeft"), ("Bottom right", "bottomRight")] {
            let i = item(t, #selector(moveToCorner(_:))); i.representedObject = k; cm.addItem(i)
        }
        corners.submenu = cm
        return corners
    }
    func times(_ s: CGFloat) -> String { (s == s.rounded() ? String(Int(s)) : String(format: "%g", Double(s))) + "×" }
    func fillSizes(_ sm: NSMenu) {
        // whole screen pixels per art pixel: 1×, 2×, 3×... here, 1×, 1.5×, 2×... on a Retina screen
        let b = backing, now = snapScale(scale)
        for k in stride(from: b * minScale, through: max(2 * b, maxScale() * b), by: 1) {
            let s = k / b
            let i = item("\(times(s)) (\(Int((fixedW + artW * s).rounded())) wide)", #selector(setSize(_:)))
            i.tag = Int(k)
            i.state = abs(s - now) < 0.01 && !given ? .on : .off
            sm.addItem(i)
        }
        sm.addItem(.separator())
        let hint = NSMenuItem(title: "Or drag any edge", action: nil, keyEquivalent: "")
        hint.isEnabled = false
        sm.addItem(hint)
    }
    func item(_ title: String, _ action: Selector, _ key: String = "") -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
        i.target = self
        return i
    }
    @objc func toggleOffice() {
        if win.isVisible { hide(); return }
        show(compose: false)
        if !onTop { takeKeyboard() }   // an ordinary window comes to the front like one
    }
    @objc func toggleFloor() { if walkIn.isOpen { walkIn.close() } else { walkIn.open() } }
    @objc func composeFromMenu() { show(compose: true) }
    @objc func everyoneFromMenu() { show(then: "everyone()") }
    @objc func findFromMenu() { show(then: "find()") }
    @objc func digestFromMenu() { show(then: "digest()") }
    @objc func openSession(_ sender: NSMenuItem) {
        guard let sid = sender.representedObject as? String,
              let data = try? JSONSerialization.data(withJSONObject: [sid]),
              let arr = String(data: data, encoding: .utf8) else { return }
        show(then: "openSession(\(arr)[0])")
    }
    @objc func toggleFade() { fade.toggle(); defaults.set(fade, forKey: "fade"); updateFade() }
    /// Kept above other windows it is the floating widget; if not, an ordinary window.
    @objc func toggleOnTop() {
        outOfFullScreen { [self] in
            onTop.toggle(); defaults.set(onTop, forKey: "onTop")
            given = false
            host(in: onTop ? widget : desk)
            tellPage()
            if !cardGrown && web.url.map(isOffice) == true { settle() }
        }
    }
    @objc func toggleEveryDesktop() {
        everyDesktop.toggle(); defaults.set(everyDesktop, forKey: "everyDesktop")
        desk.collectionBehavior = deskBehavior
    }

    // ---------------------------------------------------------------- text size
    /// Whole screen pixels only, so the bevels stay crisp: 1×, 2×, 3× on a plain screen, half steps on a Retina one.
    var textSteps: [CGFloat] { Array(stride(from: 1, through: 3, by: backing > 1 ? 0.5 : 1)) }
    /// The size the page has it at, or will: what was asked for, in whole screen pixels, as far as the window is wide enough.
    var shownText: CGFloat { min((textSize * backing).rounded() / backing, max(1, floor(textRoom * backing) / backing)) }
    var textRoom: CGFloat { (isMini ? fullSize().width : win.frame.width) / artW }
    @objc func biggerText() { if let s = textSteps.first(where: { $0 > shownText + 0.01 }) { setText(s) } }
    @objc func smallerText() { if let s = textSteps.last(where: { $0 < shownText - 0.01 }) { setText(s) } }
    @objc func actualText() { setText(1) }
    @objc func pickTextSize(_ sender: NSMenuItem) { if let s = sender.representedObject as? Double { setText(CGFloat(s)) } }
    /// The page lays itself out anew and reports its new chrome, and the window follows (settle).
    func setText(_ s: CGFloat) {
        textSize = s
        defaults.set(Double(s), forKey: "textSize")
        tellPage()
    }
    @objc func toggleDing() { ding.toggle(); defaults.set(ding, forKey: "ding"); if ding { NSSound(named: "Glass")?.play() } }
    @objc func openRoom() { NSWorkspace.shared.open(URL(string: "/", relativeTo: officeURL)!.absoluteURL) }
    @objc func moveToCorner(_ sender: NSMenuItem) { if let k = sender.representedObject as? String { show(compose: false); snap(k) } }
    @objc func setSize(_ sender: NSMenuItem) { setScale(CGFloat(sender.tag) / backing) }
    func setScale(_ s: CGFloat) {
        show(compose: false)
        scale = s
        given = false
        defaults.set(Double(scale), forKey: "scale")
        if isMini { js("office.toggleMini()") } else { resize(to: fullSize()) }
    }
    @objc func demo() { show(compose: false); js("office.demo()") }
    /// Keeps the menus true to the window: the Show/Hide title in the app menu, the check marks, and what
    /// makes sense now.
    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        guard win != nil else { return true }
        switch menuItem.action {
        case #selector(toggleFloor): menuItem.title = walkIn.isOpen ? "Leave the walk-in office" : "Walk in (3D)"
        case #selector(biggerText), #selector(smallerText), #selector(actualText):
            if walkIn.isKey { return false }     // the flat office's
            if menuItem.action == #selector(biggerText) { return textSteps.contains { $0 > shownText + 0.01 && $0 <= textRoom } }
            if menuItem.action == #selector(smallerText) { return shownText > 1 }
        case #selector(toggleOffice):
            if menuItem.menu !== statusItem?.menu {
                menuItem.title = (win.isVisible ? "Hide the office" : "Show the office") + (hotKeyOK ? " (Control-Option-P)" : "")
            }
        case #selector(toggleOnTop): menuItem.state = onTop ? .on : .off
        case #selector(toggleEveryDesktop):   // the floating widget is on all of them anyway
            menuItem.state = onTop || everyDesktop ? .on : .off
            return !onTop
        case #selector(setSize(_:)), #selector(moveToCorner(_:)): return !fullScreen
        case #selector(hideApp): return NSApp.isActive   // not for Command-H typed in the widget while another app is the active one
        case #selector(closeWindow):
            menuItem.title = walkIn.isKey ? "Leave the walk-in office" : "Hide the office"
            return walkIn.isKey || win.isVisible || win.isMiniaturized
        default: break
        }
        return true
    }

    // ---------------------------------------------------------------- About
    /// The standard About window, with the room it shows: the owner and the server's version come
    /// from the server's /api/config (an older server has none: the owner is then "You").
    @objc func showAbout() {
        fetchConfig { [weak self] cfg, answered in
            guard let self = self else { return }
            let info = Bundle.main.infoDictionary ?? [:]
            var lines = ["The office of the Party Line room at \(serverAddress)."]
            if answered {
                let owner = (cfg?["owner"] as? String).flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 } ?? "You"
                var room = "Owner: \(owner)"
                if let v = cfg?["version"] as? String, !v.isEmpty { room += "  ·  Server version \(v)" }
                lines.append(room)
            } else {
                lines.append("Party Line isn't answering there right now.")
            }
            lines.append(self.hotKeyOK ? "Control-Option-P shows or hides it from any app." : "Show or hide it from the phone in the menu bar.")
            let para = NSMutableParagraphStyle()
            para.alignment = .center
            let credits = NSAttributedString(string: lines.joined(separator: "\n"), attributes: [
                .font: NSFont.systemFont(ofSize: NSFont.smallSystemFontSize),
                .foregroundColor: NSColor.labelColor,
                .paragraphStyle: para,
            ])
            // bring the app forward so the window isn't behind the active app, without popping the office up
            self.quietUntil = Date().addingTimeInterval(1.5)
            if #available(macOS 14.0, *) { NSApp.activate() } else { NSApp.activate(ignoringOtherApps: true) }
            NSApp.orderFrontStandardAboutPanel(options: [
                .applicationName: (info["CFBundleName"] as? String) ?? "Party Line Office",
                .applicationVersion: (info["CFBundleShortVersionString"] as? String) ?? "",
                .version: (info["PartyLineVersion"] as? String) ?? (info["CFBundleVersion"] as? String) ?? "",
                .credits: credits,
            ])
        }
    }
    /// GET /api/config from the server the page comes from (2 seconds at most). `answered` is false
    /// when nothing answered at all.
    func fetchConfig(_ done: @escaping ([String: Any]?, Bool) -> Void) {
        guard let url = URL(string: "/api/config", relativeTo: officeURL)?.absoluteURL else { done(nil, false); return }
        let req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 2)
        URLSession.shared.dataTask(with: req) { data, resp, _ in
            let http = resp as? HTTPURLResponse
            var cfg: [String: Any]?
            if let d = data, http?.statusCode == 200 { cfg = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] }
            DispatchQueue.main.async { done(cfg, http != nil) }
        }.resume()
    }
    @objc func reload() { if walkIn.isKey { walkIn.load() } else { load() } }
    @objc func quit() { NSApp.terminate(nil) }
    @objc func closeWindow() { if walkIn.isKey { walkIn.close() } else { hide() } }
    @objc func hideApp() { NSApp.hide(nil) }

    func registerHotKey() {
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
            DispatchQueue.main.async { AppDelegate.shared.hotKeyPressed() }
            return noErr
        }, 1, &spec, nil, nil)
        let id = EventHotKeyID(signature: OSType(0x504C_4F46), id: 1)   // 'PLOF'
        let status = RegisterEventHotKey(UInt32(kVK_ANSI_P), UInt32(controlKey | optionKey), id, GetApplicationEventTarget(), 0, &hotKey)
        hotKeyOK = status == noErr
        // the menus then leave the shortcut out rather than promise one that doesn't work
        if !hotKeyOK { FileHandle.standardError.write(Data("Control-Option-P is taken by another app (\(status)); use the phone in the menu bar.\n".utf8)) }
    }
    func hotKeyPressed() {
        guard win.isVisible && win.isKeyWindow else { show(compose: true); return }
        let handBack = !onTop && !fullScreen
        hide()
        if handBack { NSApp.hide(nil) }   // the ordinary window made this the active app: back to the one before
    }

    /// The menu bar it shows while it is the active app: the Edit shortcuts the message box needs (copy,
    /// paste, select all, undo), text and window sizes, and the window's own commands. macOS adds its own
    /// (Fill, Center, Move to another display) to the Window menu. Command-W hides the office.
    let sizeMenu = NSMenu()         // View > Size, filled when it opens
    func buildMainMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(); main.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(item("About Party Line Office", #selector(showAbout)))
        appMenu.addItem(.separator())
        // the title follows the window (validateMenuItem); the hotkey is shown in it, not bound twice
        appMenu.addItem(item("Show the office", #selector(toggleOffice)))
        appMenu.addItem(item("Walk in (3D)", #selector(toggleFloor)))
        appMenu.addItem(item("Open the chatroom in the browser", #selector(openRoom)))
        appMenu.addItem(.separator())
        appMenu.addItem(item("Hide Party Line Office", #selector(hideApp), "h"))
        let others = appMenu.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        others.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Party Line Office", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        let editItem = NSMenuItem(); main.addItem(editItem)
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit

        let viewItem = NSMenuItem(); main.addItem(viewItem)
        let view = NSMenu(title: "View")
        view.addItem(item("Bigger Text", #selector(biggerText), "+"))
        let plain = item("Bigger Text", #selector(biggerText), "=")   // the same key without Shift
        plain.isHidden = true
        plain.allowsKeyEquivalentWhenHidden = true
        view.addItem(plain)
        view.addItem(item("Smaller Text", #selector(smallerText), "-"))
        view.addItem(item("Actual Size", #selector(actualText), "0"))
        view.addItem(.separator())
        let sizes = view.addItem(withTitle: "Size", action: nil, keyEquivalent: "")
        sizeMenu.delegate = self
        sizes.submenu = sizeMenu
        view.addItem(item("Reload", #selector(reload)))
        view.addItem(.separator())
        let full = view.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        full.keyEquivalentModifierMask = [.command, .control]
        viewItem.submenu = view

        let windowItem = NSMenuItem(); main.addItem(windowItem)
        let window = NSMenu(title: "Window")
        window.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        window.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        window.addItem(item("Hide the office", #selector(closeWindow), "w"))
        window.addItem(.separator())
        window.addItem(item("Keep above other windows", #selector(toggleOnTop)))
        window.addItem(item("Show on every desktop", #selector(toggleEveryDesktop)))
        window.addItem(cornerItem())
        window.addItem(.separator())
        window.addItem(withTitle: "Bring All to Front", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
        windowItem.submenu = window
        NSWindow.allowsAutomaticWindowTabbing = false   // one window: no tab commands in these menus
        NSApp.mainMenu = main
        NSApp.windowsMenu = window
    }
}

/// PARTY_LINE_OFFICE_SELFTEST=resize checks the sizing with no hand on the mouse. It drives drags the
/// way the mouse does (the resizer's begin, drag, end, with made-up distances 60 times a second), then
/// the Size menu and small mode. It logs every frame the window takes and every size the page reports
/// (and how long the page took), grabs the window between steps to see whether the page kept up,
/// saves pictures, checks where things ended, and quits: exit status 0 when every check passed, 1 when
/// one failed, 2 when no page came. More modes, to add with commas:
///   screens     takes the window to a screen with other pixels (Retina or not) for a moment
///   window      the two kinds of window: switching without a reload, sizes given from outside, text size,
///               minimizing, a page with taller art, the menu bar with the line down
///   floor       the walk-in office: opens from the flat one, everybody walks for a while and the page still
///               answers, back to the flat one (its window is on the screen for some 20 seconds)
///   mouse       the walk-in office holds the mouse, the view turns with it, Escape gives it back. It takes
///               the keyboard and holds the pointer for some seconds, so ask first, or run it when nobody is there
///   fullscreen  full screen and back (it takes the whole screen for a few seconds, so ask first)
/// Except for `mouse` it never takes the keyboard. The log and the pictures go to PARTY_LINE_DATA (selftest.log, selftest-*.png).
final class SelfTest {
    unowned let app: AppDelegate
    let modes: Set<String>
    var takesMouse: Bool { modes.contains("mouse") }
    let t0 = CACurrentMediaTime()
    var out: FileHandle?
    var started = false, fails = 0, shots = 0
    var queue: [(@escaping () -> Void) -> Void] = []
    var frames: [(t: CFTimeInterval, r: NSRect)] = []
    var report: [String: Any] = [:]
    var lags: [Double] = [], reports = 0, framesSet = 0
    var zoomTo: NSRect?             // where Zoom takes the window, instead of the whole screen
    var capturing = false, restGap: Int?, behind = 0, captured = 0, seeThrough = 0, noCapture = false, behindBy: [Int] = []

    init(_ app: AppDelegate, modes: String) {
        self.app = app
        self.modes = Set(modes.split(separator: ",").map { String($0) })
        try? FileManager.default.createDirectory(atPath: dataDir, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: dataDir + "/selftest.log", contents: nil)
        out = FileHandle(forWritingAtPath: dataDir + "/selftest.log")
        say("self-test \(modes): page \(officeURL.absoluteString), data \(dataDir)")
        DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in
            guard let self = self, !self.started else { return }
            self.say("FAIL no page came from \(officeURL.absoluteString) in 30 s")
            exit(2)
        }
    }
    static func fmt(_ r: NSRect) -> String { String(format: "(%.0f,%.0f %.0fx%.0f)", r.minX, r.minY, r.width, r.height) }
    func say(_ s: String) {
        let line = String(format: "%7.3f ", CACurrentMediaTime() - t0) + s + "\n"
        FileHandle.standardOutput.write(Data(line.utf8))
        out?.write(Data(line.utf8))
    }
    func check(_ ok: Bool, _ what: String) { if !ok { fails += 1 }; say((ok ? "PASS " : "FAIL ") + what) }
    func num(_ k: String) -> Double { (report[k] as? Double) ?? (report[k] as? Int).map(Double.init) ?? -1 }
    func pageLine() -> String { String(format: "page %.0fx%.0f s=%g sf=%.3f", num("iw"), num("ih"), num("s"), num("sf")) }

    // ------------------------------------------------ hooks from the app
    func willFrame() { if capturing { inspect() } }
    func framed(_ r: NSRect) {
        framesSet += 1
        frames.append((CACurrentMediaTime(), r))
        if frames.count > 600 { frames.removeFirst(300) }
    }
    var verbose = false
    func report(_ d: [String: Any]) {
        report = d
        reports += 1
        if verbose { say("   page: mini \(d["mini"] ?? "-") folded \(d["rolled"] ?? "-") at \(pageLine()), window \(SelfTest.fmt(app.win.frame))") }
        // how long after the window took a size the page reported laying out at it (each size once)
        if let iw = d["iw"] as? Double, let ih = d["ih"] as? Double,
           let i = frames.lastIndex(where: { abs($0.r.width - iw) < 0.5 && abs($0.r.height - ih) < 0.5 }) {
            lags.append((CACurrentMediaTime() - frames[i].t) * 1000)
            frames.removeFirst(i + 1)
        }
        if !started { started = true; DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.run() } }
    }

    // ------------------------------------------------ grabbing the window (what the screen shows)
    // CGWindowListCreateImage is gone from the SDK headers but still answers for an app's own windows.
    typealias Grab = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
    lazy var grabFn: Grab? = {
        guard let h = dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", RTLD_LAZY),
              let sym = dlsym(h, "CGWindowListCreateImage") else { return nil }
        return unsafeBitCast(sym, to: Grab.self)
    }()
    /// Where the page's blue title bar ends in the picture, how far that is from the window's right
    /// edge (in points), and how many pixels are see-through.
    func grab() -> (w: Int, gap: Int, clear: Int)? {
        guard let g = grabFn, let img = g(.null, 1 << 3, UInt32(app.win.windowNumber), 1 | 1 << 4)?.takeRetainedValue() else { return nil }
        let w = img.width, h = img.height
        guard w > 20, h > 20, let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                                   space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
              let data = ctx.data else { return nil }
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
        let p = data.bindMemory(to: UInt8.self, capacity: w * h * 4)
        var end = -1
        let row = 12 * w * 4
        for x in 0..<w { let i = row + x * 4; if Int(p[i + 2]) > 110 && Int(p[i]) < 90 { end = x } }
        var clear = 0
        for i in stride(from: 3, to: w * h * 4, by: 4) where p[i] < 250 { clear += 1 }
        return (w, w - 1 - end, clear)
    }
    func inspect() {
        guard let g = grab() else {
            if !noCapture { noCapture = true; say("(window grab unavailable: relying on the page's reports)") }
            return
        }
        captured += 1
        if g.clear > 0 { seeThrough += 1 }
        if let r = restGap, g.gap > r + 1 { behind += 1; behindBy.append(g.gap - r) }
    }
    func phase(_ name: String) {
        say("== " + name)
        frames = []
        if let g = grab() { restGap = g.gap }
        lags = []; reports = 0; framesSet = 0; behind = 0; captured = 0; seeThrough = 0; behindBy = []
    }
    func summary() {
        let lag = lags.sorted()
        let med = lag.isEmpty ? 0 : lag[lag.count / 2], worst = lag.last ?? 0
        say(String(format: "   %d frames set, %d page reports, page caught up in %.0f ms typically, %.0f ms at worst", framesSet, reports, med, worst))
        if captured > 0 {
            let by = behindBy.sorted()
            say("   grabbed \(captured) times between steps: page behind the window's edge in \(behind)" + (by.isEmpty ? "" : " (by \(by.first!)-\(by.last!) pt, typically \(by[by.count / 2]))") + "; see-through pixels in \(seeThrough)")
        }
    }

    // ------------------------------------------------ the script
    func wait(_ s: Double) { queue.append { done in DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: done) } }
    func step(_ body: @escaping () -> Void) { queue.append { done in body(); done() } }
    /// Waits until nothing has moved for 0.36 s: no drag, no easing, nor one the page's answer started.
    func settled() {
        queue.append { [unowned self] done in
            var still = 0, last = self.app.win.frame
            func poll() {
                let f = self.app.win.frame
                still = self.app.glider == nil && self.app.drag == nil && f == last ? still + 1 : 0
                last = f
                if still >= 12 { done() } else { DispatchQueue.main.asyncAfter(deadline: .now() + 0.03) { poll() } }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { poll() }
        }
    }
    /// Asks the page something, and keeps the answer in `answers`.
    var answers: [String: Any] = [:]
    func ask(_ key: String, _ code: String) {
        queue.append { [unowned self] done in
            self.app.web.evaluateJavaScript(code) { r, e in
                self.answers[key] = r
                if let e = e { self.say("   page error for \(key): \(e.localizedDescription)") }
                done()
            }
        }
    }
    func shot(_ name: String) {
        queue.append { [unowned self] done in
            self.shots += 1
            let path = dataDir + String(format: "/selftest-%02d-%@.png", self.shots, name)
            self.app.snapshot(to: path) { self.say("picture " + path); done() }
        }
    }
    func next() {
        if queue.isEmpty { finish(); return }
        let s = queue.removeFirst()
        s { [weak self] in DispatchQueue.main.async { self?.next() } }
    }
    /// At rest the art must be whole screen pixels with no border, and the page laid out at the window's size.
    func checkRest(_ what: String) {
        step { [unowned self] in
            let a = self.app, f = a.win.frame, b = a.backing
            if a.isMini {
                self.check(abs(f.width - a.miniSize.width) < 0.5 && abs(f.height - a.miniSize.height) < 0.5 && a.pageRolled,
                           "\(what): small, \(SelfTest.fmt(f)), page folded \(a.pageRolled)")
                return
            }
            let k = (f.width - a.fixedW) / a.artW * b
            self.check(abs(k - k.rounded()) < 0.01, String(format: "%@: %@ is %g screen pixels per art pixel (scale %g on a %gx screen)", what, SelfTest.fmt(f), Double(k), Double(k / b), Double(b)))
            self.check(abs(self.num("iw") - Double(f.width)) < 0.5 && abs(self.num("ih") - Double(f.height)) < 0.5 && abs(self.num("s") - self.num("sf")) < 0.001,
                       "\(what): page at the window's size with no border (\(self.pageLine()))")
        }
    }
    /// A drag of an edge or corner over n steps at 60 a second, the mouse ending (dx, dy) from its start.
    func dragTest(_ name: String, _ e: EdgeResizer.Edges, dx: CGFloat, dy: CGFloat, n: Int = 36) {
        step { [unowned self] in self.phase("drag: " + name) }
        queue.append { [unowned self] done in
            let a = self.app, start = a.win.frame
            a.resizer.begin(e)
            self.capturing = true
            var i = 0, worst: CGFloat = 0, limited = 0
            let t = Timer(timeInterval: 1.0 / 60, repeats: true) { t in
                i += 1
                let p = CGFloat(i) / CGFloat(n)
                a.resizer.drag(dx: (dx * p).rounded(), dy: (dy * p).rounded())
                let f = a.win.frame
                // where the mouse is: the window must follow it to the point, unless at a limit
                let wantW = e.contains(.left) ? start.width - (dx * p).rounded() : e.contains(.right) ? start.width + (dx * p).rounded() : start.width
                if let d = a.drag, wantW >= d.minW, wantW <= d.maxW { worst = max(worst, abs(f.width - wantW)) } else { limited += 1 }
                if i % 6 == 0 || i == n { self.say("   step \(i): window \(SelfTest.fmt(f)), \(self.pageLine())") }
                if i == n * 2 / 3 { self.app.snapshot(to: dataDir + "/selftest-drag-\(name.prefix(4).replacingOccurrences(of: " ", with: "-")).png") }
                if i >= n {
                    t.invalidate()
                    self.check(worst < 0.5, String(format: "the window followed the mouse to the point (off by %.1f at most)", worst) + (limited > 0 ? ", held at its limit for \(limited) of \(n) steps" : ""))
                    // hold still a moment with the button down, then let go
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
                        a.resizer.end()
                        done()
                    }
                }
            }
            RunLoop.main.add(t, forMode: .common)
        }
        settled()
        step { [unowned self] in
            self.capturing = false
            self.summary()
        }
    }
    /// A drag, then: the edges it didn't move are where they were.
    func dragAnchored(_ name: String, _ e: EdgeResizer.Edges, dx: CGFloat, dy: CGFloat) {
        var start = NSRect.zero, anchorTop = false
        step { [unowned self] in
            start = self.app.win.frame
            anchorTop = e.contains(.bottom) || (!e.contains(.top) && start.midY > self.app.visible.midY)
        }
        dragTest(name, e, dx: dx, dy: dy)
        checkRest("after " + name)
        step { [unowned self] in
            let f = self.app.win.frame
            let xOK = e.contains(.left) ? abs(f.maxX - start.maxX) < 0.5 : abs(f.minX - start.minX) < 0.5
            let yOK = anchorTop ? abs(f.maxY - start.maxY) < 0.5 : abs(f.minY - start.minY) < 0.5
            self.check(xOK && yOK, "edges the drag didn't move stayed put: \(SelfTest.fmt(start)) -> \(SelfTest.fmt(f)) (\(e.contains(.left) ? "right" : "left") and \(anchorTop ? "top" : "bottom") fixed)")
        }
    }
    func run() {
        let a = app
        a.fade = false              // a faded window would read as see-through (not saved)
        a.win.alphaValue = 1
        a.win.orderFrontRegardless()
        say("ready: window \(SelfTest.fmt(a.win.frame)), backing \(a.backing)x, scale \(a.scale), fixed \(a.fixedW)x\(a.fixedH), \(pageLine())")
        wait(0.3)
        step { [unowned self] in
            if let g = self.grab() { self.say("grabbed at rest: \(g.w) px wide, title bar ends \(g.gap) px from the edge, \(g.clear) see-through pixels") }
            else { self.say("(window grab unavailable)"); self.noCapture = true }
        }
        checkRest("at the start")
        shot("start")
        if modes.contains("resize") {
            dragAnchored("right edge out 130", [.right], dx: 130, dy: 0)
            shot("after-right")
            dragAnchored("left edge in 100", [.left], dx: 100, dy: 0)
            dragAnchored("bottom edge down 60", [.bottom], dx: 0, dy: -60)
            dragAnchored("top-left corner out", [.left, .top], dx: -120, dy: 50)
            shot("after-corner")
            dragAnchored("grip in 60, up 30", [.right, .bottom], dx: -60, dy: 30)
            for s in [3.0, 2.0] {
                step { [unowned self] in self.phase("Size menu: \(s)x"); self.capturing = true; a.setScale(CGFloat(s)) }
                settled()
                step { [unowned self] in self.capturing = false; self.summary() }
                checkRest("Size \(s)x")
            }
            step { [unowned self] in self.phase("small mode on"); self.capturing = true; self.verbose = true; a.js("office.toggleMini()") }
            settled(); wait(0.2)
            step { [unowned self] in self.capturing = false; self.verbose = false; self.summary() }
            checkRest("small mode")
            shot("mini")
            step { [unowned self] in self.countFrames() }
            wait(0.6)
            step { [unowned self] in self.rafCount("folded") }
            step { [unowned self] in self.phase("small mode off"); self.capturing = true; a.js("office.toggleMini()") }
            settled()
            step { [unowned self] in self.capturing = false; self.summary() }
            checkRest("small mode off")
            step { [unowned self] in self.phase("hidden, then shown"); self.countFrames() }
            wait(0.6)
            step { [unowned self] in self.rafCount("shown") ; a.hide() }
            wait(0.6)
            step { [unowned self] in self.rafCount("hidden"); a.show(compose: false) }
            wait(0.6)
            step { [unowned self] in self.rafCount("shown again") }
            wait(0.1)
            shot("end")
        }
        if modes.contains("window") { windowTest() }
        if modes.contains("floor") { floorTest() }
        if modes.contains("mouse") { mouseTest() }
        if modes.contains("fullscreen") { fullScreenTest() }
        if modes.contains("screens"), let other = NSScreen.screens.first(where: { $0.backingScaleFactor != a.backing }) {
            var home = NSRect.zero
            step { [unowned self] in
                home = a.win.frame
                self.phase("to a \(other.backingScaleFactor)x screen")
                a.win.setFrameOrigin(NSPoint(x: other.visibleFrame.minX + 20, y: other.visibleFrame.maxY - a.win.frame.height - 20))
            }
            wait(0.4); settled()
            checkRest("on the \(other.backingScaleFactor)x screen")
            step { [unowned self] in self.phase("Size 2.5x there"); a.setScale(2.5) }
            settled()
            checkRest("2.5x on the \(other.backingScaleFactor)x screen")
            dragAnchored("right edge out 50 there", [.right], dx: 50, dy: 0)
            shot("other-screen")
            step { [unowned self] in self.phase("back home"); a.win.setFrameOrigin(home.origin) }
            wait(0.4); settled()
            checkRest("back on the \(a.backing)x screen")
            // a scale this screen can't show whole is still the chosen one there
            step { [unowned self] in
                self.phase("a scale chosen on one screen survives a visit to another")
                a.win.setFrameOrigin(NSPoint(x: other.visibleFrame.minX + 20, y: other.visibleFrame.maxY - a.win.frame.height - 20))
            }
            wait(0.4); settled()
            step { a.setScale(2.5) }
            settled()
            step { [unowned self] in self.answers["there"] = a.win.frame.width; a.win.setFrameOrigin(home.origin) }
            wait(0.4); settled()
            step { a.win.setFrameOrigin(NSPoint(x: other.visibleFrame.minX + 20, y: other.visibleFrame.maxY - a.win.frame.height - 20)) }
            wait(0.4); settled()
            step { [unowned self] in
                let w = self.answers["there"] as? CGFloat ?? 0
                self.check(abs(a.win.frame.width - w) < 0.5 && a.scale == 2.5, "back there it is \(a.scale)x again: \(Int(w)) wide before, \(Int(a.win.frame.width)) now")
                a.win.setFrameOrigin(home.origin)
            }
            wait(0.4); settled()
            step { a.setScale(2) }
            settled()
        }
        next()
    }
    /// Sets a frame the way zooming, tiling or another app would: straight on the window, not through the app.
    func give(_ size: NSSize) {
        let f = app.win.frame
        app.win.setFrame(NSRect(x: f.minX, y: f.minY, width: size.width, height: size.height), display: true)
    }
    /// The window kept the size it was given, and the page fits the biggest whole-pixel art in it, in the middle.
    func checkGiven(_ what: String, _ size: NSSize) {
        ask("art", "(()=>{const r=document.getElementById('stage').getBoundingClientRect();return [r.left,innerWidth-r.right,r.width,r.top,r.bottom]})()")
        step { [unowned self] in
            let a = self.app, f = a.win.frame, b = a.backing, s = CGFloat(self.num("s"))
            self.check(abs(f.width - size.width) < 0.5 && abs(f.height - size.height) < 0.5 && a.given, "\(what): kept, \(SelfTest.fmt(f))")
            let fits = min((f.width - a.fixedW) / a.artW, (f.height - a.fixedH - a.minLog) / a.artH)
            let best = max(1, (fits * b + 0.01).rounded(.down)) / b
            self.check(abs(s - best) < 0.001 && abs(self.num("iw") - Double(f.width)) < 0.5, String(format: "%@: art at %gx, the most that fits both ways (%.2f)", what, Double(s), Double(fits)))
            let r = self.answers["art"] as? [Double] ?? [0, 99, 0, 0, 0]
            self.check(abs(r[0] - r[1]) <= 1 && abs(r[2] - Double(a.artW * s)) < 0.5, String(format: "%@: art in the middle (%.1f left, %.1f right)", what, r[0], r[1]))
        }
    }
    func checkSame(_ what: String) {
        ask("doc", "window.__mark + ' ' + performance.timeOrigin")
        step { [unowned self] in
            let was = self.answers["was"] as? String ?? "?", now = self.answers["doc"] as? String ?? "??"
            self.check(was == now, "\(what): the same page, not reloaded")
        }
    }
    func windowTest() {
        let a = app, began = a.onTop
        step { [unowned self] in
            self.phase("the two kinds of window")
            let u = URL(string: "http://127.0.0.1/office.html")!, t = URL(string: "https://office.example.invalid/office.html")!, p = URL(string: "http://127.0.0.1:8796/office.html")!
            self.check(AppDelegate.sameServer(u, scheme: "http", host: "127.0.0.1", port: 0) && AppDelegate.sameServer(t, scheme: "https", host: "office.example.invalid", port: 0)
                       && AppDelegate.sameServer(u, scheme: "http", host: "127.0.0.1", port: 80) && AppDelegate.sameServer(p, scheme: "http", host: "127.0.0.1", port: 8796)
                       && !AppDelegate.sameServer(p, scheme: "http", host: "127.0.0.1", port: 0) && !AppDelegate.sameServer(u, scheme: "https", host: "127.0.0.1", port: 0)
                       && !AppDelegate.sameServer(p, scheme: "http", host: "localhost", port: 8796), "messages count only from the office's own server, default ports included")
            if !a.onTop { a.toggleOnTop() }
        }
        settled()
        checkRest("the widget")
        ask("was", "window.__mark = 'm' + Math.random(); window.__mark + ' ' + performance.timeOrigin")
        var before = NSRect.zero
        step { [unowned self] in
            before = a.win.frame
            let t = CACurrentMediaTime()
            a.toggleOnTop()
            self.say(String(format: "   switched in %.1f ms", (CACurrentMediaTime() - t) * 1000))
            let w = a.win!
            self.check(w === a.desk && !(w is NSPanel) && w.level == .normal && w.styleMask.isSuperset(of: [.resizable, .miniaturizable])
                       && w.collectionBehavior.contains(.fullScreenPrimary) && !w.collectionBehavior.contains(.canJoinAllSpaces) && w.canBecomeMain && w.isVisible && !a.widget.isVisible,
                       "an ordinary window: normal level, resizable, can be minimized and go full screen, on one Space")
            let takes = [#selector(NSWindow.performMiniaturize(_:)), #selector(NSWindow.performZoom(_:)), #selector(NSWindow.toggleFullScreen(_:))]
                .map { sel in [a.desk, a.widget].map { $0.validateMenuItem(NSMenuItem(title: "", action: sel, keyEquivalent: "")) } }
            self.check(takes.allSatisfy { $0 == [true, false] }, "it takes Minimize, Zoom and Enter Full Screen from the menu; the widget doesn't (\(takes))")
        }
        settled()
        step { [unowned self] in self.check(a.win.frame == before, "in the same place, at the same size: \(SelfTest.fmt(before)) -> \(SelfTest.fmt(a.win.frame))") }
        checkRest("the ordinary window")
        checkSame("switched to an ordinary window")
        step { [unowned self] in
            for m in NSApp.mainMenu?.items.compactMap({ $0.submenu }) ?? [] {
                m.update()
                let rows = m.items.filter { !$0.isSeparatorItem && !$0.isHidden }.map { ($0.isEnabled ? "" : "(") + $0.title + ($0.state == .on ? " [on]" : "") + ($0.isEnabled ? "" : ")") }
                self.say("   menu \(m.title.isEmpty ? "Party Line Office" : m.title): " + rows.joined(separator: ", "))
            }
            let window = NSApp.windowsMenu?.items ?? []
            self.check(window.contains { $0.title == "Party Line office" }, "it is listed in the Window menu")
        }
        step { [unowned self] in self.countFrames() }
        wait(0.8)
        ask("raf", "window.__rafN")
        step { [unowned self] in self.check((self.answers["raf"] as? Int ?? 0) >= 2, "the room goes on moving in it (\(self.answers["raf"] ?? "no") frames in 0.8 s)") }

        for (name, size) in [("640x520", NSSize(width: 640, height: 520)), ("900x400", NSSize(width: 900, height: 400)), ("1000x700", NSSize(width: 1000, height: 700))] {
            step { [unowned self] in self.phase("given \(name) from outside"); self.give(size) }
            wait(0.5); settled()
            checkGiven("given " + name, size)
        }
        shot("given")
        step { [unowned self] in self.phase("bigger text in it"); a.setText(2) }
        wait(0.3); settled()
        checkGiven("with 2x text", NSSize(width: 1000, height: 700))
        step { [unowned self] in self.check(a.ui == 2 && a.fixedH > 150, "the page has its text at \(a.ui)x, \(a.fixedH) points of bars") }
        shot("given-text2")
        step { [unowned self] in self.phase("actual size again"); a.actualText() }
        wait(0.3); settled()
        checkGiven("with 1x text", NSSize(width: 1000, height: 700))

        step { [unowned self] in self.phase("an edge of it dragged"); a.resizer.begin([.right]); a.resizer.drag(dx: -60, dy: 0) }
        wait(0.2)
        step { [unowned self] in
            self.check(abs(a.win.frame.width - 940) < 0.5 && abs(a.win.frame.height - 700) < 0.5, "only that edge moved: \(SelfTest.fmt(a.win.frame))")
            a.resizer.end()
        }
        settled()
        checkRest("let go")
        step { [unowned self] in self.check(!a.given && a.scale == 5, "it is a size that fits the art again, \(a.scale)x") }

        // Zoom, AppKit's own, to a made-up standard frame rather than over the whole screen
        step { [unowned self] in self.phase("Size 2x"); a.setScale(2) }
        settled()
        checkRest("Size 2x")
        step { [unowned self] in
            self.phase("Zoom")
            before = a.win.frame
            self.zoomTo = NSRect(x: before.minX, y: before.minY, width: 820, height: 560)
            a.win.performZoom(nil)
        }
        wait(0.6); settled()
        checkGiven("zoomed", NSSize(width: 820, height: 560))
        step { a.win.performZoom(nil) }
        wait(0.6); settled()
        step { [unowned self] in self.zoomTo = nil; self.check(a.win.frame == before && !a.given, "Zoom again: back as it was, \(SelfTest.fmt(a.win.frame))") }
        checkRest("zoomed back")

        step { [unowned self] in self.phase("bigger text in a size of its own"); before = a.win.frame; a.biggerText() }
        wait(0.3); settled()
        checkRest("bigger text")
        step { [unowned self] in self.check(a.ui > 1 && a.win.frame.width == before.width && a.win.frame.height > before.height, "\(a.ui)x text: \(SelfTest.fmt(before)) -> \(SelfTest.fmt(a.win.frame))") }
        shot("text2")
        step { a.actualText() }
        wait(0.3); settled()
        checkRest("actual size")
        step { [unowned self] in self.check(a.ui == 1 && a.win.frame.size == before.size, "actual size: \(SelfTest.fmt(a.win.frame))") }

        step { [unowned self] in self.phase("small mode, and a size given to that"); a.js("office.toggleMini()") }
        wait(0.3); settled()
        checkRest("small mode")
        step { [unowned self] in self.give(NSSize(width: 700, height: 500)) }
        wait(0.6); settled()
        checkGiven("the office opened at", NSSize(width: 700, height: 500))
        step { a.js("office.toggleMini()") }
        wait(0.3); settled()
        checkRest("small mode again")
        step { a.js("office.toggleMini()") }
        wait(0.3); settled()
        checkRest("out of small mode")

        step { [unowned self] in self.phase("minimized"); before = a.win.frame; a.win.performMiniaturize(nil) }
        wait(1.2)
        step { [unowned self] in self.check(a.win.isMiniaturized && !a.pageVisible, "minimized, and the page told it is hidden"); a.show(compose: false) }
        wait(1.0); settled()
        step { [unowned self] in self.check(!a.win.isMiniaturized && a.win.isVisible && a.pageVisible && a.win.frame == before, "back from the Dock as it was, \(SelfTest.fmt(a.win.frame))") }

        // the page's art grows by a row of desks: the page says so, and the window makes room
        step { [unowned self] in
            self.phase("taller art"); before = a.win.frame
            a.js("webkit.messageHandlers.office.postMessage({type:'size',mini:false,rolled:false,artH:999}); office.rows(3)")
        }
        settled()
        step { [unowned self] in
            self.check(a.artH == 141 && abs(a.win.frame.height - before.height - 29 * a.scale) < 1.01, "art 141 high at \(a.scale)x: \(SelfTest.fmt(before)) -> \(SelfTest.fmt(a.win.frame)) (999 is not believed)")
            a.js("office.rows(0)")
        }
        settled()
        checkRest("art 112 high again")

        // a new page: no dialog open, and nobody newly waiting
        step { [unowned self] in self.phase("Reload with a message box open"); a.wakeUntil = .distantPast; a.js("office.compose()") }
        wait(0.4)
        step { [unowned self] in self.check(a.dlgOpen, "the box is open"); a.load() }
        wait(1.5); settled()
        step { [unowned self] in self.check(!a.dlgOpen && a.wakeUntil == .distantPast && a.connected, "after it, no box and no alarm (\(a.needs) waiting)") }

        step { [unowned self] in
            self.phase("the line goes down")
            a.js("webkit.messageHandlers.office.postMessage({type:'status',ok:false,needs:2,working:1,needList:[{sid:'x',label:'Someone'}],lostSince:Date.now()-60000})")
        }
        wait(1)
        step { [unowned self] in self.check(!a.lineDown && a.statusItem.button?.title == " 2", "a moment later nothing has changed: \(a.statusItem.button?.toolTip ?? "")") }
        wait(4.6)
        step { [unowned self] in
            let m = NSMenu(); a.menuNeedsUpdate(m)
            self.check(a.lineDown && a.statusItem.button?.title == "" && NSApp.dockTile.badgeLabel == nil, "after 5 s no count and no badge: \(a.statusItem.button?.toolTip ?? "")")
            self.check(m.items.first?.title.hasPrefix("Not connected to Party Line since ") == true && m.items.contains { $0.title == "    Someone" && $0.action == nil }, "the menu: \(m.items.prefix(3).map { $0.title.trimmingCharacters(in: .whitespaces) }.joined(separator: " | "))")
            a.js("webkit.messageHandlers.office.postMessage({type:'status',ok:true,needs:2,working:1,needList:[]})")
        }
        wait(0.3)
        step { [unowned self] in self.check(!a.lineDown && a.statusItem.button?.title == " 2" && NSApp.dockTile.badgeLabel == "2", "back at once: \(a.statusItem.button?.toolTip ?? "")") }

        ask("was", "window.__mark = 'm' + Math.random(); window.__mark + ' ' + performance.timeOrigin")
        step { [unowned self] in self.phase("the widget again"); self.give(NSSize(width: 800, height: 450)) }
        wait(0.3)
        step { [unowned self] in
            a.toggleOnTop()
            self.check(a.win === a.widget && a.win.level == .floating && a.win.collectionBehavior.contains(.canJoinAllSpaces) && a.win.isVisible && !a.desk.isVisible, "above other windows, on every Space")
        }
        settled()
        checkRest("the widget again")
        checkSame("switched to the widget")

        // the "isn't running" card: in the window as it is, or in small mode in one just big enough
        for small in [false, true] {
            step { [unowned self] in self.phase("the server away" + (small ? ", in small mode" : "")); if small { a.js("office.toggleMini()") } }
            wait(0.3); settled()
            step { [unowned self] in
                before = a.win.frame
                a.showOffline("Party Line isn't running.", "Nothing answered (a self-test).", again: 2)
                let want = small ? a.cardSize : before.size
                self.check(a.win.frame.size == want && defaults.string(forKey: "frame") == NSStringFromRect(before), "the card is \(SelfTest.fmt(a.win.frame)), and the size to come back to is still \(SelfTest.fmt(before))")
            }
            wait(1)
            shot(small ? "card-small" : "card")
            wait(2); settled()
            step { [unowned self] in self.check(a.connected && a.win.frame == before, "the page is back, and the window as it was: \(SelfTest.fmt(a.win.frame))") }
        }
        step { a.js("office.toggleMini()") }
        wait(0.3); settled()
        checkRest("the office again")
        step { if a.onTop != began { a.toggleOnTop() } }
        settled()
    }
    func fullScreenTest() {
        let a = app
        var before = NSRect.zero
        step { [unowned self] in
            self.phase("full screen")
            if a.onTop { a.toggleOnTop() }
        }
        settled()
        step { before = a.win.frame; a.win.toggleFullScreen(nil) }
        wait(3)
        step { [unowned self] in self.check(a.fullScreen && a.win.styleMask.contains(.fullScreen) && a.win.frame.width >= (a.win.screen?.frame.width ?? 0) - 1, "it has the screen: \(SelfTest.fmt(a.win.frame)), \(self.pageLine())") }
        shot("fullscreen")
        step { a.js("office.toggleMini()") }     // small mode ends it
        wait(3); settled()
        checkRest("small mode out of full screen")
        step { a.js("office.toggleMini()") }
        settled()
        checkRest("the office again")
        step { [unowned self] in self.check(!a.fullScreen && a.win.frame.size == before.size, "as it was: \(SelfTest.fmt(before)) -> \(SelfTest.fmt(a.win.frame))") }
    }
    func floorTest() {
        let a = app
        func onFloor(_ key: String, _ code: String) {     // an answer within 4 seconds, or the page hangs
            queue.append { [unowned self] done in
                var over = false
                self.answers[key] = nil
                guard let w = a.walkIn.web else { self.say("   no page for \(key)"); done(); return }
                w.evaluateJavaScript(code) { r, e in
                    if over { return }
                    over = true
                    self.answers[key] = r
                    if let e = e { self.say("   page error for \(key): \(e.localizedDescription)") }
                    done()
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 4) { if !over { over = true; self.say("   the page doesn't answer: \(key)"); done() } }
            }
        }
        step { [unowned self] in self.phase("the walk-in office"); a.js("location.href = 'floor.html'") }
        wait(3)
        step { [unowned self] in
            let w = a.walkIn.win
            self.check(w != nil && w!.isVisible && w!.level == .normal && w!.styleMask.contains(.titled) && w!.collectionBehavior.contains(.fullScreenPrimary),
                       "Walk in opens a window of its own: \(w.map { SelfTest.fmt($0.frame) } ?? "none")")
            self.check(!a.win.isVisible && !defaults.bool(forKey: "hidden"), "the flat office stepped aside, and isn't remembered as hidden")
        }
        onFloor("people", "floor.people.size")
        onFloor("in", "document.querySelector('#go').click(); document.querySelector('#start').hidden")
        wait(0.5)
        step { [unowned self] in
            self.check((self.answers["people"] as? Int ?? 0) > 1 && self.answers["in"] as? Bool == true, "\(self.answers["people"] ?? "no") people are in, and so are you")
            self.say("   the page asked for the mouse \(a.walkIn.mouseAsked) times (told no: this is a test)")
        }
        onFloor("go", """
            window.walked = 0; setInterval(() => { const f = [...floor.people.values()].filter(p => p.desk >= 0 && p.sits), a = f[Math.random() * f.length | 0], c = f[Math.random() * f.length | 0];
            if (a && a !== c) floor.happen({ kind: 'peer', from: { sid: a.sid }, to: [{ sid: c.sid }], text: 'hi' });
            for (const p of floor.people.values()) if (p.errand && p.errand.until) p.errand.until = Date.now() - 1; }, 100);
            let seen = floor.drawn(); setInterval(() => { const d = floor.drawn(); walked += (d - seen) * [...floor.people.values()].filter(p => p.path.length).length; seen = d }, 50); 1
            """)
        for i in 1...6 { wait(2); onFloor("walked\(i)", "walked") }
        step { [unowned self] in
            let n = self.answers["walked6"] as? Int ?? -1
            self.check(n > 300, "everybody walks and the page still answers (\(n) pictures of somebody walking)")
        }
        queue.append { [unowned self] done in
            guard let w = a.walkIn.web, self.answers["walked6"] != nil else { self.say("   no picture: the page hangs"); done(); return }
            w.takeSnapshot(with: nil) { image, _ in
                let path = dataDir + "/selftest-floor.png"
                if let t = image?.tiffRepresentation, let r = NSBitmapImageRep(data: t), let png = r.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: path)); self.say("picture " + path) }
                done()
            }
        }
        onFloor("back", "document.querySelector('#flat').click(); 1")
        wait(1)
        step { [unowned self] in self.check(!a.walkIn.isOpen && a.walkIn.web == nil && a.win.isVisible, "Flat office: the 3D page is gone, the flat one is back") }
        settled()
        checkRest("after the walk")
        step { a.toggleFloor() }
        wait(1)
        step { [unowned self] in self.check(a.walkIn.isOpen && !a.win.isVisible, "the menu opens it, too"); a.toggleFloor() }
        wait(0.5)
        step { [unowned self] in self.check(!a.walkIn.isOpen && a.win.isVisible, "and closes it") }
    }
    /// Made-up events, handed to our own window the way AppKit hands over real ones. Nothing is sent to other apps.
    func mouseTest() {
        let a = app, last = NSWorkspace.shared.frontmostApplication
        func page(_ key: String, _ code: String) {
            queue.append { [unowned self] done in
                self.answers[key] = nil
                guard let w = a.walkIn.web else { done(); return }
                w.evaluateJavaScript(code) { r, _ in self.answers[key] = r; done() }
            }
        }
        func click(_ key: String) {      // where the page said, in its own pixels from the upper left corner
            step { [unowned self] in
                guard let w = a.walkIn.win, let v = a.walkIn.web, let p = self.answers[key] as? [Double], p.count == 2 else { self.say("   nowhere to click: \(key)"); return }
                let at = v.convert(NSPoint(x: p[0], y: v.isFlipped ? p[1] : v.bounds.height - p[1]), to: nil)
                for kind in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                    if let e = NSEvent.mouseEvent(with: kind, location: at, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber,
                                                  context: nil, eventNumber: 0, clickCount: 1, pressure: kind == .leftMouseDown ? 1 : 0) { w.sendEvent(e) }
                }
            }
            wait(0.8)
        }
        let held = "document.pointerLockElement ? 1 : 0"
        step { [unowned self] in self.phase("the mouse in the walk-in office"); a.toggleFloor() }
        wait(3)
        step { [unowned self] in self.check(NSApp.isActive && a.walkIn.isKey, "its window has the keyboard") }
        page("go", "(() => { const r = document.querySelector('#go').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()")
        click("go")
        page("held", held)
        page("yaw", "window.came = []; addEventListener('pointermove', e => { const l = e.getCoalescedEvents(); came.push([l.length, e.movementX, l.reduce((s, q) => s + q.movementX, 0)]) }, true); floor.you.yaw")
        step { [unowned self] in
            self.check(self.answers["held"] as? Int == 1, "a click on \u{201C}Just walk in\u{201D} gives the page the mouse (asked \(a.walkIn.mouseAsked) times)")
            // Movements in the middle of our window, as the real ones are while the pointer is held there: made for the
            // window first, then given their distance, which only a CGEvent can carry. 125 a second, like a mouse:
            // WebKit melts those that come at once into one.
            guard let v = a.walkIn.web, let w = a.walkIn.win else { return }
            let mid = v.convert(NSPoint(x: v.bounds.midX, y: v.bounds.midY), to: nil)
            // WebKit has a helper of its own that AppKit tells about movements; the view itself passes them by.
            let to = v.trackingAreas.filter { $0.options.contains(.mouseMoved) }.compactMap { $0.owner as? NSObject }.first { $0.responds(to: #selector(NSResponder.mouseMoved(with:))) } ?? v
            var left = 100
            Timer.scheduledTimer(withTimeInterval: 0.008, repeats: true) { t in
                left -= 1
                if left <= 0 { t.invalidate() }
                guard let c = NSEvent.mouseEvent(with: .mouseMoved, location: mid, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber,
                                                 context: nil, eventNumber: 0, clickCount: 0, pressure: 0)?.cgEvent else { return }
                c.setIntegerValueField(.mouseEventDeltaX, value: 3)
                if let e = NSEvent(cgEvent: c) { to.perform(#selector(NSResponder.mouseMoved(with:)), with: e) }
            }
        }
        wait(1.5)
        page("yaw2", "floor.you.yaw")
        page("came", "came.length + ' events with ' + came.reduce((a, b) => a + b[0], 0) + ' movements, ' + came.reduce((a, b) => a + b[1], 0) + ' points in the events, ' + came.reduce((a, b) => a + b[2], 0) + ' in their lists'")
        step { [unowned self] in
            self.say("   the page heard \(self.answers["came"] ?? "nothing") (100 and 300 were sent)")
            let d = (self.answers["yaw2"] as? Double ?? 0) - (self.answers["yaw"] as? Double ?? 0)
            self.check(abs(d - 0.69) < 0.1, String(format: "300 points to the right turn the view by %.2f (0.69 expected)", d))
            if let w = a.walkIn.win, let e = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber,
                                                             context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false, keyCode: 53) { w.sendEvent(e) }
        }
        wait(0.6)
        page("free", held)
        step { [unowned self] in self.check(self.answers["free"] as? Int == 0, "Escape gives the mouse back") }
        page("mid", "(() => { floor.stand(10, 14.9, 0, 1.1); floor.fresh(); return [innerWidth / 2, innerHeight / 2] })()")
        wait(1.5)                        // (after Escape a page has to wait a moment before it may ask again)
        click("mid")
        page("again", held)
        step { [unowned self] in self.check(self.answers["again"] as? Int == 1, "a click into the room takes it again"); a.toggleFloor() }
        wait(0.5)
        step { [unowned self] in self.check(!a.walkIn.isOpen, "closed, and the mouse is free"); last?.activate(options: []) }
    }
    /// Counts the page's animation frames from here on: the drawing loop asks for one each frame it draws.
    func countFrames() {
        app.js("window.__rafN=0;if(!window.__rafP){window.__rafP=1;const r=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=f=>{window.__rafN++;return r(f)}}")
    }
    func rafCount(_ what: String) {
        app.web.evaluateJavaScript("window.__rafN") { [unowned self] r, _ in
            let n = (r as? Int) ?? -1
            self.say("   \(what): page asked for \(n) animation frames in the last ~0.6 s (page told visible: \(self.app.pageVisible))")
            if what == "folded" { self.check(n <= 1, "the page draws no room in small mode") }
            if what == "hidden" { self.check(n <= 2, "the page's drawing loop stops while the window is hidden") }
            if what == "shown again" { self.check(n >= 1, "the page's drawing loop runs again once shown") }
            self.app.js("window.__rafN=0")
        }
    }
    func finish() {
        say(fails == 0 ? "self-test passed" : "self-test: \(fails) checks failed")
        try? out?.synchronize()
        UserDefaults.standard.synchronize()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [fails] in exit(fails == 0 ? 0 : 1) }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)   // in the Dock and the app switcher (Command-Tab)
app.run()
