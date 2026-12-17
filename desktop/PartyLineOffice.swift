// Party Line Office: the Party Line office in a small window that floats in a corner of the screen.
//
// It shows http://127.0.0.1:8796/office.html (the Party Line server on this Mac) in a borderless
// panel that stays above other windows on every Space and never steals the active app. The page
// draws its own Win95 title bar; this shell makes that bar drag the window, sizes the window to the
// page, lets every edge resize it (the window follows the mouse, then eases to the nearest size where
// the art is a whole number of screen pixels per pixel), and adds a
// menu-bar phone with a menu and a global hotkey, Control-Option-P, that shows the office with the
// message box open (or hides it). While the mouse is elsewhere it fades back (unless that is
// switched off), and it comes back to full when a session needs you or messages you; it can ding
// then too. Build with desktop/build.sh; install.sh does it.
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

final class OfficePanel: NSPanel {
    override var canBecomeKey: Bool { true }      // so the message box can take typing
    override var canBecomeMain: Bool { false }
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

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, NSMenuDelegate, NSMenuItemValidation {
    static var shared: AppDelegate!
    var panel: OfficePanel!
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
    var needList: [(sid: String, label: String)] = []
    // Fading: the window dims while the mouse is away and comes back on hover, or for a while
    // when a session needs you or writes to you. A message box left open keeps it up longer.
    var fade = defaults.object(forKey: "fade") == nil ? true : defaults.bool(forKey: "fade")
    var onTop = defaults.object(forKey: "onTop") == nil ? true : defaults.bool(forKey: "onTop")
    var ding = defaults.bool(forKey: "ding")
    let fadedAlpha: CGFloat = 0.6
    var lastInside = Date(), wakeUntil = Date.distantPast, dlgOpen = false, fadeTimer: Timer?
    var dragHeight: CGFloat = 23, buttonsWidth: CGFloat = 38
    // The page's layout: fixedW/fixedH are the window chrome around the art (180x112 points at 1x)
    // and the running chat. At rest the window is fixedW + 180*scale wide, where scale (points per art
    // pixel) times the screen's backing scale is whole, so the art's pixels are whole screen pixels:
    // 1, 2, 3... on a plain screen, 1, 1.5, 2, 2.5... on a Retina one.
    let artW: CGFloat = 180, artH: CGFloat = 112, minLog: CGFloat = 36, minScale: CGFloat = 1
    var fixedW = defaults.double(forKey: "fixedW") > 0 ? CGFloat(defaults.double(forKey: "fixedW")) : 10
    var fixedH = defaults.double(forKey: "fixedH") > 0 ? CGFloat(defaults.double(forKey: "fixedH")) : 78
    var isMini = false, pageRolled = false, miniSize = NSSize(width: 250, height: 26)
    var scale = CGFloat(defaults.double(forKey: "scale") > 0 ? defaults.double(forKey: "scale") : 2)
    var logH = defaults.double(forKey: "logH") > 0 ? CGFloat(defaults.double(forKey: "logH")) : 68
    var live = false, pageVisible = true, resnapPending = false
    var selfTest: SelfTest?

    func applicationDidFinishLaunching(_ note: Notification) {
        AppDelegate.shared = self
        buildMainMenu()

        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "office")
        config.websiteDataStore = .default()          // keeps the office's seat plan between runs
        web = OfficeWebView(frame: NSRect(x: 0, y: 0, width: 370, height: 348), configuration: config)
        web.setValue(false, forKey: "drawsBackground")
        web.navigationDelegate = self
        web.uiDelegate = self
        web.autoresizingMask = [.width, .height]
        if #available(macOS 13.3, *) { web.isInspectable = true }

        panel = OfficePanel(contentRect: NSRect(x: 0, y: 0, width: 370, height: 348),
                            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isFloatingPanel = true
        panel.level = onTop ? .floating : .normal
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.backgroundColor = .clear
        panel.isOpaque = false
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false

        let content = NSView(frame: NSRect(x: 0, y: 0, width: 370, height: 348))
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
        panel.contentView = content
        layoutStrip()
        placeInitially()

        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(moved), name: NSWindow.didMoveNotification, object: panel)
        nc.addObserver(self, selector: #selector(screensChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        nc.addObserver(self, selector: #selector(pixelsChanged), name: NSWindow.didChangeBackingPropertiesNotification, object: panel)
        nc.addObserver(self, selector: #selector(pixelsChanged), name: NSWindow.didChangeScreenNotification, object: panel)
        nc.addObserver(self, selector: #selector(occlusionChanged), name: NSWindow.didChangeOcclusionStateNotification, object: panel)

        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        let menu = NSMenu()
        menu.delegate = self
        statusItem.menu = menu
        updateStatusItem()
        // PARTY_LINE_OFFICE_HOTKEY=0 leaves Control-Option-P alone (for a second copy, while testing)
        if env["PARTY_LINE_OFFICE_HOTKEY"] != "0" { registerHotKey() }

        load()
        if !defaults.bool(forKey: "hidden") { panel.orderFrontRegardless() }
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

    // ---------------------------------------------------------------- Dock and app switcher
    /// A click on the Dock icon brings the office up, hidden or not, with the keyboard.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showFromSwitcher()
        return false
    }
    /// Command-Tab to it does the same. Not at launch: a login start keeps the office as it was left.
    func applicationDidBecomeActive(_ note: Notification) {
        if Date().timeIntervalSince(launchedAt) > 3 && selfTest == nil && Date() > quietUntil { showFromSwitcher() }
    }
    func showFromSwitcher() {
        show(compose: false)
        panel.makeKeyAndOrderFront(nil)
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
    func isOffice(_ url: URL?) -> Bool {
        guard let u = url else { return false }
        return u.scheme == officeURL.scheme && u.host == officeURL.host && u.port == officeURL.port && u.path == officeURL.path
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
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // a fresh page: not live, and shown unless the window is hidden or covered
        live = false
        pageVisible = true
        occlusionChanged()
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
        showOffline("Party Line isn't running.",
                    "Nothing answered at \(serverAddress). If this lasts, run ./install.sh in the party-line folder, or look in",
                    path: (dataDir as NSString).abbreviatingWithTildeInPath + "/server.log")
    }
    /// The small "isn't running" window (instead of a blank one), retrying every 5 seconds.
    func showOffline(_ headline: String, _ detail: String, path: String? = nil) {
        connected = false
        sawStatus = false
        dlgOpen = false
        updateStatusItem()
        web.loadHTMLString(offlinePage(headline, detail, path: path), baseURL: nil)
        if drag != nil { drag = nil; resizer.cancel() }
        isMini = false
        resizer.enabled = false
        resize(to: offlineSize, animated: false)
        retry?.invalidate()
        retry = Timer.scheduledTimer(withTimeInterval: 5, repeats: false) { [weak self] _ in self?.load() }
    }
    let offlineSize = NSSize(width: 320, height: 150)
    /// `path` follows the detail on one line of its own (a file to look in).
    func offlinePage(_ headline: String, _ detail: String, path: String? = nil) -> String {
        func esc(_ s: String) -> String {
            s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
             .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
        }
        let link = "color:#000080;text-decoration:underline;cursor:pointer;margin-right:14px"
        return """
        <!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;background:transparent;font:11px/1.35 Tahoma,Geneva,sans-serif;color:#000;overflow:hidden;-webkit-user-select:none">
        <div style="width:100vw;height:100vh;box-sizing:border-box;padding:3px;background:#c0c0c0;box-shadow:inset -1px -1px #000,inset 1px 1px #fff,inset -2px -2px #808080,inset 2px 2px #dfdfdf">
        <div style="background:linear-gradient(90deg,#000080,#1084d0);color:#fff;font-weight:bold;height:20px;padding:3px 5px;box-sizing:border-box;white-space:nowrap">📞 Party Line office</div>
        <p style="margin:8px 6px 0;font-weight:bold">\(esc(headline))</p>
        <p style="margin:4px 6px 0">\(esc(detail))\(path.map { " <span style=\"white-space:nowrap\">\(esc($0)).</span>" } ?? "")</p>
        <p style="margin:4px 6px 0;color:#444">Trying again every 5 seconds.</p>
        <p style="margin:8px 6px 0"><a href="party-line-office://retry" style="\(link)">Try again now</a><a href="party-line-office://hide" style="\(link)">Hide this window</a></p>
        </div></body></html>
        """
    }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard origin.host == officeURL.host, origin.port == (officeURL.port ?? 80),
              let d = message.body as? [String: Any], let type = d["type"] as? String else { return }
        switch type {
        case "size":
            if let h = d["drag"] as? Double { dragHeight = CGFloat(h) }
            if let w = d["ctl"] as? Double { buttonsWidth = CGFloat(w) }
            // the chrome around the art; ignore sub-point wobble so a resize in flight keeps its target
            var chrome = false
            if let w = d["fixedW"] as? Double, w > 0, w < 100, abs(CGFloat(w) - fixedW) > 0.5 { fixedW = CGFloat(w); chrome = true }
            if let h = d["fixedH"] as? Double, h > 0, h < 200, abs(CGFloat(h) - fixedH) > 0.5 { fixedH = CGFloat(h); chrome = true }
            if chrome { defaults.set(Double(fixedW), forKey: "fixedW"); defaults.set(Double(fixedH), forKey: "fixedH") }
            let mini = (d["mini"] as? Bool) ?? false
            pageRolled = (d["rolled"] as? Bool) ?? mini
            if mini, let w = d["w"] as? Double, let h = d["h"] as? Double, w > 50, h > 10 { miniSize = NSSize(width: ceil(w), height: ceil(h)) }
            if mini != isMini { isMini = mini; resizer.enabled = !mini }
            if !mini && !resizer.enabled { resizer.enabled = true }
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
            connected = (d["ok"] as? Bool) ?? false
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
        guard let b = panel.contentView?.bounds else { return }
        strip.frame = NSRect(x: 0, y: b.height - dragHeight, width: max(0, b.width - buttonsWidth), height: dragHeight)
    }
    var visible: NSRect { (panel.screen ?? NSScreen.main)?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900) }
    /// Screen pixels per point where the window is: 2 on a Retina screen, 1 on most others.
    var backing: CGFloat { max(1, panel.backingScaleFactor) }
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
        panel.setFrame(r, display: true)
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
    struct Drag { var start: NSRect; var edges: EdgeResizer.Edges; var anchorTop: Bool; var roomW: CGFloat; var roomH: CGFloat; var logH: CGFloat; var minW: CGFloat; var maxW: CGFloat }
    var drag: Drag?
    func beginUserResize(_ e: EdgeResizer.Edges) {
        stopGlide()
        let f = panel.frame, v = visible
        // the top stays put when the bottom is dragged, or (dragging sideways) when the window is in
        // the top half of the screen, so it grows toward the middle as before
        let anchorTop = e.contains(.bottom) || (!e.contains(.top) && f.midY > v.midY)
        let roomW = e.contains(.left) ? f.maxX - v.minX : e.contains(.right) ? v.maxX - f.minX : f.width
        let roomH = anchorTop ? f.maxY - v.minY : v.maxY - f.minY
        let box = (f.width - fixedW) / artW, rw = max(roomW, f.width), rh = max(roomH, f.height)
        // as big as the screen, the room on the dragged side and the height allow (never less than it was)
        let boxMax = max(minScale, box, min(maxScale(), (rw - fixedW) / artW, (rh - fixedH - minLog) / artH))
        drag = Drag(start: f, edges: e, anchorTop: anchorTop, roomW: rw, roomH: rh, logH: max(minLog, f.height - fixedH - artH * box),
                    minW: fixedW + artW * minScale, maxW: fixedW + artW * boxMax)
        setLive(true)
        selfTest?.say("drag begin edges=\(e.rawValue) frame=\(SelfTest.fmt(f)), width \(Int(fixedW + artW * minScale))...\(Int(fixedW + artW * boxMax))")
    }
    func userResize(dx: CGFloat, dy: CGFloat) {
        guard let d = drag else { return }
        let e = d.edges, s0 = d.start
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
        let f = panel.frame, b = backing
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
        let f = glideTarget ?? panel.frame
        let x = f.midX > visible.midX ? f.maxX - size.width : f.minX
        let y = f.midY > visible.midY ? f.maxY - size.height : f.minY
        glide(to: onScreen(NSRect(x: x, y: y, width: size.width, height: size.height)), animated: animated)
    }
    /// The size the page asks for (small mode, or the office at the chosen scale), eased to.
    func settle() {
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
    struct Glide { var from: NSRect; var to: NSRect; var t0: CFTimeInterval; var dur: CFTimeInterval; var done: (() -> Void)? }
    var glider: Glide?
    var ticker: AnyObject?
    var glideTarget: NSRect? { glider?.to }
    func glide(to target: NSRect, duration: CFTimeInterval = 0.2, animated: Bool = true, then: (() -> Void)? = nil) {
        func near(_ a: NSRect, _ b: NSRect) -> Bool { abs(a.minX - b.minX) < 0.5 && abs(a.minY - b.minY) < 0.5 && abs(a.width - b.width) < 0.5 && abs(a.height - b.height) < 0.5 }
        if let g = glider, near(g.to, target) { return }
        let f = panel.frame
        if near(f, target) && glider == nil { layoutStrip(); then?(); if drag == nil { setLive(false) }; return }
        if !animated || !panel.isVisible || NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            stopGlide()
            setFrame(target)
            saveFrame()
            then?()
            if drag == nil { setLive(false) }
            return
        }
        setLive(true)
        glider = Glide(from: f, to: target, t0: CACurrentMediaTime(), dur: duration, done: then)
        selfTest?.say("glide \(SelfTest.fmt(f)) -> \(SelfTest.fmt(target)) in \(Int(duration * 1000)) ms")
        if ticker == nil {
            if #available(macOS 14.0, *), let v = panel.contentView {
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
    @objc func pixelsChanged() {
        if resnapPending { return }
        resnapPending = true
        func attempt() {
            if NSEvent.pressedMouseButtons & 1 != 0 || drag != nil {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { attempt() }
                return
            }
            resnapPending = false
            scale = snapScale(scale)
            selfTest?.say("pixels changed: backing \(backing), scale \(scale)")
            js("window.office && office.live && office.live(false)")   // the page refits its whole pixels
            if !isMini { resize(to: fullSize()) }
        }
        DispatchQueue.main.async { attempt() }   // a move to another screen sends two notifications
    }
    /// Hidden, or covered completely: the page stops drawing (a floating panel's page can't tell).
    @objc func occlusionChanged() { setPageVisible(panel.isVisible && panel.occlusionState.contains(.visible)) }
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
                panel.setFrame(r, display: false)
                layoutStrip()
                return
            }
        }
        snap("bottomRight")
    }
    func snap(_ corner: String) {
        guard let screen = panel.screen ?? NSScreen.main else { return }
        if let to = glideTarget { stopGlide(); setFrame(to); if drag == nil { setLive(false) } }
        let v = screen.visibleFrame, f = panel.frame, m: CGFloat = 14
        let x = corner.hasSuffix("Left") ? v.minX + m : v.maxX - f.width - m
        let y = corner.hasPrefix("top") ? v.maxY - f.height - m : v.minY + m
        panel.setFrameOrigin(NSPoint(x: x, y: y))
        saveFrame()
    }
    @objc func moved() { if glider == nil && drag == nil { saveFrame() } }
    @objc func saveFrame() { defaults.set(NSStringFromRect(panel.frame), forKey: "frame") }
    @objc func screensChanged() {
        if !NSScreen.screens.contains(where: { $0.visibleFrame.intersects(panel.frame) }) { snap("bottomRight") }
        pixelsChanged()
    }
    func show(compose: Bool) {
        panel.orderFrontRegardless()
        defaults.set(false, forKey: "hidden")
        lastInside = Date()
        occlusionChanged()
        if compose { panel.makeKey(); js("office.compose()") }
    }
    func hide() {
        panel.orderOut(nil)
        defaults.set(true, forKey: "hidden")
        setPageVisible(false)
    }
    /// Show the office and run a page call (office.compose(), office.find(), ...), taking the keyboard.
    func show(then call: String) {
        show(compose: false)
        panel.makeKey()
        lastInside = Date()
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
        guard let p = panel, p.isVisible else { return }
        let now = Date()
        if NSMouseInRect(NSEvent.mouseLocation, p.frame.insetBy(dx: -4, dy: -4), false) { lastInside = now }
        let away = now.timeIntervalSince(lastInside)
        let full = !fade || !connected || now < wakeUntil || away < (dlgOpen ? 45 : 1.5)
        let want: CGFloat = full ? 1 : fadedAlpha
        if abs(p.alphaValue - want) < 0.01 || fading == want { return }
        fading = want
        NSAnimationContext.runAnimationGroup({ ctx in
            ctx.duration = want > p.alphaValue ? 0.12 : 0.5
            p.animator().alphaValue = want
        }, completionHandler: { [weak self] in self?.fading = nil })
    }
    var fading: CGFloat?

    // ---------------------------------------------------------------- menu bar and hotkey
    func updateStatusItem() {
        guard let b = statusItem.button else { return }
        b.image = NSImage(systemSymbolName: needs > 0 ? "phone.badge.waveform.fill" : "phone", accessibilityDescription: "Party Line")
        b.image?.isTemplate = true
        b.imagePosition = .imageLeft
        b.title = needs > 0 ? " \(needs)" : ""
        NSApp.dockTile.badgeLabel = needs > 0 ? "\(needs)" : nil   // the same count on the Dock icon
        b.toolTip = !connected ? "Party Line office: not connected"
            : needs > 0 ? "Party Line: \(needs) waiting on you" : "Party Line: \(working) working"
    }
    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let head = NSMenuItem(title: !connected ? "Not connected to Party Line"
                              : needs > 0 ? "\(needs) waiting on you, \(working) working" : "\(working) working", action: nil, keyEquivalent: "")
        head.isEnabled = false
        menu.addItem(head)
        if !needList.isEmpty {
            let w = NSMenuItem(title: "Waiting on you (click to open):", action: nil, keyEquivalent: "")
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
                menu.addItem(i)
            }
            menu.addItem(.separator())
        }
        let toggle = item(panel.isVisible ? "Hide the office" : "Show the office", #selector(toggleOffice), hotKeyOK ? "p" : "")
        if hotKeyOK { toggle.keyEquivalentModifierMask = [.control, .option] }
        menu.addItem(toggle)
        menu.addItem(item("Message a session…", #selector(composeFromMenu)))
        menu.addItem(item("Message every session…", #selector(everyoneFromMenu)))
        menu.addItem(item("Find in history…", #selector(findFromMenu)))
        menu.addItem(item("Today's digest", #selector(digestFromMenu)))
        menu.addItem(item("Open the chatroom in the browser", #selector(openRoom)))
        menu.addItem(.separator())
        let corners = NSMenuItem(title: "Move to corner", action: nil, keyEquivalent: "")
        let cm = NSMenu()
        for (t, k) in [("Top left", "topLeft"), ("Top right", "topRight"), ("Bottom left", "bottomLeft"), ("Bottom right", "bottomRight")] {
            let i = item(t, #selector(moveToCorner(_:))); i.representedObject = k; cm.addItem(i)
        }
        corners.submenu = cm
        menu.addItem(corners)
        let sizes = NSMenuItem(title: "Size", action: nil, keyEquivalent: "")
        let sm = NSMenu()
        // whole screen pixels per art pixel: 1×, 2×, 3×... here, 1×, 1.5×, 2×... on a Retina screen
        let b = backing, now = snapScale(scale)
        for k in stride(from: b * minScale, through: max(2 * b, maxScale() * b), by: 1) {
            let s = k / b
            let i = item("\(s == s.rounded() ? String(Int(s)) : String(format: "%g", Double(s)))× (\(Int((fixedW + artW * s).rounded())) wide)", #selector(setSize(_:)))
            i.tag = Int(k)
            i.state = abs(s - now) < 0.01 ? .on : .off
            sm.addItem(i)
        }
        sm.addItem(.separator())
        let hint = NSMenuItem(title: "Or drag any edge", action: nil, keyEquivalent: "")
        hint.isEnabled = false
        sm.addItem(hint)
        sizes.submenu = sm
        menu.addItem(sizes)
        let f = item("Fade when the mouse is away", #selector(toggleFade)); f.state = fade ? .on : .off; menu.addItem(f)
        let t = item("Keep above other windows", #selector(toggleOnTop)); t.state = onTop ? .on : .off; menu.addItem(t)
        let g = item("Ding when a session needs you", #selector(toggleDing)); g.state = ding ? .on : .off; menu.addItem(g)
        menu.addItem(.separator())
        menu.addItem(item("Play a demo", #selector(demo)))
        menu.addItem(item("Reload", #selector(reload)))
        menu.addItem(.separator())
        menu.addItem(item("About Party Line Office", #selector(showAbout)))
        menu.addItem(item("Quit Party Line Office", #selector(quit), "q"))
    }
    func item(_ title: String, _ action: Selector, _ key: String = "") -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
        i.target = self
        return i
    }
    @objc func toggleOffice() { panel.isVisible ? hide() : show(compose: false) }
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
    @objc func toggleOnTop() {
        onTop.toggle(); defaults.set(onTop, forKey: "onTop")
        panel.level = onTop ? .floating : .normal
        if panel.isVisible { panel.orderFrontRegardless() }
    }
    @objc func toggleDing() { ding.toggle(); defaults.set(ding, forKey: "ding"); if ding { NSSound(named: "Glass")?.play() } }
    @objc func openRoom() { NSWorkspace.shared.open(URL(string: "/", relativeTo: officeURL)!.absoluteURL) }
    @objc func moveToCorner(_ sender: NSMenuItem) { if let k = sender.representedObject as? String { show(compose: false); snap(k) } }
    @objc func setSize(_ sender: NSMenuItem) { setScale(CGFloat(sender.tag) / backing) }
    func setScale(_ s: CGFloat) {
        show(compose: false)
        scale = s
        defaults.set(Double(scale), forKey: "scale")
        if isMini { js("office.toggleMini()") } else { resize(to: fullSize()) }
    }
    @objc func demo() { show(compose: false); js("office.demo()") }
    /// Keeps the Show/Hide title in the app menu true to the window.
    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        if menuItem.action == #selector(toggleOffice), menuItem.menu !== statusItem?.menu, let p = panel {
            menuItem.title = (p.isVisible ? "Hide the office" : "Show the office") + (hotKeyOK ? " (Control-Option-P)" : "")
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
                .version: (info["CFBundleVersion"] as? String) ?? "",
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
    @objc func reload() { load() }
    @objc func quit() { NSApp.terminate(nil) }
    @objc func closeWindow() { hide() }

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
        if panel.isVisible && panel.isKeyWindow { hide() } else { show(compose: true) }
    }

    /// The menu bar it shows while it is the active app: Quit, and the Edit shortcuts the message box
    /// needs (copy, paste, select all, undo). Command-W hides the office.
    func buildMainMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(); main.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(item("About Party Line Office", #selector(showAbout)))
        appMenu.addItem(.separator())
        // the title follows the window (validateMenuItem); the hotkey is shown in it, not bound twice
        appMenu.addItem(item("Show the office", #selector(toggleOffice)))
        appMenu.addItem(item("Open the chatroom in the browser", #selector(openRoom)))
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
        let close = NSMenuItem(title: "Hide the office", action: #selector(closeWindow), keyEquivalent: "w")
        close.target = self
        edit.addItem(close)
        editItem.submenu = edit
        NSApp.mainMenu = main
    }
}

/// PARTY_LINE_OFFICE_SELFTEST=resize checks the sizing with no hand on the mouse. It drives drags the
/// way the mouse does (the resizer's begin, drag, end, with made-up distances 60 times a second), then
/// the Size menu and small mode. It logs every frame the window takes and every size the page reports
/// (and how long the page took), grabs the window between steps to see whether the page kept up,
/// saves pictures, checks where things ended, and quits. Adding "screens" (resize,screens) also takes
/// the window to a screen with other pixels (Retina or not) for a moment. The log and the pictures go
/// to PARTY_LINE_DATA (selftest.log, selftest-*.png).
final class SelfTest {
    unowned let app: AppDelegate
    let modes: Set<String>
    let t0 = CACurrentMediaTime()
    var out: FileHandle?
    var started = false, fails = 0, shots = 0
    var queue: [(@escaping () -> Void) -> Void] = []
    var frames: [(t: CFTimeInterval, r: NSRect)] = []
    var report: [String: Any] = [:]
    var lags: [Double] = [], reports = 0, framesSet = 0
    var capturing = false, restGap: Int?, behind = 0, captured = 0, seeThrough = 0, noCapture = false, behindBy: [Int] = []

    init(_ app: AppDelegate, modes: String) {
        self.app = app
        self.modes = Set(modes.split(separator: ",").map { String($0) })
        try? FileManager.default.createDirectory(atPath: dataDir, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: dataDir + "/selftest.log", contents: nil)
        out = FileHandle(forWritingAtPath: dataDir + "/selftest.log")
        say("self-test \(modes): page \(officeURL.absoluteString), data \(dataDir)")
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
        if verbose { say("   page: mini \(d["mini"] ?? "-") folded \(d["rolled"] ?? "-") at \(pageLine()), window \(SelfTest.fmt(app.panel.frame))") }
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
        guard let g = grabFn, let img = g(.null, 1 << 3, UInt32(app.panel.windowNumber), 1 | 1 << 4)?.takeRetainedValue() else { return nil }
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
    /// Waits until no drag or easing is going on, then a little for the page.
    func settled() {
        queue.append { [unowned self] done in
            func poll() {
                if self.app.glider == nil && self.app.drag == nil { DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: done) }
                else { DispatchQueue.main.asyncAfter(deadline: .now() + 0.03) { poll() } }
            }
            poll()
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
            let a = self.app, f = a.panel.frame, b = a.backing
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
            let a = self.app, start = a.panel.frame
            a.resizer.begin(e)
            self.capturing = true
            var i = 0, worst: CGFloat = 0, limited = 0
            let t = Timer(timeInterval: 1.0 / 60, repeats: true) { t in
                i += 1
                let p = CGFloat(i) / CGFloat(n)
                a.resizer.drag(dx: (dx * p).rounded(), dy: (dy * p).rounded())
                let f = a.panel.frame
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
            start = self.app.panel.frame
            anchorTop = e.contains(.bottom) || (!e.contains(.top) && start.midY > self.app.visible.midY)
        }
        dragTest(name, e, dx: dx, dy: dy)
        checkRest("after " + name)
        step { [unowned self] in
            let f = self.app.panel.frame
            let xOK = e.contains(.left) ? abs(f.maxX - start.maxX) < 0.5 : abs(f.minX - start.minX) < 0.5
            let yOK = anchorTop ? abs(f.maxY - start.maxY) < 0.5 : abs(f.minY - start.minY) < 0.5
            self.check(xOK && yOK, "edges the drag didn't move stayed put: \(SelfTest.fmt(start)) -> \(SelfTest.fmt(f)) (\(e.contains(.left) ? "right" : "left") and \(anchorTop ? "top" : "bottom") fixed)")
        }
    }
    func run() {
        let a = app
        a.fade = false              // a faded window would read as see-through (not saved)
        a.panel.alphaValue = 1
        a.panel.orderFrontRegardless()
        say("ready: window \(SelfTest.fmt(a.panel.frame)), backing \(a.backing)x, scale \(a.scale), fixed \(a.fixedW)x\(a.fixedH), \(pageLine())")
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
            step { [unowned self] in
                self.phase("hidden, then shown")
                // count the page's animation frames (the drawing loop asks for one each frame)
                a.js("window.__rafN=0;if(!window.__rafP){window.__rafP=1;const r=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=f=>{window.__rafN++;return r(f)}}")
            }
            wait(0.5)
            step { [unowned self] in self.rafCount("shown") ; a.hide() }
            wait(0.6)
            step { [unowned self] in self.rafCount("hidden"); a.show(compose: false) }
            wait(0.6)
            step { [unowned self] in self.rafCount("shown again") }
            wait(0.1)
            step { [unowned self] in self.phase("small mode off"); self.capturing = true; a.js("office.toggleMini()") }
            settled()
            step { [unowned self] in self.capturing = false; self.summary() }
            checkRest("small mode off")
            shot("end")
        }
        if modes.contains("screens"), let other = NSScreen.screens.first(where: { $0.backingScaleFactor != a.backing }) {
            var home = NSRect.zero
            step { [unowned self] in
                home = a.panel.frame
                self.phase("to a \(other.backingScaleFactor)x screen")
                a.panel.setFrameOrigin(NSPoint(x: other.visibleFrame.minX + 20, y: other.visibleFrame.maxY - a.panel.frame.height - 20))
            }
            wait(0.4); settled()
            checkRest("on the \(other.backingScaleFactor)x screen")
            step { [unowned self] in self.phase("Size 2.5x there"); a.setScale(2.5) }
            settled()
            checkRest("2.5x on the \(other.backingScaleFactor)x screen")
            dragAnchored("right edge out 50 there", [.right], dx: 50, dy: 0)
            shot("other-screen")
            step { [unowned self] in self.phase("back home"); a.panel.setFrameOrigin(home.origin) }
            wait(0.4); settled()
            checkRest("back on the \(a.backing)x screen")
            step { a.setScale(2) }
            settled()
        }
        next()
    }
    func rafCount(_ what: String) {
        app.web.evaluateJavaScript("window.__rafN") { [unowned self] r, _ in
            let n = (r as? Int) ?? -1
            self.say("   \(what): page asked for \(n) animation frames in the last ~0.6 s (page told visible: \(self.app.pageVisible))")
            if what == "hidden" { self.check(n <= 2, "the page's drawing loop stops while the window is hidden") }
            if what == "shown again" { self.check(n > 10, "the page's drawing loop runs again once shown") }
            self.app.js("window.__rafN=0")
        }
    }
    func finish() {
        say(fails == 0 ? "self-test passed" : "self-test: \(fails) checks failed")
        try? out?.synchronize()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { NSApp.terminate(nil) }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)   // in the Dock and the app switcher (Command-Tab)
app.run()
