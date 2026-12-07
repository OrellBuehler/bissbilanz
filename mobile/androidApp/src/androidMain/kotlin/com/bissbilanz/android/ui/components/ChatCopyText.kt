package com.bissbilanz.android.ui.components

import com.bissbilanz.android.util.Markdown
import com.bissbilanz.android.util.MdBlock
import com.bissbilanz.android.util.MdSpan
import com.bissbilanz.api.generated.model.ChatMessage
import com.bissbilanz.chat.ChatPartType
import com.bissbilanz.chat.ChatRole

/**
 * What "Copy" puts on the clipboard: a message as plain text. A user message is copied as typed;
 * an answer reads the way [MarkdownText] renders it, without Markdown markers: bullets as "•",
 * numbered items with their number, line breaks kept, a link's address after its label, and a
 * table as tab-separated rows, as browsers copy one. Tool steps and confirmations are left out.
 */
object ChatCopyText {
    /** Whether [message] has any text to copy; cheap enough for every composition, unlike [of]. */
    fun canCopy(message: ChatMessage): Boolean = message.parts.any { it.type == ChatPartType.TEXT && !it.text.isNullOrBlank() }

    fun of(message: ChatMessage): String {
        val texts = message.parts.filter { it.type == ChatPartType.TEXT }.mapNotNull { it.text?.takeIf { text -> text.isNotBlank() } }
        val plain = if (message.role == ChatRole.USER) texts else texts.map(::plain)
        return plain.joinToString("\n\n").trim()
    }

    fun plain(markdown: String): String =
        MarkdownTables
            .split(markdown)
            .map { segment ->
                when (segment) {
                    is MdSegment.Text -> blocks(Markdown.parse(segment.markdown))
                    is MdSegment.Table ->
                        (listOf(segment.header) + segment.rows).joinToString("\n") { row ->
                            row.joinToString("\t") { inline(Markdown.inline(it)) }
                        }
                }
            }.filter { it.isNotEmpty() }
            .joinToString("\n\n")
            .trim()

    private fun blocks(blocks: List<MdBlock>): String =
        buildString {
            var previous: MdBlock? = null
            blocks.forEach { block ->
                val text = block(block) ?: return@forEach
                val sameList = previous is MdBlock.ListItem && block is MdBlock.ListItem && !block.afterBlankLine
                if (previous != null) append(if (sameList) "\n" else "\n\n")
                append(text)
                previous = block
            }
        }

    private fun block(block: MdBlock): String? =
        when (block) {
            is MdBlock.Paragraph -> inline(block.spans)
            is MdBlock.Heading -> inline(block.spans)
            is MdBlock.ListItem -> {
                val marker = "  ".repeat(block.depth) + (block.number?.let { "$it. " } ?: "• ")
                marker + inline(block.spans).replace("\n", "\n" + " ".repeat(marker.length))
            }
            is MdBlock.Quote -> inline(block.spans)
            is MdBlock.Code -> block.text
            MdBlock.Rule -> null
        }

    private fun inline(spans: List<MdSpan>): String =
        buildString {
            var index = 0
            while (index < spans.size) {
                val url = spans[index].url
                val start = length
                do {
                    append(spans[index].text)
                    index++
                } while (url != null && index < spans.size && spans[index].url == url)
                if (url != null && substring(start) != url) append(" ($url)")
            }
        }
}
