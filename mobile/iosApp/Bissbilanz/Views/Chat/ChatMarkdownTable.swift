import Foundation

/// A pipe table from an assistant answer: the header cells and the rows, each
/// row padded or cut to the header's width.
struct ChatMarkdownTable: Equatable, Sendable {
    let header: [String]
    let rows: [[String]]

    /// A column whose filled cells all read as numbers ("1'250", "34 g",
    /// "-3.5 %") is set in mono and right-aligned.
    func isNumeric(column: Int) -> Bool {
        let cells = rows.compactMap { column < $0.count ? $0[column] : nil }.filter { !$0.isEmpty }
        return !cells.isEmpty && cells.allSatisfy(ChatMarkdownTables.readsAsNumber)
    }
}

/// A paragraph's text and the pipe tables inside it, in order.
enum ChatMarkdownSegment: Equatable, Sendable {
    case text(String)
    case table(ChatMarkdownTable)
}

/// Finds GitHub-style pipe tables ("| a | b |" rows with a "|---|---|" line
/// under the header) in a paragraph. `ChatMarkdown` keeps a table's lines in
/// one paragraph, since they carry no blank line between them, so the split
/// happens here, at render time.
enum ChatMarkdownTables {
    static func segments(_ paragraph: String) -> [ChatMarkdownSegment] {
        let lines = paragraph.components(separatedBy: "\n")
        var segments: [ChatMarkdownSegment] = []
        var pending: [String] = []
        var index = 0
        while index < lines.count {
            guard index + 1 < lines.count, isRow(lines[index]), isSeparator(lines[index + 1]) else {
                pending.append(lines[index])
                index += 1
                continue
            }
            let header = cells(lines[index])
            var rows: [[String]] = []
            var next = index + 2
            while next < lines.count, isRow(lines[next]) {
                rows.append(fitted(cells(lines[next]), to: header.count))
                next += 1
            }
            if !pending.isEmpty {
                segments.append(.text(pending.joined(separator: "\n")))
                pending = []
            }
            segments.append(.table(ChatMarkdownTable(header: header, rows: rows)))
            index = next
        }
        if !pending.isEmpty {
            segments.append(.text(pending.joined(separator: "\n")))
        }
        return segments
    }

    static func readsAsNumber(_ cell: String) -> Bool {
        var text = Substring(cell.trimmingCharacters(in: .whitespaces))
        while let first = text.first, "+-−~≈<>".contains(first) {
            text = text.dropFirst()
        }
        guard let first = text.first else { return false }
        return first.isASCII && first.isNumber
    }

    private static func isRow(_ line: String) -> Bool {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        return trimmed.hasPrefix("|") && trimmed.dropFirst().contains("|")
    }

    private static func isSeparator(_ line: String) -> Bool {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        guard trimmed.contains("-"), trimmed.contains("|") else { return false }
        return trimmed.allSatisfy { "|-: ".contains($0) }
    }

    private static func cells(_ line: String) -> [String] {
        var trimmed = Substring(line.trimmingCharacters(in: .whitespaces))
        if trimmed.hasPrefix("|") { trimmed = trimmed.dropFirst() }
        if trimmed.hasSuffix("|") { trimmed = trimmed.dropLast() }
        return trimmed.components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }
    }

    private static func fitted(_ cells: [String], to count: Int) -> [String] {
        if cells.count >= count {
            return Array(cells.prefix(count))
        }
        return cells + Array(repeating: "", count: count - cells.count)
    }
}
