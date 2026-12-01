package com.bissbilanz.android.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalSize
import androidx.glance.action.actionStartActivity
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.SizeMode
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.model.WeightEntry
import com.bissbilanz.repository.WeightRepository
import kotlinx.coroutines.flow.first
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import kotlin.time.Clock

class QuickWeightWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(QUICK_WEIGHT_COMPACT_SIZE, QUICK_WEIGHT_WIDE_SIZE))

    override suspend fun provideGlance(
        context: Context,
        id: GlanceId,
    ) {
        provideWidgetData(context, id, { loadWeights() }) { data ->
            if (data == null) SignedOutWidgetContent() else QuickWeightContent(data.today, data.latest)
        }
    }

    companion object {
        suspend fun updateAllWidgets(context: Context) = refreshWidgets(context, QuickWeightWidget())
    }
}

private data class WeightData(
    val today: WeightEntry?,
    val latest: WeightEntry?,
)

/** Null when signed out. */
private suspend fun loadWeights(): WeightData? {
    if (!widgetsSignedIn()) return null
    val koin =
        org.koin.java.KoinJavaComponent
            .getKoin()
    val today = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()
    val entries =
        try {
            koin.get<WeightRepository>().entries().first()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            koin.get<ErrorReporter>().captureException(e)
            emptyList()
        }
    return WeightData(entries.find { it.entryDate == today }, entries.maxByOrNull { it.entryDate })
}

internal val QUICK_WEIGHT_COMPACT_SIZE = DpSize(57.dp, 57.dp)
internal val QUICK_WEIGHT_WIDE_SIZE = DpSize(120.dp, 57.dp)

@Composable
internal fun QuickWeightContent(
    todayEntry: WeightEntry?,
    latestEntry: WeightEntry?,
) {
    val context = localizedContext()
    val shown = todayEntry ?: latestEntry
    // In the widget's own language: "72,5" in German, not "72.5".
    val value = shown?.let { formatLocalizedNumber(it.weightKg, 1, context.resources.configuration.locales[0], minDecimals = 1) }

    if (LocalSize.current.width < QUICK_WEIGHT_WIDE_SIZE.width) {
        QuickWeightCompact(context, value)
    } else {
        QuickWeightWide(context, value, loggedToday = todayEntry != null)
    }
}

/** One cell: the latest weight in mono over "kg", or the accent "+" when there is none. */
@Composable
private fun QuickWeightCompact(
    context: Context,
    value: String?,
) {
    WidgetSurface(
        onClick = actionStartActivity<QuickWeightActivity>(),
        modifier = GlanceModifier.padding(4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (value == null) {
            Image(
                provider = ImageProvider(R.drawable.ic_widget_add),
                contentDescription = context.getString(R.string.weight_widget_tap_to_log),
                colorFilter = ColorFilter.tint(WidgetColors.accent),
                modifier = GlanceModifier.size(24.dp),
            )
        } else {
            Text(
                text = value,
                style = WidgetType.value(17.sp).copy(textAlign = TextAlign.Center),
                maxLines = 1,
            )
            Text(
                text = context.getString(R.string.widget_unit_kg),
                style = WidgetType.label(align = TextAlign.Center).copy(fontSize = 11.sp),
                maxLines = 1,
            )
        }
    }
}

/**
 * Two cells: the eyebrow ("Today" once today's weight is in, "Weight" before), the weight in
 * mono with its unit, and the outlined "+" that logs today's.
 */
@Composable
private fun QuickWeightWide(
    context: Context,
    value: String?,
    loggedToday: Boolean,
) {
    WidgetSurface(
        onClick = actionStartActivity<QuickWeightActivity>(),
        modifier = GlanceModifier.padding(horizontal = 14.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = GlanceModifier.defaultWeight()) {
                WidgetEyebrow(context, context.getString(if (loggedToday) R.string.weight_widget_today else R.string.weight_widget_title))
                Spacer(modifier = GlanceModifier.height(2.dp))
                if (value == null) {
                    // Two lines: "Tippen zum Erfassen" does not fit one beside the button.
                    Text(
                        text = context.getString(R.string.weight_widget_tap_to_log),
                        style = WidgetType.body(WidgetColors.secondary).copy(fontSize = 13.sp),
                        maxLines = 2,
                    )
                } else {
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text(text = value, style = WidgetType.value(22.sp), maxLines = 1)
                        Spacer(modifier = GlanceModifier.width(4.dp))
                        Text(
                            text = context.getString(R.string.widget_unit_kg),
                            style = WidgetType.label(),
                            maxLines = 1,
                            modifier = GlanceModifier.padding(bottom = baselineLift(context, 22f, 12f)),
                        )
                    }
                }
            }
            Spacer(modifier = GlanceModifier.width(8.dp))
            WidgetIconButton(
                icon = R.drawable.ic_widget_add,
                contentDescription = context.getString(R.string.weight_log_title),
                size = WidgetDimens.SmallButton,
                primary = false,
            )
        }
    }
}
