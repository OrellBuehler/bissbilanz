import SwiftUI

struct FillRulesSection: View {
    let rules: FillRules
    let mealTypes: [String]
    let onChange: (FillRules) -> Void

    var body: some View {
        LedgerFormSection(L10n.fillRules, endsOnRow: true) {
            FillMealsRow(rules: rules, mealTypes: mealTypes, onChange: onChange)
            LedgerToggleRow(L10n.fillOnlyRated, isOn: binding(\.onlyRated))
            LedgerChoiceRow(
                L10n.fillSameDish, selection: binding(\.maxPerWeek), options: Array(1 ... 7)
            ) { L10n.fillAtMost($0) }
            LedgerToggleRow(L10n.fillUseLeftovers, isOn: binding(\.useLeftovers))
        }
    }

    private func binding<Value: Sendable>(
        _ keyPath: WritableKeyPath<FillRules, Value> & Sendable
    ) -> Binding<Value> {
        Binding(
            get: { rules[keyPath: keyPath] },
            set: {
                var changed = rules
                changed[keyPath: keyPath] = $0
                onChange(changed)
            }
        )
    }
}

/// Which meals to fill: a menu that stays open while several are ticked.
private struct FillMealsRow: View {
    let rules: FillRules
    let mealTypes: [String]
    let onChange: (FillRules) -> Void

    private var value: String {
        let names = rules.mealTypes.map { L10n.mealName($0) }
        return names.isEmpty
            ? L10n.fillNoMeals
            : names.formatted(.list(type: .and).locale(LedgerDateFormat.locale))
    }

    var body: some View {
        Menu {
            ForEach(mealTypes, id: \.self) { type in
                Toggle(L10n.mealName(type), isOn: isChosen(type))
            }
        } label: {
            LedgerRowFrame {
                HStack(spacing: 12) {
                    LedgerRowLabel(label: L10n.fillMeals)
                    HStack(spacing: 6) {
                        LedgerRowValue(text: value, isNumeric: false)
                        LedgerRowMark(systemImage: "chevron.up.chevron.down")
                    }
                }
            }
        }
        .menuActionDismissBehavior(.disabled)
        .menuIndicator(.hidden)
        .buttonStyle(.borderless)
        .accessibilityLabel(L10n.fillMeals)
        .accessibilityValue(value)
    }

    private func isChosen(_ type: String) -> Binding<Bool> {
        Binding(
            get: { rules.mealTypes.contains { MealPlanText.isSameMealType($0, type) } },
            set: { chosen in
                var changed = rules
                changed.mealTypes.removeAll { MealPlanText.isSameMealType($0, type) }
                if chosen { changed.mealTypes.append(type) }
                // With no meal ticked there would be no gap left to open this from.
                guard !changed.mealTypes.isEmpty else { return }
                onChange(changed)
            }
        )
    }
}

struct FillSuggestionSection: View {
    let model: FillGapsModel

    var body: some View {
        let leftoverDays = model.leftoverDays
        LedgerFormSection(L10n.fillSuggestion, endsOnRow: true) {
            LedgerSectionTotal("\(model.picks.count)")
        } content: {
            ForEach(model.slots) { slot in
                let pick = model.picks.first { $0.date == slot.date && $0.mealType == slot.mealType }
                FillPickRow(
                    slot: slot,
                    pick: pick,
                    leftoverDay: pick.flatMap(\.leftoverOfId).flatMap { leftoverDays[$0] },
                    onSwap: {
                        guard let pick else { return }
                        Task { await model.swap(pick) }
                    }
                )
                .ledgerDivider(slot.id != model.slots.last?.id)
            }
        }
    }
}

private struct FillPickRow: View {
    let slot: PlanSlot
    let pick: FillPick?
    let leftoverDay: String?
    let onSwap: () -> Void

    @ScaledMetric(relativeTo: .subheadline) private var labelWidth: CGFloat = 58

    private var slotLabel: String {
        "\(MealPlanText.weekday(slot.date))\n\(L10n.mealPlanMealName(slot.mealType))"
    }

    private var reasons: String {
        let day = leftoverDay.map { MealPlanText.weekday($0) }
        return (pick?.reasons ?? [])
            .compactMap { L10n.fillReason($0, leftoverDay: day) }
            .joined(separator: ", ")
    }

    private var calories: String? {
        guard let pick, let perServing = pick.calories else { return nil }
        return MacroFormat.kcal(perServing * pick.servings)
    }

    var body: some View {
        HStack(spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(slotLabel)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(2)
                    .minimumScaleFactor(0.8)
                    .frame(width: labelWidth, alignment: .leading)
                dish
            }
            .accessibilityElement(children: .combine)
            if pick != nil {
                LedgerIconButton(
                    systemImage: "arrow.triangle.2.circlepath",
                    accessibilityLabel: L10n.fillAnother,
                    action: onSwap
                )
                .padding(.trailing, -12)
            }
        }
        .padding(.vertical, 8)
    }

    @ViewBuilder private var dish: some View {
        if let pick {
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(pick.name)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                    if let stars = Rating.stars(pick.rating) {
                        RatingMark(stars: stars)
                    }
                }
                if !reasons.isEmpty {
                    Text(reasons)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let calories {
                Text(calories)
                    .ledgerType(.rowValue)
                    .foregroundStyle(Ledger.ink)
                    .fixedSize()
            }
        } else {
            Text(L10n.fillNoPick)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

struct FillSummarySection: View {
    let summary: FillSummary
    let goals: Goals?

    var body: some View {
        LedgerFormSection(L10n.fillAfter, endsOnRow: true) {
            LedgerRow(label: L10n.fillCaloriesPerDay, value: calories)
            LedgerRow(label: L10n.fillProteinPerDay, value: protein, showsDivider: !summary.changes.isEmpty)
            ForEach(summary.changes) { row in
                LedgerRow(
                    label: L10n.balanceGroup(row.group),
                    value: "\(BalanceText.value(row, days: summary.days)) \(BalanceText.verdict(row))",
                    valueColor: row.verdict == "met" ? Ledger.positive : Ledger.warning,
                    showsDivider: row.id != summary.changes.last?.id
                )
            }
        }
    }

    private var calories: String {
        let value = MacroFormat.kcal(summary.calories)
        guard let goal = goals?.calorieGoal, goal > 0 else { return value }
        return "\(value) / \(MacroFormat.kcal(goal))"
    }

    private var protein: String {
        let value = MacroFormat.kcal(summary.protein)
        guard let goal = goals?.proteinGoal, goal > 0 else { return "\(value) g" }
        return "\(value) / \(MacroFormat.kcal(goal)) g"
    }
}
