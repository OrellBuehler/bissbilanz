package com.bissbilanz.android.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalSize
import androidx.glance.action.actionParametersOf
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.Text
import com.bissbilanz.android.MainActivity
import com.bissbilanz.android.R
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.formatAsInt
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import kotlinx.serialization.json.Json
import kotlin.time.Clock

internal data class QuickAddRow(
    val id: String,
    val name: String,
    val calories: Double,
    val logged: Boolean,
)

internal data class QuickAddData(
    val rows: List<QuickAddRow>,
    val askForMeal: Boolean,
)

/** The most rows the widget lists. */
internal const val QUICK_ADD_MAX_ROWS = 5

/**
 * Rows, not tiles: every row *is* the log button, which is what separates this from
 * [FavoritesWidget]'s grid. It lists the foods this device logs most often rather
 * than the favorites — the favorites widget already covers those — so the two
 * surfaces stay worth their home-screen space independently. The rows are the app's
 * Log food rows: name, calories in mono, and the accent "+" that adds one serving.
 */
class QuickAddWidget : GlanceAppWidget() {
    override val sizeMode =
        SizeMode.Responsive(
            setOf(
                DpSize(140.dp, 110.dp),
                DpSize(250.dp, 110.dp),
                DpSize(250.dp, 180.dp),
                DpSize(250.dp, 250.dp),
            ),
        )

    override suspend fun provideGlance(
        context: Context,
        id: GlanceId,
    ) {
        provideWidgetData(context, id, { loadQuickAdd() }) { data ->
            if (data == null) SignedOutWidgetContent() else QuickAddContent(data)
        }
    }

    companion object {
        suspend fun updateAllWidgets(context: Context) = refreshWidgets(context, QuickAddWidget())
    }
}

/** Null when signed out. */
private suspend fun loadQuickAdd(): QuickAddData? {
    if (!widgetsSignedIn()) return null
    val koin =
        org.koin.java.KoinJavaComponent
            .getKoin()
    val db = koin.get<UserDataDatabase>()
    val json = koin.get<Json>()

    val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
    val rows =
        RecentFoods
            .load(db, json, today, QUICK_ADD_MAX_ROWS)
            .map { food -> QuickAddRow(food.id, food.name, food.calories, LogFavoriteFoodAction.isRecentlyLogged(food.id)) }
    return QuickAddData(rows, tilesAlwaysAskForMeal(db, json))
}

/** How many rows a Quick add of a given height lists, and whether its eyebrow fits above them. */
internal data class QuickAddPlan(
    val header: Boolean,
    val rows: Int,
)

private const val QUICK_ADD_PADDING_DP = 20f
private const val QUICK_ADD_HEADER_DP = 21f
private const val QUICK_ADD_ROW_FIXED_DP = 7f
private const val QUICK_ADD_ROW_TEXT_DP = 35f

/** As many rows as fit (at least one, at most [QUICK_ADD_MAX_ROWS]); the eyebrow only takes space no row needs. */
internal fun planQuickAdd(
    heightDp: Float,
    fontScale: Float,
): QuickAddPlan {
    val available = heightDp - QUICK_ADD_PADDING_DP
    val row = QUICK_ADD_ROW_FIXED_DP + QUICK_ADD_ROW_TEXT_DP * fontScale
    val rows = (available / row).toInt().coerceIn(1, QUICK_ADD_MAX_ROWS)
    return QuickAddPlan(header = available - rows * row >= QUICK_ADD_HEADER_DP * fontScale, rows = rows)
}

@Composable
internal fun QuickAddContent(data: QuickAddData) {
    val context = localizedContext()
    if (data.rows.isEmpty()) {
        WidgetMessage(context.getString(R.string.quick_add_widget_empty), actionStartActivity<MainActivity>())
        return
    }
    val plan = planQuickAdd(LocalSize.current.height.value, context.resources.configuration.fontScale)

    WidgetSurface(
        onClick = null,
        modifier = GlanceModifier.padding(horizontal = WidgetDimens.PaddingH, vertical = 10.dp),
    ) {
        // One block per row: Glance keeps at most ten children per column.
        if (plan.header) {
            Column(modifier = GlanceModifier.fillMaxWidth()) {
                WidgetEyebrow(context, context.getString(R.string.quick_add_widget_title))
                Spacer(modifier = GlanceModifier.height(6.dp))
                WidgetHairline()
            }
        }
        val shown = data.rows.take(plan.rows)
        shown.forEachIndexed { index, row ->
            Column(modifier = GlanceModifier.fillMaxWidth()) {
                QuickAddRowItem(row, data.askForMeal, context)
                if (index < shown.size - 1) WidgetHairline()
            }
        }
    }
}

@Composable
private fun QuickAddRowItem(
    row: QuickAddRow,
    askForMeal: Boolean,
    context: Context,
) {
    Row(
        modifier =
            GlanceModifier
                .fillMaxWidth()
                .padding(vertical = 3.dp)
                .clickable(
                    if (askForMeal) {
                        actionStartActivity(openAppIntent(context, "food/${row.id}"))
                    } else {
                        actionRunCallback<LogFavoriteFoodAction>(
                            actionParametersOf(
                                FoodIdKey to row.id,
                                FoodNameKey to row.name,
                            ),
                        )
                    },
                ),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = GlanceModifier.defaultWeight()) {
            Text(text = row.name, style = WidgetType.body(), maxLines = 1)
            Text(
                text = context.getString(R.string.format_kcal, row.calories.formatAsInt()),
                style = WidgetType.rowValue().copy(fontSize = WidgetType.label().fontSize),
                maxLines = 1,
            )
        }
        Spacer(modifier = GlanceModifier.width(8.dp))
        Image(
            provider = ImageProvider(if (row.logged) R.drawable.ic_widget_check else R.drawable.ic_widget_add),
            contentDescription =
                if (row.logged) {
                    context.getString(R.string.quick_add_widget_logged)
                } else {
                    context.getString(R.string.quick_add_widget_log, row.name)
                },
            colorFilter = ColorFilter.tint(if (row.logged) WidgetColors.positive else WidgetColors.accent),
            modifier = GlanceModifier.size(WidgetDimens.Glyph),
        )
    }
}
