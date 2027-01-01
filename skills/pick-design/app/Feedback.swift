import SwiftUI

struct Notes: View {
    @ObservedObject var model: Studio
    @FocusState var writing: Bool
    var q: Question { model.q }

    func scope(_ note: Note) -> String {
        switch note.scope {
        case "point","option":
            let label = q.options.first { $0.id == note.optionId }?.label ?? "Option"
            return note.scope == "point" ? "Pin · " + label : label
        case "transition": return "To " + (model.deck.questions.first { $0.id == note.to }?.title ?? "")
        case "flow": return "Whole flow"
        default: return "This screen"
        }
    }
    @ViewBuilder func cards(_ items: [Note], flow: Bool = false) -> some View {
        ForEach(items.indices,id:\.self) { i in
            let f = items[i]
            if f.id != model.review.draft?.id {
                VStack(alignment:.leading,spacing:8) {
                    HStack {
                        Text(f.kind == "request" ? "Change" : "Note").bold()
                        Text(scope(f)).font(.caption).foregroundStyle(.secondary)
                    }
                    Text(f.text).fixedSize(horizontal:false,vertical:true).textSelection(.enabled)
                    if !model.hasDraft {
                        HStack {
                            if f.scope == "point" { Button("Show pin") { model.act("locate",i,"show") } }
                            Spacer()
                            Button("Edit") { model.act("edit",i,flow ? "flow" : "") }
                            Button("Remove") { model.act("delete",i,flow ? "flow" : "") }
                        }
                    }
                }.padding(12).frame(maxWidth:.infinity,alignment:.leading)
                    .background(RoundedRectangle(cornerRadius:10).fill(.primary.opacity(f.id == model.p.marker ? 0.11 : 0.045))).id(f.id)
            }
        }
    }
    func earlier(_ f: Earlier) -> some View {
        VStack(alignment:.leading,spacing:5) {
            Text("Earlier " + (f.kind == "request" ? "change" : "note") + " · " +
                 (f.optionLabel ?? f.toTitle ?? f.to ?? (f.scope == "flow" ? "Whole flow" : "Screen")))
                .font(.caption).foregroundStyle(.secondary)
            Text(f.text).textSelection(.enabled)
        }.padding(.top,6)
    }
    @ViewBuilder func composer(_ f: Note) -> some View {
        VStack(alignment:.leading,spacing:10) {
            if f.revision { Text(model.multi ? "Reject all and request changes" : "Request changes").bold() }
            else {
                Text("Applies to").font(.caption).foregroundStyle(.secondary)
                Menu(scope(f)) {
                    Button("This screen") { model.act("scope",0,"screen") }
                    if model.multi {
                        ForEach(q.options.indices,id:\.self) { j in
                            Button(q.options[j].label) { model.act("scope",j,"option") }
                        }
                    }
                    if model.p.row + 1 < model.deck.questions.count {
                        Button("To " + model.deck.questions[model.p.row+1].title) { model.act("scope",0,"transition") }
                    }
                    Button("Whole flow") { model.act("scope",0,"flow") }
                }
            }
            TextEditor(text: Binding(get:{ model.review.draft?.text ?? "" }, set:{
                var text = String($0.prefix(20000))
                while text.utf16.count > 20000 { text.removeLast() }
                model.act("text",0,text)
            }))
                .focused($writing).font(.body).frame(height:100).padding(6)
                .scrollContentBackground(.hidden).background(.background,in:RoundedRectangle(cornerRadius:8))
                .overlay(RoundedRectangle(cornerRadius:8).stroke(.quaternary))
                .accessibilityLabel("Feedback text")
            Text("⌘ K  Scope and actions     ⌘ Esc  Discard").font(.caption).foregroundStyle(.secondary)
            if !f.revision {
                Toggle("Request a change",isOn:Binding(get:{f.kind=="request"},set:{model.act("kind",0,$0 ? "request":"comment")}))
                Text("Your agent acts on every note, even if you approve.").font(.caption).foregroundStyle(.secondary)
            }
            HStack {
                Button("Cancel") { model.act("discard") }
                Spacer()
                Button(f.kind == "request" ? "Save request  ⌘↵" : "Save note  ⌘↵") { model.act("store") }
                    .buttonStyle(Graphite(true)).disabled(f.text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
            }
        }.onAppear { writing = true }
         .onChange(of:model.p.modal) { _,name in writing = name.isEmpty }
    }

    var body: some View {
        VStack(alignment:.leading,spacing:12) {
            HStack {
                Text("Feedback").font(.headline)
                Spacer()
                Button { model.act("close") } label: { Image(systemName:"xmark") }.help("Close feedback · Esc")
            }
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment:.leading,spacing:10) {
                        if !model.a.note.isEmpty && model.review.draft?.id != "legacy" {
                            Text(model.a.note).textSelection(.enabled)
                            Button("Edit earlier note") { model.act("legacy") }
                        }
                        cards(model.a.feedback)
                        cards(model.review.feedback,flow:true)
                        ForEach(q.previousFeedback.indices,id:\.self) { i in Text(q.previousFeedback[i]).textSelection(.enabled) }
                        let history = q.history ?? []
                        ForEach(history.indices,id:\.self) { i in
                            earlier(history[i])
                            if model.state.previousPins.contains(i) { Button("Show earlier pin") { model.act("prior",i) } }
                        }
                        let flow = model.deck.flowHistory ?? []
                        ForEach(flow.indices,id:\.self) { i in earlier(flow[i]) }
                        if model.a.note.isEmpty && !model.hasHistory && model.a.feedback.isEmpty && model.review.feedback.isEmpty {
                            Text("No feedback yet").foregroundStyle(.secondary).padding(.vertical)
                        }
                    }.frame(maxWidth:.infinity,alignment:.leading)
                }
                .onChange(of:model.p.marker,initial:true) { _,v in if !v.isEmpty { proxy.scrollTo(v) } }
            }
            Divider()
            if let f = model.review.draft { composer(f) }
            else {
                HStack {
                    Button("Add note  N") { model.act("note") }.buttonStyle(Graphite(true))
                    Button("Pin  P") { model.act("pin") }
                }
            }
        }.padding(14).frame(width:326).background(.bar)
    }
}

struct Report: View {
    @ObservedObject var model: Studio
    var rows: [Row] { model.state.rows }
    var blocked: [Row] { rows.filter(\.blocked) }
    var unseen: [Row] { rows.filter(\.unseen) }
    func outcome(_ id: String,_ label: String) -> some View {
        Button { model.act("outcome",0,id) } label: {
            Label(label,systemImage:model.review.outcome == id ? "largecircle.fill.circle" : "circle")
        }.buttonStyle(.plain)
    }
    var body: some View {
        VStack(spacing:0) {
            ScrollView {
                VStack(alignment:.leading,spacing:16) {
                    HStack {
                        Text("Review summary").font(.title2.bold())
                        Spacer()
                        if let first = blocked.first { Button("Needs attention · \(blocked.count)  J") { model.act("go",first.index) } }
                        if let first = unseen.first { Button("Unseen · \(unseen.count)  I") { model.act("go",first.index) } }
                    }
                    let carried = model.state.sheet.answers.filter(\.carried).count
                    Text("\(carried) approved earlier   ·   \(rows.count-carried-unseen.count) of \(rows.count-carried) viewed   ·   \(model.state.sheet.answers.filter(\.flagged).count) flagged").foregroundStyle(.secondary)
                    ForEach(rows,id:\.index) { row in
                        let a = model.state.sheet.answers[row.index]
                        ScreenLine(model:model,row:row,summary:true)
                        if !a.note.isEmpty { Text(a.note).textSelection(.enabled) }
                        ForEach(a.feedback,id:\.id) { f in
                            let q = model.deck.questions[row.index]
                            let target = q.options.first(where:{$0.id == f.optionId})?.label ?? model.deck.questions.first(where:{$0.id == f.to})?.title
                            Text((f.kind == "request" ? "Change" : "Note") + (target.map {" · " + $0} ?? "") + " — " + f.text).textSelection(.enabled)
                        }
                        Divider()
                    }
                    HStack {
                        Text("Flow feedback").font(.headline)
                        Spacer()
                        Button("Add feedback") { model.act("flow") }
                        if !model.review.feedback.isEmpty { Button("Edit feedback") { model.act("manage") } }
                    }
                    ForEach(model.review.feedback,id:\.id) { item in Text(item.text).textSelection(.enabled) }
                }.padding(28).frame(maxWidth:820,alignment:.leading)
            }
            Divider()
            VStack(alignment:.leading,spacing:9) {
                Text("What happens next?").font(.headline)
                if !blocked.isEmpty { Text("Resolve flags, revision requests and outstanding choices before approval.").foregroundStyle(.orange) }
                outcome(model.state.approval,model.state.approval == "approved" ? "1   Approve these designs" : "1   Approve with requested changes").disabled(!blocked.isEmpty)
                if !unseen.isEmpty && blocked.isEmpty {
                    Toggle("U   Include unseen screens in my approval",isOn:Binding(get:{model.review.acknowledgeUnseen},set:{_ in model.act("ack")}))
                }
                outcome("revise","2   Revise and show me again")
                outcome("feedback","3   Send feedback and keep approval open")
                HStack {
                    Text("Your agent acts on every note and pin. New choices and flows come back for review.").font(.callout).foregroundStyle(.secondary)
                    Spacer()
                    Button("Send review  ⌘↵") { model.act("submit") }.buttonStyle(Graphite(true)).disabled(!model.state.sendable)
                }
            }.padding(18).frame(maxWidth:820,alignment:.leading)
        }.frame(maxWidth:.infinity)
    }
}
