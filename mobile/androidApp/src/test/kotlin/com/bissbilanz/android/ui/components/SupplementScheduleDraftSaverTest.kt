package com.bissbilanz.android.ui.components

import androidx.compose.runtime.saveable.SaverScope
import com.bissbilanz.util.ScheduleFrequency
import com.bissbilanz.util.SupplementScheduleDraft
import java.io.ByteArrayOutputStream
import java.io.ObjectOutputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class SupplementScheduleDraftSaverTest {
    private fun roundTrip(draft: SupplementScheduleDraft): SupplementScheduleDraft =
        with(SupplementScheduleDraftSaver) {
            val saved = assertNotNull(SaverScope { true }.save(draft))
            ObjectOutputStream(ByteArrayOutputStream()).use { it.writeObject(saved) }
            assertNotNull(restore(saved))
        }

    @Test
    fun aDailyDraftSurvivesARotation() {
        val draft = SupplementScheduleDraft("2026-12-21").withInterval(3).withStartDay("2026-12-01")

        assertEquals(draft, roundTrip(draft))
    }

    @Test
    fun aWeeklyDraftKeepsItsWeekdays() {
        val draft =
            SupplementScheduleDraft("2026-12-21")
                .withFrequency(ScheduleFrequency.WEEKLY)
                .toggleWeekday(4)
                .withInterval(2)

        val restored = roundTrip(draft)

        assertEquals(draft, restored)
        assertEquals("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH", restored.ruleText)
    }

    @Test
    fun aMonthlyDraftKeepsItsDaysAndTheLastDay() {
        val draft =
            SupplementScheduleDraft("2026-12-21")
                .withFrequency(ScheduleFrequency.MONTHLY)
                .toggleMonthDay(-1)
                .toggleMonthDay(1)

        val restored = roundTrip(draft)

        assertEquals(draft, restored)
        assertEquals("FREQ=MONTHLY;BYMONTHDAY=1,21,-1", restored.ruleText)
    }

    @Test
    fun aDraftWithNothingPickedStaysUnsavable() {
        val draft =
            SupplementScheduleDraft("2026-12-21")
                .withFrequency(ScheduleFrequency.WEEKLY)
                .toggleWeekday(1)

        assertTrue(roundTrip(draft).isMissingDays)
    }
}
