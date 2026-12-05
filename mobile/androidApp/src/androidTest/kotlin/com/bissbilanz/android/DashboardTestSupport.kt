package com.bissbilanz.android

import androidx.annotation.StringRes
import androidx.compose.ui.test.ComposeTimeoutException
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import androidx.compose.ui.test.junit4.ComposeTestRule
import androidx.compose.ui.test.printToString
import com.bissbilanz.android.ui.screens.DashboardTestTags

const val TIMEOUT_MILLIS = 30_000L

fun AndroidComposeTestRule<*, *>.string(
    @StringRes id: Int,
    vararg args: Any,
): String = activity.getString(id, *args)

fun ComposeTestRule.waitForNode(
    matcher: SemanticsMatcher,
    timeoutMillis: Long = TIMEOUT_MILLIS,
): SemanticsNodeInteraction {
    awaitCondition("exactly one node (${matcher.description})", timeoutMillis) {
        onAllNodes(matcher).fetchSemanticsNodes().size == 1
    }
    return onNode(matcher)
}

fun ComposeTestRule.awaitCondition(
    description: String,
    timeoutMillis: Long = TIMEOUT_MILLIS,
    condition: () -> Boolean,
) {
    try {
        waitUntil(timeoutMillis, condition)
    } catch (e: ComposeTimeoutException) {
        throw AssertionError("Expected $description within $timeoutMillis ms. Screen:\n${screenDump()}", e)
    }
}

fun ComposeTestRule.screenDump(): String =
    runCatching { onAllNodes(isRoot()).printToString(maxDepth = Int.MAX_VALUE) }.getOrElse { "unavailable: $it" }

fun dayTitle(label: String): SemanticsMatcher = hasTestTag(DashboardTestTags.DAY_TITLE) and hasText(label)
