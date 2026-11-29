import AppKit
import Darwin
import Foundation
import WebKit

struct ReviewSession: Codable, Equatable {
    let id: String
    let pid: Int32
    let port: Int
    let url: String
    let title: String
    let deckPath: String?
    let startedAt: String?

    var validatedURL: URL? {
        guard let parsed = URL(string: url),
              let comps = URLComponents(url: parsed, resolvingAgainstBaseURL: false),
              comps.scheme == "http",
              comps.host == "127.0.0.1",
              let parsedPort = comps.port,
              parsedPort == port,
              parsedPort > 0,
              parsedPort <= 65535,
              let token = comps.queryItems?.first(where: { $0.name == "token" })?.value,
              !token.isEmpty
        else {
            return nil
        }
        return parsed
    }
}

private let lastFrameDefaultsKey = "PickDesign.LastWindowFrame"
private let minPageZoom: CGFloat = 0.5
private let maxPageZoom: CGFloat = 2.5
private let zoomStep: CGFloat = 0.1

func sessionsDirectoryURL() -> URL {
    if let override = ProcessInfo.processInfo.environment["PICK_DESIGN_SESSIONS_DIR"], !override.isEmpty {
        return URL(fileURLWithPath: override, isDirectory: true)
    }
    return FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library", isDirectory: true)
        .appendingPathComponent("Application Support", isDirectory: true)
        .appendingPathComponent("PickDesign", isDirectory: true)
        .appendingPathComponent("sessions", isDirectory: true)
}

func isProcessAlive(_ pid: Int32) -> Bool {
    guard pid > 1 else { return false }
    if kill(pid, 0) == 0 {
        return true
    }
    return errno == EPERM
}

func isLocalSessionURL(_ url: URL, port: Int) -> Bool {
    guard let comps = URLComponents(url: url, resolvingAgainstBaseURL: false),
          comps.scheme == "http",
          comps.host == "127.0.0.1",
          comps.port == port
    else {
        return false
    }
    return true
}

@MainActor
final class ReviewWindow: NSWindow {
    weak var reviewController: ReviewWindowController?

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let mods = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        let cmdOnly = mods == .command || mods == [.command, .shift]
        if cmdOnly, let chars = event.charactersIgnoringModifiers {
            if chars == "+" || chars == "=" {
                reviewController?.zoomIn()
                return true
            }
            if chars == "-" || chars == "_" {
                reviewController?.zoomOut()
                return true
            }
            if chars == "0" && mods == .command {
                reviewController?.resetZoom()
                return true
            }
        }
        return super.performKeyEquivalent(with: event)
    }
}

@MainActor
final class ReviewWindowController: NSWindowController, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let session: ReviewSession
    let webView: WKWebView
    var isSubmitting = false
    var didSubmit = false
    var onClose: ((ReviewWindowController) -> Void)?
    var onSubmitted: ((ReviewWindowController) -> Void)?

    private var autoCloseWorkItem: DispatchWorkItem?
    private let scriptHandlerName = "pickDesign"

    init(session: ReviewSession, frame: NSRect) {
        self.session = session

        let contentController = WKUserContentController()
        let config = WKWebViewConfiguration()
        config.userContentController = contentController
        config.websiteDataStore = .nonPersistent()

        let wv = WKWebView(frame: NSRect(origin: .zero, size: frame.size), configuration: config)
        wv.autoresizingMask = [.width, .height]
        self.webView = wv

        let win = ReviewWindow(
            contentRect: frame,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        win.title = session.title.isEmpty ? "Pick Design" : session.title
        win.minSize = NSSize(width: 720, height: 520)
        win.backgroundColor = NSColor.windowBackgroundColor
        win.isReleasedWhenClosed = false
        win.contentView = wv

        super.init(window: win)

        win.reviewController = self
        win.delegate = self
        wv.navigationDelegate = self
        wv.uiDelegate = self
        contentController.add(self, name: scriptHandlerName)

        if let url = session.validatedURL {
            wv.load(URLRequest(url: url))
        }
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func focusWebView() {
        window?.makeFirstResponder(webView)
    }

    func zoomIn() {
        webView.pageZoom = min(maxPageZoom, (webView.pageZoom + zoomStep).rounded(toPlaces: 2))
    }

    func zoomOut() {
        webView.pageZoom = max(minPageZoom, (webView.pageZoom - zoomStep).rounded(toPlaces: 2))
    }

    func resetZoom() {
        webView.pageZoom = 1.0
    }

    func reloadReview() {
        if let url = session.validatedURL {
            webView.load(URLRequest(url: url))
        }
    }

    func saveWindowFrame() {
        guard let frame = window?.frame else { return }
        UserDefaults.standard.set(NSStringFromRect(frame), forKey: lastFrameDefaultsKey)
    }

    func scheduleCloseAfterSubmit(delay: TimeInterval = 0.9) {
        didSubmit = true
        autoCloseWorkItem?.cancel()
        let item = DispatchWorkItem { [weak self] in
            self?.window?.close()
        }
        autoCloseWorkItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: item)
    }

    func cleanup() {
        autoCloseWorkItem?.cancel()
        autoCloseWorkItem = nil
        webView.configuration.userContentController.removeScriptMessageHandler(forName: scriptHandlerName)
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
    }

    // MARK: - NSWindowDelegate

    func windowDidResize(_ notification: Notification) {
        saveWindowFrame()
    }

    func windowDidMove(_ notification: Notification) {
        saveWindowFrame()
    }

    func windowWillClose(_ notification: Notification) {
        saveWindowFrame()
        cleanup()
        onClose?(self)
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        focusWebView()
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if isLocalSessionURL(url, port: session.port) {
            decisionHandler(.allow)
            return
        }
        if url.scheme == "http" || url.scheme == "https" {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    // MARK: - WKUIDelegate (handles target="_blank" external links like "Open in Paper")

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url,
           (url.scheme == "http" || url.scheme == "https"),
           !isLocalSessionURL(url, port: session.port)
        {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    // MARK: - WKScriptMessageHandler

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == scriptHandlerName,
              let body = message.body as? [String: Any],
              let type = body["type"] as? String
        else {
            return
        }
        if type == "submitting" {
            isSubmitting = true
        } else if type == "submit_failed" {
            isSubmitting = false
        } else if type == "submitted" {
            isSubmitting = false
            didSubmit = true
            onSubmitted?(self)
            scheduleCloseAfterSubmit(delay: 0.9)
        }
    }
}

private extension CGFloat {
    func rounded(toPlaces places: Int) -> CGFloat {
        let factor = pow(10.0, CGFloat(places))
        return (self * factor).rounded() / factor
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private let sessionsDir = sessionsDirectoryURL()
    private var windowsBySessionId: [String: ReviewWindowController] = [:]
    private var knownSessionIds: Set<String> = []
    private var submittedSessionIds: Set<String> = []
    private var dirWatcher: DispatchSourceFileSystemObject?
    private var dirFD: Int32 = -1
    private var pollTimer: Timer?
    private var testControlTimer: Timer?
    private var testControlDir: URL?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        setupMenuBar()
        ensureSessionsDirectory()
        startWatchingSessions()
        syncSessions(reopenClosed: true, activateIfOpened: true)
        setupOptionalTestControl()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        syncSessions(reopenClosed: true, activateIfOpened: true)
        if !windowsBySessionId.isEmpty {
            for ctrl in windowsBySessionId.values {
                ctrl.window?.makeKeyAndOrderFront(nil)
                ctrl.focusWebView()
            }
            NSApp.activate(ignoringOtherApps: true)
        }
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        // Keep running when the user closes a window without submitting, so the Dock icon
        // and badge remain available to bring back any still-running reviews.
        return false
    }

    func applicationWillTerminate(_ notification: Notification) {
        pollTimer?.invalidate()
        testControlTimer?.invalidate()
        dirWatcher?.cancel()
        dirWatcher = nil
        if dirFD >= 0 {
            close(dirFD)
            dirFD = -1
        }
    }

    // MARK: - Sessions

    private func ensureSessionsDirectory() {
        try? FileManager.default.createDirectory(
            at: sessionsDir,
            withIntermediateDirectories: true,
            attributes: [.posixPermissions: 0o700]
        )
    }

    private func startWatchingSessions() {
        dirFD = open(sessionsDir.path, O_EVTONLY)
        if dirFD >= 0 {
            let source = DispatchSource.makeFileSystemObjectSource(
                fileDescriptor: dirFD,
                eventMask: [.write, .rename, .delete, .attrib],
                queue: DispatchQueue.main
            )
            source.setEventHandler { [weak self] in
                self?.syncSessions(reopenClosed: false, activateIfOpened: true)
            }
            source.resume()
            dirWatcher = source
        }

        pollTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.syncSessions(reopenClosed: false, activateIfOpened: true)
            }
        }
    }

    private func readLiveSessions() -> [ReviewSession] {
        guard let entries = try? FileManager.default.contentsOfDirectory(
            at: sessionsDir,
            includingPropertiesForKeys: nil,
            options: [.skipsHiddenFiles]
        ) else {
            return []
        }

        let decoder = JSONDecoder()
        var live: [ReviewSession] = []

        for file in entries where file.pathExtension == "json" {
            guard let data = try? Data(contentsOf: file),
                  let session = try? decoder.decode(ReviewSession.self, from: data)
            else {
                continue
            }
            guard isProcessAlive(session.pid), session.validatedURL != nil else {
                // Prune stale or invalid session file
                try? FileManager.default.removeItem(at: file)
                continue
            }
            live.append(session)
        }

        live.sort { ($0.startedAt ?? $0.id) < ($1.startedAt ?? $1.id) }
        return live
    }

    func syncSessions(reopenClosed: Bool, activateIfOpened: Bool) {
        let liveSessions = readLiveSessions()
        let liveById = Dictionary(uniqueKeysWithValues: liveSessions.map { ($0.id, $0) })

        var openedAny = false

        for session in liveSessions {
            let isNew = !knownSessionIds.contains(session.id)
            if isNew || (reopenClosed && windowsBySessionId[session.id] == nil) {
                knownSessionIds.insert(session.id)
                if windowsBySessionId[session.id] == nil {
                    openWindow(for: session)
                    openedAny = true
                }
            }
        }

        // Clean up any sessions whose review.mjs process exited
        for knownId in Array(knownSessionIds) where liveById[knownId] == nil {
            knownSessionIds.remove(knownId)
            if let ctrl = windowsBySessionId[knownId] {
                if !ctrl.isSubmitting && !ctrl.didSubmit && !submittedSessionIds.contains(knownId) {
                    // Brief grace window in case a submit message from WKWebView is in flight
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self, weak ctrl] in
                        guard let self, let ctrl else { return }
                        if !ctrl.isSubmitting && !ctrl.didSubmit && !self.submittedSessionIds.contains(knownId) {
                            ctrl.window?.close()
                        }
                    }
                }
            }
        }

        updateDockBadge(liveCount: liveSessions.count)

        if openedAny && activateIfOpened {
            NSApp.activate(ignoringOtherApps: true)
        }
    }

    private func updateDockBadge(liveCount: Int) {
        NSApp.dockTile.badgeLabel = liveCount > 0 ? "\(liveCount)" : nil
        NSApp.dockTile.display()
    }

    private func defaultWindowFrame() -> NSRect {
        let screen = NSScreen.main ?? NSScreen.screens.first
        let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        // Fill most of a laptop screen, while staying comfortable on ultrawide / 6K displays
        let targetW = min(visible.width - 80.0, 1600.0)
        let targetH = min(visible.height - 64.0, 1020.0)
        let width = max(820.0, targetW.rounded())
        let height = max(580.0, targetH.rounded())
        let originX = (visible.midX - width / 2.0).rounded()
        let originY = (visible.midY - height / 2.0).rounded()
        return NSRect(x: originX, y: originY, width: width, height: height)
    }

    private func frameForNewWindow() -> NSRect {
        var frame: NSRect
        if let savedStr = UserDefaults.standard.string(forKey: lastFrameDefaultsKey) {
            let saved = NSRectFromString(savedStr)
            let onScreen = NSScreen.screens.contains { $0.visibleFrame.intersects(saved) }
            if saved.width >= 720 && saved.height >= 520 && onScreen {
                frame = saved
            } else {
                frame = defaultWindowFrame()
            }
        } else {
            frame = defaultWindowFrame()
        }

        // Cascade slightly when other review windows are already open
        let openCount = windowsBySessionId.count
        if openCount > 0 {
            let offset = CGFloat(openCount) * 28.0
            let screen = NSScreen.screens.first { $0.visibleFrame.intersects(frame) } ?? NSScreen.main
            if let vis = screen?.visibleFrame {
                var cascaded = frame
                cascaded.origin.x = min(frame.origin.x + offset, vis.maxX - frame.width)
                cascaded.origin.y = max(frame.origin.y - offset, vis.minY)
                frame = cascaded
            }
        }
        return frame
    }

    private func openWindow(for session: ReviewSession) {
        let frame = frameForNewWindow()
        let ctrl = ReviewWindowController(session: session, frame: frame)
        ctrl.onSubmitted = { [weak self] controller in
            self?.submittedSessionIds.insert(controller.session.id)
        }
        ctrl.onClose = { [weak self] controller in
            guard let self else { return }
            self.windowsBySessionId.removeValue(forKey: controller.session.id)
            let liveCount = self.readLiveSessions().count
            self.updateDockBadge(liveCount: liveCount)
            let wasSubmitted = controller.didSubmit || self.submittedSessionIds.remove(controller.session.id) != nil
            if wasSubmitted && self.windowsBySessionId.isEmpty {
                NSApp.terminate(nil)
            }
        }
        windowsBySessionId[session.id] = ctrl
        ctrl.showWindow(nil)
        ctrl.window?.makeKeyAndOrderFront(nil)
        ctrl.focusWebView()
    }

    // MARK: - Menu Bar

    private func setupMenuBar() {
        let mainMenu = NSMenu()

        // App menu
        let appItem = NSMenuItem()
        let appMenu = NSMenu(title: "Pick Design")
        appMenu.addItem(withTitle: "About Pick Design", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide Pick Design", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Pick Design", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        mainMenu.addItem(appItem)

        // File menu
        let fileItem = NSMenuItem()
        let fileMenu = NSMenu(title: "File")
        let reopenItem = fileMenu.addItem(withTitle: "Reopen Waiting Reviews", action: #selector(reopenWaitingReviews(_:)), keyEquivalent: "o")
        reopenItem.target = self
        let reloadItem = fileMenu.addItem(withTitle: "Reload", action: #selector(reloadActiveReview(_:)), keyEquivalent: "r")
        reloadItem.target = self
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        fileItem.submenu = fileMenu
        mainMenu.addItem(fileItem)

        // Edit menu (enables ⌘C, ⌘V, ⌘X, ⌘A, ⌘Z in WKWebView inputs/textareas)
        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        mainMenu.addItem(editItem)

        // View menu
        let viewItem = NSMenuItem()
        let viewMenu = NSMenu(title: "View")
        let zoomInItem = viewMenu.addItem(withTitle: "Zoom In", action: #selector(zoomInActive(_:)), keyEquivalent: "=")
        zoomInItem.target = self
        let zoomOutItem = viewMenu.addItem(withTitle: "Zoom Out", action: #selector(zoomOutActive(_:)), keyEquivalent: "-")
        zoomOutItem.target = self
        let actualSizeItem = viewMenu.addItem(withTitle: "Actual Size", action: #selector(resetZoomActive(_:)), keyEquivalent: "0")
        actualSizeItem.target = self
        viewMenu.addItem(.separator())
        let fsItem = viewMenu.addItem(withTitle: "Toggle Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fsItem.keyEquivalentModifierMask = [.command, .control]
        viewItem.submenu = viewMenu
        mainMenu.addItem(viewItem)

        // Window menu
        let windowItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windowMenu.addItem(.separator())
        windowMenu.addItem(withTitle: "Bring All to Front", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
        windowItem.submenu = windowMenu
        mainMenu.addItem(windowItem)

        NSApp.mainMenu = mainMenu
        NSApp.windowsMenu = windowMenu
    }

    private var activeReviewController: ReviewWindowController? {
        if let key = NSApp.keyWindow as? ReviewWindow, let ctrl = key.reviewController {
            return ctrl
        }
        return windowsBySessionId.values.first
    }

    @objc private func reopenWaitingReviews(_ sender: Any?) {
        syncSessions(reopenClosed: true, activateIfOpened: true)
    }

    @objc private func reloadActiveReview(_ sender: Any?) {
        activeReviewController?.reloadReview()
    }

    @objc private func zoomInActive(_ sender: Any?) {
        activeReviewController?.zoomIn()
    }

    @objc private func zoomOutActive(_ sender: Any?) {
        activeReviewController?.zoomOut()
    }

    @objc private func resetZoomActive(_ sender: Any?) {
        activeReviewController?.resetZoom()
    }

    // MARK: - Opt-in Test Control (inactive unless PICK_DESIGN_TEST_CONTROL_DIR is set)

    private func setupOptionalTestControl() {
        guard let dir = ProcessInfo.processInfo.environment["PICK_DESIGN_TEST_CONTROL_DIR"], !dir.isEmpty else {
            return
        }
        let url = URL(fileURLWithPath: dir, isDirectory: true)
        testControlDir = url
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        testControlTimer = Timer.scheduledTimer(withTimeInterval: 0.08, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.processTestCommands()
            }
        }
    }

    private func processTestCommands() {
        guard let dir = testControlDir,
              let files = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
        else { return }

        for file in files.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
            guard file.lastPathComponent.hasPrefix("cmd-"), file.pathExtension == "json" else { continue }
            guard let data = try? Data(contentsOf: file),
                  let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let action = obj["action"] as? String
            else {
                try? FileManager.default.removeItem(at: file)
                continue
            }
            try? FileManager.default.removeItem(at: file)

            let replyName = file.lastPathComponent.replacingOccurrences(of: "cmd-", with: "res-")
            let replyURL = dir.appendingPathComponent(replyName)

            func writeReply(_ payload: [String: Any]) {
                if let out = try? JSONSerialization.data(withJSONObject: payload, options: []) {
                    try? out.write(to: replyURL, options: .atomic)
                }
            }

            switch action {
            case "state":
                let wins: [[String: Any]] = windowsBySessionId.values.map { ctrl in
                    let frame = ctrl.window?.frame ?? .zero
                    return [
                        "sessionId": ctrl.session.id,
                        "title": ctrl.window?.title ?? "",
                        "windowNumber": ctrl.window?.windowNumber ?? 0,
                        "isVisible": ctrl.window?.isVisible ?? false,
                        "pageZoom": Double(ctrl.webView.pageZoom),
                        "frame": [Double(frame.origin.x), Double(frame.origin.y), Double(frame.width), Double(frame.height)],
                    ]
                }
                writeReply([
                    "ok": true,
                    "windows": wins,
                    "badge": NSApp.dockTile.badgeLabel as Any,
                    "knownSessions": Array(knownSessionIds),
                ])

            case "sync":
                let reopen = (obj["reopen"] as? Bool) ?? false
                syncSessions(reopenClosed: reopen, activateIfOpened: false)
                writeReply(["ok": true, "windowCount": windowsBySessionId.count])

            case "reopen":
                _ = applicationShouldHandleReopen(NSApp, hasVisibleWindows: !windowsBySessionId.isEmpty)
                writeReply(["ok": true, "windowCount": windowsBySessionId.count])

            case "close_window":
                let sessionId = obj["sessionId"] as? String
                let target = sessionId.flatMap { windowsBySessionId[$0] } ?? windowsBySessionId.values.first
                if let target {
                    target.window?.performClose(nil)
                    writeReply(["ok": true, "closed": target.session.id])
                } else {
                    writeReply(["ok": false, "error": "no matching window"])
                }

            case "zoom":
                let op = obj["op"] as? String ?? "reset"
                let sessionId = obj["sessionId"] as? String
                let target = sessionId.flatMap { windowsBySessionId[$0] } ?? windowsBySessionId.values.first
                if let target {
                    if op == "in" { target.zoomIn() }
                    else if op == "out" { target.zoomOut() }
                    else { target.resetZoom() }
                    writeReply(["ok": true, "pageZoom": Double(target.webView.pageZoom)])
                } else {
                    writeReply(["ok": false, "error": "no matching window"])
                }

            case "eval_js":
                let script = obj["script"] as? String ?? ""
                let sessionId = obj["sessionId"] as? String
                let target = sessionId.flatMap { windowsBySessionId[$0] } ?? windowsBySessionId.values.first
                guard let target else {
                    writeReply(["ok": false, "error": "no matching window"])
                    continue
                }
                target.webView.evaluateJavaScript(script) { value, error in
                    if let error {
                        writeReply(["ok": false, "error": error.localizedDescription])
                    } else {
                        writeReply(["ok": true, "value": value ?? NSNull()])
                    }
                }

            case "snapshot":
                let outPath = obj["path"] as? String ?? ""
                let sessionId = obj["sessionId"] as? String
                let target = sessionId.flatMap { windowsBySessionId[$0] } ?? windowsBySessionId.values.first
                guard let target, !outPath.isEmpty else {
                    writeReply(["ok": false, "error": "missing window or path"])
                    continue
                }
                target.webView.takeSnapshot(with: nil) { image, error in
                    if let error {
                        writeReply(["ok": false, "error": error.localizedDescription])
                        return
                    }
                    guard let image,
                          let tiff = image.tiffRepresentation,
                          let rep = NSBitmapImageRep(data: tiff),
                          let png = rep.representation(using: .png, properties: [:])
                    else {
                        writeReply(["ok": false, "error": "could not encode png"])
                        return
                    }
                    do {
                        try png.write(to: URL(fileURLWithPath: outPath), options: .atomic)
                        writeReply(["ok": true, "path": outPath])
                    } catch {
                        writeReply(["ok": false, "error": error.localizedDescription])
                    }
                }

            case "quit":
                writeReply(["ok": true])
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
                    NSApp.terminate(nil)
                }

            default:
                writeReply(["ok": false, "error": "unknown action: \(action)"])
            }
        }
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = AppDelegate()
    app.delegate = delegate
    app.run()
}
