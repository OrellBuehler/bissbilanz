package com.bissbilanz.android.navigation

import android.app.Application
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertSame

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = PendingNavigationTest.TestApp::class)
class PendingNavigationTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    @Before
    fun clearPendingRoute() {
        PendingNavigation.route.value?.let { PendingNavigation.consume(it) }
        PendingNavigation.consumeFoodQuery()
        PendingLogConfirmation.consume()
        PendingPackageImport.request.value?.let { PendingPackageImport.consume(it) }
        PendingChatShare.request.value?.let { PendingChatShare.consume(it) }
    }

    @Test
    fun routeRequestedBeforeTheNavHostExistsStillNavigates() {
        // What a launcher shortcut does: MainActivity reads the intent in onCreate,
        // long before there is a nav host to receive the route.
        PendingNavigation.request("scanner")

        composeTestRule.setContent { NavShell() }
        awaitText("scanner screen")

        composeTestRule.onNodeWithText("scanner screen").assertIsDisplayed()
        assertNull(PendingNavigation.route.value)
    }

    @Test
    fun routeRequestedWhileTheAppIsRunningNavigates() {
        composeTestRule.setContent { NavShell() }
        awaitText("dashboard screen")

        PendingNavigation.request("weight")
        awaitText("weight screen")

        composeTestRule.onNodeWithText("weight screen").assertIsDisplayed()
    }

    @Test
    fun theSameRouteCanBeRequestedAgainAfterItWasConsumed() {
        composeTestRule.setContent { NavShell() }
        awaitText("dashboard screen")

        PendingNavigation.request("weight")
        awaitText("weight screen")

        PendingNavigation.request("scanner")
        awaitText("scanner screen")

        PendingNavigation.request("weight")
        awaitText("weight screen")
    }

    @Test
    fun requestFoodSearchQueuesTheRouteAndTheQuery() {
        PendingNavigation.requestFoodSearch("banana")

        assertEquals("foods", PendingNavigation.route.value)
        assertEquals("banana", PendingNavigation.consumeFoodQuery())
        // Claimed once; a second read finds nothing left to consume.
        assertNull(PendingNavigation.consumeFoodQuery())
    }

    @Test
    fun foodQueryIsObservableUntilConsumed() {
        PendingNavigation.requestFoodSearch("apple")

        assertEquals("apple", PendingNavigation.foodQuery.value)
        PendingNavigation.consumeFoodQuery()
        assertNull(PendingNavigation.foodQuery.value)
    }

    @Test
    fun pendingLogConfirmationIsClearedOnceConsumed() {
        PendingLogConfirmation.request("entry-1", "Logged Banana")

        val confirmation = PendingLogConfirmation.confirmation.value
        assertEquals("entry-1", confirmation?.entryId)
        assertEquals("Logged Banana", confirmation?.message)

        PendingLogConfirmation.consume()
        assertNull(PendingLogConfirmation.confirmation.value)
    }

    @Test
    fun aSharedFoodPackageOpensTheImportScreenEvenBeforeTheNavHostExists() {
        // What tapping a .bissbilanz file does on a cold start: the intent is read in onCreate.
        PendingPackageImport.request(PendingPackageImport.Request("Lasagne.bissbilanz", "/cache/incoming/a.pkg"))

        composeTestRule.setContent { NavShell() }
        awaitText("package screen")

        composeTestRule.onNodeWithText("package screen").assertIsDisplayed()
    }

    @Test
    fun aSharedFoodPackageOpensTheImportScreenWhileTheAppIsRunning() {
        composeTestRule.setContent { NavShell() }
        awaitText("dashboard screen")

        PendingPackageImport.request(PendingPackageImport.Request("Lasagne.bissbilanz", "/cache/incoming/a.pkg"))
        awaitText("package screen")
    }

    @Test
    fun aFoodPackageRequestStaysUntilTheImportScreenClaimsIt() {
        val request = PendingPackageImport.Request("Lasagne.bissbilanz", "/cache/incoming/a.pkg")
        PendingPackageImport.request(request)
        assertEquals(request, PendingPackageImport.request.value)

        // A newer file replaced it: consuming the old one must not drop the new one.
        val newer = PendingPackageImport.Request("Pizza.bissbilanz", "/cache/incoming/b.pkg")
        PendingPackageImport.request(newer)
        PendingPackageImport.consume(request)
        assertEquals(newer, PendingPackageImport.request.value)

        PendingPackageImport.consume(newer)
        assertNull(PendingPackageImport.request.value)
    }

    @Test
    fun sharedImagesOpenTheChatAndStayUntilItClaimsThem() {
        val share = PendingChatShare.Request(listOf(byteArrayOf(1)))
        PendingChatShare.request(share)

        composeTestRule.setContent { NavShell() }
        awaitText("chat screen")

        assertEquals(share, PendingChatShare.request.value)
        PendingChatShare.consume(share)
    }

    @Test
    fun sharedImagesSelectTheChatTabWhenItIsOnTheBar() {
        composeTestRule.setContent { NavShell(barRoutes = listOf("dashboard", "chat", "settings")) }
        awaitText("dashboard screen")

        val share = PendingChatShare.Request(listOf(byteArrayOf(1)))
        PendingChatShare.request(share)
        awaitText("chat screen")

        composeTestRule.runOnIdle {
            assertEquals(listOf("dashboard", "chat"), shellNavController.topRoutes())
        }
        PendingChatShare.consume(share)
    }

    @Test
    fun sharedImagesLeaveTheChatOnScreenWhereItIs() = assertShareKeepsTheChat(listOf("dashboard", "chat", "settings"))

    @Test
    fun sharedImagesLeaveAChatOpenedFromAnotherScreenWhereItIs() = assertShareKeepsTheChat(listOf("dashboard", "settings"))

    private fun assertShareKeepsTheChat(barRoutes: List<String>) {
        composeTestRule.setContent { NavShell(barRoutes = barRoutes) }
        awaitText("dashboard screen")
        composeTestRule.runOnIdle { shellNavController.openDestination("chat", barRoutes) }
        awaitText("chat screen")
        val entry = composeTestRule.runOnIdle { shellNavController.currentBackStackEntry }

        val share = PendingChatShare.Request(listOf(byteArrayOf(1)))
        PendingChatShare.request(share)
        composeTestRule.waitForIdle()

        composeTestRule.runOnIdle {
            assertSame(entry, shellNavController.currentBackStackEntry)
            assertEquals(1, chatOpened)
        }
        PendingChatShare.consume(share)
    }

    @Test
    fun sharedImagesAreDroppedWhenTheChatNeedsAnAccount() {
        PendingChatShare.request(PendingChatShare.Request(listOf(byteArrayOf(1))))

        composeTestRule.setContent { NavShell(chatAvailable = false) }
        awaitText("chat screen")

        composeTestRule.runOnIdle { assertNull(PendingChatShare.request.value) }
    }

    @Test
    fun aRouteThatIsOnTheBarSelectsItsTabInsteadOfStackingACopy() {
        composeTestRule.setContent { NavShell(barRoutes = listOf("dashboard", "weight", "settings")) }
        awaitText("dashboard screen")

        PendingNavigation.request("scanner")
        awaitText("scanner screen")
        PendingNavigation.request("weight")
        awaitText("weight screen")

        composeTestRule.runOnIdle {
            assertEquals(listOf("dashboard", "weight"), shellNavController.topRoutes())
        }
    }

    @Test
    fun aRouteThatIsNotOnTheBarIsPushedOnTop() {
        composeTestRule.setContent { NavShell(barRoutes = listOf("dashboard", "settings")) }
        awaitText("dashboard screen")

        PendingNavigation.request("scanner")
        awaitText("scanner screen")
        PendingNavigation.request("weight")
        awaitText("weight screen")

        composeTestRule.runOnIdle {
            assertEquals(listOf("scanner", "weight"), shellNavController.topRoutes())
        }
    }

    @Test
    fun aFreshStartOpensOnTheLandingTab() {
        composeTestRule.setContent { NavShell(barRoutes = listOf("dashboard", "weight", "settings"), landing = "weight") }
        awaitText("weight screen")

        composeTestRule.runOnIdle {
            assertEquals(listOf("dashboard", "weight"), shellNavController.topRoutes())
        }
    }

    @Test
    fun anEntryPointRouteWinsOverTheLandingTab() {
        PendingNavigation.request("scanner")

        composeTestRule.setContent { NavShell(barRoutes = listOf("dashboard", "weight", "settings"), landing = "weight") }
        awaitText("scanner screen")

        composeTestRule.runOnIdle {
            assertEquals(listOf("dashboard", "scanner"), shellNavController.topRoutes())
        }
    }

    @Test
    fun anEntryPointRouteToATabWithADeeperSavedScreenOpensTheTabRoot() {
        // What a widget or notification tap does after the user left a tab on a deeper
        // screen: the tab's saved stack comes back, but the route asked for its root.
        composeTestRule.setContent { NavShell(barRoutes = listOf("dashboard", "weight", "settings")) }
        awaitText("dashboard screen")
        composeTestRule.runOnIdle {
            shellNavController.selectTab("weight")
            shellNavController.navigate("weight-entry")
        }
        awaitText("weight entry screen")
        composeTestRule.runOnIdle { shellNavController.selectTab("dashboard") }
        awaitText("dashboard screen")

        PendingNavigation.request("weight")
        awaitText("weight screen")

        composeTestRule.runOnIdle {
            assertEquals(listOf("dashboard", "weight"), shellNavController.topRoutes())
        }
    }

    @Test
    fun theLandingTabIsAppliedOnceAndNotAgainAfterTheActivityIsRecreated() {
        val restorationTester = StateRestorationTester(composeTestRule)
        restorationTester.setContent { NavShell(barRoutes = listOf("dashboard", "weight", "settings"), landing = "weight") }
        awaitText("weight screen")
        composeTestRule.runOnIdle { shellNavController.selectTab("dashboard") }
        awaitText("dashboard screen")

        restorationTester.emulateSavedInstanceStateRestore()
        awaitText("dashboard screen")

        composeTestRule.runOnIdle {
            assertEquals("dashboard", shellNavController.currentDestination?.route)
            assertFalse(shellLanding.pending)
        }
    }

    @Test
    fun theShellIsHiddenOnlyUntilTheLandingTabIsOnScreen() {
        composeTestRule.setContent { NavShell(barRoutes = listOf("dashboard", "weight", "settings"), landing = "weight") }
        awaitText("weight screen")

        composeTestRule.runOnIdle { assertFalse(shellLanding.pending) }
    }

    @Test
    fun homeAsTheLandingTabNeverHidesTheShell() {
        composeTestRule.setContent { NavShell(barRoutes = listOf("dashboard", "weight", "settings")) }

        composeTestRule.runOnIdle { assertFalse(shellLanding.pending) }
    }

    private fun awaitText(text: String) {
        composeTestRule.waitUntil(timeoutMillis = 5_000) {
            composeTestRule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private lateinit var shellNavController: NavHostController
    private lateinit var shellLanding: LandingTab
    private var chatOpened = 0

    /** The route on top and the one under it. */
    private fun NavHostController.topRoutes(): List<String?> =
        listOf(previousBackStackEntry?.destination?.route, currentBackStackEntry?.destination?.route)

    /**
     * Mirrors the real shell: the handler sits outside a Scaffold whose body — the nav
     * host — is subcomposed during layout, so the graph is not there on the first frame.
     */
    @Composable
    private fun NavShell(
        barRoutes: List<String> = emptyList(),
        landing: String = NavTabs.HOME,
        chatAvailable: Boolean = true,
    ) {
        val navController = rememberNavController()
        shellNavController = navController
        val landingTab = rememberLandingTab { landing }
        shellLanding = landingTab
        PendingNavigationHandler(navController, barRoutes = { barRoutes }, landing = landingTab, chatAvailable = { chatAvailable })
        Scaffold { innerPadding ->
            NavHost(
                navController = navController,
                startDestination = "dashboard",
                modifier = Modifier.padding(innerPadding),
            ) {
                composable("dashboard") { Text("dashboard screen") }
                composable("scanner") { Text("scanner screen") }
                composable("weight") { Text("weight screen") }
                composable("weight-entry") { Text("weight entry screen") }
                composable("food-package-import") { Text("package screen") }
                composable("chat") {
                    LaunchedEffect(Unit) { chatOpened++ }
                    Text("chat screen")
                }
            }
        }
    }
}
