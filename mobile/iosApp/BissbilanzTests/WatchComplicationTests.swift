@testable import Bissbilanz
import Foundation
import Testing

/// A local time in June 2026, far from any clock change.
private func localDate(_ day: Int, _ hour: Int) throws -> Date {
    let components = DateComponents(year: 2026, month: 6, day: day, hour: hour)
    return try #require(Calendar.current.date(from: components))
}

private func snapshot(
    day: String = "2026-06-10",
    localeCode: String = "en",
    calories: Double = 1430,
    goal: Double = 2200,
    generatedAt: Date,
    favorites: [WidgetSnapshot.FavoriteFood] = []
) -> WidgetSnapshot {
    WidgetSnapshot(
        date: day,
        localeCode: localeCode,
        calories: calories,
        protein: 96,
        carbs: 152,
        fat: 48,
        fiber: 21,
        calorieGoal: goal,
        proteinGoal: 150,
        carbGoal: 250,
        fatGoal: 70,
        fiberGoal: 30,
        meals: [WidgetSnapshot.Meal(mealType: "Lunch", calories: calories)],
        latestWeightKg: nil,
        latestWeightDate: nil,
        favorites: favorites,
        generatedAt: generatedAt
    )
}

private func state(_ snapshot: WidgetSnapshot) -> WatchState {
    WatchState(snapshot: snapshot, mealTypes: ["Breakfast", "Lunch", "Dinner", "Snacks"], recents: [])
}

// MARK: - Timeline

@Suite("Watch Complication Timeline Tests")
struct WatchComplicationTimelineTests {
    @Test("Today's state shows as sent, and the midnight entry starts the next day at zero against the same goal")
    func rollsOverAtMidnight() throws {
        let now = try localDate(10, 10)
        let midnight = try localDate(11, 0)
        let timeline = WatchComplicationTimeline(
            stored: snapshot(generatedAt: now.addingTimeInterval(-3600)),
            now: now
        )

        #expect(timeline.entries.map(\.date) == [now, midnight])
        let today = try #require(timeline.entries.first)
        #expect(today.snapshot.calories == 1430)
        #expect(today.snapshot.calorieGoal == 2200)
        #expect(!today.isStale)
        let nextDay = try #require(timeline.entries.last)
        #expect(nextDay.snapshot.date == "2026-06-11")
        #expect(nextDay.snapshot.calories == 0)
        #expect(nextDay.snapshot.meals.isEmpty)
        #expect(nextDay.snapshot.calorieGoal == 2200)
        #expect(!nextDay.isStale)
    }

    @Test("A state from yesterday shows nothing eaten today, keeping the goal")
    func yesterdaysStateStartsTodayAtZero() throws {
        let now = try localDate(10, 7)
        let sentLastNight = try localDate(9, 21)
        let timeline = WatchComplicationTimeline(
            stored: snapshot(day: "2026-06-09", generatedAt: sentLastNight),
            now: now
        )

        let today = try #require(timeline.entries.first)
        #expect(today.snapshot.date == "2026-06-10")
        #expect(today.snapshot.calories == 0)
        #expect(today.snapshot.calorieGoal == 2200)
        #expect(!today.isStale)
    }

    @Test("A state the phone sent over a day ago is marked stale")
    func oldStateIsStale() throws {
        let now = try localDate(10, 10)
        let timeline = WatchComplicationTimeline(
            stored: snapshot(day: "2026-06-09", generatedAt: now.addingTimeInterval(-25 * 3600)),
            now: now
        )

        #expect(timeline.entries.map(\.isStale) == [true, true])
    }

    @Test("The moment a state goes stale gets its own entry")
    func staleMomentHasItsOwnEntry() throws {
        let now = try localDate(10, 10)
        let sent = try localDate(9, 11)
        let staleAt = try localDate(10, 11)
        let midnight = try localDate(11, 0)
        let timeline = WatchComplicationTimeline(stored: snapshot(day: "2026-06-09", generatedAt: sent), now: now)

        #expect(timeline.entries.map(\.date) == [now, staleAt, midnight])
        #expect(timeline.entries.map(\.isStale) == [false, true, true])
    }

    @Test("Without a stored state the face shows the empty state, never sample data")
    func noStateShowsEmpty() throws {
        let timeline = try WatchComplicationTimeline(stored: nil, now: localDate(10, 10))

        #expect(timeline.entries.count == 2)
        for entry in timeline.entries {
            #expect(entry.snapshot.calorieGoal == 0)
            #expect(entry.snapshot.calories == 0)
            #expect(entry.snapshot.favorites.isEmpty)
            #expect(!entry.isStale)
        }
    }

    @Test("WidgetKit asks again within two hours, or at midnight when that comes first")
    func reloadDate() throws {
        let morning = try localDate(10, 10)
        let late = try localDate(10, 23)
        let midnight = try localDate(11, 0)
        let stored = snapshot(generatedAt: morning)

        let fromMorning = WatchComplicationTimeline(stored: stored, now: morning)
        let fromLate = WatchComplicationTimeline(stored: stored, now: late)
        #expect(fromMorning.reloadDate == morning.addingTimeInterval(2 * 3600))
        #expect(fromLate.reloadDate == midnight)
    }
}

// MARK: - Complication transfer

@Suite("Watch Complication Transfer Tests")
struct WatchComplicationTransferTests {
    @Test("A change on the face is sent as a complication transfer while the budget lasts")
    func changedFiguresSpendATransfer() {
        #expect(WatchComplicationTransfer.plan(
            signature: "new", lastSent: "old", isComplicationEnabled: true, remainingTransfers: 12
        ) == .complication)
        #expect(WatchComplicationTransfer.plan(
            signature: "new", lastSent: nil, isComplicationEnabled: true, remainingTransfers: 1
        ) == .complication)
    }

    @Test("Unchanged figures, or no complication on the active face, cost nothing")
    func unchangedOrInactiveSkips() {
        #expect(WatchComplicationTransfer.plan(
            signature: "same", lastSent: "same", isComplicationEnabled: true, remainingTransfers: 50
        ) == .skip)
        #expect(WatchComplicationTransfer.plan(
            signature: "new", lastSent: "old", isComplicationEnabled: false, remainingTransfers: 50
        ) == .skip)
    }

    @Test("With the day's budget spent the state is queued instead")
    func spentBudgetQueues() {
        #expect(WatchComplicationTransfer.plan(
            signature: "new", lastSent: "old", isComplicationEnabled: true, remainingTransfers: 0
        ) == .userInfo)
    }

    @Test("A goal change, a log, a new day or another language change the signature")
    func signatureFollowsTheFace() {
        let sent = Date()
        let base = snapshot(generatedAt: sent).complicationSignature
        #expect(snapshot(goal: 2400, generatedAt: sent).complicationSignature != base)
        #expect(snapshot(calories: 1650, generatedAt: sent).complicationSignature != base)
        #expect(snapshot(day: "2026-06-11", generatedAt: sent).complicationSignature != base)
        #expect(snapshot(localeCode: "de", generatedAt: sent).complicationSignature != base)
    }

    @Test("A sync the face can't show leaves the signature alone")
    func signatureIgnoresWhatTheFaceDoesNotShow() {
        let sent = Date()
        let base = snapshot(generatedAt: sent).complicationSignature
        let resynced = snapshot(
            calories: 1430.2,
            generatedAt: sent.addingTimeInterval(600),
            favorites: [WidgetSnapshot.FavoriteFood(id: "f1", name: "Skyr", calories: 98)]
        )
        #expect(resynced.complicationSignature == base)
    }
}

// MARK: - Payload

@Suite("Watch State Payload Tests")
struct WatchStatePayloadTests {
    /// The watch decodes whatever phone build is installed, so a field added to
    /// `WatchState` must be optional; a required one blanks the complication
    /// until the phone is updated.
    @Test("A state from an older phone build, without the later optional fields, still decodes")
    func olderPhoneStateDecodes() throws {
        let legacy = """
        {"snapshot":{"date":"2026-06-10","localeCode":"de","calories":1200,"protein":80,
        "carbs":120,"fat":40,"fiber":20,"calorieGoal":2200,"proteinGoal":150,
        "carbGoal":220,"fatGoal":70,"fiberGoal":30,"meals":[],
        "latestWeightKg":null,"latestWeightDate":null,
        "favorites":[{"id":"f1","name":"Skyr","calories":98}],
        "generatedAt":780000000},
        "mealTypes":["Breakfast","Lunch","Dinner","Snacks"],"recents":[]}
        """
        let data = try #require(legacy.data(using: .utf8))
        let payload: [String: Any] = [WatchPayloadKey.state: data]

        let decoded = try #require(WatchPayloadCodec.decode(WatchState.self, from: payload, key: WatchPayloadKey.state))
        #expect(decoded.snapshot.calorieGoal == 2200)
        #expect(decoded.weight == nil)
        #expect(decoded.sleep == nil)
        #expect(decoded.privateCloudComputeEnabled == nil)
    }

    @Test("The complication transfer carries the state the application context does")
    func transferRoundTrips() throws {
        let sent = state(snapshot(generatedAt: Date(timeIntervalSinceReferenceDate: 780_000_000)))
        let payload = try #require(WatchPayloadCodec.encode(sent, key: WatchPayloadKey.state))

        #expect(WatchPayloadCodec.decode(WatchState.self, from: payload, key: WatchPayloadKey.state) == sent)
        #expect(WatchPayloadCodec.decode(WatchLogRequest.self, from: payload, key: WatchPayloadKey.logRequest) == nil)
    }

    @Test("A pushed state replaces an older one but not a newer one")
    func pushedStateOrdering() {
        let earlier = state(snapshot(generatedAt: Date(timeIntervalSinceReferenceDate: 780_000_000)))
        let later = state(snapshot(goal: 2400, generatedAt: Date(timeIntervalSinceReferenceDate: 780_000_600)))

        #expect(later.supersedes(earlier))
        #expect(!earlier.supersedes(later))
        #expect(earlier.supersedes(earlier))
        #expect(earlier.supersedes(nil))
    }
}
