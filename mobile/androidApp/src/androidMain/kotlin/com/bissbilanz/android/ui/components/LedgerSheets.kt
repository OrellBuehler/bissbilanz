package com.bissbilanz.android.ui.components

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalBottomSheetProperties
import androidx.compose.material3.SheetState
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.GraphicsLayerScope
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import kotlinx.coroutines.launch
import kotlin.math.min

// The one bottom sheet of the app: ground colour, no drag handle, a hairline along its
// rounded top edge, a header with Close, the content, and an optional bottom action bar.

private val SheetShape = RoundedCornerShape(topStart = Dimens.LargeRadius, topEnd = Dimens.LargeRadius)

/**
 * Material's modal bottom sheet in the Ledger look: ground colour, no drag handle, no tonal
 * tint, radius 12 at the top and a hairline along that top edge, so the sheet stays distinct
 * from the dimmed screen in dark mode (where the ground and the scrim are nearly the same).
 * Its content is usually a [LedgerSheetContent], or a custom layout under a [LedgerSheetHeader].
 *
 * Back is taken here, not by Material: its sheet stays shrunk after a cancelled back swipe
 * (Material 3 1.5 animates the shrink away in the job the cancel has just cancelled). The sheet
 * shrinks toward the bottom of the screen as Material's does, a cancel settles it back, and a
 * release hides it and then calls [onDismissRequest].
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerBottomSheet(
    onDismissRequest: () -> Unit,
    modifier: Modifier = Modifier,
    sheetState: SheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    properties: ModalBottomSheetProperties = ModalBottomSheetProperties(),
    content: @Composable ColumnScope.() -> Unit,
) {
    val edge = Ledger.colors.hairline
    val gesture = rememberBackGesture()
    val scope = rememberCoroutineScope()
    ModalBottomSheet(
        onDismissRequest = onDismissRequest,
        modifier = modifier.sheetBackGesture(gesture, sheetState),
        sheetState = sheetState,
        shape = SheetShape,
        containerColor = Ledger.colors.ground,
        contentColor = Ledger.colors.ink,
        tonalElevation = 0.dp,
        dragHandle = null,
        properties =
            ModalBottomSheetProperties(
                securePolicy = properties.securePolicy,
                shouldDismissOnBackPress = false,
                shouldDismissOnClickOutside = properties.shouldDismissOnClickOutside,
            ),
    ) {
        BackGestureHandler(gesture, enabled = properties.shouldDismissOnBackPress && sheetState.isVisible) {
            scope.launch { sheetState.hide() }.invokeOnCompletion { if (!sheetState.isVisible) onDismissRequest() }
        }
        Column(
            modifier = Modifier.fillMaxWidth().sheetContentBackGesture(gesture).sheetTopEdge(edge),
            content = content,
        )
    }
}

private val SheetShrinkX = 48.dp
private val SheetShrinkY = 24.dp

private fun GraphicsLayerScope.sheetScaleX(progress: Float) = 1f - min(SheetShrinkX.toPx(), size.width) * progress / size.width

private fun GraphicsLayerScope.sheetScaleY(progress: Float) = 1f - min(SheetShrinkY.toPx(), size.height) * progress / size.height

// Applied outside Material's offset, so the pivot at offset + height is the sheet's bottom edge.
@OptIn(ExperimentalMaterial3Api::class)
private fun Modifier.sheetBackGesture(
    gesture: BackGesture,
    sheetState: SheetState,
): Modifier =
    graphicsLayer {
        val progress = gesture.progress
        // requireOffset() throws while Material's offset is still NaN (Material checks isNaN on its
        // internal offset). It only is before the sheet first settles: a visible sheet has one.
        if (progress > 0f && sheetState.isVisible && size.width > 0f && size.height > 0f) {
            scaleX = sheetScaleX(progress)
            scaleY = sheetScaleY(progress)
            transformOrigin = TransformOrigin(0.5f, (sheetState.requireOffset() + size.height) / size.height)
        }
    }

// Undoes the sheet's extra vertical shrink, so the content keeps its proportions.
private fun Modifier.sheetContentBackGesture(gesture: BackGesture): Modifier =
    graphicsLayer {
        val progress = gesture.progress
        if (progress > 0f && size.width > 0f && size.height > 0f) {
            scaleY = sheetScaleX(progress) / sheetScaleY(progress)
            transformOrigin = TransformOrigin(0.5f, 0f)
        }
    }

/**
 * The hairline along a sheet's top edge, following its rounded corners. Drawn on the sheet's
 * content rather than as a border on the sheet, which Material would draw around the whole
 * sheet, off screen and under the navigation bar.
 */
private fun Modifier.sheetTopEdge(color: Color): Modifier =
    drawBehind {
        val stroke = Dimens.Hairline.toPx()
        val radius = Dimens.LargeRadius.toPx()
        val inset = stroke / 2
        val diameter = radius * 2 - stroke
        val right = size.width - inset
        val path =
            Path().apply {
                moveTo(inset, radius)
                arcTo(Rect(inset, inset, inset + diameter, inset + diameter), 180f, 90f, false)
                lineTo(right - diameter / 2, inset)
                arcTo(Rect(right - diameter, inset, right, inset + diameter), 270f, 90f, false)
            }
        drawPath(path, color, style = Stroke(width = stroke))
    }

/**
 * A sheet's header: [eyebrow] over the 22sp [title], [leading] (a photo) before it, [actions]
 * and the secondary "Close" after it. The caller places it on the screen padding, 20dp below
 * the sheet's top edge ([LedgerSheetContent] does).
 */
@Composable
fun LedgerSheetHeader(
    title: String,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    eyebrow: String? = null,
    titleMaxLines: Int = 1,
    closeEnabled: Boolean = true,
    leading: (@Composable RowScope.() -> Unit)? = null,
    actions: @Composable RowScope.() -> Unit = {},
) {
    ScreenHeader(
        title = title,
        eyebrow = eyebrow,
        modifier = modifier,
        leading = leading,
        titleContent =
            if (titleMaxLines > 1) {
                {
                    Text(
                        title,
                        style = Ledger.type.title,
                        color = Ledger.colors.ink,
                        maxLines = titleMaxLines,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            } else {
                null
            },
    ) {
        actions()
        HeaderTextAction(stringResource(R.string.action_close), onClose, enabled = closeEnabled, dismiss = true)
    }
}

/**
 * The inside of a form sheet: a [LedgerSheetHeader] on the screen padding, the scrolling
 * [content] column, and an optional [bottomBar] — the content of a [BottomActionBar], usually
 * a [Stepper] and a large [PrimaryButton] — that stays put under it. The content only takes
 * the height it needs, so a short sheet stays short.
 */
@Composable
fun LedgerSheetContent(
    title: String,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    eyebrow: String? = null,
    titleMaxLines: Int = 1,
    closeEnabled: Boolean = true,
    leading: (@Composable RowScope.() -> Unit)? = null,
    actions: @Composable RowScope.() -> Unit = {},
    scrollState: ScrollState = rememberScrollState(),
    contentSpacing: Dp = 0.dp,
    bottomBar: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier = modifier.fillMaxWidth().imePadding()) {
        LedgerSheetHeader(
            title = title,
            onClose = onClose,
            eyebrow = eyebrow,
            titleMaxLines = titleMaxLines,
            closeEnabled = closeEnabled,
            leading = leading,
            actions = actions,
            modifier = Modifier.padding(horizontal = Dimens.ScreenPadding).padding(top = Dimens.SheetTopPadding),
        )
        Spacer(Modifier.height(Dimens.HeaderGap))
        Column(
            modifier =
                Modifier
                    .weight(1f, fill = false)
                    .verticalScroll(scrollState)
                    .padding(horizontal = Dimens.ScreenPadding)
                    .padding(bottom = if (bottomBar == null) Dimens.ScreenPadding else Dimens.CardGap),
            verticalArrangement = Arrangement.spacedBy(contentSpacing),
            content = content,
        )
        if (bottomBar != null) BottomActionBar(content = bottomBar)
    }
}
