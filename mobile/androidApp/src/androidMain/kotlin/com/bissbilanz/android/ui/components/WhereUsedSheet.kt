package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.repository.WhereUsed
import com.bissbilanz.repository.WhereUsedEntry
import com.bissbilanz.repository.WhereUsedRef
import kotlinx.datetime.LocalDate
import org.koin.compose.koinInject

private sealed interface WhereUsedState {
    data object Loading : WhereUsedState

    data object Failed : WhereUsedState

    data class Loaded(
        val usage: WhereUsed,
    ) : WhereUsedState
}

/**
 * The diary entries (and, for a food, the recipes and supplements) that use a food or
 * recipe, newest entry first, as ledgers. Backs the blocked-delete dialogs: tapping an entry
 * opens that day so the entry can be removed or changed, and a recipe opens the recipe.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WhereUsedSheet(
    title: String,
    name: String,
    load: suspend () -> WhereUsed,
    onDismiss: () -> Unit,
    onOpenEntry: (WhereUsedEntry) -> Unit,
    onOpenRecipe: ((WhereUsedRef) -> Unit)? = null,
    onOpenSupplement: ((WhereUsedRef) -> Unit)? = null,
) {
    val errorReporter: ErrorReporter = koinInject()
    var state by remember { mutableStateOf<WhereUsedState>(WhereUsedState.Loading) }

    LaunchedEffect(Unit) {
        state =
            try {
                WhereUsedState.Loaded(load())
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                WhereUsedState.Failed
            }
    }

    val maxHeight = LocalConfiguration.current.screenHeightDp.dp * 0.85f
    LedgerBottomSheet(onDismissRequest = onDismiss) {
        Column(modifier = Modifier.fillMaxWidth().heightIn(max = maxHeight).padding(top = Dimens.SheetTopPadding)) {
            LedgerSheetHeader(
                title = title,
                onClose = onDismiss,
                eyebrow = name.takeIf { it.isNotBlank() },
                modifier = Modifier.padding(horizontal = Dimens.ScreenPadding),
            )
            Spacer(Modifier.height(Dimens.HeaderGap))
            when (val current = state) {
                WhereUsedState.Loading -> LedgerLoadingRow()

                WhereUsedState.Failed ->
                    FormNote(
                        stringResource(R.string.where_used_failed),
                        isError = true,
                        modifier = Modifier.padding(horizontal = Dimens.ScreenPadding).padding(bottom = Dimens.ScreenPadding),
                    )

                is WhereUsedState.Loaded ->
                    WhereUsedList(current.usage, onOpenEntry, onOpenRecipe, onOpenSupplement)
            }
        }
    }
}

@Composable
private fun WhereUsedList(
    usage: WhereUsed,
    onOpenEntry: (WhereUsedEntry) -> Unit,
    onOpenRecipe: ((WhereUsedRef) -> Unit)?,
    onOpenSupplement: ((WhereUsedRef) -> Unit)?,
) {
    if (usage.totalEntries == 0 && usage.recipes.isEmpty() && usage.supplements.isEmpty()) {
        FormNote(
            stringResource(R.string.where_used_empty),
            modifier = Modifier.padding(horizontal = Dimens.ScreenPadding).padding(bottom = Dimens.ScreenPadding),
        )
        return
    }
    LazyColumn(
        contentPadding = PaddingValues(start = Dimens.ScreenPadding, end = Dimens.ScreenPadding, bottom = Dimens.ScreenPadding),
    ) {
        if (usage.recipes.isNotEmpty()) {
            item { SectionHeader(stringResource(R.string.where_used_recipes_heading, usage.recipes.size)) }
            itemsIndexed(usage.recipes, key = { _, recipe -> "recipe-${recipe.id}" }) { index, recipe ->
                LedgerRow(
                    label = recipe.name,
                    suffix = if (recipe.isLastIngredient) stringResource(R.string.where_used_last_ingredient) else null,
                    onClick = onOpenRecipe?.let { open -> { open(recipe) } },
                    minHeight = 44.dp,
                    divider = index != usage.recipes.lastIndex,
                    trailing = if (onOpenRecipe != null) ({ Chevron() }) else null,
                )
            }
            item { Spacer(Modifier.height(Dimens.CardGap)) }
        }
        if (usage.supplements.isNotEmpty()) {
            item { SectionHeader(stringResource(R.string.where_used_supplements_heading, usage.supplements.size)) }
            itemsIndexed(usage.supplements, key = { _, supplement -> "supplement-${supplement.id}" }) { index, supplement ->
                LedgerRow(
                    label = supplement.name,
                    onClick = onOpenSupplement?.let { open -> { open(supplement) } },
                    minHeight = 44.dp,
                    divider = index != usage.supplements.lastIndex,
                    trailing = if (onOpenSupplement != null) ({ Chevron() }) else null,
                )
            }
            item { Spacer(Modifier.height(Dimens.CardGap)) }
        }
        if (usage.totalEntries > 0) {
            item { SectionHeader(stringResource(R.string.where_used_entries_heading, usage.totalEntries)) }
            itemsIndexed(usage.entries, key = { _, entry -> "entry-${entry.id}" }) { index, entry ->
                LedgerRow(
                    label = dayLabel(LocalDate.parse(entry.date)),
                    suffix = mealTypeDisplayName(entry.mealType),
                    value = stringResource(R.string.where_used_servings, formatLocalizedNumber(entry.servings, 2)),
                    onClick = { onOpenEntry(entry) },
                    minHeight = 44.dp,
                    divider = index != usage.entries.lastIndex,
                )
            }
            if (usage.totalEntries > usage.entries.size) {
                item {
                    FormNote(
                        stringResource(R.string.where_used_showing_newest, usage.entries.size, usage.totalEntries),
                        modifier = Modifier.padding(vertical = 10.dp),
                    )
                }
            }
        }
    }
}

/** Opens a recipe or supplement elsewhere in the app, which is not obvious from inside a sheet. */
@Composable
private fun Chevron() {
    Icon(
        Icons.AutoMirrored.Filled.KeyboardArrowRight,
        contentDescription = null,
        tint = Ledger.colors.tertiary,
        modifier = Modifier.size(18.dp),
    )
}
