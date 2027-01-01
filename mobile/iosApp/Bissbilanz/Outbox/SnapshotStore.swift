import Foundation

/// Copies of what was read last, for reading it without the server: the list
/// of AI tasks, the list of chats and the chats themselves. Left out of
/// backups and deleted with the account's other data.
@MainActor
final class SnapshotStore {
    nonisolated static let chatsKept = 30
    private nonisolated static let chatPrefix = "chat_"

    private let root: URL
    /// The end of a chain: writes of one copy never overtake each other.
    private var storing: Task<Void, Never>?

    init(root: URL = DeviceFolder.url("Snapshots")) {
        self.root = root
    }

    nonisolated static func chatName(_ id: String) -> String {
        chatPrefix + id
    }

    func save<Value: Encodable & Sendable>(_ value: Value, as name: String) {
        let root = self.root
        enqueue {
            do {
                try DeviceFolder.create(root)
                try JSONEncoder().encode(value).write(to: Self.file(name, in: root), options: .atomic)
                if name.hasPrefix(Self.chatPrefix) {
                    Self.dropOldChats(in: root)
                }
            } catch {
                ErrorReporter.capture(error, context: ["op": "saveSnapshot"])
            }
        }
    }

    /// Nil when there is no copy, or one this build cannot read.
    func load<Value: Decodable & Sendable>(_: Value.Type, from name: String) async -> Value? {
        await storing?.value
        let file = Self.file(name, in: root)
        return await Task.detached(priority: .userInitiated) { () -> Value? in
            guard let data = try? Data(contentsOf: file) else { return nil }
            do {
                return try JSONDecoder().decode(Value.self, from: data)
            } catch {
                ErrorReporter.capture(error, context: ["op": "loadSnapshot"])
                return nil
            }
        }.value
    }

    func remove(_ name: String) {
        let file = Self.file(name, in: root)
        enqueue {
            try? FileManager.default.removeItem(at: file)
        }
    }

    func clear() {
        let root = self.root
        enqueue {
            try? FileManager.default.removeItem(at: root)
        }
    }

    private func enqueue(_ work: @escaping @Sendable () -> Void) {
        let previous = storing
        storing = Task {
            await previous?.value
            await Task.detached(priority: .utility) { work() }.value
        }
    }

    private nonisolated static func file(_ name: String, in root: URL) -> URL {
        root.appendingPathComponent(name + ".json")
    }

    private nonisolated static func dropOldChats(in root: URL) {
        let files = (try? FileManager.default.contentsOfDirectory(
            at: root, includingPropertiesForKeys: [.contentModificationDateKey]
        )) ?? []
        let chats = files.filter { $0.lastPathComponent.hasPrefix(chatPrefix) }
        guard chats.count > chatsKept else { return }
        func changed(_ url: URL) -> Date {
            (try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
        }
        for file in chats.sorted(by: { changed($0) > changed($1) }).dropFirst(chatsKept) {
            try? FileManager.default.removeItem(at: file)
        }
    }
}
