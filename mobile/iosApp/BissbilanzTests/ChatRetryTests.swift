@testable import Bissbilanz
import Foundation
import Testing
import UIKit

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
        canSend: Bool = true,
        userMessages: Int = 1
    ) -> Bool {
        ChatRetry.offersRetry(
            message,
            isLast: isLast,
            run: run,
            hasPending: hasPending,
            canSend: canSend,
            userMessages: userMessages
        )
    }

    private static func user(_ id: String, _ text: String, runId: String? = nil) -> ChatMessage {
        ChatMessage(
            id: id,
            conversationId: Fixture.conversationId,
            role: "user",
            status: "completed",
            runId: runId,
            parts: [ChatMessagePart(type: "text", text: text)]
        )
    }

    private static func photos(_ id: String) -> ChatMessage {
        ChatMessage(
            id: id,
            conversationId: Fixture.conversationId,
            role: "user",
            status: "completed",
            parts: [ChatMessagePart(type: "image", url: "/uploads/plate.webp")]
        )
    }

    private static func reply(_ id: String, runId: String, reason: String) -> ChatMessage {
        ChatMessage(
            id: id,
            conversationId: Fixture.conversationId,
            role: "assistant",
            status: "failed",
            reason: reason,
            runId: runId,
            parts: []
        )
    }

    @Test("The failed answer the chat ends with offers Try again")
    func lastFailedAnswer() {
        #expect(Self.offers(Self.answer(status: "failed", reason: "api_error")))
        #expect(Self.offers(Self.answer(status: "failed", reason: "internal_error")))
        #expect(Self.offers(Self.answer(status: "failed")))
        #expect(Self.offers(Self.answer(status: "interrupted", reason: "server_restart")))
        #expect(Self.offers(Self.answer(status: "interrupted")))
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

    @Test("Nothing once the chat holds its 40 messages: the server would refuse the 41st")
    func fullChat() {
        let failed = Self.answer(status: "failed", reason: "api_error")
        #expect(Self.offers(failed, userMessages: ChatLimits.maxUserMessagesPerConversation - 1))
        #expect(!Self.offers(failed, userMessages: ChatLimits.maxUserMessagesPerConversation))
        #expect(!Self.offers(failed, userMessages: ChatLimits.maxUserMessagesPerConversation + 1))
    }

    @Test("The question a Try again stands for skips the Try agains in either language")
    func question() {
        let messages = [
            Self.user("first", "What did I eat yesterday?"),
            Self.answer(status: "completed"),
            Self.user("second", "  How much protein is left today?  "),
            Self.answer(status: "failed", reason: "api_error"),
            Self.user("retry-en", "Please try again."),
            Self.answer(status: "failed", reason: "api_error"),
            Self.user("retry-de", "Bitte versuch es noch einmal."),
            Self.answer(status: "interrupted"),
        ]
        #expect(ChatRetry.question(in: messages) == "How much protein is left today?")
        #expect(ChatRetry.question(in: Array(messages.prefix(2))) == "What did I eat yesterday?")
        #expect(ChatRetry.question(in: Array(messages.suffix(4))) == nil)
        #expect(ChatRetry.question(in: []) == nil)
    }

    @Test("A question of photos alone hands over nothing, never an older question already answered")
    func photoOnlyQuestion() {
        let messages = [
            Self.user("older", "Log 150 g yogurt"),
            Self.answer(status: "completed"),
            Self.photos("plate"),
            Self.answer(status: "failed", reason: "api_error"),
            Self.user("retry", "Please try again."),
            Self.answer(status: "failed", reason: "conversation_too_long"),
        ]
        #expect(ChatRetry.question(in: messages) == nil)
        #expect(ChatRetry.question(in: Array(messages.prefix(4))) == nil)
        #expect(ChatRetry.question(answeredBy: messages.last, in: messages) == nil)
    }

    @Test("A full chat's answer hands over the question its run answered, through a Try again")
    func questionAnsweredBy() {
        let question = Self.user("question", "What did I eat yesterday?", runId: "run-1")
        let failed = Self.reply("failed", runId: "run-1", reason: "api_error")
        let retry = Self.user("retry", "Please try again.", runId: "run-2")
        let full = Self.reply("full", runId: "run-2", reason: "conversation_too_long")
        let unanswered = Self.user("later", "And today?", runId: "run-3")
        let messages = [question, failed, retry, full]
        #expect(ChatRetry.question(answeredBy: full, in: messages) == "What did I eat yesterday?")
        #expect(ChatRetry.question(answeredBy: full, in: messages + [unanswered]) == "What did I eat yesterday?")
        #expect(ChatRetry.question(answeredBy: nil, in: messages + [unanswered]) == "And today?")
        #expect(ChatRetry.question(answeredBy: nil, in: messages) == "What did I eat yesterday?")
    }

    @Test("Edit puts an unsent message back in the composer, but never a Try again")
    func composerText() {
        let typed = ChatPendingMessage(
            id: UUID(),
            messageId: "message-1",
            conversationId: Fixture.conversationId,
            text: "Log a banana",
            images: [],
            imageFilenames: [],
            context: ChatMessageContext(date: nil, timezone: "Europe/Zurich", locale: "en"),
            state: .failed(.offline)
        )
        var retry = typed
        retry.isRetry = true
        #expect(ChatRetry.composerText(restoring: typed, after: "") == "Log a banana")
        #expect(ChatRetry.composerText(restoring: typed, after: "Also") == "Also\n\nLog a banana")
        #expect(ChatRetry.composerText(restoring: retry, after: "") == nil)
        #expect(ChatRetry.composerText(restoring: retry, after: "Also") == nil)
    }

    @Test("The user's own message never offers it")
    func userMessage() {
        var message = Fixture.userMessage
        message.status = "failed"
        #expect(!Self.offers(message))
    }
}
