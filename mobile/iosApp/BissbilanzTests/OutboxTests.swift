@testable import Bissbilanz
import Foundation
import Testing
import UIKit

/// Takes every item and answers as the test says.
@MainActor
private final class RecordingSender: OutboxSender {
    static let refusedCode = "refused"

    var sent: [OutboxItem] = []
    var answered: [String] = []
    var late: [String] = []
    /// What the next attempts end with, before the server takes items.
    var failures: [Error] = []
    /// What every attempt of a lane ends with.
    var broken: [String: Error] = [:]
    var delay: Duration?

    func sends(_: OutboxPayload) -> Bool {
        true
    }

    func send(_ item: OutboxItem) async throws -> OutboxAnswer {
        sent.append(item)
        if let delay {
            try await Task.sleep(for: delay)
        }
        if let failure = broken[item.lane] {
            throw failure
        }
        if !failures.isEmpty {
            throw failures.removeFirst()
        }
        return { [weak self] in self?.answered.append(item.id) }
    }

    func refusal(of _: OutboxItem, after error: Error, isLast: Bool) -> OutboxRefusal? {
        guard !Outage.isOutage(error) else { return nil }
        if case APIError.badRequest = error { return OutboxRefusal(code: Self.refusedCode, status: 400) }
        return isLast ? OutboxRefusal(code: Self.refusedCode) : nil
    }

    func refusedLate(_ item: OutboxItem) {
        late.append(item.id)
    }
}

@Suite("Outbox")
@MainActor
struct OutboxTests {
    private nonisolated static let offline = APIError.networkError(URLError(.notConnectedToInternet))
    private nonisolated static let healthPath = "/api/health"

    private nonisolated static func rename(_ title: String) -> OutboxPayload {
        .chatRename(conversationId: "c1", title: title)
    }

    private nonisolated static func message(_ text: String) -> OutboxPayload {
        .chatMessage(OutboxChatMessage(
            messageId: text, conversationId: "c1", text: text,
            context: ChatMessageContext(date: "2026-11-18", timezone: "Europe/Zurich", locale: "de"),
            createsConversation: false, isRetry: false
        ))
    }

    private static func photo() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4)).image { context in
            UIColor.orange.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
        }
    }

    private static func outbox(_ harness: RepositoryHarness, _ sender: RecordingSender) -> Outbox {
        let outbox = harness.makeOutbox()
        outbox.handle(sender)
        return outbox
    }

    // MARK: - On the device

    @Test("What could not be sent is there again after a restart, photos included")
    func survivesRestart() async throws {
        let harness = try RepositoryHarness(online: false)
        let first = Self.outbox(harness, RecordingSender())
        first.submit(lane: "a", payload: Self.message("Hello"), images: [Self.photo()], id: "m1")
        first.submit(lane: "a", payload: Self.rename("Lunch"), id: "r1")
        await first.settleStorage()

        let second = Self.outbox(harness, RecordingSender())
        await harness.waitUntil { second.items.count == 2 }

        #expect(second.items.map(\.id) == ["m1", "r1"])
        #expect(second.items.map(\.payload) == [Self.message("Hello"), Self.rename("Lunch")])
        #expect(second.items.allSatisfy { $0.phase == .waiting })
        #expect(second.images(of: "m1").count == 1)
    }

    @Test("Every kind of item reads back as it was written")
    func payloadsRoundTrip() throws {
        let payloads: [OutboxPayload] = [
            Self.message("Hello"),
            Self.rename("Lunch"),
            .chatRename(conversationId: "c1", title: nil),
            .chatDelete(conversationId: "c1"),
            .aiMeal(OutboxMeal(date: "2026-11-18", description: "Soup", mealType: "Lunch", eatenAt: nil)),
            .aiReply(OutboxReply(taskId: "t1", text: "200 g", baseline: ["m0"])),
            .aiChange(taskId: "t1", change: .dismiss),
            .aiChange(taskId: "t1", change: .delete),
            .aiChange(taskId: "t1", change: .accept(itemIds: ["i1"])),
            .aiChange(taskId: "t1", change: .edit(
                update: AiTaskUpdate(description: .some(nil), date: "2026-11-18"), keptPhotoUrls: ["/uploads/a.webp"]
            )),
        ]
        for payload in payloads {
            let data = try JSONEncoder().encode(payload)
            #expect(try JSONDecoder().decode(OutboxPayload.self, from: data) == payload)
        }
    }

    @Test("A record this build cannot read stays for the one that can; a folder without one goes")
    func unreadableRecords() throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("outbox-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let newer = root.appendingPathComponent("newer", isDirectory: true)
        let cutOff = root.appendingPathComponent("cut-off", isDirectory: true)
        for folder in [newer, cutOff] {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        }
        try Data(#"{"id":"newer","payload":{"somethingNew":{}}}"#.utf8)
            .write(to: newer.appendingPathComponent("item.json"))

        #expect(OutboxDisk(root: root).loadAll().isEmpty)
        #expect(FileManager.default.fileExists(atPath: newer.path))
        #expect(!FileManager.default.fileExists(atPath: cutOff.path))
    }

    @Test("Signing out leaves nothing, on screen or on the device")
    func clearing() async throws {
        let harness = try RepositoryHarness(online: false)
        let sender = RecordingSender()
        let outbox = Self.outbox(harness, sender)
        outbox.submit(lane: "a", payload: Self.message("Hello"), images: [Self.photo()])
        await outbox.settleStorage()

        outbox.clear()
        #expect(outbox.items.isEmpty)
        await outbox.settleStorage()
        harness.connectivity.isOnline = true

        let next = Self.outbox(harness, sender)
        await next.sendEverything()
        #expect(next.items.isEmpty)
        #expect(sender.sent.isEmpty)
    }

    // MARK: - Sending

    @Test("Items of one lane go in order; a lane that waits does not hold up another")
    func lanes() async throws {
        let harness = try RepositoryHarness()
        let sender = RecordingSender()
        sender.broken["slow"] = Self.offline
        let outbox = Self.outbox(harness, sender)
        outbox.submit(lane: "slow", payload: Self.rename("s1"), id: "s1")
        outbox.submit(lane: "slow", payload: Self.rename("s2"), id: "s2")
        outbox.submit(lane: "fast", payload: Self.rename("f1"), id: "f1")
        outbox.submit(lane: "fast", payload: Self.rename("f2"), id: "f2")

        await harness.waitUntil { sender.answered.count == 2 && outbox.find("s1")?.phase == .waiting }
        #expect(sender.answered == ["f1", "f2"])
        #expect(outbox.items.map(\.id) == ["s1", "s2"])
        #expect(outbox.items.allSatisfy { $0.phase == .waiting })

        sender.broken = [:]
        outbox.retryNow()
        await harness.waitUntil { outbox.items.isEmpty }
        #expect(sender.answered == ["f1", "f2", "s1", "s2"])
    }

    @Test("An outage never uses an item up, and every attempt has the same key")
    func outageNeverEnds() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.healthPath)
        let sender = RecordingSender()
        sender.broken["a"] = Self.offline
        let outbox = Self.outbox(harness, sender)
        outbox.submit(lane: "a", payload: Self.rename("t"), id: "r1")
        for attempt in 1 ... 7 {
            await harness.waitUntil { sender.sent.count == attempt && outbox.find("r1")?.inFlight == false }
            outbox.retryNow()
        }
        #expect(outbox.find("r1")?.refusal == nil)
        #expect(outbox.find("r1")?.serverErrors == 0)
        #expect(Set(sender.sent.map(\.key)) == ["r1"])
        #expect(sender.late.isEmpty)
        outbox.clear()
    }

    @Test("Five server errors are final only while the server answers", arguments: [true, false])
    func serverErrors(answers: Bool) async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.healthPath, status: answers ? 200 : 503)
        let sender = RecordingSender()
        sender.broken["a"] = APIError.serverError(500, nil)
        let outbox = Self.outbox(harness, sender)
        outbox.submit(lane: "a", payload: Self.rename("t"), id: "r1")
        for attempt in 1 ... Outbox.maxServerErrors {
            await harness.waitUntil { sender.sent.count == attempt && outbox.find("r1")?.inFlight == false }
            if attempt < Outbox.maxServerErrors {
                outbox.retryNow()
            }
        }
        #expect(sender.sent.count == Outbox.maxServerErrors)
        #expect(outbox.find("r1")?.phase == (answers ? .refused : .waiting))
        #expect(sender.late == (answers ? ["r1"] : []))
        outbox.clear()
    }

    @Test("A refused message holds those behind it until it is sent again, with a new key")
    func refusedMessageHoldsLane() async throws {
        let harness = try RepositoryHarness()
        let sender = RecordingSender()
        sender.failures = [APIError.badRequest(nil)]
        let outbox = Self.outbox(harness, sender)
        outbox.submit(lane: "a", payload: Self.message("first"), id: "m1")
        outbox.submit(lane: "a", payload: Self.message("second"), id: "m2")
        await harness.waitUntil { outbox.find("m1")?.phase == .refused }
        #expect(outbox.find("m1")?.refusal?.code == RecordingSender.refusedCode)
        #expect(outbox.find("m2")?.phase == .waiting)
        #expect(sender.sent.map(\.id) == ["m1"])

        outbox.retry("m1")
        await harness.waitUntil { outbox.items.isEmpty }
        #expect(sender.answered == ["m1", "m2"])
        #expect(sender.sent[0].key != sender.sent[1].key)
    }

    @Test("A refused change lets the ones behind it pass")
    func refusedChangeLetsPass() async throws {
        let harness = try RepositoryHarness()
        let sender = RecordingSender()
        sender.failures = [APIError.badRequest(nil)]
        let outbox = Self.outbox(harness, sender)
        outbox.submit(lane: "a", payload: Self.rename("first"), id: "r1")
        outbox.submit(lane: "a", payload: Self.rename("second"), id: "r2")
        await harness.waitUntil { outbox.items.map(\.id) == ["r1"] }
        #expect(sender.answered == ["r2"])
        #expect(outbox.find("r1")?.phase == .refused)
    }

    @Test("The answer to an item taken back meanwhile is ignored")
    func takenBack() async throws {
        let harness = try RepositoryHarness()
        let sender = RecordingSender()
        sender.delay = .milliseconds(200)
        let outbox = Self.outbox(harness, sender)
        outbox.submit(lane: "a", payload: Self.rename("t"), id: "r1")
        await harness.waitUntil { sender.sent.count == 1 }
        outbox.remove(["r1"])
        outbox.submit(lane: "a", payload: Self.rename("u"), id: "r2")
        await harness.waitUntil { outbox.items.isEmpty }
        #expect(sender.answered == ["r2"])
    }

    @Test("Without a connection nothing is tried; the connection coming back sends it")
    func connectionComesBack() async throws {
        let harness = try RepositoryHarness(online: false)
        let sender = RecordingSender()
        let outbox = Self.outbox(harness, sender)
        outbox.submit(lane: "a", payload: Self.rename("t"), id: "r1")
        #expect(outbox.find("r1")?.phase == .waiting)
        await outbox.sendEverything()
        #expect(sender.sent.isEmpty)

        harness.connectivity.isOnline = true
        await harness.waitUntil { outbox.items.isEmpty }
        #expect(sender.answered == ["r1"])
    }

    @Test("Nothing is sent in Local mode")
    func localMode() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let sender = RecordingSender()
        let outbox = Self.outbox(harness, sender)
        outbox.submit(lane: "a", payload: Self.rename("t"))
        await outbox.sendEverything()
        #expect(sender.sent.isEmpty)
    }

    // MARK: - Waiting for the answer

    @Test("A caller that waits gets the answer, a refusal it shows itself, or that the item is kept")
    func submitAndWait() async throws {
        let harness = try RepositoryHarness()
        let sender = RecordingSender()
        let outbox = Self.outbox(harness, sender)

        #expect(await outbox.submitAndWait(lane: "a", payload: Self.rename("t")) == .sent)

        sender.failures = [APIError.badRequest(nil)]
        let refused = await outbox.submitAndWait(lane: "a", payload: Self.rename("t"))
        #expect(refused == .refused(OutboxRefusal(code: RecordingSender.refusedCode, status: 400)))
        #expect(outbox.items.isEmpty)
        #expect(sender.late.isEmpty)

        sender.failures = [Self.offline]
        #expect(await outbox.submitAndWait(lane: "a", payload: Self.rename("t")) == .waiting)
        #expect(outbox.items.first?.isAwaited == false)
        outbox.clear()
    }

    @Test("A silent server keeps the caller only for so long, and may still answer after that")
    func silentServer() async throws {
        let harness = try RepositoryHarness()
        let sender = RecordingSender()
        sender.delay = .milliseconds(600)
        let outbox = Self.outbox(harness, sender)
        let outcome = await outbox.submitAndWait(lane: "a", payload: Self.rename("t"), limit: 0.1)
        #expect(outcome == .waiting)
        #expect(outbox.items.count == 1)
        await harness.waitUntil { outbox.items.isEmpty }
        #expect(sender.answered.count == 1)
    }

    // MARK: - Rules

    @Test("The pause between attempts doubles from 5 seconds to a minute")
    func backoff() {
        #expect((1 ... 7).map { Outbox.backoff(attempts: $0) } == [5, 10, 20, 40, 60, 60, 60])
    }

    @Test("A server that is down is told from one that refuses")
    func outages() {
        #expect(Outage.isOutage(Self.offline))
        #expect(Outage.isOutage(CancellationError()))
        #expect(Outage.isOutage(APIError.unauthorized))
        #expect(Outage.isOutage(APIError.updateRequired(minVersion: "9.9.9")))
        for status in [408, 425, 429, 502, 503, 504] {
            #expect(Outage.isOutage(APIError.serverError(status, nil)), "\(status)")
            let rejection = ChatRejection(status: status, body: nil, retryAfter: nil)
            #expect(Outage.isOutage(ChatFailure.rejected(rejection)), "\(status)")
        }
        #expect(!Outage.isOutage(APIError.serverError(500, nil)))
        #expect(!Outage.isOutage(APIError.badRequest(nil)))
        #expect(!Outage.isOutage(APIError.notFound))
        #expect(!Outage.isOutage(APIError.conflict(serverNewer: false, body: nil)))
        #expect(!Outage.isOutage(ChatFailure.rejected(ChatRejection(status: 409, body: nil, retryAfter: nil))))
        #expect(Outage.isOutage(ChatFailure.transport(Self.offline)))
        #expect(Outage.isOutage(AiTaskReplyFailure.network))
        #expect(!Outage.isOutage(AiTaskReplyFailure.invalid))
    }
}

@Suite("Saved copies")
@MainActor
struct SnapshotStoreTests {
    @Test("A copy reads back, one this build cannot read is none, and clearing removes them")
    func copies() async throws {
        let store = try RepositoryHarness().snapshots
        #expect(await store.load([String].self, from: "list") == nil)
        store.save(["a", "b"], as: "list")
        #expect(await store.load([String].self, from: "list") == ["a", "b"])
        #expect(await store.load([Int].self, from: "list") == nil)
        store.remove("list")
        #expect(await store.load([String].self, from: "list") == nil)
        store.save(["a"], as: "list")
        store.clear()
        #expect(await store.load([String].self, from: "list") == nil)
    }

    @Test("Only the chats read last are kept, beside the lists")
    func keepsLatestChats() async throws {
        let store = try RepositoryHarness().snapshots
        store.save("list", as: "chats")
        for index in 0 ... SnapshotStore.chatsKept {
            store.save("\(index)", as: SnapshotStore.chatName("c\(index)"))
            _ = await store.load(String.self, from: "chats")
            try await Task.sleep(for: .milliseconds(5))
        }
        #expect(await store.load(String.self, from: SnapshotStore.chatName("c0")) == nil)
        #expect(await store.load(String.self, from: SnapshotStore.chatName("c1")) == "1")
        #expect(await store.load(String.self, from: "chats") == "list")
    }
}
