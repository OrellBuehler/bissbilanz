package com.bissbilanz.android.ui.components.training

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.FormNote
import com.bissbilanz.android.ui.components.LedgerBottomSheet
import com.bissbilanz.android.ui.components.LedgerCompactSelect
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LedgerSearchField
import com.bissbilanz.android.ui.components.LedgerSheetHeader
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SettingActionRow
import com.bissbilanz.android.ui.components.UnderlineTabs
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.training.ItemMode
import com.bissbilanz.training.LibraryEntry
import com.bissbilanz.training.TrainingLibrary
import com.bissbilanz.training.matching
import com.bissbilanz.training.recentExerciseIds

private const val SHEET_HEIGHT = 0.92f
private const val RECENT_SESSIONS = 30
private const val RECENT_SHOWN = 8

/** The picker in a sheet, over the running workout. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ExercisePickerSheet(
    title: String,
    library: TrainingLibrary,
    sessions: List<TrainingSession>,
    onPick: (LibraryEntry) -> Unit,
    onCreate: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val height = LocalConfiguration.current.screenHeightDp.dp * SHEET_HEIGHT
    LedgerBottomSheet(onDismissRequest = onDismiss) {
        Column(modifier = Modifier.height(height).imePadding()) {
            LedgerSheetHeader(
                title = title,
                onClose = onDismiss,
                modifier = Modifier.padding(horizontal = Dimens.ScreenPadding).padding(top = Dimens.SheetTopPadding),
            )
            Spacer(Modifier.height(Dimens.HeaderGap))
            ExercisePicker(library, sessions, onPick, onCreate, withCardio = true, modifier = Modifier.weight(1f))
        }
    }
}

/**
 * Search and filters over the exercises: the recently used first, then the own ones, then the
 * catalogue. [withCardio] adds the activities on a second tab, [withRemoved] the own exercises
 * that were taken off the list.
 */
@Composable
fun ExercisePicker(
    library: TrainingLibrary,
    sessions: List<TrainingSession>,
    onPick: (LibraryEntry) -> Unit,
    onCreate: (String) -> Unit,
    modifier: Modifier = Modifier,
    withCardio: Boolean = false,
    withRemoved: Boolean = false,
) {
    var query by rememberSaveable { mutableStateOf("") }
    var equipment by rememberSaveable { mutableStateOf<String?>(null) }
    var muscle by rememberSaveable { mutableStateOf<String?>(null) }
    var tab by rememberSaveable { mutableIntStateOf(0) }
    val cardio = withCardio && tab == 1
    val filtered = query.isNotBlank() || (!cardio && (equipment != null || muscle != null))

    val pool =
        remember(library, cardio, equipment, muscle) {
            if (cardio) {
                library.activities
            } else {
                library.exercises.filter {
                    !it.archived && (equipment == null || it.info.equipment == equipment) && (muscle == null || muscle in it.muscles)
                }
            }
        }
    val results = remember(pool, query) { pool.matching(query) }
    val recent =
        remember(pool, sessions, filtered) {
            if (filtered) {
                emptyList()
            } else {
                sessions
                    .take(RECENT_SESSIONS)
                    .recentExerciseIds()
                    .mapNotNull { library[it] }
                    .filter { it in pool }
                    .take(RECENT_SHOWN)
            }
        }
    val own = if (filtered) emptyList() else results.filter { it.info.own }
    val others = if (filtered) results else results.filterNot { it.info.own }
    val removed = if (withRemoved && !filtered) library.exercises.filter { it.archived } else emptyList()

    val listState = rememberLazyListState()
    val filters = listOf(query, equipment, muscle, tab).joinToString()

    // Coming back from an exercise, the list is where it was left.
    var shownFor by rememberSaveable { mutableStateOf(filters) }
    LaunchedEffect(filters) {
        if (shownFor != filters) listState.scrollToItem(0)
        shownFor = filters
    }

    val recentTitle = stringResource(R.string.training_recent)
    val ownTitle = stringResource(R.string.training_own_exercises)
    val othersTitle = stringResource(if (cardio) R.string.training_activity else R.string.training_catalog)
    val removedTitle = stringResource(R.string.training_removed)
    val newTitle = stringResource(R.string.training_new_exercise)

    Column(modifier = modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(horizontal = Dimens.ScreenPadding),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (withCardio) {
                UnderlineTabs(
                    tabs = listOf(stringResource(R.string.training_tab_strength), stringResource(R.string.training_tab_cardio)),
                    selectedIndex = tab,
                    onSelect = { tab = it },
                )
            }
            LedgerSearchField(
                value = query,
                onValueChange = { query = it },
                placeholder = stringResource(R.string.training_search),
                leadingIcon = Icons.Default.Search,
                trailing =
                    if (query.isEmpty()) {
                        null
                    } else {
                        {
                            IconButton(onClick = { query = "" }) {
                                Icon(Icons.Default.Close, stringResource(R.string.daylog_search_clear), tint = Ledger.colors.secondary)
                            }
                        }
                    },
                modifier = Modifier.fillMaxWidth(),
            )
            if (!cardio) {
                Filters(library, equipment, muscle, onEquipment = { equipment = it }, onMuscle = { muscle = it })
            }
        }
        LazyColumn(
            state = listState,
            modifier = Modifier.weight(1f),
            contentPadding =
                PaddingValues(
                    start = Dimens.ScreenPadding,
                    top = Dimens.HeaderGap,
                    end = Dimens.ScreenPadding,
                    bottom = Dimens.ScreenPadding,
                ),
        ) {
            group("recent", recentTitle, recent, library, filtered, onPick)
            group("own", ownTitle, own, library, filtered, onPick)
            item(key = "others") { SectionHeader(othersTitle, others.size.toString()) }
            items(others, key = { "others-${it.info.id}" }) { ExerciseRow(it, library, filtered) { onPick(it) } }
            if (others.isEmpty()) {
                item(key = "none") { FormNote(stringResource(R.string.training_search_empty), Modifier.padding(vertical = 14.dp)) }
            }
            if (removed.isNotEmpty()) item(key = "removed-lead") { Spacer(Modifier.height(Dimens.CardGap)) }
            group("removed", removedTitle, removed, library, filtered, onPick)
            if (!cardio) {
                item(key = "new") {
                    SettingActionRow(
                        label = if (query.isBlank()) newTitle else "$newTitle: ${query.trim()}",
                        onClick = { onCreate(query.trim()) },
                        color = Ledger.colors.accent,
                        divider = false,
                    )
                }
            }
        }
    }
}

private fun LazyListScope.group(
    key: String,
    title: String,
    entries: List<LibraryEntry>,
    library: TrainingLibrary,
    filtered: Boolean,
    onPick: (LibraryEntry) -> Unit,
) {
    if (entries.isEmpty()) return
    item(key = key) { SectionHeader(title) }
    items(entries, key = { "$key-${it.info.id}" }) { ExerciseRow(it, library, filtered) { onPick(it) } }
    item(key = "$key-gap") { Spacer(Modifier.height(Dimens.CardGap)) }
}

@Composable
private fun Filters(
    library: TrainingLibrary,
    equipment: String?,
    muscle: String?,
    onEquipment: (String?) -> Unit,
    onMuscle: (String?) -> Unit,
) {
    val all = stringResource(R.string.training_filter_all)
    val equipmentTitle = stringResource(R.string.training_filter_equipment)
    val muscleTitle = stringResource(R.string.training_filter_muscle)
    val muscles =
        remember(library) {
            library.catalog.muscles
                .filter { it.parent == null }
                .map { it.name.text(library.language) to it.id }
                .sortedBy { it.first }
        }
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        LedgerCompactSelect(
            selectedLabel = equipment?.let { equipmentLabel(it) } ?: "$equipmentTitle: $all",
            options = listOf<Pair<String, String?>>(all to null) + EQUIPMENT.map { equipmentLabel(it) to it },
            onSelect = onEquipment,
            contentDescription = equipmentTitle,
            fill = true,
            modifier = Modifier.weight(1f),
        )
        LedgerCompactSelect(
            selectedLabel = muscle?.let(library::muscleName) ?: "$muscleTitle: $all",
            options = listOf<Pair<String, String?>>(all to null) + muscles,
            onSelect = onMuscle,
            contentDescription = muscleTitle,
            fill = true,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun ExerciseRow(
    entry: LibraryEntry,
    library: TrainingLibrary,
    filtered: Boolean,
    onClick: () -> Unit,
) {
    LedgerDetailRow(
        title = entry.info.name,
        titleSuffix = if (entry.info.own && filtered) stringResource(R.string.training_own) else null,
        subtitle =
            if (entry.info.mode == ItemMode.CARDIO) {
                null
            } else {
                val main = entry.muscles.filterValues { it == 1.0 }.keys
                listOf(equipmentLabel(entry.info.equipment), library.muscleNames(main))
                    .filter { it.isNotEmpty() }
                    .joinToString(" · ")
            },
        onClick = onClick,
    )
}
