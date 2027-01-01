import AppKit
import SwiftUI

// This boundary carries commands + view state. Pixels never pass through JSON.
struct Design: Decodable {
    let imageUrl: String
    let animationUrl: String?
    let scale: Double
    let width, height: Double?
}
struct Alternative: Decodable {
    let id, label, cost, rationale: String
    let recommended: Bool
    let link: String?
    let previous: Design?
    let imageUrl: String
    let animationUrl: String?
    let scale: Double
    let width, height: Double?
    var design: Design { Design(imageUrl: imageUrl, animationUrl: animationUrl, scale: scale, width: width, height: height) }
}
struct Earlier: Decodable {
    let kind, text, scope: String
    let optionLabel, toTitle, to: String?
    let x, y: Double?
}
struct Question: Decodable {
    let id, title, context, section: String
    let options: [Alternative]
    let changed: Bool
    let previousFeedback: [String]
    let history: [Earlier]?
}
struct Deck: Decodable {
    let title, from: String
    let questions: [Question]
    let linked: Bool?
    let flowHistory: [Earlier]?
}
struct Initial: Decodable { let deck: Deck }
struct Note: Codable {
    let id, text, scope, kind: String
    let optionId, to, screenId: String?
    let x, y: Double?
    let revision: Bool
}
struct Decision: Codable {
    let id, note, decision: String
    let seen, flagged, carried: Bool
    let pick: String?
    let feedback: [Note]
}
struct Meta: Codable {
    let currentId, outcome: String
    let fullFlow, acknowledgeUnseen: Bool
    let draft: Note?
    let feedback: [Note]
}
struct Sheet: Codable {
    let answers: [Decision]
    let review: Meta
}
struct Layout: Codable {
    let layout: String
    let sidebar, sync: Bool
    let autoplay: Bool?
    let looping: Bool
    @MainActor var shouldAutoplay: Bool {
        autoplay ?? !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    }
}
struct Panel: Decodable {
    let row, option: Int
    let layout, version, marker, modal: String
    let clean, notes, pin, summary, reveal, save, preferences, send: Bool
    let prior: Int?
    let px, py: Double
}
struct Row: Decodable {
    let index: Int
    let status: String
    let visible, blocked, unseen, requests: Bool
    let selected: Int?
}
struct Control: Decodable { let action, title, symbol, key: String; let on, compact: Bool }
struct Shortcut: Decodable { let keys, action: String }
struct SceneState: Decodable {
    let sheet: Sheet
    let layout: Layout
    let panel: Panel
    let rows: [Row]
    let approval: String
    let sendable: Bool
    let previousPins: [Int]
    let tools: [Control], help: [Shortcut]
}
struct Command: Codable {
    var name: String
    var value = ""
    var index = 0
    var x = 0.0
    var y = 0.0
    var uuid = UUID().uuidString
}

struct ReviewError: LocalizedError {
    let errorDescription: String?
    init(_ s: String) { errorDescription = s }
}

final class Engine {
    private let handle: UInt64
    let deck: Deck
    private(set) var payload = Data()
    init(_ data: Data) throws {
        deck = try JSONDecoder().decode(Initial.self, from: data).deck
        handle = data.withUnsafeBytes { pd_open($0.bindMemory(to: UInt8.self).baseAddress, data.count) }
        guard handle != 0 else { throw ReviewError("Couldn't open the review data.") }
    }
    deinit { pd_close(handle) }

    func update(_ event: Command? = nil) throws -> SceneState {
        var size: UInt64
        if let event {
            let data = try JSONEncoder().encode(event)
            size = data.withUnsafeBytes { pd_dispatch(handle, $0.bindMemory(to: UInt8.self).baseAddress, data.count) }
        } else { size = pd_copy(handle, nil, 0) }
        guard size > 0 else { throw ReviewError("Couldn't read the review state.") }
        var buffer = Data(count: Int(size))
        let written = buffer.withUnsafeMutableBytes { pd_copy(handle, $0.bindMemory(to: UInt8.self).baseAddress, Int(size)) }
        guard written == size else { throw ReviewError("Couldn't copy the review state.") }
        let scene = try JSONDecoder().decode(SceneState.self, from: buffer)
        // Use the original Blood JSON so explicit null picks survive the wire.
        if scene.panel.save || scene.panel.send || payload.isEmpty {
            guard let doc = try JSONSerialization.jsonObject(with: buffer) as? [String:Any], let sheet = doc["sheet"] else { throw ReviewError("Missing answers.") }
            payload = try JSONSerialization.data(withJSONObject: sheet)
        }
        return scene
    }
}

// The manifest is the only source of authority for this local session.
final class LocalReview: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    let url: URL
    let port: Int
    private let token: String
    private lazy var client = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
    init(_ url: URL) throws {
        guard let port = url.port, isLocalSessionURL(url, port: port),
              let token = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "token" })?.value, !token.isEmpty else {
            throw ReviewError("Invalid session address.")
        }
        self.url = url
        self.port = port
        self.token = token
    }
    func finish() { client.finishTasksAndInvalidate() }
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) { completionHandler(nil) }
    func get(_ path: String, body: Data? = nil) async throws -> Data {
        guard let target = URL(string: path, relativeTo: url)?.absoluteURL, isLocalSessionURL(target, port: port) else {
            throw ReviewError("Invalid review resource.")
        }
        var request = URLRequest(url: target)
        request.setValue(token, forHTTPHeaderField: "X-Review-Token")
        if let body {
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await client.data(for: request)
        guard let status = response as? HTTPURLResponse, status.statusCode == 200 else {
            let reason = (try? JSONSerialization.jsonObject(with: data) as? [String:Any])?["error"] as? String
            throw ReviewError(reason ?? "The review server declined this request.")
        }
        return data
    }
}
