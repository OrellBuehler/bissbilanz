import Foundation

/// The rules of the messages that wait while the assistant answers
/// (docs/ai-chat.md §4.1). What the transcript shows of them is folded by
/// `ChatTranscript`.
enum ChatQueue {
    /// Send (or the microphone) is offered in Stop's place, and beside Stop
    /// once the server queues messages and there is text.
    static func offersSend(showsStop: Bool, canQueue: Bool, text: String) -> Bool {
        !showsStop || (canQueue && !text.isEmpty)
    }

    /// The ids of the messages that still wait by themselves after `event`,
    /// for a chat the screen no longer folds.
    static func waiting(_ ids: Set<String>, after event: ChatEvent) -> Set<String> {
        var ids = ids
        switch event.type {
        case ChatEventType.messageQueued:
            guard let message = event.queued else { break }
            if message.holdReason == nil {
                ids.insert(message.id)
            } else {
                ids.remove(message.id)
            }
        case ChatEventType.queueRemoved:
            if let messageId = event.messageId {
                ids.remove(messageId)
            }
        case ChatEventType.messageCreated:
            if let messageId = event.message?.id {
                ids.remove(messageId)
            }
        default:
            break
        }
        return ids
    }
}
