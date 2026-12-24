import Foundation
import Observation
import SwiftData

enum RecapLoad: Equatable, Sendable {
    /// `payload` is what the embedded page's `recapHost.load` takes.
    case ready(payload: String, preview: Bool)
    case missing
    case failed
}

/// The yearly reviews: the server's stored ones when signed in; in Local mode
/// a diary the embedded page calculates from, whose result is kept on the
/// device.
@MainActor
@Observable
final class RecapStore {
    static let seenYearKey = "recap_seen_year"

    private(set) var years: [RecapYear] = []
    /// The newest review opened or put away on Today.
    private(set) var seenYear: Int

    private let container: ModelContainer
    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let archive: RecapArchive
    private let defaults: UserDefaults
    private let today: @MainActor () -> String

    init(
        container: ModelContainer,
        api: BissbilanzAPI,
        appMode: AppModeManager,
        archive: RecapArchive = .standard,
        defaults: UserDefaults = .standard,
        today: @escaping @MainActor () -> String = { DateFormatting.isoDay(of: AppClock.now) }
    ) {
        self.container = container
        self.api = api
        self.appMode = appMode
        self.archive = archive
        self.defaults = defaults
        self.today = today
        seenYear = defaults.integer(forKey: Self.seenYearKey)
    }

    // MARK: - Announcement on Today

    /// The review Today announces, from 31 December to the end of January.
    var announcedYear: Int? {
        guard let year = pendingYear, years.contains(RecapYear(year: year, preview: false)) else { return nil }
        return year
    }

    private var pendingYear: Int? {
        RecapCalendar.announcedYear(today: today()).flatMap { $0 > seenYear ? $0 : nil }
    }

    /// Asks for the reviews only while there may be one to announce.
    func refreshAnnouncement() async {
        if pendingYear != nil { await refresh() }
    }

    func markSeen(_ year: Int) {
        guard year > seenYear else { return }
        seenYear = year
        defaults.set(year, forKey: Self.seenYearKey)
    }

    // MARK: - Reviews

    /// A server without reviews (404) has none; the API layer reports the rest.
    func refresh() async {
        if appMode.isLocal {
            years = await localYears()
        } else {
            years = (try? await api.getRecaps()) ?? []
        }
    }

    func load(_ year: Int) async -> RecapLoad {
        let result = appMode.isLocal ? await loadLocal(year) : await loadFromServer(year)
        if case .ready(_, preview: false) = result { markSeen(year) }
        return result
    }

    /// Stores what the page calculated in Local mode.
    func keep(_ year: Int, recap: String) {
        guard appMode.isLocal else { return }
        let stored = archive.read(year)
        guard stored?.settled != true else { return }
        write(
            StoredRecap(
                recap: recap,
                shareItems: stored?.shareItems ?? archive.shareItems(before: year),
                settled: RecapCalendar.isSettled(year, today: today())
            ),
            for: year
        )
    }

    func saveShareItems(_ year: Int, items: [String]) async {
        guard appMode.isLocal else {
            try? await api.updateRecapShare(year: year, items: items)
            return
        }
        var stored = archive.read(year) ?? StoredRecap()
        stored.shareItems = items
        write(stored, for: year)
    }

    private func write(_ recap: StoredRecap, for year: Int) {
        do {
            try archive.write(recap, for: year)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "RecapStore.write"])
        }
    }

    private func localYears() async -> [RecapYear] {
        let logged: [Int: Int]
        do {
            logged = try await RecapDiaryReader.loggedDaysPerYear(container: container)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "RecapStore.localYears"])
            logged = [:]
        }
        let day = today()
        let open = logged
            .filter { $0.value >= RecapCalendar.minLoggedDays && RecapCalendar.isUnlocked($0.key, today: day) }
            .map(\.key)
        let stored = archive.years().filter { archive.read($0)?.recap != nil }
        return Set(open + stored).sorted(by: >).map { RecapYear(year: $0, preview: false) }
    }

    private func loadLocal(_ year: Int) async -> RecapLoad {
        let stored = archive.read(year)
        let isUnlocked = RecapCalendar.isUnlocked(year, today: today())
        let shareItems = stored?.shareItems ?? archive.shareItems(before: year)
        if let recap = stored?.recap, stored?.settled == true || !isUnlocked {
            return .ready(payload: Self.payload("recap", json: recap, shareItems: shareItems), preview: false)
        }
        guard isUnlocked else { return .missing }
        do {
            let input = try await RecapDiaryReader.gather(
                container: container,
                year: year,
                timeZone: TimeZone.current.identifier,
                fasts: FastingSessionStore.loadHistory()
            )
            let json = try String(decoding: JSONEncoder().encode(input), as: UTF8.self)
            return .ready(payload: Self.payload("input", json: json, shareItems: shareItems), preview: false)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "RecapStore.loadLocal"])
            return .failed
        }
    }

    private func loadFromServer(_ year: Int) async -> RecapLoad {
        do {
            let data = try await api.getRecap(year: year)
            let preview = try JSONDecoder().decode(ServedRecap.self, from: data).preview
            return .ready(payload: String(decoding: data, as: UTF8.self), preview: preview)
        } catch {
            return Self.serverFailure(error)
        }
    }

    /// The API layer has reported a failed request; an unreadable answer is ours to report.
    private static func serverFailure(_ error: Error) -> RecapLoad {
        if case APIError.notFound = error { return .missing }
        if error is DecodingError {
            ErrorReporter.capture(error, context: ["operation": "RecapStore.loadFromServer"])
        }
        return .failed
    }

    private struct ServedRecap: Decodable {
        let preview: Bool
    }

    private static func payload(_ key: String, json: String, shareItems: [String]?) -> String {
        let items = shareItems.flatMap { try? JSONEncoder().encode($0) }.map { String(decoding: $0, as: UTF8.self) }
        return "{\"\(key)\":\(json),\"shareItems\":\(items ?? "null")}"
    }
}
