package com.bissbilanz.chat

import com.bissbilanz.api.generated.model.ChatCapability
import com.bissbilanz.model.Preferences
import com.bissbilanz.test.TestFixtures
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ChatApprovalsTest {
    private val json = Json { explicitNulls = false }

    private fun turnedOn(vararg approvals: ChatApproval): Preferences {
        val changes =
            approvals.flatMap { (json.encodeToJsonElement(ChatApprovals.update(it, true)) as JsonObject).entries }.associate { it.toPair() }
        val base = json.encodeToJsonElement(TestFixtures.preferences().copy(chatAutoApproveAll = false)) as JsonObject
        return json.decodeFromJsonElement(Preferences.serializer(), JsonObject(base + changes))
    }

    @Test
    fun everyApprovalWritesAndReadsItsOwnField() {
        ChatApproval.entries.forEach { approval ->
            val body = json.encodeToJsonElement(ChatApprovals.update(approval, false)) as JsonObject
            assertEquals(listOf("false"), body.values.map { it.jsonPrimitive.content }, approval.name)
            val preferences = turnedOn(approval)
            assertEquals(listOf(approval), ChatApproval.entries.filter { ChatApprovals.isOn(it, preferences) })
        }
        assertEquals(5, ChatApprovals.kinds.size)
    }

    @Test
    fun configurableNeedsAServerThatStoresThemAndAnAccountWithTheChat() {
        val preferences = turnedOn()
        assertFalse(ChatApprovals.configurable(null, null))
        assertFalse(ChatApprovals.configurable(TestFixtures.preferences(), ChatCapability(available = true)))
        assertTrue(ChatApprovals.configurable(preferences, null))
        assertTrue(ChatApprovals.configurable(preferences, ChatCapability(available = true)))
        assertTrue(ChatApprovals.configurable(preferences, ChatCapability(available = false, blockedReason = "user_budget_exhausted")))
        assertFalse(ChatApprovals.configurable(preferences, ChatCapability(available = false, blockedReason = "no_access")))
        assertFalse(ChatApprovals.configurable(preferences, ChatCapability(available = false, blockedReason = "not_configured")))
    }
}
