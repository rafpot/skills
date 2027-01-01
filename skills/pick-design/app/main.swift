import AppKit
import Darwin
import Foundation
import SwiftUI

private let testMode = ProcessInfo.processInfo.environment["PICK_DESIGN_TEST_CONTROL_DIR"] != nil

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
    if let root = ProcessInfo.processInfo.environment["PICK_DESIGN_TEST_CONTROL_DIR"] {
        return URL(fileURLWithPath: root, isDirectory:true).appendingPathComponent("sessions")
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

    // Test views are rendered into memory. Even an implicit AppKit request
    // to show the window must never put it on a desktop or another display.
    override func order(_ place: NSWindow.OrderingMode, relativeTo otherWin: Int) {
        guard !testMode || place == .out else { return }
        super.order(place,relativeTo:otherWin)
    }

    private func commandKey(_ event:NSEvent) -> Bool {
        guard let studio = reviewController?.studio else { return false }
        let mods = event.modifierFlags
        guard (mods.contains(.command) || mods.contains(.control)) && !mods.contains(.option) else { return false }
        if [36,76].contains(event.keyCode) { return studio.key("send") }
        if event.keyCode == 53 { return studio.key("discard") }
        let k = event.charactersIgnoringModifiers?.lowercased()
        if k == "k" { return studio.key("commands") }
        if k == "x" && mods.contains(.shift) { return studio.key("request") }
        return false
    }
    override func sendEvent(_ event:NSEvent) {
        if event.type == .keyDown, let studio = reviewController?.studio {
            if commandKey(event) { return }
            let mods = event.modifierFlags
            let chars = event.charactersIgnoringModifiers?.lowercased() ?? ""
            let code = event.keyCode
            let key = [123:"left",124:"right",125:"down",126:"up",36:"enter",76:"enter",53:"esc",115:"home",119:"end"][Int(code)] ?? chars
            let editing = studio.hasDraft || !studio.p.modal.isEmpty
            let command = mods.contains(.command) || mods.contains(.control)
            if event.isARepeat && !editing && !command && !mods.contains(.option) && !studio.p.pin &&
               mods.contains(.shift) && ["a","l"].contains(key) { return }
            if !studio.p.modal.isEmpty && ["esc","up","down","enter"].contains(key),
               studio.key(key) { return }
            let standard = (key == " " || key == "enter") && firstResponder !== contentView && firstResponder !== self && !studio.p.pin
            if !command && !mods.contains(.option) && (!editing || key == "esc") && !standard,
               studio.key(key, shift:mods.contains(.shift)) { return }
        }
        super.sendEvent(event)
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if commandKey(event) { return true }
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
final class ReviewWindowController: NSWindowController, NSWindowDelegate {
    let session: ReviewSession
    var studio: Studio?
    var isSubmitting = false
    var didSubmit = false
    var onClose: ((ReviewWindowController) -> Void)?
    var onSubmitted: ((ReviewWindowController) -> Void)?
    private var task: Task<Void,Never>?

    init(session: ReviewSession, frame: NSRect) {
        self.session = session
        let win = ReviewWindow(contentRect: frame,styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        win.title = session.title.isEmpty ? "Pick Design" : session.title
        win.minSize = NSSize(width:720,height:520)
        if testMode {
            win.isRestorable = false
            win.ignoresMouseEvents = true
            win.animationBehavior = .none
        }
        win.isReleasedWhenClosed = false
        super.init(window:win)
        win.reviewController = self
        win.delegate = self
        reloadReview()
    }
    required init?(coder: NSCoder) { fatalError() }
    func reloadReview() {
        guard let url = session.validatedURL, !isSubmitting, !didSubmit else { return }
        task?.cancel()
        let previous = studio
        studio = nil
        window?.contentView = NSHostingView(rootView:ProgressView("Opening review…").frame(maxWidth:.infinity,maxHeight:.infinity))
        task = Task { [weak self] in
            await previous?.drain()
            previous?.close()
            do {
                let server = try LocalReview(url)
                let data = try await server.get("/api/state?native=1")
                guard let self, !Task.isCancelled else { server.finish(); return }
                let studio = try Studio(server,data:data)
                self.studio = studio
                self.updateVisibility()
                studio.submitting = { [weak self] active in self?.isSubmitting = active }
                studio.submitted = { [weak self] in
                    guard let self else { return }
                    self.didSubmit = true
                    self.onSubmitted?(self)
                    DispatchQueue.main.asyncAfter(deadline:.now()+0.9) { [weak self] in self?.window?.close() }
                }
                let host = NSHostingView(rootView:Workspace(model:studio))
                host.sizingOptions = []
                self.window?.contentView = host
                if testMode { host.layoutSubtreeIfNeeded() }
                self.focusReview()
            } catch {
                guard !Task.isCancelled else { return }
                self?.window?.contentView = NSHostingView(rootView:VStack(spacing:12) {
                    Text("Couldn't open this review").font(.headline)
                    Text(error.localizedDescription)
                    Button("Open in browser") { NSWorkspace.shared.open(url) }.keyboardShortcut(.defaultAction)
                }.frame(maxWidth:.infinity,maxHeight:.infinity))
            }
        }
    }
    func focusReview() { if let view = window?.contentView { window?.makeFirstResponder(view) } }
    func zoomIn() { studio?.pageZoom = min(maxPageZoom,(studio?.pageZoom ?? 1)+zoomStep) }
    func zoomOut() { studio?.pageZoom = max(minPageZoom,(studio?.pageZoom ?? 1)-zoomStep) }
    func resetZoom() { studio?.pageZoom = 1 }
    func saveWindowFrame() {
        guard let frame = window?.frame, !testMode else { return }
        UserDefaults.standard.set(NSStringFromRect(frame),forKey:lastFrameDefaultsKey)
    }
    func windowDidResize(_ notification:Notification) { saveWindowFrame() }
    func windowDidMove(_ notification:Notification) { saveWindowFrame() }
    func windowDidChangeOcclusionState(_ notification:Notification) { updateVisibility() }
    private func updateVisibility() {
        if !testMode, let window { studio?.assets.clock.setVisible(window.occlusionState.contains(.visible)) }
    }
    func windowShouldClose(_ sender:NSWindow) -> Bool {
        guard !isSubmitting else { return false }
        if let studio, studio.status == "Saving…" {
            Task { [weak self] in
                await studio.drain()
                if studio.status == "Saved" { self?.window?.performClose(nil) }
            }
            return false
        }
        return true
    }
    func windowWillClose(_ notification:Notification) {
        task?.cancel()
        saveWindowFrame()
        studio?.close()
        onClose?(self)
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
        if !testMode {
            NSApp.setActivationPolicy(.regular)
            setupMenuBar()
        }
        ensureSessionsDirectory()
        startWatchingSessions()
        syncSessions(reopenClosed: true, activateIfOpened: true)
        setupOptionalTestControl()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        guard !testMode else { return false }
        syncSessions(reopenClosed: true, activateIfOpened: true)
        if !windowsBySessionId.isEmpty {
            for ctrl in windowsBySessionId.values {
                ctrl.window?.makeKeyAndOrderFront(nil)
                ctrl.focusReview()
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

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        let pending = windowsBySessionId.values.compactMap(\.studio).filter { $0.sending || $0.status == "Saving…" }
        if pending.isEmpty { return .terminateNow }
        Task {
            for studio in pending { await studio.drain() }
            sender.reply(toApplicationShouldTerminate: pending.allSatisfy { $0.status == "Saved" })
        }
        return .terminateLater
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
                    // Allow a final response to arrive before closing the session.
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

        if openedAny && activateIfOpened && !testMode {
            NSApp.activate(ignoringOtherApps: true)
        }
    }

    private func updateDockBadge(liveCount: Int) {
        guard !testMode else { return }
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
        if testMode { return NSRect(x:0,y:0,width:1440,height:900) }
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
        guard !testMode else { return }
        ctrl.showWindow(nil)
        ctrl.window?.makeKeyAndOrderFront(nil)
        ctrl.focusReview()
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

        // Standard text editing shortcuts for the note editor and screen search.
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

            guard NSApp.activationPolicy() == .prohibited, !NSApp.isActive,
                  !NSApp.windows.contains(where: \.isVisible) else {
                writeReply(["ok":false,"error":"The test host must stay hidden and inactive."])
                continue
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
                        "pageZoom": Double(ctrl.studio?.pageZoom ?? 1),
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
                    writeReply(["ok": true, "pageZoom": Double(target.studio?.pageZoom ?? 1)])
                } else {
                    writeReply(["ok": false, "error": "no matching window"])
                }

            case "review":
                let id = obj["sessionId"] as? String
                guard let controller = id.flatMap({ windowsBySessionId[$0] }) ?? windowsBySessionId.values.first,
                      let studio = controller.studio else { writeReply(["ok":false,"error":"No review"]); continue }
                if let key = obj["key"] as? String, let win = controller.window {
                    let codes = ["left":123,"right":124,"down":125,"up":126,"enter":36,"esc":53,"home":115,"end":119]
                    var mods: NSEvent.ModifierFlags = []
                    if obj["shift"] as? Bool == true { mods.insert(.shift) }
                    if obj["cmd"] as? Bool == true { mods.insert(.command) }
                    let chars = key == "enter" ? "\r" : key
                    if let event = NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:mods,timestamp:ProcessInfo.processInfo.systemUptime,
                        windowNumber:win.windowNumber,context:nil,characters:chars,charactersIgnoringModifiers:chars,
                        isARepeat:false,keyCode:UInt16(codes[key] ?? 0)) {
                        if !mods.contains(.command) || !win.performKeyEquivalent(with:event) { win.sendEvent(event) }
                    }
                }
                if let query = obj["query"] as? String { studio.query = query }
                if let event = obj["event"], let bytes = try? JSONSerialization.data(withJSONObject:event),
                   let command = try? JSONDecoder().decode(Command.self,from:bytes) { studio.run(command) }
                if let index = obj["seek"] as? Int { studio.assets.clock.seek(index) }
                if let visible = obj["windowVisible"] as? Bool { studio.assets.clock.setVisible(visible) }
                controller.window?.contentView?.layoutSubtreeIfNeeded()
                var reply: [String:Any] = [
                    "ok":true, "row":studio.p.row, "option":studio.p.option, "summary":studio.p.summary,
                    "count":studio.assets.clock.starts.count, "index":studio.assets.clock.index,
                    "frames":studio.assets.clock.images.count, "loaded":studio.a.seen, "status":studio.status,
                    "version":studio.p.version,"visible":studio.route.count,"pin":studio.p.pin,
                    "draft":studio.hasDraft,"notes":studio.p.notes,"canSubmit":studio.state.sendable,
                    "playing":studio.assets.clock.playing,"mode":studio.layoutMode,
                    "autoplay":studio.state.layout.shouldAutoplay,"looping":studio.state.layout.looping,
                    "elapsed":studio.assets.clock.elapsed,
                    "modal":studio.p.modal,"outcome":studio.review.outcome,
                    "ack":studio.review.acknowledgeUnseen,"ready":studio.assets.clock.images[studio.choice.imageUrl] != nil,
                    "error":studio.failure ?? studio.assets.failure ?? studio.assets.clock.failure ?? ""
                ]
                func hasPreview(_ index: Int) -> Bool {
                    guard studio.state.rows.indices.contains(index) else { return false }
                    let option = studio.state.rows[index].selected ?? 0
                    let key = studio.deck.questions[index].options[option].imageUrl
                    return studio.assets.cachedThumbnail(key) != nil
                }
                reply["thumbnailReady"] = hasPreview(studio.p.row)
                if let indices = obj["cachedRows"] as? [Int] { reply["cachedRows"] = indices.filter(hasPreview) }
                if let path = obj["snapshot"] as? String, let view = controller.window?.contentView,
                   let rep = view.bitmapImageRepForCachingDisplay(in:view.bounds) {
                    view.cacheDisplay(in:view.bounds,to:rep)
                    if let png = rep.representation(using:.png,properties:[:]) {
                        try? png.write(to:URL(fileURLWithPath:path),options:.atomic)
                        reply["snapshot"] = true
                    }
                }
                writeReply(reply)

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
    if testMode && app.activationPolicy() != .prohibited {
        guard app.setActivationPolicy(.prohibited) else { exit(1) }
    }
    let delegate = AppDelegate()
    app.delegate = delegate
    app.run()
}
