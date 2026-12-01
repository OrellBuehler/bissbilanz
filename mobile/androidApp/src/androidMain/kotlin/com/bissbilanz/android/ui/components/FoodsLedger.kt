package com.bissbilanz.android.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.InputChip
import androidx.compose.material3.InputChipDefaults
import androidx.compose.material3.OutlinedIconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import kotlin.math.roundToInt

// The Ledger pieces the foods and recipes screens are built from: the sheet frame, form
// fields, the 60dp picker row, chips, dialogs and pickers. Everything reads Ledger.colors
// and Ledger.type, so light and dark follow the tokens.

private val ControlShape = RoundedCornerShape(Dimens.ControlRadius)
private val LargeShape = RoundedCornerShape(Dimens.LargeRadius)

/** A 44dp square icon button in the Ledger outline (1.5dp ink, radius 10): camera, library. */
@Composable
fun LedgerOutlinedIconButton(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    OutlinedIconButton(
        onClick = onClick,
        modifier = modifier.size(Dimens.TouchTarget),
        enabled = enabled,
        shape = ControlShape,
        colors =
            IconButtonDefaults.outlinedIconButtonColors(
                contentColor = Ledger.colors.ink,
                disabledContentColor = Ledger.colors.tertiary,
            ),
        border = BorderStroke(Dimens.StrongRule, if (enabled) Ledger.colors.ink else Ledger.colors.hairline),
    ) {
        Icon(icon, contentDescription = contentDescription, modifier = Modifier.size(20.dp))
    }
}

/**
 * Material's filter chip as a Ledger toggle: 36dp, radius 10, 1.5dp ink outline, solid ink
 * when [selected]; an optional mono [count] after the label.
 */
@Composable
fun LedgerFilterChip(
    selected: Boolean,
    onClick: () -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    count: String? = null,
    leadingIcon: (@Composable () -> Unit)? = null,
) {
    val secondaryOnInk = Ledger.colors.onInk.copy(alpha = 0.72f)
    val countColor = if (selected) secondaryOnInk else Ledger.colors.secondary
    val mono = Ledger.type.meta
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = {
            Text(
                buildAnnotatedString {
                    append(label)
                    if (count != null) {
                        append("  ")
                        withStyle(SpanStyle(fontFamily = mono.fontFamily, color = countColor)) { append(count) }
                    }
                },
                style = Ledger.type.labelMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        },
        modifier = modifier.heightIn(min = Dimens.SegmentHeight),
        enabled = enabled,
        leadingIcon = leadingIcon,
        shape = ControlShape,
        colors =
            FilterChipDefaults.filterChipColors(
                containerColor = Ledger.colors.ground,
                labelColor = Ledger.colors.ink,
                iconColor = Ledger.colors.ink,
                disabledContainerColor = Ledger.colors.ground,
                disabledLabelColor = Ledger.colors.tertiary,
                disabledLeadingIconColor = Ledger.colors.tertiary,
                selectedContainerColor = Ledger.colors.ink,
                disabledSelectedContainerColor = Ledger.colors.hairline,
                selectedLabelColor = Ledger.colors.onInk,
                selectedLeadingIconColor = Ledger.colors.onInk,
            ),
        elevation = FilterChipDefaults.filterChipElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
        border = BorderStroke(Dimens.StrongRule, if (enabled) Ledger.colors.ink else Ledger.colors.hairline),
    )
}

/**
 * Material's assist chip as a Ledger action (a favourite logged with one tap): the outline,
 * height and radius of [LedgerFilterChip], 13sp label, an optional leading thumbnail.
 */
@Composable
fun LedgerActionChip(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    leadingIcon: (@Composable () -> Unit)? = null,
) {
    AssistChip(
        onClick = onClick,
        label = { Text(label, style = Ledger.type.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        modifier = modifier.heightIn(min = Dimens.SegmentHeight),
        leadingIcon = leadingIcon,
        shape = ControlShape,
        colors =
            AssistChipDefaults.assistChipColors(
                containerColor = Ledger.colors.ground,
                labelColor = Ledger.colors.ink,
                leadingIconContentColor = Ledger.colors.ink,
            ),
        elevation = AssistChipDefaults.assistChipElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
        border = BorderStroke(Dimens.StrongRule, Ledger.colors.ink),
    )
}

/** Material's input chip as a removable Ledger tag: outlined, radius 10, a close mark that removes it. */
@Composable
fun LedgerRemovableChip(
    label: String,
    removeDescription: String,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
) {
    InputChip(
        selected = false,
        onClick = onRemove,
        label = { Text(label, style = Ledger.type.labelMedium, maxLines = 1) },
        modifier = modifier.heightIn(min = 32.dp),
        trailingIcon = {
            Icon(Icons.Default.Close, contentDescription = removeDescription, modifier = Modifier.size(16.dp))
        },
        shape = ControlShape,
        colors =
            InputChipDefaults.inputChipColors(
                containerColor = Ledger.colors.ground,
                labelColor = Ledger.colors.ink,
                trailingIconColor = Ledger.colors.secondary,
            ),
        elevation = InputChipDefaults.inputChipElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
        border = BorderStroke(Dimens.StrongRule, Ledger.colors.ink),
    )
}

/** Chips laid out in rows that wrap, 8dp apart. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LedgerChipFlow(
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    FlowRow(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) { content() }
}

/** A form section's header: [SectionHeader] plus the gap before its first field. */
@Composable
fun FormSection(
    title: String,
    modifier: Modifier = Modifier,
    trailing: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier = modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SectionHeader(title = title, trailing = trailing)
        content()
    }
}

/**
 * The top of a detail screen, as on Food detail: an [eyebrow] ("per serving"), the 30sp
 * [title] and, when there is one, the photo beside them.
 */
@Composable
fun DetailHeading(
    eyebrow: String,
    title: String,
    imageUrl: String?,
    modifier: Modifier = Modifier,
) {
    Row(modifier = modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Eyebrow(eyebrow, maxLines = 2)
            Text(title, style = Ledger.type.titleLarge, color = Ledger.colors.ink)
        }
        imageUrl?.let { url ->
            FoodImage(
                imageUrl = url,
                contentDescription = title,
                modifier = Modifier.size(64.dp).clip(ControlShape),
            )
        }
    }
}

/** Calories by macro (protein and carbs at 4 kcal/g, fat at 9) as a [MacroSplitBar]. */
@Composable
fun CalorieSplitBar(
    protein: Double,
    carbs: Double,
    fat: Double,
    modifier: Modifier = Modifier,
) {
    val p = protein * 4
    val c = carbs * 4
    val f = fat * 9
    val total = (p + c + f).takeIf { it > 0 } ?: 1.0

    fun pct(v: Double) = (v / total * 100).roundToInt()
    MacroSplitBar(
        segments =
            listOf(
                SplitSegment((p / total).toFloat(), Ledger.colors.protein),
                SplitSegment((c / total).toFloat(), Ledger.colors.carbs),
                SplitSegment((f / total).toFloat(), Ledger.colors.fat),
            ),
        contentDescription = stringResource(R.string.food_detail_split_description, pct(p), pct(c), pct(f)),
        modifier = modifier,
    )
}

/** Protein, carbs, fat and fiber in grams as [MacroColumns], without bars (a detail screen's split). */
@Composable
fun GramsMacroColumns(
    protein: Double,
    carbs: Double,
    fat: Double,
    fiber: Double,
    modifier: Modifier = Modifier,
) {
    @Composable
    fun column(
        label: Int,
        grams: Double,
        color: Color,
    ) = MacroColumn(
        label = stringResource(label),
        value = formatLocalizedNumber(grams, 1),
        suffix = " g",
        color = color,
    )
    MacroColumns(
        columns =
            listOf(
                column(R.string.macro_protein, protein, Ledger.colors.protein),
                column(R.string.macro_carbs, carbs, Ledger.colors.carbs),
                column(R.string.macro_fat, fat, Ledger.colors.fat),
                column(R.string.macro_fiber, fiber, Ledger.colors.fiber),
            ),
        modifier = modifier,
    )
}

/**
 * The add action of a [SectionHeader] ("+ Add" for ingredients, steps): accent icon and
 * 13sp label, drawn small so the header keeps its height, like [SectionIconAction].
 */
@Composable
fun SectionAddAction(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val color = if (enabled) Ledger.colors.accent else Ledger.colors.tertiary
    Row(
        modifier =
            modifier
                .heightIn(min = 24.dp)
                .clip(ControlShape)
                .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
                .padding(start = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Icon(Icons.Default.Add, contentDescription = null, tint = color, modifier = Modifier.size(18.dp))
        Text(text, style = Ledger.type.labelMedium, color = color, maxLines = 1)
    }
}
