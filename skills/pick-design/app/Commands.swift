import SwiftUI

// Commands reuse the same Blood events as the toolbar. Search, arrow keys
// and Return work independently of the Mac's keyboard navigation preference.
struct ReviewAction {
    let title: String
    let perform: () -> Void
    init(_ title: String, _ perform: @escaping () -> Void) { self.title = title; self.perform = perform }
}

extension Studio {
    var results: [ReviewAction] {
        var list = [ReviewAction]()
        func add(_ title: String,_ name: String,_ i: Int = 0,_ value: String = "") {
            list.append(ReviewAction(title) { self.act(name,i,value) })
        }
        if p.modal == "jump" {
            for (i,q) in deck.questions.enumerated() {
                let prefix = q.section.isEmpty ? "" : q.section + " / "
                add("\(i+1).  " + prefix + q.title,"go",i)
            }
        } else if let draft = review.draft {
            if !draft.revision {
                add(draft.kind == "request" ? "Make a comment" : "Request a change","kind",0,draft.kind == "request" ? "comment" : "request")
                add("Apply to this screen","scope",0,"screen")
                if multi {
                    for (i,o) in q.options.enumerated() { add("Apply to " + o.label,"scope",i,"option") }
                }
                if p.row+1 < deck.questions.count { add("Transition to " + deck.questions[p.row+1].title,"scope",0,"transition") }
                add("Apply to whole flow","scope",0,"flow")
            }
            if !draft.text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty { add("Save feedback","store") }
            add("Discard draft","discard")
        } else if p.pin {
            list.append(ReviewAction("Place pin") { _ = self.key("enter") })
            add("Cancel pin","pin")
        } else if p.summary {
            if let row = state.rows.first(where: \.blocked) { add("Go to first item needing attention","go",row.index) }
            else {
                add(state.approval == "approved" ? "Approve designs" : "Approve with changes","outcome",0,state.approval)
                if state.rows.contains(where: \.unseen) { add("Toggle approval of unseen screens","ack") }
            }
            if let row = state.rows.first(where: \.unseen) { add("Go to first unseen screen","go",row.index) }
            add("Revise and show me again","outcome",0,"revise")
            add("Send feedback only","outcome",0,"feedback")
            add("Add flow feedback","flow")
            add("Manage flow feedback","manage")
            if state.sendable { add("Send review","submit") }
            add("Back to designs","summary")
        } else {
            add("Jump to screen","modal",0,"jump")
            add("Review summary","summary")
            add("Next screen","next")
            add("Previous screen","prev")
            add("Toggle sidebar","rail")
            if deck.linked == true { add("Toggle all screens / to review","filter") }
            add("Next flagged screen","flagged")
            if deck.questions.contains(where: \.changed) {
                add("Next updated screen","updates")
                add("Previous updated screen","updates",0,"back")
            }
            for item in state.tools {
                if item.action == "current" { add(item.title,"version",0,"current") }
                else { add(item.title,item.action,p.option) }
            }
            add("Add note","note")
            if !a.note.isEmpty { add("Edit earlier note","legacy") }
            for (i,f) in (q.history ?? []).enumerated() where state.previousPins.contains(i) {
                add("Show earlier pin · " + f.text,"prior",i)
            }
            for (scope,notes) in [("",a.feedback),("flow",review.feedback)] {
                for (i,f) in notes.enumerated() {
                    let label = (scope == "flow" ? "flow note" : "note") + " · " + f.text
                    if f.scope == "point" {
                        add("Show pin · " + f.text,"locate",i,"show")
                        add("Read pin · " + f.text,"locate",i)
                    }
                    add("Edit " + label,"edit",i,scope)
                    add("Remove " + label,"delete",i,scope)
                }
            }
            if choice.link != nil { list.append(ReviewAction("Open in Paper") { self.openPaper() }) }
            if choice.previous != nil {
                add("View original","version",0,"before")
                add("View updated","version",0,"current")
                add("Compare versions","version",0,"both")
            }
            if multi {
                for (i,o) in q.options.enumerated() {
                    add("Preview " + o.label,"preview",i)
                    if p.version != "before" { add((a.pick == o.id ? "Deselect " : "Select ") + o.label,"select",i) }
                }
                add("Show all alternatives","all",0,"split")
                for (key,title) in [("auto","Automatic"),("focus","Focus"),("split","Side by side"),("grid","Grid")] {
                    add("Layout · " + title,"layout",0,key)
                }
            }
            add("Sync zoom and pan","sync")
            if panes(layoutMode).count > 1 {
                list.append(ReviewAction("Focus next pane") { self.changePane(back:false) })
            }
            add("Distraction-free view","clean")
            for (key,title) in [("0","Fit"),("f","Fit width"),("z","Actual size"),("+","Zoom in"),("-","Zoom out")] {
                list.append(ReviewAction(title) { _ = self.key(key) })
            }
            list.append(ReviewAction("Zoom to 200%") { self.zoom(2) })
            if !assets.clock.starts.isEmpty {
                for (key,title) in [("k","Play or pause"),("s","Playback speed"),("{","Previous frame"),("}","Next frame"),("home","First frame"),("end","Last frame")] {
                    list.append(ReviewAction(title) { _ = self.key(key) })
                }
                list.append(ReviewAction("Replay") { self.assets.clock.play(replay:true) })
                add(state.layout.shouldAutoplay ? "Turn off autoplay" : "Turn on autoplay","autoplay",state.layout.shouldAutoplay ? 0 : 1)
                add(state.layout.looping ? "Turn off loop" : "Turn on loop","looping",state.layout.looping ? 0 : 1)
            }
            add("Save changes again","save")
        }
        if !hasDraft { add("Keyboard shortcuts","modal",0,"help") }
        return list.filter { query.isEmpty || $0.title.localizedCaseInsensitiveContains(query) }
    }
    func openPaper() {
        if let link = choice.link, let url = URL(string:link) { NSWorkspace.shared.open(url) }
    }
    func choose(_ item: ReviewAction) {
        act("escape")
        item.perform()
    }
    func moveCursor(_ dir: Int) { cursor = max(0,min(cursor+dir,results.count-1)) }
    func confirmAction() {
        let choices = results
        if choices.indices.contains(cursor) { choose(choices[cursor]) }
    }
}
