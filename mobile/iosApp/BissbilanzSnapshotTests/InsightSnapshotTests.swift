@testable import Bissbilanz
import shared
import SwiftUI
import Testing
import UIKit

extension SnapshotTests {
    @MainActor
    @Suite
    struct ReferenceInsights {
        @Test func swiss() async throws {
            try await snapshotCards(set: "ch", custom: nil)
        }

        @Test func swissGerman() async throws {
            try await snapshotCards(set: "ch", custom: nil, locale: .de)
        }

        @Test func custom() async throws {
            try await snapshotCards(
                set: "custom",
                custom: ["omega3": 2, "sodium": 1500, "vitaminC": 120],
                sex: "female"
            )
        }

        private func snapshotCards(
            set: String,
            custom: [String: Double]?,
            sex: String? = nil,
            locale: AppLocale = .en,
            fileID: StaticString = #fileID,
            filePath: StaticString = #filePath,
            testName: String = #function,
            line: UInt = #line,
            column: UInt = #column
        ) async throws {
            try SnapshotEnvironment.require()
            defer { L10n.currentLocale = .en }
            let app = try SnapshotApp(locale: locale)
            let bundle = try #require(LocalInsights.compute(
                context: app.container.mainContext,
                startDate: "2026-05-12",
                endDate: "2026-06-10",
                biologicalSex: sex,
                nutrientReferenceSet: set,
                customNutrientReferences: custom
            ))
            let references = NutrientReferenceBasis(set: set, custom: custom, sex: sex)
            let cards = VStack(alignment: .leading, spacing: 22) {
                OmegaRatioCard(result: bundle.omega, references: references)
                SodiumWeightCard(result: bundle.sodiumWeight, rangeDays: 30)
                NutrientAdequacyCard(
                    items: bundle.nutrientAdequacy,
                    days: Int(bundle.nutrientAdequacyDays),
                    references: references,
                    biologicalSex: bundle.biologicalSex
                )
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.vertical, 20)
            .frame(width: SnapshotRenderer.width, alignment: .leading)
            .background(Ledger.ground)
            let image = try await SnapshotRenderer.block(app.host(cards), style: .light)
            assertImageSnapshot(
                image,
                named: UIUserInterfaceStyle.light.snapshotName,
                fileID: fileID,
                filePath: filePath,
                testName: testName,
                line: line,
                column: column
            )
        }
    }
}

extension SnapshotTests {
    /// The maintenance range, protein per day and caffeine by dose, from fixed
    /// results: with every value, and in German without a weight or a bedtime.
    @MainActor
    @Suite
    struct EvidenceInsights {
        @Test func complete() async throws {
            try await snapshotCards(complete: true)
        }

        @Test func sparseGerman() async throws {
            try await snapshotCards(complete: false, locale: .de)
        }

        private static func tdee(complete: Bool) -> TDEEResult {
            TDEEResult(
                estimatedTDEE: KotlinDouble(double: 2340),
                trend: "loss",
                avgIntake: 2050,
                weeklyRate: -0.26,
                confidence: .high,
                sampleSize: 27,
                calorieDays: 28,
                spanDays: 28,
                roughEstimate: false,
                rangeLow: complete ? KotlinDouble(double: 2150) : nil,
                rangeHigh: complete ? KotlinDouble(double: 2550) : nil
            )
        }

        private static func protein(complete: Bool) -> ProteinPerDayResult {
            ProteinPerDayResult(
                avgPerDay: 128.4,
                perKg: complete ? KotlinDouble(double: 1.68) : nil,
                lowestMeal: LowestProteinMeal(mealType: "Breakfast", avgProtein: 9.4),
                confidence: .high,
                sampleSize: 28
            )
        }

        private static func caffeine(complete: Bool) -> CaffeineSleepResult {
            let bedtime: Int32 = complete ? 1425 : 1380
            return CaffeineSleepResult(
                estimatedCutoffHour: complete ? KotlinInt(int: 15) : nil,
                bedtimeMinutes: bedtime,
                bedtimeAssumed: !complete,
                doseCutoffs: [
                    DoseCutoff(maxMg: KotlinInt(int: 100), cutoffMinutes: bedtime - 240),
                    DoseCutoff(maxMg: KotlinInt(int: 200), cutoffMinutes: bedtime - 540),
                    DoseCutoff(maxMg: nil, cutoffMinutes: bedtime - 720),
                ],
                usualDoseMg: KotlinInt(int: 80),
                usualCutoffMinutes: KotlinInt(int: bedtime - 240),
                pValue: nil,
                comparisons: 0,
                hourlyImpact: [
                    HourlyImpact(hour: 9, avgQuality: 7.8, avgDuration: 462, count: 14),
                    HourlyImpact(hour: 14, avgQuality: 7.1, avgDuration: 447, count: 9),
                    HourlyImpact(hour: 17, avgQuality: 5.4, avgDuration: 421, count: 8),
                ],
                confidence: .high,
                sampleSize: 31
            )
        }

        private func snapshotCards(
            complete: Bool,
            locale: AppLocale = .en,
            fileID: StaticString = #fileID,
            filePath: StaticString = #filePath,
            testName: String = #function,
            line: UInt = #line,
            column: UInt = #column
        ) async throws {
            try SnapshotEnvironment.require()
            defer { L10n.currentLocale = .en }
            let app = try SnapshotApp(locale: locale)
            let cards = VStack(alignment: .leading, spacing: 22) {
                AdaptiveTDEECard(result: Self.tdee(complete: complete), rangeDays: 30)
                ProteinPerDayCard(result: Self.protein(complete: complete))
                CaffeineSleepCard(result: Self.caffeine(complete: complete), rangeDays: 30)
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.vertical, 20)
            .frame(width: SnapshotRenderer.width, alignment: .leading)
            .background(Ledger.ground)
            let image = try await SnapshotRenderer.block(app.host(cards), style: .light)
            assertImageSnapshot(
                image,
                named: UIUserInterfaceStyle.light.snapshotName,
                fileID: fileID,
                filePath: filePath,
                testName: testName,
                line: line,
                column: column
            )
        }
    }
}
