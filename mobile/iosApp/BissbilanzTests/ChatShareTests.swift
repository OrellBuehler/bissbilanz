@testable import Bissbilanz
import Foundation
import Testing

@Suite("Chat share link")
struct ChatShareLinkTests {
    private let batch = UUID(uuidString: "6F9619FF-8B86-D011-B42D-00C04FC964FF")!

    @Test("A valid share link names its batch")
    func parsesBatch() throws {
        let url = try #require(URL(string: "bissbilanz://chat?share=\(batch.uuidString)"))
        #expect(DeepLink.parse(url) == .chatShare(batch))
        #expect(DeepLink.chatShare(batch).id == "chat-share-\(batch.uuidString)")
    }

    @Test("The extension's URL round-trips through the parser")
    func roundTrip() throws {
        let url = try #require(ChatShareInbox.url(for: batch))
        #expect(DeepLink.parse(url) == .chatShare(batch))
    }

    @Test("A missing or invalid batch id is not a link")
    func rejectsBadIds() throws {
        let bad = [
            "bissbilanz://chat",
            "bissbilanz://chat?share=",
            "bissbilanz://chat?share=not-a-uuid",
            "bissbilanz://chat?other=\(batch.uuidString)",
            "bissbilanz://chat?share=../../etc/passwd",
            "bissbilanz://chat?share=..%2F..%2F\(batch.uuidString)",
            "bissbilanz://chat?share=\(batch.uuidString)/..",
            "bissbilanz://chat?share=\(batch.uuidString)%2F..%2F..",
        ]
        for text in bad {
            let url = try #require(URL(string: text))
            #expect(DeepLink.parse(url) == nil, "\(text)")
        }
    }

    @Test("Only canonical UUIDs become batch ids")
    func batchIdValidation() {
        #expect(ChatShareInbox.batchId(batch.uuidString) == batch)
        #expect(ChatShareInbox.batchId("") == nil)
        #expect(ChatShareInbox.batchId("../" + batch.uuidString) == nil)
        #expect(ChatShareInbox.batchId(batch.uuidString + "/x") == nil)
        #expect(ChatShareInbox.batchId(batch.uuidString.replacingOccurrences(of: "-", with: "")) == nil)
    }

    @MainActor
    @Test("A share link goes to the chat request, every other link to the sheet")
    func routerSplitsLinks() {
        let router = DeepLinkRouter()
        router.receive(.chatShare(batch))
        #expect(router.chatShare == batch)
        #expect(router.pending == nil)

        router.receive(.scanner)
        #expect(router.pending == .scanner)
        #expect(router.chatShare == batch)
    }

    @MainActor
    @Test("A delivered batch is not requested again")
    func routerDeliversOnce() {
        let router = DeepLinkRouter()
        router.requestChatShare(batch)
        #expect(router.chatShare == batch)
        router.chatShare = nil
        #expect(router.markChatShareDelivered(batch))
        #expect(!router.markChatShareDelivered(batch))
        router.requestChatShare(batch)
        #expect(router.chatShare == nil)
    }
}

@Suite("Chat share inbox")
struct ChatShareInboxTests {
    private func makeInbox() -> (ChatShareInbox, URL) {
        let base = FileManager.default.temporaryDirectory
            .appendingPathComponent("ChatShareInboxTests-\(UUID().uuidString)", isDirectory: true)
        return (ChatShareInbox(root: base.appendingPathComponent("SharedImages", isDirectory: true)), base)
    }

    private func age(_ inbox: ChatShareInbox, _ batch: UUID, to date: Date) throws {
        try FileManager.default.setAttributes(
            [.modificationDate: date],
            ofItemAtPath: inbox.root.appendingPathComponent(batch.uuidString).path
        )
    }

    @Test("Photos come back in the order they were written")
    func writeAndLoad() throws {
        let (inbox, base) = makeInbox()
        defer { try? FileManager.default.removeItem(at: base) }
        let photos = (0 ..< 12).map { Data([UInt8($0), 1, 2]) }

        let batch = try inbox.write(photos)
        let loaded = try inbox.load(batch)

        #expect(loaded.images == photos)
        #expect(loaded.unreadable == 0)
        #expect(try inbox.pendingBatches().map(\.id) == [batch])
    }

    @Test("Nothing to write is an error and leaves no batch")
    func writeNothing() throws {
        let (inbox, base) = makeInbox()
        defer { try? FileManager.default.removeItem(at: base) }

        #expect(throws: ChatShareInbox.InboxError.nothingToWrite) {
            try inbox.write([])
        }
        #expect(try inbox.pendingBatches().isEmpty)
    }

    @Test("Loading an unknown batch says it is missing")
    func loadMissing() throws {
        let (inbox, base) = makeInbox()
        defer { try? FileManager.default.removeItem(at: base) }

        #expect(throws: ChatShareInbox.InboxError.missingBatch) {
            try inbox.load(UUID())
        }
    }

    @Test("Consuming a batch deletes it, and deleting twice is fine")
    func consume() throws {
        let (inbox, base) = makeInbox()
        defer { try? FileManager.default.removeItem(at: base) }
        let batch = try inbox.write([Data([1])])

        try inbox.remove(batch)
        try inbox.remove(batch)

        #expect(try inbox.pendingBatches().isEmpty)
        #expect(throws: ChatShareInbox.InboxError.missingBatch) {
            try inbox.load(batch)
        }
    }

    @Test("Batches list newest first and ignore partial or foreign entries")
    func listing() throws {
        let (inbox, base) = makeInbox()
        defer { try? FileManager.default.removeItem(at: base) }
        let now = Date()
        let older = try inbox.write([Data([1])])
        let newer = try inbox.write([Data([2])])
        try age(inbox, older, to: now.addingTimeInterval(-600))
        try age(inbox, newer, to: now.addingTimeInterval(-60))
        try FileManager.default.createDirectory(
            at: inbox.root.appendingPathComponent(UUID().uuidString + ChatShareInbox.partialSuffix),
            withIntermediateDirectories: true
        )
        try FileManager.default.createDirectory(
            at: inbox.root.appendingPathComponent("not-a-batch"),
            withIntermediateDirectories: true
        )

        #expect(try inbox.pendingBatches().map(\.id) == [newer, older])
    }

    @Test("Expired batches and stale partial folders are deleted, the newest fresh one is returned")
    func expiry() throws {
        let (inbox, base) = makeInbox()
        defer { try? FileManager.default.removeItem(at: base) }
        let now = Date()
        let stale = try inbox.write([Data([1])])
        let fresh = try inbox.write([Data([2])])
        try age(inbox, stale, to: now.addingTimeInterval(-ChatShareInbox.maxAge - 60))
        try age(inbox, fresh, to: now.addingTimeInterval(-3600))
        let partial = inbox.root.appendingPathComponent(UUID().uuidString + ChatShareInbox.partialSuffix)
        try FileManager.default.createDirectory(at: partial, withIntermediateDirectories: true)
        try FileManager.default.setAttributes(
            [.modificationDate: now.addingTimeInterval(-ChatShareInbox.maxAge - 60)],
            ofItemAtPath: partial.path
        )

        let newest = try inbox.newestPendingBatch(now: now)

        #expect(newest == fresh)
        #expect(try inbox.pendingBatches().map(\.id) == [fresh])
        #expect(!FileManager.default.fileExists(atPath: partial.path))
    }

    @Test("An inbox that was never written to is empty")
    func emptyInbox() throws {
        let (inbox, base) = makeInbox()
        defer { try? FileManager.default.removeItem(at: base) }

        #expect(try inbox.pendingBatches().isEmpty)
        #expect(try inbox.removeExpired() == 0)
        #expect(try inbox.newestPendingBatch() == nil)
    }
}
