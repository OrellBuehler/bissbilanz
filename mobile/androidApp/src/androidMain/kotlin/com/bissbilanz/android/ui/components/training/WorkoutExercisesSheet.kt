package com.bissbilanz.android.ui.components.training

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DragHandle
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerBottomSheet
import com.bissbilanz.android.ui.components.LedgerDropdownMenu
import com.bissbilanz.android.ui.components.LedgerSheetContent
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.ledgerMenuItemColors
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.training.ItemMode
import com.bissbilanz.training.SetStatus
import com.bissbilanz.training.TrainingLibrary
import com.bissbilanz.training.WorkoutEvent
import sh.calvin.reorderable.ReorderableColumn
import java.util.UUID

private val TrainingItem.hasOpenSets get() = sets.any { it.status == SetStatus.OPEN }

/** Every exercise of the running workout: tap to do it next, drag to reorder, the menu for the rest. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WorkoutExercisesSheet(
    items: List<TrainingItem>,
    library: TrainingLibrary?,
    currentItemId: String?,
    onEvent: (WorkoutEvent) -> Unit,
    onAdd: () -> Unit,
    onSwap: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val haptic = rememberHaptic()
    val moveUp = stringResource(R.string.settings_nav_tabs_move_up)
    val moveDown = stringResource(R.string.settings_nav_tabs_move_down)
    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(
            title = stringResource(R.string.training_all_exercises),
            onClose = onDismiss,
            bottomBar = {
                PrimaryButton(stringResource(R.string.training_add_exercise), onAdd, Modifier.weight(1f), large = true)
            },
        ) {
            ReorderableColumn(
                list = items,
                onSettle = { from, to -> onEvent(WorkoutEvent.MoveItem(items[from].id, to)) },
                onMove = { haptic(HapticFeedbackType.SegmentFrequentTick) },
            ) { index, item, isDragging ->
                key(item.id) {
                    ReorderableItem {
                        ExerciseLine(
                            item = item,
                            name = library.nameOf(item),
                            current = item.id == currentItemId,
                            lifted = isDragging,
                            onPick = {
                                onEvent(WorkoutEvent.Pick(item.id))
                                onDismiss()
                            },
                            modifier =
                                Modifier.semantics {
                                    customActions =
                                        listOfNotNull(
                                            CustomAccessibilityAction(moveUp) {
                                                onEvent(WorkoutEvent.MoveItem(item.id, index - 1))
                                                true
                                            }.takeIf { index > 0 },
                                            CustomAccessibilityAction(moveDown) {
                                                onEvent(WorkoutEvent.MoveItem(item.id, index + 1))
                                                true
                                            }.takeIf { index < items.lastIndex },
                                        )
                                },
                            handle =
                                Modifier.draggableHandle(
                                    onDragStarted = { haptic(HapticFeedbackType.GestureThresholdActivate) },
                                    onDragStopped = { haptic(HapticFeedbackType.GestureEnd) },
                                ),
                        ) { close ->
                            ExerciseMenu(item, items, index, onEvent, onSwap, close)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ExerciseLine(
    item: TrainingItem,
    name: String,
    current: Boolean,
    lifted: Boolean,
    onPick: () -> Unit,
    modifier: Modifier,
    handle: Modifier,
    menu: @Composable (close: () -> Unit) -> Unit,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val open = item.hasOpenSets
    val closed = item.sets.count { it.status != SetStatus.OPEN }
    val progress = if (closed == 0) setCount(item.sets.size) else "$closed / ${item.sets.size}"
    Column(modifier = modifier.fillMaxWidth().background(if (lifted) Ledger.colors.raised else Ledger.colors.ground)) {
        Row(modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min), verticalAlignment = Alignment.CenterVertically) {
            if (item.group != null) {
                Spacer(Modifier.width(2.dp).fillMaxHeight().background(Ledger.colors.ink))
                Spacer(Modifier.width(12.dp))
            }
            Column(
                modifier =
                    Modifier
                        .weight(1f)
                        .heightIn(min = Dimens.PickerRowHeight)
                        .clickable(enabled = open, onClick = onPick)
                        .padding(vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
            ) {
                Text(
                    name,
                    style = if (current) Ledger.type.body.copy(fontWeight = FontWeight.SemiBold) else Ledger.type.body,
                    color = if (open) Ledger.colors.ink else Ledger.colors.secondary,
                )
                Text(
                    listOfNotNull(
                        progress,
                        if (item.group !=
                            null
                        ) {
                            stringResource(R.string.training_superset)
                        } else {
                            null
                        },
                    ).joinToString(" · "),
                    style = Ledger.type.meta,
                    color = Ledger.colors.secondary,
                )
            }
            Box {
                HeaderIconAction(
                    Icons.Default.MoreVert,
                    "${stringResource(R.string.food_package_more)}: $name",
                    { menuOpen = true },
                    tint = Ledger.colors.secondary,
                )
                LedgerDropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) { menu { menuOpen = false } }
            }
            // Touch only: TalkBack reorders through the row's Move up/down actions.
            Box(modifier = handle.minimumInteractiveComponentSize(), contentAlignment = Alignment.Center) {
                Icon(Icons.Default.DragHandle, contentDescription = null, tint = Ledger.colors.tertiary)
            }
        }
        HairlineRule()
    }
}

@Composable
private fun ExerciseMenu(
    item: TrainingItem,
    items: List<TrainingItem>,
    index: Int,
    onEvent: (WorkoutEvent) -> Unit,
    onSwap: (String) -> Unit,
    close: () -> Unit,
) {
    if (item.hasOpenSets) {
        MenuLine(stringResource(R.string.training_swap), close) { onSwap(item.id) }
        MenuLine(stringResource(R.string.training_skip_exercise), close) { onEvent(WorkoutEvent.SkipItem(item.id)) }
    }
    val next = items.getOrNull(index + 1)
    if (item.group != null) {
        MenuLine(stringResource(R.string.training_leave_superset), close) {
            val others = items.filter { it.group == item.group && it.id != item.id }
            onEvent(WorkoutEvent.SetGroup(item.id, null))
            // A superset of one is none.
            if (others.size == 1) onEvent(WorkoutEvent.SetGroup(others.single().id, null))
        }
    } else if (next != null && item.mode != ItemMode.CARDIO && next.mode != ItemMode.CARDIO) {
        MenuLine(stringResource(R.string.training_superset_with_next), close) {
            val group = next.group ?: UUID.randomUUID().toString()
            onEvent(WorkoutEvent.SetGroup(item.id, group))
            onEvent(WorkoutEvent.SetGroup(next.id, group))
        }
    }
    MenuLine(stringResource(R.string.training_remove_exercise), close, destructive = true) { onEvent(WorkoutEvent.RemoveItem(item.id)) }
}

/** One line of a menu over the workout; it closes the menu first. */
@Composable
fun MenuLine(
    text: String,
    close: () -> Unit,
    destructive: Boolean = false,
    onClick: () -> Unit,
) {
    DropdownMenuItem(
        text = { Text(text, color = if (destructive) Ledger.colors.destructive else Ledger.colors.ink) },
        onClick = {
            close()
            onClick()
        },
        colors = ledgerMenuItemColors(),
    )
}
