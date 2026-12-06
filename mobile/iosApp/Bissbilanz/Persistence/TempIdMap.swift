import Foundation

/// Durable `temp_` → server id lookup for foods and recipes whose queued
/// create has drained. `LocalRemap` rewrites the local rows and the queued ops
/// when that happens, but anything that captured the temp id beforehand (an
/// open detail screen, a log sheet, a background labelling task) still holds
/// the dead id afterwards; repositories and the sync queue resolve it through
/// here instead of acting on an id the server never had. Bounded, oldest
/// mappings dropped first. Writes stay on the main actor; reads are
/// nonisolated, so background readers (`LoggedAmountsReader`) resolve too.
@MainActor
enum TempIdMap {
    private nonisolated static let key = "temp_id_resolutions"
    private static let capacity = 500
    private nonisolated static let fromKey = "from"
    private nonisolated static let toKey = "to"

    static func record(from tempId: String, to serverId: String) {
        guard LocalStore.isTempId(tempId), tempId != serverId else { return }
        var pairs = stored().filter { $0[fromKey] != tempId }
        pairs.append([fromKey: tempId, toKey: serverId])
        if pairs.count > capacity {
            pairs.removeFirst(pairs.count - capacity)
        }
        UserDefaults.standard.set(pairs, forKey: key)
    }

    nonisolated static func lookup(_ id: String) -> String? {
        guard LocalStore.isTempId(id) else { return nil }
        return stored().last { $0[fromKey] == id }?[toKey]
    }

    nonisolated static func resolved(_ id: String) -> String {
        lookup(id) ?? id
    }

    private nonisolated static func stored() -> [[String: String]] {
        UserDefaults.standard.array(forKey: key) as? [[String: String]] ?? []
    }
}
