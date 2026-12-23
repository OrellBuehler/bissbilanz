import Foundation

/// Keeps the direct Open Food Facts text searches of Local mode within what
/// their API allows (10 a minute per IP, a ban beyond that) and answers a
/// repeated query from memory, as the server's `createProductSearch` does for
/// signed-in users. One per device (`shared`).
actor OpenFoodFactsSearchPacer {
    static let shared = OpenFoodFactsSearchPacer()

    static let searchesPerMinute = 9
    static let minimumPause: TimeInterval = 60
    static let answerLifetime: TimeInterval = 24 * 60 * 60
    static let answerLimit = 50

    private struct Answer {
        let foods: [Food]
        let fetched: Date
    }

    private let now: @Sendable () -> Date
    private var sent: [Date] = []
    private var pausedUntil = Date.distantPast
    private var answers: [String: Answer] = [:]
    /// The remembered queries, oldest first.
    private var remembered: [String] = []

    init(now: @escaping @Sendable () -> Date = { Date() }) {
        self.now = now
    }

    /// A query as it is sent: trimmed, whitespace collapsed. Lowercased it is
    /// the key its answer is remembered under.
    static func term(_ query: String) -> String {
        query.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    func answer(for key: String) -> [Food]? {
        guard let answer = answers[key], now().timeIntervalSince(answer.fetched) < Self.answerLifetime else {
            return nil
        }
        return answer.foods
    }

    /// Counts a search about to be sent; false while paused or when the
    /// minute's searches are used up.
    func admit() -> Bool {
        let time = now()
        guard time >= pausedUntil else { return false }
        sent.removeAll { time.timeIntervalSince($0) >= 60 }
        guard sent.count < Self.searchesPerMinute else { return false }
        sent.append(time)
        return true
    }

    /// After a refusal: no search for `retryAfter`, at least a minute.
    func pause(retryAfter: TimeInterval) {
        pausedUntil = max(pausedUntil, now().addingTimeInterval(max(retryAfter, Self.minimumPause)))
    }

    func remember(_ foods: [Food], for key: String) {
        remembered.removeAll { $0 == key }
        remembered.append(key)
        answers[key] = Answer(foods: foods, fetched: now())
        if remembered.count > Self.answerLimit {
            answers[remembered.removeFirst()] = nil
        }
    }
}
