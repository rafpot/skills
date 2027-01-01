import SwiftUI
import AppKit
import Combine

private struct PaneSize: Equatable {
    let id: String
    let design, viewport: CGSize
}

// An animation frame is a single layer contents swap. Scrolling, editing and
// navigation don't participate in the playback clock's drawing loop.
final class Picture: NSView {
    let layerImage = CALayer()
    var onScroll: ((Double,Double) -> Void)?
    var onClick: ((CGPoint) -> Void)?
    var onMagnify: ((Double) -> Void)?
    var token: AnyCancellable?
    var source = ""
    override var isFlipped: Bool { true }
    override init(frame: CGRect) {
        super.init(frame:frame)
        wantsLayer = true
        layer?.masksToBounds = true
        layerImage.contentsGravity = .resize
        layerImage.minificationFilter = .trilinear
        layerImage.magnificationFilter = .linear
        layerImage.cornerRadius = 4
        layerImage.masksToBounds = true
        layer?.addSublayer(layerImage)
        setAccessibilityElement(true)
        setAccessibilityRole(.image)
    }
    required init?(coder: NSCoder) { fatalError() }
    override func scrollWheel(with event: NSEvent) {
        let factor = event.hasPreciseScrollingDeltas ? 1.0 : 16.0
        if bounds.contains(layerImage.frame) { super.scrollWheel(with:event); return }
        onScroll?(-event.scrollingDeltaX*factor,-event.scrollingDeltaY*factor)
    }
    override func magnify(with event: NSEvent) { onMagnify?(1+event.magnification) }
    override func mouseDown(with event: NSEvent) {
        let pt = convert(event.locationInWindow,from:nil)
        let rect = layerImage.frame
        guard rect.contains(pt) else { return }
        onClick?(CGPoint(x:(pt.x-rect.minX)/rect.width,y:(pt.y-rect.minY)/rect.height))
    }
    func show(_ image: CGImage?) {
        guard let image else { return }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layerImage.contents = image
        CATransaction.commit()
    }
}

struct Surface: NSViewRepresentable {
    let model: Studio, pane: Pane, poster: CGImage?, rect: CGRect, gallery: Bool
    func makeNSView(context: Context) -> Picture { Picture(frame:.zero) }
    func updateNSView(_ view: Picture, context: Context) {
        let id = pane.id
        let clock = model.assets.clock
        let title = model.q.options[pane.option].label
        view.setAccessibilityLabel(pane.original ? "Original · " + title : title)
        let changed = view.source != id
        if changed {
            view.source = id
            view.token = clock.$images.sink { [weak view] images in
                guard view?.source == id else { return }
                view?.show(images[id])
            }
        }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        view.layerImage.frame = rect
        // Do not flash frame zero on a paused comparison. Keep the existing
        // layer until the matching frame is available, including during a seek.
        if let ready = clock.images[id] { view.show(ready) }
        else if pane.design.animationUrl == nil || clock.elapsed == 0 { view.show(poster) }
        CATransaction.commit()
        view.onClick = { [weak model] point in
            guard let model else { return }
            if model.p.pin && !pane.original {
                model.run(Command(name:"place",index:pane.option,x:point.x,y:point.y))
            } else if gallery && !model.p.pin {
                model.act("preview",pane.option)
            } else if !model.p.pin {
                model.active = id
                model.zoom(model.camera(id).scale == 0 ? 1 : 0)
            }
        }
        view.onScroll = { [weak model] x,y in
            guard let model else { return }
            if model.active != id { model.active = id }
            model.pan(id,x,y)
        }
        view.onMagnify = { [weak model] factor in
            model?.active = id
            model?.magnify(factor,key:id)
        }
    }
}

struct DesignPane: View {
    @ObservedObject var model: Studio
    @ObservedObject var assets: Assets
    let pane: Pane
    let gallery: Bool
    var option: Alternative { model.q.options[pane.option] }
    var selected: Bool { model.a.pick == option.id }
    var body: some View {
        VStack(spacing: 7) {
            if gallery && !model.p.clean {
                HStack {
                    Button { model.act("preview",pane.option) } label: {
                        Label("\(pane.option+1)  " + option.label,systemImage:"arrow.up.left.and.arrow.down.right")
                            .lineLimit(2).frame(maxWidth:.infinity,alignment:.leading)
                    }.buttonStyle(.plain).help("Preview " + option.label)
                    if option.recommended && model.p.reveal { Image(systemName:"star.fill") }
                    Button(selected ? "Deselect" : "Select") { model.act("select",pane.option) }
                }
                .padding(.horizontal,6)
                Text(option.cost).font(.caption).foregroundStyle(.secondary).lineLimit(2,reservesSpace:true).help(option.cost)
                    .frame(maxWidth:.infinity,alignment:.leading).padding(.horizontal,6)
            } else if model.p.version != "current" && !model.p.clean {
                Text(pane.original ? "Original" : "Updated · " + option.label).font(.subheadline).foregroundStyle(.secondary)
            }
            GeometryReader { geo in
                let image = assets.posters[pane.id]
                let w = pane.design.width ?? Double(image?.width ?? 1)/pane.design.scale
                let h = pane.design.height ?? Double(image?.height ?? 1)/pane.design.scale
                let camera = model.camera(pane.id)
                let factor = pd_scale(camera.scale,w,h,geo.size.width,geo.size.height)
                let dx = geo.size.width - w*factor, dy = geo.size.height - h*factor
                let rect = CGRect(x:dx*(dx < 0 ? camera.x : 0.5),y:dy*(dy < 0 ? camera.y : 0.5),width:w*factor,height:h*factor)
                ZStack(alignment:.topLeading) {
                    Surface(model:model,pane:pane,poster:image,rect:rect,gallery:gallery)
                    markers(rect)
                }
                .clipped()
                .onChange(of: PaneSize(id:pane.id,design:CGSize(width:w,height:h),viewport:geo.size), initial:true) { _,size in
                    model.dimensions[size.id] = (size.design,size.viewport)
                }
            }
        }
        .padding(6)
        .background(RoundedRectangle(cornerRadius:10).fill(gallery ? Color.primary.opacity(0.035) : .clear))
        .overlay(RoundedRectangle(cornerRadius:10).stroke(gallery && selected ? Color.primary.opacity(0.7) : .clear,lineWidth:1.5))
        .overlay {
            if (gallery || model.p.version == "both") && model.sourceKey == pane.id {
                RoundedRectangle(cornerRadius:10).stroke(.primary.opacity(0.35),lineWidth:1).allowsHitTesting(false)
            }
        }
        .onHover { hover in
            if hover && !model.p.pin && !model.hasDraft {
                model.active = pane.id
                if gallery && model.p.option != pane.option { model.act("activate",pane.option) }
            }
        }
    }
    @ViewBuilder func markers(_ rect: CGRect) -> some View {
        let p = model.p
        if !pane.original {
            let points = model.a.feedback.indices.filter { model.a.feedback[$0].scope == "point" }
            ForEach(Array(points.enumerated()),id:\.element) { number,i in
                let f = model.a.feedback[i]
                if f.optionId == option.id, let x = f.x, let y = f.y {
                    Button { model.act("locate",i) } label: {
                        Text("\(number+1)").font(.caption.bold()).frame(width:24,height:24)
                            .background(f.kind == "request" ? Color.orange : .primary,in:Circle())
                            .foregroundStyle(Color(nsColor:.windowBackgroundColor))
                            .overlay(Circle().stroke(.background,lineWidth:2))
                            .shadow(radius:2)
                    }.buttonStyle(.plain).help(f.text).accessibilityLabel("Pin \(number+1) · " + f.text)
                        .position(x:rect.minX+rect.width*x,y:rect.minY+rect.height*y)
                }
            }
            if p.pin && pane.option == p.option {
                target(p.px,p.py,rect)
            } else if let f = model.review.draft, f.scope == "point", f.optionId == option.id,
                      let x = f.x, let y = f.y { target(x,y,rect) }
        }
        if let i = p.prior, let f = model.q.history?[i], let x = f.x, let y = f.y, pane.option == p.option {
            target(x,y,rect)
        }
    }
    func target(_ x: Double, _ y: Double, _ rect: CGRect) -> some View {
        Image(systemName:"scope").font(.title2.bold()).padding(4).background(.regularMaterial,in:Circle())
            .position(x:rect.minX+x*rect.width,y:rect.minY+y*rect.height).allowsHitTesting(false)
    }
}

private struct PlaybackOptions: View {
    @ObservedObject var model: Studio
    var body: some View {
        Menu {
            Toggle("Autoplay on open", isOn:Binding(get:{ model.state.layout.shouldAutoplay },
                                                   set:{ model.act("autoplay",$0 ? 1 : 0) }))
            Toggle("Loop", isOn:Binding(get:{ model.state.layout.looping },
                                       set:{ model.act("looping",$0 ? 1 : 0) }))
        } label: { Image(systemName:"slider.horizontal.3") }
        .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
        .accessibilityLabel("Playback options")
        .help("Playback options · Autoplay ⇧A · Loop ⇧L")
    }
}

struct Transport: View {
    @ObservedObject var clock: Playback
    let model: Studio
    var body: some View {
        if !clock.starts.isEmpty {
            HStack(spacing:12) {
                Button { clock.play(replay:true) } label: { Image(systemName:"arrow.counterclockwise") }.help("Replay · Shift K")
                Button { clock.step(-1) } label: { Image(systemName:"backward.end.fill") }.help("Previous frame · {")
                Button { clock.toggle() } label: {
                    Image(systemName: clock.playing ? "pause.circle.fill" : "play.circle.fill").font(.title)
                }.accessibilityLabel(clock.playing ? "Pause" : "Play").help("Play or pause · K")
                Button { clock.step(1) } label: { Image(systemName:"forward.end.fill") }.help("Next frame · }")
                Slider(value:Binding(get:{Double(clock.index)},set:{clock.seek(Int($0.rounded()))}),
                       in:0...Double(max(1,clock.starts.count-1)), step:1, onEditingChanged:{ if $0 {clock.pause()} })
                    .accessibilityLabel("Animation frame").frame(minWidth:60)
                Text("\(clock.index+1) / \(clock.starts.count)").monospacedDigit().fixedSize()
                Text(String(format:"%.2f / %.2fs",clock.elapsed/1000,clock.duration/1000))
                    .monospacedDigit().font(.caption).foregroundStyle(.secondary).fixedSize()
                Button(String(format:"%g×",clock.rate)) { clock.speed() }.frame(width:42).help("Change playback speed")
                PlaybackOptions(model:model)
            }.buttonStyle(.plain).padding(.horizontal,14).padding(.vertical,6)
                .frame(maxWidth:700).background(.regularMaterial,in:RoundedRectangle(cornerRadius:14))
                .overlay(RoundedRectangle(cornerRadius:14).stroke(.quaternary))
        }
        if let failure = clock.failure { Text(failure).foregroundStyle(.red) }
    }
}
