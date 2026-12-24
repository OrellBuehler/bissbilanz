@testable import Bissbilanz
import Foundation
import Testing

private final class RecapTestBundleToken {}

/// The app's side of the yearly review: the diary it hands to the page, what
/// it keeps in Local mode, and the messages of the page. The dates are pinned
/// by `SharedFixtureTests.recapDates`.
@Suite("Yearly review")
@MainActor
struct RecapTests {
    private static let day = "2026-03-01"

    private let harness: RepositoryHarness
    private let archive = RecapArchive(
        root: FileManager.default.temporaryDirectory.appendingPathComponent("recaps-\(UUID().uuidString)")
    )

    init() throws {
        harness = try RepositoryHarness(mode: .local)
    }

    private func store(today: String) -> RecapStore {
        RecapStore(
            container: harness.container,
            api: harness.api,
            appMode: harness.appMode,
            archive: archive,
            defaults: harness.defaults,
            today: { today }
        )
    }

    private func logDays(_ count: Int, in year: Int) throws {
        for index in 0 ..< count {
            let date = String(format: "%04d-%02d-%02d", year, index / 28 + 1, index % 28 + 1)
            let entry = try harness.entry(id: "\(year)-\(index)", date: date)
            harness.context.insert(LocalEntry(entry: entry, date: date))
        }
        try harness.context.save()
    }

    private func payload(_ store: RecapStore, _ year: Int) async throws -> [String: Any] {
        guard case let .ready(payload, _) = await store.load(year) else {
            Issue.record("expected a review of \(year)")
            return [:]
        }
        let object = try JSONSerialization.jsonObject(with: Data(payload.utf8))
        return try #require(object as? [String: Any])
    }

    // MARK: - Diary

    private func insertEntry(_ id: String, meal: String, date: String = RecapTests.day, _ fields: [String: Any]) throws {
        let base: [String: Any] = [
            "id": id, "mealType": meal, "servings": 1, "date": date, "createdAt": "\(date)T0\(id.suffix(1)):00:00Z",
        ]
        let entry = try JSONPatch.decode(Entry.self, from: base.merging(fields) { _, new in new })
        harness.context.insert(LocalEntry(entry: entry, date: date))
    }

    private func seedDiary() throws {
        for index in 0 ..< 41 {
            let date = String(format: "2025-%02d-%02d", index / 28 + 10, index % 28 + 1)
            try insertEntry("e\(index)", meal: "Breakfast", date: date, ["foodId": "oats"])
        }
        try insertEntry("f1", meal: "Lunch", date: "2025-10-01", ["recipeId": "curry"])
        try insertEntry("1", meal: "Breakfast", [
            "servings": 0.5, "foodId": "oats", "foodName": "Oats", "eatenAt": "2026-03-01T06:30:00Z",
            "calories": 741, "protein": 27, "carbs": 120, "fat": 14, "fiber": 20,
        ])
        try insertEntry("2", meal: "Lunch", [
            "recipeId": "curry", "foodName": "Curry",
            "calories": 640, "protein": 32, "carbs": 70, "fat": 22, "fiber": 8,
        ])
        try insertEntry("3", meal: "Dinner", [
            "quickName": "Pizza at Gino's", "eatenAt": "2026-03-01T18:15:00Z",
            "quickCalories": 900, "quickProtein": 35, "quickCarbs": 110, "quickFat": 32, "quickFiber": 6,
        ])
        try insertEntry("4", meal: "Snacks", ["quickCalories": 120])
        try insertEntry("5", meal: "Breakfast", [
            "foodId": "vitamin-d", "foodName": "Vitamin D3", "supplementId": "d", "eatenAt": "2026-03-01T06:30:00Z",
            "calories": 5, "protein": 0, "carbs": 0, "fat": 0.5, "fiber": 0,
        ])
        var preferences = Preferences.defaults
        preferences.waterGoalMl = 2500
        harness.context.insert(LocalPreferences(preferences: preferences))
        for (id, kg, time) in [("w1", 76.0, "06"), ("w2", 75.5, "07")] {
            let weight = try JSONPatch.decode(WeightEntry.self, from: [
                "id": id, "userId": "u1", "weightKg": kg, "entryDate": Self.day,
                "loggedAt": "2026-03-01T\(time):00:00Z",
            ])
            harness.context.insert(LocalWeightEntry(entry: weight))
        }
        let night = try JSONPatch.merged(
            SleepEntry.self,
            base: harness.sleepEntry(id: "s", date: Self.day),
            patch: ["bedtime": "2026-02-28T22:00:00Z"]
        )
        harness.context.insert(LocalSleepEntry(entry: night))
        let vitamin = try harness.supplement(id: "d", name: "Vitamin D")
        harness.context.insert(LocalSupplement(supplement: vitamin))
        harness.context.insert(
            LocalSupplementLog(supplementId: "d", date: Self.day, takenAt: "2026-03-01T06:30:00Z")
        )
        for (date, water) in [(Self.day, 1800), ("2026-03-02", 0)] {
            let properties = DayProperties(date: date, isFastingDay: false, waterMl: water)
            harness.context.insert(LocalDayProperties(properties: properties))
        }
        try harness.context.save()
    }

    private func fast(from start: String, to end: String) throws -> FastingSession {
        let startedAt = try #require(DateFormatting.isoDateTime(from: start))
        let endedAt = try #require(DateFormatting.isoDateTime(from: end))
        return FastingSession(startedAt: startedAt, targetHours: 16, endedAt: endedAt)
    }

    @Test("The local diary becomes the input every platform shares")
    func sharedInput() async throws {
        try seedDiary()
        let fasts = try [
            fast(from: "2026-03-01T19:00:00Z", to: "2026-03-02T11:00:00Z"),
            fast(from: "2024-03-01T19:00:00Z", to: "2024-03-02T11:00:00Z"),
        ]
        let input = try await RecapDiaryReader.gather(
            container: harness.container,
            year: 2026,
            timeZone: "Europe/Zurich",
            fasts: fasts
        )
        let url = try #require(
            Bundle(for: RecapTestBundleToken.self).url(forResource: "recap-input", withExtension: "json")
        )
        let expected = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? NSDictionary
        let actual = try JSONSerialization.jsonObject(with: JSONEncoder().encode(input)) as? NSDictionary

        #expect(expected != nil)
        #expect(actual == expected)
    }

    // MARK: - Local mode

    @Test("A local review opens on 31 December with enough logged days")
    func opensOn31December() async throws {
        try logDays(59, in: 2026)
        let store = store(today: "2026-12-31")
        await store.refresh()
        #expect(store.years.isEmpty)

        try logDays(60, in: 2026)
        await store.refresh()
        #expect(store.years == [RecapYear(year: 2026, preview: false)])

        let early = self.store(today: "2026-12-30")
        await early.refresh()
        #expect(early.years.isEmpty)
        #expect(await early.load(2026) == .missing)
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("A local review is calculated again until it settles")
    func settles() async throws {
        try logDays(60, in: 2026)
        let december = store(today: "2026-12-31")
        let opened = try await payload(december, 2026)
        december.keep(2026, recap: #"{"version":1}"#)
        let reopened = try await payload(december, 2026)
        #expect(opened["input"] != nil)
        #expect(reopened["input"] != nil)

        let february = store(today: "2027-02-01")
        let last = try await payload(february, 2026)
        february.keep(2026, recap: #"{"version":2}"#)
        february.keep(2026, recap: #"{"version":3}"#)
        let settled = try await payload(february, 2026)
        #expect(last["input"] != nil)
        #expect(settled["recap"] as? [String: Int] == ["version": 2])
    }

    @Test("The share choice is kept and carried into the next year")
    func shareChoice() async throws {
        let store = store(today: "2026-12-31")
        store.keep(2026, recap: #"{"version":1}"#)
        await store.saveShareItems(2026, items: ["days"])
        store.keep(2026, recap: #"{"version":2}"#)
        #expect(archive.read(2026)?.shareItems == ["days"])

        let next = self.store(today: "2027-12-31")
        let carried = try await payload(next, 2027)
        #expect(carried["shareItems"] as? [String] == ["days"])
    }

    @Test("Today announces a review until it is opened or put away")
    func announcement() async throws {
        try logDays(60, in: 2026)
        let store = store(today: "2027-01-31")
        await store.refreshAnnouncement()
        #expect(store.announcedYear == 2026)

        _ = await store.load(2026)
        #expect(store.announcedYear == nil)
        #expect(self.store(today: "2027-01-31").seenYear == 2026)
    }

    // MARK: - Signed in

    @Test("A signed-in review is the server's answer, unchanged")
    func servedReview() async throws {
        harness.appMode.setMode(.synced)
        let answer = #"{"year":2026,"preview":true,"finalized":false,"recap":{"new":[1]},"shareItems":null}"#
        harness.stub("GET", "/api/recaps/2026", json: answer)
        let store = store(today: "2026-10-01")

        #expect(await store.load(2026) == .ready(payload: answer, preview: true))
        #expect(store.seenYear == 0)
        store.keep(2026, recap: "{}")
        #expect(archive.read(2026) == nil)
    }

    @Test("A signed-in share choice goes to the server only")
    func servedShareChoice() async throws {
        harness.appMode.setMode(.synced)
        harness.stub("PATCH", "/api/recaps/2026", json: #"{"shareItems":["days"]}"#)
        await store(today: "2026-12-31").saveShareItems(2026, items: ["days"])

        let body = try #require(harness.recordedBodies("PATCH", "/api/recaps/2026").first)
        let sent = try JSONDecoder().decode([String: [String]].self, from: body)
        #expect(sent == ["shareItems": ["days"]])
        #expect(archive.read(2026) == nil)
    }

    @Test("A server without reviews has none")
    func olderServer() async {
        harness.appMode.setMode(.synced)
        let store = store(today: "2026-12-31")
        await store.refresh()

        #expect(store.years.isEmpty)
        #expect(await store.load(2026) == .missing)
    }

    // MARK: - Page

    @Test("Every message of the page is read")
    func messages() {
        #expect(RecapHostMessage.parse(#"{"type":"ready"}"#) == .ready)
        #expect(RecapHostMessage.parse(#"{"type":"close"}"#) == .close)
        #expect(
            RecapHostMessage.parse(#"{"type":"recap","year":2026,"recap":{"version":1}}"#)
                == .calculated(year: 2026, recap: #"{"version":1}"#)
        )
        #expect(
            RecapHostMessage.parse(#"{"type":"shareItems","year":2026,"items":["days"]}"#)
                == .shareItems(year: 2026, items: ["days"])
        )
        #expect(
            RecapHostMessage.parse(#"{"type":"share","name":"a.png","image":"AAAA"}"#)
                == .share(name: "a.png", image: Data([0, 0, 0]))
        )
        #expect(RecapHostMessage.parse(#"{"type":"sparkle"}"#) == nil)
        #expect(RecapHostMessage.parse(#"{"type":"share"}"#) == .failed("unreadable share"))
        #expect(RecapHostMessage.parse("") == .failed("not a message"))
    }

    @Test("The page opens in the app's language")
    func pageAddress() {
        let english = RecapPage.url(server: "https://example.com", locale: .en)
        let german = RecapPage.url(server: "https://example.com/", locale: .de)
        #expect(english?.absoluteString == "https://example.com/embed/recap")
        #expect(german?.absoluteString == "https://example.com/de/embed/recap")
    }
}
