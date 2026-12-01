package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.api.generated.model.AiTaskProposal
import com.bissbilanz.util.ProposalSelection
import kotlin.math.roundToInt

/**
 * Claude's suggested entries for a pending task, as a ledger group: the section header, the
 * summary, a row per entry (check box, name, quantity and macros, mono calories) and Discard
 * and Log selected underneath. Every item starts selected; the user logs a subset or all of
 * them, or discards the whole suggestion. Servings are not editable here. [onLog] always
 * receives the explicit ids, so a proposal regenerated since the user looked is never
 * accepted blind. When the items change, the selection keeps what is still there and starts
 * new items selected.
 */
@Composable
fun ClaudeProposalCard(
    proposal: AiTaskProposal,
    busy: Boolean,
    onLog: (itemIds: List<String>) -> Unit,
    onDiscard: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val allIds = proposal.items.map { it.id }
    var stored by remember { mutableStateOf(ProposalSelection.all(allIds)) }
    val current = stored.reconciled(allIds)
    SideEffect { if (current != stored) stored = current }
    val selected = current.selected
    val chosen = allIds.filter { it in selected }

    Column(modifier = modifier.fillMaxWidth()) {
        SectionHeader(title = stringResource(R.string.ai_tasks_proposal_title))
        proposal.summary?.takeIf { it.isNotBlank() }?.let {
            Text(
                it,
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
                modifier = Modifier.padding(top = 8.dp, bottom = 2.dp),
            )
        }
        val newFood = stringResource(R.string.ai_tasks_proposal_new_food)
        proposal.items.forEach { item ->
            val isSelected = item.id in selected
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = Dimens.PickerRowHeight)
                            .toggleable(
                                value = isSelected,
                                enabled = !busy,
                                role = Role.Checkbox,
                                onValueChange = { stored = current.toggled(item.id) },
                            ).padding(vertical = 6.dp),
                ) {
                    Checkbox(
                        checked = isSelected,
                        onCheckedChange = null,
                        enabled = !busy,
                        colors =
                            CheckboxDefaults.colors(
                                checkedColor = Ledger.colors.ink,
                                uncheckedColor = Ledger.colors.ink,
                                checkmarkColor = Ledger.colors.onInk,
                                disabledCheckedColor = Ledger.colors.tertiary,
                                disabledUncheckedColor = Ledger.colors.tertiary,
                            ),
                    )
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                item.name,
                                style = Ledger.type.bodyDense,
                                color = Ledger.colors.ink,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f, fill = false),
                            )
                            if (item.newFood != null) {
                                Text(newFood, style = Ledger.type.labelMedium, color = Ledger.colors.accent, maxLines = 1)
                            }
                        }
                        item.quantityDescription?.takeIf { it.isNotBlank() }?.let {
                            Text(
                                it,
                                style = Ledger.type.label,
                                color = Ledger.colors.secondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        MacroChipRow(protein = item.protein, carbs = item.carbs, fat = item.fat, fiber = item.fiber)
                    }
                    Text(
                        stringResource(R.string.chart_kcal_format, item.calories.roundToInt()),
                        style = Ledger.type.rowValue,
                        color = Ledger.colors.secondary,
                        maxLines = 1,
                    )
                }
                HairlineRule()
            }
        }
        if (chosen.isEmpty()) {
            Text(
                stringResource(R.string.ai_tasks_proposal_none_selected),
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
                modifier = Modifier.padding(top = 8.dp),
            )
        }
        SheetActionRow(modifier = Modifier.padding(top = 12.dp)) {
            SecondaryButton(
                onClick = onDiscard,
                enabled = !busy,
                modifier = Modifier.weight(1f).fillMaxHeight(),
            ) {
                Text(stringResource(R.string.ai_tasks_proposal_discard), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            PrimaryButton(
                onClick = { onLog(chosen) },
                enabled = !busy && chosen.isNotEmpty(),
                modifier = Modifier.weight(1f).fillMaxHeight(),
            ) {
                Text(stringResource(R.string.ai_tasks_proposal_log), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}
