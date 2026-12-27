import SwiftUI

struct QuickEntrySheet: View {
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(MealPlanRepository.self) private var mealPlanRepository: MealPlanRepository?
    @Environment(\.dismiss) private var dismiss

    let date: String
    /// Set when this form estimates a meal to plan instead of logging one.
    var plan: PlanRequest?
    var initialName: String?
    var initialMealType: String?
    /// The keyword of the plan this entry logs.
    var plannedMealId: String?
    let onSaved: () -> Void

    @State private var name = ""
    @State private var calories = ""
    @State private var protein = ""
    @State private var carbs = ""
    @State private var fat = ""
    @State private var fiber = ""
    @State private var notes = ""
    @State private var mealType = "Snacks"
    @State private var isSaving = false
    @State private var errorMessage: String?

    /// Additional nutrients keyed by the server's quick-entry nutrient key
    /// (matches the FoodCreate JSON fields in `NutrientCatalog`).
    @State private var additionalValues: [String: String] = [:]
    /// Nutrient keys the user has enabled in Settings. `nil` (preferences not
    /// loaded yet or none configured) falls back to showing every nutrient.
    @State private var visibleNutrientKeys: Set<String>?

    private var mealTypes: [String] {
        let standard = ["Breakfast", "Lunch", "Dinner", "Snacks"]
        return standard.contains(mealType) ? standard : standard + [mealType]
    }

    /// A quick entry carries no food or recipe, so the server's
    /// `entryCreateSchema` requires a positive `quickCalories`. A create it
    /// rejects with a 400 is dropped permanently by the sync queue, which would
    /// strand the entry as a local `temp_` row — so gate the button instead.
    private var canSave: Bool {
        !name.isEmpty && (Double.parseUserInput(calories) ?? 0) > 0
    }

    /// The day the entry lands on, as the header's eyebrow.
    private var dayEyebrow: String? {
        DateFormatting.date(from: date).map { LedgerDateFormat.weekdayDayMonth($0) }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    LedgerScreenHeader(eyebrow: dayEyebrow, title: L10n.quickEntry) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    .padding(.top, 16)
                    QuickEntryBasics(name: $name, mealType: $mealType, mealTypes: mealTypes)
                    MacroInputSection(
                        title: L10n.nutrition,
                        // Says why Log is disabled rather than leaving it inert.
                        footer: (Double.parseUserInput(calories) ?? 0) <= 0 ? L10n.caloriesRequired : nil,
                        calories: $calories,
                        protein: $protein,
                        carbs: $carbs,
                        fat: $fat,
                        fiber: $fiber
                    )
                    // A planned meal keeps neither of the two.
                    if plan == nil {
                        AdditionalNutrientSection(values: $additionalValues, visibleNutrientKeys: visibleNutrientKeys)
                        LedgerTextAreaSection(L10n.notes, text: $notes)
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .keyboardDismissable()
            .ledgerScreenBackground()
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(plan == nil ? L10n.ledgerLogToMeal(L10n.mealName(mealType)) : L10n.mealPlanAdd) {
                        Task { await save() }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(!canSave || isSaving)
                }
            }
            .navigationTitle(L10n.quickEntry)
            .toolbar(.hidden, for: .navigationBar)
            .alert(
                L10n.error,
                isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
            ) {
                Button(L10n.ok, role: .cancel) {}
            } message: {
                if let errorMessage { Text(errorMessage) }
            }
        }
        .presentationDetents([.medium, .large])
        .task {
            if let initialName, name.isEmpty { name = initialName }
            if let initialMealType = initialMealType ?? plan?.mealType { mealType = initialMealType }
            loadVisibleNutrients()
        }
    }

    private func loadVisibleNutrients() {
        let nutrients = preferencesRepository.preferences()?.visibleNutrients ?? []
        visibleNutrientKeys = nutrients.isEmpty ? nil : Set(nutrients)
    }

    private func save() async {
        guard canSave else { return }
        isSaving = true
        if let plan {
            savePlanned(plan)
            return
        }
        let parsedNutrients = additionalValues.compactMapValues { Double.parseUserInput($0) }
        let trimmedNotes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        let entry = EntryCreate(
            mealType: mealType,
            servings: 1,
            date: date,
            notes: trimmedNotes.isEmpty ? nil : trimmedNotes,
            quickName: name,
            quickCalories: Double.parseUserInput(calories),
            quickProtein: Double.parseUserInput(protein),
            quickCarbs: Double.parseUserInput(carbs),
            quickFat: Double.parseUserInput(fat),
            quickFiber: Double.parseUserInput(fiber),
            quickNutrients: parsedNutrients.isEmpty ? nil : parsedNutrients,
            plannedMealId: plannedMealId
        )
        do {
            try await entryRepository.createEntry(entry)
            onSaved()
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
        isSaving = false
    }

    private func savePlanned(_ plan: PlanRequest) {
        guard let mealPlanRepository else { return }
        let source = PlannedMealSource.quick(
            name: name,
            calories: Double.parseUserInput(calories),
            protein: Double.parseUserInput(protein),
            carbs: Double.parseUserInput(carbs),
            fat: Double.parseUserInput(fat),
            fiber: Double.parseUserInput(fiber)
        )
        do {
            try mealPlanRepository.plan(source, request: plan, mealType: mealType)
            onSaved()
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
        isSaving = false
    }
}

/// The entry's name as an outlined field and the meal it files under.
private struct QuickEntryBasics: View {
    @Binding var name: String
    @Binding var mealType: String
    let mealTypes: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            LedgerLabeledField(L10n.name) {
                TextField(L10n.name, text: $name, prompt: ledgerPrompt(L10n.name))
            }
            LedgerChoiceRow(L10n.meal, selection: $mealType, options: mealTypes) { L10n.mealName($0) }
        }
    }
}
