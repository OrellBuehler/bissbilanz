@testable import Bissbilanz
import Foundation
import Testing
import UIKit

private final class TestClock {
    var now = Date()
}

@Suite("Chat without the server")
@MainActor
struct OfflineChatTests {
    private typealias Fixture = ChatEventFixtures
    private static let id = ChatEventFixtures.conversationId
    private static let listPath = "/api/chat/conversations"
    private static let detailPath = "/api/chat/conversations/\(ChatEventFixtures.conversationId)"
    private static let messagesPath = "/api/chat/conversations/\(ChatEventFixtures.conversationId)/messages"

    private static func json(_ value: some Encodable) throws -> String {
        String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
    }

    private static func detail(_ messages: [ChatMessage], lastSeq: Int) throws -> String {
        try json(ChatConversationDetailResponse(
            conversation: ChatConversation(id: id, title: "Yogurt", lastSeq: lastSeq),
            messages: messages,
            pendingActions: [],
            activeRun: nil,
            lastSeq: lastSeq,
            capability: ChatCapability(available: true)
        ))
    }

    private static func list(title: String? = "Yogurt") throws -> String {
        let item = ChatConversationListItem(
            id: id, title: title, lastMessageAt: "2026-11-19T20:56:14.000Z", lastSeq: 13
        )
        return try json(ChatConversationsResponse(conversations: [item], total: 1))
    }

    private static func accepted() throws -> String {
        try json(ChatMessageAcceptedResponse(
            message: Fixture.userMessage, run: Fixture.run(status: "completed"), seq: 1
        ))
    }

    private static func stubCreate(_ harness: RepositoryHarness) throws {
        harness.stub("POST", listPath, status: 201, json: try json(
            ChatConversationResponse(conversation: ChatConversation(id: id, lastSeq: 0))
        ))
    }

    private static func takeServerDown(_ harness: RepositoryHarness) {
        for (method, path) in [
            ("GET", listPath), ("POST", listPath), ("GET", detailPath), ("PATCH", detailPath),
            ("DELETE", detailPath), ("POST", messagesPath)
        ] {
            harness.stub(method, path, status: 502, json: "Bad gateway")
        }
    }

    private static func sentMessages(_ harness: RepositoryHarness) throws -> [ChatMessageCreate] {
        try harness.recordedBodies("POST", messagesPath).map {
            try JSONDecoder().decode(ChatMessageCreate.self, from: $0)
        }
    }

    /// The list and the chat, read while the server was there.
    private static func readBefore(_ harness: RepositoryHarness) async throws {
        harness.stub("GET", listPath, json: try list())
        harness.stub("GET", detailPath, json: try detail([Fixture.userMessage, Fixture.finalMessage], lastSeq: 13))
        let store = harness.makeChatStore(outbox: harness.makeOutbox())
        await store.loadConversations()
        await store.open(ChatRoute(id: id, isNew: false))
        store.close(id)
        // The copies are written behind the scenes.
        try await Task.sleep(for: .milliseconds(300))
    }

    @Test("The list and a chat read before stay readable, take a message, and catch up with the server")
    func readsAndWrites() async throws {
        let harness = try RepositoryHarness()
        try await Self.readBefore(harness)
        Self.takeServerDown(harness)
        let store = harness.makeChatStore(outbox: harness.makeOutbox())

        await store.loadConversations()
        #expect(store.conversations.map(\.title) == ["Yogurt"])
        #expect(store.isListOutOfReach)

        await store.open(ChatRoute(id: Self.id, isNew: false))
        #expect(store.detailState == .loaded)
        #expect(store.savedCopy == .shown)
        #expect(store.transcript.messages.map(\.id) == [Fixture.userMessage.id, Fixture.finalMessage.id])

        store.send(text: "And a banana", images: [], in: Self.id, contextDate: nil)
        await harness.waitUntil { store.pending.first?.state == .waiting }
        #expect(store.pending.map(\.text) == ["And a banana"])
        #expect(store.unsentPhase(in: Self.id) == .waiting)

        let message = try #require(store.pending.first)
        let landed = ChatMessage(
            id: message.messageId, role: "user", status: "completed",
            parts: [ChatMessagePart(type: ChatMessagePart.textType, text: "And a banana")]
        )
        harness.stub("GET", Self.listPath, json: try Self.list())
        harness.stub("POST", Self.messagesPath, status: 202, json: try Self.accepted())
        harness.stub("GET", Self.detailPath, json: try Self.detail(
            [Fixture.userMessage, Fixture.finalMessage, landed], lastSeq: 15
        ))
        harness.connectivity.isOnline = false
        harness.connectivity.isOnline = true
        await harness.waitUntil { store.savedCopy == nil && store.pending.isEmpty && !store.isListOutOfReach }

        #expect(store.savedCopy == nil)
        #expect(!store.isListOutOfReach)
        #expect(store.pending.isEmpty)
        #expect(store.transcript.messages.map(\.id) == [Fixture.userMessage.id, Fixture.finalMessage.id, landed.id])
        store.resetAccountState()
    }

    @Test("A chat that is not on the device says so and still takes a message")
    func noCopy() async throws {
        let harness = try RepositoryHarness()
        Self.takeServerDown(harness)
        let store = harness.makeChatStore(outbox: harness.makeOutbox())
        await store.open(ChatRoute(id: Self.id, isNew: false))
        #expect(store.detailState == .loaded)
        #expect(store.savedCopy == .missing)
        store.send(text: "Hello", images: [], in: Self.id, contextDate: nil)
        #expect(store.pending.count == 1)
        store.resetAccountState()
    }

    @Test("A chat started without the server is in the list, and goes out with the time it was written")
    func newChat() async throws {
        let harness = try RepositoryHarness()
        Self.takeServerDown(harness)
        let clock = TestClock()
        let outbox = harness.makeOutbox(now: { clock.now })
        let store = harness.makeChatStore(outbox: outbox)
        await store.open(ChatRoute(id: Self.id, isNew: true))
        store.send(text: "What did I eat?", images: [], in: Self.id, contextDate: nil)
        await harness.waitUntil { store.pending.first?.state == .waiting }
        store.close(Self.id)
        #expect(store.conversations.map(\.title) == ["What did I eat?"])

        await store.open(ChatRoute(id: Self.id, isNew: false))
        #expect(store.detailState == .loaded)
        #expect(store.savedCopy == nil)
        #expect(store.pending.map(\.text) == ["What did I eat?"])

        try Self.stubCreate(harness)
        harness.stub("POST", Self.messagesPath, status: 202, json: try Self.accepted())
        harness.stub("GET", Self.detailPath, json: try Self.detail([Fixture.userMessage], lastSeq: 1))
        let written = clock.now
        clock.now = written.addingTimeInterval(3600)
        outbox.retryNow()
        await harness.waitUntil { store.pending.isEmpty }

        let sent = try #require(try Self.sentMessages(harness).last)
        #expect(sent.context?.writtenAt == DateFormatting.isoDateTimeString(from: written))
        store.resetAccountState()
    }

    @Test("A message that goes out at once carries no time of writing")
    func sentAtOnce() async throws {
        let harness = try RepositoryHarness()
        try Self.stubCreate(harness)
        harness.stub("POST", Self.messagesPath, status: 202, json: try Self.accepted())
        harness.stub("GET", Self.detailPath, json: try Self.detail([Fixture.userMessage], lastSeq: 1))
        let store = harness.makeChatStore(outbox: harness.makeOutbox())
        await store.open(ChatRoute(id: Self.id, isNew: true))
        store.send(text: "Hello", images: [], in: Self.id, contextDate: nil)
        await harness.waitUntil { store.pending.isEmpty }
        let sent = try #require(try Self.sentMessages(harness).first)
        #expect(sent.context?.writtenAt == nil)
        store.resetAccountState()
    }

    @Test("A chat deleted elsewhere while a message waited is started again with it")
    func deletedElsewhere() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail([Fixture.userMessage], lastSeq: 1))
        harness.stub("POST", Self.messagesPath, status: 502, json: "Bad gateway")
        let outbox = harness.makeOutbox()
        let store = harness.makeChatStore(outbox: outbox)
        await store.open(ChatRoute(id: Self.id, isNew: false))
        store.send(text: "Still here?", images: [], in: Self.id, contextDate: nil)
        await harness.waitUntil { store.pending.first?.state == .waiting }

        try Self.stubCreate(harness)
        harness.stubSequence("POST", Self.messagesPath, [
            (status: 404, json: #"{"error":"Gone","code":"conversation_not_found"}"#, headers: [:]),
            (status: 202, json: try Self.accepted(), headers: [:])
        ])
        outbox.retryNow()
        await harness.waitUntil { store.pending.isEmpty }

        #expect(store.pending.isEmpty)
        #expect(harness.recordedRequests.filter { $0 == "POST \(Self.listPath)" }.count == 1)
        #expect(try Self.sentMessages(harness).map(\.text) == ["Still here?", "Still here?", "Still here?"])
        store.resetAccountState()
    }

    @Test("A new title shows at once and goes out later; a deleted chat is gone at once")
    func renamesAndDeletes() async throws {
        let harness = try RepositoryHarness()
        try await Self.readBefore(harness)
        Self.takeServerDown(harness)
        let outbox = harness.makeOutbox()
        let store = harness.makeChatStore(outbox: outbox)
        await store.loadConversations()

        #expect(await store.renameConversation(id: Self.id, title: "Breakfast") == nil)
        #expect(store.conversations.map(\.title) == ["Breakfast"])
        #expect(store.title(of: Self.id) == "Breakfast")

        harness.stub("PATCH", Self.detailPath, json: try Self.json(ChatConversationResponse(
            conversation: ChatConversation(id: Self.id, title: "Breakfast", lastSeq: 13)
        )))
        outbox.retryNow()
        await harness.waitUntil { outbox.items.isEmpty }
        #expect(outbox.items.isEmpty)
        #expect(store.conversations.map(\.title) == ["Breakfast"])

        #expect(await store.deleteConversation(id: Self.id) == nil)
        #expect(store.conversations.isEmpty)
        #expect(outbox.items.count == 1)
        harness.stub("DELETE", Self.detailPath, status: 204, json: "")
        outbox.retryNow()
        await harness.waitUntil { outbox.items.isEmpty }
        #expect(outbox.items.isEmpty)
        #expect(store.conversations.isEmpty)
    }

    @Test("What a server that does not queue refuses while the assistant works waits for its answer")
    func waitsForRun() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail([Fixture.userMessage], lastSeq: 1))
        harness.stub("POST", Self.messagesPath, status: 409, json: #"{"error":"Busy","code":"run_active"}"#)
        let outbox = harness.makeOutbox()
        let store = harness.makeChatStore(outbox: outbox)
        await store.open(ChatRoute(id: Self.id, isNew: false))
        store.send(text: "One more", images: [], in: Self.id, contextDate: nil)
        await harness.waitUntil { store.pending.first?.state == .waiting }
        #expect(store.pending.first?.state == .waiting)
        outbox.clear()
        store.resetAccountState()
    }
}

@Suite("AI tasks without the server")
@MainActor
struct OfflineAiTaskTests {
    private static let listPath = "/api/ai-tasks"
    private static let taskPath = "/api/ai-tasks/t1"
    private static let photoPath = "/api/ai-tasks/photo"

    private static func task(
        id: String = "t1",
        status: String = "pending",
        description: String = "Pasta",
        photoUrls: [String] = []
    ) -> AiTask {
        AiTask(
            id: id, userId: "u1", status: status, description: description, photoUrl: nil, photoUrls: photoUrls,
            date: "2026-11-01", mealType: "Dinner", eatenAt: nil, source: nil, resultSummary: nil,
            createdEntryIds: nil, completedAt: nil, dismissedAt: nil, acknowledgedAt: nil, processedBy: nil,
            createdAt: nil, updatedAt: nil
        )
    }

    private static func json(_ value: some Encodable) throws -> String {
        String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
    }

    private static func list(_ tasks: [AiTask]) throws -> String {
        try json(AiTasksResponse(tasks: tasks, total: tasks.count))
    }

    private static func draft(_ description: String, images: [UIImage] = []) -> AiTaskUploadDraft {
        AiTaskUploadDraft(description: description, images: images, date: "2026-11-01", mealType: "Lunch", eatenAt: nil)
    }

    private static func photo() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4)).image { context in
            UIColor.orange.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
        }
    }

    private static func loaded(_ harness: RepositoryHarness, _ outbox: Outbox, _ tasks: [AiTask]) async throws
        -> AiTaskStore
    {
        let store = harness.makeAiTaskStore(outbox: outbox)
        harness.stub("GET", listPath, json: try list(tasks))
        try await store.refresh()
        return store
    }

    @Test("A meal waits with its photo, which is uploaded once however often the meal is tried")
    func mealWaits() async throws {
        let harness = try RepositoryHarness()
        let outbox = harness.makeOutbox()
        let store = try await Self.loaded(harness, outbox, [])
        harness.stub("POST", Self.photoPath, json: #"{"photoUrl":"/uploads/a.webp","photoUrls":["/uploads/a.webp"]}"#)
        harness.stub("POST", Self.listPath, status: 503, json: #"{"error":"Down"}"#)

        store.enqueue(Self.draft("Soup", images: [Self.photo()]))
        #expect(store.pendingUploads.map(\.description) == ["Soup"])
        #expect(store.pendingUploads.map(\.photoCount) == [1])
        await harness.waitUntil { store.pendingUploads.first?.phase == .waiting }
        #expect(store.pendingUploads.first?.phase == .waiting)

        let created = Self.task(id: "t9", description: "Soup")
        harness.stub("POST", Self.listPath, status: 201, json: try Self.json(AiTaskResponse(task: created)))
        harness.stub("GET", Self.listPath, json: try Self.list([created]))
        outbox.retryNow()
        await harness.waitUntil { store.pendingUploads.isEmpty }

        #expect(store.tasks.map(\.id) == ["t9"])
        #expect(harness.recordedRequests.filter { $0 == "POST \(Self.photoPath)" }.count == 1)
        let keys = harness.recordedHeaders("POST", Self.listPath).compactMap { $0["Idempotency-Key"] }
        #expect(keys.count == 2)
        #expect(Set(keys).count == 1)
        let body = try #require(harness.recordedBodies("POST", Self.listPath).last)
        #expect(try JSONDecoder().decode(AiTaskCreate.self, from: body).photoUrls == ["/uploads/a.webp"])
    }

    @Test("Without a connection a meal is not on its way")
    func mealWithoutConnection() throws {
        let harness = try RepositoryHarness(online: false)
        let store = harness.aiTaskStore
        #expect(!store.enqueue(Self.draft("Soup")))
        #expect(store.pendingUploads.map(\.phase) == [.waiting])
        #expect(store.attentionCount == 0)
    }

    @Test("Only a meal of its day that waited long tells when it was captured")
    func captureTime() throws {
        let captured = Date(timeIntervalSince1970: 1_790_000_000)
        let meal = OutboxMeal(date: DateFormatting.isoDay(of: captured), description: "Soup")
        let other = OutboxMeal(date: "2001-01-01", description: "Soup")
        let soon = captured.addingTimeInterval(AiTaskStore.lateAfter)
        let late = captured.addingTimeInterval(AiTaskStore.lateAfter + 1)
        #expect(AiTaskStore.capturedAt(meal, createdAt: captured, now: soon) == nil)
        #expect(AiTaskStore.capturedAt(meal, createdAt: captured, now: late)
            == DateFormatting.isoDateTimeString(from: captured))
        #expect(AiTaskStore.capturedAt(other, createdAt: captured, now: late) == nil)
    }

    @Test("A meal the server refuses stays until it is sent again or discarded")
    func refusedMeal() async throws {
        let harness = try RepositoryHarness()
        let store = try await Self.loaded(harness, harness.makeOutbox(), [])
        harness.stub("POST", Self.listPath, status: 400, json: #"{"error":"Invalid"}"#)
        store.enqueue(Self.draft("Soup"))
        await harness.waitUntil { store.pendingUploads.first?.phase == .refused }
        #expect(store.hasFailedUploads)
        #expect(store.attentionCount == 1)

        let id = try #require(store.pendingUploads.first?.id)
        store.discardUpload(id: id)
        #expect(store.pendingUploads.isEmpty)
    }

    @Test("Edits, dismissals and deletions show at once and survive a read that does not know them")
    func changesShow() async throws {
        let harness = try RepositoryHarness()
        let outbox = harness.makeOutbox()
        let store = try await Self.loaded(harness, outbox, [
            Self.task(), Self.task(id: "t2"), Self.task(id: "t3"), Self.task(id: "t4")
        ])
        for (method, path) in [
            ("PATCH", Self.taskPath), ("PATCH", "/api/ai-tasks/t2"), ("DELETE", "/api/ai-tasks/t3")
        ] {
            harness.stub(method, path, status: 502, json: "Bad gateway")
        }
        let edit = AiTaskUpdate(description: .some("Pizza"), date: "2026-11-02")
        #expect(await store.edit(id: "t1", edit) == .waiting)
        #expect(await store.dismiss(id: "t2") == .waiting)
        #expect(await store.delete(id: "t3") == .waiting)
        try await store.refresh()

        #expect(store.tasks.map(\.id) == ["t1", "t2", "t4"])
        #expect(store.tasks.first?.description == "Pizza")
        #expect(store.tasks.first?.date == "2026-11-02")
        #expect(store.tasks.first?.mealType == "Dinner")
        #expect(store.tasks.map(\.status) == ["pending", "dismissed", "pending"])
        #expect(store.unreadDismissals.isEmpty)
        #expect(store.hasWaitingChange("t1"))
        #expect(!store.hasWaitingChange("t4"))
        outbox.clear()
    }

    @Test("New photos of an edit that waits are kept by the next edit, and go behind the kept ones")
    func editedPhotos() async throws {
        let harness = try RepositoryHarness()
        let outbox = harness.makeOutbox()
        let store = try await Self.loaded(harness, outbox, [Self.task(photoUrls: ["/uploads/old.webp"])])
        harness.stub("POST", Self.photoPath, status: 502, json: "Bad gateway")
        let kept = ["/uploads/old.webp"]
        let first = AiTaskUpdate(photoUrls: kept)
        #expect(await store.edit(id: "t1", first, keptPhotoUrls: kept, newImages: [Self.photo()]) == .waiting)
        await outbox.settleStorage()
        #expect(await store.edit(id: "t1", first, keptPhotoUrls: kept, newImages: [Self.photo()]) == .waiting)
        #expect(outbox.items.map(\.photoCount) == [1, 2])

        harness.stubSequence("POST", Self.photoPath, [
            (status: 200, json: #"{"photoUrl":"/uploads/a.webp","photoUrls":["/uploads/a.webp"]}"#, headers: [:]),
            (
                status: 200,
                json: #"{"photoUrl":"/uploads/b.webp","photoUrls":["/uploads/b.webp","/uploads/c.webp"]}"#,
                headers: [:]
            )
        ])
        let edited = Self.task(photoUrls: kept + ["/uploads/b.webp", "/uploads/c.webp"])
        harness.stub("PATCH", Self.taskPath, json: try Self.json(AiTaskResponse(task: edited)))
        outbox.retryNow()
        await harness.waitUntil { outbox.items.isEmpty }

        let sent = try harness.recordedBodies("PATCH", Self.taskPath).map {
            try JSONDecoder().decode(AiTaskUpdate.self, from: $0).photoUrls
        }
        #expect(sent.count == 2)
        #expect(sent.first == ["/uploads/old.webp", "/uploads/a.webp"])
        #expect(sent.last == ["/uploads/old.webp", "/uploads/b.webp", "/uploads/c.webp"])
        #expect(store.tasks.first?.photoUrls == edited.photoUrls)
    }

    @Test("A change to a task that is no longer there gives way, and the list is read again")
    func changeGivesWay() async throws {
        let harness = try RepositoryHarness()
        let outbox = harness.makeOutbox()
        let store = try await Self.loaded(harness, outbox, [Self.task()])
        harness.stub("PATCH", Self.taskPath, status: 502, json: "Bad gateway")
        #expect(await store.dismiss(id: "t1") == .waiting)

        harness.stub("PATCH", Self.taskPath, status: 404, json: #"{"error":"Not found"}"#)
        harness.stub("GET", Self.listPath, json: try Self.list([]))
        outbox.retryNow()
        await harness.waitUntil { outbox.items.isEmpty && store.tasks.isEmpty }
        #expect(outbox.items.isEmpty)
        #expect(store.tasks.isEmpty)
    }

    @Test("The list read last is there without the server, and catches up when the connection is back")
    func savedList() async throws {
        let harness = try RepositoryHarness()
        _ = try await Self.loaded(harness, harness.makeOutbox(), [Self.task()])
        try await Task.sleep(for: .milliseconds(200))

        harness.stub("GET", Self.listPath, status: 502, json: "Bad gateway")
        let store = harness.aiTaskStore
        await #expect(throws: APIError.self) {
            try await store.refresh()
        }
        #expect(store.tasks.map(\.id) == ["t1"])
        #expect(store.isOutOfReach)

        harness.stub("GET", Self.listPath, json: try Self.list([Self.task(), Self.task(id: "t2")]))
        harness.connectivity.isOnline = false
        harness.connectivity.isOnline = true
        await harness.waitUntil { !store.isOutOfReach }
        #expect(store.tasks.map(\.id) == ["t1", "t2"])
    }
}
