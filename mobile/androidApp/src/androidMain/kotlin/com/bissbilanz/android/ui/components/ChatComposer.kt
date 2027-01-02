package com.bissbilanz.android.ui.components

import android.Manifest
import android.net.Uri
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddPhotoAlternate
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.outbox.DevicePhoto
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.ChatViewModel
import com.bissbilanz.android.util.createImageUri
import com.bissbilanz.android.util.hasPermission
import com.bissbilanz.android.util.isPermanentlyDenied
import com.bissbilanz.android.util.openAppSettings
import com.bissbilanz.android.util.readChatPhoto
import com.bissbilanz.android.util.rememberCameraCaptureLauncher
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.koin.compose.koinInject

/**
 * The message field of the assistant chat on a hairline-topped bar: an add-photo action, the
 * outlined field, and a solid ink send button that turns into an outlined stop while the
 * assistant is answering. A [queueable] chat shows send beside stop once there is text, to let
 * a message wait. Photos (camera or gallery) are encoded like an AI task's. Insets are the nav
 * host's: it already pads for the keyboard.
 */
@Composable
fun ChatComposer(
    text: TextFieldValue,
    onTextChange: (TextFieldValue) -> Unit,
    attachments: List<DevicePhoto>,
    photoRoom: Int,
    onAttach: (List<ByteArray>) -> Unit,
    onRemoveAttachment: (String) -> Unit,
    canSend: Boolean,
    working: Boolean,
    stopping: Boolean,
    enabled: Boolean,
    onSend: () -> Unit,
    onStop: () -> Unit,
    focusRequester: FocusRequester,
    modifier: Modifier = Modifier,
    queueable: Boolean = false,
    queueFull: Boolean = false,
) {
    val context = LocalContext.current
    val errorReporter: ErrorReporter = koinInject()
    val scope = rememberCoroutineScope()
    val currentRoom by rememberUpdatedState(photoRoom)
    var menuOpen by remember { mutableStateOf(false) }
    var cameraUri by rememberSaveable { mutableStateOf<Uri?>(null) }
    var photoError by remember { mutableStateOf(false) }
    var cameraBlocked by remember { mutableStateOf(false) }
    val activity = LocalActivity.current

    fun decode(uris: List<Uri>) {
        scope.launch {
            try {
                val photos = withContext(Dispatchers.IO) { uris.take(currentRoom).map { readChatPhoto(context, it) } }
                photoError = false
                onAttach(photos)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorReporter.captureException(e)
                photoError = true
            }
        }
    }

    val pickMedia =
        rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(ChatViewModel.MAX_PHOTOS_PER_MESSAGE)) { uris ->
            if (uris.isNotEmpty()) decode(uris)
        }
    val takePicture =
        rememberCameraCaptureLauncher { success ->
            val uri = cameraUri
            if (success && uri != null) {
                cameraBlocked = false
                decode(listOf(uri))
            } else {
                cameraBlocked =
                    !context.hasPermission(Manifest.permission.CAMERA) &&
                    activity.isPermanentlyDenied(Manifest.permission.CAMERA)
            }
        }

    Column(modifier = modifier.fillMaxWidth().background(Ledger.colors.ground)) {
        HairlineRule()
        if (attachments.isNotEmpty()) {
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(horizontal = Dimens.ScreenPadding),
                modifier = Modifier.padding(top = 12.dp),
            ) {
                items(attachments, key = { it.id }) { photo ->
                    Box {
                        LocalPhotoThumb(photo, size = 64)
                        RemovePhotoButton(
                            onClick = { onRemoveAttachment(photo.id) },
                            modifier = Modifier.align(Alignment.TopEnd),
                        )
                    }
                }
            }
        }
        if (photoError || cameraBlocked) {
            Column(modifier = Modifier.padding(horizontal = Dimens.ScreenPadding).semantics { liveRegion = LiveRegionMode.Polite }) {
                Text(
                    stringResource(if (cameraBlocked) R.string.ai_task_camera_permission_required else R.string.photo_read_failed),
                    style = Ledger.type.label,
                    color = Ledger.colors.destructive,
                    modifier = Modifier.padding(top = 10.dp),
                )
                if (cameraBlocked) {
                    TertiaryButton(
                        stringResource(R.string.scan_barcode_open_settings),
                        onClick = { context.openAppSettings() },
                        color = Ledger.colors.accent,
                    )
                }
            }
        }
        val length = text.text.trim().length
        val tooLong = length > ChatViewModel.MAX_TEXT_CHARS
        Row(
            verticalAlignment = Alignment.Bottom,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            // The add-photo glyph lines up with the 24dp screen padding, the send button ends on it.
            modifier = Modifier.padding(start = 13.dp, end = Dimens.ScreenPadding, top = 12.dp, bottom = 12.dp),
        ) {
            Box(modifier = Modifier.padding(bottom = 2.dp)) {
                HeaderIconAction(
                    Icons.Default.AddPhotoAlternate,
                    stringResource(R.string.chat_attach_photo),
                    onClick = { menuOpen = true },
                    enabled = enabled && photoRoom > 0,
                )
                LedgerDropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.ai_task_photo_camera)) },
                        leadingIcon = { Icon(Icons.Outlined.PhotoCamera, contentDescription = null) },
                        colors = ledgerMenuItemColors(),
                        onClick = {
                            menuOpen = false
                            val uri = createImageUri(context, "chat_")
                            cameraUri = uri
                            takePicture.launch(uri)
                        },
                    )
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.ai_task_photo_gallery)) },
                        leadingIcon = { Icon(Icons.Outlined.PhotoLibrary, contentDescription = null) },
                        colors = ledgerMenuItemColors(),
                        onClick = {
                            menuOpen = false
                            pickMedia.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                        },
                    )
                }
            }
            LedgerTextArea(
                value = text,
                onValueChange = onTextChange,
                enabled = enabled,
                placeholder = stringResource(R.string.chat_input_placeholder),
                isError = tooLong,
                minLines = 1,
                maxLines = 6,
                modifier = Modifier.weight(1f).focusRequester(focusRequester),
            )
            if (working) {
                ComposerButton(
                    icon = Icons.Default.Stop,
                    description = stringResource(R.string.chat_stop),
                    onClick = onStop,
                    enabled = !stopping,
                    solid = false,
                    busy = stopping,
                )
            }
            if (!working || (queueable && text.text.isNotBlank())) {
                ComposerButton(
                    icon = Icons.Default.ArrowUpward,
                    description = stringResource(R.string.chat_send),
                    onClick = onSend,
                    enabled = canSend,
                    solid = true,
                )
            }
        }
        if (queueFull) {
            Text(
                stringResource(R.string.chat_problem_queue_full, ChatViewModel.MAX_QUEUED_MESSAGES),
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
                modifier =
                    Modifier
                        .padding(start = Dimens.ScreenPadding, end = Dimens.ScreenPadding, bottom = 10.dp)
                        .semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
        if (tooLong) {
            Text(
                stringResource(R.string.chat_input_too_long, ChatViewModel.MAX_TEXT_CHARS),
                style = Ledger.type.label,
                color = Ledger.colors.destructive,
                modifier =
                    Modifier
                        .padding(start = Dimens.ScreenPadding, end = Dimens.ScreenPadding, bottom = 10.dp)
                        .semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
    }
}

/**
 * The composer's 48dp square button beside the field: solid ink with an on-ink icon (send), or
 * the 1.5dp ink outline (stop). Disabled, a solid one is a hairline fill with a tertiary icon.
 */
@Composable
private fun ComposerButton(
    icon: ImageVector,
    description: String,
    onClick: () -> Unit,
    enabled: Boolean,
    solid: Boolean,
    busy: Boolean = false,
) {
    val shape = RoundedCornerShape(Dimens.ControlRadius)
    val c = Ledger.colors
    val container = if (solid) (if (enabled) c.ink else c.hairline) else c.ground
    val content =
        when {
            solid && enabled -> c.onInk
            !enabled -> c.tertiary
            else -> c.ink
        }
    Box(
        modifier =
            Modifier
                .size(Dimens.FieldHeight)
                .background(container, shape)
                .then(if (solid) Modifier else Modifier.border(Dimens.StrongRule, if (enabled || busy) c.ink else c.hairline, shape))
                .clickable(enabled = enabled, role = Role.Button, onClickLabel = description, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        if (busy) {
            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = c.ink)
        } else {
            Icon(icon, contentDescription = description, tint = content, modifier = Modifier.size(22.dp))
        }
    }
}

/** The small round ink "×" on a photo thumbnail that removes it. */
@Composable
fun RemovePhotoButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val description = stringResource(R.string.ai_task_remove_photo)
    Box(
        modifier =
            modifier
                .size(32.dp)
                .clickable(role = Role.Button, onClickLabel = description, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier.size(22.dp).background(Ledger.colors.ink, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Default.Close, contentDescription = description, tint = Ledger.colors.onInk, modifier = Modifier.size(14.dp))
        }
    }
}
