import Foundation

/// A chat message as plain text for the pasteboard. The user's words go as
/// typed. An answer goes as it reads on screen: no Markdown markers, headings,
/// paragraphs and quotes as blocks with a blank line between them, list items
/// on their own lines with the markers the screen shows, tables as rows of
/// tab-separated cells, code as written, a link's address after its text, and
/// every number as written. Tool steps, cards and notices are not part of it.
enum ChatCopyText {
    static func text(for message: ChatMessage) -> String {
        let texts = message.parts.filter { $0.type == ChatMessagePart.textType }.compactMap(\.text)
        if message.isFromUser {
            return texts.joined(separator: "\n")
        }
        return texts.map { plain(markdown: $0) }.filter { !$0.isEmpty }.joined(separator: "\n\n")
    }

    /// A finished message with text that is not blank.
    static func canCopy(_ message: ChatMessage) -> Bool {
        guard !message.isInProgress else { return false }
        return message.parts.contains { part in
            part.type == ChatMessagePart.textType
                && !(part.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }

    static func plain(markdown: String) -> String {
        var output = ""
        var afterListItem = false
        for block in ChatMarkdown.blocks(markdown) {
            var piece = ""
            var isListItem = false
            switch block {
            case let .paragraph(text):
                piece = paragraph(text)
            case let .heading(_, text):
                piece = inline(text)
            case let .listItem(marker, depth, text):
                piece = String(repeating: "  ", count: depth) + marker + " " + inline(text)
                isListItem = true
            case let .code(text):
                piece = text
            case let .quote(text):
                piece = inline(text)
            case .rule:
                piece = ""
            }
            if !piece.isEmpty {
                if !output.isEmpty {
                    output += isListItem && afterListItem ? "\n" : "\n\n"
                }
                output += piece
            }
            afterListItem = isListItem
        }
        return output
    }

    /// Inline Markdown as the text it shows. A written link keeps its web
    /// address in brackets after its text, unless the text is the address.
    static func inline(_ markdown: String) -> String {
        let parsed = ChatMarkdown.parsedInline(markdown)
        var result = ""
        var link: URL?
        var linkText = ""
        for run in parsed.runs {
            let piece = String(parsed[run.range].characters)
            if run.link != link {
                result += address(of: link, after: linkText)
                link = run.link
                linkText = ""
            }
            result += piece
            if link != nil {
                linkText += piece
            }
        }
        return result + address(of: link, after: linkText)
    }

    private static func paragraph(_ text: String) -> String {
        ChatMarkdownTables.segments(text).map { segment -> String in
            switch segment {
            case let .text(lines):
                return inline(lines)
            case let .table(table):
                let rows = [table.header] + table.rows
                return rows.map { row in row.map { inline($0) }.joined(separator: "\t") }.joined(separator: "\n")
            }
        }.joined(separator: "\n")
    }

    private static func address(of link: URL?, after text: String) -> String {
        guard let link, ChatMarkdown.isWebLink(link), withoutScheme(text) != withoutScheme(link.absoluteString) else {
            return ""
        }
        return " (" + link.absoluteString + ")"
    }

    private static func withoutScheme(_ address: String) -> String {
        for scheme in ["https://", "http://"] where address.lowercased().hasPrefix(scheme) {
            return String(address.dropFirst(scheme.count))
        }
        return address
    }
}
