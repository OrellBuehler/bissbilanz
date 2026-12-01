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
        let de = L10n.currentLocale == .de
        return [
            ChatMessage(
                id: "demo-1",
                role: "user",
                status: "completed",
                parts: [ChatMessagePart(type: ChatMessagePart.textType, text: de ? "Wie läuft meine Woche?" : "How am I doing this week?")]
            ),
            ChatMessage(
                id: "demo-2",
                role: "assistant",
                status: "completed",
                parts: [
                    ChatMessagePart(
                        type: ChatMessagePart.toolType,
                        name: "get_weekly_stats",
                        label: de ? "Liest deine Woche" : "Reading your week",
                        status: "done"
                    ),
                    ChatMessagePart(type: ChatMessagePart.textType, text: de ? weekAnswerDe : weekAnswer)
                ]
            ),
            ChatMessage(
                id: "demo-3",
                role: "user",
                status: "completed",
                parts: [ChatMessagePart(type: ChatMessagePart.textType, text: de ? "Trag 150 g griechischen Joghurt zum Frühstück ein" : "Log 150 g Greek yogurt for breakfast")]
            ),
            ChatMessage(
                id: "demo-4",
                role: "assistant",
                status: "completed",
                parts: [
                    ChatMessagePart(type: ChatMessagePart.textType, text: de ? "Hier ist der Eintrag, bereit zum Hinzufügen:" : "Here is the entry, ready to add:"),
                    ChatMessagePart(
                        type: ChatMessagePart.actionType,
                        label: de ? "Lebensmittel erfassen" : "Log food",
                        status: ChatActionStatus.pending,
                        actionId: "demo-action",
                        preview: ChatActionPreview(
                            summary: de ? "Griechischer Joghurt, 1 Portion zum Frühstück" : "Greek yogurt, 1 serving to Breakfast",
                            details: ["150 g · 146 kcal", de ? "P 13,5 · C 6 · F 7,5" : "P 13.5 · C 6 · F 7.5"]
                        ),
                        expiresAt: ISO8601DateFormatter().string(from: Date().addingTimeInterval(3600))
                    )
                ]
            )
        ]
    }

    private static let weekAnswerDe = """
    ## Diese Woche
    Du hast im Schnitt **2040 kcal** am Tag gegessen, 160 unter deinem Ziel von 2200, und das Proteinziel an 5 von 7 Tagen erreicht.

    | Tag | kcal | Protein |
    |-----|-----:|--------:|
    | Mo | 2105 | 142 g |
    | Di | 1980 | 151 g |
    | Mi | 2036 | 128 g |

    - Nahrungsfasern im Schnitt 27 g, knapp unter deinem Ziel von 30 g.
    - Das Gewicht ging von 77,4 kg auf 76,9 kg.
    """

    private static let weekAnswer = """
    ## This week
    You averaged **2040 kcal** a day, 160 under your 2200 goal, and hit protein on 5 of 7 days.

    | Day | kcal | Protein |
    |-----|-----:|--------:|
    | Mon | 2105 | 142 g |
    | Tue | 1980 | 151 g |
    | Wed | 2036 | 128 g |

    - Fiber averaged 27 g, close to your 30 g goal.
    - Weight moved from 77.4 kg to 76.9 kg.
    """
}

#endif
