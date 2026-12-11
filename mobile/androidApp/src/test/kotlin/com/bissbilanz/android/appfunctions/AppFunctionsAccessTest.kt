package com.bissbilanz.android.appfunctions

import android.app.Application
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.ErrorReporter
import com.bissbilanz.auth.AuthState
import com.bissbilanz.mode.AppMode
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * The platform state follows the switch and the account, in both directions. Robolectric has no
 * Android 16 platform here, so the platform is a recording fake.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = AppFunctionsAccessTest.TestApp::class)
class AppFunctionsAccessTest {
    class TestApp : Application()

    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val reporter = mockk<ErrorReporter>(relaxed = true)
    private val diary = MutableStateFlow(true)
    private val calls = mutableListOf<Pair<String, Boolean>>()
    private var failuresLeft = 0
    private var failure: (String) -> Exception = { IllegalStateException("binder died") }

    private val platform =
        AppFunctionsAccess.Platform(listOf("a", "b")) { id, enabled ->
            if (failuresLeft > 0) {
                failuresLeft--
                throw failure(id)
            }
            calls += id to enabled
        }

    @Before
    fun setUp() {
        context
            .getSharedPreferences("app_functions", Context.MODE_PRIVATE)
            .edit()
            .clear()
            .commit()
    }

    private fun TestScope.access() =
        AppFunctionsAccess(context, reporter, backgroundScope, diary, platform, retryDelaysMs = listOf(1_000L, 2_000L)).also { it.start() }

    /** Past every retry: the access runs in the background scope, whose delays advanceUntilIdle skips. */
    private fun TestScope.settle() {
        advanceTimeBy(60_000)
        runCurrent()
    }

    /** The state each function was left in. */
    private fun states() = calls.associate { it }

    @Test
    fun enablesEveryFunctionAtStartAndFollowsTheSwitch() =
        runTest {
            val access = access()
            runCurrent()

            assertEquals(mapOf("a" to true, "b" to true), states())

            access.setEnabled(false)
            runCurrent()

            assertEquals(mapOf("a" to false, "b" to false), states())
            assertFalse(access.preferences.enabled)

            access.setEnabled(true)
            runCurrent()

            assertEquals(mapOf("a" to true, "b" to true), states())
        }

    @Test
    fun signingOutDisablesThemAndSigningInEnablesThemAgain() =
        runTest {
            access()
            runCurrent()

            diary.value = false
            runCurrent()

            assertEquals(mapOf("a" to false, "b" to false), states())

            diary.value = true
            runCurrent()

            assertEquals(mapOf("a" to true, "b" to true), states())
        }

    @Test
    fun aSwitchedOffChoiceStaysOffAfterARestart() =
        runTest {
            AppFunctionsPreferences(context).enabled = false

            access()
            runCurrent()

            assertEquals(mapOf("a" to false, "b" to false), states())
        }

    @Test
    fun retriesWhileThePlatformIsStillIndexingAndReportsOnlyWhenItGivesUp() =
        runTest {
            failuresLeft = 3
            access()
            settle()

            assertEquals(mapOf("a" to true, "b" to true), states())
            verify(exactly = 0) { reporter.captureException(any()) }

            failuresLeft = Int.MAX_VALUE
            diary.value = false
            settle()

            val report = slot<Throwable>()
            verify(exactly = 1) { reporter.captureException(capture(report)) }
            assertTrue("2 of 2" in report.captured.message.orEmpty())
            assertTrue(report.captured.cause is IllegalStateException)
        }

    @Test
    fun functionsStillUnknownAfterTheLastRetryAreNotReported() =
        runTest {
            failure = { IllegalArgumentException("Function $it does not exist") }
            failuresLeft = Int.MAX_VALUE
            access()
            settle()

            assertEquals(emptyMap(), states())
            verify(exactly = 0) { reporter.captureException(any()) }
            verify(exactly = 1) { reporter.addBreadcrumb(any(), "app_functions") }
        }

    @Test
    fun aMixOfUnknownAndOtherFailuresIsStillReported() =
        runTest {
            failure = { if (it == "a") IllegalArgumentException("Function a does not exist") else IllegalStateException("binder died") }
            failuresLeft = Int.MAX_VALUE
            access()
            settle()

            verify(exactly = 1) { reporter.captureException(any()) }
        }

    @Test
    fun theLastOfQuickTogglesWins() =
        runTest {
            failuresLeft = 2
            val access = access()
            runCurrent()

            access.setEnabled(false)
            access.setEnabled(true)
            access.setEnabled(false)
            settle()

            assertEquals(mapOf("a" to false, "b" to false), states())
        }

    @Test
    fun aDiaryExistsInLocalModeOrOnceSignedIn() =
        runTest {
            val auth = MutableStateFlow<AuthState>(AuthState.Loading)
            val mode = MutableStateFlow<AppMode?>(null)
            val seen = mutableListOf<Boolean>()
            backgroundScope.launch { hasDiary(auth, mode).toList(seen) }
            runCurrent()

            assertEquals(emptyList(), seen, "nothing is decided before the stored token is read")

            auth.value = AuthState.Unauthenticated
            runCurrent()
            mode.value = AppMode.LOCAL
            runCurrent()
            auth.value = AuthState.Authenticated
            runCurrent()
            mode.value = AppMode.SYNCED
            runCurrent()
            auth.value = AuthState.SessionExpired
            runCurrent()
            auth.value = AuthState.Unauthenticated
            runCurrent()

            assertEquals(listOf(false, true, true, true, true, false), seen)
        }

    @Test
    fun isNotOfferedWithoutThePlatform() =
        runTest {
            val access = AppFunctionsAccess(context, reporter, backgroundScope, diary)

            access.start()
            access.setEnabled(false)
            runCurrent()

            assertFalse(access.available, "Robolectric runs Android 12 here")
            verify(exactly = 0) { reporter.captureException(any()) }
        }
}
