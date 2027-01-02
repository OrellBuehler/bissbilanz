package com.bissbilanz.android.ui.screens

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.navigation.compose.rememberNavController
import com.bissbilanz.android.outbox.AiReplyPayload
import com.bissbilanz.android.outbox.Outbox
import com.bissbilanz.android.outbox.OutboxItem
import com.bissbilanz.android.screenshots.ScreenshotApp
import com.bissbilanz.android.screenshots.SeededApp
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import io.mockk.spyk
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.GlobalContext
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Signing out deletes what the server does not have yet, so it asks first. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = ScreenshotApp::class)
class SettingsSignOutTest {
    private val waiting = MutableStateFlow(emptyList<OutboxItem>())

    @get:Rule(order = 0)
    val seeded =
        SeededApp(
            module {
                single<Outbox> { mockk(relaxed = true) { every { items } returns waiting } }
                single<BissbilanzApi> { mockk(relaxed = true) { coEvery { getPreferencesResponse() } coAnswers { awaitCancellation() } } }
            },
        )

    @get:Rule(order = 1)
    val compose = createComposeRule()

    private fun openSettings() {
        val koin = GlobalContext.get()
        // Settings asks the server which sign-in buttons to show.
        val auth = spyk(koin.get<AuthManager>()) { coEvery { fetchLoginProviders() } returns null }
        koin.loadModules(listOf(module { single<AuthManager> { auth } }))
        koin.get<AppModeManager>().setMode(AppMode.SYNCED)
        compose.setContent { BissbilanzTheme { SettingsScreen(rememberNavController()) } }
        compose.waitUntil(5_000) { compose.onAllNodes(hasText("Sign out")).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Sign out").performScrollTo().performClick()
    }

    @Test
    fun asksBeforeItDeletesAMessageThatWaits() {
        waiting.value = listOf(OutboxItem("reply", "ai-tasks", 0, AiReplyPayload("task", "It was 3 eggs")))
        openSettings()
        compose
            .onNodeWithText("1 change or message has not been sent yet. Signing out removes it from this device.")
            .assertExists()
        compose.onNodeWithText("Cancel").performClick()
        compose.onAllNodesWithText("Changes not sent yet").assertCountEquals(0)
    }

    @Test
    fun asksNothingWithEverythingSent() {
        openSettings()
        compose.onAllNodesWithText("Changes not sent yet").assertCountEquals(0)
    }
}
