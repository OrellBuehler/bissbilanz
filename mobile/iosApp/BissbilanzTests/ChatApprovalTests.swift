@testable import Bissbilanz
import Foundation
import Testing

@Suite("What the chat may do without asking")
struct ChatApprovalTests {
    private static func preferences(_ change: (inout Preferences) -> Void = { _ in }) -> Preferences {
        var preferences = Preferences.defaults
        preferences.chatAutoApproveAll = false
        change(&preferences)
        return preferences
    }

    @Test("The switches are gone on a server that does not send them")
    func olderServer() {
        let chat = ChatCapability(available: true)
        #expect(ChatApproval.isConfigurable(.defaults, capability: chat) == false)
        #expect(ChatApproval.isConfigurable(Self.preferences(), capability: chat))
        #expect(ChatApproval.isConfigurable(Self.preferences(), capability: nil))
    }

    @Test("They are gone without the chat, but stay while it only pauses")
    func capability() {
        func isConfigurable(_ reason: String) -> Bool {
            ChatApproval.isConfigurable(
                Self.preferences(),
                capability: ChatCapability(available: false, blockedReason: reason)
            )
        }
        #expect(isConfigurable("no_access") == false)
        #expect(isConfigurable("not_configured") == false)
        #expect(isConfigurable("user_budget_exhausted"))
        #expect(isConfigurable("zz_future_reason"))
    }

    @Test("Each switch reads and writes its own preference")
    func ownPreference() throws {
        for approval in ChatApproval.allCases {
            let patch = try JSONPatch.dictionary(of: approval.update(on: true))
            let merged = try JSONPatch.merged(Preferences.self, base: Self.preferences(), patch: patch)
            #expect(ChatApproval.allCases.filter { $0.isOn(in: merged) } == [approval])
        }
    }

    @Test("The status names everything, a count or that it asks")
    func status() {
        let asks = L10n.chatApprovalsStatus(Self.preferences())
        let some = L10n.chatApprovalsStatus(Self.preferences { $0.chatAutoApproveDiaryDeletes = true })
        let everything = L10n.chatApprovalsStatus(Self.preferences { $0.chatAutoApproveAll = true })
        #expect(Set([asks, some, everything]).count == 3)
        #expect(some.hasPrefix("1 "))
        #expect(some.contains(" 5 "))
    }

    @Test("The preferences carry the switches, and stay readable without them")
    func coding() throws {
        let data = try JSONEncoder().encode(Self.preferences { $0.chatAutoApprovePreferences = true })
        let decoded = try JSONDecoder().decode(Preferences.self, from: data)
        #expect(decoded.chatAutoApproveAll == false)
        #expect(decoded.chatAutoApprovePreferences == true)
        #expect(decoded.chatAutoApproveBulkChanges == nil)
    }
}
