package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.util.shareFile
import com.bissbilanz.android.ui.viewmodels.FoodPackageViewModel
import com.bissbilanz.android.ui.viewmodels.FoodPackageViewModel.ExportMode
import com.bissbilanz.android.util.formatLocalizedNumber

/**
 * Export foods and recipes as a shareable package, mirroring the web's
 * FoodPackageExportDialog. Call [FoodPackageViewModel.startExport] before
 * showing it.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun FoodPackageExportSheet(
    viewModel: FoodPackageViewModel,
    onDismiss: () -> Unit,
) {
    val state by viewModel.exportState.collectAsStateWithLifecycle()
    val exportedFile by viewModel.exportedFile.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var facetQuery by remember { mutableStateOf("") }

    LaunchedEffect(exportedFile) {
        exportedFile?.let { file ->
            shareFile(context, file, "application/zip", excludeOwnApp = true)
            viewModel.clearExportedFile()
            onDismiss()
        }
    }

    ModalBottomSheet(
        onDismissRequest = {
            viewModel.cancelExport()
            onDismiss()
        },
        sheetState = sheetState,
    ) {
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = Dimens.SheetHorizontalPadding)
                    .padding(bottom = Dimens.SheetBottomPadding),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(stringResource(R.string.food_package_export_title), style = MaterialTheme.typography.titleLarge)
            Text(
                stringResource(R.string.food_package_export_description),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            val modes =
                buildList {
                    add(ExportMode.ALL)
                    if (!state.recipesOnly) add(ExportMode.FILTER)
                    if (state.hasSelection) add(ExportMode.SELECTED)
                }
            if (modes.size > 1) {
                val modeOptions =
                    modes.map { mode ->
                        when (mode) {
                            ExportMode.ALL -> stringResource(R.string.food_package_mode_all)
                            ExportMode.FILTER -> stringResource(R.string.food_package_mode_filter)
                            ExportMode.SELECTED ->
                                stringResource(
                                    R.string.food_package_mode_selected,
                                    state.foodIds.size + state.recipeIds.size,
                                )
                        } to mode
                    }
                ChoiceDropdown(
                    selectedLabel = modeOptions.firstOrNull { it.second == state.mode }?.first ?: modeOptions.first().first,
                    options = modeOptions,
                    onSelect = { viewModel.setMode(it) },
                )
            }

            if (state.mode == ExportMode.FILTER) {
                Text(
                    stringResource(R.string.food_package_filter_hint),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OutlinedTextField(
                    value = facetQuery,
                    onValueChange = { facetQuery = it },
                    label = { Text(stringResource(R.string.food_package_filter_search)) },
                    leadingIcon = { Icon(Icons.Default.Search, stringResource(R.string.food_search_icon_desc)) },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                )
                FacetChips(
                    query = facetQuery,
                    title = stringResource(R.string.food_package_brands),
                    options = state.brandOptions.map { it.brand to it.count },
                    selected = state.brands,
                    onToggle = viewModel::toggleBrand,
                )
                FacetChips(
                    query = facetQuery,
                    title = stringResource(R.string.food_package_labels),
                    options = state.labelOptions.map { it.label to it.count },
                    selected = state.labels,
                    onToggle = viewModel::toggleLabel,
                )
            }

            if (!state.recipesOnly && !(state.mode == ExportMode.SELECTED && state.foodIds.isEmpty())) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (state.mode == ExportMode.ALL) {
                            stringResource(R.string.food_package_include_recipes)
                        } else {
                            stringResource(R.string.food_package_include_related_recipes)
                        },
                        modifier = Modifier.weight(1f),
                    )
                    Switch(checked = state.includeRecipes, onCheckedChange = viewModel::setIncludeRecipes)
                }
            }

            val summary = state.summary
            Column(modifier = Modifier.heightIn(min = 40.dp)) {
                when {
                    state.loadingSummary && summary == null ->
                        CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                    state.summaryFailed || state.notUploaded ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                stringResource(
                                    if (state.notUploaded) R.string.food_package_not_uploaded else R.string.food_package_summary_failed,
                                ),
                                color = MaterialTheme.colorScheme.error,
                                modifier = Modifier.weight(1f),
                            )
                            TextButton(onClick = viewModel::retrySummary) {
                                Text(stringResource(R.string.action_retry), maxLines = 1)
                            }
                        }
                    summary == null || summary.foods + summary.recipes == 0 ->
                        Text(
                            stringResource(R.string.food_package_nothing_selected),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    else -> {
                        Text(
                            stringResource(
                                R.string.food_package_summary,
                                summary.foods,
                                summary.recipes,
                                summary.images,
                                formatBytes(summary.estimatedBytes.toLong()),
                            ),
                            fontWeight = FontWeight.Medium,
                        )
                        if (summary.ingredientFoods > 0) {
                            Text(
                                stringResource(R.string.food_package_ingredients_added, summary.ingredientFoods),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        if (summary.overLimit) {
                            Text(
                                stringResource(R.string.food_package_too_large),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.error,
                            )
                        }
                    }
                }
            }

            Button(
                onClick = { viewModel.exportPackage(context.cacheDir) },
                enabled =
                    !state.exporting &&
                        summary != null &&
                        summary.foods + summary.recipes > 0 &&
                        !summary.overLimit,
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (state.exporting) {
                    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                } else {
                    Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                }
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.food_package_export_button))
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FacetChips(
    query: String,
    title: String,
    options: List<Pair<String, Int>>,
    selected: Set<String>,
    onToggle: (String) -> Unit,
) {
    Text(title, style = MaterialTheme.typography.titleSmall)
    if (options.isEmpty()) {
        Text(
            stringResource(R.string.food_package_filter_empty),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        return
    }
    val trimmed = query.trim()
    val visible = if (trimmed.isEmpty()) options else options.filter { it.first.contains(trimmed, ignoreCase = true) }
    if (visible.isEmpty()) {
        Text(
            stringResource(R.string.food_package_filter_no_match),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        return
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        visible.forEach { (value, count) ->
            val isSelected = value in selected
            FilterChip(
                selected = isSelected,
                onClick = { onToggle(value) },
                label = { Text("$value  $count", maxLines = 1) },
                leadingIcon =
                    if (isSelected) {
                        { Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(16.dp)) }
                    } else {
                        null
                    },
            )
        }
    }
}

internal fun formatBytes(
    bytes: Long,
    locale: java.util.Locale = java.util.Locale.getDefault(),
): String =
    if (bytes < 1024 * 1024) {
        "${maxOf(1, bytes / 1024)} KB"
    } else {
        "${formatLocalizedNumber(bytes / 1024.0 / 1024.0, 1, locale)} MB"
    }
