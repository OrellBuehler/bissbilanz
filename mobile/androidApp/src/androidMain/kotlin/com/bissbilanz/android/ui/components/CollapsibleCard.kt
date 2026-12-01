package com.bissbilanz.android.ui.components

import android.content.Context
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger

/**
 * A collapsible Ledger section: [SectionHeader] (eyebrow [title], an optional [status] such as
 * "Optimal", a small chevron) over its content. Tapping the header folds the section; the
 * state is remembered per [sectionId]. The content sits on the screen padding line, no card.
 */
@Composable
fun CollapsibleCard(
    title: String,
    sectionId: String,
    modifier: Modifier = Modifier,
    status: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("insights", Context.MODE_PRIVATE) }
    val key = "insights.$sectionId.collapsed"
    var collapsed by remember { mutableStateOf(prefs.getBoolean(key, false)) }

    val rotation by animateFloatAsState(
        targetValue = if (collapsed) -90f else 0f,
        label = "chevron-$sectionId",
    )
    val toggleLabel = stringResource(if (collapsed) R.string.food_detail_expand else R.string.food_detail_collapse)

    Column(modifier = modifier.fillMaxWidth()) {
        SectionHeader(
            title = title,
            onClick = {
                collapsed = !collapsed
                prefs.edit().putBoolean(key, collapsed).apply()
            },
        ) {
            status?.invoke(this)
            Icon(
                imageVector = Icons.Default.ExpandMore,
                contentDescription = toggleLabel,
                modifier = Modifier.size(18.dp).rotate(rotation),
                tint = Ledger.colors.tertiary,
            )
        }
        AnimatedVisibility(
            visible = !collapsed,
            enter = expandVertically(),
            exit = shrinkVertically(),
        ) {
            Column(
                modifier = Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 4.dp),
                verticalArrangement = Arrangement.spacedBy(0.dp),
                content = content,
            )
        }
    }
}
