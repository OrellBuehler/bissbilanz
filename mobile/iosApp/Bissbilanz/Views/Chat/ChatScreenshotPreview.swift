import SwiftUI

#if DEBUG

/// Store screenshot runs only: the chat's transcript parts and composer laid
/// out with invented messages, since the real conversation needs an account
/// and the server. Reached through `SettingsScreenshotRoute.chatPreview`.
struct ChatScreenshotPreview: View {
    @State private var seed: ChatComposerSeed?

    private static let conversationId = "demo-chat"

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 22) {
                ForEach(Self.messages) { message in
                    ChatMessageView(message: message, onNewChat: {})
                }
                ChatThinkingRow(text: L10n.chatThinking)
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.vertical, 16)
        }
        .defaultScrollAnchor(.bottom)
        .ledgerScreenBackground()
        .safeAreaInset(edge: .bottom, spacing: 0) {
            ChatComposer(
                conversationId: Self.conversationId,
                isEnabled: true,
                isSending: false,
                isAnswering: false,
                isWaiting: false,
                isStopping: false,
                seed: $seed,
                onSend: { _, _ in },
                onStop: {}
            )
            .background(Ledger.ground.ignoresSafeArea(edges: .bottom))
            .overlay(alignment: .top) {
                Rectangle()
                    .fill(Ledger.hairline)
                    .frame(height: Ledger.Metric.hairline)
            }
        }
        .navigationTitle(L10n.chatNewChat)
        .navigationBarTitleDisplayMode(.inline)
    }

    private static var messages: [ChatMessage] {
        [
            ChatMessage(
                id: "demo-1",
                role: "user",
                status: "completed",
                parts: [ChatMessagePart(type: ChatMessagePart.textType, text: "How am I doing this week?")]
            ),
            ChatMessage(
                id: "demo-2",
                role: "assistant",
                status: "completed",
                parts: [
                    ChatMessagePart(
                        type: ChatMessagePart.toolType,
                        name: "get_weekly_stats",
                        label: "Reading your week",
                        status: "done"
                    ),
                    ChatMessagePart(type: ChatMessagePart.textType, text: weekAnswer)
                ]
            ),
            ChatMessage(
                id: "demo-3",
                role: "user",
                status: "completed",
                parts: [ChatMessagePart(type: ChatMessagePart.textType, text: "Log 150 g Greek yogurt for breakfast")]
            ),
            ChatMessage(
                id: "demo-4",
                role: "assistant",
                status: "completed",
                parts: [
                    ChatMessagePart(type: ChatMessagePart.textType, text: "Here is the entry, ready to add:"),
                    ChatMessagePart(
                        type: ChatMessagePart.actionType,
                        label: "Log food",
                        status: ChatActionStatus.pending,
                        actionId: "demo-action",
                        preview: ChatActionPreview(
                            summary: "Greek yogurt, 1 serving to Breakfast",
                            details: ["150 g · 146 kcal", "P 13.5 · C 6 · F 7.5"]
                        ),
                        expiresAt: ISO8601DateFormatter().string(from: Date().addingTimeInterval(3600))
                    )
                ]
            )
        ]
    }

    private static let weekAnswer = """
    ## This week
    You averaged **2'040 kcal** a day, 160 under your 2'200 goal, and hit protein on 5 of 7 days.

    | Day | kcal | Protein |
    |-----|-----:|--------:|
    | Mon | 2'105 | 142 g |
    | Tue | 1'980 | 151 g |
    | Wed | 2'036 | 128 g |

    - Fiber averaged 27 g, close to your 30 g goal.
    - Weight moved from 77.4 kg to 76.9 kg.
    """
}

#endif
