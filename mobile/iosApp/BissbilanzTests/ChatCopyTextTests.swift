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

    @Test("Umlauts, emoji, escaped markers and nested emphasis come out as they read")
    func characters() {
        #expect(ChatCopyText.plain(markdown: "Müsli **für** dich 🍓 – 1½ Portionen, Grüße 👋🏽")
            == "Müsli für dich 🍓 – 1½ Portionen, Grüße 👋🏽")
        #expect(ChatCopyText.plain(markdown: "5 \\* 3 = 15, \\_not italic\\_ and \\# no heading")
            == "5 * 3 = 15, _not italic_ and # no heading")
        #expect(ChatCopyText.plain(markdown: "***Both*** and **bold _italic_ inside** and *a **b** c*")
            == "Both and bold italic inside and a b c")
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

    @Test("Two lists keep the blank line between them; a continuation joins its item as on screen")
    func separateLists() {
        let markdown = "- Oats\n- Milk\n\n- Rice\n  cooked\n\n1. Weigh\n2. Log"
        #expect(ChatCopyText.plain(markdown: markdown) == "• Oats\n• Milk\n\n• Rice cooked\n\n1. Weigh\n2. Log")
    }

    @Test("An image reads as its text with its address")
    func images() {
        #expect(ChatCopyText.inline("See ![Oats](https://example.com/oats.png).")
            == "See Oats (https://example.com/oats.png).")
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
        let slashes = "[https://example.com](https://example.com/) or [Example.com/a/](http://example.com/a)"
        #expect(ChatCopyText.inline(slashes) == "https://example.com or Example.com/a/")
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

        let typed = [Self.text("Log **2** eggs"), Self.text(" "), Self.text("and toast\n")]
        let question = Self.message(role: "user", typed)
        #expect(ChatCopyText.text(for: question) == "Log **2** eggs\n\nand toast")
    }

    @Test("A message with text can be copied once it no longer streams in")
    func canCopy() {
        #expect(ChatCopyText.canCopy(Self.message([Self.text("Hello")]), isStreaming: false))
        #expect(ChatCopyText.canCopy(Self.message(role: "user", [Self.text("Hi")]), isStreaming: false))
        #expect(ChatCopyText.canCopy(Self.message(status: "in_progress", [Self.text("Hello")]), isStreaming: false))
        #expect(!ChatCopyText.canCopy(Self.message(status: "in_progress", [Self.text("Hello")]), isStreaming: true))
        #expect(!ChatCopyText.canCopy(Self.message(status: "cancelled", [Self.tool]), isStreaming: false))
        #expect(!ChatCopyText.canCopy(Self.message([Self.text(" \n\t ")]), isStreaming: false))
        #expect(!ChatCopyText.canCopy(Self.message([]), isStreaming: false))
    }
}
