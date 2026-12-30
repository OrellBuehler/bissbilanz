import Foundation

/// What the assistant asks about before it does it, one switch each
/// (`docs/ai-chat.md` §7.1); the Swift side of the shared `ChatApprovals.kt`.
enum ChatApproval: CaseIterable, Sendable {
    case all
    case diaryDeletes
    case libraryDeletes
    case libraryChanges
    case bulkChanges
    case preferences

    static var kinds: [ChatApproval] {
        allCases.filter { $0 != .all }
    }

    /// False on a server that cannot store the switches and for an account
    /// without the chat.
    static func isConfigurable(_ preferences: Preferences, capability: ChatCapability?) -> Bool {
        guard preferences.chatAutoApproveAll != nil else { return false }
        switch capability?.blockedReason {
        case "no_access"?, "not_configured"?: return false
        default: return true
        }
    }

    func isOn(in preferences: Preferences) -> Bool {
        let stored = switch self {
        case .all: preferences.chatAutoApproveAll
        case .diaryDeletes: preferences.chatAutoApproveDiaryDeletes
        case .libraryDeletes: preferences.chatAutoApproveLibraryDeletes
        case .libraryChanges: preferences.chatAutoApproveLibraryChanges
        case .bulkChanges: preferences.chatAutoApproveBulkChanges
        case .preferences: preferences.chatAutoApprovePreferences
        }
        return stored == true
    }

    func update(on isOn: Bool) -> PreferencesUpdate {
        var update = PreferencesUpdate()
        switch self {
        case .all: update.chatAutoApproveAll = isOn
        case .diaryDeletes: update.chatAutoApproveDiaryDeletes = isOn
        case .libraryDeletes: update.chatAutoApproveLibraryDeletes = isOn
        case .libraryChanges: update.chatAutoApproveLibraryChanges = isOn
        case .bulkChanges: update.chatAutoApproveBulkChanges = isOn
        case .preferences: update.chatAutoApprovePreferences = isOn
        }
        return update
    }
}
