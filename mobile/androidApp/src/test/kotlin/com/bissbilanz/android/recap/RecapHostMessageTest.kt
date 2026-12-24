package com.bissbilanz.android.recap

import com.bissbilanz.android.ui.screens.recapPageUrl
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull

class RecapHostMessageTest {
    @Test
    fun everyMessageOfThePageIsRead() {
        assertEquals(RecapHostMessage.Ready, RecapHostMessage.parse("""{"type":"ready"}"""))
        assertEquals(RecapHostMessage.Close, RecapHostMessage.parse("""{"type":"close"}"""))
        assertEquals(
            RecapHostMessage.Calculated(2026, JsonObject(mapOf("version" to JsonPrimitive(1)))),
            RecapHostMessage.parse("""{"type":"recap","year":2026,"recap":{"version":1}}"""),
        )
        assertEquals(
            RecapHostMessage.ShareItems(2026, listOf("days", "sleep")),
            RecapHostMessage.parse("""{"type":"shareItems","year":2026,"items":["days","sleep"]}"""),
        )
        assertEquals(
            RecapHostMessage.Share("bissbilanz-2026.png", "AAAA"),
            RecapHostMessage.parse("""{"type":"share","name":"bissbilanz-2026.png","image":"AAAA"}"""),
        )
    }

    @Test
    fun aMessageOfANewerPageIsIgnored() = assertNull(RecapHostMessage.parse("""{"type":"sparkle"}"""))

    @Test
    fun aBrokenMessageIsAFailureNotACrash() {
        for (text in listOf("", "[]x", """{"type":"share"}""", """{"type":"recap","year":2026,"recap":1}""")) {
            assertIs<RecapHostMessage.Failed>(RecapHostMessage.parse(text), text)
        }
    }

    @Test
    fun thePageIsOpenedInTheAppsLanguage() {
        assertEquals("https://example.com/embed/recap", recapPageUrl("https://example.com", "en"))
        assertEquals("https://example.com/de/embed/recap", recapPageUrl("https://example.com/", "de"))
    }
}
