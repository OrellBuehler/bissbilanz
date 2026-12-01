package com.bissbilanz.android.ui.components

import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ocr.NutritionLabelScanner
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.createImageUri
import com.bissbilanz.android.util.rememberCameraCaptureLauncher
import com.bissbilanz.android.util.requireUprightBitmap
import com.bissbilanz.label.ParsedNutrition
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.koin.compose.koinInject

/**
 * Lets the user fill in a new food's nutrition by photographing or picking an
 * image of its nutrition-facts panel. Runs fully on-device (ML Kit + the shared
 * [com.bissbilanz.label.NutritionLabelParser]); the Android counterpart of the
 * iOS `NutritionLabelScanView`. On success, [onParsed] receives the per-100 g
 * values for confirmation in the food edit form.
 */
@Composable
fun NutritionLabelScanDialog(
    onDismiss: () -> Unit,
    onParsed: (ParsedNutrition) -> Unit,
) {
    val context = LocalContext.current
    val errorReporter: ErrorReporter = koinInject()
    val scope = rememberCoroutineScope()
    val scanner = remember { NutritionLabelScanner() }

    var isProcessing by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var cameraUri by remember { mutableStateOf<Uri?>(null) }

    val failedMessage = stringResource(R.string.scan_label_failed)
    val noDataMessage = stringResource(R.string.scan_label_no_data)

    fun process(load: suspend () -> Bitmap?) {
        isProcessing = true
        errorMessage = null
        scope.launch {
            try {
                val bitmap = withContext(Dispatchers.IO) { load() }
                if (bitmap == null) {
                    errorMessage = failedMessage
                    isProcessing = false
                    return@launch
                }
                val parsed = scanner.scan(bitmap)
                if (parsed.isEmpty) {
                    errorMessage = noDataMessage
                    isProcessing = false
                } else {
                    onParsed(parsed)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorReporter.captureException(e)
                errorMessage = failedMessage
                isProcessing = false
            }
        }
    }

    val pickMedia =
        rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
            if (uri != null) process { requireUprightBitmap(context, uri) }
        }

    val takePicture =
        rememberCameraCaptureLauncher { success ->
            val uri = cameraUri
            if (success && uri != null) process { requireUprightBitmap(context, uri) }
        }

    LedgerAlertDialog(
        onDismissRequest = { if (!isProcessing) onDismiss() },
        title = stringResource(R.string.scan_label_title),
        body = {
            Text(stringResource(R.string.scan_label_hint), color = Ledger.colors.secondary)
            Spacer(modifier = Modifier.height(4.dp))
            if (isProcessing) {
                Row(
                    modifier = Modifier.fillMaxWidth().heightIn(min = Dimens.ButtonHeight),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), color = Ledger.colors.ink, strokeWidth = 2.dp)
                    Text(stringResource(R.string.scan_label_scanning), style = Ledger.type.label, color = Ledger.colors.secondary)
                }
            } else {
                PrimaryButton(
                    onClick = {
                        val uri = createImageUri(context, "label_")
                        cameraUri = uri
                        takePicture.launch(uri)
                    },
                    modifier = Modifier.fillMaxWidth(),
                    contentPadding = ButtonDefaults.ButtonWithIconContentPadding,
                ) {
                    Icon(Icons.Outlined.PhotoCamera, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(stringResource(R.string.scan_label_take_photo), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                SecondaryButton(
                    onClick = {
                        pickMedia.launch(
                            PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                    contentPadding = ButtonDefaults.ButtonWithIconContentPadding,
                ) {
                    Icon(Icons.Outlined.PhotoLibrary, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(stringResource(R.string.scan_label_choose_photo), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            errorMessage?.let { FormNote(it, isError = true) }
        },
        confirmButton = {
            DialogAction(stringResource(R.string.scan_label_cancel), onDismiss, enabled = !isProcessing, tone = DialogActionTone.Dismiss)
        },
    )
}
