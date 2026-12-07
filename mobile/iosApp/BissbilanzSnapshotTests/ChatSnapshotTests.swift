@testable import Bissbilanz
import SwiftUI
import Testing
import UIKit

extension SnapshotTests {
    /// The assistant chat's transcript, light and dark: an answer after eleven
    /// lookups with its steps folded into one row (closed and opened) and the
    /// copy button under it, a one-step answer, an answer still looking things
    /// up, and one stopped during a step.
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

        /// Drawn from the layers, which hold the spinner still.
        @Test func stepsRunning() async throws {
            try await snapshotTranscript(
                [Self.question, Self.runningAnswer],
                streaming: Self.runningAnswer.id,
                fromLayers: true
            )
        }

        @Test func stepsStopped() async throws {
            try await snapshotTranscript([Self.question, Self.stoppedAnswer])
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

        private func snapshotTranscript(
            _ messages: [ChatMessage],
            expanded: Set<String> = [],
            streaming: String? = nil,
            fromLayers: Bool = false,
            fileID: StaticString = #fileID,
            filePath: StaticString = #filePath,
            testName: String = #function,
            line: UInt = #line,
            column: UInt = #column
        ) async throws {
            try SnapshotEnvironment.require()
            L10n.currentLocale = .en
            for style in [UIUserInterfaceStyle.light, .dark] {
                let block = VStack(alignment: .leading, spacing: 22) {
                    ForEach(messages) { message in
                        ChatMessageView(
                            message: message,
                            isStreaming: message.id == streaming,
                            expandedSteps: .constant(expanded),
                            onNewChat: {}
                        )
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.vertical, 20)
                .frame(width: SnapshotRenderer.width, alignment: .leading)
                .background(Ledger.ground)
                .ledgerTheme()
                let image = try await SnapshotRenderer.block(block, style: style, fromLayers: fromLayers)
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
