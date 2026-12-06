import SwiftUI

/// The daily goals as Settings shows them: the calorie goal as a figure, the
/// macro split as the thin coloured bar under it, the macro goals in mono
/// columns, then the water goal typed in place. "Edit" opens the editor.
struct SettingsGoalsSection: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    let goals: Goals
    @Binding var preferences: Preferences
    @Binding var isEditingGoals: Bool

    @State private var waterGoalDraft = "2000"
    @FocusState private var waterGoalFocused: Bool

    var body: some View {
        LedgerFormSection(L10n.goals, endsOnRow: true) {
            LedgerSectionAction(title: L10n.edit, accessibilityLabel: L10n.editGoals) {
                isEditingGoals = true
            }
        } content: {
            SettingsGoalSummary(goals: goals)
            waterGoalRow
        }
    }

    /// Daily water goal — surfaced on the day card's water tracker. The number
    /// pad has no return key, so the keyboard toolbar's Done (which resigns
    /// focus) is what commits it.
    private var waterGoalRow: some View {
        LedgerFieldRow(
            L10n.dayWaterTitle,
            supportingText: L10n.settingsWaterGoalDesc,
            suffix: L10n.dayUnitMl,
            fieldWidth: 112
        ) {
            TextField("", text: $waterGoalDraft)
                .keyboardType(.numberPad)
                .focused($waterGoalFocused)
                .onSubmit { Task { await saveWaterGoal() } }
        }
        .onChange(of: preferences.waterGoalMl, initial: true) { _, waterGoalMl in
            waterGoalDraft = String(waterGoalMl ?? 2000)
        }
        .onChange(of: waterGoalFocused) { _, focused in
            if !focused { Task { await saveWaterGoal() } }
        }
    }

    private func saveWaterGoal() async {
        guard let parsed = Int(waterGoalDraft.trimmingCharacters(in: .whitespaces)) else {
            waterGoalDraft = String(preferences.waterGoalMl ?? 2000)
            return
        }
        let clamped = min(max(parsed, 250), 10000)
        waterGoalDraft = String(clamped)
        guard clamped != (preferences.waterGoalMl ?? 2000) else { return }
        var update = PreferencesUpdate()
        update.waterGoalMl = clamped
        preferences = await (try? preferencesRepository.update(update))
            ?? (preferencesRepository.preferences() ?? .defaults)
    }
}

/// The calorie goal in accent mono, the protein/carbs/fat split of it as a
/// split bar, and the four macro goals in mono columns, as on Food detail.
struct SettingsGoalSummary: View {
    let goals: Goals

    private var split: (Int, Int, Int) {
        LedgerSplitBar.macroPercents(protein: goals.proteinGoal, carbs: goals.carbGoal, fat: goals.fatGoal)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            LedgerHeroNumber(
                value: MacroFormat.kcal(goals.calorieGoal),
                unit: L10n.kcalPerDay,
                type: .figure
            )
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(L10n.calories)
            .accessibilityValue("\(MacroFormat.kcal(goals.calorieGoal)) \(L10n.kcalPerDay)")
            VStack(alignment: .leading, spacing: 10) {
                LedgerSplitBar(
                    segments: LedgerSplitBar.macros(protein: goals.proteinGoal, carbs: goals.carbGoal, fat: goals.fatGoal),
                    accessibilityLabel: L10n.ledgerCalorieSplit(protein: split.0, carbs: split.1, fat: split.2)
                )
                LedgerMacroColumns(columns: columns, spacing: 2)
            }
        }
        .padding(.top, 16)
        .padding(.bottom, 18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .ledgerDivider()
    }

    private var columns: [LedgerMacroColumn] {
        [
            column("protein", L10n.protein, goals.proteinGoal),
            column("carbs", L10n.carbs, goals.carbGoal),
            column("fat", L10n.fat, goals.fatGoal),
            column("fiber", L10n.fiber, goals.fiberGoal),
        ]
    }

    private func column(_ id: String, _ name: String, _ grams: Double) -> LedgerMacroColumn {
        LedgerMacroColumn(id: id, label: name, value: "\(Int(grams))", suffix: " g")
    }
}

struct SettingsGoalsEditor: View {
    @Environment(GoalsRepository.self) private var goalsRepository
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(\.dismiss) private var dismiss
    @Binding var goals: Goals
    @Binding var preferences: Preferences
    @Binding var errorMessage: String?

    @State private var editCalories: String
    @State private var editProtein: String
    @State private var editCarbs: String
    @State private var editFat: String
    @State private var editFiber: String
    @State private var editTargetWeight: String
    @State private var hasTargetDate: Bool
    @State private var editTargetDate: Date
    @State private var editActivityGoalAdjustment: Bool
    @State private var editActivityCreditPercent: Int

    init(goals: Binding<Goals>, preferences: Binding<Preferences>, errorMessage: Binding<String?>) {
        _goals = goals
        _preferences = preferences
        _errorMessage = errorMessage
        let current = goals.wrappedValue
        let currentPreferences = preferences.wrappedValue
        _editCalories = State(initialValue: "\(Int(current.calorieGoal))")
        _editProtein = State(initialValue: "\(Int(current.proteinGoal))")
        _editCarbs = State(initialValue: "\(Int(current.carbGoal))")
        _editFat = State(initialValue: "\(Int(current.fatGoal))")
        _editFiber = State(initialValue: "\(Int(current.fiberGoal))")
        _editTargetWeight = State(initialValue: current.targetWeightKg.map { MacroFormat.fixed($0, digits: 1) } ?? "")
        _hasTargetDate = State(initialValue: current.targetDate != nil)
        _editTargetDate = State(initialValue: current.targetDate.flatMap(DateFormatting.date(from:)) ?? Date())
        _editActivityGoalAdjustment = State(initialValue: currentPreferences.activityGoalAdjustment)
        _editActivityCreditPercent = State(initialValue: currentPreferences.activityCreditPercent)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: SettingsMetric.groupGap) {
                    LedgerScreenHeader(eyebrow: L10n.settings, title: L10n.editGoals) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    SettingsDailyGoalFields(
                        calories: $editCalories,
                        protein: $editProtein,
                        carbs: $editCarbs,
                        fat: $editFat,
                        fiber: $editFiber
                    )
                    SettingsWeightTargetFields(
                        targetWeight: $editTargetWeight,
                        hasTargetDate: $hasTargetDate,
                        targetDate: $editTargetDate,
                        canClear: goals.targetWeightKg != nil || goals.targetDate != nil
                    )
                    SettingsActivityGoalFields(
                        isOn: $editActivityGoalAdjustment,
                        creditPercent: $editActivityCreditPercent
                    )
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 20)
                .padding(.bottom, 24)
            }
            .ledgerScreenBackground()
            .keyboardDismissable()
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.save) {
                        Task { await saveGoals() }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                }
            }
        }
    }

    private func saveGoals() async {
        let newGoals = Goals(
            calorieGoal: Double.parseUserInput(editCalories) ?? goals.calorieGoal,
            proteinGoal: Double.parseUserInput(editProtein) ?? goals.proteinGoal,
            carbGoal: Double.parseUserInput(editCarbs) ?? goals.carbGoal,
            fatGoal: Double.parseUserInput(editFat) ?? goals.fatGoal,
            fiberGoal: Double.parseUserInput(editFiber) ?? goals.fiberGoal,
            sodiumGoal: goals.sodiumGoal,
            sugarGoal: goals.sugarGoal,
            targetWeightKg: Double.parseUserInput(editTargetWeight),
            targetDate: hasTargetDate ? editTargetDate.isoDateString : nil
        )
        do {
            goals = try await goalsRepository.setGoals(newGoals)
        } catch {
            errorMessage = error.localizedDescription
            // The optimistic local write persisted — keep the view in sync with it.
            goals = goalsRepository.goals() ?? .defaults
        }

        var prefsUpdate = PreferencesUpdate()
        prefsUpdate.activityGoalAdjustment = editActivityGoalAdjustment
        prefsUpdate.activityCreditPercent = editActivityCreditPercent
        preferences = await (try? preferencesRepository.update(prefsUpdate))
            ?? (preferencesRepository.preferences() ?? .defaults)

        dismiss()
    }
}

/// Calories and the four macro goals, with the live split of the typed values
/// and how far the macros are from the calorie goal.
private struct SettingsDailyGoalFields: View {
    @Binding var calories: String
    @Binding var protein: String
    @Binding var carbs: String
    @Binding var fat: String
    @Binding var fiber: String

    var body: some View {
        LedgerFormSection(L10n.dailyGoals) {
            LedgerFieldRow(L10n.calories, suffix: "kcal") {
                TextField("", text: $calories)
                    .keyboardType(.numberPad)
            }
            splitBar
            LedgerFieldRow(L10n.protein, detail: shareText(protein, kcalPerGram: 4), suffix: "g") {
                TextField("", text: $protein)
                    .keyboardType(.numberPad)
            }
            LedgerFieldRow(L10n.carbs, detail: shareText(carbs, kcalPerGram: 4), suffix: "g") {
                TextField("", text: $carbs)
                    .keyboardType(.numberPad)
            }
            LedgerFieldRow(L10n.fat, detail: shareText(fat, kcalPerGram: 9), suffix: "g") {
                TextField("", text: $fat)
                    .keyboardType(.numberPad)
            }
            LedgerFieldRow(L10n.fiber, suffix: "g") {
                TextField("", text: $fiber)
                    .keyboardType(.numberPad)
            }
            SettingsMacroBalanceNote(calories: calories, protein: protein, carbs: carbs, fat: fat)
                .padding(.top, 10)
        }
    }

    /// The typed split of calories by macro, under the calorie row.
    private var splitBar: some View {
        let grams = (
            Double.parseUserInput(protein) ?? 0,
            Double.parseUserInput(carbs) ?? 0,
            Double.parseUserInput(fat) ?? 0
        )
        let split = LedgerSplitBar.macroPercents(protein: grams.0, carbs: grams.1, fat: grams.2)
        return LedgerSplitBar(
            segments: LedgerSplitBar.macros(protein: grams.0, carbs: grams.1, fat: grams.2),
            height: 6,
            accessibilityLabel: L10n.ledgerCalorieSplit(protein: split.0, carbs: split.1, fat: split.2)
        )
        .padding(.vertical, 12)
    }

    /// Calories a macro's grams contribute, as a share of the calorie goal.
    private func shareText(_ grams: String, kcalPerGram: Double) -> String? {
        guard let grams = Double.parseUserInput(grams),
              let total = Double.parseUserInput(calories), total > 0
        else { return nil }
        return "\(Int((grams * kcalPerGram / total * 100).rounded())) %"
    }
}

/// A hint, never a gate: goals that don't add up still save, the user just
/// gets to see by how much they are off. Fiber is left out of the sum: it is
/// counted within carbs, and its own energy value depends on how much of it
/// is soluble.
private struct SettingsMacroBalanceNote: View {
    let calories: String
    let protein: String
    let carbs: String
    let fat: String

    private var macroCalories: Double? {
        guard let protein = Double.parseUserInput(protein),
              let carbs = Double.parseUserInput(carbs),
              let fat = Double.parseUserInput(fat)
        else { return nil }
        return protein * 4 + carbs * 4 + fat * 9
    }

    var body: some View {
        if let macroCalories, let total = Double.parseUserInput(calories), total > 0 {
            let sum = Int(macroCalories.rounded())
            let goal = Int(total.rounded())
            let diff = sum - goal
            VStack(alignment: .leading, spacing: 6) {
                // Whole grams move the sum in steps of 4 and 9 kcal, so a few
                // kcal either way is as close as the fields allow.
                if abs(diff) < 10 {
                    LedgerFormNote(L10n.goalsMacroSum(sum))
                } else {
                    let detail = diff < 0
                        ? L10n.goalsMacroShort(-diff, goal: goal)
                        : L10n.goalsMacroOver(diff, goal: goal)
                    LedgerNotice(
                        L10n.goalsMacroSum(sum) + " " + detail,
                        systemImage: "exclamationmark.triangle",
                        tone: .warning
                    )
                }
                LedgerFormNote(L10n.goalsMacroFactors)
            }
        }
    }
}

private struct SettingsWeightTargetFields: View {
    @Binding var targetWeight: String
    @Binding var hasTargetDate: Bool
    @Binding var targetDate: Date
    let canClear: Bool

    var body: some View {
        LedgerFormSection(L10n.weightTarget, endsOnRow: true) {
            LedgerFieldRow(L10n.goalsTargetWeightLabel) {
                TextField("", text: $targetWeight)
                    .keyboardType(.decimalPad)
            }
            LedgerToggleRow(L10n.goalsTargetDateLabel, isOn: $hasTargetDate)
            if hasTargetDate {
                LedgerDateRow(L10n.goalsTargetDateLabel, selection: $targetDate)
            }
            if canClear {
                SettingActionRow(L10n.goalsTargetClear, role: .destructive) {
                    targetWeight = ""
                    hasTargetDate = false
                }
            }
        }
    }
}

private struct SettingsActivityGoalFields: View {
    @Binding var isOn: Bool
    @Binding var creditPercent: Int

    /// The explanation, and while it is on what the credit adds for 400 kcal burned.
    private var footer: String {
        guard isOn else { return L10n.goalsActivityAdjustmentFooter }
        let added = Int((400 * Double(creditPercent) / 100).rounded())
        return "\(L10n.goalsActivityAdjustmentFooter) \(L10n.goalsActivityCreditExample(added))"
    }

    var body: some View {
        LedgerFormSection(L10n.dayActivityTitle, footer: footer, endsOnRow: true) {
            LedgerToggleRow(L10n.goalsActivityAdjustmentToggle, isOn: $isOn)
            if isOn {
                LedgerRowFrame {
                    HStack(spacing: 12) {
                        LedgerRowLabel(label: L10n.ledgerSettingsActivityCredit)
                        LedgerStepper(
                            value: "\(creditPercent) %",
                            accessibilityLabel: L10n.ledgerSettingsActivityCredit,
                            canDecrement: creditPercent > 0,
                            canIncrement: creditPercent < 100,
                            onDecrement: { creditPercent = max(creditPercent - 5, 0) },
                            onIncrement: { creditPercent = min(creditPercent + 5, 100) }
                        )
                    }
                }
            }
        }
    }
}
