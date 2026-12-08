package com.bissbilanz.android.wear

import com.bissbilanz.wear.WearLogRequest
import kotlinx.datetime.TimeZone
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class WearLogRequestTest {
    private val zurich = TimeZone.of("Europe/Zurich")

    private fun request(loggedAt: String?) =
        WearLogRequest(foodId = "f1", mealType = "Lunch", servings = 1.5, date = "2026-11-30", requestId = "w-1", loggedAt = loggedAt)

    @Test
    fun aLogQueuedOnTheWatchKeepsTheTimeItWasMadeThere() {
        val entry = request("2026-11-30T07:10:00Z").toEntryCreate(zurich)

        assertEquals("2026-11-30T07:10:00Z", entry.eatenAt)
        assertEquals("f1", entry.foodId)
        assertEquals("Lunch", entry.mealType)
        assertEquals(1.5, entry.servings)
        assertEquals("2026-11-30", entry.date)
    }

    @Test
    fun aLogFromAnOlderWatchOrForAnotherDayLeavesTheTimeToThePhone() {
        assertNull(request(null).toEntryCreate(zurich).eatenAt)
        assertNull(request("2026-12-01T07:10:00Z").toEntryCreate(zurich).eatenAt)
        assertNull(request("2026-11-29T23:30:00Z").toEntryCreate(TimeZone.UTC).eatenAt)
        assertEquals("2026-11-29T23:30:00Z", request("2026-11-29T23:30:00Z").toEntryCreate(zurich).eatenAt)
        assertNull(request("soon").toEntryCreate(zurich).eatenAt)
    }
}
