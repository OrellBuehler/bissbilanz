import Foundation

/// Whether an answer's notice offers "Try again". The server cannot run a
/// failed turn again, and the same text posted again would be a second copy of
/// the question in the conversation (and in what the assistant reads), its
/// photos copied twice. So Try again asks in a message of its own
/// (`L10n.chatRetryPrompt`): the server kept the failed turn, the question,
/// its photos and the steps that ran, and the assistant picks up from there.
///
/// Only the last message of the conversation offers it, and only while no run
/// is active, no message of the chat is on its way, the chat can take one and
/// has not reached its 40 messages. Only an ending a second attempt can change
/// does: a failure the server reports as an error of its own (`api_error`,
/// `internal_error`, a reason this build does not know) and an interruption.
/// A closed gate, a used-up budget, a refusal, a full chat and a model that
/// cannot read photos end the same way again.
enum ChatRetry {
    static let finalReasons: Set<String> = [
        "not_configured",
        "disabled",
        "no_access",
        "user_budget_exhausted",
        "global_budget_exhausted",
        "refusal",
        "conversation_too_long",
        "images_unsupported",
    ]

    static func offersRetry(
        _ message: ChatMessage,
        isLast: Bool,
        run: ChatRun?,
        hasPending: Bool,
        canSend: Bool,
        userMessages: Int
    ) -> Bool {
        guard isLast, canSend, !hasPending, run?.isActive != true, !message.isFromUser else { return false }
        guard userMessages < ChatLimits.maxUserMessagesPerConversation else { return false }
        return isRetryable(status: message.status, reason: message.reason)
    }

    static func isRetryable(status: String, reason: String?) -> Bool {
        switch status {
        case "interrupted": true
        case "failed": !finalReasons.contains(reason ?? "")
        default: false
        }
    }

    /// What a Try again stands for: the text of the user's last message that
    /// is not itself a Try again (in any of the app's languages), so a full
    /// chat hands the question, not the prompt, to a new one.
    static func question(in messages: [ChatMessage]) -> String? {
        let prompts = Set(AppLocale.allCases.map { L10n.chatRetryPrompt(in: $0) })
        for message in messages.reversed() where message.isFromUser {
            let text = ChatCopyText.text(for: message)
            if !text.isEmpty, !prompts.contains(text) { return text }
        }
        return nil
    }
}
