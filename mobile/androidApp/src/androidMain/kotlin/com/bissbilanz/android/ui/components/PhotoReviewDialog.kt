package com.bissbilanz.android.ui.components

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

/**
 * Full preview of a photo that is uploaded as it is (no crop), with the "Remove background"
 * toggle. [onConfirm] gets the photo to use and whether it is a transparent cut-out. Like the
 * cropper it draws on the dark Ledger ground whatever the app's appearance.
 */
@Composable
fun PhotoReviewDialog(
    bitmap: Bitmap,
    onCancel: () -> Unit,
    onConfirm: (Bitmap, Boolean) -> Unit,
) {
    Dialog(
        onDismissRequest = onCancel,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        CameraTheme(cameraOn = true) {
            val cutout = rememberCutoutState(bitmap)
            val shown = cutout.shown
            val gesture = rememberBackGesture()
            BackGestureHandler(gesture, enabled = true, onBack = onCancel)

            Box(
                modifier =
                    Modifier
                        .backGestureSurface(gesture, fullScreen = true)
                        .fillMaxSize()
                        .background(Ledger.colors.ground),
            ) {
                Box(
                    modifier =
                        Modifier
                            .align(Alignment.Center)
                            .fillMaxWidth()
                            .aspectRatio(shown.width.toFloat() / shown.height),
                ) {
                    if (cutout.transparent) Checkerboard(Modifier.fillMaxSize())
                    Image(
                        bitmap = shown.asImageBitmap(),
                        contentDescription = null,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.fillMaxSize(),
                    )
                }

                Row(
                    modifier =
                        Modifier
                            .align(Alignment.TopCenter)
                            .fillMaxWidth()
                            .safeDrawingPadding()
                            .padding(start = Dimens.ScreenPadding - 4.dp, end = Dimens.ScreenPadding, top = 12.dp, bottom = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    HeaderTextAction(stringResource(R.string.food_image_crop_cancel), onCancel, dismiss = true)
                    PrimaryButton(
                        text = stringResource(R.string.food_image_crop_confirm),
                        onClick = { onConfirm(shown, cutout.transparent) },
                        enabled = !cutout.busy,
                    )
                }

                CutoutToggle(
                    cutout,
                    modifier =
                        Modifier
                            .align(Alignment.BottomCenter)
                            .safeDrawingPadding()
                            .padding(Dimens.ScreenPadding),
                )
            }
        }
    }
}
