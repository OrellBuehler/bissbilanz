package com.bissbilanz.fixtures

import com.bissbilanz.api.generated.model.ChatConversationDetailResponse
import com.bissbilanz.api.generated.model.ChatEvent
import com.bissbilanz.api.generated.model.ChatMessagePart
import com.bissbilanz.api.generated.model.ChatMessageQueuedResponse
import com.bissbilanz.chat.ChatFixtures.assistantMessage
import com.bissbilanz.chat.ChatFolder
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
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.test.Test

/**
 * Asserts tests/fixtures/shared/chat-steps.json (how an answer's tool steps fold into rows)
 * against the shared [ChatTurn] and chat-queue.json (how waiting messages fold into the
 * conversation) against [ChatFolder]; the other platforms' suites assert the same files.
 */
class SharedChatFixturesTest {
    @Test
    fun chatSteps() = runFixture("chat-steps.json", ::runChatTurn)

    @Test
    fun chatQueue() = runFixture("chat-queue.json", ::runChatQueue)

    private fun runChatQueue(case: FixtureCase): JsonElement {
        val detail = fixtureJson.decodeFromJsonElement<ChatConversationDetailResponse>(case.input.getValue("detail"))
        val thread =
            case.input.getValue("steps").jsonArray.map { it.jsonObject }.fold(ChatFolder.seed(detail)) { thread, step ->
                val event = step["event"]
                if (event != null) {
                    ChatFolder.apply(thread, fixtureJson.decodeFromJsonElement<ChatEvent>(event))
                } else {
                    val response = fixtureJson.decodeFromJsonElement<ChatMessageQueuedResponse>(step.getValue("response"))
                    ChatFolder.acceptQueued(thread, response)
                }
            }
        return buildJsonObject {
            put("messages", buildJsonArray { thread.messages.forEach { add(JsonPrimitive(it.id)) } })
            put(
                "queued",
                buildJsonArray {
                    thread.queued.forEach { message ->
                        add(
                            buildJsonObject {
                                put("id", message.id)
                                put("holdReason", message.holdReason)
                            },
                        )
                    }
                },
            )
            put("activeRun", thread.activeRun?.id)
            put("follows", ChatFolder.isFollowed(thread))
        }
    }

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
