package com.bissbilanz.android.ui.screens

import android.annotation.SuppressLint
import android.os.Handler
import android.os.Looper
import android.util.Size
import android.view.MotionEvent
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.BuildConfig
import com.bissbilanz.android.R
import com.bissbilanz.android.ScannerTestSeam
import com.bissbilanz.android.navigation.NAV_KEY_CREATE_FOOD_BARCODE
import com.bissbilanz.android.ui.components.CameraStatusPanel
import com.bissbilanz.android.ui.components.CameraTheme
import com.bissbilanz.android.ui.components.CameraTopBar
import com.bissbilanz.android.ui.components.CameraUnavailable
import com.bissbilanz.android.ui.components.InlineSpinner
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SheetActionRow
import com.bissbilanz.android.ui.components.ViewfinderOverlay
import com.bissbilanz.android.ui.components.rememberCameraPermission
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.util.openAppSettings
import com.bissbilanz.repository.FoodRepository
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.koin.compose.koinInject
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

enum class ScanState { SCANNING, SEARCHING, NOT_FOUND, LOOKUP_FAILED }

@OptIn(ExperimentalMaterial3Api::class)
@androidx.annotation.OptIn(ExperimentalGetImage::class)
@Composable
fun BarcodeScannerScreen(navController: NavController) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val foodRepo: FoodRepository = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val scope = rememberCoroutineScope()
    val cameraPermission = rememberCameraPermission()
    var scanState by remember { mutableStateOf(ScanState.SCANNING) }
    var scannedBarcode by remember { mutableStateOf<String?>(null) }
    var camera by remember { mutableStateOf<Camera?>(null) }
    var cameraError by remember { mutableStateOf(false) }
    var torchOn by remember { mutableStateOf(false) }
    val haptic = rememberHaptic()

    // Only the bound camera knows whether there is a torch to switch on, so the
    // button stays hidden until it does — it did nothing before the camera was
    // ready, and nothing at all on a device without a flash unit.
    val hasFlash = camera?.cameraInfo?.hasFlashUnit() == true

    LaunchedEffect(camera, torchOn) {
        camera?.cameraControl?.enableTorch(torchOn)
    }

    fun lookup(barcode: String) {
        scannedBarcode = barcode
        scanState = ScanState.SEARCHING
        scope.launch {
            try {
                val food = foodRepo.findOrCreateByBarcode(barcode)
                if (food != null) {
                    // The lookup may resume on a network thread when the composition runs on an
                    // unconfined dispatcher (as in UI tests); navigation has to happen on main.
                    withContext(Dispatchers.Main.immediate) {
                        navController.navigate("food/${food.id}") {
                            popUpTo("scanner") { inclusive = true }
                        }
                    }
                } else {
                    scanState = ScanState.NOT_FOUND
                }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                // A failed lookup (offline, OFF down) is not a missing product;
                // offering "Create food" here would duplicate a known barcode.
                scanState = ScanState.LOOKUP_FAILED
            }
        }
    }

    if (BuildConfig.DEBUG) {
        val injected by ScannerTestSeam.barcode.collectAsStateWithLifecycle()
        LaunchedEffect(injected) {
            val barcode = injected ?: return@LaunchedEffect
            ScannerTestSeam.consume()
            if (scanState == ScanState.SCANNING) lookup(barcode)
        }
    }

    val cameraOn = cameraPermission.granted && !cameraError
    CameraTheme(cameraOn = cameraOn, statusBar = true) {
        Scaffold(
            topBar = {
                // The preview runs full-bleed behind the bar, which is why the bar carries a
                // translucent ground of its own rather than a solid one.
                CameraTopBar(
                    title = stringResource(R.string.scan_barcode_title),
                    onClose = { navController.popBackStack() },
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
                        isScanning = { scanState == ScanState.SCANNING },
                        onCameraReady = { camera = it },
                        onCameraError = { e ->
                            errorReporter.captureException(e)
                            cameraError = true
                        },
                        onScanFailure = { e -> errorReporter.captureException(e) },
                        onScannerUnavailable = { e -> errorReporter.captureException(e) },
                        onBarcodeScanned = { barcode ->
                            if (scanState == ScanState.SCANNING) {
                                haptic(HapticFeedbackType.LongPress)
                                lookup(barcode)
                            }
                        },
                    )

                    ViewfinderOverlay(
                        frameColor =
                            when (scanState) {
                                ScanState.SCANNING -> Ledger.colors.ink
                                ScanState.SEARCHING -> Ledger.colors.accent
                                ScanState.NOT_FOUND, ScanState.LOOKUP_FAILED -> Ledger.colors.destructive
                            },
                    )

                    CameraStatusPanel(modifier = Modifier.align(Alignment.BottomCenter)) {
                        ScanStatus(
                            scanState = scanState,
                            scannedBarcode = scannedBarcode,
                            onScanAgain = {
                                scanState = ScanState.SCANNING
                                scannedBarcode = null
                            },
                            onCreateFood = {
                                navController.previousBackStackEntry
                                    ?.savedStateHandle
                                    ?.set(NAV_KEY_CREATE_FOOD_BARCODE, scannedBarcode)
                                navController.popBackStack()
                            },
                            onRetry = { scannedBarcode?.let { lookup(it) } },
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

/** What the scanner is doing, and what can be done next, in the panel under the viewfinder. */
@Composable
private fun ScanStatus(
    scanState: ScanState,
    scannedBarcode: String?,
    onScanAgain: () -> Unit,
    onCreateFood: () -> Unit,
    onRetry: () -> Unit,
) {
    when (scanState) {
        ScanState.SCANNING -> {
            Text(stringResource(R.string.scan_barcode_hint), style = Ledger.type.bodyStrong, color = Ledger.colors.ink)
            Text(stringResource(R.string.scan_barcode_focus_hint), style = Ledger.type.label, color = Ledger.colors.secondary)
        }

        ScanState.SEARCHING -> {
            InlineSpinner(color = Ledger.colors.ink, size = 22.dp)
            Spacer(modifier = Modifier.height(4.dp))
            Text(stringResource(R.string.scan_barcode_searching), style = Ledger.type.bodyStrong, color = Ledger.colors.ink)
        }

        ScanState.NOT_FOUND -> {
            Text(stringResource(R.string.scan_barcode_not_found), style = Ledger.type.bodyStrong, color = Ledger.colors.ink)
            Text(
                stringResource(R.string.scan_barcode_value, scannedBarcode ?: ""),
                style = Ledger.type.meta,
                color = Ledger.colors.secondary,
            )
            Spacer(modifier = Modifier.height(10.dp))
            SheetActionRow {
                SecondaryButton(onClick = onScanAgain, modifier = Modifier.weight(1f).fillMaxHeight()) {
                    Text(stringResource(R.string.scan_barcode_scan_again), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                PrimaryButton(onClick = onCreateFood, modifier = Modifier.weight(1f).fillMaxHeight()) {
                    Text(stringResource(R.string.scan_barcode_create_food), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }

        ScanState.LOOKUP_FAILED -> {
            Text(stringResource(R.string.scan_barcode_lookup_failed), style = Ledger.type.bodyStrong, color = Ledger.colors.ink)
            Text(
                stringResource(R.string.scan_barcode_lookup_failed_hint),
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
                textAlign = TextAlign.Center,
            )
            Spacer(modifier = Modifier.height(10.dp))
            SheetActionRow {
                SecondaryButton(onClick = onScanAgain, modifier = Modifier.weight(1f).fillMaxHeight()) {
                    Text(stringResource(R.string.scan_barcode_scan_again), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                PrimaryButton(onClick = onRetry, modifier = Modifier.weight(1f).fillMaxHeight()) {
                    Text(stringResource(R.string.scan_barcode_retry), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

@SuppressLint("ClickableViewAccessibility")
@ExperimentalGetImage
@Composable
internal fun CameraPreview(
    lifecycleOwner: androidx.lifecycle.LifecycleOwner,
    isScanning: () -> Boolean,
    onCameraReady: (Camera) -> Unit,
    onCameraError: (Exception) -> Unit,
    onScanFailure: (Exception) -> Unit,
    onScannerUnavailable: (Exception) -> Unit,
    onBarcodeScanned: (String) -> Unit,
) {
    val analyzerExecutor: ExecutorService = remember { Executors.newSingleThreadExecutor() }
    val mainHandler = remember { Handler(Looper.getMainLooper()) }
    var scannerError by remember { mutableStateOf<Exception?>(null) }
    val scanner =
        remember {
            // getClient() can throw (Play-crawler crash BISSBILANZ-25); keep the
            // cause visible on screen and in Sentry instead of a blind fallback.
            try {
                BarcodeScanning.getClient(
                    BarcodeScannerOptions
                        .Builder()
                        .setBarcodeFormats(
                            Barcode.FORMAT_EAN_13,
                            Barcode.FORMAT_EAN_8,
                            Barcode.FORMAT_UPC_A,
                            Barcode.FORMAT_UPC_E,
                        ).build(),
                )
            } catch (e: Exception) {
                scannerError = e
                onScannerUnavailable(e)
                null
            }
        }
    if (scanner == null) {
        Column(
            modifier = Modifier.fillMaxSize().background(Ledger.colors.ground).padding(Dimens.ScreenPadding),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Text(
                stringResource(R.string.scan_barcode_unavailable),
                style = Ledger.type.body,
                color = Ledger.colors.ink,
                textAlign = TextAlign.Center,
            )
            scannerError?.let { e ->
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    e.toString(),
                    style = Ledger.type.meta,
                    color = Ledger.colors.destructive,
                    textAlign = TextAlign.Center,
                )
            }
        }
        return
    }
    val disposed = remember { AtomicBoolean(false) }
    // Owns the detector's lifetime: closing it while a frame is still being
    // processed is what crashed the app (see ScannerLease).
    val lease = remember(scanner) { ScannerLease(scanner) }
    // The analyzer runs per frame, so a broken detector would otherwise flood
    // Sentry; one report per screen visit is enough to see that it fails.
    val scanFailureReported = remember { AtomicBoolean(false) }
    val reportScanFailure = { e: Exception ->
        if (scanFailureReported.compareAndSet(false, true)) mainHandler.post { onScanFailure(e) }
    }
    val cameraProviderRef = remember { arrayOfNulls<ProcessCameraProvider>(1) }
    val imageAnalysisRef = remember { arrayOfNulls<ImageAnalysis>(1) }

    DisposableEffect(Unit) {
        onDispose {
            disposed.set(true)
            // clearAnalyzer() and unbindAll() stop new frames from reaching the
            // executor before it is shut down; CameraX itself catches a rejected
            // frame dispatch, the Tasks API below does not.
            imageAnalysisRef[0]?.clearAnalyzer()
            cameraProviderRef[0]?.unbindAll()
            analyzerExecutor.shutdown()
            // Closes the detector right away when nothing is in flight, otherwise
            // the last completion listener does it — on the main thread, which is
            // where ML Kit requires close() to run.
            lease.release()
        }
    }

    AndroidView(
        factory = { ctx ->
            val previewView =
                PreviewView(ctx).apply {
                    // COMPATIBLE draws the preview into the view hierarchy with a
                    // TextureView instead of a separate SurfaceView layer behind the
                    // window. That is the mode Compose overlays composite against
                    // predictably, and it is what the viewfinder dimming assumes.
                    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
                }
            val cameraProviderFuture = ProcessCameraProvider.getInstance(ctx)

            cameraProviderFuture.addListener({
                if (disposed.get() || lifecycleOwner.lifecycle.currentState == Lifecycle.State.DESTROYED) {
                    return@addListener
                }
                try {
                    val cameraProvider = cameraProviderFuture.get()
                    cameraProviderRef[0] = cameraProvider

                    val preview =
                        Preview.Builder().build().also {
                            it.surfaceProvider = previewView.surfaceProvider
                        }

                    val resolutionSelector =
                        ResolutionSelector
                            .Builder()
                            .setResolutionStrategy(
                                ResolutionStrategy(
                                    Size(1280, 720),
                                    ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER,
                                ),
                            ).build()

                    val imageAnalysis =
                        ImageAnalysis
                            .Builder()
                            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                            .setResolutionSelector(resolutionSelector)
                            .build()
                    imageAnalysisRef[0] = imageAnalysis

                    imageAnalysis.setAnalyzer(analyzerExecutor) { imageProxy ->
                        if (disposed.get() || !isScanning()) {
                            imageProxy.close()
                            return@setAnalyzer
                        }
                        val mediaImage = imageProxy.image
                        if (mediaImage == null) {
                            imageProxy.close()
                            return@setAnalyzer
                        }
                        // Reserves the detector for this frame so onDispose cannot
                        // close it (and cancel the task) while it is being used.
                        val detector = lease.acquire()
                        if (detector == null) {
                            imageProxy.close()
                            return@setAnalyzer
                        }
                        try {
                            val image =
                                InputImage.fromMediaImage(
                                    mediaImage,
                                    imageProxy.imageInfo.rotationDegrees,
                                )
                            detector
                                .process(image)
                                // Deliberately without an executor: the Tasks API then
                                // dispatches to the main thread, which — unlike the
                                // analyzer executor — is never shut down. Handing these
                                // listeners the executor that onDispose terminates made
                                // a task completing (or being cancelled) afterwards
                                // throw RejectedExecutionException from the Tasks
                                // dispatcher, killing the process (BISSBILANZ-3G).
                                .addOnSuccessListener { barcodes ->
                                    if (!disposed.get()) {
                                        barcodes.firstOrNull()?.rawValue?.let(onBarcodeScanned)
                                    }
                                }.addOnFailureListener { e ->
                                    if (!disposed.get()) reportScanFailure(e)
                                }.addOnCompleteListener {
                                    imageProxy.close()
                                    lease.finish()
                                }
                        } catch (e: Exception) {
                            lease.finish()
                            imageProxy.close()
                            reportScanFailure(e)
                        }
                    }

                    // A device (or emulator) with no back camera would otherwise fail
                    // the bind and leave nothing but a black screen behind.
                    val selector =
                        when {
                            cameraProvider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA) ->
                                CameraSelector.DEFAULT_BACK_CAMERA

                            cameraProvider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA) ->
                                CameraSelector.DEFAULT_FRONT_CAMERA

                            else -> throw IllegalStateException("No camera available to bind")
                        }

                    cameraProvider.unbindAll()
                    val cam =
                        cameraProvider.bindToLifecycle(
                            lifecycleOwner,
                            selector,
                            preview,
                            imageAnalysis,
                        )
                    onCameraReady(cam)

                    previewView.setOnTouchListener { view, event ->
                        when (event.action) {
                            // Rejecting ACTION_DOWN tells the system this view does
                            // not want the gesture, so the ACTION_UP that triggers
                            // focusing never arrived and "tap to focus" did nothing.
                            MotionEvent.ACTION_DOWN -> true
                            MotionEvent.ACTION_UP -> {
                                val point = previewView.meteringPointFactory.createPoint(event.x, event.y)
                                val action =
                                    FocusMeteringAction
                                        .Builder(point)
                                        .setAutoCancelDuration(3, TimeUnit.SECONDS)
                                        .build()
                                cam.cameraControl.startFocusAndMetering(action)
                                view.performClick()
                                true
                            }

                            else -> false
                        }
                    }
                } catch (e: Exception) {
                    // Losing the camera used to surface as a permanently black
                    // viewfinder with a dead flash button and nothing in Sentry.
                    onCameraError(e)
                }
            }, ContextCompat.getMainExecutor(ctx))

            previewView
        },
        modifier = Modifier.fillMaxSize(),
    )
}

/**
 * Keeps the ML Kit detector alive until every frame handed to it has been
 * processed, and closes it exactly once afterwards.
 *
 * `BarcodeScanner.close()` cancels the tasks still in flight, and the
 * play-services Tasks API then dispatches that cancellation to each listener's
 * executor. Closing the detector and shutting the analyzer executor down in the
 * same `onDispose` therefore posted the cancellation to a terminated executor,
 * which throws `RejectedExecutionException` on the main thread and takes the
 * process down (Sentry BISSBILANZ-3G).
 *
 * `acquire`/`finish` run on the analyzer thread and the main thread
 * respectively, so the bookkeeping is guarded by a lock.
 */
private class ScannerLease(
    private val scanner: BarcodeScanner,
) {
    private val lock = Any()
    private var inFlight = 0
    private var released = false
    private var closed = false

    /** The detector to process one frame with, or null once the screen is gone. */
    fun acquire(): BarcodeScanner? =
        synchronized(lock) {
            if (released) {
                null
            } else {
                inFlight++
                scanner
            }
        }

    /** Called once per [acquire], when that frame's task has completed. */
    fun finish() {
        synchronized(lock) {
            inFlight--
            closeIfIdle()
        }
    }

    /** No more frames will be processed; close as soon as the last one is done. */
    fun release() {
        synchronized(lock) {
            released = true
            closeIfIdle()
        }
    }

    private fun closeIfIdle() {
        if (released && inFlight == 0 && !closed) {
            closed = true
            scanner.close()
        }
    }
}
