import SwiftUI

/// An assistant answer rendered natively, as plain Ledger text on the ground:
/// `ChatMarkdown` splits it into blocks, `AttributedString(markdown:)` styles
/// the inline parts (bold, italic, inline code, links), numbers are set in
/// Geist Mono, top-level headings become section headers on an ink rule and
/// pipe tables become ledger tables. Finished text is parsed once and cached;
/// only the part still streaming is parsed again on every delta.
struct ChatMarkdownView: View {
    let text: String
    var isStreaming = false

    var body: some View {
        let blocks = isStreaming ? ChatMarkdown.blocks(text) : ChatMarkdownCache.blocks(for: text)
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                ChatMarkdownBlockView(block: block, isStreaming: isStreaming)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Parsed answers by text, so re-rendering the transcript for a streamed
/// delta does not parse every message above it again. Cleared whole when full.
@MainActor
enum ChatMarkdownCache {
    private static var blocks: [String: [ChatMarkdownBlock]] = [:]
    private static var inlines: [String: AttributedString] = [:]
    private static let limit = 500

    static func blocks(for text: String) -> [ChatMarkdownBlock] {
        if let cached = blocks[text] {
            return cached
        }
        let parsed = ChatMarkdown.blocks(text)
        if blocks.count >= limit {
            blocks.removeAll(keepingCapacity: true)
        }
        blocks[text] = parsed
        return parsed
    }

    static func inline(_ text: String) -> AttributedString {
        if let cached = inlines[text] {
            return cached
        }
        let parsed = ChatNumberStyle.monoNumbers(in: ChatMarkdown.inline(text), type: .body)
        if inlines.count >= limit {
            inlines.removeAll(keepingCapacity: true)
        }
        inlines[text] = parsed
        return parsed
    }
}

/// Numbers in Geist Mono inside running text: each run of digits (with the
/// separators of a formatted number, "1'250" or "12.5") that does not hang off
/// a word ("B12", "Omega-3" stay as they are) gets the mono face, a point
/// smaller than the text around it as the type scale pairs them.
@MainActor
enum ChatNumberStyle {
    /// Plain text at `type`, its numbers in mono.
    static func styled(_ text: String, type: LedgerType) -> AttributedString {
        var attributed = AttributedString(text)
        attributed.font = type.font
        return monoNumbers(in: attributed, type: type)
    }

    /// The same text with its number runs (and inline code) set in mono.
    /// Ranges are taken as character offsets before anything changes, and
    /// each is turned back into indices of the string as it is at that point.
    static func monoNumbers(in text: AttributedString, type: LedgerType) -> AttributedString {
        var result = text
        let mono = monoFont(for: type)
        let characters = result.characters
        var ranges: [Range<Int>] = result.runs.compactMap { run -> Range<Int>? in
            guard run.inlinePresentationIntent?.contains(.code) == true else { return nil }
            let start = characters.distance(from: characters.startIndex, to: run.range.lowerBound)
            let length = characters.distance(from: run.range.lowerBound, to: run.range.upperBound)
            return start ..< start + length
        }
        ranges += numberRanges(in: String(characters))
        for range in ranges where !range.isEmpty {
            let lower = result.index(result.startIndex, offsetByCharacters: range.lowerBound)
            let upper = result.index(lower, offsetByCharacters: range.count)
            result[lower ..< upper].font = mono
        }
        return result
    }

    private static func monoFont(for type: LedgerType) -> Font {
        let face: Ledger.Face = switch type.face {
        case .medium, .monoMedium: .monoMedium
        case .semibold, .bold, .monoSemibold: .monoSemibold
        default: .monoRegular
        }
        return .custom(face.rawValue, size: max(type.size - 1, 1), relativeTo: type.relativeTo)
    }

    /// Character offsets of the number runs in `text`.
    nonisolated static func numberRanges(in text: String) -> [Range<Int>] {
        let characters = Array(text)
        var ranges: [Range<Int>] = []
        var index = 0
        while index < characters.count {
            guard isDigit(characters[index]) else {
                index += 1
                continue
            }
            let start = index
            var end = index + 1
            while end < characters.count {
                if isDigit(characters[end]) {
                    end += 1
                } else if isSeparator(characters[end]), end + 1 < characters.count, isDigit(characters[end + 1]) {
                    end += 2
                } else {
                    break
                }
            }
            if !hangsOffWord(characters, at: start) {
                ranges.append(start ..< end)
            }
            index = end
        }
        return ranges
    }

    /// "B12" or "Omega-3": digits glued to a word stay in the text face.
    private nonisolated static func hangsOffWord(_ characters: [Character], at start: Int) -> Bool {
        guard start > 0 else { return false }
        let before = characters[start - 1]
        if before.isLetter { return true }
        return before == "-" && start > 1 && characters[start - 2].isLetter
    }

    private nonisolated static func isDigit(_ character: Character) -> Bool {
        character.isASCII && character.isNumber
    }

    private nonisolated static func isSeparator(_ character: Character) -> Bool {
        character == "." || character == "," || character == "'" || character == "\u{2019}"
    }
}

private struct ChatMarkdownBlockView: View {
    let block: ChatMarkdownBlock
    let isStreaming: Bool

    private func inline(_ text: String) -> AttributedString {
        isStreaming
            ? ChatNumberStyle.monoNumbers(in: ChatMarkdown.inline(text), type: .body)
            : ChatMarkdownCache.inline(text)
    }

    var body: some View {
        switch block {
        case let .paragraph(text):
            ChatMarkdownParagraph(text: text, isStreaming: isStreaming)
        case let .heading(level, text):
            if level <= 2 {
                LedgerSectionHeader(String(ChatMarkdown.inline(text).characters))
                    .padding(.top, 8)
            } else {
                Text(ChatMarkdown.inline(text))
                    .ledgerType(.bodyStrong)
                    .foregroundStyle(Ledger.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
            }
        case let .listItem(marker, depth, text):
            ChatMarkdownListItem(marker: marker, depth: depth, text: inline(text))
        case let .code(text):
            ChatMarkdownCode(text: text)
        case let .quote(text):
            ChatMarkdownQuote(text: inline(text))
        case .rule:
            Rectangle()
                .fill(Ledger.hairline)
                .frame(height: Ledger.Metric.hairline)
                .padding(.vertical, 4)
        }
    }
}

/// A paragraph, or the text and pipe tables it holds: a table arrives as part
/// of a paragraph, since its lines carry no blank line between them.
private struct ChatMarkdownParagraph: View {
    let text: String
    let isStreaming: Bool

    private func inline(_ text: String) -> AttributedString {
        isStreaming
            ? ChatNumberStyle.monoNumbers(in: ChatMarkdown.inline(text), type: .body)
            : ChatMarkdownCache.inline(text)
    }

    var body: some View {
        let segments = ChatMarkdownTables.segments(text)
        if segments.count == 1, case let .text(plain) = segments[0] {
            paragraph(plain)
        } else {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(Array(segments.enumerated()), id: \.offset) { _, segment in
                    switch segment {
                    case let .text(plain):
                        paragraph(plain)
                    case let .table(table):
                        ChatMarkdownTableView(table: table)
                    }
                }
            }
        }
    }

    private func paragraph(_ plain: String) -> some View {
        Text(inline(plain))
            .ledgerType(.body)
            .foregroundStyle(Ledger.ink)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// A pipe table as a ledger: the header row in the eyebrow style on an ink
/// rule, hairlines between rows, number columns in mono and right-aligned.
/// Scrolls sideways when it is wider than the screen.
private struct ChatMarkdownTableView: View {
    let table: ChatMarkdownTable

    var body: some View {
        ViewThatFits(in: .horizontal) {
            grid
            ScrollView(.horizontal, showsIndicators: false) {
                grid
            }
        }
    }

    private var grid: some View {
        Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 0) {
            GridRow {
                ForEach(table.header.indices, id: \.self) { column in
                    Text(table.header[column])
                        .ledgerType(.captionStrong)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(2)
                        .padding(.bottom, 8)
                        .frame(maxWidth: column == 0 ? .infinity : nil, alignment: .leading)
                        .gridColumnAlignment(table.isNumeric(column: column) ? .trailing : .leading)
                }
            }
            rule(Ledger.rule, height: Ledger.Metric.rule)
            ForEach(table.rows.indices, id: \.self) { row in
                GridRow {
                    ForEach(table.rows[row].indices, id: \.self) { column in
                        cell(table.rows[row][column], numeric: table.isNumeric(column: column))
                    }
                }
                rule(Ledger.hairline, height: Ledger.Metric.hairline)
            }
        }
        .accessibilityElement(children: .contain)
    }

    private func rule(_ color: Color, height: CGFloat) -> some View {
        Rectangle()
            .fill(color)
            .frame(height: height)
            .gridCellUnsizedAxes(.horizontal)
    }

    @ViewBuilder
    private func cell(_ text: String, numeric: Bool) -> some View {
        if numeric {
            Text(text)
                .ledgerType(.rowValue)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .padding(.vertical, 9)
        } else {
            Text(ChatMarkdownCache.inline(text))
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, 9)
        }
    }
}

private struct ChatMarkdownListItem: View {
    let marker: String
    let depth: Int
    let text: AttributedString

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(marker)
                .ledgerType(.rowValueLarge)
                .foregroundStyle(Ledger.secondary)
                .accessibilityHidden(true)
            Text(text)
                .ledgerType(.body)
                .foregroundStyle(Ledger.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.leading, CGFloat(depth) * 16)
    }
}

private struct ChatMarkdownCode: View {
    let text: String

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            Text(text)
                .ledgerType(.rowValue)
                .foregroundStyle(Ledger.ink)
                .padding(12)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Ledger.raised, in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
    }
}

private struct ChatMarkdownQuote: View {
    let text: AttributedString

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Rectangle()
                .fill(Ledger.tertiary)
                .frame(width: 2)
            Text(text)
                .ledgerType(.body)
                .foregroundStyle(Ledger.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}
