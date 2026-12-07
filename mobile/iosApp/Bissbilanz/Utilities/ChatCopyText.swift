import Foundation

/// A chat message as plain text for the pasteboard, as Android copies it. The
/// user's words go as typed. An answer goes as it reads on screen: no Markdown
/// markers, headings, paragraphs and quotes as blocks with a blank line
/// between them, list items on their own lines with the markers the screen
/// shows (a blank line between two lists), tables as rows of tab-separated
/// cells, code as written, a link's or an image's address after its text, and
/// every number as written. Text parts are joined by a blank line; tool steps,
/// cards and notices are not part of it.
enum ChatCopyText {
    static func text(for message: ChatMessage) -> String {
        let texts = message.parts
            .filter { $0.type == ChatMessagePart.textType }
            .compactMap(\.text)
            .filter { text in text.contains { !$0.isWhitespace } }
        let pieces = message.isFromUser ? texts : texts.map { plain(markdown: $0) }
        return pieces.filter { !$0.isEmpty }.joined(separator: "\n\n").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// A message with text that is not blank and no longer streams in. An
    /// answer waiting for a confirmation has finished its text so far.
    static func canCopy(_ message: ChatMessage, isStreaming: Bool) -> Bool {
        guard !isStreaming else { return false }
        return message.parts.contains { part in
            part.type == ChatMessagePart.textType && part.text?.contains { !$0.isWhitespace } == true
        }
    }

    static func plain(markdown: String) -> String {
        var output = ""
        var afterListItem = false
        let (blocks, listStarts) = ChatMarkdown.parse(markdown)
        for (index, block) in blocks.enumerated() {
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
                    output += isListItem && afterListItem && !listStarts.contains(index) ? "\n" : "\n\n"
                }
                output += piece
            }
            afterListItem = isListItem
        }
        return output
    }

    /// Inline Markdown as the text it shows. A written link or image keeps its
    /// web address in brackets after its text, unless the text is the address.
    static func inline(_ markdown: String) -> String {
        let parsed = ChatMarkdown.parsedInline(markdown)
        var result = ""
        var link: URL?
        var linkText = ""
        for run in parsed.runs {
            let piece = String(parsed[run.range].characters)
            let target = run.link ?? run.imageURL
            if target != link {
                result += address(of: link, after: linkText)
                link = target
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
        guard let link, ChatMarkdown.isWebLink(link), bare(text) != bare(link.absoluteString) else {
            return ""
        }
        return " (" + link.absoluteString + ")"
    }

    /// An address as a reader compares it: without scheme, case or a slash
    /// at the end.
    private static func bare(_ address: String) -> String {
        var bare = address.lowercased()
        for scheme in ["https://", "http://"] where bare.hasPrefix(scheme) {
            bare.removeFirst(scheme.count)
        }
        while bare.hasSuffix("/") {
            bare.removeLast()
        }
        return bare
    }
}
