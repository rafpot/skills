import AppKit
import ImageIO
import SwiftUI

private struct Patch: Decodable {
    let x, y, w, h, size, blend: Int
}

private func decoded(_ bytes: Data) throws -> CGImage {
    let opts = [kCGImageSourceShouldCacheImmediately: true] as CFDictionary
    guard let source = CGImageSourceCreateWithData(bytes as CFData, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, opts) else {
        throw ReviewError("This frame couldn't be decoded.")
    }
    return image
}

// Blood supplies the dependency list for the requested frame. ImageIO only
// decodes the required rectangles. The compressed stream stays in memory.
final class Movie: @unchecked Sendable {
    private let handle: UInt64
    private let bytes: Data
    private let patches: [Patch]
    private let offsets: [Int]
    private let lock = NSLock()
    private let cache = NSCache<NSNumber, CGImage>()
    private var base: CGImage?
    let starts: [Double], duration: Double
    let width, height: Int
    init(_ bytes: Data, width: Int, height: Int) throws {
        guard let edge = bytes.firstIndex(of: 10), width > 0, height > 0 else { throw ReviewError("Missing animation index.") }
        let header = bytes.prefix(upTo: edge)
        let parts = try JSONDecoder().decode([Patch].self, from: header)
        var positions = [Int](), offset = edge + 1
        for f in parts {
            guard f.size > 0, f.size <= bytes.count - offset, f.w > 0, f.h > 0, f.x >= 0, f.y >= 0,
                  f.x <= width - f.w, f.y <= height - f.h else { throw ReviewError("Incomplete animation.") }
            positions.append(offset)
            offset += f.size
        }
        var timeline = [Double](repeating: 0, count: parts.count + 1)
        let key = header.withUnsafeBytes { pd_movie($0.bindMemory(to: UInt8.self).baseAddress, header.count, &timeline, parts.count+1) }
        guard key != 0 else { throw ReviewError("Invalid animation timing.") }
        handle = key
        self.width = width
        self.height = height
        self.bytes = bytes
        offsets = positions
        patches = parts
        duration = timeline.removeLast()
        starts = timeline
        cache.totalCostLimit = 56 * 1024 * 1024
        cache.countLimit = 5
    }
    deinit { pd_movie_close(handle) }
    func cached(at ms: Double) -> CGImage? {
        cache.object(forKey: NSNumber(value: pd_frame(starts, starts.count, ms)))
    }
    func image(at ms: Double) throws -> CGImage {
        let index = Int(pd_frame(starts, starts.count, ms))
        let key = NSNumber(value: index)
        if let image = cache.object(forKey: key) { return image }
        lock.lock()
        defer { lock.unlock() }
        if let image = cache.object(forKey: key) { return image }
        var plan = [Int64](repeating: 0, count: patches.count)
        let length = Int(pd_draw(handle, UInt64(index), &plan, patches.count))
        guard length > 0 else { throw ReviewError("Couldn't seek to frame.") }
        var context: CGContext?
        var output: CGImage?
        for code in plan.prefix(length) {
            try Task.checkCancellation()
            let i = Int(abs(code)) - 1
            let part = patches[i]
            let rect = CGRect(x: part.x, y: height - part.y - part.h, width: part.w, height: part.h)
            if code < 0 { context?.clear(rect); continue }
            let full = part.w == width && part.h == height
            let first = i == 0 ? base : nil
            let patch = try first ?? decoded(bytes.subdata(in: offsets[i]..<(offsets[i]+part.size)))
            if i == 0 && full { base = patch }
            if full && length == 1 { output = patch; break }
            if context == nil {
                let space = patch.colorSpace.flatMap { $0.model == .rgb ? $0 : nil } ?? CGColorSpace(name: CGColorSpace.sRGB)!
                context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                    space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            }
            context?.setBlendMode(part.blend == 0 ? .copy : .normal)
            context?.draw(patch, in: rect)
        }
        guard let image = output ?? context?.makeImage() else { throw ReviewError("Couldn't draw this frame.") }
        cache.setObject(image, forKey: key, cost: image.bytesPerRow * image.height)
        return image
    }
}

@MainActor
final class Playback: ObservableObject {
    @Published private(set) var images = [String:CGImage]()
    @Published private(set) var starts = [Double]()
    @Published private(set) var index = 0
    @Published private(set) var elapsed = 0.0
    @Published private(set) var playing = false
    @Published private(set) var rate = 1.0
    @Published private(set) var failure: String?
    private(set) var duration = 0.0
    private var tracks = [String:Movie]()
    // The ordinary frame cache can evict frame zero during a long clip.
    // Retain its existing image for the current screen, even across layouts.
    private var opening = [String:CGImage]()
    private var lastTick = 0.0
    private var timer: Timer?
    private var rendering: Task<Void,Never>?
    private var desired = 0
    private var revision = 0
    var preferences: Layout
    private var resumeOnLoad = false
    private var visible = true
    init(_ preferences: Layout) { self.preferences = preferences }
    private func cancelRender() {
        rendering?.cancel()
        revision += 1
        rendering = nil
    }
    func reset() {
        pause()
        cancelRender()
        opening.removeAll()
        tracks = [:]; images = [:]; starts = []
        desired = 0; index = 0; elapsed = 0; duration = 0; failure = nil
        resumeOnLoad = preferences.shouldAutoplay
    }
    func set(_ movies: [String:Movie]) {
        if tracks.keys.sorted() == movies.keys.sorted() { return }
        cancelRender()
        tracks = movies
        images = images.filter { movies[$0.key] != nil }
        starts = Set(movies.values.flatMap(\.starts)).sorted()
        duration = movies.values.map(\.duration).max() ?? 0
        if starts.isEmpty {
            // A still alternative can be between two animated ones.
            let resume = playing || resumeOnLoad
            pause()
            resumeOnLoad = resume
            desired = 0; index = 0
            return
        }
        elapsed = pd_time(elapsed, duration, preferences.looping && (playing || resumeOnLoad))
        failure = nil
        render(force: true)
        if resumeOnLoad && elapsed < duration { start() }
        resumeOnLoad = false
    }
    func seek(_ frame: Int) {
        guard !starts.isEmpty else { return }
        pause()
        elapsed = starts[max(0, min(frame, starts.count - 1))]
        render()
    }
    func step(_ delta: Int) { seek(desired + delta) }
    func speed() {
        let rates = [1.0,2,4,0.25,0.5]
        rate = rates[((rates.firstIndex(of: rate) ?? 0)+1)%rates.count]
    }
    func pause() {
        resumeOnLoad = false
        timer?.invalidate()
        timer = nil
        playing = false
    }
    func toggle() { if playing { pause() } else { play() } }
    func play(replay: Bool = false) {
        guard !starts.isEmpty else { return }
        pause()
        if replay || desired == starts.count - 1 { seek(0) }
        start()
    }
    private func start() {
        playing = true
        schedule()
    }
    // A looping review shouldn't decode frames while its window is hidden.
    // Preserve the play/pause choice and pick up at exactly the same time.
    func setVisible(_ value: Bool) {
        guard visible != value else { return }
        visible = value
        timer?.invalidate()
        timer = nil
        if playing { schedule() }
    }
    private func schedule() {
        guard visible, timer == nil else { return }
        lastTick = ProcessInfo.processInfo.systemUptime
        let ticker = Timer(timeInterval: 1/60, repeats: true) { [weak self] timer in
            MainActor.assumeIsolated {
                guard let self else { timer.invalidate(); return }
                let now = ProcessInfo.processInfo.systemUptime
                let time = self.elapsed + (now - self.lastTick)*1000*self.rate
                self.elapsed = pd_time(time, self.duration, self.preferences.looping)
                self.lastTick = now
                self.render()
                if self.elapsed >= self.duration { self.pause() }
            }
        }
        timer = ticker
        RunLoop.main.add(ticker, forMode: .common)
    }
    private func render(force: Bool = false) {
        let next = Int(pd_frame(starts, starts.count, elapsed))
        if !force && next == desired { return }
        desired = next
        let group = tracks, generation = revision
        let hot = next == 0 ? opening.filter { group[$0.key] != nil } : group.compactMapValues { $0.cached(at: elapsed) }
        if hot.count == group.count {
            // Never let a delayed last frame overwrite a loop or a replay.
            if rendering != nil { cancelRender() }
            images = hot
            index = next
            return
        }
        if rendering != nil { return }
        rendering = Task {
            defer { if generation == revision { rendering = nil } }
            repeat {
                guard generation == revision, !Task.isCancelled, starts.indices.contains(desired) else { return }
                let wanted = desired
                let time = starts[wanted]
                do {
                    let ready = try await withThrowingTaskGroup(of: (String,CGImage).self) { tasks in
                        for (path,movie) in group { tasks.addTask { (path, try movie.image(at: time)) } }
                        var output = [String:CGImage]()
                        for try await (key,im) in tasks { output[key] = im }
                        return output
                    }
                    guard revision == generation else { return }
                    if wanted == 0 { opening.merge(ready) { _, new in new } }
                    if wanted == desired || (playing && wanted < desired) { images = ready; index = wanted }
                } catch {
                    if revision == generation { pause(); failure = error.localizedDescription }
                    return
                }
                if wanted == desired { return }
            } while !Task.isCancelled
        }
    }
}

// ImageIO has to unpack the source even for a tiny preview. Each worker
// processes one image at a time off the main actor.
private actor ThumbnailDecoder {
    func resize(_ data: Data) -> CGImage? {
        guard !Task.isCancelled,
              let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: 144,
            kCGImageSourceShouldCacheImmediately: true
        ] as CFDictionary)
    }
}

// Posters, thumbnails and movies are scoped to a review window, never written to disk.
@MainActor
final class Assets: ObservableObject {
    let server: LocalReview
    let clock: Playback
    private let thumbnails = NSCache<NSString, CGImage>()
    // Share a small worker pool across windows, never the review data.
    private static let decoders = (0..<3).map { _ in ThumbnailDecoder() }
    private static var nextDecoder = 0
    @Published var posters = [String:CGImage]()
    @Published var loading = false
    @Published var failure: String?
    private var movies = [String:Movie]()
    private var waiting = [String:Task<CGImage,Error>]()
    private var clips = [String:Task<Movie,Error>]()
    private var visible = Set<String>()
    private var request: Task<Void,Never>?
    private var preparing: Task<Void,Never>?
    private var row = -1
    init(_ server: LocalReview, preferences: Layout) {
        self.server = server
        clock = Playback(preferences)
        thumbnails.totalCostLimit = 12 * 1024 * 1024
        thumbnails.countLimit = 192
    }
    func cachedThumbnail(_ key: String) -> CGImage? {
        thumbnails.object(forKey: key as NSString)
    }
    func thumbnail(_ key: String) async -> CGImage? {
        if let image = cachedThumbnail(key) { return image }
        guard !Task.isCancelled, let data = try? await server.get(key), !Task.isCancelled else { return nil }
        let decoder = Self.decoders[Self.nextDecoder]
        Self.nextDecoder = (Self.nextDecoder + 1) % Self.decoders.count
        guard let image = await decoder.resize(data) else { return nil }
        thumbnails.setObject(image, forKey: key as NSString, cost: image.bytesPerRow * image.height)
        return image
    }
    func poster(_ design: Design) async throws -> CGImage {
        let key = design.imageUrl
        if let image = posters[key] { return image }
        if let task = waiting[key] { return try await task.value }
        let load = Task.detached(priority: .userInitiated) { [server] in try await decoded(server.get(key)) }
        waiting[key] = load
        defer { waiting[key] = nil }
        let image = try await load.value
        if posters.count >= 10, let old = posters.keys.first(where: { !visible.contains($0) }) { posters[old] = nil }
        posters[key] = image
        return image
    }
    private func prepareClip(_ design: Design, poster: CGImage) {
        let key = design.imageUrl
        guard let url = design.animationUrl, movies[key] == nil, clips[key] == nil else { return }
        clips[key] = Task.detached(priority: .userInitiated) { [server] in
            try await Movie(server.get(url), width: poster.width, height: poster.height)
        }
    }
    // Prime at most three neighbours on this screen after the visible view
    // is ready. Share the in-flight request if the reviewer moves there first.
    private func prime(_ alternatives: [Design]) {
        preparing?.cancel()
        let nearby = alternatives.filter { !visible.contains($0.imageUrl) }.prefix(3)
        preparing = Task(priority:.utility) {
            for design in nearby {
                guard !Task.isCancelled, let image = try? await poster(design), !Task.isCancelled else { return }
                prepareClip(design,poster:image)
                guard let task = clips[design.imageUrl] else { continue }
                let _ = await task.result
            }
        }
    }
    func show(_ designs: [Design], alternatives: [Design], row: Int, seen: @escaping () -> Void) {
        let paths = Set(designs.map(\.imageUrl))
        guard self.row != row || visible != paths || failure != nil else { return }
        if self.row != row {
            clock.reset()
            movies.removeAll()
            clips.values.forEach { $0.cancel() }
            clips.removeAll()
            self.row = row
        }
        visible = paths
        request?.cancel()
        preparing?.cancel()
        failure = nil
        let ready = movies.filter { paths.contains($0.key) }
        if designs.allSatisfy({ posters[$0.imageUrl] != nil && ($0.animationUrl == nil || ready[$0.imageUrl] != nil) }) {
            clock.set(ready)
            loading = false
            // onChange is evaluating the view. Defer only the read receipt.
            request = Task { if !Task.isCancelled { seen(); prime(alternatives) } }
            return
        }
        loading = true
        request = Task {
            do {
                try Task.checkCancellation()
                // Load independent posters together so opening a grid costs one round trip.
                let pending = designs.map { design in Task { try await self.poster(design) } }
                for (design,task) in zip(designs,pending) {
                    let image = try await task.value
                    try Task.checkCancellation()
                    prepareClip(design,poster:image)
                }
                var group = [String:Movie]()
                for d in designs where d.animationUrl != nil {
                    let id = d.imageUrl
                    if let task = clips[id] {
                        let movie = try await task.value
                        try Task.checkCancellation()
                        movies[id] = movie
                        clips[id] = nil
                    }
                    group[id] = movies[id]
                }
                try Task.checkCancellation()
                clock.set(group)
                loading = false
                seen()
                prime(alternatives)
            } catch {
                if !Task.isCancelled {
                    failure = error.localizedDescription
                    clips.removeAll()
                    loading = false
                }
            }
        }
    }
    func stop() {
        preparing?.cancel()
        request?.cancel()
        clips.values.forEach { $0.cancel() }
        waiting.values.forEach { $0.cancel() }
        clock.reset()
    }
}
