package com.bissbilanz.android.widget

import android.content.Context
import android.graphics.Color
import android.os.Bundle
import android.util.Log
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.ExperimentalGlanceRemoteViewsApi
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceRemoteViews
import androidx.glance.appwidget.compose
import androidx.lifecycle.lifecycleScope
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.AppLanguage
import com.bissbilanz.model.MacroTotals
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import kotlin.time.Clock

/**
 * Debug-only: draws the home-screen widgets the way a launcher would, from the RemoteViews
 * Glance produces at given sizes, on a wallpaper-grey backdrop, for the design review shots
 * (`scripts/android/store-screenshots.sh`). Real widgets read the app's data (the demo
 * diary once a store-screenshot launch has seeded it); page b also feeds fixed data
 * for states the demo day does not have, and "previews" inflates the picker previews.
 *
 * `adb shell am start -n com.bissbilanz.android/.widget.WidgetGalleryActivity --es page a|b|previews`
 */
class WidgetGalleryActivity : ComponentActivity() {
    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(AppLanguage.wrap(newBase))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val page = intent.getStringExtra(EXTRA_PAGE) ?: PAGE_DATA
        val column =
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                val pad = px(16)
                setPadding(pad, px(36), pad, pad)
            }
        setContentView(ScrollView(this).apply { setBackgroundColor(BACKDROP) }.also { it.addView(column) })
        lifecycleScope.launch {
            try {
                when (page) {
                    PAGE_STATES -> states(column)
                    PAGE_PREVIEWS -> previews(column)
                    else -> data(column)
                }
                Log.i(TAG, "ready widgets-$page")
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                Log.e(TAG, "failed widgets-$page", e)
            }
        }
    }

    private suspend fun data(column: LinearLayout) {
        column.add("Day overview 4x4", widget(DayOverviewWidget(), 330, 390))
        column.add("Macros 4x1 / 4x2", widget(MacroWidget(), 330, 92), widget(MacroWidget(), 330, 170))
    }

    private suspend fun states(column: LinearLayout) {
        val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
        val over = DayOverviewData(today, mealBreakdown(emptyList()), MacroTotals(2412.0, 162.0, 251.0, 88.0, 24.0), null)
        column.add(
            "Quick add 2x2 / Weight / Scan",
            widget(QuickAddWidget(), 160, 170),
            widget(QuickWeightWidget(), 80, 80),
            widget(QuickScanWidget(), 80, 80),
        )
        column.add("Quick add 4x2 / Weight 2x1", widget(QuickAddWidget(), 200, 120), widget(QuickWeightWidget(), 150, 80))
        column.add("Favorites 5x2", widget(FavoritesWidget(), 340, 130))
        column.add(
            "Day overview min, over goal",
            content(250, 150) {
                DayOverviewContent(over)
            },
            content(80, 80) { QuickWeightContent(null, null) },
        )
        column.add(
            "Logged, signed out",
            content(200, 120) {
                QuickAddContent(
                    QuickAddData(listOf(QuickAddRow("a", "Greek yogurt", 146.0, true), QuickAddRow("b", "Banana", 107.0, false)), false),
                )
            },
            content(150, 80) { SignedOutWidgetContent() },
        )
    }

    private fun previews(column: LinearLayout) {
        column.add("Day overview", preview(R.layout.day_overview_widget_preview, 300, 400))
        column.add("Macros", preview(R.layout.macro_widget_preview, 330, 92))
        column.add(
            "Quick add / Scan",
            preview(R.layout.quick_add_widget_preview, 170, 170),
            preview(R.layout.quick_scan_widget_preview, 80, 80),
        )
        column.add("Favorites", preview(R.layout.favorites_widget_preview, 330, 130))
        column.add(
            "Weight / loading",
            preview(R.layout.quick_weight_widget_preview, 150, 80),
            preview(R.layout.quick_weight_widget_loading, 150, 80),
            preview(R.layout.widget_loading, 80, 80),
        )
    }

    private suspend fun widget(
        widget: GlanceAppWidget,
        widthDp: Int,
        heightDp: Int,
    ): View {
        val views = widget.compose(this, size = DpSize(widthDp.dp, heightDp.dp))
        return frame(widthDp, heightDp) { parent -> views.apply(this, parent) }
    }

    @OptIn(ExperimentalGlanceRemoteViewsApi::class)
    private suspend fun content(
        widthDp: Int,
        heightDp: Int,
        body: @Composable () -> Unit,
    ): View {
        val views = GlanceRemoteViews().compose(this, DpSize(widthDp.dp, heightDp.dp), content = body).remoteViews
        return frame(widthDp, heightDp) { parent -> views.apply(this, parent) }
    }

    private fun preview(
        layout: Int,
        widthDp: Int,
        heightDp: Int,
    ): View = frame(widthDp, heightDp) { parent -> LayoutInflater.from(this).inflate(layout, parent, false) }

    /** A widget-sized frame clipped to the launcher's corner radius, like a placed widget. */
    private fun frame(
        widthDp: Int,
        heightDp: Int,
        inflate: (ViewGroup) -> View,
    ): View =
        FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(px(widthDp), px(heightDp)).apply { marginEnd = px(12) }
            clipToOutline = true
            outlineProvider =
                object : android.view.ViewOutlineProvider() {
                    override fun getOutline(
                        view: View,
                        outline: android.graphics.Outline,
                    ) {
                        outline.setRoundRect(0, 0, view.width, view.height, resources.getDimension(R.dimen.widget_corner_radius))
                    }
                }
            addView(inflate(this), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        }

    private fun LinearLayout.add(
        caption: String,
        vararg views: View,
    ) {
        addView(
            TextView(this@WidgetGalleryActivity).apply {
                text = caption
                setTextColor(Color.WHITE)
                textSize = 12f
                setPadding(0, px(14), 0, px(6))
            },
        )
        addView(
            LinearLayout(this@WidgetGalleryActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                views.forEach { addView(it) }
            },
        )
    }

    private fun px(dp: Int): Int = (dp * resources.displayMetrics.density).toInt()

    companion object {
        const val EXTRA_PAGE = "page"
        private const val PAGE_DATA = "a"
        private const val PAGE_STATES = "b"
        private const val PAGE_PREVIEWS = "previews"
        private const val TAG = "StoreScreenshots"

        /** A mid-grey wallpaper: the white and the near-black widget grounds both stand off it. */
        private val BACKDROP = Color.rgb(0x6B, 0x72, 0x80)
    }
}
