package com.bissbilanz.android

import androidx.annotation.StringRes
import androidx.compose.ui.test.ComposeTimeoutException
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import androidx.compose.ui.test.printToString
import com.bissbilanz.android.ui.screens.DashboardTestTags

private const val TIMEOUT_MILLIS = 30_000L

fun AndroidComposeTestRule<*, *>.string(
    @StringRes id: Int,
    vararg args: Any,
): String = activity.getString(id, *args)

fun AndroidComposeTestRule<*, *>.waitForNode(matcher: SemanticsMatcher): SemanticsNodeInteraction {
    try {
        waitUntil(TIMEOUT_MILLIS) { onAllNodes(matcher).fetchSemanticsNodes().size == 1 }
    } catch (e: ComposeTimeoutException) {
        val screen = runCatching { onAllNodes(isRoot()).printToString() }.getOrElse { "unavailable: $it" }
        throw AssertionError("Expected exactly one node (${matcher.description}) within $TIMEOUT_MILLIS ms. Screen:\n$screen", e)
    }
    return onNode(matcher)
}

fun dayTitle(label: String): SemanticsMatcher = hasTestTag(DashboardTestTags.DAY_TITLE) and hasText(label)
