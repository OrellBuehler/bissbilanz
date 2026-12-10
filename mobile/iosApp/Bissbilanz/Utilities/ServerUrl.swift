import Foundation

enum ServerUrlError: Error, Equatable {
    case empty
    case invalid
    case insecure
}

/// The rule for the server address a user types, and for whether a server's
/// `/api/health` version is new enough. Shared with the web and Android through
/// `tests/fixtures/shared/server-url.json`.
enum ServerUrl {
    static let minServerVersion = "2.3.0"

    #if DEBUG
    static let allowsHttp = true
    #else
    static let allowsHttp = false
    #endif

    /// `scheme://host[:port]`, nothing else. A missing scheme means https; the
    /// scheme and host are lowercased; path, query and fragment are dropped;
    /// the scheme's default port is dropped; userinfo is refused.
    static func normalize(_ text: String, allowHttp: Bool = ServerUrl.allowsHttp) -> Result<String, ServerUrlError> {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return .failure(.empty) }

        var scheme = "https"
        var rest = trimmed
        if let marker = trimmed.range(of: "://") {
            let candidate = String(trimmed[trimmed.startIndex ..< marker.lowerBound])
            if isSchemeName(candidate) {
                scheme = candidate.lowercased()
                rest = String(trimmed[marker.upperBound...])
            }
        }
        guard scheme == "https" || scheme == "http" else { return .failure(.invalid) }

        let authority = rest.prefix { $0 != "/" && $0 != "?" && $0 != "#" }
        if authority.contains("@") { return .failure(.invalid) }

        var host = String(authority)
        var port: Int?
        if let colon = authority.lastIndex(of: ":") {
            host = String(authority[authority.startIndex ..< colon])
            let portText = String(authority[authority.index(after: colon)...])
            if !portText.isEmpty {
                guard portText.allSatisfy({ $0.isASCII && $0.isNumber }),
                      let value = Int(portText), (1 ... 65535).contains(value)
                else { return .failure(.invalid) }
                port = value
            }
        }
        guard isHostName(host) else { return .failure(.invalid) }
        if scheme == "http", !allowHttp { return .failure(.insecure) }

        let defaultPort = scheme == "https" ? 443 : 80
        var suffix = ""
        if let port, port != defaultPort { suffix = ":\(port)" }
        return .success("\(scheme)://\(host.lowercased())\(suffix)")
    }

    /// A pre-release or build suffix after the patch is ignored, a leading "v"
    /// too. A version that is not major.minor.patch ("dev", "", a commit) is
    /// supported, as is any `minimum` that is not one.
    static func versionSupported(_ version: String, minimum: String) -> Bool {
        guard let found = parts(of: version), let required = parts(of: minimum) else { return true }
        for index in 0 ..< 3 where found[index] != required[index] {
            return found[index] > required[index]
        }
        return true
    }

    /// The address without its scheme, as the sign-in screen and Settings name a server.
    static func displayName(_ baseURL: String) -> String {
        for prefix in ["https://", "http://"] where baseURL.hasPrefix(prefix) {
            return String(baseURL.dropFirst(prefix.count))
        }
        return baseURL
    }

    private static func isSchemeName(_ text: String) -> Bool {
        !text.isEmpty && text.allSatisfy { isNameCharacter($0, extra: "+-.") }
    }

    private static func isHostName(_ host: String) -> Bool {
        guard !host.isEmpty, !host.hasPrefix("."), !host.hasSuffix(".") else { return false }
        return host.allSatisfy { isNameCharacter($0, extra: ".-_") }
    }

    private static func isNameCharacter(_ character: Character, extra: String) -> Bool {
        guard character.isASCII else { return false }
        return character.isLetter || character.isNumber || extra.contains(character)
    }

    private static func parts(of version: String) -> [Int]? {
        var text = Substring(version.trimmingCharacters(in: .whitespacesAndNewlines))
        if text.hasPrefix("v") || text.hasPrefix("V") { text = text.dropFirst() }
        let core = text.prefix { $0 != "-" && $0 != "+" }
        let pieces = core.split(separator: ".", omittingEmptySubsequences: false)
        guard pieces.count == 3 else { return nil }
        var numbers: [Int] = []
        for piece in pieces {
            guard !piece.isEmpty, piece.allSatisfy({ $0.isASCII && $0.isNumber }), let value = Int(piece) else {
                return nil
            }
            numbers.append(value)
        }
        return numbers
    }
}
