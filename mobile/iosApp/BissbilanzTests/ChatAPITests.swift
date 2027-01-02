@testable import Bissbilanz
import Foundation
import Testing
import UIKit

/// What the chat store asked the app to do around a send.
@MainActor
private final class ChatHookRecorder {
    var plans: [ChatRefreshPlan] = []
    var drains = 0
}

@Suite("Chat requests")
@MainActor
struct ChatAPITests {
    private typealias Fixture = ChatEventFixtures
    private static let conversationId = ChatEventFixtures.conversationId
    private static let messagesPath = "/api/chat/conversations/\(ChatEventFixtures.conversationId)/messages"
    private static let queuePath = "/api/chat/conversations/\(ChatEventFixtures.conversationId)/queue"
    private static let eventsPath = "/api/chat/conversations/\(ChatEventFixtures.conversationId)/events"
    private static let detailPath = "/api/chat/conversations/\(ChatEventFixtures.conversationId)"
    private static let conversationsPath = "/api/chat/conversations"

    private static func json(_ value: some Encodable) throws -> String {
        String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
    }

    private static var conversation: ChatConversation {
        ChatConversation(
            id: conversationId,
            title: nil,
            createdAt: "2026-11-19T20:56:14.000Z",
            updatedAt: "2026-11-19T20:56:14.000Z",
            lastMessageAt: "2026-11-19T20:56:14.000Z",
            lastSeq: 0
        )
    }

    private static func accepted(runStatus: String) throws -> String {
        try json(ChatMessageAcceptedResponse(
            message: Fixture.userMessage,
            run: Fixture.run(status: runStatus),
            seq: 1
        ))
    }

    /// The documented run as an event stream.
    private static func streamBody(_ events: [ChatEvent]) throws -> String {
        var body = "retry: 3000\n\n"
        for event in events {
            body += "id: \(event.seq)\nevent: \(event.type)\ndata: \(try json(event))\n\n: ping\n\n"
        }
        return body
    }

    private static let streamHeaders = ["Content-Type": "text/event-stream; charset=utf-8"]

    private static func message(_ text: String) -> ChatMessageCreate {
        ChatMessageCreate(
            id: "d0a7f2a9-8122-420c-ad0b-e2e5c29644a7",
            text: text,
            context: ChatMessageContext(date: "2026-11-18", timezone: "Europe/Zurich", locale: "de")
        )
    }

    private static func waitUntil(_ condition: () -> Bool) async {
        for _ in 0 ..< 300 where !condition() {
            try? await Task.sleep(for: .milliseconds(10))
        }
    }

    // MARK: - Request building

    @Test("A message goes out with its id as the key and no Idempotency-Key header")
    func sendRequest() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", Self.messagesPath, status: 202, json: try Self.accepted(runStatus: "queued"))
        let accepted = try await harness.api.sendChatMessage(conversationId: Self.conversationId, Self.message("Hi"))
        #expect(accepted.run.status == "queued")
        let body = try #require(harness.recordedBodies("POST", Self.messagesPath).first)
        let sent = try JSONSerialization.jsonObject(with: body) as? [String: Any]
        #expect(sent?["id"] as? String == "d0a7f2a9-8122-420c-ad0b-e2e5c29644a7")
        #expect(sent?["text"] as? String == "Hi")
        #expect(sent?["imageFilenames"] == nil)
        let context = sent?["context"] as? [String: Any]
        #expect(context?["date"] as? String == "2026-11-18")
        #expect(context?["timezone"] as? String == "Europe/Zurich")
        #expect(context?["locale"] as? String == "de")
        let headers = try #require(harness.recordedHeaders("POST", Self.messagesPath).first)
        #expect(headers["Idempotency-Key"] == nil)
        #expect(headers["X-Client-Platform"] == "ios")
        #expect(headers["Content-Type"] == "application/json")
    }

    @Test("A queued message is posted to the queue, and removed there")
    func queueRequests() async throws {
        let harness = try RepositoryHarness()
        let waiting = ChatQueuedMessage(id: "d0a7f2a9-8122-420c-ad0b-e2e5c29644a7", text: "Hi", imageUrls: [])
        harness.stub(
            "POST", Self.queuePath, status: 202,
            json: try Self.json(ChatMessageQueuedResponse(queued: waiting, seq: 4))
        )
        let response = try await harness.api.queueChatMessage(conversationId: Self.conversationId, Self.message("Hi"))
        #expect(response.queued == waiting)
        #expect(response.run == nil)
        #expect(response.seq == 4)

        _ = try await harness.api.queueChatMessage(
            conversationId: Self.conversationId, ChatMessageCreate(id: waiting.id, text: waiting.text)
        )
        let body = try #require(harness.recordedBodies("POST", Self.queuePath).last)
        let resent = try #require(try JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(resent.keys.sorted() == ["id", "text"])

        let removePath = "\(Self.queuePath)/\(waiting.id)"
        harness.stub("DELETE", removePath, status: 204, json: "")
        try await harness.api.removeQueuedChatMessage(conversationId: Self.conversationId, messageId: waiting.id)
        #expect(harness.recordedRequests.contains("DELETE \(removePath)"))
    }

    @Test("The queue's refusals keep their codes", arguments: [
        (409, "queue_full"),
        (409, "message_started"),
        (404, "queued_message_not_found")
    ])
    func queueRejections(status: Int, code: String) async throws {
        let harness = try RepositoryHarness()
        let removePath = "\(Self.queuePath)/w1"
        harness.stub("DELETE", removePath, status: status, json: #"{"error":"Refused","code":"\#(code)"}"#)
        do {
            try await harness.api.removeQueuedChatMessage(conversationId: Self.conversationId, messageId: "w1")
            Issue.record("Expected a rejection")
        } catch let failure as ChatFailure {
            #expect(failure.rejection?.status == status)
            #expect(failure.rejection?.code == code)
            #expect(failure.rejection?.isExpected == true)
        }
    }

    @Test("Approve and reject post the decision; cancel posts to the run")
    func decisionAndCancel() async throws {
        let harness = try RepositoryHarness()
        let actionPath = "/api/chat/actions/\(Fixture.actionId)"
        let decision = try Self.json(ChatActionDecisionResponse(action: Fixture.action, run: Fixture.run(status: "queued")))
        harness.stub("POST", actionPath, json: decision)
        _ = try await harness.api.decideChatAction(id: Fixture.actionId, approve: true)
        _ = try await harness.api.decideChatAction(id: Fixture.actionId, approve: false)
        let decisions = try harness.recordedBodies("POST", actionPath).map {
            try JSONDecoder().decode(ChatActionDecision.self, from: $0).decision
        }
        #expect(decisions == ["approve", "reject"])

        let cancelPath = "/api/chat/runs/\(Fixture.runId)/cancel"
        harness.stub("POST", cancelPath, json: try Self.json(ChatRunResponse(run: Fixture.run(status: "cancelled"))))
        let run = try await harness.api.cancelChatRun(id: Fixture.runId)
        #expect(run.status == "cancelled")
        #expect(harness.recordedRequests.contains("POST \(cancelPath)"))
    }

    @Test("Create, rename and list build the documented requests")
    func conversationRequests() async throws {
        let harness = try RepositoryHarness()
        let response = try Self.json(ChatConversationResponse(conversation: Self.conversation))
        harness.stub("POST", Self.conversationsPath, status: 201, json: response)
        harness.stub("PATCH", Self.detailPath, json: response)
        harness.stub("GET", Self.conversationsPath, json: try Self.json(ChatConversationsResponse(conversations: [], total: 0)))

        _ = try await harness.api.createChatConversation(id: Self.conversationId)
        _ = try await harness.api.renameChatConversation(id: Self.conversationId, title: nil)
        _ = try await harness.api.listChatConversations()

        let created = try #require(harness.recordedBodies("POST", Self.conversationsPath).first)
        #expect(String(decoding: created, as: UTF8.self) == #"{"id":"\#(Self.conversationId)"}"#)
        let renamed = try #require(harness.recordedBodies("PATCH", Self.detailPath).first)
        #expect(String(decoding: renamed, as: UTF8.self) == #"{"title":null}"#)
        #expect(harness.recordedQueries("GET", Self.conversationsPath) == ["limit=100"])
    }

    @Test("A refused send keeps its code, capability and Retry-After")
    func rejectionBody() async throws {
        let harness = try RepositoryHarness()
        harness.stub(
            "POST", Self.messagesPath, status: 403,
            json: #"{"error":"Budget","code":"budget_exhausted","capability":{"available":false,"blockedReason":"user_budget_exhausted"}}"#
        )
        do {
            _ = try await harness.api.sendChatMessage(conversationId: Self.conversationId, Self.message("Hi"))
            Issue.record("Expected a rejection")
        } catch let failure as ChatFailure {
            let rejection = try #require(failure.rejection)
            #expect(rejection.status == 403)
            #expect(rejection.code == "budget_exhausted")
            #expect(rejection.body?.capability == ChatCapability(available: false, blockedReason: "user_budget_exhausted"))
            #expect(rejection.isExpected)
        }

        harness.stub(
            "POST", Self.messagesPath, status: 429,
            json: #"{"error":"Limit","code":"daily_limit_reached"}"#, headers: ["Retry-After": "3600"]
        )
        do {
            _ = try await harness.api.sendChatMessage(conversationId: Self.conversationId, Self.message("Hi"))
            Issue.record("Expected a rejection")
        } catch let failure as ChatFailure {
            #expect(failure.rejection?.retryAfter == 3600)
            #expect(ChatNotice.forFailure(failure) == .dailyLimit(retryAfter: 3600))
        }
    }

    @Test("The JSON fallback asks for JSON and pages with after")
    func pollingRequest() async throws {
        let harness = try RepositoryHarness()
        let page = ChatEventsResponse(events: Fixture.documentedRun, nextAfter: 13, lastSeq: 13, hasMore: false, activeRun: nil)
        harness.stub("GET", Self.eventsPath, json: try Self.json(page))
        let received = try await harness.api.chatEvents(conversationId: Self.conversationId, after: 4)
        #expect(received.events.count == 13)
        #expect(harness.recordedQueries("GET", Self.eventsPath) == ["after=4&limit=500"])
        #expect(harness.recordedHeaders("GET", Self.eventsPath).first?["Accept"] == "application/json")
    }

    // MARK: - Event stream

    @Test("The stream asks for server-sent events after lastSeq and yields each event")
    func followStream() async throws {
        let harness = try RepositoryHarness()
        harness.stub(
            "GET", Self.eventsPath,
            json: try Self.streamBody(Array(Fixture.documentedRun.suffix(2))), headers: Self.streamHeaders
        )
        var items: [ServerSentEventItem] = []
        try await harness.api.followChatEvents(conversationId: Self.conversationId, after: 11) { item in
            items.append(item)
            return true
        }
        #expect(items.first == .opened)
        #expect(items.contains(.retry(3000)))
        let types = items.compactMap { item -> String? in
            if case let .event(event) = item { return event.event }
            return nil
        }
        #expect(types == ["message_completed", "run_finished"])
        #expect(harness.recordedQueries("GET", Self.eventsPath) == ["after=11"])
        let headers = try #require(harness.recordedHeaders("GET", Self.eventsPath).first)
        #expect(headers["Accept"] == "text/event-stream")
        #expect(headers["Last-Event-ID"] == "11")
        #expect(headers["X-Client-Platform"] == "ios")
    }

    @Test("A stream the server refuses throws its rejection")
    func streamRejected() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.eventsPath, status: 404, json: #"{"error":"Not found","code":"conversation_not_found"}"#)
        do {
            try await harness.api.followChatEvents(conversationId: Self.conversationId, after: 0) { _ in true }
            Issue.record("Expected a rejection")
        } catch let failure as ChatFailure {
            #expect(failure.rejection?.status == 404)
            #expect(failure.rejection?.code == "conversation_not_found")
            #expect(ChatStore.followRecovery(after: failure) == .missing)
        }
    }

    @Test("A 426 on the stream trips the update gate")
    func streamUpdateRequired() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.eventsPath, status: 426, json: #"{"minVersion":"9.9.9"}"#)
        do {
            try await harness.api.followChatEvents(conversationId: Self.conversationId, after: 0) { _ in true }
            Issue.record("Expected update required")
        } catch let failure as ChatFailure {
            guard case .transport(.updateRequired(minVersion: "9.9.9")) = failure else {
                Issue.record("Unexpected failure \(failure)")
                return
            }
        }
        #expect(harness.api.updateGate.minVersion == "9.9.9")
    }

    // MARK: - Store

    private static func store(_ harness: RepositoryHarness) -> ChatStore {
        harness.makeChatStore(outbox: harness.makeOutbox())
    }

    @Test("A first message creates the chat, follows the run to its end and refreshes what changed")
    func sendAndFollow() async throws {
        let harness = try RepositoryHarness()
        harness.stub(
            "POST", Self.conversationsPath, status: 201,
            json: try Self.json(ChatConversationResponse(conversation: Self.conversation))
        )
        harness.stub("POST", Self.messagesPath, status: 202, json: try Self.accepted(runStatus: "running"))
        harness.stub("GET", Self.eventsPath, json: try Self.streamBody(Fixture.documentedRun), headers: Self.streamHeaders)
        var titled = Self.conversation
        titled.title = "Log 150 g yogurt"
        harness.stub("GET", Self.conversationsPath, json: try Self.json(ChatConversationsResponse(
            conversations: [ChatConversationListItem(
                id: titled.id, title: titled.title, lastMessageAt: titled.lastMessageAt, lastSeq: 13
            )],
            total: 1
        )))
        let outbox = harness.makeOutbox()
        let store = harness.makeChatStore(outbox: outbox)
        let recorder = ChatHookRecorder()
        store.refreshData = { plan, _ in recorder.plans.append(plan) }
        outbox.prepareToSend = { recorder.drains += 1 }

        await store.open(ChatRoute(id: Self.conversationId, isNew: true))
        #expect(store.detailState == .loaded)
        store.send(text: "  Log 150 g yogurt  ", images: [], in: Self.conversationId, contextDate: "2026-11-18")
        #expect(store.pending.count == 1)

        await Self.waitUntil { store.transcript.lastSeq == 13 && store.connection == .idle }
        await Self.waitUntil { !recorder.plans.isEmpty }
        await store.refreshTask?.value

        #expect(store.pending.isEmpty)
        #expect(store.transcript.messages == [Fixture.userMessage, Fixture.finalMessage])
        #expect(store.transcript.activeRun == nil)
        #expect(recorder.drains == 1)
        #expect(recorder.plans.reduce(into: Set<String>()) { $0.formUnion($1.entryDates) } == ["2026-11-18"])
        #expect(store.capability == ChatCapability(available: true, remainingBudgetUsd: 9.98))
        #expect(harness.recordedQueries("GET", Self.eventsPath).first == "after=0")

        let body = try #require(harness.recordedBodies("POST", Self.messagesPath).first)
        let sent = try JSONDecoder().decode(ChatMessageCreate.self, from: body)
        #expect(sent.text == "Log 150 g yogurt")
        #expect(sent.context?.date == "2026-11-18")
        #expect(UUID(uuidString: sent.id) != nil)
        #expect(sent.id == sent.id.lowercased())
        await Self.waitUntil { store.conversations.first?.title != nil }
        #expect(store.conversations.map(\.id) == [Self.conversationId])
        #expect(store.conversations.first?.title == "Log 150 g yogurt")
    }

    @Test("A message the server did not answer waits, and goes out under its id without creating the chat again")
    func retryReusesId() async throws {
        let harness = try RepositoryHarness()
        harness.stub(
            "POST", Self.conversationsPath, status: 201,
            json: try Self.json(ChatConversationResponse(conversation: Self.conversation))
        )
        harness.stubError("POST", Self.messagesPath, code: .notConnectedToInternet)
        let outbox = harness.makeOutbox()
        let store = harness.makeChatStore(outbox: outbox)
        await store.open(ChatRoute(id: Self.conversationId, isNew: true))
        store.send(text: "Hello", images: [], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.pending.first?.state != .sending }
        #expect(store.pending.first?.state == .waiting)

        harness.stub("POST", Self.messagesPath, status: 202, json: try Self.accepted(runStatus: "completed"))
        harness.stub("GET", Self.detailPath, json: try Self.json(ChatConversationDetailResponse(
            conversation: Self.conversation,
            messages: [Fixture.userMessage, Fixture.finalMessage],
            pendingActions: [],
            activeRun: nil,
            lastSeq: 13,
            capability: ChatCapability(available: true)
        )))
        outbox.retryNow()
        await Self.waitUntil { store.pending.isEmpty && store.transcript.lastSeq == 13 }

        let ids = try harness.recordedBodies("POST", Self.messagesPath).map {
            try JSONDecoder().decode(ChatMessageCreate.self, from: $0).id
        }
        #expect(ids.count == 2)
        #expect(Set(ids).count == 1)
        #expect(harness.recordedRequests.filter { $0 == "POST \(Self.conversationsPath)" }.count == 1)
        #expect(store.transcript.messages.count == 2)
    }

    @Test("A send the server refuses for budget keeps the message and stores the capability")
    func refusedSend() async throws {
        let harness = try RepositoryHarness()
        harness.stub(
            "POST", Self.conversationsPath, status: 201,
            json: try Self.json(ChatConversationResponse(conversation: Self.conversation))
        )
        harness.stub(
            "POST", Self.messagesPath, status: 403,
            json: #"{"error":"Budget","code":"budget_exhausted","capability":{"available":false,"blockedReason":"user_budget_exhausted"}}"#
        )
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: true))
        store.send(text: "Hello", images: [], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.pending.first?.state != .sending }
        #expect(store.pending.first?.state == .failed(.budgetExhausted))
        #expect(store.capability?.available == false)
        #expect(store.unavailableNotice == .budgetExhausted)
    }

    private static func detail(
        messages: [ChatMessage] = [],
        lastSeq: Int = 0,
        activeRun: ChatRun? = nil
    ) throws -> String {
        try json(ChatConversationDetailResponse(
            conversation: conversation,
            messages: messages,
            pendingActions: [],
            activeRun: activeRun,
            lastSeq: lastSeq,
            capability: ChatCapability(available: true)
        ))
    }

    private static func sharedImages(_ count: Int) -> [UIImage] {
        (0 ..< count).map { _ in UIImage() }
    }

    private static func photoMessage(_ count: Int) -> ChatMessage {
        var message = Fixture.userMessage
        message.parts = (0 ..< count).map {
            ChatMessagePart(type: ChatMessagePart.imageType, url: "/uploads/\($0).webp")
        }
        return message
    }

    @Test("Photos shared to a new chat reach its composer once it is open")
    func sharePhotosToNewChat() async throws {
        let store = Self.store(try RepositoryHarness())
        let route = store.startNewChat()
        #expect(!store.share(Self.sharedImages(2), to: route))
        #expect(store.requestedRoute == route)
        #expect(store.readyPhotos(for: route.id) == nil)

        await store.open(route)
        let taken = try #require(store.takeReadyPhotos(for: route.id, attached: 0))
        #expect(taken.images.count == 2)
        #expect(!taken.leftOut)
        #expect(store.takeReadyPhotos(for: route.id, attached: 0) == nil)
    }

    @Test("Photos shared to an existing chat fill what its message and its photos leave", arguments: [
        (0, 0, 5),
        (0, 3, 2),
        (18, 0, 2),
        (20, 0, 0)
    ])
    func sharePhotosToExistingChat(held: Int, attached: Int, taken: Int) async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(messages: [Self.photoMessage(held)], lastSeq: 1))
        let store = Self.store(harness)
        let route = ChatRoute(id: Self.conversationId, isNew: false)
        #expect(!store.share(Self.sharedImages(5), to: route))
        await store.open(route)
        #expect(store.readyPhotos(for: "another-chat") == nil)

        let result = try #require(store.takeReadyPhotos(for: route.id, attached: attached))
        #expect(result.images.count == taken)
        #expect(result.leftOut == (taken < 5))
    }

    @Test("Photos shared to the chat on screen go to its composer without opening it again")
    func sharePhotosToShownChat() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(lastSeq: 1))
        let store = Self.store(harness)
        let route = ChatRoute(id: Self.conversationId, isNew: false)
        await store.open(route)

        #expect(store.share(Self.sharedImages(1), to: route))
        #expect(store.requestedRoute == nil)
        #expect(store.replacement == nil)
        #expect(store.takeReadyPhotos(for: route.id, attached: 0)?.images.count == 1)
    }

    @Test("Photos shared to another chat ask the one on screen to make way")
    func sharePhotosPastShownChat() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(lastSeq: 1))
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: false))
        let other = store.startNewChat()

        #expect(store.share(Self.sharedImages(1), to: other))
        #expect(store.requestedRoute == nil)
        #expect(store.replacement == ChatReplacement(shownId: Self.conversationId, route: other))
        #expect(store.readyPhotos(for: Self.conversationId) == nil)
    }

    @Test("Photos shared after the chat was left open it again")
    func sharePhotosToLeftChat() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(lastSeq: 1))
        let store = Self.store(harness)
        let route = ChatRoute(id: Self.conversationId, isNew: false)
        await store.open(route)
        store.close(route.id)

        #expect(!store.share(Self.sharedImages(1), to: route))
        #expect(store.requestedRoute == route)
        #expect(store.replacement == nil)
    }

    private static func stubCreate(_ harness: RepositoryHarness) throws {
        harness.stub(
            "POST", conversationsPath, status: 201,
            json: try json(ChatConversationResponse(conversation: conversation))
        )
    }

    @Test("A conversation read that predates a send keeps the sent message")
    func readRacingSend() async throws {
        let harness = try RepositoryHarness()
        try Self.stubCreate(harness)
        harness.stub("POST", Self.messagesPath, status: 202, json: try Self.accepted(runStatus: "completed"))
        harness.stub("GET", Self.detailPath, json: try Self.detail(), delayMs: 400)
        let store = Self.store(harness)

        let opening = Task { await store.open(ChatRoute(id: Self.conversationId, isNew: false)) }
        await Self.waitUntil { harness.recordedRequests.contains("GET \(Self.detailPath)") }
        store.send(text: "Log 150 g yogurt", images: [], in: Self.conversationId, contextDate: nil)
        await opening.value
        await Self.waitUntil {
            store.pending.isEmpty && harness.recordedRequests.filter { $0 == "GET \(Self.detailPath)" }.count >= 2
        }
        await Self.waitUntil { store.detailState == .loaded }
        try await Task.sleep(for: .milliseconds(500))

        #expect(store.transcript.messages.map(\.id) == [Fixture.userMessageId])
        #expect(store.transcript.activeRun == nil)
    }

    @Test("Discarding a send of unknown outcome reads the chat first, so a message that landed stays")
    func discardAfterUnknownOutcome() async throws {
        let harness = try RepositoryHarness()
        try Self.stubCreate(harness)
        harness.stubError("POST", Self.messagesPath, code: .networkConnectionLost)
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: true))
        store.send(text: "Hello", images: [], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.pending.first?.state != .sending }
        let failed = try #require(store.pending.first)
        #expect(failed.state == .waiting)
        #expect(failed.mayHaveLanded)

        var landed = Fixture.userMessage
        landed = ChatMessage(
            id: failed.messageId, conversationId: landed.conversationId, role: "user", status: "completed",
            runId: landed.runId, parts: landed.parts
        )
        harness.stub("GET", Self.detailPath, json: try Self.detail(messages: [landed], lastSeq: 1))
        let kept = await store.discard(failed.id)
        #expect(kept == nil)
        #expect(store.pending.isEmpty)
        #expect(store.transcript.messages.map(\.id) == [failed.messageId])
    }

    @Test("Discarding without the server hands the message back at once")
    func discardWithoutServer() async throws {
        let harness = try RepositoryHarness()
        try Self.stubCreate(harness)
        harness.stubError("POST", Self.messagesPath, code: .networkConnectionLost)
        harness.stubError("GET", Self.detailPath, code: .notConnectedToInternet)
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: true))
        store.send(text: "Hello", images: [], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.pending.first?.state != .sending }
        let waiting = try #require(store.pending.first)

        let message = await store.discard(waiting.id)

        #expect(message?.text == "Hello")
        #expect(store.pending.isEmpty)
        store.resetAccountState()
    }

    @Test("A run that ends before its answer still says how it ended")
    func runEndedWithoutMessage() async throws {
        let harness = try RepositoryHarness()
        try Self.stubCreate(harness)
        harness.stub("POST", Self.messagesPath, status: 202, json: try Self.accepted(runStatus: "queued"))
        var created = ChatEvent(seq: 1, type: ChatEventType.messageCreated, runId: Fixture.runId)
        created.message = Fixture.userMessage
        var finished = ChatEvent(seq: 2, type: ChatEventType.runFinished, runId: Fixture.runId)
        finished.status = "cancelled"
        finished.reason = "user_cancelled"
        finished.run = Fixture.run(status: "cancelled")
        harness.stub("GET", Self.eventsPath, json: try Self.streamBody([created, finished]), headers: Self.streamHeaders)
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: true))
        store.send(text: "Hello", images: [], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.transcript.lastSeq == 2 && store.connection == .idle }
        #expect(store.notice == .stopped)
        #expect(store.transcript.activeRun == nil)
    }

    private static func photo() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4)).image { context in
            UIColor.orange.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
        }
    }

    @Test("A message a full chat refused moves to a new chat with its photos")
    func moveToNewChat() async throws {
        let harness = try RepositoryHarness()
        try Self.stubCreate(harness)
        harness.stub(
            "POST", "/api/ai-tasks/photo",
            json: #"{"photoUrl":"/uploads/aa11.webp","photoUrls":["/uploads/aa11.webp"]}"#
        )
        harness.stub(
            "POST", Self.messagesPath, status: 409,
            json: #"{"error":"Too long","code":"conversation_too_long"}"#
        )
        let store = Self.store(harness)
        let photo = Self.photo()
        await store.open(ChatRoute(id: Self.conversationId, isNew: true))
        store.send(text: "One more", images: [photo], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.pending.first?.state != .sending }
        let failed = try #require(store.pending.first)
        #expect(failed.state == .failed(.conversationTooLong))
        #expect(!failed.mayHaveLanded)
        let body = try #require(harness.recordedBodies("POST", Self.messagesPath).first)
        #expect(try JSONDecoder().decode(ChatMessageCreate.self, from: body).imageFilenames == ["/uploads/aa11.webp"])

        let route = store.moveToNewChat(failed.id)
        #expect(route.isNew)
        #expect(store.draft(for: route.id) == "One more")
        #expect(store.attachments(for: route.id).count == 1)
        #expect(store.pending.isEmpty)
    }

    @Test("A replayed send whose run ended before an answer says how it ended")
    func replayedRunWithoutAnswer() async throws {
        let harness = try RepositoryHarness()
        try Self.stubCreate(harness)
        var cancelled = Fixture.run(status: "cancelled")
        cancelled.reason = "user_cancelled"
        cancelled.assistantMessageId = nil
        harness.stub("POST", Self.messagesPath, status: 202, json: try Self.json(ChatMessageAcceptedResponse(
            message: Fixture.userMessage, run: cancelled, seq: 1
        )))
        harness.stub("GET", Self.detailPath, json: try Self.detail(messages: [Fixture.userMessage], lastSeq: 2))
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: true))
        store.send(text: "Hello", images: [], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.notice != nil }
        #expect(store.notice == .stopped)
        #expect(store.transcript.messages.map(\.id) == [Fixture.userMessageId])
    }

    @Test("Try again asks in a new message, once, and leaves the composer's draft and photos alone")
    func retryAnswer() async throws {
        let harness = try RepositoryHarness()
        var failed = Fixture.finalMessage
        failed.status = "failed"
        failed.reason = "api_error"
        harness.stub("GET", Self.detailPath, json: try Self.detail(messages: [Fixture.userMessage, failed], lastSeq: 13))
        harness.stub("POST", Self.messagesPath, status: 202, json: try Self.accepted(runStatus: "completed"), delayMs: 200)
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: false))
        store.setDraft("half a thought", for: Self.conversationId)
        store.setAttachments([UIImage()], for: Self.conversationId)

        store.retryAnswer(in: Self.conversationId, contextDate: "2026-11-18")
        store.retryAnswer(in: Self.conversationId, contextDate: "2026-11-18")
        #expect(store.pending.count == 1)
        await Self.waitUntil { store.pending.isEmpty }

        let bodies = harness.recordedBodies("POST", Self.messagesPath)
        #expect(bodies.count == 1)
        let sent = try JSONDecoder().decode(ChatMessageCreate.self, from: try #require(bodies.first))
        #expect(["Please try again.", "Bitte versuch es noch einmal."].contains(sent.text))
        #expect(sent.imageFilenames == nil)
        #expect(sent.context?.date == "2026-11-18")
        #expect(sent.id != Fixture.userMessageId)
        #expect(store.draft(for: Self.conversationId) == "half a thought")
        #expect(store.attachments(for: Self.conversationId).count == 1)
        #expect(harness.recordedRequests.filter { $0.hasPrefix("POST") } == ["POST \(Self.messagesPath)"])
    }

    private static var failedAnswer: ChatMessage {
        var failed = Fixture.finalMessage
        failed.status = "failed"
        failed.reason = "api_error"
        return failed
    }

    @Test("Try again does nothing while the chat's run is still active")
    func retryAnswerWaitsForRun() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(
            messages: [Fixture.userMessage, Self.failedAnswer],
            lastSeq: 13,
            activeRun: Fixture.run(status: "awaiting_confirmation")
        ))
        harness.stub("GET", Self.eventsPath, json: try Self.json(ChatEventsResponse(
            events: [], nextAfter: 13, lastSeq: 13, hasMore: false, activeRun: Fixture.run(status: "awaiting_confirmation")
        )))
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: false))
        #expect(store.transcript.isRunActive)

        store.retryAnswer(in: Self.conversationId, contextDate: nil)
        #expect(store.pending.isEmpty)
        #expect(!harness.recordedRequests.contains("POST \(Self.messagesPath)"))
    }

    @Test("Try again does nothing while a message of the chat waits to be sent")
    func retryAnswerWaitsForUnsent() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(
            messages: [Fixture.userMessage, Self.failedAnswer], lastSeq: 13
        ))
        harness.stubError("POST", Self.messagesPath, code: .notConnectedToInternet)
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: false))
        store.send(text: "Hello", images: [], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.pending.first?.state != .sending }
        #expect(store.pending.first?.state == .waiting)
        let attempts = harness.recordedRequests.filter { $0 == "POST \(Self.messagesPath)" }.count

        store.retryAnswer(in: Self.conversationId, contextDate: nil)
        #expect(store.pending.count == 1)
        #expect(store.pending.first?.text == "Hello")
        #expect(harness.recordedRequests.filter { $0 == "POST \(Self.messagesPath)" }.count == attempts)
    }

    @Test("A chat that holds its 40 messages offers no Try again")
    func retryAnswerFullChat() async throws {
        let harness = try RepositoryHarness()
        var messages: [ChatMessage] = []
        for index in 0 ..< ChatLimits.maxUserMessagesPerConversation - 1 {
            messages.append(ChatMessage(
                id: "user-\(index)", conversationId: Self.conversationId, role: "user", status: "completed",
                parts: [ChatMessagePart(type: "text", text: "Question \(index)")]
            ))
            messages.append(ChatMessage(
                id: "answer-\(index)", conversationId: Self.conversationId, role: "assistant", status: "completed",
                parts: [ChatMessagePart(type: "text", text: "Answer \(index)")]
            ))
        }
        messages.append(Fixture.userMessage)
        messages.append(Self.failedAnswer)
        harness.stub("GET", Self.detailPath, json: try Self.detail(messages: messages, lastSeq: 13))
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: false))
        #expect(store.transcript.userMessageCount == ChatLimits.maxUserMessagesPerConversation)

        store.retryAnswer(in: Self.conversationId, contextDate: nil)
        #expect(store.pending.isEmpty)
        #expect(!harness.recordedRequests.contains("POST \(Self.messagesPath)"))
    }

    @Test("A Try again a full chat refused hands the question, not itself, to a new chat")
    func retryAnswerMovesQuestion() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(
            messages: [Fixture.userMessage, Self.failedAnswer], lastSeq: 13
        ))
        harness.stub(
            "POST", Self.messagesPath, status: 409,
            json: #"{"error":"Too long","code":"conversation_too_long"}"#
        )
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: false))
        store.retryAnswer(in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { store.pending.first?.state != .sending }
        let refused = try #require(store.pending.first)
        #expect(refused.isRetry)
        #expect(refused.state == .failed(.conversationTooLong))

        let route = store.moveToNewChat(refused.id)
        #expect(route.isNew)
        #expect(store.draft(for: route.id) == "Log 150 g yogurt, delete the old one")
        #expect(store.attachments(for: route.id).isEmpty)
        #expect(store.pending.isEmpty)
    }

    @Test("Messages written while one is on its way follow it in order")
    func sendsInOrder() async throws {
        let harness = try RepositoryHarness()
        try Self.stubCreate(harness)
        harness.stub("POST", Self.messagesPath, status: 202, json: try Self.accepted(runStatus: "completed"), delayMs: 200)
        harness.stub("GET", Self.detailPath, json: try Self.detail(messages: [Fixture.userMessage], lastSeq: 1))
        let store = Self.store(harness)
        await store.open(ChatRoute(id: Self.conversationId, isNew: true))
        store.send(text: "Hello", images: [], in: Self.conversationId, contextDate: nil)
        store.send(text: "One more thing", images: [], in: Self.conversationId, contextDate: nil)
        #expect(store.pending.map(\.text) == ["Hello", "One more thing"])
        #expect(store.pending.allSatisfy { $0.state == .sending })

        await Self.waitUntil { store.pending.isEmpty }

        let texts = try harness.recordedBodies("POST", Self.messagesPath).map {
            try JSONDecoder().decode(ChatMessageCreate.self, from: $0).text
        }
        #expect(texts == ["Hello", "One more thing"])
        #expect(harness.recordedRequests.filter { $0 == "POST \(Self.conversationsPath)" }.count == 1)
    }

    @Test("After sign-out, a send that was out writes nothing")
    func resetDropsLateResults() async throws {
        let harness = try RepositoryHarness()
        harness.stub(
            "POST", Self.conversationsPath, status: 201,
            json: try Self.json(ChatConversationResponse(conversation: Self.conversation)), delayMs: 300
        )
        let outbox = harness.makeOutbox()
        let store = harness.makeChatStore(outbox: outbox)
        await store.open(ChatRoute(id: Self.conversationId, isNew: true))
        store.send(text: "Hello", images: [], in: Self.conversationId, contextDate: nil)
        await Self.waitUntil { harness.recordedRequests.contains("POST \(Self.conversationsPath)") }
        outbox.clear()
        store.resetAccountState()
        try await Task.sleep(for: .milliseconds(500))
        #expect(store.conversations.isEmpty)
        #expect(store.pending.isEmpty)
        #expect(store.openId == nil)
        #expect(!harness.recordedRequests.contains("POST \(Self.messagesPath)"))
    }

    @Test("A run left behind is still watched for the data it changes")
    func watchAfterLeaving() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.detailPath, json: try Self.detail(
            messages: [Fixture.userMessage], lastSeq: 1, activeRun: Fixture.run(status: "running")
        ))
        let events = Array(Fixture.documentedRun.dropFirst(1))
        harness.stub("GET", Self.eventsPath, json: try Self.json(ChatEventsResponse(
            events: events, nextAfter: 13, lastSeq: 13, hasMore: false, activeRun: nil
        )))
        let store = Self.store(harness)
        let recorder = ChatHookRecorder()
        store.refreshData = { plan, _ in recorder.plans.append(plan) }
        await store.open(ChatRoute(id: Self.conversationId, isNew: false))
        store.close(Self.conversationId)
        await Self.waitUntil { !recorder.plans.isEmpty }
        await store.refreshTask?.value
        #expect(recorder.plans.reduce(into: Set<String>()) { $0.formUnion($1.entryDates) } == ["2026-11-18"])
        #expect(store.capability == ChatCapability(available: true, remainingBudgetUsd: 9.98))
    }

    @Test("An event that cannot be read keeps its seq and is skipped")
    func unreadableEvent() throws {
        let event = try #require(ChatStore.decodeEvent(#"{"seq":7,"type":"text_delta","partIndex":"zero"}"#))
        #expect(event.seq == 7)
        #expect(event.type == ChatStore.unreadableEventType)
        #expect(ChatStore.decodeEvent("not json") == nil)
        var transcript = ChatTranscript(lastSeq: 6)
        #expect(transcript.apply(event).outcome == .skipped)
        #expect(transcript.lastSeq == 7)
    }

    @Test("Drafts are kept per conversation and dropped when it is deleted")
    func drafts() async throws {
        let harness = try RepositoryHarness()
        let store = Self.store(harness)
        store.setDraft("half a thought", for: "a")
        store.setDraft("", for: "b")
        #expect(store.draft(for: "a") == "half a thought")
        #expect(store.draft(for: "b").isEmpty)
        let reloaded = Self.store(harness)
        #expect(reloaded.draft(for: "a") == "half a thought")
        let deleted = await store.deleteConversation(id: "a")
        #expect(deleted == nil)
        #expect(store.draft(for: "a").isEmpty)
        #expect(harness.recordedRequests.isEmpty)
    }
}
