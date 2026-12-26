import SwiftUI

/// The maintenance-calorie calculator: pick a period and how the weight change
/// splits into fat and muscle, then read the result as a figure and a ledger.
struct MaintenanceView: View {
    @Environment(\.modelContext) private var modelContext

    @State private var selectedWeeks = 4
    @State private var bodyFatRatio = 0.5
    @State private var result: MaintenanceResponse?
    @State private var isCalculating = false
    @State private var error: String?

    private static let weekOptions = [2, 4, 8, 12]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetric.groupGap) {
                LedgerFormSection(L10n.period) {
                    LedgerSegmentedRange(
                        selection: $selectedWeeks,
                        options: Self.weekOptions,
                        label: { L10n.ledgerWeeksShort($0) },
                        accessibilityLabel: L10n.period
                    )
                    .padding(.top, 14)
                }
                MaintenanceComposition(bodyFatRatio: $bodyFatRatio)
                Button(L10n.calculate) {
                    calculate()
                }
                .buttonStyle(.ledgerPrimaryWide)
                .controlSize(.large)
                .disabled(isCalculating)

                if let error {
                    LedgerNotice(error, systemImage: "exclamationmark.triangle", tone: .warning)
                }

                if let result {
                    MaintenanceResult(result: result)
                    MaintenanceCoverage(result: result)
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 20)
            .padding(.bottom, 32)
        }
        .ledgerScreenBackground()
        .navigationTitle(L10n.maintenance)
        .navigationBarTitleDisplayMode(.inline)
        .task {
            // Store screenshot runs show a result without a tap.
            if SettingsScreenshotRoute.requested == .maintenance, result == nil {
                calculate()
            }
        }
    }

    private func calculate() {
        isCalculating = true
        error = nil

        let endDate = Date()
        let days = selectedWeeks * 7
        let startDate = endDate.adding(days: -days)

        let response = LocalMaintenance.compute(
            context: modelContext,
            startDate: startDate.isoDateString,
            endDate: endDate.isoDateString,
            days: days,
            bodyFatRatio: bodyFatRatio
        )
        if response == nil {
            error = L10n.maintenanceInsufficientData
        }
        result = response
        isCalculating = false
    }
}

/// How the weight change splits into fat and muscle: the slider's thin track
/// carries the fat colour up to the marker and the protein colour after it.
private struct MaintenanceComposition: View {
    @Binding var bodyFatRatio: Double

    private var fatPercent: String {
        MacroFormat.percent(bodyFatRatio * 100)
    }

    private var musclePercent: String {
        MacroFormat.percent((1 - bodyFatRatio) * 100)
    }

    var body: some View {
        LedgerFormSection(L10n.bodyComposition) {
            VStack(spacing: 4) {
                LedgerSlider(
                    value: $bodyFatRatio,
                    range: 0 ... 1,
                    step: 0.05,
                    tint: Ledger.fat,
                    trackTint: Ledger.protein,
                    accessibilityLabel: L10n.bodyComposition,
                    accessibilityValue: "\(fatPercent) \(L10n.fatLabel), \(musclePercent) \(L10n.muscleLabel)"
                )
                HStack(alignment: .firstTextBaseline) {
                    MaintenanceShare(value: fatPercent, label: L10n.fatLabel)
                    Spacer(minLength: 12)
                    MaintenanceShare(value: musclePercent, label: L10n.muscleLabel)
                }
                .accessibilityHidden(true)
            }
            .padding(.top, 8)
        }
    }
}

private struct MaintenanceShare: View {
    let value: String
    let label: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(value)
                .ledgerType(.metaLarge)
                .foregroundStyle(Ledger.ink)
            Text(label)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        }
    }
}

/// The maintenance figure with its likely range and what it is made of.
private struct MaintenanceResult: View {
    let result: MaintenanceResponse

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.maintenanceCalories)
            VStack(alignment: .leading, spacing: 10) {
                LedgerHeroNumber(
                    value: MacroFormat.kcal(result.maintenanceCalories),
                    unit: L10n.kcalPerDay,
                    type: .display
                )
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(L10n.maintenanceCalories)
                .accessibilityValue("\(MacroFormat.kcal(result.maintenanceCalories)) \(L10n.kcalPerDay)")
                LikelyRangeLine(low: result.rangeLow, high: result.rangeHigh)
            }
            .padding(.vertical, 18)
            .ledgerDivider()
            LedgerRow(label: L10n.avgDailyIntake, value: "\(MacroFormat.kcal(result.avgDailyCalories)) kcal")
            LedgerRow(label: L10n.dailyDeficitSurplus, value: "\(MacroFormat.kcal(result.dailyDeficitSurplus)) kcal")
            LedgerRow(label: L10n.weightChange, value: MacroFormat.kg(result.weightChange))
            if let fatChange = result.fatChange {
                LedgerRow(label: L10n.fatChange, value: MacroFormat.kg(fatChange))
            }
            if let muscleChange = result.muscleChange {
                LedgerRow(label: L10n.muscleChange, value: MacroFormat.kg(muscleChange))
            }
        }
        .ledgerHidingLastDivider()
    }
}

/// How much data the figure rests on, with a warning when it is thin.
private struct MaintenanceCoverage: View {
    let result: MaintenanceResponse

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.dataCoverage) {
                LedgerSectionTotal(MacroFormat.percent(result.coveragePercent))
            }
            LedgerRow(label: L10n.totalDays, value: "\(result.totalDays)")
            LedgerRow(label: L10n.weightEntries, value: "\(result.weightEntryCount)")
            LedgerRow(label: L10n.foodEntryDays, value: "\(result.foodEntryDays)")
            LedgerRow(label: L10n.coverage, value: MacroFormat.percent(result.coveragePercent))
            LedgerRow(label: L10n.startWeight, value: MacroFormat.kg(result.startWeight))
            LedgerRow(label: L10n.endWeight, value: MacroFormat.kg(result.endWeight), showsDivider: false)

            if result.coveragePercent < 70 {
                LedgerNotice(L10n.lowCoverageWarning, systemImage: "exclamationmark.triangle", tone: .warning)
                    .padding(.top, 14)
            }
        }
    }
}
