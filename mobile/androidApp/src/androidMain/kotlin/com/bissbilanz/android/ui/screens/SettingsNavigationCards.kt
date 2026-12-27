package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.DragHandle
import androidx.compose.material.icons.outlined.RemoveCircleOutline
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.appfunctions.AppFunctionsAccess
import com.bissbilanz.android.navigation.NavTabs
import com.bissbilanz.android.navigation.openDestination
import com.bissbilanz.android.navigation.tabScreen
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.SettingCaption
import com.bissbilanz.android.ui.components.SettingNavRow
import com.bissbilanz.android.ui.components.SettingSubheader
import com.bissbilanz.android.ui.components.SettingToggleRow
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.components.horizontalBleed
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.util.rememberPreference
import sh.calvin.reorderable.ReorderableColumn

/**
 * Every destination that can leave the bar has a row here, whatever the tab choice, grouped
 * the way the iOS settings group them: food and recipes, tracking, analysis, integrations.
 * Emits one section per group into the settings column.
 */
@Composable
internal fun SettingsDestinationSections(
    navController: NavController,
    barRoutes: List<String>,
    isLocalMode: Boolean,
    healthAvailable: Boolean,
    appFunctions: AppFunctionsAccess? = null,
    training: Boolean = false,
) {
    fun open(route: String) = navController.openDestination(route, barRoutes)

    fun push(route: String) = navController.navigate(route) { launchSingleTop = true }

    SettingsSection(stringResource(R.string.settings_section_food)) {
        SettingNavRow(stringResource(R.string.food_search_title), { open("foods") })
        SettingNavRow(stringResource(R.string.favorites_title), { open("favorites") })
        SettingNavRow(stringResource(R.string.recipe_list_title), { open("recipes") })
        SettingNavRow(stringResource(R.string.recipe_suggestions_title), { open("recipe-suggestions") })
        SettingNavRow(stringResource(R.string.meal_plan_title), { open("meal-plan") })
        SettingNavRow(stringResource(R.string.shopping_title), { open("shopping") }, divider = false)
    }

    SettingsSection(stringResource(R.string.settings_section_tracking)) {
        SettingNavRow(stringResource(R.string.weight_screen_title), { open("weight") })
        SettingNavRow(stringResource(R.string.sleep_section_title), { open("sleep") })
        SettingNavRow(stringResource(R.string.fasting_title), { open("fasting") })
        if (training) SettingNavRow(stringResource(R.string.training_title), { open(NavTabs.TRAINING) })
        SettingNavRow(stringResource(R.string.chart_supplements), { open("supplements") })
        SettingNavRow(stringResource(R.string.reminders_title), { push("reminders") }, divider = false)
    }

    SettingsSection(stringResource(R.string.settings_section_analysis)) {
        SettingNavRow(stringResource(R.string.settings_nav_insights), { open("insights") })
        SettingNavRow(stringResource(R.string.settings_nav_calendar), { open("calendar") }, divider = !isLocalMode)
        if (!isLocalMode) {
            SettingNavRow(stringResource(R.string.maintenance_title), { push("maintenance") }, divider = false)
        }
    }

    if (healthAvailable || !isLocalMode || appFunctions != null) {
        SettingsSection(stringResource(R.string.settings_section_integrations)) {
            if (healthAvailable) {
                SettingNavRow(
                    stringResource(R.string.health_connect_title),
                    { push("health") },
                    divider = !isLocalMode || appFunctions != null,
                )
            }
            // The queue, the chat and the assistant connection only exist server-side, so
            // they have no meaning in Local mode.
            if (!isLocalMode) {
                SettingNavRow(stringResource(R.string.connect_assistant_title), { push("connect-claude") })
                SettingNavRow(stringResource(R.string.ai_tasks_title), { open("ai-tasks") })
                SettingNavRow(stringResource(R.string.chat_title), { open("chat") })
                SettingNavRow(stringResource(R.string.enhance_foods_title), { push("enhance-foods") }, divider = appFunctions != null)
            }
            // Android 16+ only, and in both modes: the functions read and write the local diary.
            appFunctions?.let { AppFunctionsRow(it) }
        }
    }
}

@Composable
internal fun AppFunctionsRow(access: AppFunctionsAccess) {
    val enabled by rememberPreference(access.preferences.prefs) { access.preferences.enabled }
    SettingToggleRow(
        label = stringResource(R.string.app_functions_toggle),
        supportingText = stringResource(R.string.app_functions_toggle_desc),
        checked = enabled,
        onCheckedChange = access::setEnabled,
        divider = false,
    )
}

/**
 * The bottom bar editor: the chosen tabs (reorderable, removable), every other destination
 * that could be one, and the tab the app opens on. All of it is device-local.
 */
@Composable
internal fun NavigationTabsSection(
    tabs: List<String>,
    landing: String?,
    signedIn: Boolean,
    onTabsChange: (List<String>) -> Unit,
    onLandingChange: (String) -> Unit,
    training: Boolean = false,
) {
    val haptic = rememberHaptic()
    SettingsSection(
        title = stringResource(R.string.settings_nav_tabs),
        description = stringResource(R.string.settings_nav_tabs_desc),
    ) {
        SettingSubheader(stringResource(R.string.settings_nav_tabs_chosen))
        HairlineRule()
        val available = NavTabs.offered(NavTabs.CANDIDATES, training) - tabs.toSet()
        val moveUpLabel = stringResource(R.string.settings_nav_tabs_move_up)
        val moveDownLabel = stringResource(R.string.settings_nav_tabs_move_down)
        ReorderableColumn(
            list = tabs,
            onSettle = { from, to -> onTabsChange(NavTabs.move(tabs, from, to)) },
            onMove = { haptic(HapticFeedbackType.SegmentFrequentTick) },
        ) { index, id, isDragging ->
            key(id) {
                ReorderableItem {
                    val screen = tabScreen(id)
                    val label = stringResource(screen.titleRes)
                    val dragHandle =
                        Modifier.draggableHandle(
                            onDragStarted = { haptic(HapticFeedbackType.GestureThresholdActivate) },
                            onDragStopped = { haptic(HapticFeedbackType.GestureEnd) },
                        )
                    // The lifted row is the one raised block, not a shadow.
                    NavTabRow(
                        label = label,
                        hint = if (NavTabs.isAllowed(id, signedIn)) null else stringResource(R.string.settings_nav_tabs_after_sign_in),
                        lifted = isDragging,
                        divider = index != tabs.lastIndex || available.isNotEmpty(),
                        modifier =
                            Modifier.semantics {
                                customActions =
                                    listOfNotNull(
                                        CustomAccessibilityAction(moveUpLabel) {
                                            onTabsChange(NavTabs.move(tabs, index, index - 1))
                                            true
                                        }.takeIf { index > 0 },
                                        CustomAccessibilityAction(moveDownLabel) {
                                            onTabsChange(NavTabs.move(tabs, index, index + 1))
                                            true
                                        }.takeIf { index < tabs.lastIndex },
                                    )
                            },
                    ) {
                        HeaderIconAction(
                            icon = Icons.Outlined.RemoveCircleOutline,
                            contentDescription = stringResource(R.string.settings_nav_tabs_remove, label),
                            onClick = {
                                haptic(HapticFeedbackType.LongPress)
                                onTabsChange(NavTabs.remove(tabs, id, signedIn))
                            },
                            enabled = NavTabs.canRemove(tabs, id, signedIn),
                            tint = Ledger.colors.secondary,
                        )
                        // Touch only: TalkBack reorders through the row's Move up/down actions.
                        Box(
                            modifier = dragHandle.minimumInteractiveComponentSize(),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Default.DragHandle, contentDescription = null, tint = Ledger.colors.tertiary)
                        }
                    }
                }
            }
        }

        if (available.isNotEmpty()) {
            SettingSubheader(stringResource(R.string.settings_nav_tabs_available))
            if (tabs.size >= NavTabs.MAX) {
                SettingCaption(
                    stringResource(R.string.settings_nav_tabs_full, NavTabs.MAX),
                    Modifier.padding(bottom = 6.dp),
                )
            }
            HairlineRule()
            available.forEachIndexed { index, id ->
                val screen = tabScreen(id)
                val label = stringResource(screen.titleRes)
                val canAdd = NavTabs.canAdd(tabs, id, signedIn)
                NavTabRow(
                    label = label,
                    hint = if (NavTabs.isAllowed(id, signedIn)) null else stringResource(R.string.settings_nav_tabs_requires_sign_in),
                    divider = index != available.lastIndex,
                ) {
                    HeaderIconAction(
                        icon = Icons.Default.Add,
                        contentDescription = stringResource(R.string.settings_nav_tabs_add, label),
                        onClick = {
                            haptic(HapticFeedbackType.LongPress)
                            onTabsChange(NavTabs.add(tabs, id, signedIn))
                        },
                        enabled = canAdd,
                        tint = Ledger.colors.accent,
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))
        val visible = NavTabs.visible(tabs, signedIn)
        val landingOptions =
            listOf(stringResource(R.string.nav_home) to NavTabs.HOME) +
                visible.map { stringResource(tabScreen(it).titleRes) to it }
        val selectedLanding = NavTabs.landingTab(landing, visible)
        ChoiceRow(
            label = stringResource(R.string.settings_landing_tab),
            selectedLabel = landingOptions.first { it.second == selectedLanding }.first,
            options = landingOptions,
            onSelect = onLandingChange,
            divider = false,
        )
    }
}

/**
 * One destination in the tab editor: its name (dimmed, with [hint], when it needs an account)
 * and the row's [actions], a hairline below. [lifted] draws it as the raised block while it is
 * being dragged.
 */
@Composable
private fun NavTabRow(
    label: String,
    hint: String?,
    modifier: Modifier = Modifier,
    lifted: Boolean = false,
    divider: Boolean = true,
    actions: @Composable RowScope.() -> Unit,
) {
    val dimmed = hint != null
    Column(
        modifier =
            modifier
                .horizontalBleed(Dimens.ExpandedRowBleed)
                .background(if (lifted) Ledger.colors.raised else Color.Transparent, RoundedCornerShape(Dimens.LargeRadius))
                .padding(horizontal = Dimens.ExpandedRowBleed),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            // Wrapped and hyphenated: next to two 44dp buttons a German label such as
            // "Nahrungsergänzungsmittel" does not fit one line on a ~411dp phone.
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    label,
                    style = Ledger.type.bodyDense.copy(hyphens = Hyphens.Auto),
                    color = if (dimmed) Ledger.colors.secondary else Ledger.colors.ink,
                )
                hint?.let {
                    Text(it, style = Ledger.type.label.copy(hyphens = Hyphens.Auto), color = Ledger.colors.secondary)
                }
            }
            actions()
        }
        if (lifted) {
            Spacer(Modifier.height(Dimens.Hairline))
        } else if (divider) {
            HairlineRule()
        }
    }
}
