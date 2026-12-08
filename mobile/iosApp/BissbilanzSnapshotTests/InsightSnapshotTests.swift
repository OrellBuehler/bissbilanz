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
            try await snapshotCards(set: "custom", custom: ["omega3": 2, "sodium": 1500, "vitaminC": 120])
        }

        private func snapshotCards(
            set: String,
            custom: [String: Double]?,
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
                biologicalSex: nil,
                nutrientReferenceSet: set,
                customNutrientReferences: custom
            ))
            let references = NutrientReferenceBasis(set: set, custom: custom, sex: nil)
            let cards = VStack(alignment: .leading, spacing: 22) {
                OmegaRatioCard(result: bundle.omega, references: references)
                SodiumWeightCard(result: bundle.sodiumWeight, rangeDays: 30)
                NutrientAdequacyCard(
                    items: bundle.nutrientAdequacy,
                    days: Int(bundle.nutrientAdequacyDays),
                    references: references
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
