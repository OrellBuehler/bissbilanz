package com.bissbilanz.android.ui.screens

import android.app.Application
import android.content.Context
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.appfunctions.AppFunctionsAccess
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertFalse
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = AppFunctionsRowTest.TestApp::class)
class AppFunctionsRowTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val reporter = mockk<ErrorReporter>(relaxed = true)
    private val toggle = "Assistant on this phone"

    @Before
    fun setUp() {
        context
            .getSharedPreferences("app_functions", Context.MODE_PRIVATE)
            .edit()
            .clear()
            .commit()
    }

    private fun access() = AppFunctionsAccess(context, reporter, CoroutineScope(Dispatchers.Unconfined))

    @Test
    fun isOnByDefaultAndSwitchesTheDeviceSetting() {
        val access = access()
        composeTestRule.setContent { BissbilanzTheme { AppFunctionsRow(access) } }

        composeTestRule.onNodeWithText(toggle).assertIsOn()
        composeTestRule.onNodeWithText(toggle).performClick()

        composeTestRule.onNodeWithText(toggle).assertIsOff()
        assertFalse(access.preferences.enabled)
        assertFalse(access().preferences.enabled, "the choice is stored, not held by the row")

        composeTestRule.onNodeWithText(toggle).performClick()

        assertTrue(access.preferences.enabled)
        verify(exactly = 0) { reporter.captureException(any()) }
    }

    @Test
    fun isNotOfferedBeforeAndroid16() {
        val access = access()
        access.preferences.enabled = false

        access.reapply()

        assertFalse(access.available)
        verify(exactly = 0) { reporter.captureException(any()) }
    }
}
