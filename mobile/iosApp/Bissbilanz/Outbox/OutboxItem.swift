import Foundation

/// How something the user sent stands while the server does not have it.
enum OutboxPhase: Equatable, Sendable {
    /// On its way, or right behind the item that is.
    case sending
    /// Goes out by itself once the server can be reached.
    case waiting
    /// The server will not take it as it is: it is the user's to change, send
    /// again or remove.
    case refused
}

/// Why the server does not take an item, in the words its sender understands.
struct OutboxRefusal: Codable, Equatable, Sendable {
    var code: String
    var status: Int?
    var message: String?
    var retryAfter: TimeInterval?
}

/// Photos already on the server. An upload nothing refers to is deleted there
/// after a day.
struct UploadedPhotos: Codable, Equatable, Sendable {
    let names: [String]
    let at: Date
}

/// Something the user sent that the server has not accepted yet. It stays on
/// the device, photos included, until it is through or taken back. Items of
/// one `lane` go out one after the other.
///
/// Stored as JSON and read by later builds: names never change, and a new
/// field has to be optional.
struct OutboxItem: Codable, Identifiable, Equatable, Sendable {
    let id: String
    let lane: String
    let createdAt: Date
    var payload: OutboxPayload
    var photoCount: Int
    /// The idempotency key of its request: the server takes it once, however
    /// often it is sent.
    var key: String
    var uploaded: UploadedPhotos?
    /// Attempts started, so one that ended with the app counts too.
    var attempts = 0
    /// Not before this moment; nil is any time.
    var nextAttemptAt: Date?
    /// Failures that blame the request, not a server that is down.
    var serverErrors = 0
    var refusal: OutboxRefusal?
    var inFlight = false
    /// Whoever sent it is waiting for the answer and shows it.
    var isAwaited = false
    var phase = OutboxPhase.waiting

    private enum CodingKeys: String, CodingKey {
        case id, lane, createdAt, payload, photoCount, key, uploaded
        case attempts, nextAttemptAt, serverErrors, refusal
    }
}

enum OutboxPayload: Codable, Equatable, Sendable {
    case chatMessage(OutboxChatMessage)
    case chatRename(conversationId: String, title: String?)
    case chatDelete(conversationId: String)
    case aiMeal(OutboxMeal)
    case aiReply(OutboxReply)
    case aiChange(taskId: String, change: AiTaskChange)

    /// Whether the items behind it wait while it is refused.
    var holdsLane: Bool {
        if case .chatMessage = self { return true }
        return false
    }

    var chatMessage: OutboxChatMessage? {
        if case let .chatMessage(message) = self { return message }
        return nil
    }

    var aiReply: OutboxReply? {
        if case let .aiReply(reply) = self { return reply }
        return nil
    }

    /// For breadcrumbs.
    var kind: String {
        switch self {
        case .chatMessage: "chat_message"
        case .chatRename: "chat_rename"
        case .chatDelete: "chat_delete"
        case .aiMeal: "ai_meal"
        case .aiReply: "ai_reply"
        case .aiChange: "ai_change"
        }
    }
}

struct OutboxChatMessage: Codable, Equatable, Sendable {
    /// The id the message gets on the server: the item's own, until the server
    /// says that it is taken.
    var messageId: String
    let conversationId: String
    let text: String
    let context: ChatMessageContext
    /// The conversation did not exist on the server when this was written.
    var createsConversation: Bool
    /// Sent by "Try again" rather than typed.
    var isRetry: Bool
}

/// A meal for the assistant.
struct OutboxMeal: Codable, Equatable, Sendable {
    let date: String
    var description: String?
    var mealType: String?
    var eatenAt: String?
}

/// A reply to Claude about a task.
struct OutboxReply: Codable, Equatable, Sendable {
    let taskId: String
    let text: String
    /// The user's messages the thread held when this was written, to tell it
    /// from an older one with the same text.
    var baseline: [String]

    /// The thread holds this reply: a send whose answer was lost turns out to
    /// have landed after all.
    func landed(in thread: AiTaskClaudeThread?) -> Bool {
        let messages = thread?.messages ?? []
        return messages.contains { message in
            message.isFromUser && !baseline.contains(message.id) && AiTaskReplyDraft.trimmed(message.text) == text
        }
    }
}

enum AiTaskChange: Codable, Equatable, Sendable {
    case dismiss
    case delete
    case accept(itemIds: [String])
    /// `update` without the photos added here, which are uploaded first and
    /// put behind `keptPhotoUrls`.
    case edit(update: AiTaskUpdate, keptPhotoUrls: [String])
}
