package com.bissbilanz.android.screenshots

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.components.SupplementScheduleFields
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.util.ScheduleFrequency
import com.bissbilanz.util.SupplementScheduleDraft
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The repeat fields of the supplement sheet for the shapes that read differently: daily (two
 * rows), every other week with weekdays and a start day, and every third month with several
 * days, the last day and the note about short months, the last one also in German.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class SupplementScheduleScreenshotTest(
    private val theme: String,
) {
    private val today = "2026-11-30"

    private fun capture(
        name: String,
        draft: SupplementScheduleDraft,
    ) {
        captureRoboImage("screens/${name}_$theme.png") {
            BissbilanzTheme(darkTheme = theme == "dark") {
                Column(
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .background(Ledger.colors.ground)
                            .padding(horizontal = Dimens.ScreenPadding, vertical = 20.dp),
                ) {
                    SupplementScheduleFields(draft = draft, onChange = {})
                }
            }
        }
    }

    private val monthly =
        SupplementScheduleDraft(today)
            .withFrequency(ScheduleFrequency.MONTHLY)
            .withInterval(3)
            .toggleMonthDay(1)
            .toggleMonthDay(31)
            .toggleMonthDay(-1)

    @Test
    fun daily() = capture("supplement_schedule_daily", SupplementScheduleDraft(today))

    @Test
    fun everyOtherWeek() =
        capture(
            "supplement_schedule_every_other_week",
            SupplementScheduleDraft(today)
                .withFrequency(ScheduleFrequency.WEEKLY)
                .toggleWeekday(4)
                .withInterval(2),
        )

    @Test
    fun everyThirdMonth() = capture("supplement_schedule_every_third_month", monthly)

    @Test
    @Config(qualifiers = "+de")
    fun everyThirdMonthGerman() = capture("supplement_schedule_every_third_month_de", monthly)

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun themes() = listOf(arrayOf("light"), arrayOf("dark"))
    }
}
