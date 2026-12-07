package com.bissbilanz.fixtures

import com.bissbilanz.api.generated.model.ChatMessagePart
import com.bissbilanz.chat.ChatFixtures.assistantMessage
import com.bissbilanz.chat.ChatStepLine
import com.bissbilanz.chat.ChatStepState
import com.bissbilanz.chat.ChatTurn
import com.bissbilanz.chat.ChatTurnItem
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test

/**
 * Asserts tests/fixtures/shared/chat-steps.json (how an answer's tool steps fold into rows)
 * against the shared [ChatTurn]; the iOS suite asserts the same file against its layout.
 */
class SharedChatFixturesTest {
    @Test
    fun chatSteps() = runFixture("chat-steps.json", ::runChatTurn)

    private fun runChatTurn(case: FixtureCase): JsonElement {
        val input = case.input
        val message =
            assistantMessage(
                parts = fixtureJson.decodeFromJsonElement<List<ChatMessagePart>>(input.getValue("parts")),
                status = input.getValue("status").jsonPrimitive.content,
                reason = input["reason"]?.jsonPrimitive?.content,
            )
        val items = ChatTurn.items(message, working = input.getValue("working").jsonPrimitive.boolean)
        return buildJsonObject { put("items", buildJsonArray { items.forEach { add(item(it)) } }) }
    }

    private fun item(item: ChatTurnItem): JsonObject =
        buildJsonObject {
            put("key", item.key)
            when (item) {
                is ChatTurnItem.Text -> put("kind", "text")
                is ChatTurnItem.Action -> put("kind", "action")
                is ChatTurnItem.Image -> put("kind", "image")
                is ChatTurnItem.Notice -> put("kind", "notice")
                is ChatTurnItem.Steps -> {
                    put("kind", "steps")
                    put("state", state(item.state))
                    put("headline", item.headline.label)
                    put("steps", item.steps.size)
                    put("failed", item.failed)
                    put("failure", item.failure)
                    put("lines", buildJsonArray { item.lines.forEach { add(line(it)) } })
                }
            }
        }

    private fun line(line: ChatStepLine): JsonObject =
        buildJsonObject {
            put("label", line.step.label)
            put("state", state(line.step.state))
            put("count", line.count)
            put("failure", line.step.summary)
        }

    private fun state(state: ChatStepState) = JsonPrimitive(state.name.lowercase())
}
