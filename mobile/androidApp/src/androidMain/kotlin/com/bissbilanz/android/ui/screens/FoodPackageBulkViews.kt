package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.bulk.BulkImportStatus
import com.bissbilanz.android.bulk.formatCount
import com.bissbilanz.android.ui.components.FullScreenState
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.InlineSpinner
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LedgerProgressBar
import com.bissbilanz.android.ui.components.NoticeTone
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.FoodPackageViewModel
import com.bissbilanz.foodpackage.BulkImportSummary

/** A package too big for the per-item review: what is in it, and one button to bring it all in. */
@Composable
internal fun BulkReadyView(
    viewModel: FoodPackageViewModel,
    state: FoodPackageViewModel.ImportState,
    isLocalMode: Boolean,
    onPickAnother: () -> Unit,
) {
    val info = state.bulk ?: return
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .padding(horizontal = Dimens.ScreenPadding)
                .padding(top = 8.dp, bottom = Dimens.ScreenPadding),
    ) {
        Column(
            modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            SectionHeader(stringResource(R.string.bulk_import_ready_title))
            Spacer(Modifier.padding(top = 6.dp))
            state.fileName?.let {
                Text(
                    it,
                    style = Ledger.type.meta,
                    color = Ledger.colors.secondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                stringResource(R.string.bulk_import_ready_foods, formatCount(info.foodCount)),
                style = Ledger.type.bodyStrong,
                color = Ledger.colors.ink,
            )
            if (info.recipeCount > 0) {
                SmallText(stringResource(R.string.bulk_import_ready_recipes, formatCount(info.recipeCount)))
            }
            SmallText(stringResource(R.string.bulk_import_ready_hint))
            if (!isLocalMode) SmallText(stringResource(R.string.bulk_import_ready_upload_hint))
            Spacer(Modifier.padding(top = 6.dp))
            HairlineRule()
        }
        Column(
            modifier = Modifier.fillMaxWidth().padding(top = Dimens.CardGap),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            PrimaryButton(
                onClick = { viewModel.startBulkImport() },
                enabled = !state.importing,
                large = true,
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (state.importing) {
                    InlineSpinner()
                } else {
                    Text(stringResource(R.string.bulk_import_button, formatCount(info.foodCount)), maxLines = 1)
                }
            }
            SecondaryButton(
                text = stringResource(R.string.food_package_choose_file),
                onClick = onPickAnother,
                enabled = !state.importing,
                large = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
internal fun BulkRunningView(
    status: BulkImportStatus.Running,
    onCancel: () -> Unit,
) {
    FullScreenState(
        title = stringResource(R.string.bulk_import_running_title),
        body = stringResource(R.string.bulk_import_running_hint),
        modifier = Modifier.fillMaxSize(),
        extra = {
            if (status.total > 0) {
                LedgerProgressBar(progress = status.processed.toFloat() / status.total, modifier = Modifier.fillMaxWidth())
                Row(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        stringResource(R.string.bulk_import_progress, formatCount(status.processed), formatCount(status.total)),
                        style = Ledger.type.meta,
                        color = Ledger.colors.secondary,
                    )
                }
            } else {
                LedgerProgressBar(progress = null, modifier = Modifier.fillMaxWidth())
            }
        },
        actions = {
            SecondaryButton(
                text = stringResource(R.string.bulk_import_cancel),
                onClick = onCancel,
                large = true,
                modifier = Modifier.fillMaxWidth(),
            )
        },
    )
}

@Composable
internal fun BulkFinishedView(
    summary: BulkImportSummary,
    onDone: () -> Unit,
) {
    PackageOutcome(title = stringResource(R.string.bulk_import_result_title), onDone = onDone) {
        Text(
            stringResource(
                R.string.bulk_import_result_foods,
                formatCount(summary.created),
                formatCount(summary.skippedExisting),
                formatCount(summary.invalid),
            ),
            style = Ledger.type.bodyDense,
            color = Ledger.colors.ink,
        )
        SmallText(stringResource(R.string.bulk_import_result_images, formatCount(summary.images)))
        if (summary.imagesMissing > 0) {
            SmallText(stringResource(R.string.bulk_import_result_images_missing, formatCount(summary.imagesMissing)))
        }
        if (summary.recipesSkipped > 0) SmallText(stringResource(R.string.bulk_import_result_recipes, formatCount(summary.recipesSkipped)))
        if (summary.queuedForUpload > 0) SmallText(stringResource(R.string.bulk_import_result_upload, formatCount(summary.queuedForUpload)))
    }
}

@Composable
internal fun BulkFailedView(
    messageRes: Int,
    onDone: () -> Unit,
) {
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .padding(horizontal = Dimens.ScreenPadding)
                .padding(top = 8.dp, bottom = Dimens.ScreenPadding),
    ) {
        LedgerNotice(
            text = stringResource(messageRes),
            icon = Icons.Outlined.ErrorOutline,
            tone = NoticeTone.Problem,
        )
        Spacer(Modifier.weight(1f))
        PrimaryButton(
            text = stringResource(R.string.food_package_done),
            onClick = onDone,
            large = true,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
