package com.bissbilanz.android.ui.screens

import android.content.Intent
import android.text.format.DateUtils
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.*
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.health.EXTENDED_HEALTH_NUTRIENTS
import com.bissbilanz.android.health.HealthActivityScope
import com.bissbilanz.android.health.HealthConnectService
import com.bissbilanz.android.health.HealthExporter
import com.bissbilanz.android.health.HealthImportWorker
import com.bissbilanz.android.health.HealthImporter
import com.bissbilanz.android.health.HealthSyncPreferences
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.DestructiveButton
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.NoticeTone
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SettingActionRow
import com.bissbilanz.android.ui.components.SettingCaption
import com.bissbilanz.android.ui.components.SettingSubheader
import com.bissbilanz.android.ui.components.SettingToggleRow
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import kotlinx.coroutines.launch
import org.koin.compose.koinInject
import java.time.LocalDate

/**
 * Health Connect settings, mirroring the iOS Apple Health screen: a connection
 * status row, then per-direction toggles so someone whose scale already writes to
 * Health Connect can read without writing back.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HealthConnectScreen(navController: NavController) {
    val health: HealthConnectService = koinInject()
    val prefs: HealthSyncPreferences = koinInject()
    val importer: HealthImporter = koinInject()
    val exporter: HealthExporter = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }

    var granted by remember { mutableStateOf<Set<String>>(emptySet()) }
    var readWeight by remember { mutableStateOf(prefs.readWeight) }
    var writeWeight by remember { mutableStateOf(prefs.writeWeight) }
    var readSleep by remember { mutableStateOf(prefs.readSleep) }
    var writeSleep by remember { mutableStateOf(prefs.writeSleep) }
    var readActivity by remember { mutableStateOf(prefs.readActivity) }
    var activityScope by remember { mutableStateOf(prefs.activityScope) }
    var writeNutrition by remember { mutableStateOf(prefs.writeNutrition) }
    var writeWater by remember { mutableStateOf(prefs.writeWater) }
    var readInBackground by remember { mutableStateOf(prefs.readInBackground) }
    var isImporting by remember { mutableStateOf(false) }
    var isReimporting by remember { mutableStateOf(false) }
    var showReimportConfirm by remember { mutableStateOf(false) }
    var showDisconnectConfirm by remember { mutableStateOf(false) }
    val nutrientsEnabled =
        remember {
            mutableStateMapOf<String, Boolean>().apply {
                EXTENDED_HEALTH_NUTRIENTS.forEach { put(it.key, prefs.nutrientEnabled(it.key)) }
            }
        }

    var available by remember { mutableStateOf(health.isAvailable()) }
    var needsUpdate by remember { mutableStateOf(health.needsProviderUpdate()) }
    val supportsBackgroundReads = remember(available) { available && health.supportsBackgroundReads() }
    val isConnected = granted.isNotEmpty()
    val exportableKeys = remember { EXTENDED_HEALTH_NUTRIENTS.map { it.key }.toSet() }
    val extendedNutrientCategories =
        nutrientCategories().mapNotNull { (category, nutrients) ->
            val filtered = nutrients.filter { (key, _) -> key in exportableKeys }
            if (filtered.isEmpty()) null else category to filtered
        }

    val importedMessage = stringResource(R.string.health_import_done)
    val nothingMessage = stringResource(R.string.health_import_nothing)
    val disconnectedMessage = stringResource(R.string.health_disconnected)

    fun setReadInBackground(enabled: Boolean) {
        readInBackground = enabled
        prefs.readInBackground = enabled
        HealthImportWorker.update(context, prefs)
    }

    val permissionLauncher =
        rememberLauncherForActivityResult(
            PermissionController.createRequestPermissionResultContract(),
        ) {
            scope.launch {
                granted = health.grantedPermissions()
                if (readInBackground && health.backgroundPermission !in granted) setReadInBackground(false)
                exporter.exportWater(LocalDate.now().toString())
            }
        }

    // Health Connect can be installed, updated or have its permissions changed in its own
    // app while this screen sits in the background, so re-read everything on return.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        try {
            available = health.isAvailable()
            needsUpdate = health.needsProviderUpdate()
        } catch (e: Exception) {
            errorReporter.captureException(e)
            available = false
            needsUpdate = false
        }
        scope.launch {
            granted =
                try {
                    health.grantedPermissions()
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                    emptySet()
                }
        }
    }

    if (showDisconnectConfirm) {
        LedgerAlertDialog(
            onDismissRequest = { showDisconnectConfirm = false },
            title = stringResource(R.string.health_disconnect_confirm_title),
            text = stringResource(R.string.health_disconnect_confirm_text),
            dismissButton = {
                DialogAction(stringResource(R.string.dialog_cancel), { showDisconnectConfirm = false }, tone = DialogActionTone.Dismiss)
            },
            confirmButton = {
                DialogAction(
                    stringResource(R.string.health_disconnect),
                    {
                        showDisconnectConfirm = false
                        scope.launch {
                            health.disconnect()
                            prefs.reset()
                            setReadInBackground(false)
                            readWeight = false
                            writeWeight = false
                            readSleep = false
                            writeSleep = false
                            readActivity = false
                            writeNutrition = false
                            writeWater = false
                            EXTENDED_HEALTH_NUTRIENTS.forEach { nutrientsEnabled[it.key] = false }
                            granted = health.grantedPermissions()
                            snackbarHostState.showSnackbar(disconnectedMessage)
                        }
                    },
                    tone = DialogActionTone.Destructive,
                )
            },
        )
    }

    if (showReimportConfirm) {
        LedgerAlertDialog(
            onDismissRequest = { showReimportConfirm = false },
            title = stringResource(R.string.health_reimport_sleep),
            text = stringResource(R.string.health_reimport_sleep_confirm),
            dismissButton = {
                DialogAction(stringResource(R.string.dialog_cancel), { showReimportConfirm = false }, tone = DialogActionTone.Dismiss)
            },
            confirmButton = {
                DialogAction(
                    stringResource(R.string.health_reimport_sleep),
                    {
                        showReimportConfirm = false
                        isReimporting = true
                        scope.launch {
                            val updated = importer.reimportSleep()
                            isReimporting = false
                            snackbarHostState.showSnackbar(
                                context.resources.getQuantityString(
                                    R.plurals.health_reimport_sleep_result,
                                    updated,
                                    updated,
                                ),
                            )
                        }
                    },
                    tone = DialogActionTone.Destructive,
                )
            },
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.health_connect_title),
                onBack = { navController.popBackStack() },
            )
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
            SettingsSection(stringResource(R.string.ledger_status_title)) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    Text(
                        when {
                            !available -> stringResource(R.string.health_unavailable)
                            isConnected -> stringResource(R.string.health_connected)
                            else -> stringResource(R.string.health_not_connected)
                        },
                        style = Ledger.type.bodyStrong,
                        color = if (available && isConnected) Ledger.colors.positive else Ledger.colors.ink,
                    )
                    prefs.lastSyncedAt?.let { syncedAt ->
                        val relativeTime =
                            DateUtils
                                .getRelativeTimeSpanString(
                                    syncedAt.toEpochMilli(),
                                    System.currentTimeMillis(),
                                    DateUtils.MINUTE_IN_MILLIS,
                                ).toString()
                        Text(
                            stringResource(R.string.health_last_synced, relativeTime),
                            style = Ledger.type.label,
                            color = Ledger.colors.secondary,
                        )
                    }
                }

                if (needsUpdate) {
                    Spacer(modifier = Modifier.height(14.dp))
                    LedgerNotice(
                        text = stringResource(R.string.health_needs_provider_update),
                        icon = Icons.Outlined.Info,
                        tone = NoticeTone.Warning,
                    )
                }

                if (available) {
                    Spacer(modifier = Modifier.height(16.dp))
                    PrimaryButton(
                        text =
                            stringResource(
                                if (isConnected) R.string.health_manage_permissions else R.string.health_connect_action,
                            ),
                        onClick = { permissionLauncher.launch(health.allPermissions) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                if (available && isConnected) {
                    Spacer(modifier = Modifier.height(10.dp))
                    DestructiveButton(
                        text = stringResource(R.string.health_disconnect),
                        onClick = { showDisconnectConfirm = true },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                if (!available) {
                    Spacer(modifier = Modifier.height(16.dp))
                    PrimaryButton(
                        text = stringResource(R.string.health_install),
                        onClick = {
                            // Deep-links to the Health Connect listing so the user can
                            // install or update the provider app.
                            runCatching {
                                context.startActivity(
                                    Intent(Intent.ACTION_VIEW).setData(
                                        android.net.Uri.parse(
                                            "market://details?id=com.google.android.apps.healthdata",
                                        ),
                                    ),
                                )
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            if (available && isConnected) {
                SettingsSection(
                    title = stringResource(R.string.health_reading_section),
                    description = stringResource(R.string.health_reading_footer),
                ) {
                    HealthToggle(stringResource(R.string.weight_widget_title), readWeight) {
                        readWeight = it
                        prefs.readWeight = it
                    }
                    HealthToggle(stringResource(R.string.sleep_section_title), readSleep) {
                        readSleep = it
                        prefs.readSleep = it
                    }
                    HealthToggle(stringResource(R.string.health_activity_calories), readActivity) {
                        readActivity = it
                        prefs.readActivity = it
                        if (it) scope.launch { importer.importActivityIfEnabled() }
                    }
                    if (readActivity) {
                        ActivityScopeRow(activityScope) {
                            activityScope = it
                            prefs.activityScope = it
                            scope.launch { importer.importActivityIfEnabled() }
                        }
                        SettingCaption(stringResource(R.string.health_activity_scope_desc), Modifier.padding(vertical = 10.dp))
                    }
                    if (supportsBackgroundReads && (readWeight || readSleep || readActivity)) {
                        HealthToggle(stringResource(R.string.health_background_import), readInBackground) {
                            setReadInBackground(it)
                            if (it && health.backgroundPermission !in granted) {
                                permissionLauncher.launch(setOf(health.backgroundPermission))
                            }
                        }
                        SettingCaption(stringResource(R.string.health_background_import_desc), Modifier.padding(vertical = 10.dp))
                    }
                    SettingActionRow(
                        label = stringResource(R.string.health_import_now),
                        onClick = {
                            isImporting = true
                            scope.launch {
                                val imported = importer.importAllIfEnabled()
                                isImporting = false
                                snackbarHostState.showSnackbar(
                                    if (imported) importedMessage else nothingMessage,
                                )
                            }
                        },
                        enabled = readWeight || readSleep || readActivity,
                        busy = isImporting,
                        color = Ledger.colors.accent,
                        divider = readSleep,
                    )
                    if (readSleep) {
                        SettingActionRow(
                            label = stringResource(R.string.health_reimport_sleep),
                            onClick = { showReimportConfirm = true },
                            busy = isReimporting,
                            divider = false,
                        )
                    }
                }

                SettingsSection(
                    title = stringResource(R.string.health_writing_section),
                    description = stringResource(R.string.health_writing_footer),
                ) {
                    HealthToggle(stringResource(R.string.weight_widget_title), writeWeight) {
                        writeWeight = it
                        prefs.writeWeight = it
                    }
                    HealthToggle(stringResource(R.string.sleep_section_title), writeSleep) {
                        writeSleep = it
                        prefs.writeSleep = it
                    }
                    HealthToggle(stringResource(R.string.health_water), writeWater) {
                        writeWater = it
                        prefs.writeWater = it
                        // Connected before this permission existed: ask for it alone.
                        if (it && health.waterPermission !in granted) {
                            permissionLauncher.launch(setOf(health.waterPermission))
                        } else {
                            scope.launch { exporter.exportWater(LocalDate.now().toString()) }
                        }
                    }
                    HealthToggle(stringResource(R.string.health_nutrition), writeNutrition, divider = false) {
                        writeNutrition = it
                        prefs.writeNutrition = it
                    }
                }

                if (writeNutrition) {
                    SettingsSection(
                        title = stringResource(R.string.health_extended_nutrients_section),
                        description = stringResource(R.string.health_extended_nutrients_footer),
                    ) {
                        Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                            LinkAction(stringResource(R.string.settings_select_all), {
                                prefs.setAllNutrientsEnabled(true)
                                EXTENDED_HEALTH_NUTRIENTS.forEach { nutrientsEnabled[it.key] = true }
                            })
                            LinkAction(stringResource(R.string.settings_deselect_all), {
                                prefs.setAllNutrientsEnabled(false)
                                EXTENDED_HEALTH_NUTRIENTS.forEach { nutrientsEnabled[it.key] = false }
                            })
                        }
                        extendedNutrientCategories.forEachIndexed { categoryIndex, (category, nutrients) ->
                            SettingSubheader(category)
                            HairlineRule()
                            nutrients.forEachIndexed { nutrientIndex, (key, label) ->
                                SettingToggleRow(
                                    divider = categoryIndex != extendedNutrientCategories.lastIndex || nutrientIndex != nutrients.lastIndex,
                                    label = label,
                                    checked = nutrientsEnabled[key] ?: false,
                                    onCheckedChange = { checked ->
                                        nutrientsEnabled[key] = checked
                                        prefs.setNutrientEnabled(key, checked)
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ActivityScopeRow(
    selected: HealthActivityScope,
    onSelect: (HealthActivityScope) -> Unit,
) {
    val options =
        listOf(
            stringResource(R.string.health_activity_scope_workouts) to HealthActivityScope.WORKOUTS,
            stringResource(R.string.health_activity_scope_all) to HealthActivityScope.ALL_ACTIVITY,
        )
    ChoiceRow(
        label = stringResource(R.string.health_activity_scope),
        selectedLabel = options.first { it.second == selected }.first,
        selected = selected,
        options = options,
        onSelect = onSelect,
    )
}

@Composable
private fun HealthToggle(
    label: String,
    checked: Boolean,
    divider: Boolean = true,
    onCheckedChange: (Boolean) -> Unit,
) {
    SettingToggleRow(label = label, checked = checked, onCheckedChange = onCheckedChange, divider = divider)
}
