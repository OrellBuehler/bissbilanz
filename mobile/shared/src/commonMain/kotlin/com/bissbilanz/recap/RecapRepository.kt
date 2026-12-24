package com.bissbilanz.recap

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.mode.AppModeManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.withContext
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put
import kotlin.time.Clock

data class RecapYear(
    val year: Int,
    val preview: Boolean,
)

/** A Local mode review kept on the device; [settled] ones are never calculated again. */
@Serializable
data class StoredRecap(
    val recap: JsonObject? = null,
    val shareItems: List<String>? = null,
    val settled: Boolean = false,
)

interface RecapArchive {
    fun years(): List<Int>

    fun read(year: Int): StoredRecap?

    fun write(
        year: Int,
        recap: StoredRecap,
    )

    fun clear()
}

sealed interface RecapLoad {
    /** [payload] is what the embedded page's `recapHost.load` takes. */
    data class Ready(
        val payload: String,
        val preview: Boolean,
    ) : RecapLoad

    data object Missing : RecapLoad

    data object Failed : RecapLoad
}

/**
 * The yearly reviews: the server's stored ones when signed in, in Local mode a diary the embedded
 * page calculates from and whose result [keep] stores on the device.
 */
class RecapRepository(
    private val api: BissbilanzApi,
    private val diary: RecapDiary,
    private val archive: RecapArchive,
    private val json: Json,
    private val appModeManager: AppModeManager,
    private val errorReporter: ErrorReporter,
    private val today: () -> String = { Clock.System.todayIn(TimeZone.currentSystemDefault()).toString() },
) {
    val announcedYear: Int? get() = RecapCalendar.announcedYear(today())

    suspend fun years(): List<RecapYear> =
        try {
            if (appModeManager.isLocal) {
                withContext(Dispatchers.IO) { localYears() }
            } else {
                api.getRecaps().recaps.map { RecapYear(it.year, it.preview) }
            }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            if ((e as? ApiException)?.statusCode != NOT_FOUND) errorReporter.captureException(e)
            emptyList()
        }

    suspend fun load(year: Int): RecapLoad =
        try {
            if (appModeManager.isLocal) withContext(Dispatchers.IO) { loadLocal(year) } else loadFromServer(year)
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            if ((e as? ApiException)?.statusCode == NOT_FOUND) {
                RecapLoad.Missing
            } else {
                errorReporter.captureException(e)
                RecapLoad.Failed
            }
        }

    suspend fun keep(
        year: Int,
        recap: JsonObject,
    ) {
        if (!appModeManager.isLocal) return
        withContext(Dispatchers.IO) {
            val stored = archive.read(year)
            if (stored?.settled == true) return@withContext
            archive.write(
                year,
                StoredRecap(recap, stored?.shareItems ?: previousShareItems(year), RecapCalendar.isSettled(year, today())),
            )
        }
    }

    suspend fun saveShareItems(
        year: Int,
        items: List<String>,
    ) {
        try {
            if (appModeManager.isLocal) {
                withContext(Dispatchers.IO) { archive.write(year, (archive.read(year) ?: StoredRecap()).copy(shareItems = items)) }
            } else {
                api.updateRecapShare(year, items)
            }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
        }
    }

    private fun localYears(): List<RecapYear> {
        val today = today()
        val logged =
            diary.loggedDaysPerYear().filter { (year, days) ->
                days >= RecapCalendar.MIN_LOGGED_DAYS && RecapCalendar.isUnlocked(year, today)
            }
        val stored = archive.years().filter { archive.read(it)?.recap != null }
        return (logged.keys + stored).sortedDescending().map { RecapYear(it, preview = false) }
    }

    private fun loadLocal(year: Int): RecapLoad {
        val stored = archive.read(year)
        val unlocked = RecapCalendar.isUnlocked(year, today())
        if (stored?.recap == null && !unlocked) return RecapLoad.Missing
        val source =
            if (stored?.recap != null && (stored.settled || !unlocked)) {
                "recap" to stored.recap
            } else {
                "input" to json.encodeToJsonElement(diary.gather(year, TimeZone.currentSystemDefault().id))
            }
        val shareItems = stored?.shareItems ?: previousShareItems(year)
        val payload =
            buildJsonObject {
                put(source.first, source.second)
                put("shareItems", json.encodeToJsonElement(shareItems))
            }
        return RecapLoad.Ready(payload.toString(), preview = false)
    }

    private suspend fun loadFromServer(year: Int): RecapLoad {
        val response = api.getRecap(year)
        val preview = (response["preview"] as? JsonPrimitive)?.booleanOrNull ?: false
        val payload =
            buildJsonObject {
                put("recap", response.getValue("recap"))
                put("shareItems", response["shareItems"] ?: JsonNull)
                put("preview", preview)
            }
        return RecapLoad.Ready(payload.toString(), preview)
    }

    private fun previousShareItems(year: Int): List<String>? =
        archive
            .years()
            .filter { it < year }
            .sortedDescending()
            .firstNotNullOfOrNull { archive.read(it)?.shareItems }

    private companion object {
        const val NOT_FOUND = 404
    }
}
