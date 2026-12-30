package com.bissbilanz.util

import com.bissbilanz.api.generated.model.ChatCapability

data class AiUnlock(
    /** What the device keeps until the note is put away or the chat is opened. */
    val pending: Boolean,
    val visible: Boolean,
)

/**
 * Whether Today tells the user that an administrator enabled the assistant for them: this device
 * saw the account without access and now sees it with (root CLAUDE.md, "Assistant enabled").
 * Mirrors aiUnlock in src/lib/utils/ai-unlock.ts; pinned by tests/fixtures/shared/ai-unlock.json.
 */
fun aiUnlock(
    pending: Boolean,
    capability: ChatCapability?,
): AiUnlock {
    val available = capability?.available == true
    val next = pending || (!available && capability?.blockedReason == "no_access")
    return AiUnlock(pending = next, visible = next && available)
}
