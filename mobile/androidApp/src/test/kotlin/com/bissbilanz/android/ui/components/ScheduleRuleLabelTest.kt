package com.bissbilanz.android.ui.components

import android.app.Application
import android.content.Context
import android.content.res.Configuration
import android.content.res.Resources
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.util.ScheduleRule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.Locale
import kotlin.test.assertEquals
import kotlin.test.assertNotNull

/**
 * The wording every screen shares for a schedule, pinned in both languages against the table
 * the web and iOS use.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = ScheduleRuleLabelTest.TestApp::class)
class ScheduleRuleLabelTest {
    class TestApp : Application()

    private fun resources(language: String): Resources {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val configuration = Configuration(context.resources.configuration)
        configuration.setLocale(Locale.forLanguageTag(language))
        return context.createConfigurationContext(configuration).resources
    }

    private fun label(
        rule: String,
        language: String,
    ) = scheduleRuleLabel(assertNotNull(ScheduleRule.parse(rule), rule), resources(language))

    private fun assertLabels(
        rule: String,
        english: String,
        german: String,
    ) {
        assertEquals(english, label(rule, "en"), "en: $rule")
        assertEquals(german, label(rule, "de"), "de: $rule")
    }

    @Test
    fun dailyRulesNameTheirInterval() {
        assertLabels("FREQ=DAILY", "Daily", "Täglich")
        assertLabels("FREQ=DAILY;INTERVAL=2", "Every other day", "Jeden zweiten Tag")
        assertLabels("FREQ=DAILY;INTERVAL=3", "Every 3 days", "Alle 3 Tage")
        assertLabels("FREQ=DAILY;INTERVAL=365", "Every 365 days", "Alle 365 Tage")
    }

    @Test
    fun weeklyRulesListTheirWeekdaysMondayFirst() {
        assertLabels("FREQ=WEEKLY;BYDAY=SU,TH,MO", "Mon, Thu, Sun", "Mo, Do, So")
        assertLabels("FREQ=WEEKLY;BYDAY=MO,TH", "Mon, Thu", "Mo, Do")
        assertLabels("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH", "Every other week: Mon, Thu", "Jede zweite Woche: Mo, Do")
        assertLabels("FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,TH", "Every 3 weeks: Mon, Thu", "Alle 3 Wochen: Mo, Do")
    }

    @Test
    fun monthlyRulesListTheirDays() {
        assertLabels("FREQ=MONTHLY;BYMONTHDAY=1,15", "Monthly on day 1, 15", "Monatlich am 1., 15.")
        assertLabels("FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=1", "Every other month on day 1", "Jeden zweiten Monat am 1.")
        assertLabels("FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=1", "Every 3 months on day 1", "Alle 3 Monate am 1.")
    }

    @Test
    fun theLastDayIsAListItemOrStandsAlone() {
        assertLabels("FREQ=MONTHLY;BYMONTHDAY=15,-1", "Monthly on day 15, last day", "Monatlich am 15., letzten Tag")
        assertLabels("FREQ=MONTHLY;BYMONTHDAY=-1", "Monthly on the last day", "Monatlich am letzten Tag")
        assertLabels("FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=-1", "Every other month on the last day", "Jeden zweiten Monat am letzten Tag")
        assertLabels("FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=-1", "Every 3 months on the last day", "Alle 3 Monate am letzten Tag")
        assertLabels(
            "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=1,-1",
            "Every other month on day 1, last day",
            "Jeden zweiten Monat am 1., letzten Tag",
        )
    }
}
