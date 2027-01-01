import AppKit
import SwiftUI

struct Pane: Identifiable {
    let option: Int
    let original: Bool
    let design: Design
    var id: String { design.imageUrl }
}
struct Camera {
    var scale = 0.0 // 0 fit, -1 fit width
    var x = 0.5, y = 0.0
}

@MainActor
final class Studio: ObservableObject {
    let engine: Engine
    let assets: Assets
    @Published var state: SceneState
    @Published var status = "Saved"
    @Published var failure: String?
    @Published var sending = false
    @Published var sent = false
    @Published var pageZoom = 1.0
    @Published var cameras = [String:Camera]()
    @Published var active = ""
    @Published var query = "" { didSet { cursor = 0 } }
    @Published var cursor = 0
    var dimensions = [String:(CGSize,CGSize)]()
    var layoutMode = "focus"
    var submitting: ((Bool) -> Void)?
    var submitted: (() -> Void)?
    private var saves: Task<Void,Never>?
    private var serial = 0
    private var cancelled = false
    var p: Panel { state.panel }
    var deck: Deck { engine.deck }
    var q: Question { deck.questions[p.row] }
    var choice: Alternative { q.options[p.option] }
    var a: Decision { state.sheet.answers[p.row] }
    var review: Meta { state.sheet.review }
    var route: [Row] { state.rows.filter(\.visible) }
    var number: Int { (route.firstIndex { $0.index == p.row } ?? 0) + 1 }
    var row: Row { state.rows[p.row] }
    var hasHistory: Bool { !q.previousFeedback.isEmpty || !(q.history ?? []).isEmpty || !(deck.flowHistory ?? []).isEmpty }
    var multi: Bool { q.options.count > 1 }
    var hasDraft: Bool { review.draft != nil }
    var protected: Bool { hasDraft || sending || sent }
    var sourceKey: String { active.isEmpty ? choice.imageUrl : active }
    func cameraKey(_ key: String) -> String { state.layout.sync ? "*" : key }
    func camera(_ key: String) -> Camera { cameras[cameraKey(key)] ?? Camera() }

    init(_ server: LocalReview, data: Data) throws {
        engine = try Engine(data)
        let initial = try engine.update()
        state = initial
        assets = Assets(server, preferences:initial.layout)
    }
    func run(_ event: Command) {
        if sending || sent || cancelled { return }
        do {
            let old = p
            let next = try engine.update(event)
            if old.modal != next.panel.modal { query = "" }
            if old.row != next.panel.row { cameras = [:]; active = ""; dimensions = [:] }
            if old.option != next.panel.option || old.version != next.panel.version || (!old.pin && next.panel.pin) {
                active = next.panel.version == "before" ? deck.questions[next.panel.row].options[next.panel.option].previous?.imageUrl ?? "" :
                    deck.questions[next.panel.row].options[next.panel.option].imageUrl
            }
            if state.layout.sync != next.layout.sync {
                let oldCamera = camera(sourceKey)
                cameras = ["*":oldCamera]
                for key in dimensions.keys { cameras[key] = oldCamera }
            }
            state = next
            if p.pin && (!old.pin || event.name == "cursor") {
                reveal(p.px,p.py,key:sourceKey)
            }
            if event.name == "locate", a.feedback.indices.contains(event.index) {
                let note = a.feedback[event.index]
                if let x = note.x, let y = note.y { reveal(x,y,key:choice.imageUrl) }
            }
            if let i = p.prior, let note = q.history?[i], let x = note.x, let y = note.y {
                reveal(x,y,key:sourceKey)
            }
            if p.pin || hasDraft || p.summary || !p.marker.isEmpty || p.modal == "help" { assets.clock.pause() }
            if p.preferences {
                assets.clock.preferences = state.layout
                enqueue("/api/layout", try JSONEncoder().encode(state.layout))
            }
            if p.save { enqueue("/api/progress", engine.payload, typing: event.name == "text") }
            if p.send {
                sending = true
                submitting?(true)
                enqueue("/api/submit", engine.payload, final: true)
            }
        } catch { failure = error.localizedDescription }
    }
    func act(_ name: String, _ index: Int = 0, _ value: String = "") {
        guard index >= 0 else { return }
        run(Command(name: name, value: value, index: index))
    }
    private func enqueue(_ path: String, _ body: Data, typing: Bool = false, final: Bool = false) {
        serial += 1
        let id = serial, prior = saves
        status = final ? "Sending…" : "Saving…"
        saves = Task { [self] in
            await prior?.value
            if typing {
                if id != serial { return }
                try? await Task.sleep(for: .milliseconds(180))
                if id != serial { return }
            }
            do {
                _ = try await assets.server.get(path,body: body)
                if id == serial { status = "Saved"; failure = nil }
                if final { sent = true; submitting?(false); submitted?() }
            } catch {
                if final { sending = false; submitting?(false) }
                failure = error.localizedDescription
                status = "Retry save"
            }
        }
    }
    func drain() async { await saves?.value }
    func close() {
        cancelled = true
        assets.stop()
        let pending = saves, server = assets.server
        Task { await pending?.value; server.finish() }
    }

    func mode(_ size: CGSize) -> String {
        if !multi || p.version != "current" { return "focus" }
        let override = p.layout.isEmpty ? state.layout.layout : p.layout
        if override != "auto" { return override }
        let portrait = q.options.allSatisfy { ($0.width ?? 1) < ($0.height ?? 1)*0.85 }
        let columns = Int(pd_columns(UInt64(q.options.count),portrait,size.width,size.height))
        return columns == 1 ? "focus" : columns == q.options.count ? "split" : "grid"
    }
    func panes(_ mode: String) -> [Pane] {
        let current = Pane(option: p.option, original: false, design: choice.design)
        if p.version != "current", let before = choice.previous {
            let old = Pane(option: p.option, original: true, design: before)
            return p.version == "both" ? [old,current] : [old]
        }
        if mode == "focus" { return [current] }
        return q.options.enumerated().map { Pane(option:$0.offset,original:false,design:$0.element.design) }
    }
    func changePane(back: Bool) {
        let items = panes(layoutMode)
        guard items.count > 1 else { return }
        let index = items.firstIndex { $0.id == sourceKey } ?? 0
        let next = items[(index+(back ? -1 : 1)+items.count)%items.count]
        if p.option != next.option { act("activate",next.option) }
        active = next.id
    }
    func zoom(_ value: Double) {
        cameras[cameraKey(sourceKey)] = Camera(scale:value)
    }
    func magnify(_ factor: Double, key: String? = nil) {
        let id = key ?? sourceKey
        var cam = camera(id)
        if let (design,port) = dimensions[id] {
            cam.scale = pd_scale(cam.scale,design.width,design.height,port.width,port.height)
        }
        cam.scale = max(0.05,min(8,(cam.scale > 0 ? cam.scale : 1)*factor))
        cameras[cameraKey(id)] = cam
    }
    func pan(_ key: String, _ dx: Double, _ dy: Double) {
        guard let (design,port) = dimensions[key] else { return }
        var cam = camera(key)
        let scale = pd_scale(cam.scale, design.width, design.height, port.width, port.height)
        if design.width*scale > port.width { cam.x = min(1,max(0,cam.x + dx/(design.width*scale-port.width))) }
        if design.height*scale > port.height { cam.y = min(1,max(0,cam.y + dy/(design.height*scale-port.height))) }
        cameras[cameraKey(key)] = cam
    }
    func reveal(_ x: Double, _ y: Double, key: String) {
        var cam = camera(key)
        if let (design,port) = dimensions[key] {
            let scale = pd_scale(cam.scale,design.width,design.height,port.width,port.height)
            let px = x*design.width*scale - cam.x*(design.width*scale-port.width)
            let py = y*design.height*scale - cam.y*(design.height*scale-port.height)
            if px > 16 && px < port.width-16 && py > 16 && py < port.height-16 { return }
        }
        cam.x = x
        cam.y = y
        cameras[cameraKey(key)] = cam
    }
    func key(_ key: String, shift: Bool = false) -> Bool {
        if sending || sent { return false }
        if key == "commands" {
            if p.modal == "actions" { act("escape") }
            else { act("modal",0,"actions") }
            return true
        }
        if !p.modal.isEmpty {
            if key == "esc" { act("escape"); return true }
            if p.modal != "help" {
                if key == "up" || key == "down" { moveCursor(key == "up" ? -1 : 1); return true }
                if key == "enter" { confirmAction(); return true }
            }
            return false
        }
        if let note = review.draft {
            if key == "discard" { act("discard"); return true }
            if key == "request" { act("kind",0,note.kind == "request" ? "comment" : "request"); return true }
        }
        if hasDraft && key != "esc" && key != "send" { return false }
        // Reserve these combinations even while frames load. They must never
        // fall through to the unmodified approve or flag actions.
        if shift && !p.pin && (key == "a" || key == "l") {
            if !p.summary && !assets.clock.starts.isEmpty {
                if key == "a" { act("autoplay",state.layout.shouldAutoplay ? 0 : 1) }
                else { act("looping",state.layout.looping ? 0 : 1) }
            }
            return true
        }
        if p.pin && ["a","d","w","s","enter"].contains(key) {
            let (design,port) = dimensions[sourceKey] ?? (CGSize(width:100,height:100),CGSize(width:100,height:100))
            let scale = pd_scale(camera(sourceKey).scale,design.width,design.height,port.width,port.height)
            let step = (shift ? 1.0 : 12.0)/scale
            let dx = key == "a" ? -step : key == "d" ? step : 0
            let dy = key == "w" ? -step : key == "s" ? step : 0
            run(Command(name:key == "enter" ? "place" : "cursor", index:p.option,
                        x:p.px + dx/design.width, y:p.py + dy/design.height))
        } else if shift && ["left","right","up","down"].contains(key) && !p.summary {
            pan(sourceKey,key == "left" ? -90 : key == "right" ? 90 : 0,key == "up" ? -90 : key == "down" ? 90 : 0)
        } else if key == "o" && !p.summary && !p.pin { openPaper() }
        else if key == "i" && !p.summary && !p.pin { changePane(back:shift) }
        else if key == "b" && multi && !p.summary { act("all",0,"split") }
        else if key == "v" && multi && !p.summary {
            act("layout",0,layoutMode == "focus" ? "split" : layoutMode == "split" ? "grid" : "focus")
        } else if !p.summary && ["+","=","-","0","f","z"].contains(key) {
            if ["0","f","z"].contains(key) { zoom(key == "0" ? 0 : key == "z" ? 1 : -1) }
            else { magnify(key == "-" ? 0.8 : 1.25) }
        } else if !p.summary && !assets.clock.starts.isEmpty && !p.pin && ["k","s","home","end","{","}"].contains(key) {
            let clock = assets.clock
            if key == "k" { if shift { clock.play(replay:true) } else { clock.toggle() } }
            else if key == "s" { clock.speed() }
            else if key == "home" || key == "end" { clock.seek(key == "home" ? 0 : clock.starts.count-1) }
            else { clock.step(key == "{" ? -1 : 1) }
        } else {
            guard ["esc","send","enter","left","right"," ","?","[","]",".",",","g","n","u","t","r","l","j","i","x","a","p","d","m","c","y"].contains(key)
                    || (Int(key) ?? 0) > 0 else { return false }
            act("key",0,key)
        }
        return true
    }
}
