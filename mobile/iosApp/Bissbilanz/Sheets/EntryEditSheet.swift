import SwiftUI

struct EntryEditSheet: View {
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(\.dismiss) private var dismiss

    let entry: Entry
    /// The logged food's or recipe's photo. Passed in rather than read off the
    /// entry: `entry.imageUrl` is only resolved on list responses, and the
    /// presenting day log already falls back to the local food/recipe row for
    /// optimistic entries and Local mode.
    var imageUrl: String?
    let onSaved: (Entry) -> Void

    @State private var servings: Double
    @State private var mealType: String
    @State private var entryDate: Date
    @State private var eatenTime: Date
    @State private var notes: String
    @State private var isSaving = false
    @State private var errorMessage: String?
    /// The logged recipe, for the serving amount. Starts from the cached copy and
    /// is replaced once the detail with its ingredients has loaded.
    @State private var recipe: Recipe?

    /// Per-serving quick macros, editable only for entries with no food or
    /// recipe behind them — a food-backed entry's nutrition belongs to the food.
    @State private var calories: String
    @State private var protein: String
    @State private var carbs: String
    @State private var fat: String
    @State private var fiber: String
    /// Extended quick nutrients keyed by the server's nutrient key, as typed.
    @State private var additionalValues: [String: String]
    /// Nutrient keys the user has enabled in Settings; nil offers every one.
    @State private var visibleNutrientKeys: Set<String>?

    private let mealTypes = ["Breakfast", "Lunch", "Dinner", "Snacks"]

    init(entry: Entry, imageUrl: String? = nil, onSaved: @escaping (Entry) -> Void) {
        self.entry = entry
        self.imageUrl = imageUrl
        self.onSaved = onSaved
        _servings = State(initialValue: entry.servings)
        _mealType = State(initialValue: entry.mealType)
        _entryDate = State(initialValue: Self.initialDate(for: entry))
        _eatenTime = State(initialValue: entry.loggedAt ?? Date())
        _notes = State(initialValue: entry.notes ?? "")
        _calories = State(initialValue: Self.field(entry.quickCalories))
        _protein = State(initialValue: Self.field(entry.quickProtein))
        _carbs = State(initialValue: Self.field(entry.quickCarbs))
        _fat = State(initialValue: Self.field(entry.quickFat))
        _fiber = State(initialValue: Self.field(entry.quickFiber))
        _additionalValues = State(
            initialValue: (entry.quickNutrients ?? [:]).mapValues { MacroFormat.nutrient($0) }
        )
    }

    private static func field(_ value: Double?) -> String {
        value.map { MacroFormat.nutrient($0) } ?? ""
    }

    /// The entry's current day, as a `Date` for the date picker. Falls back to
    /// the logged time or now if the stored date string can't be parsed.
    private static func initialDate(for entry: Entry) -> Date {
        entry.date.flatMap { DateFormatting.date(from: $0) } ?? entry.loggedAt ?? Date()
    }

    /// A quick entry — no food and no recipe resolves its macros, so the values
    /// stored on the entry itself are the only ones there are, and editable.
    private var isQuickEntry: Bool {
        entry.foodId == nil && entry.recipeId == nil
    }

    /// A quick entry has to keep its calories. The server's `entryCreateSchema`
    /// requires `foodId`, `recipeId` or a positive `quickCalories`, and for an
    /// entry that hasn't uploaded yet the edit is merged into the still-queued
    /// create (`EntryRepository.coalesceQueuedCreate`) — an emptied field would
    /// drop `quickCalories` from that create, the POST would 400, and the sync
    /// queue drops client errors for good, stranding the entry as a local
    /// `temp_` row forever.
    private var canSave: Bool {
        guard isQuickEntry else { return true }
        return (Double.parseUserInput(calories) ?? 0) > 0
    }

    /// A recipe entry's serving amount, from the cooked weight or estimated from
    /// the ingredients. `nil` for a food entry (it has its own serving size), a
    /// quick entry, or while the recipe has nothing to work it out from.
    private var recipeServingAmount: RecipeServingAmount? {
        guard entry.servingSize == nil || entry.servingUnit == nil else { return nil }
        return recipe?.servingAmount
    }

    /// "0.75 × 50 g = 37.5 g" — the food's serving size with the amount the
    /// picked serving count works out to, so the user can judge the quantity
    /// without remembering the food. A recipe gets the same line from its
    /// cooked weight, or rounded to whole numbers when estimated from the
    /// ingredients. `nil` for quick entries.
    private var servingSizeText: String? {
        let count = MacroFormat.servings(servings)
        if let size = entry.servingSize, let unit = entry.servingUnit {
            let perServing = "\(MacroFormat.nutrient(size)) \(unit.displayName)"
            let total = "\(MacroFormat.nutrient(size * servings)) \(unit.displayName)"
            return "\(count) × \(perServing) = \(total)"
        }
        guard let amount = recipeServingAmount else { return nil }
        let unit = amount.unit.displayName
        let perServing = "\(Self.amountText(amount.amount, estimated: amount.isEstimated)) \(unit)"
        let total = "\(Self.amountText(amount.amount * servings, estimated: amount.isEstimated)) \(unit)"
        return "\(count) × \(perServing) = \(total)"
    }

    private static func amountText(_ value: Double, estimated: Bool) -> String {
        estimated ? MacroFormat.kcal(value) : MacroFormat.nutrient(value)
    }

    /// Per-serving macros resolved server-side (food/recipe) or stored on the
    /// entry (quick add). `nil` when the entry predates a refresh and carries
    /// no macros — the nutrition section is skipped rather than showing zeros.
    private var perServingMacros: (calories: Double, protein: Double, carbs: Double, fat: Double, fiber: Double)? {
        guard let calories = entry.calories ?? entry.quickCalories else { return nil }
        return (
            calories: calories,
            protein: entry.protein ?? entry.quickProtein ?? 0,
            carbs: entry.carbs ?? entry.quickCarbs ?? 0,
            fat: entry.fat ?? entry.quickFat ?? 0,
            fiber: entry.fiber ?? entry.quickFiber ?? 0
        )
    }

    /// What the figure at the top shows: the entry's macros for the picked
    /// servings — typed per-serving values for a quick entry, the resolved
    /// food or recipe values otherwise. `nil` when the entry carries none.
    private var totals: DashboardTotals? {
        if isQuickEntry {
            return DashboardTotals(
                calories: quickTotal(calories),
                protein: quickTotal(protein),
                carbs: quickTotal(carbs),
                fat: quickTotal(fat),
                fiber: quickTotal(fiber)
            )
        }
        guard let macros = perServingMacros else { return nil }
        return DashboardTotals(
            calories: macros.calories * servings,
            protein: macros.protein * servings,
            carbs: macros.carbs * servings,
            fat: macros.fat * servings,
            fiber: macros.fiber * servings
        )
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    LedgerSheetTopBar(onClose: { dismiss() })
                        .padding(.top, 8)
                    LedgerFigureHeadline(
                        eyebrow: LedgerDateFormat.weekdayDayMonth(entryDate),
                        title: entry.displayName,
                        imageUrl: imageUrl,
                        totals: totals,
                        caption: servings == 1 ? nil : L10n.nutritionTotal(MacroFormat.servings(servings))
                    )
                    EntryEditInputs(
                        servings: $servings,
                        mealType: $mealType,
                        mealTypes: mealTypes,
                        entryDate: $entryDate,
                        eatenTime: $eatenTime,
                        servingSizeText: servingSizeText,
                        isEstimated: recipeServingAmount?.isEstimated == true
                    )
                    if isQuickEntry {
                        // The fields are per serving; the figure above shows what
                        // the picked serving count adds up to.
                        MacroInputSection(
                            title: L10n.nutritionPerServing,
                            // Says why Save is disabled rather than leaving it inert.
                            footer: canSave ? nil : L10n.caloriesRequired,
                            calories: $calories,
                            protein: $protein,
                            carbs: $carbs,
                            fat: $fat,
                            fiber: $fiber
                        )
                        AdditionalNutrientSection(values: $additionalValues, visibleNutrientKeys: visibleNutrientKeys)
                    }
                    LedgerTextAreaSection(L10n.notes, text: $notes)
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .keyboardDismissable()
            .ledgerScreenBackground()
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.save) {
                        Task { await save() }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(isSaving || !canSave)
                }
            }
            .navigationTitle(L10n.editEntry)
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
        .presentationDragIndicator(.visible)
        .task { loadVisibleNutrients() }
        .task { await loadRecipe() }
    }

    private func quickTotal(_ text: String) -> Double {
        (Double.parseUserInput(text) ?? 0) * servings
    }

    /// The list endpoint caches recipes without their ingredients, so a recipe with
    /// no cooked weight needs its detail once before an amount can be worked out.
    /// A failed load leaves the row out; `ErrorReporter.capture` drops the
    /// offline and transient cases.
    private func loadRecipe() async {
        guard let recipeId = entry.recipeId else { return }
        let cached = recipeRepository.recipe(id: recipeId)
        recipe = cached
        guard (cached?.cookedWeight ?? 0) <= 0, (cached?.ingredients ?? []).isEmpty else { return }
        do {
            try await recipeRepository.refreshRecipe(id: recipeId)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "EntryEditSheet.loadRecipe", "recipeId": recipeId])
            return
        }
        recipe = recipeRepository.recipe(id: recipeId)
    }

    private func loadVisibleNutrients() {
        let nutrients = preferencesRepository.preferences()?.visibleNutrients ?? []
        visibleNutrientKeys = nutrients.isEmpty ? nil : Set(nutrients)
    }

    private func save() async {
        guard canSave else { return }
        isSaving = true
        var update = EntryUpdate(
            mealType: mealType, servings: servings, date: entryDate.isoDateString, eatenAt: eatenAtString()
        )
        // Always sent, never omitted: an emptied note has to reach the server as
        // an explicit null or the old text survives the edit.
        let trimmedNotes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        let storedNotes: String? = trimmedNotes.isEmpty ? nil : trimmedNotes
        update.notes = .some(storedNotes)
        if isQuickEntry {
            update.quickCalories = .some(Double.parseUserInput(calories))
            update.quickProtein = .some(Double.parseUserInput(protein))
            update.quickCarbs = .some(Double.parseUserInput(carbs))
            update.quickFat = .some(Double.parseUserInput(fat))
            update.quickFiber = .some(Double.parseUserInput(fiber))
            let parsed = additionalValues.compactMapValues { Double.parseUserInput($0) }
            let storedNutrients: [String: Double]? = parsed.isEmpty ? nil : parsed
            update.quickNutrients = .some(storedNutrients)
        }
        do {
            let updated = try await entryRepository.updateEntry(id: entry.id, update)
            onSaved(updated)
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
        isSaving = false
    }

    /// The picked time-of-day on the picked entry date, as the UTC ISO-8601
    /// `eatenAt` wire value. `nil` (eaten time left unchanged) only if the
    /// components can't be combined.
    private func eatenAtString() -> String? {
        DateFormatting.eatenAtString(time: eatenTime, on: entryDate)
    }
}

/// Meal, servings, the amount they make, date and time of the edited entry.
private struct EntryEditInputs: View {
    @Binding var servings: Double
    @Binding var mealType: String
    let mealTypes: [String]
    @Binding var entryDate: Date
    @Binding var eatenTime: Date
    let servingSizeText: String?
    let isEstimated: Bool

    var body: some View {
        LedgerFormSection(L10n.ledgerEntryGroup) {
            LedgerMenuRow(L10n.meal, selection: $mealType, options: mealTypes) { L10n.mealName($0) }
            ServingsField(servings: $servings)
                .ledgerType(.bodyDense)
                .padding(.vertical, 6)
                .frame(minHeight: Ledger.Metric.fieldHeight)
                .ledgerDivider()
            if let servingSizeText {
                VStack(alignment: .leading, spacing: 0) {
                    LedgerRow(label: L10n.servingSize, value: servingSizeText, showsDivider: !isEstimated)
                    if isEstimated {
                        LedgerFormNote(L10n.servingSizeEstimated)
                            .padding(.bottom, 10)
                            .ledgerDivider()
                    }
                }
                .accessibilityElement(children: .combine)
            }
            LedgerFormDateRow(L10n.date, selection: $entryDate, in: DateFormatting.entryDateRange)
            VStack(spacing: 0) {
                TimePickerRow(L10n.time, selection: $eatenTime)
            }
            .ledgerType(.bodyDense)
            .padding(.vertical, 2)
            .ledgerDivider()
        }
    }
}
