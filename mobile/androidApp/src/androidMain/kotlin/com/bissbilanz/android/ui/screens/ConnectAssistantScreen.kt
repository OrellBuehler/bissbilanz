package com.bissbilanz.android.ui.screens

import android.content.ClipData
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.LinkOff
import androidx.compose.material3.*
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.BuildConfig
import com.bissbilanz.android.R
import com.bissbilanz.android.aitasks.McpConnectionStore
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SettingCaption
import com.bissbilanz.android.ui.components.SettingSubheader
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.AssistantLinks
import com.bissbilanz.android.util.QrCodeImage
import com.bissbilanz.api.BissbilanzApi
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.koin.compose.koinInject

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ConnectAssistantScreen(navController: NavController) {
    val clipboard = LocalClipboard.current
    val uriHandler = LocalUriHandler.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    val copiedMessage = stringResource(R.string.connect_assistant_copied)
    val api: BissbilanzApi = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val connectionStore: McpConnectionStore = koinInject()
    val connection by connectionStore.state.collectAsStateWithLifecycle()

    val serverUrl = AssistantLinks.serverUrl(BuildConfig.BASE_URL)
    val claudeInstallLink = AssistantLinks.claudeInstallLink(BuildConfig.BASE_URL)
    val claudeCodeCommand = "claude mcp add --transport http bissbilanz $serverUrl"

    fun copyToClipboard(text: String) {
        scope.launch {
            clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("", text)))
            snackbarHostState.showSnackbar(copiedMessage)
        }
    }

    // Also runs when coming back from the browser or Claude after connecting.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        scope.launch {
            try {
                connectionStore.refresh { api.getMcpConnection() }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
            }
        }
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.connect_assistant_title),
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
            Text(
                stringResource(R.string.connect_assistant_intro),
                style = Ledger.type.bodyDense,
                color = Ledger.colors.secondary,
            )

            ConnectionStatus(connected = connection.connected, clientNames = connection.clientNames)

            SettingsSection(stringResource(R.string.connect_assistant_claude_title)) {
                Body(stringResource(R.string.connect_assistant_claude_body), Modifier.padding(top = 12.dp))
                Spacer(modifier = Modifier.height(16.dp))
                OpenLinkButton(
                    label = stringResource(R.string.connect_assistant_claude_connect),
                    onClick = { uriHandler.openUri(claudeInstallLink) },
                )
                SettingCaption(stringResource(R.string.connect_assistant_claude_note), Modifier.padding(top = 10.dp))
            }

            SettingsSection(stringResource(R.string.connect_assistant_chatgpt_title)) {
                Body(stringResource(R.string.connect_assistant_chatgpt_requirements), Modifier.padding(top = 12.dp, bottom = 8.dp))
                NumberedStep(1, stringResource(R.string.connect_assistant_chatgpt_step_1))
                NumberedStep(2, stringResource(R.string.connect_assistant_chatgpt_step_2))
                NumberedStep(3, stringResource(R.string.connect_assistant_chatgpt_step_3))
                NumberedStep(4, stringResource(R.string.connect_assistant_chatgpt_step_4))
                NumberedStep(5, stringResource(R.string.connect_assistant_chatgpt_step_5))
                Spacer(modifier = Modifier.height(16.dp))
                OpenLinkButton(
                    label = stringResource(R.string.connect_assistant_chatgpt_open),
                    onClick = { uriHandler.openUri(AssistantLinks.CHATGPT_PLUGINS_URL) },
                )
                Spacer(modifier = Modifier.height(10.dp))
                SecondaryButton(
                    onClick = { copyToClipboard(serverUrl) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        stringResource(R.string.connect_assistant_copy_url),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                SettingCaption(stringResource(R.string.connect_assistant_chatgpt_note), Modifier.padding(top = 10.dp))
            }

            SettingsSection(stringResource(R.string.connect_assistant_gemini_title)) {
                Body(stringResource(R.string.connect_assistant_gemini_body), Modifier.padding(top = 12.dp))
            }

            SettingsSection(stringResource(R.string.connect_assistant_desktop_title)) {
                Body(stringResource(R.string.connect_assistant_desktop_body), Modifier.padding(top = 12.dp))
                Spacer(modifier = Modifier.height(16.dp))
                QrCodeImage(
                    content = claudeInstallLink,
                    description = stringResource(R.string.connect_assistant_qr_description),
                    modifier = Modifier.clip(RoundedCornerShape(Dimens.ControlRadius)),
                )
                SettingSubheader(stringResource(R.string.connect_assistant_server_url_title))
                CopyableCode(
                    text = serverUrl,
                    copyLabel = stringResource(R.string.connect_assistant_copy_server_url),
                    onCopy = { copyToClipboard(serverUrl) },
                )
            }

            CollapsibleSection(title = stringResource(R.string.connect_assistant_advanced_title)) {
                SettingSubheader(stringResource(R.string.connect_assistant_claude_code_title))
                CopyableCode(
                    text = claudeCodeCommand,
                    copyLabel = stringResource(R.string.connect_assistant_copy_command),
                    onCopy = { copyToClipboard(claudeCodeCommand) },
                )
                SettingCaption(stringResource(R.string.connect_assistant_claude_code_hint), Modifier.padding(top = 8.dp))
                SettingSubheader(stringResource(R.string.connect_assistant_other_clients_title))
                Body(stringResource(R.string.connect_assistant_other_clients_body))
            }
        }
    }
}

@Composable
private fun Body(
    text: String,
    modifier: Modifier = Modifier,
) {
    Text(text, modifier = modifier, style = Ledger.type.bodyDense, color = Ledger.colors.ink)
}

/** Whether an assistant is connected, as the first section: a status line in the positive colour once one is. */
@Composable
private fun ConnectionStatus(
    connected: Boolean,
    clientNames: List<String>,
) {
    val text =
        when {
            connected && clientNames.isNotEmpty() ->
                stringResource(R.string.connect_assistant_status_connected_clients, clientNames.joinToString(", "))
            connected -> stringResource(R.string.connect_assistant_status_connected)
            else -> stringResource(R.string.connect_assistant_status_not_connected)
        }
    SettingsSection(stringResource(R.string.ledger_status_title)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(
                if (connected) Icons.Default.CheckCircle else Icons.Default.LinkOff,
                contentDescription = null,
                tint = if (connected) Ledger.colors.positive else Ledger.colors.secondary,
                modifier = Modifier.size(18.dp),
            )
            Text(
                text,
                style = Ledger.type.bodyStrong,
                color = if (connected) Ledger.colors.positive else Ledger.colors.ink,
                modifier = Modifier.weight(1f),
            )
        }
        HairlineRule()
    }
}

/** A section whose content folds away under its header, closed until opened. */
@Composable
private fun CollapsibleSection(
    title: String,
    content: @Composable ColumnScope.() -> Unit,
) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    Column(modifier = Modifier.fillMaxWidth()) {
        SectionHeader(title = title, onClick = { expanded = !expanded }) {
            Icon(
                Icons.Default.ExpandMore,
                contentDescription =
                    stringResource(if (expanded) R.string.food_detail_collapse else R.string.food_detail_expand),
                modifier = Modifier.size(18.dp).rotate(if (expanded) 0f else -90f),
                tint = Ledger.colors.tertiary,
            )
        }
        AnimatedVisibility(visible = expanded) {
            Column(content = content)
        }
    }
}

@Composable
private fun OpenLinkButton(
    label: String,
    onClick: () -> Unit,
) {
    PrimaryButton(onClick = onClick, modifier = Modifier.fillMaxWidth()) {
        Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Spacer(modifier = Modifier.width(8.dp))
        Icon(Icons.AutoMirrored.Filled.OpenInNew, contentDescription = null, modifier = Modifier.size(16.dp))
    }
}

/** A command or URL to copy: mono text on the raised fill, a copy action beside it. */
@Composable
private fun CopyableCode(
    text: String,
    copyLabel: String,
    onCopy: () -> Unit,
) {
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(Dimens.ControlRadius))
                .background(Ledger.colors.raised)
                .padding(start = 14.dp, top = 4.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text,
            style = Ledger.type.meta,
            color = Ledger.colors.ink,
            modifier = Modifier.weight(1f).padding(vertical = 8.dp),
        )
        HeaderIconAction(icon = Icons.Default.ContentCopy, contentDescription = copyLabel, onClick = onCopy, tint = Ledger.colors.secondary)
    }
}

/** A numbered instruction: the mono step number in the secondary colour, the step beside it. */
@Composable
private fun NumberedStep(
    number: Int,
    text: String,
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            "$number",
            style = Ledger.type.rowValueLarge,
            color = Ledger.colors.secondary,
            modifier = Modifier.width(16.dp),
        )
        Text(
            text,
            style = Ledger.type.bodyDense,
            color = Ledger.colors.ink,
            modifier = Modifier.weight(1f),
        )
    }
}
