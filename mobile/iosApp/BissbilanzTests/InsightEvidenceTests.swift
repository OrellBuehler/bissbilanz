@testable import Bissbilanz
import Foundation
import shared
import Testing

@Suite("Maintenance range and caffeine by dose")
@MainActor
struct InsightEvidenceTests {
    // MARK: - Maintenance range

    private static func maintenance(weighInDays: [Int]) throws -> Bissbilanz.MaintenanceResponse {
        let harness = try RepositoryHarness(mode: .local)
        for day in weighInDays {
            let date = String(format: "2026-02-%02d", day)
            let entry = try JSONPatch.decode(Bissbilanz.WeightEntry.self, from: [
                "id": "w-\(date)", "userId": "u1", "weightKg": 80, "entryDate": date,
            ])
            harness.context.insert(LocalWeightEntry(entry: entry))
        }
        let meal = try JSONPatch.merged(
            Bissbilanz.Entry.self,
            base: harness.entry(id: "e1", date: "2026-02-01"),
            patch: ["calories": 2400]
        )
        harness.context.insert(LocalEntry(entry: meal, date: "2026-02-01"))
        try harness.context.save()
        return try #require(LocalMaintenance.compute(
            context: harness.context,
            startDate: "2026-02-01",
            endDate: "2026-02-28",
            days: 28,
            bodyFatRatio: 0.7
        ))
    }

    @Test("A steady weight gives the narrowest range")
    func maintenanceRange() throws {
        let result = try Self.maintenance(weighInDays: [1, 8, 15, 22, 28])
        #expect(result.maintenanceCalories == 2400)
        #expect(result.rangeLow == 2250)
        #expect(result.rangeHigh == 2550)
    }

    @Test("Two weigh-ins give no range")
    func maintenanceWithoutRange() throws {
        let result = try Self.maintenance(weighInDays: [1, 28])
        #expect(result.maintenanceCalories == 2400)
        #expect(result.rangeLow == nil)
        #expect(result.rangeHigh == nil)
    }

    // MARK: - Bedtime

    private static func caffeineSleep(bedtime: String?) throws -> CaffeineSleepResult {
        let harness = try RepositoryHarness(mode: .local)
        var night: [String: Any] = [
            "id": "s1", "userId": "u1", "entryDate": "2026-06-01", "durationMinutes": 450, "quality": 7.5,
        ]
        if let bedtime { night["bedtime"] = bedtime }
        try harness.context.insert(LocalSleepEntry(entry: JSONPatch.decode(Bissbilanz.SleepEntry.self, from: night)))
        try harness.context.insert(LocalEntry(entry: harness.entry(id: "e1", date: "2026-06-01"), date: "2026-06-01"))
        try harness.context.save()
        let bundle = try #require(LocalInsights.compute(
            context: harness.context,
            startDate: "2026-05-03",
            endDate: "2026-06-01",
            biologicalSex: nil,
            timeZoneId: "Europe/Zurich"
        ))
        return bundle.caffeineSleep
    }

    @Test("A logged bedtime reaches the caffeine times in local time", arguments: [
        "2026-05-31T21:30:00Z", "2026-05-31T21:30:00.000Z",
    ])
    func loggedBedtime(_ bedtime: String) throws {
        let result = try Self.caffeineSleep(bedtime: bedtime)
        #expect(!result.bedtimeAssumed)
        #expect(result.bedtimeMinutes == 1410)
        #expect(result.doseCutoffs.map(\.cutoffMinutes) == [1170, 870, 690])
    }

    @Test("Without a bedtime 23:00 is assumed")
    func assumedBedtime() throws {
        let result = try Self.caffeineSleep(bedtime: nil)
        #expect(result.bedtimeAssumed)
        #expect(result.bedtimeMinutes == 1380)
    }

    // MARK: - Caffeine card

    private static func caffeine(
        cutoffHour: Int32? = nil,
        assumed: Bool = false,
        usualDoseMg: Int32? = nil,
        usualCutoffMinutes: Int32? = nil
    ) -> CaffeineSleepResult {
        CaffeineSleepResult(
            estimatedCutoffHour: cutoffHour.map { KotlinInt(int: $0) },
            bedtimeMinutes: 1425,
            bedtimeAssumed: assumed,
            doseCutoffs: [],
            usualDoseMg: usualDoseMg.map { KotlinInt(int: $0) },
            usualCutoffMinutes: usualCutoffMinutes.map { KotlinInt(int: $0) },
            pValue: nil,
            comparisons: 0,
            hourlyImpact: [],
            confidence: .medium,
            sampleSize: 20
        )
    }

    @Test("The figure is the personal cut-off, else the time for the usual dose, else none")
    func caffeineFigure() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .en
        defer { L10n.currentLocale = savedLocale }

        let personal = CaffeineSleepText.figure(
            for: Self.caffeine(cutoffHour: 15, usualDoseMg: 80, usualCutoffMinutes: 1185)
        )
        #expect(personal?.time == "15:00")
        #expect(personal?.caption == "caffeine cutoff")

        let usual = CaffeineSleepText.figure(for: Self.caffeine(usualDoseMg: 80, usualCutoffMinutes: 1185))
        #expect(usual?.time == "19:45")
        #expect(usual?.caption == "for your usual 80 mg")

        let none = CaffeineSleepText.figure(for: Self.caffeine())
        #expect(none?.time == nil)
    }

    @Test("The bedtime line says whether the bedtime is logged or assumed")
    func caffeineBedtimeLine() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .en
        defer { L10n.currentLocale = savedLocale }
        let logged = Self.caffeine()
        let assumed = Self.caffeine(assumed: true)

        #expect(
            CaffeineSleepText.bedtime(of: logged) == "For a bedtime of 23:45, your median of the last 14 nights"
        )
        #expect(CaffeineSleepText.bedtime(of: assumed) == "We assume 23:45, because no bedtime is logged")

        L10n.currentLocale = .de
        #expect(
            CaffeineSleepText.bedtime(of: logged)
                == "Für eine Schlafenszeit um 23:45, den Median deiner letzten 14 Nächte"
        )
    }
}
