package com.bissbilanz.android.screenshots

import android.graphics.Bitmap
import androidx.annotation.StringRes
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.compose.ui.test.onLast
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureRoboImage
import com.github.takahirom.roborazzi.captureScreenRoboImage
import org.robolectric.RuntimeEnvironment
import java.io.File
import java.util.Locale
import kotlin.math.roundToInt

/**
 * What one marker of a help center screenshot points at: the nodes [parts] find, as one box.
 * Each part is a matcher and which of its matches, in reading order, is meant.
 */
class Spot(
    val parts: List<Pair<SemanticsMatcher, Int>>,
    val unmerged: Boolean = false,
)

fun spot(
    vararg matchers: SemanticsMatcher,
    index: Int = 0,
    unmerged: Boolean = false,
) = Spot(matchers.map { it to index }, unmerged)

fun string(
    @StringRes id: Int,
    vararg args: Any,
): String = RuntimeEnvironment.getApplication().getString(id, *args)

/** A node with the app's own string [id] as its text or description, in the language of the run. */
fun labelled(
    @StringRes id: Int,
    vararg args: Any,
): SemanticsMatcher = string(id, *args).let { hasText(it, ignoreCase = true) or hasContentDescription(it, ignoreCase = true) }

/**
 * The screen as `static/help/<name>.png` of the web app, and where its [spots] are as
 * `src/lib/help/shots/<name>.json`: percentages of the picture, which the help center draws its
 * numbered markers from. Recording writes both, verifying compares both.
 *
 * [from] and [to] cut a strip out of a screen that is longer than what the guide talks about.
 */
@OptIn(ExperimentalRoborazziApi::class)
fun ComposeContentTestRule.captureGuide(
    name: String,
    spots: Map<String, Spot>,
    from: Spot? = null,
    to: Spot? = null,
) {
    val image = "$FROM_GOLDENS/static/help/$name.png"
    val metrics = RuntimeEnvironment.getApplication().resources.displayMetrics
    var area = Rect(0f, 0f, metrics.widthPixels.toFloat(), metrics.heightPixels.toFloat())
    if (from == null && to == null) {
        captureScreenRoboImage(image)
    } else {
        val margin = CUT_MARGIN_DP * metrics.density
        val top = from?.let { box(it).top - margin } ?: 0f
        val bottom = to?.let { box(it).bottom + margin } ?: area.bottom
        area = Rect(0f, top.coerceAtLeast(0f), area.right, bottom.coerceAtMost(area.bottom))
        val screen = onAllNodes(isRoot()).onLast().captureToImage().asAndroidBitmap()
        Bitmap
            .createBitmap(screen, 0, area.top.roundToInt(), screen.width, area.height.roundToInt())
            .captureRoboImage(image)
    }
    compareSpots(name, area, spots.mapValues { (_, spot) -> box(spot) })
}

/** Where [spot] is in the topmost window: a sheet hides what the screen under it shows. */
private fun ComposeContentTestRule.box(spot: Spot): Rect {
    val window = onAllNodes(isRoot()).fetchSemanticsNodes().last().id
    return spot.parts
        .map { (matcher, index) ->
            val nodes =
                onAllNodes(matcher, useUnmergedTree = spot.unmerged)
                    .fetchSemanticsNodes()
                    .filter { node -> generateSequence(node) { it.parent }.last().id == window }
                    .map { it.onScreen() }
                    .filter { it.width > 0 && it.height > 0 }
                    .sortedWith(compareBy({ it.top }, { it.left }))
            checkNotNull(nodes.getOrNull(index)) { "No node $index matches ${matcher.description}" }
        }.reduce { a, b -> Rect(minOf(a.left, b.left), minOf(a.top, b.top), maxOf(a.right, b.right), maxOf(a.bottom, b.bottom)) }
}

private fun SemanticsNode.onScreen() = Rect(positionOnScreen, boundsInWindow.size)

private fun compareSpots(
    name: String,
    area: Rect,
    boxes: Map<String, Rect>,
) {
    fun share(
        value: Float,
        of: Float,
    ) = String.format(Locale.ROOT, "%.2f", value / of * 100).toDouble()

    val json =
        buildString {
            append("{\n\t\"width\": ${area.width.roundToInt()},\n\t\"height\": ${area.height.roundToInt()},\n\t\"spots\": {\n")
            append(
                boxes.entries.joinToString(",\n") { (key, box) ->
                    check(box.top >= area.top && box.bottom <= area.bottom && box.left >= 0 && box.right <= area.right) {
                        "$key lies outside of $name: $box in $area"
                    }
                    "\t\t\"$key\": { \"x\": ${share(box.left, area.width)}, \"y\": ${share(box.top - area.top, area.height)}, " +
                        "\"w\": ${share(box.width, area.width)}, \"h\": ${share(box.height, area.height)} }"
                },
            )
            append("\n\t}\n}\n")
        }
    val file = File("$FROM_MODULE/src/lib/help/shots/$name.json")
    if (System.getProperty("roborazzi.test.record") == "true") {
        checkNotNull(file.parentFile).mkdirs()
        file.writeText(json)
    } else if (System.getProperty("roborazzi.test.verify") == "true") {
        check(file.exists() && file.readText() == json) {
            "The markers of the help center screenshot $name moved: record it again (mobile/CLAUDE.md, Help center screenshots)"
        }
    }
}

private const val CUT_MARGIN_DP = 16

/** From the module, where the tests run, and from the golden folder to the repository root. */
private const val FROM_MODULE = "../.."
private const val FROM_GOLDENS = "../../../../.."
