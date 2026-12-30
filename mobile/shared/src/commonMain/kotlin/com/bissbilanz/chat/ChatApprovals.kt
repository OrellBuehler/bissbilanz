package com.bissbilanz.chat

import com.bissbilanz.api.generated.model.ChatCapability
import com.bissbilanz.model.Preferences
import com.bissbilanz.model.PreferencesUpdate

/** What the assistant asks about before it does it, one switch each (`docs/ai-chat.md` §7.1). */
enum class ChatApproval {
    ALL,
    DIARY_DELETES,
    LIBRARY_DELETES,
    LIBRARY_CHANGES,
    BULK_CHANGES,
    PREFERENCES,
}

object ChatApprovals {
    val kinds: List<ChatApproval> = ChatApproval.entries - ChatApproval.ALL

    /** False on a server that cannot store the switches and for an account without the chat. */
    fun configurable(
        preferences: Preferences?,
        capability: ChatCapability?,
    ): Boolean =
        preferences?.chatAutoApproveAll != null &&
            ChatProblems.block(capability).let { it != ChatBlock.NO_ACCESS && it != ChatBlock.NOT_CONFIGURED }

    fun isOn(
        approval: ChatApproval,
        preferences: Preferences,
    ): Boolean =
        when (approval) {
            ChatApproval.ALL -> preferences.chatAutoApproveAll
            ChatApproval.DIARY_DELETES -> preferences.chatAutoApproveDiaryDeletes
            ChatApproval.LIBRARY_DELETES -> preferences.chatAutoApproveLibraryDeletes
            ChatApproval.LIBRARY_CHANGES -> preferences.chatAutoApproveLibraryChanges
            ChatApproval.BULK_CHANGES -> preferences.chatAutoApproveBulkChanges
            ChatApproval.PREFERENCES -> preferences.chatAutoApprovePreferences
        } == true

    fun update(
        approval: ChatApproval,
        on: Boolean,
    ): PreferencesUpdate =
        when (approval) {
            ChatApproval.ALL -> PreferencesUpdate(chatAutoApproveAll = on)
            ChatApproval.DIARY_DELETES -> PreferencesUpdate(chatAutoApproveDiaryDeletes = on)
            ChatApproval.LIBRARY_DELETES -> PreferencesUpdate(chatAutoApproveLibraryDeletes = on)
            ChatApproval.LIBRARY_CHANGES -> PreferencesUpdate(chatAutoApproveLibraryChanges = on)
            ChatApproval.BULK_CHANGES -> PreferencesUpdate(chatAutoApproveBulkChanges = on)
            ChatApproval.PREFERENCES -> PreferencesUpdate(chatAutoApprovePreferences = on)
        }
}
