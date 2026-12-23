package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.*
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BottomActionBar
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.InlineSpinner
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.NoticeTone
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SegmentedRange
import com.bissbilanz.android.ui.components.SettingSliderRow
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.components.insights.LikelyRangeNote
import com.bissbilanz.android.ui.theme.*
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.util.formatIsoDate
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.model.MaintenanceResponse
import com.bissbilanz.repository.AnalyticsRepository
import com.bissbilanz.util.formatAsInt
import kotlinx.coroutines.launch
import kotlinx.datetime.*
import org.koin.compose.koinInject
import kotlin.math.roundToInt
import kotlin.time.Clock

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MaintenanceScreen(navController: NavController) {
    val analyticsRepo: AnalyticsRepository = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    var isLoading by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<MaintenanceResponse?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
    val rangeOptions = listOf(14, 28, 56, 84)
    var selectedRange by remember { mutableIntStateOf(28) }
    var muscleRatio by remember { mutableFloatStateOf(0.3f) }
    val errorMessage = stringResource(R.string.maintenance_error)

    fun calculate() {
        isLoading = true
        error = null
        scope.launch {
            try {
                val endDate = today.toString()
                val startDate = today.minus(selectedRange, DateTimeUnit.DAY).toString()
                val response = analyticsRepo.getMaintenance(startDate, endDate, muscleRatio.toDouble())
                if (response == null) {
                    error = errorMessage
                }
                result = response
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                error = errorMessage
                result = null
            }
            isLoading = false
        }
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.maintenance_title),
                onBack = { navController.popBackStack() },
            )
        },
        bottomBar = {
            BottomActionBar {
                PrimaryButton(
                    onClick = { calculate() },
                    enabled = !isLoading,
                    large = true,
                    modifier = Modifier.weight(1f),
                ) {
                    if (isLoading) {
                        InlineSpinner()
                    } else {
                        Text(stringResource(R.string.maintenance_calculate), maxLines = 1)
                    }
                }
            }
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        Column(
            modifier =
                Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = Dimens.ScreenPadding)
                    .padding(top = 8.dp, bottom = Dimens.ScreenPadding),
            verticalArrangement = Arrangement.spacedBy(Dimens.CardGap + 8.dp),
        ) {
            SettingsSection(stringResource(R.string.maintenance_analysis_period)) {
                SegmentedRange(
                    options = rangeOptions.map { (it / 7).toString() },
                    selectedIndex = rangeOptions.indexOf(selectedRange),
                    onSelect = { selectedRange = rangeOptions[it] },
                    segmentWidth = null,
                    descriptions = rangeOptions.map { stringResource(R.string.maintenance_weeks, it / 7) },
                    modifier = Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 4.dp),
                )
            }

            SettingsSection(stringResource(R.string.maintenance_body_composition)) {
                val musclePct = (muscleRatio * 100).roundToInt()
                SettingSliderRow(
                    label = stringResource(R.string.maintenance_muscle) + " / " + stringResource(R.string.maintenance_fat),
                    value = "$musclePct% / ${100 - musclePct}%",
                    sliderValue = muscleRatio,
                    onValueChange = { muscleRatio = it },
                    valueRange = 0f..1f,
                    steps = 9,
                    caption = stringResource(R.string.maintenance_ratio_hint),
                    divider = false,
                )
            }

            error?.let {
                LedgerNotice(text = it, icon = Icons.Outlined.ErrorOutline, tone = NoticeTone.Problem)
            }

            result?.let { response ->
                val r = response.result
                val m = response.meta
                val kcal = stringResource(R.string.unit_kcal)

                SettingsSection(stringResource(R.string.maintenance_results)) {
                    Column(
                        modifier = Modifier.padding(top = 16.dp, bottom = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        HeroFigure(
                            value = r.maintenanceCalories.formatAsInt(),
                            unit = kcal,
                            style = Ledger.type.display,
                        )
                        Text(
                            stringResource(R.string.maintenance_estimated_calories),
                            style = Ledger.type.label,
                            color = Ledger.colors.secondary,
                        )
                        LikelyRangeNote(r.rangeLow, r.rangeHigh)
                    }
                    HairlineRule()
                    LedgerRow(stringResource(R.string.maintenance_avg_daily_calories), value = "${r.avgDailyCalories.formatAsInt()} $kcal")
                    LedgerRow(
                        stringResource(R.string.maintenance_daily_deficit_surplus),
                        value = "${if (r.dailyDeficit >= 0) "+" else ""}${r.dailyDeficit.formatAsInt()} $kcal",
                    )
                    LedgerRow(
                        stringResource(R.string.maintenance_weight_change),
                        value = "${formatLocalizedNumber(r.weightChangeKg, 1, minDecimals = 1)} kg",
                    )
                    LedgerRow(
                        stringResource(R.string.maintenance_fat_mass_change),
                        value = "${formatLocalizedNumber(r.fatMassKg, 1, minDecimals = 1)} kg",
                    )
                    LedgerRow(
                        stringResource(R.string.maintenance_muscle_mass_change),
                        value = "${formatLocalizedNumber(r.muscleMassKg, 1, minDecimals = 1)} kg",
                        divider = false,
                    )
                }

                SettingsSection(stringResource(R.string.maintenance_data_coverage)) {
                    LedgerRow(
                        stringResource(R.string.maintenance_period),
                        value = stringResource(R.string.maintenance_period_range, formatIsoDate(m.startDate), formatIsoDate(m.endDate)),
                    )
                    LedgerRow(stringResource(R.string.maintenance_total_days), value = "${m.totalDays}")
                    LedgerRow(stringResource(R.string.maintenance_weight_entries), value = "${m.weightEntries}")
                    LedgerRow(stringResource(R.string.maintenance_food_entry_days), value = "${m.foodEntryDays}")
                    LedgerRow(
                        stringResource(R.string.maintenance_coverage),
                        value = "${(m.coverage * 100).toInt()}%",
                        valueColor = if (m.coverage < 0.7) Ledger.colors.warning else Ledger.colors.secondary,
                    )
                    LedgerRow(
                        stringResource(R.string.maintenance_start_weight),
                        value = "${formatLocalizedNumber(m.firstWeight, 1, minDecimals = 1)} kg",
                    )
                    LedgerRow(
                        stringResource(R.string.maintenance_end_weight),
                        value = "${formatLocalizedNumber(m.lastWeight, 1, minDecimals = 1)} kg",
                        divider = false,
                    )

                    if (m.coverage < 0.7) {
                        Spacer(modifier = Modifier.height(16.dp))
                        LedgerNotice(
                            text = stringResource(R.string.maintenance_low_coverage_warning, (m.coverage * 100).toInt()),
                            icon = Icons.Outlined.Info,
                            tone = NoticeTone.Warning,
                        )
                    }
                }
            }
        }
    }
}
