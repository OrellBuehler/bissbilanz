package com.bissbilanz.android.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.GeistMono
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.Markdown
import com.bissbilanz.android.util.MdBlock
import com.bissbilanz.android.util.MdSpan

/**
 * Renders the Markdown of an assistant answer with native text, see [Markdown], set the
 * Ledger way: Geist text with every number in Geist Mono, links in the accent colour, code on
 * the raised fill, and pipe tables ([MarkdownTables]) as ledgers with a rule under the
 * header and right-aligned mono numbers.
 */
@Composable
fun MarkdownText(
    markdown: String,
    modifier: Modifier = Modifier,
    style: TextStyle = Ledger.type.bodyDense,
) {
    val segments = remember(markdown) { MarkdownTables.split(markdown) }
    val inline = InlineColors(link = Ledger.colors.accent, code = Ledger.colors.raised)
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        segments.forEach { segment ->
            when (segment) {
                is MdSegment.Text -> Markdown.parse(segment.markdown).forEach { MarkdownBlock(it, style, inline) }
                is MdSegment.Table -> MarkdownTable(segment, inline)
            }
        }
    }
}

private data class InlineColors(
    val link: Color,
    val code: Color,
)

@Composable
private fun MarkdownBlock(
    block: MdBlock,
    style: TextStyle,
    inline: InlineColors,
) {
    val ink = Ledger.colors.ink
    val secondary = Ledger.colors.secondary
    when (block) {
        is MdBlock.Paragraph -> Text(block.spans.annotated(inline), style = style, color = ink)
        is MdBlock.Heading ->
            Text(
                block.spans.annotated(inline),
                style = if (block.level <= 2) Ledger.type.bodyStrong else style.copy(fontWeight = FontWeight.SemiBold),
                color = ink,
                modifier = Modifier.padding(top = 6.dp),
            )
        is MdBlock.ListItem ->
            Row(modifier = Modifier.padding(start = (block.depth * 16).dp)) {
                Text(
                    block.number?.let { "$it." } ?: BULLET,
                    style = if (block.number != null) Ledger.type.rowValue else style,
                    color = secondary,
                    modifier = Modifier.widthIn(min = 22.dp).padding(end = 6.dp),
                )
                Text(block.spans.annotated(inline), style = style, color = ink, modifier = Modifier.weight(1f))
            }
        is MdBlock.Quote ->
            Row(modifier = Modifier.height(IntrinsicSize.Min)) {
                Box(
                    modifier =
                        Modifier
                            .width(2.dp)
                            .fillMaxHeight()
                            .background(Ledger.colors.tertiary, RoundedCornerShape(1.dp)),
                )
                Text(
                    block.spans.annotated(inline),
                    style = style,
                    color = secondary,
                    modifier = Modifier.padding(start = 12.dp),
                )
            }
        is MdBlock.Code ->
            Box(
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .background(Ledger.colors.raised, RoundedCornerShape(Dimens.ControlRadius)),
            ) {
                Text(
                    block.text,
                    style = Ledger.type.segment,
                    color = ink,
                    softWrap = false,
                    modifier = Modifier.horizontalScroll(rememberScrollState()).padding(12.dp),
                )
            }
        MdBlock.Rule -> HairlineRule(modifier = Modifier.padding(vertical = 4.dp))
    }
}

/**
 * A pipe table as a ledger: header in 12sp semibold secondary over the 1.5dp rule, rows
 * on hairlines, numeric columns right-aligned in mono. Columns get their natural width and
 * the spare room goes to the text columns; a table wider than the screen scrolls sideways.
 */
@Composable
private fun MarkdownTable(
    table: MdSegment.Table,
    inline: InlineColors,
) {
    val measurer = rememberTextMeasurer()
    val headerStyle = Ledger.type.caption.copy(fontWeight = FontWeight.SemiBold)
    val textStyle = Ledger.type.bodyDense
    val numberStyle = Ledger.type.rowValue
    val numeric =
        remember(table) {
            List(table.columns) { col ->
                val values = table.rows.map { it[col] }.filter { it.isNotBlank() }
                values.isNotEmpty() && values.all { MarkdownTables.isNumeric(it) }
            }
        }
    val density = LocalDensity.current
    val gap = 12.dp
    BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
        val natural =
            remember(table, maxWidth) {
                List(table.columns) { col ->
                    val cellStyle = if (numeric[col]) numberStyle else textStyle
                    val widest =
                        (
                            listOf(measurer.measure(table.header[col], headerStyle).size.width) +
                                table.rows.map { measurer.measure(plain(it[col]), cellStyle).size.width }
                        ).max()
                    with(density) { widest.toDp() + 1.dp }.coerceAtMost(if (numeric[col]) 400.dp else 200.dp)
                }
            }
        val naturalTotal = natural.fold(0.dp) { acc, w -> acc + w } + gap * (table.columns - 1)
        val scrolls = naturalTotal > maxWidth
        val widths =
            if (scrolls) {
                natural
            } else {
                val spare = maxWidth - naturalTotal
                val growing = natural.indices.filter { !numeric[it] }.ifEmpty { natural.indices.toList() }
                val growingTotal = growing.fold(0.dp) { acc, i -> acc + natural[i] }
                natural.mapIndexed { i, w ->
                    when {
                        i !in growing -> w
                        growingTotal.value <= 0f -> w + spare / growing.size
                        else -> w + spare * (w / growingTotal)
                    }
                }
            }
        val total = widths.fold(0.dp) { acc, w -> acc + w } + gap * (table.columns - 1)

        Column(modifier = if (scrolls) Modifier.horizontalScroll(rememberScrollState()) else Modifier) {
            Row(
                modifier = Modifier.width(total).padding(bottom = Dimens.SectionRuleGap),
                horizontalArrangement = Arrangement.spacedBy(gap),
                verticalAlignment = Alignment.Bottom,
            ) {
                table.header.forEachIndexed { col, cell ->
                    Text(
                        cell,
                        style = headerStyle,
                        color = Ledger.colors.secondary,
                        textAlign = align(table.align[col], numeric[col]),
                        modifier = Modifier.width(widths[col]),
                    )
                }
            }
            HorizontalDivider(modifier = Modifier.width(total), thickness = Dimens.StrongRule, color = Ledger.colors.rule)
            table.rows.forEach { row ->
                Row(
                    modifier = Modifier.width(total).heightIn(min = Dimens.RowHeightCompact).padding(vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(gap),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    row.forEachIndexed { col, cell ->
                        Text(
                            Markdown.inline(cell).annotated(inline),
                            style = if (numeric[col]) numberStyle else textStyle,
                            color = Ledger.colors.ink,
                            textAlign = align(table.align[col], numeric[col]),
                            modifier = Modifier.width(widths[col]),
                        )
                    }
                }
                HorizontalDivider(modifier = Modifier.width(total), thickness = Dimens.Hairline, color = Ledger.colors.hairline)
            }
        }
    }
}

private fun align(
    align: MdAlign,
    numeric: Boolean,
): TextAlign =
    when (align) {
        MdAlign.START -> TextAlign.Start
        MdAlign.CENTER -> TextAlign.Center
        MdAlign.END -> TextAlign.End
        MdAlign.DEFAULT -> if (numeric) TextAlign.End else TextAlign.Start
    }

private fun plain(cell: String): String = Markdown.inline(cell).joinToString("") { it.text }

private const val BULLET = "•"

/**
 * A number in running text: digits with their separators, an optional sign and percent, not
 * glued to a word ("B12", "omega-3" and "3rd" stay in the text face).
 */
private val NumberRun = Regex("""(?<![\p{L}\p{N}_])(?<!\p{L}-)[+−-]?\d+(?:[.,:'’]\d+)*%?(?![\p{L}\p{N}])""")

private fun List<MdSpan>.annotated(inline: InlineColors): AnnotatedString =
    buildAnnotatedString {
        forEach { span ->
            val spanStyle =
                SpanStyle(
                    fontWeight = if (span.bold) FontWeight.SemiBold else null,
                    fontStyle = if (span.italic) FontStyle.Italic else null,
                    fontFamily = if (span.code) GeistMono else null,
                    background = if (span.code) inline.code else Color.Unspecified,
                )
            val url = span.url
            if (url != null) {
                withLink(
                    LinkAnnotation.Url(
                        url,
                        TextLinkStyles(SpanStyle(color = inline.link, textDecoration = TextDecoration.Underline)),
                    ),
                ) { withStyle(spanStyle) { appendWithMonoNumbers(span.text, span.code) } }
            } else {
                withStyle(spanStyle) { appendWithMonoNumbers(span.text, span.code) }
            }
        }
    }

internal fun AnnotatedString.Builder.appendWithMonoNumbers(
    text: String,
    code: Boolean = false,
) {
    if (code) {
        append(text)
        return
    }
    var last = 0
    NumberRun.findAll(text).forEach { match ->
        append(text.substring(last, match.range.first))
        withStyle(SpanStyle(fontFamily = GeistMono)) { append(match.value) }
        last = match.range.last + 1
    }
    append(text.substring(last))
}
