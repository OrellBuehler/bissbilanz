@testable import Bissbilanz
import Foundation
import Testing

/// What the chat store asked the app to refresh.
@MainActor
private final class ChatQueueRecorder {
    var plans: [ChatRefreshPlan] = []
}

@Suite("Waiting chat messages")
@MainActor
struct ChatQueueTests {
    private typealias Fixture = ChatEventFixtures
    private static let conversationId = ChatEventFixtures.conversationId
    private static let detailPath = "/api/chat/conversations/\(ChatEventFixtures.conversationId)"
    private static let messagesPath = "/api/chat/conversations/\(ChatEventFixtures.conversationId)/messages"
    private static let queuePath = "/api/chat/conversations/\(ChatEventFixtures.conversationId)/queue"
    private static let eventsPath = "/api/chat/conversations/\(ChatEventFixtures.conversationId)/events"

    private static func json(_ value: some Encodable) throws -> String {
        String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
    }

    private static func waiting(_ id: String, holdReason: String? = nil, photos: [String] = []) -> ChatQueuedMessage {
        ChatQueuedMessage(id: id, text: "And a banana", imageUrls: photos, holdReason: holdReason)
    }

    private static func sent(_ id: String) -> ChatMessage {
        ChatMessage(
            id: id, role: "user", status: "completed",
            parts: [ChatMessagePart(type: ChatMessagePart.textType, text: "And a banana")]
        )
    }

    private static func detail(
        messages: [ChatMessage] = [],
        lastSeq: Int = 0,
        activeRun: ChatRun? = nil,
        queued: [ChatQueuedMessage] = [],
        queues: Bool = true
    ) throws -> String {
        try json(ChatConversationDetailResponse(
            conversation: ChatConversation(id: conversationId, lastSeq: lastSeq),
            messages: messages,
            pendingActions: [],
            activeRun: activeRun,
            lastSeq: lastSeq,
            capability: ChatCapability(available: true, queue: queues),
            queuedMessages: queued
        ))
    }

    private static func page(_ events: [ChatEvent], lastSeq: Int, activeRun: ChatRun? = nil) throws -> String {
        try json(ChatEventsResponse(
            events: events, nextAfter: lastSeq, lastSeq: lastSeq, hasMore: false, activeRun: activeRun
        ))
    }

    private static func streamBody(_ events: [ChatEvent]) throws -> String {
        var body = ""
        for event in events {
            body += "id: \(event.seq)\nevent: \(event.type)\ndata: \(try json(event))\n\n"
        }
        return body
    }

    private static func waitUntil(tries: Int = 300, _ condition: () -> Bool) async {
        for _ in 0 ..< tries where !condition() {
            try? await Task.sleep(for: .milliseconds(10))
        }
    }

    private static func store(_ harness: RepositoryHarness) -> ChatStore {
        ChatStore(
            api: harness.api,
            appMode: harness.appMode,
            preferences: harness.preferencesRepository,
            defaults: harness.defaults
        )
    }

    private static func openedStore(_ harness: RepositoryHarness) async -> ChatStore {
        let store = Self.store(harness)
        await store.open(ChatRoute(id: conversationId, isNew: false))
        return store
    }

    private static func detailReads(_ harness: RepositoryHarness) -> Int {
        harness.recordedRequests.filter { $0 == "GET \(detailPath)" }.count
    }

    @Test("A send takes the queue route only on a server that has it", arguments: [true, false])
    func sendRoute(queues: Bool) async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(queues: queues))
        let accepted = try Self.json(ChatMessageAcceptedResponse(
            message: Fixture.userMessage, run: Fixture.run(status: "completed"), seq: 1
        ))
        harness.stub("POST", Self.queuePath, status: 202, json: accepted)
        harness.stub("POST", Self.messagesPath, status: 202, json: accepted)
        let store = await Self.openedStore(harness)
        #expect(store.canQueue == queues)

        store.send(text: "Hello", images: [], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.pending.isEmpty }

        let posts = harness.recordedRequests.filter { $0.hasPrefix("POST") }
        #expect(posts == ["POST \(queues ? Self.queuePath : Self.messagesPath)"])
        #expect(store.transcript.messages.map(\.id) == [Fixture.userMessageId])
        store.resetAccountState()
    }

    @Test("Send stays beside Stop once the server queues and there is text", arguments: [
        (false, false, "", true),
        (false, true, "", true),
        (true, false, "Hi", false),
        (true, true, "", false),
        (true, true, "Hi", true)
    ])
    func offersSend(showsStop: Bool, canQueue: Bool, text: String, offered: Bool) {
        #expect(ChatQueue.offersSend(showsStop: showsStop, canQueue: canQueue, text: text) == offered)
    }

    @Test("A message sent while a run works is shown waiting")
    func waitsBehindRun() async throws {
        let harness = try RepositoryHarness()
        let running = Fixture.run(status: "running")
        harness.stub("GET", Self.detailPath, json: try Self.detail(
            messages: [Fixture.userMessage], lastSeq: 1, activeRun: running
        ))
        harness.stub("GET", Self.eventsPath, json: try Self.page([], lastSeq: 1, activeRun: running))
        harness.stub("POST", Self.queuePath, status: 202, json: try Self.json(
            ChatMessageQueuedResponse(queued: Self.waiting("w1"), seq: 2)
        ))
        let store = await Self.openedStore(harness)

        store.send(text: "And a banana", images: [], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.pending.isEmpty }

        #expect(store.transcript.queued.map(\.id) == ["w1"])
        #expect(store.transcript.messages.map(\.id) == [Fixture.userMessageId])
        #expect(store.transcript.userMessageCount == 2)
        #expect(store.transcript.activeRun?.id == Fixture.runId)
        store.resetAccountState()
    }

    @Test("A waiting message keeps the chat followed between two runs")
    func followsBetweenRuns() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(lastSeq: 13, queued: [Self.waiting("w1")]))
        var created = ChatEvent(seq: 14, type: ChatEventType.messageCreated, runId: "run-2")
        created.message = Self.sent("w1")
        created.run = ChatRun(id: "run-2", status: "running")
        var finished = ChatEvent(seq: 15, type: ChatEventType.runFinished, runId: "run-2")
        finished.status = "completed"
        harness.stub(
            "GET", Self.eventsPath,
            json: try Self.streamBody([created, finished]),
            headers: ["Content-Type": "text/event-stream"]
        )
        let store = await Self.openedStore(harness)

        await Self.waitUntil { store.transcript.lastSeq == 15 && store.connection == .idle }

        #expect(store.transcript.queued.isEmpty)
        #expect(store.transcript.messages.map(\.id) == ["w1"])
        #expect(store.transcript.activeRun == nil)
        #expect(harness.recordedQueries("GET", Self.eventsPath) == ["after=13"])
    }

    @Test("Messages that wait for the user are neither followed nor watched")
    func heldAreNotFollowed() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(
            queued: [Self.waiting("w1", holdReason: "stopped")]
        ))
        let store = await Self.openedStore(harness)
        try await Task.sleep(for: .milliseconds(200))
        store.close(Self.conversationId)
        try await Task.sleep(for: .milliseconds(200))

        #expect(!harness.recordedRequests.contains("GET \(Self.eventsPath)"))
    }

    @Test("A chat left with a waiting message is watched through the run that answers it")
    func watchesWaiting() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(lastSeq: 1, queued: [Self.waiting("w1")]))
        var created = ChatEvent(seq: 2, type: ChatEventType.messageCreated, runId: Fixture.runId)
        created.message = Self.sent("w1")
        var finished = ChatEvent(seq: 3, type: ChatEventType.runFinished, runId: Fixture.runId)
        finished.changes = [Fixture.entryChange]
        let stillWaiting = try Self.page([], lastSeq: 1)
        let answered = try Self.page([created, finished], lastSeq: 3)
        harness.stubSequence("GET", Self.eventsPath, [
            (status: 200, json: stillWaiting, headers: [:]),
            (status: 200, json: answered, headers: [:])
        ])
        let store = Self.store(harness)
        let recorder = ChatQueueRecorder()
        store.refreshData = { plan, _ in recorder.plans.append(plan) }

        await store.open(ChatRoute(id: Self.conversationId, isNew: false))
        store.close(Self.conversationId)
        await Self.waitUntil(tries: 1500) { !recorder.plans.isEmpty }
        await store.refreshTask?.value

        #expect(recorder.plans.reduce(into: Set<String>()) { $0.formUnion($1.entryDates) } == ["2026-11-18"])
        #expect(harness.recordedQueries("GET", Self.eventsPath).count == 2)
    }

    @Test("Send again posts the same message without its photos, once at a time")
    func resend() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(
            lastSeq: 1,
            queued: [Self.waiting("w1", holdReason: "stopped", photos: ["/uploads/aa11.webp"])]
        ))
        harness.stub("GET", Self.eventsPath, json: try Self.page([], lastSeq: 1))
        harness.stub(
            "POST", Self.queuePath, status: 202,
            json: try Self.json(ChatMessageQueuedResponse(queued: Self.waiting("w1"))),
            delayMs: 200
        )
        let store = await Self.openedStore(harness)

        let first = Task { await store.resendQueued("w1") }
        await Self.waitUntil { store.resendingIds.contains("w1") }
        await store.resendQueued("w1")
        await first.value

        let bodies = harness.recordedBodies("POST", Self.queuePath)
        #expect(bodies.count == 1)
        let body = try #require(bodies.first)
        let posted = try #require(try JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(posted.keys.sorted() == ["id", "text"])
        #expect(posted["id"] as? String == "w1")
        #expect(posted["text"] as? String == "And a banana")
        #expect(store.resendingIds.isEmpty)
        #expect(store.transcript.queued.map(\.id) == ["w1"])
        #expect(store.transcript.queued.first?.holdReason == nil)
        store.resetAccountState()
    }

    @Test("Removing a message that is already gone succeeds", arguments: [204, 404])
    func remove(status: Int) async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(
            queued: [Self.waiting("w1", holdReason: "stopped")]
        ))
        harness.stub(
            "DELETE", "\(Self.queuePath)/w1", status: status,
            json: status == 204 ? "" : #"{"error":"Gone","code":"queued_message_not_found"}"#
        )
        let store = await Self.openedStore(harness)

        await store.removeQueued("w1")

        #expect(store.transcript.queued.isEmpty)
        #expect(store.notice == nil)
        #expect(Self.detailReads(harness) == 1)
    }

    @Test("Removing a message that has started reads the chat again, without an error")
    func removeStarted() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(
            queued: [Self.waiting("w1", holdReason: "stopped")]
        ))
        harness.stub(
            "DELETE", "\(Self.queuePath)/w1", status: 409,
            json: #"{"error":"Started","code":"message_started"}"#
        )
        let store = await Self.openedStore(harness)
        harness.stub("GET", Self.detailPath, json: try Self.detail(messages: [Self.sent("w1")], lastSeq: 2))

        await store.removeQueued("w1")

        #expect(store.transcript.queued.isEmpty)
        #expect(store.transcript.messages.map(\.id) == ["w1"])
        #expect(store.notice == nil)
    }

    @Test("Ten waiting messages fill the queue and count against the chat's limits")
    func fullQueue() async throws {
        let harness = try RepositoryHarness()
        let queued = (0 ..< ChatLimits.maxQueuedMessages).map {
            Self.waiting("w\($0)", holdReason: "stopped", photos: ["/uploads/a.webp", "/uploads/b.webp"])
        }
        harness.stub("GET", Self.detailPath, json: try Self.detail(queued: queued))
        let store = await Self.openedStore(harness)

        #expect(store.isQueueFull(in: Self.conversationId))
        #expect(!store.isQueueFull(in: "another"))
        #expect(store.transcript.userMessageCount == ChatLimits.maxQueuedMessages)
        #expect(store.photoRoom(in: Self.conversationId) == 0)
    }

    @Test("A send the full queue refuses says so and reads the chat again")
    func queueFullRefusal() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail())
        harness.stub("POST", Self.queuePath, status: 409, json: #"{"error":"Full","code":"queue_full"}"#)
        let store = await Self.openedStore(harness)

        store.send(text: "Hello", images: [], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.pending.first?.state != .sending }
        await Self.waitUntil { Self.detailReads(harness) == 2 }

        #expect(store.pending.first?.state == .failed(.queueFull))
        #expect(Self.detailReads(harness) == 2)
    }

    @Test("Try again does nothing while a message of the chat waits")
    func noRetryWhileWaiting() async throws {
        let harness = try RepositoryHarness()
        var failed = Fixture.finalMessage
        failed.status = "failed"
        failed.reason = "api_error"
        harness.stub("GET", Self.detailPath, json: try Self.detail(
            messages: [Fixture.userMessage, failed],
            lastSeq: 13,
            queued: [Self.waiting("w1", holdReason: "stopped")]
        ))
        let store = await Self.openedStore(harness)

        store.retryAnswer(in: Self.conversationId, contextDate: nil)

        #expect(store.pending.isEmpty)
        #expect(!harness.recordedRequests.contains("POST \(Self.queuePath)"))
    }

    @Test("A slower pace only while the run waits for the user")
    func pollInterval() {
        #expect(ChatStore.pollInterval(for: nil) == ChatStore.activePollInterval)
        #expect(ChatStore.pollInterval(for: Fixture.run(status: "running")) == ChatStore.activePollInterval)
        #expect(
            ChatStore.pollInterval(for: Fixture.run(status: "awaiting_confirmation"))
                == ChatStore.confirmationPollInterval
        )
    }
}
