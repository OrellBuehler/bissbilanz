import SwiftUI

/// Today's headline: calories left (goal minus eaten) as the hero number, the
/// day's progress bar, eaten and goal captions, then the four macro columns.
/// Over the goal the number turns into the overage, in the destructive colour.
struct DashboardHeroCard: View {
    let totals: DashboardTotals
    let goals: Goals
    let activityBonus: Int
    let activityCalories: Int?

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            DashboardCaloriesLeft(eaten: totals.calories, goal: goals.calorieGoal)
            DashboardActivityLine(activityBonus: activityBonus, activityCalories: activityCalories)
            LedgerMacroColumns(columns: DashboardMacroColumns.columns(totals: totals, goals: goals))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct DashboardCaloriesLeft: View {
    let eaten: Double
    let goal: Double

    private var left: Double {
        goal - eaten
    }

    private var isOver: Bool {
        left < 0
    }

    var body: some View {
        LedgerHeroNumber(
            value: MacroFormat.kcal(abs(left)),
            unit: isOver ? L10n.ledgerKcalOver : L10n.ledgerKcalLeft,
            valueColor: isOver ? Ledger.destructive : Ledger.accent,
            progress: goal > 0 ? eaten / goal : 0,
            barTint: isOver ? Ledger.destructive : Ledger.accent,
            leadingCaption: L10n.ledgerEaten(MacroFormat.kcal(eaten)),
            trailingCaption: L10n.ledgerGoal(MacroFormat.kcal(goal))
        )
    }
}

/// "Activity +320 kcal · +160 kcal goal" under the hero when workouts count.
private struct DashboardActivityLine: View {
    let activityBonus: Int
    let activityCalories: Int?

    private var parts: [String] {
        var parts: [String] = []
        if let activityCalories, activityCalories > 0 {
            parts.append(L10n.daySummaryActivity(activityCalories))
        }
        if activityBonus > 0 {
            parts.append(L10n.daySummaryActivityBonus(activityBonus))
        }
        return parts
    }

    var body: some View {
        if !parts.isEmpty {
            Text(parts.joined(separator: " \u{00B7} "))
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .padding(.top, -10)
        }
    }
}

enum DashboardMacroColumns {
    @MainActor
    static func columns(totals: DashboardTotals, goals: Goals) -> [LedgerMacroColumn] {
        [
            column("protein", L10n.protein, totals.protein, goals.proteinGoal, Ledger.protein),
            column("carbs", L10n.carbs, totals.carbs, goals.carbGoal, Ledger.carbs),
            column("fat", L10n.fat, totals.fat, goals.fatGoal, Ledger.fat),
            column("fiber", L10n.fiber, totals.fiber, goals.fiberGoal, Ledger.fiber),
        ]
    }

    @MainActor
    private static func column(
        _ id: String,
        _ name: String,
        _ current: Double,
        _ goal: Double,
        _ tint: Color
    ) -> LedgerMacroColumn {
        var spoken = L10n.progressOfGoal(
            current: MacroFormat.kcal(current),
            goal: MacroFormat.kcal(goal),
            unit: L10n.gramsUnit
        )
        if goal > 0, current > goal {
            spoken += ", \(L10n.overGoal)"
        }
        return LedgerMacroColumn(
            id: id,
            label: name,
            value: MacroFormat.kcal(current),
            suffix: "/\(MacroFormat.kcal(goal))",
            progress: goal > 0 ? current / goal : 0,
            tint: tint,
            accessibilityValue: spoken
        )
    }
}

/// The screen header of Today: the full date as eyebrow, the day ("Today",
/// "Yesterday" or the date) as title, and the day's actions on the right.
/// On another day, tapping the title goes back to today.
struct DashboardHeader<Actions: View>: View {
    let date: Date
    let onPrevious: () -> Void
    let onNext: () -> Void
    let onToday: () -> Void
    @ViewBuilder let actions: Actions

    var body: some View {
        LedgerScreenHeader(eyebrow: LedgerDateFormat.weekdayDayMonth(date)) {
            DashboardHeaderTitle(date: date, onToday: onToday)
        } trailing: {
            actions
            if !date.isToday {
                LedgerIconButton(systemImage: "calendar", accessibilityLabel: L10n.goToToday, action: onToday)
            }
            LedgerIconButton(systemImage: "chevron.left", accessibilityLabel: L10n.previousDay, action: onPrevious)
            LedgerIconButton(systemImage: "chevron.right", accessibilityLabel: L10n.nextDay, action: onNext)
                .disabled(date.isToday)
        }
    }
}

private struct DashboardHeaderTitle: View {
    let date: Date
    let onToday: () -> Void

    var body: some View {
        if date.isToday {
            LedgerTitle(L10n.dayLabel(date))
        } else {
            Button(action: onToday) {
                LedgerTitle(L10n.dayLabel(date))
            }
            .buttonStyle(.ledgerPress)
            .accessibilityHint(L10n.goToToday)
        }
    }
}

/// Dates as the Ledger headers print them, in the app's language.
enum LedgerDateFormat {
    @MainActor
    static var locale: Locale {
        let region = Locale.current.region?.identifier ?? "CH"
        return Locale(identifier: "\(L10n.currentLocale.rawValue)_\(region)")
    }

    /// "Monday, 30 Nov".
    @MainActor
    static func weekdayDayMonth(_ date: Date) -> String {
        date.formatted(.dateTime.weekday(.wide).day().month(.abbreviated).locale(locale))
    }

    /// "24 – 30 Nov" for the days `from` through `to`.
    @MainActor
    static func dayRange(from start: Date, to end: Date) -> String {
        guard start < end else { return weekdayDayMonth(end) }
        return (start ..< end).formatted(.interval.day().month(.abbreviated).locale(locale))
    }
}
