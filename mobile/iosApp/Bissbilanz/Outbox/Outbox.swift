import Foundation
import Observation
import UIKit

typealias OutboxAnswer = @MainActor () -> Void

/// Knows how one kind of item reaches the server.
@MainActor
protocol OutboxSender: AnyObject {
    func sends(_ payload: OutboxPayload) -> Bool

    /// Sends `item` and returns what to do with the answer, which is left out
    /// when the item was taken back meanwhile.
    func send(_ item: OutboxItem) async throws -> OutboxAnswer

    /// Why the server does not take the item, or nil while the same request can
    /// still go through. `isLast` when it has failed too often for the server
    /// to be the reason.
    func refusal(of item: OutboxItem, after error: Error, isLast: Bool) -> OutboxRefusal?

    /// The item was refused, and nobody was waiting for the answer.
    func refusedLate(_ item: OutboxItem)
}

enum OutboxOutcome: Equatable {
    case sent
    /// Kept on the device; it goes out by itself.
    case waiting
    case refused(OutboxRefusal)
}

/// Lets one caller wait until somebody says that it is over.
@MainActor
final class OneShot {
    private var isFinished = false
    private var waiting: CheckedContinuation<Void, Never>?

    func finish() {
        isFinished = true
        waiting?.resume()
        waiting = nil
    }

    func wait() async {
        guard !isFinished else { return }
        await withCheckedContinuation { continuation in
            waiting = continuation
        }
    }
}

/// What the user sent to the assistant and the server does not have yet: chat
/// messages, meals, replies and changes to tasks. Every item is stored on the
/// device before it goes out and stays until the server took it, through an
/// outage of any length and the end of the app. The sync queue goes first, so
/// the assistant sees the diary the user wrote about.
@MainActor
@Observable
final class Outbox {
    nonisolated static let answerLimit: TimeInterval = 8
    /// An item older than this did not go out when it was written.
    nonisolated static let lateAfter: TimeInterval = 60
    nonisolated static let syncFirstLimit: TimeInterval = 5
    nonisolated static let syncFirstLimitLate: TimeInterval = 60
    nonisolated static let maxServerErrors = 5
    nonisolated static let maxWait: TimeInterval = 3600
    /// Well within the day after which the server deletes an upload nothing
    /// refers to.
    nonisolated static let uploadsKept: TimeInterval = 3600

    /// Oldest first.
    private(set) var items: [OutboxItem] = []

    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    let connectivity: ConnectivityMonitor
    private let disk: OutboxDisk
    private let legacyRoot: URL
    private let now: () -> Date

    /// Uploads what waits in the sync queue.
    @ObservationIgnored var prepareToSend: (@MainActor () async -> Void)?

    @ObservationIgnored private var senders: [any OutboxSender] = []
    /// The photos of items that show them or may hand them on.
    @ObservationIgnored private var pictures: [String: [UIImage]] = [:]
    /// Photos picked a moment ago, until they are encoded.
    @ObservationIgnored private var fresh: [String: [UIImage]] = [:]
    /// Encoded photos there was no room for on the device. They go out from here.
    @ObservationIgnored private var unsaved: [String: [Data]] = [:]
    @ObservationIgnored private var loading: Task<Void, Never>?
    @ObservationIgnored private var isLoaded = false
    /// The end of a chain: writes of one item never overtake each other.
    @ObservationIgnored private var storing: Task<Void, Never>?
    @ObservationIgnored private var lanes: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var timer: Task<Void, Never>?
    @ObservationIgnored private var waiters: [String: OneShot] = [:]
    @ObservationIgnored private var grants: [UUID: UIBackgroundTaskIdentifier] = [:]
    /// Bumped by `clear`: work that started for another account drops its result.
    @ObservationIgnored private var session = 0

    init(
        api: BissbilanzAPI,
        appMode: AppModeManager,
        connectivity: ConnectivityMonitor,
        disk: OutboxDisk = OutboxDisk(),
        legacyRoot: URL = AiTaskUploadDisk.defaultRoot,
        now: @escaping () -> Date = { Date() }
    ) {
        self.api = api
        self.appMode = appMode
        self.connectivity = connectivity
        self.disk = disk
        self.legacyRoot = legacyRoot
        self.now = now
        connectivity.addOnlineListener { [weak self] online in
            self?.connectivityChanged(online)
        }
    }

    func handle(_ sender: any OutboxSender) {
        senders.append(sender)
    }

    /// Loads what earlier runs of the app left and sends it. Called again, it
    /// only tries what waits now.
    func start() {
        guard loading == nil else {
            retryNow()
            return
        }
        loading = Task { [weak self] in
            await self?.load()
        }
    }

    private struct StoredItem: Sendable {
        let item: OutboxItem
        let photos: [Data]
    }

    private func load() async {
        let disk = self.disk
        let legacyRoot = self.legacyRoot
        let session = self.session
        let stored = await Task.detached(priority: .userInitiated) { () -> [StoredItem] in
            disk.adoptMeals(from: legacyRoot)
            return disk.loadAll().map { item in
                let photos = Self.showsPhotos(item.payload) ? disk.photos(of: item.id, count: item.photoCount) : []
                return StoredItem(item: item, photos: photos)
            }
        }.value
        isLoaded = true
        guard session == self.session else { return }
        for entry in stored where !entry.photos.isEmpty {
            pictures[entry.item.id] = entry.photos.compactMap { UIImage(data: $0) }
        }
        let known = Set(items.map(\.id))
        let earlier = stored.map(\.item).filter { !known.contains($0.id) }
        update { $0 = earlier + $0 }
        drainAll()
    }

    /// A meal only shows how many it has.
    private nonisolated static func showsPhotos(_ payload: OutboxPayload) -> Bool {
        if case .aiMeal = payload { return false }
        return true
    }

    func find(_ id: String) -> OutboxItem? {
        items.first { $0.id == id }
    }

    func images(of id: String) -> [UIImage] {
        pictures[id] ?? []
    }

    /// Keeps `payload` on the device and sends it behind the items already in
    /// its lane.
    @discardableResult
    func submit(
        lane: String,
        payload: OutboxPayload,
        images: [UIImage] = [],
        id: String = UUID().uuidString,
        isAwaited: Bool = false
    ) -> OutboxItem {
        if !images.isEmpty {
            fresh[id] = images
            pictures[id] = images
        }
        var item = OutboxItem(
            id: id, lane: lane, createdAt: now(), payload: payload, photoCount: images.count, key: id
        )
        item.isAwaited = isAwaited
        update { $0.append(item) }
        persist(id)
        drain(lane)
        return find(id) ?? item
    }

    /// Like `submit`, for a caller that shows the outcome itself: it gets the
    /// answer, or `.waiting` when there is none within `limit`.
    func submitAndWait(
        lane: String,
        payload: OutboxPayload,
        images: [UIImage] = [],
        limit: TimeInterval = Outbox.answerLimit
    ) async -> OutboxOutcome {
        let id = submit(lane: lane, payload: payload, images: images, isAwaited: true).id
        if find(id)?.phase == .sending {
            let waiter = OneShot()
            waiters[id] = waiter
            let limitTimer = Task {
                try? await Task.sleep(for: .seconds(limit))
                waiter.finish()
            }
            await waiter.wait()
            limitTimer.cancel()
            waiters[id] = nil
        }
        guard let item = find(id) else { return .sent }
        guard let refusal = item.refusal else {
            change(id) { $0.isAwaited = false }
            return .waiting
        }
        remove([id])
        return .refused(refusal)
    }

    /// Sends a refused item again, in its old place. The server repeats its
    /// answer for a known key, so it gets a new one.
    func retry(_ id: String) {
        guard let item = find(id), item.refusal != nil else { return }
        change(id) { item in
            item.key = UUID().uuidString
            item.refusal = nil
            item.uploaded = nil
            item.attempts = 0
            item.serverErrors = 0
        }
        persist(id)
        drain(item.lane)
    }

    /// Takes items back. One that is on its way may still arrive; its answer
    /// is ignored.
    func remove(_ ids: [String]) {
        let gone = items.filter { ids.contains($0.id) }
        guard !gone.isEmpty else { return }
        update { items in
            items.removeAll { ids.contains($0.id) }
        }
        for item in gone {
            pictures[item.id] = nil
            persist(item.id)
        }
        for lane in Set(gone.map(\.lane)) {
            drain(lane)
        }
    }

    /// Stores what a sender has done so far, for the next attempt.
    func revise(_ id: String, _ payload: OutboxPayload) {
        change(id) { $0.payload = payload }
        persist(id)
    }

    /// Tries everything that waits now: the connection is back, or the user is
    /// looking.
    func retryNow() {
        update { items in
            for index in items.indices {
                items[index].nextAttemptAt = nil
            }
        }
        drainAll()
    }

    /// `start`, and returns once everything was tried or the caller is cancelled.
    func sendEverything() async {
        start()
        while !isLoaded || !lanes.isEmpty {
            if Task.isCancelled { return }
            try? await Task.sleep(for: .milliseconds(100))
        }
    }

    /// Sign-out and account switches: nothing of one account is sent under the
    /// next.
    func clear() {
        session += 1
        timer?.cancel()
        for lane in lanes.values {
            lane.cancel()
        }
        lanes = [:]
        pictures = [:]
        fresh = [:]
        unsaved = [:]
        update { $0 = [] }
        let disk = self.disk
        let previous = storing
        let loading = self.loading
        storing = Task {
            await loading?.value
            await previous?.value
            await Task.detached(priority: .userInitiated) { disk.clear() }.value
        }
    }

    /// Everything is on the device, so tests can read it there.
    func settleStorage() async {
        await storing?.value
    }

    // MARK: - Photos

    /// The names of the item's photos on the server, uploaded now unless an
    /// earlier attempt just did that.
    func photoNames(for item: OutboxItem) async throws -> [String] {
        guard item.photoCount > 0 else { return [] }
        if let uploaded = item.uploaded, now().timeIntervalSince(uploaded.at) < Self.uploadsKept {
            return uploaded.names
        }
        let photos = await photoData(of: item.id)
        guard !photos.isEmpty else { return [] }
        let names = try await api.uploadAiTaskPhotos(
            photos.enumerated().map { (data: $0.element, filename: "photo_\($0.offset).jpg") }
        )
        let uploaded = UploadedPhotos(names: names, at: now())
        change(item.id) { $0.uploaded = uploaded }
        persist(item.id)
        return names
    }

    private func photoData(of id: String) async -> [Data] {
        await storing?.value
        if let unsaved = unsaved[id] { return unsaved }
        guard let count = find(id)?.photoCount else { return [] }
        let disk = self.disk
        return await Task.detached(priority: .userInitiated) { disk.photos(of: id, count: count) }.value
    }

    // MARK: - State

    private func update(_ change: (inout [OutboxItem]) -> Void) {
        var next = items
        change(&next)
        next = Self.withPhases(next, isOnline: connectivity.isOnline)
        if next != items {
            items = next
        }
        for (id, waiter) in waiters where find(id)?.phase != .sending {
            waiter.finish()
        }
    }

    private func change(_ id: String, _ change: (inout OutboxItem) -> Void) {
        update { items in
            guard let index = items.firstIndex(where: { $0.id == id }) else { return }
            change(&items[index])
        }
    }

    /// An item not tried yet that follows one on its way is as good as on its way.
    nonisolated static func withPhases(_ items: [OutboxItem], isOnline: Bool) -> [OutboxItem] {
        var blocked: Set<String> = []
        var result = items
        for index in result.indices {
            let item = result[index]
            let phase: OutboxPhase
            if item.refusal != nil {
                phase = .refused
            } else if item.inFlight || (item.attempts == 0 && isOnline && !blocked.contains(item.lane)) {
                phase = .sending
            } else {
                phase = .waiting
            }
            result[index].phase = phase
            if phase == .waiting || (phase == .refused && item.payload.holdsLane) {
                blocked.insert(item.lane)
            }
        }
        return result
    }

    private func connectivityChanged(_ online: Bool) {
        update { _ in }
        if online {
            retryNow()
        }
    }

    // MARK: - Storage

    /// Brings the disk in line with what is in memory.
    private func persist(_ id: String) {
        let previous = storing
        let loading = self.loading
        storing = Task { [weak self] in
            await loading?.value
            await previous?.value
            await self?.store(id)
        }
    }

    /// An item there is no room for still goes out now.
    private func store(_ id: String) async {
        if let images = fresh.removeValue(forKey: id) {
            await encode(images, of: id)
        }
        let disk = self.disk
        guard let item = find(id) else {
            unsaved[id] = nil
            await Task.detached(priority: .utility) { disk.remove(id) }.value
            return
        }
        let photos = unsaved[id]
        do {
            try await Task.detached(priority: .userInitiated) { try disk.save(item, photos: photos) }.value
            unsaved[id] = nil
        } catch {
            ErrorReporter.capture(error, context: ["op": "storeOutboxItem"])
        }
    }

    /// JPEG encoding of a few 48MP captures is a visible main-thread hang.
    private func encode(_ images: [UIImage], of id: String) async {
        let maxDimension = AiTaskLimits.photoMaxDimension
        let quality = AiTaskLimits.photoJPEGQuality
        let encoded: [Data] = await Task.detached(priority: .userInitiated) {
            images.compactMap { $0.downscaledJPEGData(maxDimension: maxDimension, quality: quality) }
        }.value
        guard let item = find(id) else { return }
        unsaved[id] = encoded
        pictures[id] = Self.showsPhotos(item.payload) ? encoded.compactMap { UIImage(data: $0) } : nil
        guard encoded.count != images.count else { return }
        change(id) { $0.photoCount = encoded.count }
        ErrorReporter.captureWarning("Photos dropped while encoding", context: [
            "kind": item.payload.kind,
            "picked": images.count,
            "encoded": encoded.count,
        ])
    }

    // MARK: - Sending

    private func drainAll() {
        for lane in Set(items.map(\.lane)) {
            drain(lane)
        }
    }

    private func drain(_ lane: String) {
        guard isLoaded, lanes[lane] == nil, next(in: lane) != nil else { return }
        let session = self.session
        lanes[lane] = Task { [weak self] in
            await self?.run(lane, session: session)
        }
    }

    private func sender(for payload: OutboxPayload) -> (any OutboxSender)? {
        senders.first { $0.sends(payload) }
    }

    /// The item of `lane` that goes next; nil while the lane waits or is empty.
    private func next(in lane: String) -> OutboxItem? {
        guard connectivity.isOnline, !appMode.isLocal else { return nil }
        let head = items.first { item in
            item.lane == lane && (item.refusal == nil || item.payload.holdsLane)
        }
        guard let item = head, item.refusal == nil, !item.inFlight, sender(for: item.payload) != nil else { return nil }
        if let notBefore = item.nextAttemptAt, notBefore > now() { return nil }
        return item
    }

    private func run(_ lane: String, session: Int) async {
        // Keeps going for the seconds iOS grants after the user leaves the app.
        let grant = UUID()
        grants[grant] = UIApplication.shared.beginBackgroundTask(withName: "outbox") { [weak self] in
            self?.endGrant(grant)
        }
        defer { endGrant(grant) }
        while session == self.session, let item = next(in: lane), let handler = sender(for: item.payload) {
            change(item.id) { claimed in
                claimed.inFlight = true
                claimed.attempts += 1
            }
            persist(item.id)
            await attempt(item.id, sender: handler, session: session)
        }
        guard session == self.session else { return }
        lanes[lane] = nil
        scheduleNext()
    }

    private func endGrant(_ grant: UUID) {
        guard let token = grants.removeValue(forKey: grant) else { return }
        UIApplication.shared.endBackgroundTask(token)
    }

    private func attempt(_ id: String, sender: any OutboxSender, session: Int) async {
        guard let claimed = find(id) else { return }
        await storing?.value
        if let prepareToSend {
            await Self.wait(atMost: isLate(claimed) ? Self.syncFirstLimitLate : Self.syncFirstLimit, for: prepareToSend)
        }
        guard session == self.session, let item = find(id) else { return }
        do {
            let answer = try await sender.send(item)
            guard session == self.session, find(id) != nil else { return }
            answer()
            remove([id])
        } catch {
            guard session == self.session else { return }
            await failed(id, sender: sender, error: error, session: session)
        }
    }

    func isLate(_ item: OutboxItem) -> Bool {
        now().timeIntervalSince(item.createdAt) > Self.lateAfter
    }

    /// Runs `work`, and goes on without it after `limit` seconds.
    static func wait(atMost limit: TimeInterval, for work: @escaping @MainActor () async -> Void) async {
        let done = OneShot()
        Task {
            await work()
            done.finish()
        }
        let timer = Task {
            try? await Task.sleep(for: .seconds(limit))
            done.finish()
        }
        await done.wait()
        timer.cancel()
    }

    private func failed(_ id: String, sender: any OutboxSender, error: Error, session: Int) async {
        guard let item = find(id) else { return }
        let serverErrors = item.serverErrors + (Outage.isOutage(error) ? 0 : 1)
        var refusal = sender.refusal(of: item, after: error, isLast: false)
        if refusal == nil, serverErrors >= Self.maxServerErrors, await api.serverAnswers() {
            refusal = sender.refusal(of: item, after: error, isLast: true)
        }
        guard session == self.session, find(id) != nil else { return }
        ErrorReporter.addBreadcrumb("Outbox item not sent", category: "outbox", data: [
            "kind": item.payload.kind,
            "attempt": item.attempts,
            "reason": ErrorReporter.reason(for: error),
            "refusal": refusal?.code ?? "none",
        ])
        let wait = min(Outage.retryAfter(of: error) ?? Self.backoff(attempts: item.attempts), Self.maxWait)
        let nextAttemptAt = now().addingTimeInterval(wait)
        change(id) { failed in
            failed.inFlight = false
            failed.serverErrors = serverErrors
            failed.refusal = refusal
            failed.nextAttemptAt = refusal == nil ? nextAttemptAt : nil
        }
        persist(id)
        if refusal != nil, let refused = find(id), !refused.isAwaited {
            sender.refusedLate(refused)
        }
    }

    /// 5 s, then doubling up to a minute.
    nonisolated static func backoff(attempts: Int) -> TimeInterval {
        min(60, 5 * pow(2, Double(max(0, min(attempts, 5) - 1))))
    }

    private func scheduleNext() {
        timer?.cancel()
        guard connectivity.isOnline else { return }
        let current = now()
        let waiting = items.compactMap { $0.refusal == nil ? $0.nextAttemptAt : nil }
        guard let due = waiting.filter({ $0 > current }).min() else { return }
        let wait = due.timeIntervalSince(current) + 0.05
        timer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(wait))
            guard !Task.isCancelled, let self else { return }
            drainAll()
            scheduleNext()
        }
    }
}
