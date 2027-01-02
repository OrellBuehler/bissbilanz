package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DragHandle
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.horizontalBleed
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.viewmodels.SettingsViewModel
import com.bissbilanz.android.util.DashboardSection
import com.bissbilanz.android.util.applyDashboardReorder
import com.bissbilanz.android.util.dashboardSectionOrder
import com.bissbilanz.android.util.isVisible
import com.bissbilanz.android.util.moved
import com.bissbilanz.android.util.showsRatingPrompt
import com.bissbilanz.android.util.visibilityUpdate
import com.bissbilanz.model.PreferencesUpdate
import org.koin.androidx.compose.koinViewModel
import sh.calvin.reorderable.ReorderableItem
import sh.calvin.reorderable.rememberReorderableLazyListState

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun DashboardLayoutScreen(navController: NavController) {
    val viewModel: SettingsViewModel = koinViewModel()
    val prefs by viewModel.prefs.collectAsStateWithLifecycle()
    val haptic = rememberHaptic()

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.dashboard_layout_title),
                onBack = { navController.popBackStack() },
            )
        },
    ) { padding ->
        val p = prefs
        if (p == null) {
            LoadingScreen()
        } else {
            val training = p.trainingEnabled == true
            var sections by remember(p.widgetOrder, training) { mutableStateOf(dashboardSectionOrder(p.widgetOrder, training)) }
            val lazyListState = rememberLazyListState()
            val reorderableState =
                rememberReorderableLazyListState(lazyListState) { from, to ->
                    sections = sections.moved(from.key, to.key)
                }

            LazyColumn(
                state = lazyListState,
                modifier = Modifier.fillMaxSize().padding(padding),
                contentPadding =
                    PaddingValues(
                        start = Dimens.ScreenPadding,
                        end = Dimens.ScreenPadding,
                        top = 8.dp,
                        bottom = Dimens.ScreenPadding,
                    ),
            ) {
                item(key = "header") {
                    SectionHeader(stringResource(R.string.dashboard_layout_widgets))
                }
                item(key = "rating-prompt") {
                    LayoutRow(
                        title = stringResource(R.string.rating_prompt_title),
                        description = stringResource(R.string.rating_prompt_setting_desc),
                    ) {
                        LayoutSwitch(
                            title = stringResource(R.string.rating_prompt_title),
                            checked = p.showsRatingPrompt,
                            onCheckedChange = { viewModel.updatePreference(PreferencesUpdate(showRatingPromptWidget = it)) },
                        )
                        Spacer(Modifier.width(Dimens.TouchTarget))
                    }
                    HairlineRule()
                }
                itemsIndexed(sections, key = { _, section -> section.key }) { index, section ->
                    ReorderableItem(reorderableState, key = section.key) { isDragging ->
                        // The lifted row is the one raised block, not a shadow.
                        Column(
                            modifier =
                                Modifier
                                    .horizontalBleed(Dimens.ExpandedRowBleed)
                                    .background(
                                        if (isDragging) Ledger.colors.raised else Ledger.colors.ground,
                                        RoundedCornerShape(Dimens.LargeRadius),
                                    ).padding(horizontal = Dimens.ExpandedRowBleed),
                        ) {
                            LayoutRow(section.title(), section.description()) {
                                if (section != DashboardSection.DAYLOG) {
                                    LayoutSwitch(
                                        title = section.title(),
                                        checked = section.isVisible(p),
                                        onCheckedChange = { value ->
                                            section.visibilityUpdate(value)?.let { viewModel.updatePreference(it) }
                                        },
                                    )
                                }
                                HeaderIconAction(
                                    icon = Icons.Default.DragHandle,
                                    contentDescription = stringResource(R.string.dashboard_layout_drag_handle),
                                    onClick = {},
                                    tint = Ledger.colors.tertiary,
                                    modifier =
                                        Modifier.draggableHandle(
                                            onDragStarted = {
                                                haptic(HapticFeedbackType.GestureThresholdActivate)
                                            },
                                            onDragStopped = {
                                                haptic(HapticFeedbackType.GestureEnd)
                                                viewModel.updatePreference(
                                                    PreferencesUpdate(
                                                        widgetOrder = applyDashboardReorder(p.widgetOrder, sections),
                                                    ),
                                                )
                                            },
                                        ),
                                )
                            }
                            if (isDragging) {
                                Spacer(Modifier.height(Dimens.Hairline))
                            } else if (index != sections.lastIndex) {
                                HairlineRule()
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LayoutRow(
    title: String,
    description: String,
    controls: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth().heightIn(min = Dimens.PickerRowHeight).padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Column(
            modifier = Modifier.weight(1f).padding(end = 8.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(title, style = Ledger.type.bodyDense, color = Ledger.colors.ink)
            Text(description, style = Ledger.type.label, color = Ledger.colors.secondary)
        }
        controls()
    }
}

@Composable
private fun LayoutSwitch(
    title: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    val haptic = rememberHaptic()
    Switch(
        checked = checked,
        onCheckedChange = {
            haptic(HapticFeedbackType.LongPress)
            onCheckedChange(it)
        },
        modifier = Modifier.semantics { contentDescription = title },
    )
}

@Composable
private fun DashboardSection.title(): String =
    stringResource(
        when (this) {
            DashboardSection.FASTING -> R.string.fasting_title
            DashboardSection.WATER -> R.string.day_water_title
            DashboardSection.ACTIVITY -> R.string.day_activity_title
            DashboardSection.TRAINING -> R.string.training_title
            DashboardSection.NOTES -> R.string.day_notes_title
            DashboardSection.CHART -> R.string.dashboard_calorie_trend_title
            DashboardSection.FAVORITES -> R.string.favorites_title
            DashboardSection.RECIPE_SUGGESTIONS -> R.string.recipe_suggestions_title
            DashboardSection.SUPPLEMENTS -> R.string.chart_supplements
            DashboardSection.WEIGHT -> R.string.weight_widget_title
            DashboardSection.MEAL_BREAKDOWN -> R.string.settings_widget_meal_breakdown
            DashboardSection.TOP_FOODS -> R.string.settings_widget_top_foods
            DashboardSection.SLEEP -> R.string.sleep_section_title
            DashboardSection.DAYLOG -> R.string.dashboard_layout_row_daylog
        },
    )

@Composable
private fun DashboardSection.description(): String =
    stringResource(
        when (this) {
            DashboardSection.FASTING -> R.string.settings_widget_fasting_desc
            DashboardSection.WATER -> R.string.settings_widget_water_desc
            DashboardSection.ACTIVITY -> R.string.settings_widget_activity_desc
            DashboardSection.TRAINING -> R.string.training_widget_desc
            DashboardSection.NOTES -> R.string.settings_widget_notes_desc
            DashboardSection.CHART -> R.string.dashboard_calorie_trend_desc
            DashboardSection.FAVORITES -> R.string.settings_widget_favorites_desc
            DashboardSection.RECIPE_SUGGESTIONS -> R.string.settings_widget_recipe_suggestions_desc
            DashboardSection.SUPPLEMENTS -> R.string.settings_widget_supplements_desc
            DashboardSection.WEIGHT -> R.string.settings_widget_weight_desc
            DashboardSection.MEAL_BREAKDOWN -> R.string.settings_widget_meal_breakdown_desc
            DashboardSection.TOP_FOODS -> R.string.settings_widget_top_foods_desc
            DashboardSection.SLEEP -> R.string.settings_widget_sleep_desc
            DashboardSection.DAYLOG -> R.string.dashboard_layout_row_daylog_desc
        },
    )
