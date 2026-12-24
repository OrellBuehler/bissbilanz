import Foundation

/// What the embedded page posts (`src/lib/recap/host.ts`). A type this build
/// does not know is ignored.
enum RecapHostMessage: Equatable, Sendable {
    case ready
    case close
    case failed(String)
    /// The review the page calculated in Local mode, as a JSON object.
    case calculated(year: Int, recap: String)
    case shareItems(year: Int, items: [String])
    case share(name: String, image: Data)

    static func parse(_ text: String) -> RecapHostMessage? {
        let object = try? JSONSerialization.jsonObject(with: Data(text.utf8))
        guard let message = object as? [String: Any], let type = message["type"] as? String else {
            return .failed("not a message")
        }
        switch type {
        case "ready": return .ready
        case "close": return .close
        case "failed": return .failed(message["message"] as? String ?? "")
        case "recap": return calculated(message) ?? .failed("unreadable recap")
        case "shareItems": return shareItems(message) ?? .failed("unreadable shareItems")
        case "share": return share(message) ?? .failed("unreadable share")
        default: return nil
        }
    }

    private static func calculated(_ message: [String: Any]) -> RecapHostMessage? {
        guard let year = message["year"] as? Int,
              let recap = message["recap"] as? [String: Any],
              let data = try? JSONSerialization.data(withJSONObject: recap, options: .sortedKeys)
        else { return nil }
        return .calculated(year: year, recap: String(decoding: data, as: UTF8.self))
    }

    private static func shareItems(_ message: [String: Any]) -> RecapHostMessage? {
        guard let year = message["year"] as? Int, let items = message["items"] as? [String] else { return nil }
        return .shareItems(year: year, items: items)
    }

    private static func share(_ message: [String: Any]) -> RecapHostMessage? {
        guard let name = message["name"] as? String,
              let image = (message["image"] as? String).flatMap({ Data(base64Encoded: $0) }),
              !image.isEmpty
        else { return nil }
        return .share(name: name, image: image)
    }
}
