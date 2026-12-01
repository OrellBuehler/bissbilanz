@testable import Bissbilanz
import Foundation
import Testing

@Suite("Chat markdown tables and numbers")
struct ChatMarkdownTableTests {
    @Test("A pipe table inside a paragraph splits out with the text around it")
    func splitsTableFromText() {
        let paragraph = """
        Here is your week:
        | Day | kcal |
        |-----|-----:|
        | Mon | 2'010 |
        | Tue | 1'850 |
        That is on track.
        """
        let segments = ChatMarkdownTables.segments(paragraph)
        #expect(segments == [
            .text("Here is your week:"),
            .table(ChatMarkdownTable(header: ["Day", "kcal"], rows: [["Mon", "2'010"], ["Tue", "1'850"]])),
            .text("That is on track.")
        ])
    }

    @Test("Rows are padded or cut to the header's width")
    func fitsRowsToHeader() {
        let segments = ChatMarkdownTables.segments("| A | B |\n| --- | --- |\n| 1 |\n| 2 | 3 | 4 |")
        #expect(segments == [
            .table(ChatMarkdownTable(header: ["A", "B"], rows: [["1", ""], ["2", "3"]]))
        ])
    }

    @Test("Lines with pipes but no separator stay text")
    func needsSeparator() {
        #expect(ChatMarkdownTables.segments("| not | a table |") == [.text("| not | a table |")])
    }

    @Test("A column reads as numbers when every filled cell starts with one")
    func numericColumns() {
        let table = ChatMarkdownTable(
            header: ["Food", "Protein", "Note"],
            rows: [["Oats", "6.8 g", ""], ["Yogurt", "-13 g", "B12"]]
        )
        #expect(table.isNumeric(column: 0) == false)
        #expect(table.isNumeric(column: 1) == true)
        #expect(table.isNumeric(column: 2) == false)
    }

    @Test("Number runs keep their separators and skip digits glued to a word")
    func numberRanges() {
        let text = "Eat 1'250 kcal, 12.5 g fat, B12 and Omega-3 (-3 kg)"
        let ranges = ChatNumberStyle.numberRanges(in: text)
        let characters = Array(text)
        let found = ranges.map { String(characters[$0]) }
        #expect(found == ["1'250", "12.5", "3"])
    }
}
