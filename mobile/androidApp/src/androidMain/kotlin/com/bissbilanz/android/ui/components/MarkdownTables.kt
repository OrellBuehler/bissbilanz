package com.bissbilanz.android.ui.components

/** How a table column is aligned; [DEFAULT] lets the renderer decide (numbers right). */
enum class MdAlign { DEFAULT, START, CENTER, END }

/** A run of a Markdown answer: ordinary Markdown, or a pipe table pulled out of it. */
sealed interface MdSegment {
    data class Text(
        val markdown: String,
    ) : MdSegment

    data class Table(
        val header: List<String>,
        val align: List<MdAlign>,
        val rows: List<List<String>>,
    ) : MdSegment {
        val columns: Int get() = header.size
    }
}

/**
 * Finds GitHub-style pipe tables in an assistant answer, which [com.bissbilanz.android.util.Markdown]
 * leaves as literal text: a header row with pipes, a separator row of dashes (with optional
 * colons for alignment) and the body rows that follow. Fenced code is never searched, and a
 * table still streaming in (only the header and separator so far) is already a table.
 */
object MarkdownTables {
    private val fence = Regex("""^\s*```.*$""")
    private val separatorCell = Regex("""^\s*:?-+:?\s*$""")

    fun split(markdown: String): List<MdSegment> {
        val lines = markdown.replace("\r\n", "\n").split('\n')
        val segments = mutableListOf<MdSegment>()
        val text = mutableListOf<String>()
        var inFence = false
        var index = 0

        fun flushText() {
            if (text.any { it.isNotBlank() }) segments += MdSegment.Text(text.joinToString("\n"))
            text.clear()
        }

        while (index < lines.size) {
            val line = lines[index]
            if (fence.matches(line)) inFence = !inFence
            val header = if (!inFence) cells(line) else null
            val separator = lines.getOrNull(index + 1)?.takeIf { !inFence }?.let { separatorCells(it) }
            if (header != null && separator != null && header.size == separator.size) {
                flushText()
                val rows = mutableListOf<List<String>>()
                index += 2
                while (index < lines.size) {
                    val row = cells(lines[index]) ?: break
                    rows += List(header.size) { row.getOrElse(it) { "" } }
                    index++
                }
                segments += MdSegment.Table(header, separator, rows)
                continue
            }
            text += line
            index++
        }
        flushText()
        return segments
    }

    /** The cells of a table row, or null when [line] is not one (no pipe, or blank). */
    internal fun cells(line: String): List<String>? {
        val trimmed = line.trim()
        if (trimmed.isEmpty() || !trimmed.contains('|')) return null
        val inner = trimmed.removePrefix("|").let { if (it.endsWith("|") && !it.endsWith("\\|")) it.dropLast(1) else it }
        val result = mutableListOf<String>()
        val cell = StringBuilder()
        var i = 0
        while (i < inner.length) {
            val c = inner[i]
            when {
                c == '\\' && i + 1 < inner.length && inner[i + 1] == '|' -> {
                    cell.append('|')
                    i += 2
                    continue
                }
                c == '|' -> {
                    result += cell.toString().trim()
                    cell.clear()
                }
                else -> cell.append(c)
            }
            i++
        }
        result += cell.toString().trim()
        return result
    }

    private fun separatorCells(line: String): List<MdAlign>? {
        if (!line.contains('-')) return null
        val cells = cells(line) ?: return null
        if (cells.isEmpty() || cells.any { !separatorCell.matches(it) }) return null
        return cells.map {
            val start = it.startsWith(":")
            val end = it.endsWith(":")
            when {
                start && end -> MdAlign.CENTER
                end -> MdAlign.END
                start -> MdAlign.START
                else -> MdAlign.DEFAULT
            }
        }
    }

    private val numeric = Regex("""^[+−-]?\d[\d.,:'’ ]*(%|\s?[\p{L}µ/]{1,6})?$""")

    /** Whether a cell reads as a number ("1,240 kcal", "45%", "7.5 h", "12:30"). */
    fun isNumeric(cell: String): Boolean = numeric.matches(cell.trim().replace("*", ""))
}
