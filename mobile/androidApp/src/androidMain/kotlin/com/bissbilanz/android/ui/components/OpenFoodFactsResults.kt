package com.bissbilanz.android.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import kotlin.math.roundToInt

/**
 * Open Food Facts fallback rows appended below the user's own search results.
 * Hits are copy-on-use: tapping one creates the food in the user's database
 * before the caller gets a [com.bissbilanz.api.generated.model.Food].
 */
fun LazyListScope.openFoodFactsSection(
    products: List<OpenFoodFactsProduct>,
    isLoading: Boolean,
    enabled: Boolean,
    onSelect: (OpenFoodFactsProduct) -> Unit,
) {
    if (!isLoading && products.isEmpty()) return
    item(key = "off-header") {
        SectionHeader(stringResource(R.string.food_search_off_section), modifier = Modifier.padding(top = 18.dp))
    }
    if (isLoading) {
        item(key = "off-loading") {
            Box(modifier = Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
            }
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
    val p = stringResource(R.string.macro_chip_protein)
    val c = stringResource(R.string.macro_chip_carbs)
    val f = stringResource(R.string.macro_chip_fat)
    Column(modifier = modifier) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Dimens.PickerRowHeight)
                    .clickable(enabled = enabled, onClick = onClick),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Column(modifier = Modifier.weight(1f).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(product.name, style = Ledger.type.body, color = Ledger.colors.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                val brand = product.brand?.takeIf { it.isNotBlank() }
                Text(
                    listOfNotNull(
                        brand,
                        "$p ${product.protein.roundToInt()} · $c ${product.carbs.roundToInt()} · $f ${product.fat.roundToInt()}",
                    ).joinToString(" · "),
                    style = Ledger.type.meta,
                    color = Ledger.colors.secondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(product.calories.roundToInt().toString(), style = Ledger.type.rowValueLarge, color = Ledger.colors.ink, maxLines = 1)
        }
        HairlineRule()
    }
}
