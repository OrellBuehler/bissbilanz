package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.RDA_VALUES
import com.bissbilanz.analytics.REFERENCE_KEYS
import com.bissbilanz.analytics.customReferenceMax
import com.bissbilanz.analytics.customReferencesPayload
import com.bissbilanz.analytics.firstInvalidCustomReference
import com.bissbilanz.analytics.nutrientReferenceSet
import com.bissbilanz.analytics.referenceValueFor
import com.bissbilanz.analytics.referenceValues
import com.bissbilanz.analytics.storedCustomReferences
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.FormNote
import com.bissbilanz.android.ui.components.LedgerBottomSheet
import com.bissbilanz.android.ui.components.LedgerSheetContent
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.NumberFieldRow
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SettingNavRow
import com.bissbilanz.android.ui.components.appendWithMonoNumbers
import com.bissbilanz.android.ui.components.insights.nutrientDisplayName
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.android.util.toEditableString
import com.bissbilanz.model.Preferences
import com.bissbilanz.util.toLocalizedDoubleOrNull
import kotlinx.coroutines.launch
import com.bissbilanz.api.generated.model.PreferencesUpdate as GenPreferencesUpdate

@Composable
internal fun NutrientReferenceRows(
    prefs: Preferences?,
    onSelectSet: (GenPreferencesUpdate.NutrientReferenceSet) -> Unit,
    onSaveCustom: (Map<String, Double>?) -> Unit,
) {
    val options =
        listOf(
            stringResource(R.string.settings_reference_us) to GenPreferencesUpdate.NutrientReferenceSet.us,
            stringResource(R.string.settings_reference_ch) to GenPreferencesUpdate.NutrientReferenceSet.ch,
            stringResource(R.string.settings_reference_custom) to GenPreferencesUpdate.NutrientReferenceSet.custom,
        )
    val selected = GenPreferencesUpdate.NutrientReferenceSet.entries.first { it.value == nutrientReferenceSet(prefs?.nutrientReferenceSet) }
    var editing by rememberSaveable { mutableStateOf(false) }
    ChoiceRow(
        label = stringResource(R.string.settings_reference_values),
        supportingText = stringResource(R.string.settings_reference_values_desc),
        selectedLabel = options.first { it.second == selected }.first,
        options = options,
        onSelect = onSelectSet,
        selected = selected,
        divider = selected == GenPreferencesUpdate.NutrientReferenceSet.custom,
    )
    when (selected) {
        GenPreferencesUpdate.NutrientReferenceSet.ch -> {
            val note = stringResource(R.string.settings_reference_ch_note)
            Text(
                buildAnnotatedString { appendWithMonoNumbers(note) },
                modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp),
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
            )
        }

        GenPreferencesUpdate.NutrientReferenceSet.custom -> {
            val count = storedCustomReferences(prefs?.customNutrientReferences).values.count { it != null }
            SettingNavRow(
                label = stringResource(R.string.settings_custom_references),
                onClick = { editing = true },
                value = stringResource(R.string.settings_custom_references_count, count, REFERENCE_KEYS.size),
                supportingText = stringResource(R.string.settings_custom_references_desc),
                divider = false,
            )
        }

        GenPreferencesUpdate.NutrientReferenceSet.us -> {}
    }
    if (editing) {
        CustomReferencesSheet(
            saved = prefs?.customNutrientReferences,
            sex = prefs?.biologicalSex?.value,
            onSave = onSaveCustom,
            onDismiss = { editing = false },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CustomReferencesSheet(
    saved: Map<String, Double>?,
    sex: String?,
    onSave: (Map<String, Double>?) -> Unit,
    onDismiss: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    var texts by rememberSaveable(stateSaver = ReferenceTextsSaver) { mutableStateOf(referenceTexts(storedCustomReferences(saved))) }
    val close: () -> Unit = { scope.launch { sheetState.hide() }.invokeOnCompletion { onDismiss() } }
    LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        CustomReferencesEditor(
            texts = texts,
            onTextsChange = { texts = it },
            sex = sex,
            onSave = {
                onSave(it)
                close()
            },
            onClose = close,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CustomReferencesEditor(
    texts: Map<String, String>,
    onTextsChange: (Map<String, String>) -> Unit,
    sex: String?,
    onSave: (Map<String, Double>?) -> Unit,
    onClose: () -> Unit,
) {
    val values = REFERENCE_KEYS.associateWith { parseReference(texts[it].orEmpty()) }
    val invalidKey = firstInvalidCustomReference(values)
    val invalidMessage =
        invalidKey?.let { key ->
            val unit = RDA_VALUES.first { it.nutrientKey == key }.unit
            stringResource(
                R.string.settings_custom_references_invalid,
                nutrientDisplayName(key),
                formatLocalizedNumber(customReferenceMax(key) ?: 0.0, 1),
                unit,
            )
        }
    val payload = if (invalidKey == null) customReferencesPayload(values, sex) else null
    LedgerSheetContent(
        title = stringResource(R.string.settings_custom_references),
        onClose = onClose,
        eyebrow = stringResource(R.string.settings_reference_values),
        bottomBar = {
            if (invalidMessage != null) {
                Text(
                    buildAnnotatedString { appendWithMonoNumbers(invalidMessage) },
                    modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
                    style = Ledger.type.label,
                    color = Ledger.colors.destructive,
                )
            } else {
                Text(
                    stringResource(R.string.settings_custom_references_count, payload?.size ?: 0, REFERENCE_KEYS.size),
                    style = Ledger.type.meta,
                    color = Ledger.colors.secondary,
                    maxLines = 1,
                )
            }
            PrimaryButton(
                text = stringResource(R.string.action_save),
                onClick = { onSave(payload) },
                enabled = invalidKey == null,
                large = true,
                modifier = Modifier.weight(1f),
            )
        },
    ) {
        FormNote(stringResource(R.string.settings_custom_references_desc))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            LinkAction(
                stringResource(R.string.settings_custom_references_copy_us),
                { onTextsChange(referenceTexts(referenceValues("us", sex))) },
            )
            LinkAction(
                stringResource(R.string.settings_custom_references_copy_ch),
                { onTextsChange(referenceTexts(referenceValues("ch", sex))) },
            )
            LinkAction(stringResource(R.string.settings_custom_references_clear), { onTextsChange(emptyMap()) })
        }
        FormNote(stringResource(R.string.settings_custom_references_fixed), Modifier.padding(bottom = 8.dp))
        RDA_VALUES.forEachIndexed { index, entry ->
            val key = entry.nutrientKey
            val per1000 = entry.per1000Kcal
            NumberFieldRow(
                label = nutrientDisplayName(key),
                value = texts[key].orEmpty(),
                onValueChange = { onTextsChange(texts + (key to it)) },
                suffix = entry.unit,
                placeholder = if (per1000 == null) referenceValueFor(entry, sex).toEditableString() else null,
                description =
                    per1000?.let {
                        stringResource(R.string.settings_custom_references_per_energy, it.toEditableString(), entry.unit)
                    },
                isError = key == invalidKey,
                fieldModifier = if (key == invalidKey && invalidMessage != null) Modifier.semantics { error(invalidMessage) } else Modifier,
                divider = index != RDA_VALUES.lastIndex,
            )
        }
    }
}

private fun parseReference(text: String): Double? = if (text.isBlank()) null else text.toLocalizedDoubleOrNull() ?: Double.NaN

private fun referenceTexts(values: Map<String, Double?>): Map<String, String> =
    REFERENCE_KEYS.associateWith { key -> values[key]?.toEditableString().orEmpty() }

private val ReferenceTextsSaver: Saver<Map<String, String>, ArrayList<String>> =
    Saver(
        save = { texts -> ArrayList(REFERENCE_KEYS.map { texts[it].orEmpty() }) },
        restore = { saved -> REFERENCE_KEYS.zip(saved).toMap() },
    )
