package com.bissbilanz.android.ui.screens

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.screenshots.PHONE
import com.bissbilanz.android.screenshots.ScreenshotApp
import com.bissbilanz.android.screenshots.SeededApp
import com.bissbilanz.android.screenshots.settle
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.repository.WeightRepository
import io.mockk.every
import io.mockk.spyk
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.onStart
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.GlobalContext
import org.koin.core.context.loadKoinModules
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class WeightScreenScrollTest {
    @get:Rule(order = 0)
    val seeded = SeededApp()

    @get:Rule(order = 1)
    val compose = createComposeRule()

    @Test
    fun opensAtTheTopWhenTheEntriesLoadAfterTheTrend() {
        seeded.open("weight")
        val entriesLoaded = CompletableDeferred<Unit>()
        val repo = GlobalContext.get().get<WeightRepository>()
        val slowEntries = spyk(repo) { every { entries() } returns repo.entries().onStart { entriesLoaded.await() } }
        loadKoinModules(module { single { slowEntries } })

        compose.setContent { BissbilanzTheme { AppNavigation() } }
        compose.settle("Weight target", "History")
        entriesLoaded.complete(Unit)
        compose.settle("Weight target", "76.8")

        val offsets =
            compose
                .onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange))
                .fetchSemanticsNodes()
                .map { it.config[SemanticsProperties.VerticalScrollAxisRange].value() }
        assertTrue("the weight log is a scrolling list", offsets.isNotEmpty())
        assertEquals("the weight log opens at the top", offsets.map { 0f }, offsets)
    }
}
