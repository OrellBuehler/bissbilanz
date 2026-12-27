import SwiftUI

/// Today's headline: the figure `todayHeroFigure` picks (calories left by
/// default) over the day's progress bar with the other two figures as
/// captions, then the four macro columns.
struct DashboardHeroCard: View {
    let totals: DashboardTotals
    let goals: Goals
    let activityBonus: Int
    let activityCalories: Int?
    let heroFigure: String?
    /// The calories still planned for the day, nil when nothing is open.
    var planned: Double?

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            TodayHeroNumber(hero: TodayHero.resolve(
                mode: heroFigure,
                eaten: totals.calories,
                goal: goals.calorieGoal,
                activityBonus: activityBonus
            ))
            DashboardActivityLine(activityBonus: activityBonus, activityCalories: activityCalories)
            if let planned, CaloriesLeft(eaten: totals.calories, goal: goals.calorieGoal).hasGoal {
                StillPlannedRow(
                    planned: planned,
                    left: CaloriesLeft(eaten: totals.calories, goal: goals.calorieGoal).left
                )
                .padding(.top, -10)
            }
            LedgerMacroColumns(columns: DashboardMacroColumns.columns(totals: totals, goals: goals))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A `TodayHero` drawn as the hero number: over the goal the bar turns
/// destructive, and so does the figure unless it is the budget. Without a goal
/// it shows what was eaten and no bar. The web's "Set a goal" link is left out:
/// the goals editor is a sheet of Settings, with no route to it from here.
struct TodayHeroNumber: View {
    let hero: TodayHero
    var type: LedgerType = .hero

    var body: some View {
        if let goal = hero.goal {
            LedgerHeroNumber(
                value: "\(hero.figure)",
                unit: Self.unit(hero.label),
                valueColor: hero.tone == .destructive ? Ledger.destructive : Ledger.accent,
                type: type,
                progress: hero.progress,
                barTint: hero.over ? Ledger.destructive : Ledger.accent,
                leadingCaption: hero.leftCaption.map(Self.caption),
                trailingCaption: hero.rightCaption.map(Self.caption),
                progressLabel: L10n.ledgerCaloriesProgress,
                progressValue: L10n.progressOfGoal(current: "\(hero.eaten)", goal: "\(goal)", unit: "kcal")
            )
        } else {
            LedgerHeroNumber(
                value: "\(hero.figure)",
                unit: Self.unit(hero.label),
                type: type,
                leadingCaption: L10n.ledgerKcalNoGoal
            )
        }
    }

    nonisolated static func unit(_ label: TodayHero.Label) -> String {
        switch label {
        case .left: L10n.ledgerKcalLeft
        case .over: L10n.ledgerKcalOver
        case .eaten: L10n.ledgerKcalEatenUnit
        case .budget: L10n.ledgerKcalBudget
        case .kcal: "kcal"
        }
    }

    nonisolated static func caption(_ caption: TodayHero.Caption) -> String {
        let value = "\(caption.value)"
        switch caption.kind {
        case .eaten: return L10n.ledgerEaten(value)
        case .left: return L10n.ledgerKcalLeftCaption(value)
        case .over: return L10n.ledgerKcalOverCaption(value)
        case .goal: return L10n.ledgerGoal(value)
        }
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
            // Previous day, next day, then the layout action, as on Android;
            // "back to today" leads them while another day is shown.
            if !date.isToday {
                LedgerIconButton(systemImage: "calendar", accessibilityLabel: L10n.goToToday, action: onToday)
            }
            LedgerIconButton(systemImage: "chevron.left", accessibilityLabel: L10n.previousDay, action: onPrevious)
            LedgerIconButton(systemImage: "chevron.right", accessibilityLabel: L10n.nextDay, action: onNext)
                .disabled(date.isToday)
            actions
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
