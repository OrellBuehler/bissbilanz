package com.bissbilanz.android.ui.components

import androidx.camera.core.Camera
import androidx.camera.core.ExperimentalGetImage
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.screens.CameraPreview
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.util.openAppSettings
import org.koin.compose.koinInject

/**
 * Scan-only counterpart of `BarcodeScannerScreen`: hands the first detected
 * code to [onScanned] with no lookup or navigation. The food form uses it to
 * fill its barcode field.
 */
@androidx.annotation.OptIn(ExperimentalGetImage::class)
@Composable
fun BarcodeCaptureDialog(
    onDismiss: () -> Unit,
    onScanned: (String) -> Unit,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val errorReporter: ErrorReporter = koinInject()
    val haptic = rememberHaptic()
    val cameraPermission = rememberCameraPermission()
    var camera by remember { mutableStateOf<Camera?>(null) }
    var cameraError by remember { mutableStateOf(false) }
    var torchOn by remember { mutableStateOf(false) }
    var delivered by remember { mutableStateOf(false) }
    val hasFlash = camera?.cameraInfo?.hasFlashUnit() == true

    LaunchedEffect(camera, torchOn) {
        camera?.cameraControl?.enableTorch(torchOn)
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        val cameraOn = cameraPermission.granted && !cameraError
        val gesture = rememberBackGesture()
        BackGestureHandler(gesture, enabled = true, onBack = onDismiss)
        CameraTheme(cameraOn = cameraOn) {
            Scaffold(
                modifier = Modifier.backGestureSurface(gesture, fullScreen = true),
                topBar = {
                    CameraTopBar(
                        title = stringResource(R.string.scan_barcode_title),
                        onClose = onDismiss,
                        overCamera = cameraOn,
                        hasFlash = hasFlash,
                        torchOn = torchOn,
                        onToggleTorch = { torchOn = !torchOn },
                    )
                },
                containerColor = Ledger.colors.ground,
            ) { padding ->
                Box(modifier = Modifier.fillMaxSize()) {
                    if (cameraOn) {
                        CameraPreview(
                            lifecycleOwner = lifecycleOwner,
                            isScanning = { !delivered },
                            onCameraReady = { camera = it },
                            onCameraError = { e ->
                                errorReporter.captureException(e)
                                cameraError = true
                            },
                            onScanFailure = { e -> errorReporter.captureException(e) },
                            onScannerUnavailable = { e -> errorReporter.captureException(e) },
                            onBarcodeScanned = { barcode ->
                                if (!delivered) {
                                    delivered = true
                                    haptic(HapticFeedbackType.LongPress)
                                    onScanned(barcode)
                                    onDismiss()
                                }
                            },
                        )
                        ViewfinderOverlay(frameColor = Ledger.colors.ink)
                        CameraStatusPanel(modifier = Modifier.align(Alignment.BottomCenter)) {
                            Text(stringResource(R.string.scan_barcode_hint), style = Ledger.type.bodyStrong, color = Ledger.colors.ink)
                            Text(
                                stringResource(R.string.scan_barcode_focus_hint),
                                style = Ledger.type.label,
                                color = Ledger.colors.secondary,
                            )
                        }
                    } else {
                        CameraUnavailable(
                            message =
                                stringResource(
                                    if (cameraError) R.string.scan_barcode_camera_error else R.string.scan_barcode_permission_required,
                                ),
                            modifier = Modifier.padding(padding),
                            action =
                                if (cameraError) {
                                    null
                                } else if (cameraPermission.permanentlyDenied) {
                                    {
                                        PrimaryButton(
                                            stringResource(R.string.scan_barcode_open_settings),
                                            onClick = { context.openAppSettings() },
                                        )
                                    }
                                } else {
                                    {
                                        PrimaryButton(
                                            stringResource(R.string.scan_barcode_grant_permission),
                                            onClick = cameraPermission::request,
                                        )
                                    }
                                },
                        )
                    }
                }
            }
        }
    }
}
