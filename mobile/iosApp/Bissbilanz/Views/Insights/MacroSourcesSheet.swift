import SwiftUI

enum MacroKind: String, CaseIterable, Identifiable {
    case protein, carbs, fat, fiber

    var id: String {
        rawValue
    }

    var label: String {
        switch self {
        case .protein: L10n.protein
        case .carbs: L10n.carbs
        case .fat: L10n.fat
        case .fiber: L10n.fiber
        }
    }

    /// The macro's Ledger colour, for its thin bars and swatches.
    var color: Color {
        switch self {
        case .protein: Ledger.protein
        case .carbs: Ledger.carbs
        case .fat: Ledger.fat
        case .fiber: Ledger.fiber
        }
    }

    var accessibleMacro: AccessibleMacroColor.Macro {
        switch self {
        case .protein: .protein
        case .carbs: .carbs
        case .fat: .fat
        case .fiber: .fiber
        }
    }

    func value(_ food: TopFoodEntry) -> Double {
        switch self {
        case .protein: food.protein
        case .carbs: food.carbs
        case .fat: food.fat
        case .fiber: food.fiber
        }
    }

    func value(_ day: DailyStatsEntry) -> Double {
        switch self {
        case .protein: day.protein
        case .carbs: day.carbs
        case .fat: day.fat
        case .fiber: day.fiber
        }
    }
}

/// The foods behind one Macro Balance axis: which ones contributed the most of
/// it over the selected range and their share of the period's total, as a
/// ledger with a bar per food in the macro's colour.
struct MacroSourcesSheet: View {
    @Environment(BissbilanzAPI.self) private var api
    @Environment(\.dismiss) private var dismiss

    let days: Int
    let dailyStats: [DailyStatsEntry]
    let macro: MacroKind

    @State private var foods: [TopFoodEntry]?
    @State private var errorMessage: String?

    /// Summed over the same window the server's top-foods uses (today and the
    /// `days - 1` before it), so the shares line up with the listed totals.
    private var periodTotal: Double {
        let cutoff = DateFormatting.isoString(from: Date().adding(days: -(days - 1)))
        return dailyStats.filter { $0.date >= cutoff }.map { macro.value($0) }.reduce(0, +)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                LedgerScreenHeader(eyebrow: L10n.macroSourcesTitle, title: macro.label) {
                    Button(L10n.close) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                Text(L10n.macroSourcesSubtitle(days: days))
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                MacroSourcesContent(
                    foods: foods,
                    errorMessage: errorMessage,
                    macro: macro,
                    periodTotal: periodTotal
                )
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 20)
            .padding(.bottom, 32)
        }
        .ledgerSheetBackground()
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .task { await load() }
    }

    private func load() async {
        do {
            foods = try await api.getTopFoods(days: days, limit: 10, sort: macro.rawValue)
        } catch {
            // Dismissing the sheet mid-load cancels it; that isn't a failure.
            if Task.isCancelled { return }
            errorMessage = error.localizedDescription
        }
    }
}

private struct MacroSourcesContent: View {
    let foods: [TopFoodEntry]?
    let errorMessage: String?
    let macro: MacroKind
    let periodTotal: Double

    var body: some View {
        if let errorMessage {
            InsightEmptyState(message: errorMessage)
        } else if let foods {
            if foods.isEmpty {
                InsightEmptyState(message: L10n.macroSourcesEmpty)
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    LedgerSectionHeader(L10n.ledgerInsightShareOfTotal)
                    ForEach(Array(foods.enumerated()), id: \.element.id) { index, food in
                        MacroSourceRow(rank: index + 1, food: food, macro: macro, periodTotal: periodTotal)
                    }
                }
            }
        } else {
            ProgressView()
                .frame(maxWidth: .infinity)
                .padding(.vertical, 24)
        }
    }
}

/// One food: rank, name, its share of the period's total as a bar in the
/// macro's colour, and how often it was eaten and how much of the macro that
/// came to.
private struct MacroSourceRow: View {
    let rank: Int
    let food: TopFoodEntry
    let macro: MacroKind
    let periodTotal: Double

    var body: some View {
        let amount = macro.value(food) * Double(food.count)
        let share = periodTotal > 0 ? min(amount / periodTotal, 1) : 0
        InsightBarRow(
            label: food.foodName,
            value: "\(Int((share * 100).rounded()))%",
            progress: share,
            tint: macro.color,
            caption: L10n.ledgerInsightSourceAmount(
                food.count,
                amount.formatted(.number.precision(.fractionLength(0 ... 1)))
            ),
            rank: "\(rank)"
        )
    }
}
