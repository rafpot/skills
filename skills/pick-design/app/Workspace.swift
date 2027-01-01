import SwiftUI

struct Graphite: ButtonStyle {
    let selected: Bool
    init(_ selected: Bool = false) { self.selected = selected }
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.system(size:12, weight:.medium))
            .lineLimit(1).padding(.horizontal,9).frame(minHeight:30)
            .foregroundStyle(selected ? Color(nsColor:.windowBackgroundColor) : Color.primary)
            .background(RoundedRectangle(cornerRadius:8).fill(selected ? Color.primary : Color.primary.opacity(configuration.isPressed ? 0.12 : 0.045)))
            .contentShape(Rectangle()).opacity(configuration.isPressed ? 0.7 : 1)
    }
}

struct Thumbnail: View {
    let assets: Assets, url: String
    @State private var icon: CGImage?
    var body: some View {
        RoundedRectangle(cornerRadius:5).fill(.quaternary).frame(width:60,height:44)
            .overlay {
                if let image = icon ?? assets.cachedThumbnail(url) {
                    Image(decorative:image,scale:2).resizable().scaledToFit()
                }
            }
            .clipShape(RoundedRectangle(cornerRadius:5))
            .task {
                guard icon == nil, let image = await assets.thumbnail(url), !Task.isCancelled else { return }
                icon = image
            }
    }
}

struct ScreenLine: View {
    @ObservedObject var model: Studio
    let row: Row
    let summary: Bool
    var body: some View {
        let q = model.deck.questions[row.index]
        let a = model.state.sheet.answers[row.index]
        let option = q.options[row.selected ?? 0]
        Button { model.act("go",row.index) } label: {
            HStack(spacing:9) {
                Thumbnail(assets:model.assets,url:option.imageUrl).id(option.imageUrl)
                VStack(alignment:.leading,spacing:3) {
                    if summary && !q.section.isEmpty { Text(q.section).font(.caption).foregroundStyle(.secondary) }
                    Text(q.title).fontWeight(.medium).lineLimit(summary ? nil : 2)
                    HStack(spacing:4) {
                        Text(row.status).foregroundStyle(row.blocked ? Color.orange : a.decision.hasPrefix("approve") ? Color.green : Color.secondary)
                        if q.changed { Image(systemName:"clock.arrow.circlepath") }
                        if !a.feedback.isEmpty { Image(systemName:"text.bubble"); Text("\(a.feedback.count)") }
                    }.font(.caption)
                    if a.carried && row.selected != nil { Text(option.label).font(.caption) }
                }
                Spacer(minLength:0)
                if summary { Image(systemName:"chevron.right").foregroundStyle(.secondary) }
            }.padding(8).background(RoundedRectangle(cornerRadius:10).fill(.primary.opacity(!summary && model.p.row == row.index ? 0.1 : 0)))
                .contentShape(Rectangle())
        }.buttonStyle(.plain).help(q.title)
    }
}

struct Rail: View {
    @ObservedObject var model: Studio
    var body: some View {
        VStack(alignment:.leading,spacing:6) {
            HStack {
                Text("SCREENS · \(model.route.count)").font(.caption.bold()).foregroundStyle(.secondary).tracking(1)
                Spacer()
                Button { model.act("modal",0,"jump") } label: { Image(systemName:"magnifyingglass") }.help("Jump to a screen · G")
            }.padding(.horizontal,8)
            if model.deck.linked == true {
                Picker("Screens",selection:Binding(get:{model.review.fullFlow},set:{_ in model.act("filter")})) {
                    Text("To review").tag(false); Text("All").tag(true)
                }.pickerStyle(.segmented).labelsHidden().padding(.horizontal,6)
            }
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment:.leading,spacing:4) {
                        let rows = model.route
                        ForEach(Array(rows.enumerated()),id:\.element.index) { k,row in
                            let section = model.deck.questions[row.index].section
                            if k == 0 || section != model.deck.questions[rows[k-1].index].section {
                                if !section.isEmpty { Text(section).font(.caption.bold()).foregroundStyle(.secondary).padding(.horizontal,8).padding(.top,10) }
                                else if k > 0 { Divider().padding(6) }
                            }
                            ScreenLine(model:model,row:row,summary:false).id(row.index)
                        }
                    }
                }
                .onAppear { proxy.scrollTo(model.p.row) }
                .onChange(of:model.p.row) { _,i in proxy.scrollTo(i) }
            }
        }.padding(10).frame(width:222).background(.bar)
    }
}

struct Stage: View {
    @ObservedObject var model: Studio
    @ObservedObject var assets: Assets
    let size: CGSize
    var mode: String { model.mode(size) }
    var gallery: Bool { mode != "focus" }
    var panes: [Pane] { model.panes(mode) }
    var count: Int { mode == "grid" ? (size.width < 660 ? 1 : 2) : panes.count }

    @ViewBuilder var controls: some View {
        if model.choice.previous != nil {
            Picker("Version",selection:Binding(get:{model.p.version},set:{model.act("version",0,$0)})) {
                Text("Original").tag("before"); Text("Updated").tag("current"); Text("Compare").tag("both")
            }.pickerStyle(.segmented).labelsHidden().fixedSize().help("Versions · D")
        }
        if model.multi {
            if !gallery { Button("Show all") { model.act("all",0,size.width < 780 ? "grid" : "split") } }
            Menu {
                ForEach(["auto","focus","split","grid"],id:\.self) { key in
                    Button(["auto":"Automatic","focus":"Focus","split":"Side by side","grid":"Grid"][key]!) { model.act("layout",0,key) }
                }
            } label: { Image(systemName:"rectangle.split.2x1") }.fixedSize().help("Comparison layout · V")
        }
        if model.multi || model.p.version == "both" {
            Button { model.act("sync") } label: { Image(systemName:"link") }.buttonStyle(Graphite(model.state.layout.sync)).help("Sync zoom and pan · Y")
        }
        Button { model.magnify(0.8) } label: { Image(systemName:"minus") }.help("Zoom out")
        let scale = model.camera(model.sourceKey).scale
        Menu(scale == 0 ? "Fit" : scale < 0 ? "Width" : "\(Int((scale*100).rounded()))%") {
            Button("Fit design  0") { model.zoom(0) }
            Button("Fit width  F") { model.zoom(-1) }
            Button("Actual size  Z") { model.zoom(1) }
            Button("200%") { model.zoom(2) }
        }.fixedSize()
        Button { model.magnify(1.25) } label: { Image(systemName:"plus") }.help("Zoom in")
        Button { model.act("clean") } label: { Image(systemName:"arrow.up.left.and.arrow.down.right") }.help("Distraction-free view · Space")
    }
    var title: some View {
        VStack(alignment:.leading,spacing:4) {
            HStack {
                Text(model.q.title).font(.headline).lineLimit(2)
                if model.multi { Text("\(model.q.options.count) alternatives").font(.caption).foregroundStyle(.secondary) }
                if model.q.changed || model.a.carried { Text(model.row.status).font(.caption.bold()).foregroundStyle(.secondary) }
            }
            if !model.q.context.isEmpty { Text(model.q.context).font(.callout).foregroundStyle(.secondary).lineLimit(4).textSelection(.enabled).help(model.q.context) }
        }.frame(maxWidth:.infinity,alignment:.leading)
    }
    @ViewBuilder var previews: some View {
        if model.multi && !gallery && model.p.version != "before" {
            HStack {
                Button { model.act("key",0,"[") } label: { Image(systemName:"arrow.left") }.help("Previous option · [")
                ForEach(model.q.options.indices,id:\.self) { i in
                    let opt = model.q.options[i]
                    Button { model.act("preview",i) } label: {
                        HStack(spacing:5) {
                            Text("\(i+1)").monospacedDigit()
                            if size.width > 620 { Text(opt.label).lineLimit(1) }
                            if model.a.pick == opt.id { Image(systemName:"checkmark") }
                            if opt.recommended && model.p.reveal { Image(systemName:"sparkles") }
                        }
                    }.buttonStyle(Graphite(model.p.option == i)).help("Preview " + opt.label)
                }
                Button { model.act("key",0,"]") } label: { Image(systemName:"arrow.right") }.help("Next option · ]")
                Button(model.a.pick == model.choice.id ? "Deselect" : "Select") { model.act("select",model.p.option) }
                    .help("Toggle selection · A")
            }.padding(5).background(.regularMaterial,in:RoundedRectangle(cornerRadius:12))
            ZStack {
                ForEach(model.q.options.indices,id:\.self) { i in
                    let option = model.q.options[i]
                    Text(option.label + (option.cost.isEmpty ? "" : " · " + option.cost))
                        .opacity(i == model.p.option ? 1 : 0).accessibilityHidden(i != model.p.option)
                }
            }.font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center).frame(maxWidth:650)
        }
        if model.p.reveal, let option = model.q.options.first(where:{$0.recommended}) {
            Text("Recommended · " + option.label + "  " + option.rationale).font(.callout)
        }
    }
    var body: some View {
        VStack(spacing:8) {
            if !model.p.clean {
                ViewThatFits(in:.horizontal) {
                    HStack { title.frame(minWidth:240); controls }
                    VStack(alignment:.leading) { title; ScrollView(.horizontal) { HStack { controls } } }
                }
            }
            GeometryReader { port in
                let rows = (panes.count+count-1)/count
                let w = max(235,(port.size.width-8*Double(count-1))/Double(count))
                let h = max(155,(port.size.height-8*Double(rows-1))/Double(rows))
                ScrollViewReader { scroll in
                    ScrollView([.horizontal,.vertical]) {
                        Grid(horizontalSpacing:8,verticalSpacing:8) {
                            ForEach(0..<rows,id:\.self) { r in
                                GridRow {
                                    ForEach(0..<count,id:\.self) { c in
                                        let i = r*count+c
                                        if i < panes.count {
                                            DesignPane(model:model,assets:assets,pane:panes[i],gallery:gallery)
                                                .frame(width:w,height:h).id(i)
                                        }
                                    }
                                }
                            }
                        }
                    }.scrollBounceBehavior(.basedOnSize)
                    .onChange(of:model.active) { _,id in
                        if let i = panes.firstIndex(where: { $0.id == id }) { scroll.scrollTo(i) }
                    }
                }
            }
            if let error = assets.failure { Text(error).foregroundStyle(.red) }
            if !model.p.clean {
                Transport(clock:assets.clock, model:model).disabled(model.p.pin || model.hasDraft)
                if model.p.pin { Text("Click a point or move the pin with W A S D. Hold Shift for fine steps.").font(.callout) }
                else { previews }
            }
        }
        .padding(model.p.clean ? 3 : 14)
        .background(Color(nsColor:.underPageBackgroundColor))
        .onChange(of:mode, initial:true) { _,value in model.layoutMode = value }
        .onChange(of:panes.map(\.id),initial:true) { _,_ in
            let row = model.p.row
            assets.show(panes.map(\.design),alternatives:model.q.options.map(\.design),row:row) {
                if !model.state.sheet.answers[row].seen && model.p.row == row { model.act("loaded",row) }
                if model.hasDraft || model.p.pin || model.p.summary { assets.clock.pause() }
            }
        }
    }
}

struct Footer: View {
    @ObservedObject var model: Studio
    var body: some View {
        GeometryReader { box in
            HStack(spacing:5) {
                ForEach(model.state.tools,id:\.action) { item in
                    Button {
                        if item.action == "place" {
                            model.run(Command(name:"place",index:model.p.option,x:model.p.px,y:model.p.py))
                        } else if item.action == "current" { model.act("version",0,"current") }
                        else { model.act(item.action,model.p.option) }
                    } label: {
                        HStack(spacing:5) {
                            Image(systemName:item.symbol)
                            if !item.compact && box.size.width > 740 { Text(item.title) }
                        }
                    }.buttonStyle(Graphite(item.on)).accessibilityLabel(item.title).help(item.title + "  " + item.key)
                }
                if model.choice.link != nil, !model.p.pin {
                    Button { model.openPaper() } label: { Image(systemName:"arrow.up.right.square") }.help("Open in Paper · O")
                }
                Spacer(minLength:0)
                Button("\(model.number) / \(model.route.count)") { model.act("modal",0,"jump") }.help("Jump to screen · G")
                Button { model.act("prev") } label: { Image(systemName:"arrow.left") }.disabled(model.number == 1).help("Back")
                Button(model.number < model.route.count ? "Next  →" : "Summary") { model.act("next") }.buttonStyle(Graphite(true))
            }.padding(.horizontal,12).frame(height:50)
        }.frame(height:50).background(.bar)
    }
}

struct DialogPanel: View {
    @ObservedObject var model: Studio
    @FocusState private var editing: Bool
    var body: some View {
        VStack(spacing:14) {
            let jump = model.p.modal == "jump"
            HStack {
                Text(jump ? "Jump to screen" : model.p.modal == "actions" ? "All actions" : "Keyboard shortcuts").font(.headline)
                Spacer()
                Button { model.act("escape") } label: { Image(systemName:"xmark") }
            }
            if jump || model.p.modal == "actions" {
                let hits = model.results
                TextField(jump ? "Screen, section or number" : "Find an action",text:$model.query).textFieldStyle(.roundedBorder).focused($editing)
                    .onSubmit { model.confirmAction() }
                    .onAppear { editing = true }
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack {
                            if hits.isEmpty { Text("No matches").foregroundStyle(.secondary) }
                            ForEach(hits.indices,id:\.self) { n in
                                Button { model.choose(hits[n]) } label: {
                                    Text(hits[n].title)
                                        .frame(maxWidth:.infinity,alignment:.leading)
                                }.buttonStyle(Graphite(model.cursor == n)).id(n)
                            }
                        }
                    }.onChange(of:model.cursor) { _,n in proxy.scrollTo(n) }
                }
                Text("↑ ↓   Navigate      ↵   Choose      Esc   Close").font(.caption).foregroundStyle(.secondary)
            } else {
                ScrollView {
                    ForEach(model.state.help,id:\.keys) { item in
                        HStack { Text(item.action); Spacer(); Text(item.keys).fontWeight(.semibold) }.padding(.vertical,6)
                    }
                }
            }
        }.padding(20).frame(width:470,height:470).background(.regularMaterial,in:RoundedRectangle(cornerRadius:18))
            .shadow(radius:22)
    }
}

struct Workspace: View {
    @ObservedObject var model: Studio
    var header: some View {
        HStack(spacing:12) {
            Image(systemName:"square.stack.3d.up.fill")
            Text(model.deck.title).fontWeight(.semibold).lineLimit(1)
            if !model.p.summary { Button { model.act("rail") } label: { Image(systemName:"sidebar.left") }.help("Toggle screens · T") }
            Text(model.deck.from).foregroundStyle(.secondary).lineLimit(1)
            Spacer()
            Button { model.act("save") } label: { Label(model.status,systemImage:"icloud") }.buttonStyle(.plain)
            Button("Actions  ⌘ K") { _ = model.key("commands") }
            Button { model.act("modal",0,"help") } label: { Image(systemName:"questionmark.circle") }.help("Keyboard shortcuts · ?")
            Button(model.p.summary ? "Back to designs" : "Summary  R") { model.act("summary") }.buttonStyle(Graphite(true))
        }.padding(.horizontal,16).frame(height:52).background(.bar)
    }
    var content: some View {
        VStack(spacing:0) {
            if !model.p.clean { header.disabled(model.hasDraft); Divider() }
            if let message = model.failure { Text(message).foregroundStyle(.red).padding(6) }
            if model.p.summary { Report(model:model) }
            else {
                GeometryReader { geo in
                    let narrow = geo.size.width < 950
                    let rail = model.state.layout.sidebar && !model.p.clean && !(narrow && model.p.notes)
                    let overlay = model.p.notes && narrow
                    HStack(spacing:0) {
                        if rail { Rail(model:model).disabled(model.hasDraft); Divider() }
                        VStack(spacing:0) {
                            GeometryReader { stage in Stage(model:model,assets:model.assets,size:stage.size) }
                            if !model.p.clean { Divider(); Footer(model:model) }
                        }.disabled(model.hasDraft)
                        if model.p.notes && !overlay { Divider(); Notes(model:model).transition(.move(edge:.trailing).combined(with:.opacity)) }
                    }.overlay(alignment:.trailing) {
                        if overlay { Notes(model:model).shadow(radius:12).transition(.move(edge:.trailing)) }
                    }.animation(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? nil : .easeOut(duration:0.18),value:model.p.notes)
                }
            }
        }.disabled(!model.p.modal.isEmpty || model.sending)
    }
    var body: some View {
        GeometryReader { geo in
            let zoom = model.pageZoom
            ZStack {
                if model.sent { Label("Review sent",systemImage:"checkmark.circle.fill").font(.title) }
                else {
                    content
                    if model.p.clean { VStack { Spacer(); HStack { Spacer(); Button("Exit  Esc") { model.act("clean") } } }.padding() }
                    if !model.p.modal.isEmpty {
                        Color.black.opacity(0.25).onTapGesture { model.act("escape") }
                        DialogPanel(model:model)
                    }
                }
            }
            .frame(width:geo.size.width/zoom,height:geo.size.height/zoom)
            .scaleEffect(zoom,anchor:.topLeading)
            .buttonStyle(Graphite()).tint(.primary)
        }.background(Color(nsColor:.windowBackgroundColor))
    }
}
