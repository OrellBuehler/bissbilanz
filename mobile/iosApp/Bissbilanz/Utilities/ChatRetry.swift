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

    /// What a full chat hands to a new one: the text of the user's last
    /// message, or, when that is a Try again (in any of the app's languages),
    /// of the message it stood for. It stops at the first message that is not
    /// a Try again: a question of photos alone hands over nothing, never an
    /// older question that was already answered (its entries logged twice).
    static func question(in messages: [ChatMessage]) -> String? {
        let prompts = Set(AppLocale.allCases.map { L10n.chatRetryPromptText(in: $0) })
        for message in messages.reversed() where message.isFromUser {
            let text = ChatCopyText.text(for: message)
            if prompts.contains(text) { continue }
            return text.isEmpty ? nil : text
        }
        return nil
    }

    /// `question(in:)` for the answer that ended because the chat is full:
    /// up to the user's message its run answered, else the whole chat.
    static func question(answeredBy answer: ChatMessage?, in messages: [ChatMessage]) -> String? {
        guard let runId = answer?.runId,
              let asked = messages.lastIndex(where: { $0.isFromUser && $0.runId == runId })
        else { return question(in: messages) }
        return question(in: Array(messages[...asked]))
    }

    /// What Edit on an unsent message puts in the composer: its text after
    /// what is being typed there. Nil for a Try again, which is not the
    /// user's words, so the composer stays as it is.
    static func composerText(restoring message: ChatPendingMessage, after draft: String) -> String? {
        guard !message.isRetry else { return nil }
        return draft.isEmpty ? message.text : draft + "\n\n" + message.text
    }
}
