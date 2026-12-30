import Foundation

/// Whether Today tells the user that an administrator enabled the assistant
/// for them: this device saw the account without access and now sees it with
/// (root CLAUDE.md, "Assistant enabled"). Mirrors `aiUnlock` in
/// src/lib/utils/ai-unlock.ts; pinned by tests/fixtures/shared/ai-unlock.json.
struct AiUnlock: Equatable {
    /// What the device keeps until the note is put away or the chat is opened.
    let pending: Bool
    let visible: Bool

    static func resolve(pending: Bool, capability: ChatCapability?) -> AiUnlock {
        let available = capability?.available == true
        let next = pending || (!available && capability?.blockedReason == "no_access")
        return AiUnlock(pending: next, visible: next && available)
    }
}
