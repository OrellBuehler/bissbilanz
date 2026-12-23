package com.bissbilanz.android.recap

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray

/** What the embedded page posts (`src/lib/recap/host.ts`); anything else is ignored. */
sealed interface RecapHostMessage {
    data object Ready : RecapHostMessage

    data object Close : RecapHostMessage

    data class Failed(
        val message: String,
    ) : RecapHostMessage

    data class Calculated(
        val year: Int,
        val recap: JsonObject,
    ) : RecapHostMessage

    data class ShareItems(
        val year: Int,
        val items: List<String>,
    ) : RecapHostMessage

    data class Share(
        val name: String,
        val image: String,
    ) : RecapHostMessage

    companion object {
        fun parse(text: String): RecapHostMessage? =
            try {
                val message = Json.parseToJsonElement(text) as? JsonObject
                when (message?.text("type")) {
                    "ready" -> Ready
                    "close" -> Close
                    "failed" -> Failed(message.text("message").orEmpty())
                    "recap" -> Calculated(message.year(), message.getValue("recap") as JsonObject)
                    "shareItems" ->
                        ShareItems(message.year(), message.getValue("items").jsonArray.map { (it as JsonPrimitive).content })
                    "share" -> Share(message.getValue("name").asText(), message.getValue("image").asText())
                    else -> null
                }
            } catch (e: IllegalArgumentException) {
                Failed(e.toString())
            } catch (e: NoSuchElementException) {
                Failed(e.toString())
            } catch (e: ClassCastException) {
                Failed(e.toString())
            }

        private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.contentOrNull

        private fun JsonObject.year(): Int = requireNotNull((this["year"] as? JsonPrimitive)?.intOrNull) { "no year" }

        private fun kotlinx.serialization.json.JsonElement.asText(): String = (this as JsonPrimitive).content
    }
}
