package com.bissbilanz.android.ui.components

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.FlashOff
import androidx.compose.material.icons.filled.FlashOn
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.LocalIsDarkTheme

// The chrome around a live camera (barcode scanner, barcode capture) and a photo being
// framed (crop, review). A camera image is dark whatever the app's appearance, so these
// surfaces always draw with the dark Ledger palette while the camera or photo shows.

/**
 * Renders [content] in the dark Ledger theme while [cameraOn], and in the app's own theme
 * otherwise (a permission prompt, a camera error). [statusBar] also switches the status bar
 * to light icons while the dark chrome is behind it.
 */
@Composable
fun CameraTheme(
    cameraOn: Boolean,
    statusBar: Boolean = false,
    content: @Composable () -> Unit,
) {
    if (statusBar && cameraOn) LightStatusBarIcons()
    BissbilanzTheme(darkTheme = cameraOn || LocalIsDarkTheme.current, content = content)
}

@Composable
private fun LightStatusBarIcons() {
    val activity = LocalActivity.current ?: return
    val view = LocalView.current
    DisposableEffect(activity, view) {
        val controller = WindowCompat.getInsetsController(activity.window, view)
        val previous = controller.isAppearanceLightStatusBars
        controller.isAppearanceLightStatusBars = false
        onDispose { controller.isAppearanceLightStatusBars = previous }
    }
}

/**
 * The top bar over a camera: a Close text action, the title and, when the camera has a
 * flash, the torch toggle. [overCamera] gives it a translucent ground so the preview shows
 * through; without a camera it is the plain ground of [AppTopBar].
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CameraTopBar(
    title: String,
    onClose: () -> Unit,
    overCamera: Boolean,
    hasFlash: Boolean,
    torchOn: Boolean,
    onToggleTorch: () -> Unit,
) {
    val ground = Ledger.colors.ground
    TopAppBar(
        title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        navigationIcon = {
            HeaderTextAction(
                stringResource(R.string.scan_barcode_close),
                onClose,
                modifier = Modifier.padding(start = Dimens.ScreenPadding - 16.dp),
                dismiss = true,
            )
        },
        actions = {
            if (hasFlash) {
                HeaderIconAction(
                    if (torchOn) Icons.Default.FlashOn else Icons.Default.FlashOff,
                    stringResource(if (torchOn) R.string.scan_barcode_flash_off else R.string.scan_barcode_flash_on),
                    onToggleTorch,
                )
            }
        },
        colors =
            TopAppBarDefaults.topAppBarColors(
                containerColor = if (overCamera) ground.copy(alpha = 0.72f) else ground,
                scrolledContainerColor = if (overCamera) ground.copy(alpha = 0.72f) else ground,
                titleContentColor = Ledger.colors.ink,
                navigationIconContentColor = Ledger.colors.ink,
                actionIconContentColor = Ledger.colors.ink,
            ),
    )
}

/**
 * The barcode viewfinder: the preview dimmed around a centred landscape window, which is
 * outlined in [frameColor] (ink while scanning, accent while looking up, destructive when
 * nothing was found).
 */
@Composable
fun ViewfinderOverlay(
    frameColor: Color,
    modifier: Modifier = Modifier,
) {
    val dim = Ledger.colors.ground.copy(alpha = 0.6f)
    Canvas(modifier = modifier.fillMaxSize()) {
        val rectWidth = size.width * 0.7f
        val rectHeight = rectWidth * 0.6f
        val left = (size.width - rectWidth) / 2
        val top = (size.height - rectHeight) / 2

        // Dim around the viewfinder with four solid rects. Filling the whole screen and
        // punching the hole with BlendMode.Clear only works while the preview lives in its
        // own SurfaceView layer underneath the window; where PreviewView draws into the view
        // hierarchy instead, Clear erased the camera image and left the viewfinder as a
        // black rectangle.
        drawRect(color = dim, size = Size(size.width, top))
        drawRect(color = dim, topLeft = Offset(0f, top + rectHeight), size = Size(size.width, size.height - top - rectHeight))
        drawRect(color = dim, topLeft = Offset(0f, top), size = Size(left, rectHeight))
        drawRect(color = dim, topLeft = Offset(left + rectWidth, top), size = Size(size.width - left - rectWidth, rectHeight))

        val radius = Dimens.LargeRadius.toPx()
        drawRoundRect(
            color = frameColor,
            topLeft = Offset(left, top),
            size = Size(rectWidth, rectHeight),
            cornerRadius = CornerRadius(radius, radius),
            style = Stroke(width = 2.dp.toPx()),
        )
    }
}

/**
 * The panel at the bottom of a camera screen: ground, a hairline on top, the status of the
 * scan and its actions, clear of the navigation bar.
 */
@Composable
fun CameraStatusPanel(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier = modifier.fillMaxWidth().background(Ledger.colors.ground)) {
        HairlineRule()
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.navigationBars)
                    .padding(horizontal = Dimens.ScreenPadding, vertical = 18.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
            content = content,
        )
    }
}

/** A message centred on the screen in place of the camera (no permission, no camera). */
@Composable
fun CameraUnavailable(
    message: String,
    modifier: Modifier = Modifier,
    action: (@Composable () -> Unit)? = null,
) {
    Box(modifier = modifier.fillMaxSize().padding(Dimens.ScreenPadding), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text(
                message,
                style = Ledger.type.body,
                color = Ledger.colors.ink,
                textAlign = TextAlign.Center,
            )
            action?.invoke()
        }
    }
}
