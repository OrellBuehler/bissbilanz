@testable import Bissbilanz
import Foundation
import Testing

@Suite("Chat copy text")
struct ChatCopyTextTests {
    private static func message(
        role: String = "assistant",
        status: String = "completed",
        _ parts: [ChatMessagePart]
    ) -> ChatMessage {
        ChatMessage(id: "m", role: role, status: status, parts: parts)
    }

    private static func text(_ text: String) -> ChatMessagePart {
        ChatMessagePart(type: ChatMessagePart.textType, text: text)
    }

    private static var tool: ChatMessagePart {
        ChatMessagePart(
            type: ChatMessagePart.toolType,
            name: "search_foods",
            label: "Searching your foods",
            status: "ok"
        )
    }

    @Test("Markdown markers go, numbers stay as written")
    func inlineMarkers() {
        let markdown = "You averaged **2040 kcal**, *160 under* your `2200` goal: 1'250 g, 12.5 %."
        #expect(ChatCopyText.plain(markdown: markdown)
            == "You averaged 2040 kcal, 160 under your 2200 goal: 1'250 g, 12.5 %.")
    }

    @Test("Headings and paragraphs are blocks, line breaks stay")
    func blocks() {
        #expect(ChatCopyText.plain(markdown: "## This week\nFirst line\nsecond line\n\nNext paragraph")
            == "This week\n\nFirst line\nsecond line\n\nNext paragraph")
    }

    @Test("List items keep their markers and nesting, one per line")
    func lists() {
        let markdown = """
        Top foods:
        - Greek yogurt: **31 g**
        - Lunch
          - Salad
        1. First
        2) Second

        After
        """
        #expect(ChatCopyText.plain(markdown: markdown)
            == "Top foods:\n\n• Greek yogurt: 31 g\n• Lunch\n  ◦ Salad\n1. First\n2. Second\n\nAfter")
    }

    @Test("Tables become rows of tab-separated cells")
    func tables() {
        let markdown = "Per day:\n| Day | kcal |\n|-----|-----:|\n| **Mon** | 2105 |\n| Tue | 1'980 |"
        #expect(ChatCopyText.plain(markdown: markdown) == "Per day:\nDay\tkcal\nMon\t2105\nTue\t1'980")
    }

    @Test("A written link keeps its address, a bare one stays once; code and quotes stay, rules go")
    func linksCodeQuotes() {
        let markdown = """
        See [**USDA** FoodData](https://fdc.nal.usda.gov/food) or https://example.com/a.

        > Quoted *text*

        ---

        ```
        let a = 1
          indented
        ```
        """
        let expected = "See USDA FoodData (https://fdc.nal.usda.gov/food) or https://example.com/a."
            + "\n\nQuoted text\n\nlet a = 1\n  indented"
        #expect(ChatCopyText.plain(markdown: markdown) == expected)
        #expect(ChatCopyText.inline("[https://example.com](https://example.com) and [mail](mailto:a@example.com)")
            == "https://example.com and mail")
    }

    @Test("An answer copies its text parts only; the user's words go as typed")
    func messages() {
        let answer = Self.message([
            Self.text("Let me check."),
            Self.tool,
            Self.text("   "),
            Self.text("**Done**: 2 entries.")
        ])
        #expect(ChatCopyText.text(for: answer) == "Let me check.\n\nDone: 2 entries.")

        let question = Self.message(role: "user", [Self.text("Log **2** eggs"), Self.text("and toast")])
        #expect(ChatCopyText.text(for: question) == "Log **2** eggs\nand toast")
    }

    @Test("Only a finished message with text can be copied")
    func canCopy() {
        #expect(ChatCopyText.canCopy(Self.message([Self.text("Hello")])))
        #expect(ChatCopyText.canCopy(Self.message(role: "user", [Self.text("Hi")])))
        #expect(!ChatCopyText.canCopy(Self.message(status: "in_progress", [Self.text("Hello")])))
        #expect(!ChatCopyText.canCopy(Self.message(status: "cancelled", [Self.tool])))
        #expect(!ChatCopyText.canCopy(Self.message([Self.text(" \n ")])))
        #expect(!ChatCopyText.canCopy(Self.message([])))
    }
}
