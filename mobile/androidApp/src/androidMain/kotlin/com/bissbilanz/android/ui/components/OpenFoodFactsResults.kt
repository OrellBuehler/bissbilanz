package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import kotlin.math.roundToInt

/**
 * Open Food Facts fallback rows appended below the user's own search results.
 * Hits are copy-on-use: tapping one creates the food in the user's database
 * before the caller gets a [com.bissbilanz.api.generated.model.Food]. When it
 * could not be asked and there is nothing to show, one line says so.
 */
fun LazyListScope.openFoodFactsSection(
    products: List<OpenFoodFactsProduct>,
    isLoading: Boolean,
    unavailable: Boolean,
    enabled: Boolean,
    onSelect: (OpenFoodFactsProduct) -> Unit,
) {
    if (!isLoading && !unavailable && products.isEmpty()) return
    item(key = "off-header") {
        SectionHeader(stringResource(R.string.food_search_off_section), modifier = Modifier.padding(top = 18.dp))
    }
    if (isLoading) {
        item(key = "off-loading") {
            val searching = stringResource(R.string.food_search_off_searching)
            LedgerLoadingRow(
                modifier =
                    Modifier.semantics {
                        contentDescription = searching
                        liveRegion = LiveRegionMode.Polite
                    },
            )
        }
        return
    }
    if (products.isEmpty()) {
        item(key = "off-unavailable") {
            FormNote(stringResource(R.string.food_search_off_unavailable), modifier = Modifier.padding(vertical = 12.dp))
        }
        return
    }
    items(products, key = { "off-${it.barcode}" }) { product ->
        OpenFoodFactsListItem(product = product, enabled = enabled, onClick = { onSelect(product) })
    }
}

/** An Open Food Facts hit as a picker row: name and brand, the macro line, mono calories. */
@Composable
fun OpenFoodFactsListItem(
    product: OpenFoodFactsProduct,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    LedgerPickRow(
        name = product.name,
        brand = product.brand,
        meta = macroLine(product.protein, product.carbs, product.fat),
        calories = product.calories.roundToInt().toString(),
        onClick = onClick,
        enabled = enabled,
        modifier = modifier,
    )
}
