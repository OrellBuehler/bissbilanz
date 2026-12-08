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
            stored: state(snapshot(generatedAt: now.addingTimeInterval(-3600))),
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
            stored: state(snapshot(day: "2026-06-09", generatedAt: sentLastNight)),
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
            stored: state(snapshot(day: "2026-06-09", generatedAt: now.addingTimeInterval(-25 * 3600))),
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
        let timeline = WatchComplicationTimeline(
            stored: state(snapshot(day: "2026-06-09", generatedAt: sent)),
            now: now
        )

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
            #expect(entry.weight == nil)
            #expect(!entry.hasState)
            #expect(!entry.isStale)
        }
    }

    @Test("Where a clock change skips midnight, the new day starts at its first moment")
    func midnightInAClockChangeGap() throws {
        let gap = try #require(midnightGap(), "no time zone in the database skips midnight")
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = gap.zone
        let now = gap.newDay.addingTimeInterval(-2 * 3600)
        let today = WatchComplicationTimeline.day(of: now, calendar: calendar)
        let tomorrow = WatchComplicationTimeline.day(of: gap.newDay, calendar: calendar)

        let timeline = WatchComplicationTimeline(
            stored: state(snapshot(day: today, generatedAt: now.addingTimeInterval(-600))),
            now: now,
            calendar: calendar
        )

        #expect(today != tomorrow)
        #expect(timeline.entries.map(\.date) == [now, gap.newDay])
        let nextDay = try #require(timeline.entries.last)
        #expect(nextDay.snapshot.date == tomorrow)
        #expect(nextDay.snapshot.calories == 0)
        #expect(nextDay.snapshot.calorieGoal == 2200)
    }

    @Test("The day rolls over at the watch's own midnight, whatever its offset")
    func rollsOverInOtherTimeZones() throws {
        for identifier in ["Asia/Kathmandu", "Pacific/Kiritimati", "America/St_Johns"] {
            let zone = try #require(TimeZone(identifier: identifier))
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = zone
            let lateEvening = DateComponents(year: 2026, month: 6, day: 10, hour: 23, minute: 30)
            let now = try #require(calendar.date(from: lateEvening))
            let midnight = try #require(calendar.date(from: DateComponents(year: 2026, month: 6, day: 11)))

            let timeline = WatchComplicationTimeline(
                stored: state(snapshot(generatedAt: now.addingTimeInterval(-600))),
                now: now,
                calendar: calendar
            )

            #expect(timeline.entries.map(\.date) == [now, midnight], "\(identifier)")
            #expect(timeline.entries.map(\.snapshot.date) == ["2026-06-10", "2026-06-11"], "\(identifier)")
            #expect(timeline.entries.map(\.snapshot.calories) == [1430, 0], "\(identifier)")
        }
    }

    @Test("The face's day is the Gregorian one the phone writes, whatever the device calendar")
    func dayStringIsGregorian() throws {
        var buddhist = Calendar(identifier: .buddhist)
        buddhist.timeZone = try #require(TimeZone(identifier: "Asia/Bangkok"))
        let noon = try #require(buddhist.date(from: DateComponents(year: 2569, month: 6, day: 10, hour: 12)))

        #expect(WatchComplicationTimeline.day(of: noon, calendar: buddhist) == "2026-06-10")
    }
}

/// The first moment of a day whose midnight a clock change skips (01:00 after
/// 23:59:59), from zones that have done so in recent years.
private func midnightGap() -> (zone: TimeZone, newDay: Date)? {
    let start = Date(timeIntervalSinceReferenceDate: 780_000_000)
    for identifier in ["America/Santiago", "America/Havana", "Asia/Beirut", "America/Asuncion"] {
        guard let zone = TimeZone(identifier: identifier) else { continue }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        var after = start
        for _ in 0 ..< 12 {
            guard let change = zone.nextDaylightSavingTimeTransition(after: after) else { break }
            let parts = calendar.dateComponents([.hour, .minute], from: change)
            if zone.isDaylightSavingTime(for: change), parts.hour == 1, parts.minute == 0 {
                return (zone, change)
            }
            after = change
        }
    }
    return nil
}

// MARK: - Watch-side reloads

@Suite("Watch Complication Reload Tests")
struct WatchComplicationReloadTests {
    @Test("The first state, and any change on the face, reloads")
    func changesReload() throws {
        let now = try localDate(10, 10)
        let stored = state(snapshot(generatedAt: now.addingTimeInterval(-600)))

        #expect(WatchComplicationTimeline.needsReload(from: nil, to: stored, now: now))
        #expect(WatchComplicationTimeline.needsReload(
            from: stored, to: state(snapshot(goal: 2400, generatedAt: now)), now: now
        ))
        #expect(WatchComplicationTimeline.needsReload(
            from: stored, to: state(snapshot(calories: 1650, generatedAt: now)), now: now
        ))
    }

    @Test("A new weigh-in reloads, though the snapshot's figures are the same")
    func weightChangeReloads() throws {
        let now = try localDate(10, 10)
        var stored = state(snapshot(generatedAt: now.addingTimeInterval(-600)))
        stored.weight = WatchWeightInfo(latestKg: 77.2, latestDate: "2026-06-09", delta7dKg: -0.3)
        var weighed = state(snapshot(generatedAt: now))
        weighed.weight = WatchWeightInfo(latestKg: 76.9, latestDate: "2026-06-10", delta7dKg: -0.6)

        #expect(WatchComplicationTimeline.needsReload(from: stored, to: weighed, now: now))
    }

    @Test("The same figures again cost no reload while the timeline holds no dimming")
    func unchangedFiguresSkip() throws {
        let now = try localDate(10, 10)
        let stored = state(snapshot(generatedAt: now.addingTimeInterval(-600)))

        #expect(!WatchComplicationTimeline.needsReload(from: stored, to: stored, now: now))
        #expect(!WatchComplicationTimeline.needsReload(
            from: stored, to: state(snapshot(generatedAt: now)), now: now
        ))
    }

    @Test("A fresher state with the same figures reloads to lift a dimming due before midnight")
    func fresherStateLiftsAComingDimming() throws {
        let now = try localDate(10, 10)
        let sentYesterdayMorning = try localDate(9, 11)
        let sentLongAgo = try localDate(8, 9)
        let fresh = state(snapshot(generatedAt: now))

        #expect(WatchComplicationTimeline.needsReload(
            from: state(snapshot(generatedAt: sentYesterdayMorning)), to: fresh, now: now
        ))
        #expect(WatchComplicationTimeline.needsReload(
            from: state(snapshot(generatedAt: sentLongAgo)), to: fresh, now: now
        ))
    }
}

// MARK: - Complication transfer

@Suite("Watch Complication Transfer Tests")
struct WatchComplicationTransferTests {
    private func plan(
        _ signature: String,
        after lastSent: String?,
        enabled: Bool = true,
        reachable: Bool = false,
        remaining: Int = 50
    ) -> WatchComplicationTransfer {
        WatchComplicationTransfer.plan(
            signature: signature,
            lastSent: lastSent,
            isComplicationEnabled: enabled,
            isReachable: reachable,
            remainingTransfers: remaining
        )
    }

    @Test("A change on the face is sent as a complication transfer while the budget lasts")
    func changedFiguresSpendATransfer() {
        #expect(plan("new", after: "old", remaining: 12) == .complication)
        #expect(plan("new", after: nil, remaining: 1) == .complication)
    }

    @Test("Unchanged figures, or no complication on the active face, cost nothing")
    func unchangedOrInactiveSkips() {
        #expect(plan("same", after: "same") == .skip)
        #expect(plan("new", after: "old", enabled: false) == .skip)
    }

    @Test("With the day's budget spent nothing is sent or recorded")
    func spentBudgetSkips() {
        #expect(plan("new", after: "old", remaining: 0) == .skip)
    }

    @Test("A running watch app gets the context at once, so the change is only recorded")
    func reachableWatchRecords() {
        #expect(plan("new", after: "old", reachable: true) == .record)
        #expect(plan("new", after: "old", reachable: true, remaining: 0) == .record)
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

// MARK: - Ledger

private final class FakeComplicationChannel: WatchComplicationChannel {
    var isComplicationEnabled = true
    var isReachable = false
    var remainingComplicationUserInfoTransfers = 50
    private(set) var calls: [String] = []

    func cancelOutstandingStateTransfers() {
        calls.append("cancel")
    }

    func transferComplicationState(_: [String: Any]) {
        calls.append("transfer")
        remainingComplicationUserInfoTransfers -= 1
    }
}

/// Runs `body` against a ledger on a throwaway defaults suite.
private func withLedger(_ body: (WatchComplicationLedger, FakeComplicationChannel) throws -> Void) throws {
    let suite = "WatchComplicationLedgerTests.\(UUID().uuidString)"
    let defaults = try #require(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    try body(WatchComplicationLedger(defaults: defaults), FakeComplicationChannel())
}

@Suite("Watch Complication Ledger Tests")
struct WatchComplicationLedgerTests {
    private let sent = Date(timeIntervalSinceReferenceDate: 780_000_000)

    @Test("A change cancels what is still queued, transfers, and the same figures again cost nothing")
    func transfersOncePerChange() throws {
        try withLedger { ledger, channel in
            let first = state(snapshot(generatedAt: sent))
            #expect(ledger.send(first, payload: [:], over: channel) == .complication)
            #expect(channel.calls == ["cancel", "transfer"])

            let resent = state(snapshot(generatedAt: sent.addingTimeInterval(600)))
            #expect(ledger.send(resent, payload: [:], over: channel) == .skip)
            #expect(channel.calls == ["cancel", "transfer"])

            let changed = state(snapshot(goal: 2400, generatedAt: sent.addingTimeInterval(1200)))
            #expect(ledger.send(changed, payload: [:], over: channel) == .complication)
            #expect(channel.calls == ["cancel", "transfer", "cancel", "transfer"])
        }
    }

    @Test("A spent budget records nothing, so the change goes out once the budget is back")
    func spentBudgetSendsLater() throws {
        try withLedger { ledger, channel in
            let changed = state(snapshot(generatedAt: sent))
            channel.remainingComplicationUserInfoTransfers = 0
            #expect(ledger.send(changed, payload: [:], over: channel) == .skip)
            #expect(channel.calls.isEmpty)

            channel.remainingComplicationUserInfoTransfers = 50
            #expect(ledger.send(changed, payload: [:], over: channel) == .complication)
            #expect(channel.calls == ["cancel", "transfer"])
        }
    }

    @Test("A reachable watch app is recorded without a transfer")
    func reachableRecordsOnly() throws {
        try withLedger { ledger, channel in
            let changed = state(snapshot(generatedAt: sent))
            channel.isReachable = true
            #expect(ledger.send(changed, payload: [:], over: channel) == .record)
            channel.isReachable = false
            #expect(ledger.send(changed, payload: [:], over: channel) == .skip)
            #expect(channel.calls.isEmpty)
        }
    }

    @Test("Only the latest transfer failing lets the same figures through again")
    func forgetOnlyTheLatest() throws {
        try withLedger { ledger, channel in
            let older = state(snapshot(calories: 900, generatedAt: sent))
            let latest = state(snapshot(generatedAt: sent.addingTimeInterval(600)))
            ledger.send(older, payload: [:], over: channel)
            ledger.send(latest, payload: [:], over: channel)

            #expect(!ledger.forget(failed: older.complicationSignature))
            #expect(ledger.send(latest, payload: [:], over: channel) == .skip)

            #expect(ledger.forget(failed: latest.complicationSignature))
            #expect(ledger.send(latest, payload: [:], over: channel) == .complication)
        }
    }

    @Test("A change on the watch side lets the same figures through again")
    func forgetAll() throws {
        try withLedger { ledger, channel in
            let current = state(snapshot(generatedAt: sent))
            ledger.send(current, payload: [:], over: channel)

            #expect(ledger.forget())
            #expect(ledger.send(current, payload: [:], over: channel) == .complication)
        }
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

    @Test("A food log from the watch keeps the time it was logged; an older watch's carries none")
    func watchLogKeepsItsTime() throws {
        let logged = try #require(DateFormatting.isoDateTime(from: "2026-06-10T05:10:00Z"))
        let request = WatchLogRequest(
            foodId: "f1",
            mealType: "Breakfast",
            servings: 1.5,
            date: "2026-06-10",
            requestId: "r1",
            eatenAt: WatchLogRequest.timestamp(logged)
        )
        #expect(request.eatenAt == "2026-06-10T05:10:00Z")
        let payload = try #require(WatchPayloadCodec.encode(request, key: WatchPayloadKey.logRequest))
        let decoded = try #require(
            WatchPayloadCodec.decode(WatchLogRequest.self, from: payload, key: WatchPayloadKey.logRequest)
        )
        let create = decoded.entryCreate
        #expect(create.eatenAt == "2026-06-10T05:10:00Z")
        #expect(create.foodId == "f1")
        #expect(create.servings == 1.5)
        #expect(create.date == "2026-06-10")

        let legacy = #"{"foodId":"f1","mealType":"Breakfast","servings":1,"date":"2026-06-10","requestId":"r2"}"#
        let older = try #require(WatchPayloadCodec.decode(
            WatchLogRequest.self,
            from: [WatchPayloadKey.logRequest: Data(legacy.utf8)],
            key: WatchPayloadKey.logRequest
        ))
        #expect(older.entryCreate.eatenAt == nil)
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
