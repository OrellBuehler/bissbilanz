@testable import Bissbilanz
import SwiftUI
import Testing
import UIKit

extension SnapshotTests {
    /// The assistant chat's transcript, light and dark: an answer after eleven
    /// lookups with its steps folded into one row (closed and opened) and the
    /// copy button under it, a one-step answer, an answer still looking things
    /// up, one stopped during a step, two failed answers of which only the last
    /// offers Try again, the closed row in German, where a long step label
    /// gives way to "11 Schritte", two messages waiting behind a running answer,
    /// and two the server does not have yet: one waits for it, one was refused.
    /// Also Today's note that the assistant was enabled.
    @MainActor
    @Suite
    struct Chat {
        @Test func stepsCollapsed() async throws {
            try await snapshotTranscript(Self.finishedTurns)
        }

        @Test func stepsExpanded() async throws {
            let group = try #require(Self.expandableGroupId(of: Self.answer))
            try await snapshotTranscript(Self.finishedTurns, expanded: [group])
        }

        @Test func stepsRunning() async throws {
            try await snapshotTranscript([Self.question, Self.runningAnswer], streaming: Self.runningAnswer.id)
        }

        @Test func stepsStopped() async throws {
            try await snapshotTranscript([Self.question, Self.stoppedAnswer])
        }

        @Test func stepsGerman() async throws {
            try await snapshotTranscript(Self.germanTurns, locale: .de, styles: [.light])
        }

        @Test func unlockedNotice() async throws {
            try await snapshotNotice(ChatUnlockedNotice(onOpen: {}, onDismiss: {}))
        }

        @Test func unlockedNoticeGerman() async throws {
            try await snapshotNotice(ChatUnlockedNotice(onOpen: {}, onDismiss: {}), locale: .de, styles: [.light])
        }

        /// Two failed answers: only the one the chat ends with offers Try again.
        @Test func failedRetry() async throws {
            try await snapshotTranscript([
                Self.question,
                Self.failedAnswer("chat-failed-first"),
                Self.user("chat-try-again", "Please try again."),
                Self.failedAnswer("chat-failed-last"),
            ])
        }

        /// One message the user has to send again, one that goes out by itself.
        @Test func queuedAndHeld() async throws {
            try await snapshotTranscript(
                [Self.question, Self.runningAnswer],
                streaming: Self.runningAnswer.id,
                queued: [
                    ChatQueuedMessage(
                        id: "chat-held", text: "And the week before?", imageUrls: [], holdReason: "stopped"
                    ),
                    ChatQueuedMessage(id: "chat-waiting", text: "Log 150 g skyr for breakfast", imageUrls: [])
                ]
            )
        }

        /// One message that goes out by itself, one the server did not take.
        @Test func waitingForServer() async throws {
            try await snapshotTranscript([Self.question, Self.answer], pending: Self.unsent)
        }

        @Test func waitingForServerGerman() async throws {
            try await snapshotTranscript([], pending: Self.unsent, locale: .de, styles: [.light])
        }

        private static var unsent: [ChatPendingMessage] {
            [
                pending("chat-unsent", "Log 150 g skyr for breakfast", state: .waiting),
                pending("chat-refused", "And a banana", state: .failed(.failed)),
            ]
        }

        private static func pending(
            _ id: String,
            _ text: String,
            state: ChatPendingMessage.State
        ) -> ChatPendingMessage {
            ChatPendingMessage(
                id: id,
                messageId: id,
                conversationId: "chat",
                text: text,
                images: [],
                context: ChatMessageContext(),
                state: state
            )
        }

        private static var finishedTurns: [ChatMessage] {
            [Self.question, Self.answer, Self.logRequest, Self.logAnswer]
        }

        private static var question: ChatMessage {
            user("chat-question", "How much protein did I get this week, and from what?")
        }

        private static var answer: ChatMessage {
            var parts = [
                step("list_entries", "Reading the diary"),
                step("search_foods", "Searching your foods"),
                step("search_foods", "Searching your foods")
            ]
            let lookup = step("search_nutrient_database", "Searching the USDA nutrient database")
            parts += Array(repeating: lookup, count: 8)
            parts.append(ChatMessagePart(
                type: ChatMessagePart.textType,
                text: """
                You averaged **128 g** of protein a day, 22 g under your 150 g goal.

                - Greek yogurt: 31 g a day
                - Chicken breast: 28 g a day
                - Lentils: 14 g a day
                """
            ))
            return ChatMessage(id: "chat-answer", role: "assistant", status: "completed", parts: parts)
        }

        private static var logRequest: ChatMessage {
            user("chat-log", "Log 150 g skyr for breakfast")
        }

        private static var logAnswer: ChatMessage {
            ChatMessage(
                id: "chat-log-answer",
                role: "assistant",
                status: "completed",
                parts: [
                    step("log_food", "Logging food"),
                    ChatMessagePart(type: ChatMessagePart.textType, text: "Logged 150 g skyr to Breakfast: 99 kcal.")
                ]
            )
        }

        private static var runningAnswer: ChatMessage {
            ChatMessage(
                id: "chat-running",
                role: "assistant",
                status: "in_progress",
                parts: [
                    step("list_entries", "Reading the diary"),
                    step("search_foods", "Searching your foods"),
                    step("search_nutrient_database", "Searching the USDA nutrient database", status: "running")
                ]
            )
        }

        private static var stoppedAnswer: ChatMessage {
            ChatMessage(
                id: "chat-stopped",
                role: "assistant",
                status: "cancelled",
                reason: "user_cancelled",
                parts: [
                    step("search_foods", "Searching your foods"),
                    step("search_nutrient_database", "Searching the USDA nutrient database"),
                    step(
                        "search_nutrient_database",
                        "Searching the USDA nutrient database",
                        status: "error",
                        summary: "Stopped before it finished. Check the result."
                    )
                ]
            )
        }

        /// Steps, then a failure of the assistant service ("Something went
        /// wrong. Try again."), as in the TestFlight report.
        private static func failedAnswer(_ id: String) -> ChatMessage {
            ChatMessage(
                id: id,
                role: "assistant",
                status: "failed",
                reason: "api_error",
                parts: [
                    step("list_entries", "Reading the diary"),
                    step("search_foods", "Searching your foods"),
                    step("search_foods", "Searching your foods"),
                ]
            )
        }

        private static var germanTurns: [ChatMessage] {
            var parts = [
                step("list_entries", "Lese das Tagebuch"),
                step("search_foods", "Durchsuche deine Lebensmittel"),
                step("search_foods", "Durchsuche deine Lebensmittel")
            ]
            let lookup = step("search_nutrient_database", "Durchsuche die USDA-Nährwertdatenbank")
            parts += Array(repeating: lookup, count: 7)
            parts.append(step("get_food_usage", "Prüfe, wo ein Lebensmittel verwendet wird"))
            parts.append(ChatMessagePart(
                type: ChatMessagePart.textType,
                text: "Du hattest im Schnitt **128 g** Protein am Tag, 22 g unter deinem Ziel von 150 g."
            ))
            return [
                user("chat-question-de", "Wie viel Protein hatte ich diese Woche, und woher?"),
                ChatMessage(id: "chat-answer-de", role: "assistant", status: "completed", parts: parts)
            ]
        }

        private static func user(_ id: String, _ text: String) -> ChatMessage {
            ChatMessage(
                id: id,
                role: "user",
                status: "completed",
                parts: [ChatMessagePart(type: ChatMessagePart.textType, text: text)]
            )
        }

        private static func step(
            _ name: String,
            _ label: String,
            status: String = "ok",
            summary: String? = nil
        ) -> ChatMessagePart {
            ChatMessagePart(type: ChatMessagePart.toolType, name: name, label: label, status: status, summary: summary)
        }

        private static func expandableGroupId(of message: ChatMessage) -> String? {
            for item in ChatMessageLayout.items(for: message) {
                if case let .steps(group) = item, group.canExpand {
                    return group.id
                }
            }
            return nil
        }

        /// Try again as the conversation screen offers it, nothing running or
        /// on its way.
        private static func retry(_ message: ChatMessage, in messages: [ChatMessage]) -> (() -> Void)? {
            let offers = ChatRetry.offersRetry(
                message,
                isLast: message.id == messages.last?.id,
                run: nil,
                hasPending: false,
                canSend: true,
                userMessages: messages.filter(\.isFromUser).count
            )
            guard offers else { return nil }
            return {}
        }

        /// The spinner of a running step is drawn as its still symbol: the
        /// real one never comes to rest.
        private func snapshotTranscript(
            _ messages: [ChatMessage],
            expanded: Set<String> = [],
            streaming: String? = nil,
            queued: [ChatQueuedMessage] = [],
            pending: [ChatPendingMessage] = [],
            locale: AppLocale = .en,
            styles: [UIUserInterfaceStyle] = [.light, .dark],
            fileID: StaticString = #fileID,
            filePath: StaticString = #filePath,
            testName: String = #function,
            line: UInt = #line,
            column: UInt = #column
        ) async throws {
            try SnapshotEnvironment.require()
            L10n.currentLocale = locale
            defer { L10n.currentLocale = .en }
            for style in styles {
                let block = VStack(alignment: .leading, spacing: 22) {
                    ForEach(messages) { message in
                        ChatMessageView(
                            message: message,
                            activity: message.id == streaming ? .streaming : .settled,
                            expandedSteps: .constant(expanded),
                            onNewChat: {},
                            onRetry: Self.retry(message, in: messages)
                        )
                    }
                    ForEach(queued) { message in
                        ChatQueuedMessageView(
                            message: message,
                            isResending: false,
                            onResend: {},
                            onRemove: {},
                            onNewChat: {}
                        )
                    }
                    ForEach(pending) { message in
                        ChatPendingMessageView(
                            message: message,
                            onRetry: {},
                            onDiscard: {},
                            onEdit: {},
                            onNewChat: {}
                        )
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.vertical, 20)
                .frame(width: SnapshotRenderer.width, alignment: .leading)
                .background(Ledger.ground)
                .environment(\.chatStepSpinnerIsStill, true)
                .ledgerTheme()
                let image = try await SnapshotRenderer.block(block, style: style)
                assertImageSnapshot(
                    image,
                    named: style.snapshotName,
                    fileID: fileID,
                    filePath: filePath,
                    testName: testName,
                    line: line,
                    column: column
                )
            }
        }

        private func snapshotNotice(
            _ notice: ChatUnlockedNotice,
            locale: AppLocale = .en,
            styles: [UIUserInterfaceStyle] = [.light, .dark],
            fileID: StaticString = #fileID,
            filePath: StaticString = #filePath,
            testName: String = #function,
            line: UInt = #line,
            column: UInt = #column
        ) async throws {
            try SnapshotEnvironment.require()
            L10n.currentLocale = locale
            defer { L10n.currentLocale = .en }
            for style in styles {
                let block = notice
                    .padding(.horizontal, Ledger.Metric.screenPadding)
                    .padding(.vertical, 20)
                    .frame(width: SnapshotRenderer.width, alignment: .leading)
                    .background(Ledger.ground)
                    .ledgerTheme()
                let image = try await SnapshotRenderer.block(block, style: style)
                assertImageSnapshot(
                    image,
                    named: style.snapshotName,
                    fileID: fileID,
                    filePath: filePath,
                    testName: testName,
                    line: line,
                    column: column
                )
            }
        }
    }
}
