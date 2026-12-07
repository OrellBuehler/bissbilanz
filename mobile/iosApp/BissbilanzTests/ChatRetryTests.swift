@testable import Bissbilanz
import Foundation
import Testing

@Suite("Chat retry")
struct ChatRetryTests {
    private typealias Fixture = ChatEventFixtures

    private static func answer(status: String, reason: String? = nil) -> ChatMessage {
        ChatMessage(
            id: Fixture.assistantMessageId,
            conversationId: Fixture.conversationId,
            role: "assistant",
            status: status,
            reason: reason,
            runId: Fixture.runId,
            parts: [ChatMessagePart(type: "tool", name: "search_foods", label: "Searching your foods", status: "ok")]
        )
    }

    private static func offers(
        _ message: ChatMessage,
        isLast: Bool = true,
        run: ChatRun? = nil,
        hasPending: Bool = false,
        canSend: Bool = true
    ) -> Bool {
        ChatRetry.offersRetry(message, isLast: isLast, run: run, hasPending: hasPending, canSend: canSend)
    }

    @Test("The failed answer the chat ends with offers Try again")
    func lastFailedAnswer() {
        #expect(Self.offers(Self.answer(status: "failed", reason: "api_error")))
        #expect(Self.offers(Self.answer(status: "failed", reason: "internal_error")))
        #expect(Self.offers(Self.answer(status: "failed")))
        #expect(Self.offers(Self.answer(status: "interrupted", reason: "server_restart")))
    }

    @Test("A failure this build does not know can be tried again")
    func unknownReason() {
        #expect(Self.offers(Self.answer(status: "failed", reason: "something_new")))
    }

    @Test("An ending a second attempt cannot change offers nothing")
    func finalReasons() {
        for reason in [
            "not_configured", "disabled", "no_access", "user_budget_exhausted", "global_budget_exhausted",
            "refusal", "conversation_too_long", "images_unsupported",
        ] {
            #expect(!Self.offers(Self.answer(status: "failed", reason: reason)), "\(reason)")
        }
    }

    @Test("A finished, stopped or still running answer offers nothing")
    func otherEndings() {
        #expect(!Self.offers(Self.answer(status: "completed")))
        #expect(!Self.offers(Self.answer(status: "completed", reason: "output_limit")))
        #expect(!Self.offers(Self.answer(status: "completed", reason: "iteration_limit")))
        #expect(!Self.offers(Self.answer(status: "cancelled", reason: "user_cancelled")))
        #expect(!Self.offers(Self.answer(status: "cancelled", reason: "action_expired")))
        #expect(!Self.offers(Self.answer(status: "in_progress")))
        #expect(!Self.offers(Self.answer(status: "a_status_from_later")))
    }

    @Test("Only the last message offers it: an older failure stays as it is")
    func onlyTheLast() {
        #expect(!Self.offers(Self.answer(status: "failed", reason: "api_error"), isLast: false))
    }

    @Test("Nothing while a run is active; a run already over does not block it")
    func activeRun() {
        let failed = Self.answer(status: "failed", reason: "api_error")
        for status in ["queued", "running", "awaiting_confirmation"] {
            #expect(!Self.offers(failed, run: Fixture.run(status: status)), "\(status)")
        }
        #expect(Self.offers(failed, run: Fixture.run(status: "failed")))
    }

    @Test("Nothing while a message is on its way or the chat cannot take one")
    func sendingOrUnavailable() {
        let failed = Self.answer(status: "failed", reason: "api_error")
        #expect(!Self.offers(failed, hasPending: true))
        #expect(!Self.offers(failed, canSend: false))
    }

    @Test("The user's own message never offers it")
    func userMessage() {
        var message = Fixture.userMessage
        message.status = "failed"
        #expect(!Self.offers(message))
    }
}
