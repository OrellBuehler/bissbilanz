package com.bissbilanz.android.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.state.getAppWidgetState
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.state.PreferencesGlanceStateDefinition
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.AppLanguage
import com.bissbilanz.android.ui.components.BottomActionBar
import com.bissbilanz.android.ui.components.CheckboxRow
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.ScreenHeader
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.SystemBarsForTheme
import com.bissbilanz.android.ui.theme.isAppInDarkTheme
import kotlinx.coroutines.launch
import org.koin.compose.koinInject

class MacroWidgetConfigActivity : ComponentActivity() {
    private var appWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID

    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(AppLanguage.wrap(newBase))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        setResult(RESULT_CANCELED)

        appWidgetId =
            intent?.extras?.getInt(
                AppWidgetManager.EXTRA_APPWIDGET_ID,
                AppWidgetManager.INVALID_APPWIDGET_ID,
            ) ?: AppWidgetManager.INVALID_APPWIDGET_ID

        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }

        setContent {
            val darkTheme = isAppInDarkTheme()
            SystemBarsForTheme(darkTheme)
            BissbilanzTheme(darkTheme = darkTheme) {
                var showCalories by remember { mutableStateOf(true) }
                var showProtein by remember { mutableStateOf(true) }
                var showCarbs by remember { mutableStateOf(true) }
                var showFat by remember { mutableStateOf(true) }
                var showFiber by remember { mutableStateOf(true) }
                val scope = rememberCoroutineScope()
                val context = this@MacroWidgetConfigActivity
                val errorReporter: ErrorReporter = koinInject()

                LaunchedEffect(Unit) {
                    try {
                        val glanceId = GlanceAppWidgetManager(context).getGlanceIdBy(appWidgetId)
                        val prefs = getAppWidgetState(context, PreferencesGlanceStateDefinition, glanceId)
                        showCalories = prefs[MacroWidget.ShowCaloriesKey] ?: true
                        showProtein = prefs[MacroWidget.ShowProteinKey] ?: true
                        showCarbs = prefs[MacroWidget.ShowCarbsKey] ?: true
                        showFat = prefs[MacroWidget.ShowFatKey] ?: true
                        showFiber = prefs[MacroWidget.ShowFiberKey] ?: true
                    } catch (e: Exception) {
                        // New widget, use defaults — but a new widget has no
                        // state to read, so anything thrown here is a real failure.
                        errorReporter.captureException(e)
                    }
                }

                val enabled = showCalories || showProtein || showCarbs || showFat || showFiber
                Scaffold(
                    containerColor = Ledger.colors.ground,
                    bottomBar = {
                        BottomActionBar {
                            PrimaryButton(
                                text = stringResource(R.string.macro_widget_config_save),
                                onClick = {
                                    scope.launch {
                                        saveAndFinish(showCalories, showProtein, showCarbs, showFat, showFiber)
                                    }
                                },
                                enabled = enabled,
                                large = true,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    },
                ) { padding ->
                    Column(
                        modifier =
                            Modifier
                                .fillMaxSize()
                                .padding(padding)
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = Dimens.ScreenPadding, vertical = Dimens.SheetTopPadding),
                    ) {
                        ScreenHeader(
                            title = stringResource(R.string.macro_widget_config_title),
                            eyebrow = stringResource(R.string.macro_widget_title),
                        )
                        Spacer(modifier = Modifier.height(Dimens.HeaderGap))
                        SectionHeader(title = stringResource(R.string.macro_widget_config_subtitle))
                        MacroCheckbox(stringResource(R.string.macro_calories), showCalories) { showCalories = it }
                        MacroCheckbox(stringResource(R.string.macro_protein), showProtein) { showProtein = it }
                        MacroCheckbox(stringResource(R.string.macro_carbs), showCarbs) { showCarbs = it }
                        MacroCheckbox(stringResource(R.string.macro_fat), showFat) { showFat = it }
                        MacroCheckbox(stringResource(R.string.macro_fiber), showFiber) { showFiber = it }
                    }
                }
            }
        }
    }

    private suspend fun saveAndFinish(
        showCalories: Boolean,
        showProtein: Boolean,
        showCarbs: Boolean,
        showFat: Boolean,
        showFiber: Boolean,
    ) {
        val glanceId = GlanceAppWidgetManager(this).getGlanceIdBy(appWidgetId)

        updateAppWidgetState(this, PreferencesGlanceStateDefinition, glanceId) { prefs ->
            prefs.toMutablePreferences().apply {
                this[MacroWidget.ShowCaloriesKey] = showCalories
                this[MacroWidget.ShowProteinKey] = showProtein
                this[MacroWidget.ShowCarbsKey] = showCarbs
                this[MacroWidget.ShowFatKey] = showFat
                this[MacroWidget.ShowFiberKey] = showFiber
            }
        }

        MacroWidget().update(this, glanceId)

        val result = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
        setResult(RESULT_OK, result)
        finish()
    }
}

/** A checkbox row with the hairline below it, as rows sit in a Ledger section. */
@Composable
private fun MacroCheckbox(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    CheckboxRow(label = label, checked = checked, onCheckedChange = onCheckedChange)
    HairlineRule()
}
