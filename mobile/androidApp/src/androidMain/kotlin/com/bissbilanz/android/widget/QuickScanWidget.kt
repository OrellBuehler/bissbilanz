package com.bissbilanz.android.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.glance.GlanceId
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.provideContent
import androidx.glance.layout.Alignment
import com.bissbilanz.android.R

class QuickScanWidget : GlanceAppWidget() {
    override suspend fun provideGlance(
        context: Context,
        id: GlanceId,
    ) {
        provideContent {
            QuickScanContent()
        }
    }
}

/** The scan button of Log food on the ground: solid ink, radius 12, the plain barcode glyph. */
@Composable
internal fun QuickScanContent() {
    val context = localizedContext()
    WidgetSurface(
        onClick = actionStartActivity(openAppIntent(context, WidgetRoutes.SCANNER)),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        WidgetIconButton(
            icon = R.drawable.ic_barcode,
            contentDescription = context.getString(R.string.scan_widget_content_desc),
            size = 48.dp,
            primary = true,
            radius = 12.dp,
            glyph = 24.dp,
        )
    }
}
