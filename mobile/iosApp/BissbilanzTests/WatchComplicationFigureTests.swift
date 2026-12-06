@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

/// A local time in June 2026, far from any clock change.
private func juneDate(_ day: Int, _ hour: Int) throws -> Date {
    let components = DateComponents(year: 2026, month: 6, day: day, hour: hour)
    return try #require(Calendar.current.date(from: components))
}

private func figureSnapshot(
    day: String = "2026-06-10",
    protein: Double = 118,
    proteinGoal: Double = 150,
    carbs: Double = 168,
    carbGoal: Double = 240,
    fat: Double = 54,
    fatGoal: Double = 70,
    fiber: Double = 24,
    fiberGoal: Double = 30,
    latestWeightKg: Double? = nil,
    latestWeightDate: String? = nil,
    generatedAt: Date = Date(timeIntervalSinceReferenceDate: 802_000_000)
) -> WidgetSnapshot {
    WidgetSnapshot(
        date: day,
        localeCode: "en",
        calories: 1640,
        protein: protein,
        carbs: carbs,
        fat: fat,
        fiber: fiber,
        calorieGoal: 2200,
        proteinGoal: proteinGoal,
        carbGoal: carbGoal,
        fatGoal: fatGoal,
        fiberGoal: fiberGoal,
        meals: [],
        latestWeightKg: latestWeightKg,
        latestWeightDate: latestWeightDate,
        favorites: [],
        generatedAt: generatedAt
    )
}

private func figureState(_ snapshot: WidgetSnapshot, weight: WatchWeightInfo? = nil) -> WatchState {
    WatchState(snapshot: snapshot, mealTypes: ["Breakfast", "Lunch", "Dinner", "Snacks"], recents: [], weight: weight)
}

// MARK: - Macros

@Suite("Watch Macro Figure Tests")
struct WatchMacroFigureTests {
    @Test("Protein reads its grams, its goal and how much of it is eaten")
    func proteinAgainstGoal() {
        let protein = WatchMacroFigure(.protein, snapshot: figureSnapshot(), hasState: true)

        #expect(protein.value == "118")
        #expect(protein.suffix == "/150 g")
        #expect(protein.amount == "118/150 g")
        #expect(protein.hasGoal)
        #expect(abs(protein.progress - 118.0 / 150.0) < 1e-9)
    }

    @Test("Each macro reads its own total and goal, in the app's order")
    func everyMacroReadsItsOwnFigures() throws {
        let entry = try WatchComplicationTimeline.entry(for: figureState(figureSnapshot()), at: juneDate(10, 12))
        let macros = WatchMacroFigure.all(of: entry)

        #expect(macros.map(\.macro) == [.protein, .carbs, .fat, .fiber])
        #expect(macros.map(\.value) == ["118", "168", "54", "24"])
        #expect(macros.map(\.goal) == [150, 240, 70, 30])
        #expect(macros.map(\.amount) == ["118/150 g", "168/240 g", "54/70 g", "24/30 g"])
    }

    @Test("Before the phone has sent anything every figure is a dash, not a zero")
    func noStateIsAPlaceholder() throws {
        let entry = try WatchComplicationTimeline.entry(for: nil, at: juneDate(10, 12))

        for figure in WatchMacroFigure.all(of: entry) {
            #expect(figure.eaten == nil)
            #expect(figure.value == WatchFigureFormat.placeholder)
            #expect(figure.suffix == nil)
            #expect(figure.amount == "–")
            #expect(!figure.hasGoal)
            #expect(figure.progress == 0)
        }
    }

    @Test("A goal of zero is no goal: the grams stand alone and the bar stays empty")
    func zeroGoalIsNoGoal() {
        let fiber = WatchMacroFigure(.fiber, snapshot: figureSnapshot(fiberGoal: 0), hasState: true)

        #expect(fiber.value == "24")
        #expect(fiber.suffix == "g")
        #expect(fiber.amount == "24 g")
        #expect(!fiber.hasGoal)
        #expect(fiber.progress == 0)
    }

    @Test("Past the goal the bar is full; with nothing eaten it is empty and the figure a real zero")
    func progressIsClamped() {
        let over = WatchMacroFigure(.protein, snapshot: figureSnapshot(protein: 182), hasState: true)
        let none = WatchMacroFigure(.protein, snapshot: figureSnapshot(protein: 0), hasState: true)

        #expect(over.progress == 1)
        #expect(over.amount == "182/150 g")
        #expect(none.progress == 0)
        #expect(none.amount == "0/150 g")
    }

    @Test("Grams and goals are rounded to whole numbers, as the phone prints them")
    func roundsLikeThePhone() {
        let protein = WatchMacroFigure(
            .protein,
            snapshot: figureSnapshot(protein: 117.6, proteinGoal: 149.5),
            hasState: true
        )

        #expect(protein.amount == "118/150 g")
    }

    @Test("At midnight the macros start the new day at zero against the same goals")
    func rollsOverAtMidnight() throws {
        let now = try juneDate(10, 22)
        let timeline = WatchComplicationTimeline(stored: figureState(figureSnapshot()), now: now)

        let today = try #require(timeline.entries.first)
        let nextDay = try #require(timeline.entries.last)
        #expect(WatchMacroFigure(.protein, of: today).amount == "118/150 g")
        #expect(WatchMacroFigure.all(of: nextDay).map(\.amount) == ["0/150 g", "0/240 g", "0/70 g", "0/30 g"])
    }
}

// MARK: - Weight

@Suite("Watch Weight Figure Tests")
struct WatchWeightFigureTests {
    private let weighedToday = WatchWeightInfo(latestKg: 76.9, latestDate: "2026-06-10", delta7dKg: -0.4)

    @Test("The latest weight with its 7-day change, in the watch's language")
    func latestWeightWithChange() {
        let weight = WatchWeightFigure(weighedToday, today: "2026-06-10")

        #expect(weight.hasWeight)
        #expect(weight.day == .today)
        #expect(weight.value(localeCode: "en") == "76.9")
        #expect(weight.value(localeCode: "de") == "76,9")
        #expect(weight.delta(localeCode: "en") == "−0.4 kg")
        #expect(weight.inline(localeCode: "en") == "76.9 kg · −0.4")
        #expect(weight.inline(localeCode: "de") == "76,9 kg · −0,4")
    }

    @Test("Without a 7-day change the inline line is the weight alone")
    func noChange() {
        let weight = WatchWeightFigure(
            WatchWeightInfo(latestKg: 80, latestDate: "2026-06-10", delta7dKg: nil),
            today: "2026-06-10"
        )

        #expect(weight.delta(localeCode: "en") == nil)
        #expect(weight.inline(localeCode: "en") == "80.0 kg")
    }

    @Test("The day of the weigh-in: yesterday, further back, or a day ahead of the watch's")
    func dayOfTheWeighIn() {
        func day(_ latestDate: String?) -> WatchWeightFigure.Day? {
            WatchWeightFigure(
                WatchWeightInfo(latestKg: 76.9, latestDate: latestDate, delta7dKg: nil),
                today: "2026-06-10"
            ).day
        }

        #expect(day("2026-06-09") == .yesterday)
        #expect(day("2026-06-03") == .earlier("2026-06-03"))
        #expect(day("2026-05-31") == .earlier("2026-05-31"))
        #expect(day("2026-06-11") == .today)
        #expect(day("June 9") == nil)
        #expect(day(nil) == nil)
    }

    @Test("Across midnight today's weigh-in becomes yesterday's, and the weight stays")
    func rollsOverAtMidnight() throws {
        let now = try juneDate(10, 22)
        let timeline = WatchComplicationTimeline(
            stored: figureState(figureSnapshot(), weight: weighedToday),
            now: now
        )

        let today = try WatchWeightFigure(#require(timeline.entries.first))
        let nextDay = try WatchWeightFigure(#require(timeline.entries.last))
        #expect(today.day == .today)
        #expect(nextDay.day == .yesterday)
        #expect(nextDay.kg == 76.9)
        #expect(nextDay.deltaKg == -0.4)
    }

    @Test("Without a weight the figure is a dash, never zero, and no day or change shows")
    func noWeightIsAPlaceholder() throws {
        let neverSent = try WatchComplicationTimeline.entry(for: nil, at: juneDate(10, 12))
        let missing = [
            WatchWeightFigure(nil, today: "2026-06-10"),
            WatchWeightFigure(.empty, today: "2026-06-10"),
            WatchWeightFigure(
                WatchWeightInfo(latestKg: nil, latestDate: "2026-06-10", delta7dKg: -0.4),
                today: "2026-06-10"
            ),
            WatchWeightFigure(neverSent),
        ]

        for weight in missing {
            #expect(!weight.hasWeight)
            #expect(weight.value(localeCode: "en") == "–")
            #expect(weight.inline(localeCode: "en") == "– kg")
            #expect(weight.delta(localeCode: "en") == nil)
            #expect(weight.day == nil)
        }
    }
}

// MARK: - Number format

@Suite("Watch Figure Format Tests")
struct WatchFigureFormatTests {
    @Test("Whole numbers are rounded and never grouped")
    func integers() {
        #expect(WatchFigureFormat.integer(1639.6) == "1640")
        #expect(WatchFigureFormat.integer(12345) == "12345")
        #expect(WatchFigureFormat.integer(.nan) == "0")
        #expect(WatchFigureFormat.integer(.infinity) == "0")
    }

    @Test("Weights have one decimal with the language's separator")
    func weights() {
        #expect(WatchFigureFormat.kg(76.94, localeCode: "en") == "76.9")
        #expect(WatchFigureFormat.kg(76.96, localeCode: "de") == "77,0")
        #expect(WatchFigureFormat.kg(100, localeCode: "de") == "100,0")
    }

    @Test("A change carries its sign, and one that rounds to nothing carries none")
    func signedChanges() {
        #expect(WatchFigureFormat.signedKg(-0.3, localeCode: "en") == "−0.3")
        #expect(WatchFigureFormat.signedKg(0.4, localeCode: "de") == "+0,4")
        #expect(WatchFigureFormat.signedKg(-1.25, localeCode: "en") == "−1.3")
        #expect(WatchFigureFormat.signedKg(-0.04, localeCode: "en") == "0.0")
        #expect(WatchFigureFormat.signedKg(0, localeCode: "en") == "0.0")
    }

    @Test("Whole days between two calendar days, across months and years")
    func daysBetween() {
        #expect(WatchFigureFormat.days(from: "2026-06-09", to: "2026-06-10") == 1)
        #expect(WatchFigureFormat.days(from: "2026-05-31", to: "2026-06-01") == 1)
        #expect(WatchFigureFormat.days(from: "2025-12-31", to: "2026-01-01") == 1)
        #expect(WatchFigureFormat.days(from: "2026-03-28", to: "2026-03-30") == 2)
        #expect(WatchFigureFormat.days(from: "2026-06-11", to: "2026-06-10") == -1)
        #expect(WatchFigureFormat.days(from: "2026-02-30", to: "2026-03-01") == nil)
        #expect(WatchFigureFormat.days(from: "yesterday", to: "2026-06-10") == nil)
    }

    @Test("An earlier weigh-in's day is the day and short month in the watch's language")
    func shortDays() throws {
        let german = try #require(WatchFigureFormat.shortDay("2026-12-03", locale: Locale(identifier: "de_CH")))
        let english = try #require(WatchFigureFormat.shortDay("2026-12-03", locale: Locale(identifier: "en_CH")))

        #expect(german.contains("3"))
        #expect(german.contains("Dez"))
        #expect(english.contains("3"))
        #expect(english.contains("Dec"))
        #expect(!english.contains("2026"))
        #expect(WatchFigureFormat.shortDay("2026-13-01", locale: Locale(identifier: "en_CH")) == nil)
    }
}

// MARK: - Deep links

@Suite("Watch Deep Link Tests")
struct WatchDeepLinkTests {
    @Test("Every complication link routes back to itself")
    func roundTrips() throws {
        for link in WatchDeepLink.allCases {
            let url = try #require(link.url)
            #expect(WatchDeepLink(url: url) == link)
        }
    }

    @Test("The calorie complication's link and the older hosts route as before")
    func existingHosts() throws {
        let routes: [(String, WatchDeepLink)] = [
            ("bissbilanz://log", .log),
            ("bissbilanz://weight", .weight),
            ("bissbilanz://sleep", .sleep),
            ("bissbilanz://insights", .insights),
            ("bissbilanz://quick-log", .quickLog),
        ]
        for (string, link) in routes {
            let url = try #require(URL(string: string))
            #expect(WatchDeepLink(url: url) == link, "\(string)")
        }
    }

    @Test("Anything else opens Insights")
    func unknownOpensInsights() throws {
        for string in ["bissbilanz://today", "bissbilanz:", "https://log", "other://weight"] {
            let url = try #require(URL(string: string))
            #expect(WatchDeepLink(url: url) == .insights, "\(string)")
        }
    }
}

// MARK: - What the face compares

@Suite("Watch Complication Signature Tests")
struct WatchComplicationSignatureTests {
    @Test("Fiber and every macro goal are on the face, so each changes the signature")
    func macrosAndGoalsChangeTheSignature() {
        let base = figureSnapshot().complicationSignature
        let changed = [
            figureSnapshot(fiber: 25),
            figureSnapshot(proteinGoal: 160),
            figureSnapshot(carbGoal: 250),
            figureSnapshot(fatGoal: 75),
            figureSnapshot(fiberGoal: 35),
        ]
        for snapshot in changed {
            #expect(snapshot.complicationSignature != base)
        }
    }

    @Test("A weigh-in, its day or its 7-day change changes the state's signature, not the snapshot's")
    func weightChangesTheStateSignature() {
        let snapshot = figureSnapshot()
        let weighed = figureState(
            snapshot,
            weight: WatchWeightInfo(latestKg: 76.9, latestDate: "2026-06-10", delta7dKg: -0.4)
        )
        let others = [
            figureState(snapshot),
            figureState(snapshot, weight: WatchWeightInfo(latestKg: 76.5, latestDate: "2026-06-10", delta7dKg: -0.4)),
            figureState(snapshot, weight: WatchWeightInfo(latestKg: 76.9, latestDate: "2026-06-09", delta7dKg: -0.4)),
            figureState(snapshot, weight: WatchWeightInfo(latestKg: 76.9, latestDate: "2026-06-10", delta7dKg: nil)),
        ]

        for other in others {
            #expect(other.complicationSignature != weighed.complicationSignature)
            #expect(other.snapshot.complicationSignature == weighed.snapshot.complicationSignature)
        }
    }

    @Test("A weight that prints the same leaves the signature alone")
    func sameRoundedWeight() {
        let snapshot = figureSnapshot()
        let first = figureState(
            snapshot,
            weight: WatchWeightInfo(latestKg: 76.94, latestDate: "2026-06-10", delta7dKg: -0.41)
        )
        let second = figureState(
            snapshot,
            weight: WatchWeightInfo(latestKg: 76.91, latestDate: "2026-06-10", delta7dKg: -0.39)
        )

        #expect(first.complicationSignature == second.complicationSignature)
    }

    @Test("A figure on a .5 tie changes the signature exactly when the face's rounding moves")
    func tiesRoundLikeTheFace() {
        // The face rounds ties away from zero (96.5 g prints "97", a 0.25 kg
        // change "+0.3"). A signature printed with ties-to-even kept "96" and
        // "0.2", so the face never reloaded for the new figure.
        let below = figureSnapshot(protein: 96.4)
        let tie = figureSnapshot(protein: 96.5)
        #expect(WatchMacroFigure(.protein, snapshot: below, hasState: true).value == "96")
        #expect(WatchMacroFigure(.protein, snapshot: tie, hasState: true).value == "97")
        #expect(below.complicationSignature != tie.complicationSignature)
        #expect(tie.complicationSignature == figureSnapshot(protein: 96.9).complicationSignature)

        let snapshot = figureSnapshot()
        let smallChange = WatchWeightInfo(latestKg: 76.9, latestDate: "2026-06-10", delta7dKg: 0.24)
        let tieChange = WatchWeightInfo(latestKg: 76.9, latestDate: "2026-06-10", delta7dKg: 0.25)
        #expect(WatchWeightFigure(smallChange, today: "2026-06-10").delta(localeCode: "en") == "+0.2 kg")
        #expect(WatchWeightFigure(tieChange, today: "2026-06-10").delta(localeCode: "en") == "+0.3 kg")
        #expect(
            figureState(snapshot, weight: smallChange).complicationSignature
                != figureState(snapshot, weight: tieChange).complicationSignature
        )
    }

    @Test("Without the weight glance, the snapshot's latest weight stands in, without a change")
    func snapshotWeightStandsIn() {
        let withSnapshotWeight = figureSnapshot(latestWeightKg: 77.4, latestWeightDate: "2026-06-08")

        #expect(figureState(withSnapshotWeight).complicationWeight == WatchWeightInfo(
            latestKg: 77.4, latestDate: "2026-06-08", delta7dKg: nil
        ))
        #expect(figureState(withSnapshotWeight, weight: .empty).complicationWeight?.latestKg == 77.4)
        #expect(figureState(figureSnapshot()).complicationWeight == nil)
        #expect(figureState(figureSnapshot(), weight: .empty).complicationWeight == nil)
    }
}

// MARK: - Compatibility of the phone's payload

@Suite("Watch Complication Payload Compatibility Tests")
struct WatchComplicationPayloadCompatibilityTests {
    private func decode(_ json: String) throws -> WatchState {
        let data = try #require(json.data(using: .utf8))
        return try #require(WatchPayloadCodec.decode(
            WatchState.self,
            from: [WatchPayloadKey.state: data],
            key: WatchPayloadKey.state
        ))
    }

    /// The phone and the watch app update separately. A phone build from
    /// before the weight glance sends only the snapshot's weight; the new
    /// complications draw from what is there and show a dash for what is not.
    @Test("A payload from an older phone build still draws every new complication")
    func olderPhonePayload() throws {
        let state = try decode("""
        {"snapshot":{"date":"2026-06-10","localeCode":"de","calories":1200,"protein":80,
        "carbs":120,"fat":40,"fiber":20,"calorieGoal":2200,"proteinGoal":150,
        "carbGoal":220,"fatGoal":70,"fiberGoal":30,"meals":[],
        "latestWeightKg":77.4,"latestWeightDate":"2026-06-09",
        "favorites":[],"generatedAt":802000000},
        "mealTypes":["Breakfast","Lunch","Dinner","Snacks"],"recents":[]}
        """)
        let entry = try WatchComplicationTimeline.entry(for: state, at: juneDate(10, 12))

        #expect(WatchMacroFigure(.protein, of: entry).amount == "80/150 g")
        #expect(WatchMacroFigure.all(of: entry).map(\.value) == ["80", "120", "40", "20"])
        let weight = WatchWeightFigure(entry)
        #expect(weight.inline(localeCode: "de") == "77,4 kg")
        #expect(weight.day == .yesterday)
    }

    @Test("An older phone payload without any weight shows the weight placeholder")
    func olderPhonePayloadWithoutWeight() throws {
        let state = try decode("""
        {"snapshot":{"date":"2026-06-10","localeCode":"en","calories":0,"protein":0,
        "carbs":0,"fat":0,"fiber":0,"calorieGoal":2000,"proteinGoal":150,
        "carbGoal":250,"fatGoal":65,"fiberGoal":30,"meals":[],
        "latestWeightKg":null,"latestWeightDate":null,
        "favorites":[],"generatedAt":802000000},
        "mealTypes":["Breakfast","Lunch","Dinner","Snacks"],"recents":[],
        "weight":{"latestKg":null,"latestDate":null,"delta7dKg":null}}
        """)
        let entry = try WatchComplicationTimeline.entry(for: state, at: juneDate(10, 12))

        #expect(entry.hasState)
        #expect(WatchWeightFigure(entry).value(localeCode: "en") == "–")
        #expect(WatchMacroFigure(.protein, of: entry).amount == "0/150 g")
    }

    /// The reverse direction: an older watch app reads a newer phone's state.
    /// It decodes with `JSONDecoder`, which skips keys the model lacks, so a
    /// later phone build may add fields to `WatchState` (optional ones, see
    /// `WatchStatePayloadTests`) without blanking a watch that has not
    /// updated yet.
    @Test("A payload with fields this build does not know still decodes, figures intact")
    func newerPhonePayload() throws {
        let state = try decode("""
        {"snapshot":{"date":"2026-06-10","localeCode":"en","calories":1640,"protein":118,
        "carbs":168,"fat":54,"fiber":24,"calorieGoal":2200,"proteinGoal":150,
        "carbGoal":240,"fatGoal":70,"fiberGoal":30,"meals":[],
        "latestWeightKg":76.9,"latestWeightDate":"2026-06-10",
        "favorites":[],"generatedAt":802000000,"sugar":40,"sugarGoal":50},
        "mealTypes":["Breakfast","Lunch","Dinner","Snacks"],"recents":[],
        "weight":{"latestKg":76.9,"latestDate":"2026-06-10","delta7dKg":-0.4,"trendKg":77.1,"unit":"kg"},
        "water":{"ml":1500},"privateCloudComputeEnabled":true}
        """)
        let entry = try WatchComplicationTimeline.entry(for: state, at: juneDate(10, 12))

        #expect(WatchMacroFigure(.fiber, of: entry).amount == "24/30 g")
        #expect(WatchWeightFigure(entry).inline(localeCode: "en") == "76.9 kg · −0.4")
    }

    @Test("What the phone sends reaches the watch with every complication figure and the same signature")
    func roundTrip() throws {
        let sent = figureState(
            figureSnapshot(latestWeightKg: 76.9, latestWeightDate: "2026-06-10"),
            weight: WatchWeightInfo(latestKg: 76.9, latestDate: "2026-06-10", delta7dKg: -0.4)
        )
        let payload = try #require(WatchPayloadCodec.encode(sent, key: WatchPayloadKey.state))
        let received = try #require(WatchPayloadCodec.decode(WatchState.self, from: payload, key: WatchPayloadKey.state))

        #expect(received == sent)
        #expect(received.complicationSignature == sent.complicationSignature)
    }
}

// MARK: - The phone's payload builder

@MainActor
@Suite("Watch Payload Builder Tests")
struct WatchPayloadBuilderTests {
    private func seed(_ harness: RepositoryHarness) throws {
        let today = DateFormatting.today
        harness.context.insert(LocalGoals(goals: Goals(
            calorieGoal: 2000,
            proteinGoal: 150,
            carbGoal: 250,
            fatGoal: 65,
            fiberGoal: 30,
            sodiumGoal: nil,
            sugarGoal: nil
        )))
        for (id, servings, protein, carbs, fat, fiber) in [
            ("e1", 1.0, 40.0, 50.0, 10.0, 5.0),
            ("e2", 2.0, 10.0, 20.0, 5.0, 2.0),
        ] {
            let entry = try JSONPatch.decode(Entry.self, from: [
                "id": id,
                "mealType": "Lunch",
                "servings": servings,
                "foodName": "Seed \(id)",
                "calories": 300,
                "protein": protein,
                "carbs": carbs,
                "fat": fat,
                "fiber": fiber,
                "date": today,
            ])
            harness.context.insert(LocalEntry(entry: entry, date: today))
        }
        try insertWeight(harness, id: "w-old", kg: 80, daysAgo: 30)
        try insertWeight(harness, id: "w-week", kg: 77.5, daysAgo: 7)
        try harness.context.save()
    }

    private func insertWeight(_ harness: RepositoryHarness, id: String, kg: Double, daysAgo: Int) throws {
        let day = DateFormatting.isoDay(daysBefore: daysAgo)
        let entry = try JSONPatch.decode(WeightEntry.self, from: [
            "id": id,
            "userId": "u1",
            "weightKg": kg,
            "entryDate": day,
        ])
        harness.context.insert(LocalWeightEntry(entry: entry))
    }

    @Test("The watch state carries today's macros, their goals and the weight glance the complications draw")
    func buildsWhatTheComplicationsDraw() throws {
        let harness = try RepositoryHarness(mode: .local)
        try seed(harness)
        try insertWeight(harness, id: "w-today", kg: 76.9, daysAgo: 0)
        try harness.context.save()

        let state = WidgetSnapshotWriter.buildWatchState(context: harness.context, localeCode: "de")

        #expect(state.snapshot.date == DateFormatting.today)
        #expect(state.snapshot.localeCode == "de")
        #expect(state.snapshot.protein == 60)
        #expect(state.snapshot.carbs == 90)
        #expect(state.snapshot.fat == 20)
        #expect(state.snapshot.fiber == 9)
        #expect(state.snapshot.proteinGoal == 150)
        #expect(state.snapshot.fiberGoal == 30)
        let weight = try #require(state.weight)
        #expect(weight.latestKg == 76.9)
        #expect(weight.latestDate == DateFormatting.today)
        let delta = try #require(weight.delta7dKg)
        #expect(abs(delta - -0.6) < 1e-9)

        let payload = try #require(WatchPayloadCodec.encode(state, key: WatchPayloadKey.state))
        let received = try #require(WatchPayloadCodec.decode(WatchState.self, from: payload, key: WatchPayloadKey.state))
        let entry = WatchComplicationTimeline.entry(for: received, at: AppClock.now)
        #expect(WatchMacroFigure(.protein, of: entry).amount == "60/150 g")
        #expect(WatchMacroFigure.all(of: entry).map(\.value) == ["60", "90", "20", "9"])
        let figure = WatchWeightFigure(entry)
        #expect(figure.day == .today)
        #expect(figure.inline(localeCode: "de") == "76,9 kg · −0,6")
    }

    @Test("A weigh-in on the phone changes what it compares before a complication transfer")
    func weighInChangesTheSignature() throws {
        let harness = try RepositoryHarness(mode: .local)
        try seed(harness)
        let before = WidgetSnapshotWriter.buildWatchState(context: harness.context, localeCode: "en")

        try insertWeight(harness, id: "w-today", kg: 76.9, daysAgo: 0)
        try harness.context.save()
        let after = WidgetSnapshotWriter.buildWatchState(context: harness.context, localeCode: "en")

        #expect(before.weight?.latestKg == 77.5)
        #expect(after.weight?.latestKg == 76.9)
        #expect(after.complicationSignature != before.complicationSignature)
        #expect(WatchComplicationTimeline.needsReload(from: before, to: after, now: AppClock.now))
    }
}
