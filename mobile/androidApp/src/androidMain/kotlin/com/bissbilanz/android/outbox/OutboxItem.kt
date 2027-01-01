package com.bissbilanz.android.outbox

import com.bissbilanz.api.generated.model.AiTaskUpdate
import com.bissbilanz.api.generated.model.ChatMessageContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient

enum class OutboxPhase {
    /** On its way, or right behind the one that is. */
    SENDING,

    /** Goes out by itself once the server can be reached. */
    WAITING,

    /** The server will not take it as it is: it is the user's to change, send again or remove. */
    REFUSED,
}

/**
 * Something the user sent that the server has not accepted yet. It stays on the device, photos
 * included, until it is through or taken back. Items of one [lane] go out one after the other.
 */
@Serializable
data class OutboxItem(
    val id: String,
    val lane: String,
    val createdAt: Long,
    val payload: OutboxPayload,
    /** The idempotency key of its request: the server takes it once, however often it is sent. */
    val key: String = id,
    /** Attempts started, so one that ended with the app counts too. */
    val attempts: Int = 0,
    /** Not before this moment, in epoch ms; 0 is any time. */
    val nextAttemptAt: Long = 0,
    /** Failures that blame the request, not a server that is down. */
    val serverErrors: Int = 0,
    val refusal: OutboxRefusal? = null,
    @Transient val inFlight: Boolean = false,
    /** Whoever sent it is waiting for the answer and shows it. */
    @Transient val awaited: Boolean = false,
    @Transient val phase: OutboxPhase = OutboxPhase.WAITING,
)

/** Why the server does not take an item, as a [code] its sender understands. */
@Serializable
data class OutboxRefusal(
    val code: String,
    val retryAfterSeconds: Long? = null,
    /** An ordinary answer that only looks like a mistake of the app, so there is nothing to report. */
    @Transient val expected: Boolean = false,
)

/** Names of photos already on the server. An upload nothing refers to is deleted there after a day. */
@Serializable
data class UploadedPhotos(
    val names: List<String>,
    val at: Long,
)

/** What an item carries. Stored on the device: a new field needs a default, and names never change. */
@Serializable
sealed interface OutboxPayload {
    /** Ids of the photos stored with the item. */
    val photos: List<String>

    /** Whether the items behind it wait while it is refused. */
    val holdsLane: Boolean get() = false
}

@Serializable
@SerialName("chat_message")
data class ChatMessagePayload(
    /** The id the message gets on the server: the item's own, until the server says it is taken. */
    val messageId: String,
    val conversationId: String,
    val text: String,
    val context: ChatMessageContext,
    /** The conversation did not exist on the server when this was written. */
    val createsConversation: Boolean,
    override val photos: List<String> = emptyList(),
    val uploaded: UploadedPhotos? = null,
) : OutboxPayload {
    override val holdsLane: Boolean get() = true
}

@Serializable
@SerialName("chat_rename")
data class ChatRenamePayload(
    val conversationId: String,
    val title: String?,
) : OutboxPayload {
    override val photos: List<String> get() = emptyList()
}

@Serializable
@SerialName("chat_delete")
data class ChatDeletePayload(
    val conversationId: String,
) : OutboxPayload {
    override val photos: List<String> get() = emptyList()
}

/** A meal for the assistant. */
@Serializable
@SerialName("ai_meal")
data class AiMealPayload(
    val date: String,
    val description: String?,
    val mealType: String?,
    val eatenAt: String?,
    override val photos: List<String> = emptyList(),
    val uploaded: UploadedPhotos? = null,
) : OutboxPayload

@Serializable
@SerialName("ai_reply")
data class AiReplyPayload(
    val taskId: String,
    val text: String,
) : OutboxPayload {
    override val photos: List<String> get() = emptyList()
}

@Serializable
@SerialName("ai_change")
data class AiTaskChangePayload(
    val taskId: String,
    val change: AiTaskChange,
    override val photos: List<String> = emptyList(),
    val uploaded: UploadedPhotos? = null,
) : OutboxPayload

@Serializable
sealed interface AiTaskChange {
    @Serializable
    @SerialName("dismiss")
    data object Dismiss : AiTaskChange

    @Serializable
    @SerialName("delete")
    data object Delete : AiTaskChange

    @Serializable
    @SerialName("accept")
    data class Accept(
        val itemIds: List<String>,
    ) : AiTaskChange

    /** [update] without the photos added here, which are uploaded first and put behind its own. */
    @Serializable
    @SerialName("edit")
    data class Edit(
        val update: AiTaskUpdate,
        val clearedKeys: List<String>,
        val keptPhotoUrls: List<String>,
    ) : AiTaskChange
}
