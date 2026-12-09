package com.bissbilanz.android.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.api.generated.model.SwissFoodProduct
import com.bissbilanz.util.formatAsInt

/**
 * The Swiss Food Composition Database group of a food search, between the user's own foods and
 * Open Food Facts: its header, a loading row while it is asked, the hits per 100 g drawn by
 * [row], and the attribution the licence asks for. Nothing at all when it has no hits.
 */
fun LazyListScope.swissFoodsSection(
    products: List<SwissFoodProduct>,
    isLoading: Boolean,
    row: @Composable LazyItemScope.(SwissFoodProduct) -> Unit,
) {
    if (!isLoading && products.isEmpty()) return
    item(key = "swiss-header") {
        SectionHeader(stringResource(R.string.food_search_swiss_section), modifier = Modifier.padding(top = 18.dp))
    }
    if (isLoading) {
        item(key = "swiss-loading") {
            val searching = stringResource(R.string.food_search_swiss_searching)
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
    items(products, key = { "swiss-${it.id}" }) { product -> row(product) }
    item(key = "swiss-source") {
        val first = products.first()
        SwissFoodAttribution(stringResource(R.string.food_search_swiss_source, first.sourceName), first.sourceUrl)
    }
}

/**
 * A Swiss hit as a picker row: name over the macro line per 100 g, mono calories. While [busy]
 * (the hit is being added) a spinner takes the place of the "+".
 */
@Composable
fun SwissFoodListItem(
    product: SwissFoodProduct,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    busy: Boolean = false,
    onAdd: (() -> Unit)? = null,
    addDescription: String? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    val adding = stringResource(R.string.food_search_swiss_adding, product.name)
    LedgerPickRow(
        name = product.name,
        meta = macroLine(product.protein, product.carbs, product.fat),
        calories = product.calories.formatAsInt(),
        onClick = onClick,
        enabled = enabled,
        onAdd = onAdd,
        addDescription = addDescription,
        trailing =
            if (busy) {
                {
                    Box(
                        modifier = Modifier.size(Dimens.TouchTarget).semantics { contentDescription = adding },
                        contentAlignment = Alignment.Center,
                    ) {
                        InlineSpinner(color = Ledger.colors.accent, size = 22.dp)
                    }
                }
            } else {
                trailing
            },
        modifier = modifier,
    )
}

/**
 * "Values per 100 g from the Swiss Food Composition Database, FSVO: naehrwertdaten.ch" with the
 * address in accent: the whole line opens [url], a touch target of its own.
 */
@Composable
fun SwissFoodAttribution(
    text: String,
    url: String,
    modifier: Modifier = Modifier,
) {
    val uriHandler = LocalUriHandler.current
    val host = url.substringAfter("://").trimEnd('/')
    Text(
        buildAnnotatedString {
            appendWithMonoNumbers(text)
            append(" ")
            withStyle(SpanStyle(color = Ledger.colors.accent, fontWeight = FontWeight.Medium)) { append(host) }
        },
        style = Ledger.type.label,
        color = Ledger.colors.secondary,
        modifier =
            modifier
                .fillMaxWidth()
                .heightIn(min = Dimens.TouchTarget)
                .clickable(
                    role = Role.Button,
                    onClickLabel = stringResource(R.string.food_search_swiss_open_source, host),
                ) { uriHandler.openUri(url) }
                .padding(vertical = 12.dp),
    )
}
