package com.bissbilanz.android.screenshots

import android.app.Application
import android.content.Intent
import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import app.cash.sqldelight.db.SqlDriver
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.StoreScreenshots
import com.bissbilanz.android.appModule
import com.bissbilanz.android.fasting.FastingNotifier
import com.bissbilanz.android.navigation.PendingNavigation
import com.bissbilanz.api.OpenFoodFactsClient
import com.bissbilanz.api.OpenFoodFactsSearch
import com.bissbilanz.auth.SecureStorage
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.cache.DatabaseDriverFactory
import com.bissbilanz.di.sharedModule
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.Failures
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkObject
import io.mockk.unmockkObject
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.cancel
import org.junit.rules.TestRule
import org.junit.runner.Description
import org.junit.runners.model.Statement
import org.koin.android.ext.koin.androidContext
import org.koin.core.context.GlobalContext
import org.koin.core.context.startKoin
import org.koin.core.context.stopKoin
import org.koin.core.module.Module
import org.koin.dsl.module
import org.robolectric.Shadows.shadowOf
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.time.Clock
import kotlin.time.Instant
import java.util.TimeZone as JavaTimeZone

/**
 * The real app graph ([appModule] + [sharedModule]) in Local mode on the store screenshot demo
 * diary ([StoreScreenshots]), with the clock stopped at [NOW] in [ZONE], so every run draws the
 * same days, totals and timers. Local mode never calls the server; the Open Food Facts search
 * (Log food's fallback below five matches) answers with nothing. [overrides] replaces parts of the
 * graph for one test class. Anything the app reports through [ErrorReporter] or [Failures] fails
 * the test.
 */
class SeededApp(
    private val overrides: Module? = null,
) : TestRule {
    private val reported = CopyOnWriteArrayList<Throwable>()
    private val reporter =
        object : ErrorReporter {
            override fun captureException(e: Throwable) {
                reported += e
            }
        }
    private val drivers = CopyOnWriteArrayList<SqlDriver>()

    val app: Application get() = ApplicationProvider.getApplicationContext()

    override fun apply(
        base: Statement,
        description: Description,
    ): Statement =
        object : Statement() {
            override fun evaluate() {
                val zone = JavaTimeZone.getDefault()
                JavaTimeZone.setDefault(JavaTimeZone.getTimeZone(ZONE))
                try {
                    mockkObject(Clock.System)
                    try {
                        every { Clock.System.now() } returns NOW
                        try {
                            start()
                            base.evaluate()
                        } finally {
                            stop()
                        }
                        reported.firstOrNull()?.let { throw AssertionError("The app reported ${reported.size} error(s)", it) }
                    } finally {
                        unmockkObject(Clock.System)
                    }
                } finally {
                    JavaTimeZone.setDefault(zone)
                }
            }
        }

    private fun start() {
        resetOneShots()
        Failures.reporter = reporter
        startKoin {
            androidContext(app)
            allowOverride(true)
            modules(
                appModule,
                sharedModule,
                module {
                    single<SecureStorage> { mockk(relaxed = true) { every { load(any()) } returns null } }
                    single<OpenFoodFactsClient> {
                        mockk { coEvery { searchProducts(any()) } returns OpenFoodFactsSearch.Found(emptyList()) }
                    }
                    single<ErrorReporter> { reporter }
                    single { BissbilanzDatabase(get<DatabaseDriverFactory>().createDriver().also(drivers::add)) }
                    single { UserDataDatabase(get<DatabaseDriverFactory>().createUserDataDriver().also(drivers::add)) }
                },
            )
            overrides?.let { modules(it) }
        }
        GlobalContext.get().get<AppModeManager>().initialize()
        StoreScreenshots.prepare(app)
    }

    private fun stop() {
        try {
            GlobalContext.getOrNull()?.get<CoroutineScope>()?.cancel()
            stopKoin()
        } finally {
            Failures.reporter = null
            FastingNotifier.suppressed = false
            resetOneShots()
            drivers.forEach(SqlDriver::close)
            drivers.clear()
        }
    }

    /**
     * The demo diary, then [screen] requested as `store-screenshots.sh` would
     * ([StoreScreenshots.start]), with [query] typed into Log food's search field and Insights
     * opened on [insightsTab] (`overview`, `nutrition`, `weight` or `sleep`).
     */
    fun open(
        screen: String,
        query: String? = null,
        insightsTab: String? = null,
    ) {
        val intent = Intent().putExtra(StoreScreenshots.EXTRA_SCREEN, screen)
        query?.let { intent.putExtra(StoreScreenshots.EXTRA_QUERY, it) }
        insightsTab?.let { intent.putExtra(StoreScreenshots.EXTRA_INSIGHTS_TAB, it) }
        val job = checkNotNull(StoreScreenshots.start(app, intent)) { "StoreScreenshots needs a debug build" }
        val deadline = System.currentTimeMillis() + SEED_TIMEOUT_MS
        while (!job.isCompleted) {
            check(System.currentTimeMillis() < deadline) { "Seeding $screen took longer than ${SEED_TIMEOUT_MS}ms" }
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(10)
        }
        reported.firstOrNull()?.let { throw AssertionError("Seeding $screen failed", it) }
    }

    private fun resetOneShots() {
        PendingNavigation.route.value?.let(PendingNavigation::consume)
        StoreScreenshots.consumeAddFoodMeal()
        StoreScreenshots.consumeSearchQuery()
        StoreScreenshots.consumeReviewSheet()
        StoreScreenshots.consumeExportFoods()
        StoreScreenshots.consumeEditFoodId()
        StoreScreenshots.consumeRecipeSheet()
        StoreScreenshots.takeInsightsTab()
        StoreScreenshots.takeInsightsRangeDays()
    }

    companion object {
        const val ZONE = "Europe/Zurich"

        /** Monday 30 November 2026, 20:30 in Zurich: the whole demo day is logged. */
        val NOW: Instant = Instant.parse("2026-11-30T19:30:00Z")

        private const val SEED_TIMEOUT_MS = 120_000L
    }
}
