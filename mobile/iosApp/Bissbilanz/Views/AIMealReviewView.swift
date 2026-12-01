import SwiftUI

/// Where a review was opened from a queued `AiTask` rather than the live
/// `AIMealSheet` flow — an `AiTaskProcessor` review-first result the user is
/// confirming from `AiTasksView`'s "Ready to review" row. Carries what
/// `logAll()` needs to complete the task on confirm: `pendingFoods` resolves
/// an item's synthetic `matchedFoodId` (see `AiTaskProcessor.pendingFoodKey`)
/// to the `FoodCreate` to build on confirm, and `source` becomes the
/// completion's `processedBy`.
struct AiTaskReviewContext {
    let taskId: String
    let pendingFoods: [String: FoodCreate]
    let source: MealEstimateSource
    /// The task's server `updatedAt` as last known (see `AiTasksView`, which
    /// only offers a draft for review while its task is still confirmed
    /// pending) — carried as the completion's last-write-wins guard, so a
    /// task edited elsewhere while the user was reviewing this draft loses
    /// the race instead of being silently completed over. See
    /// `SyncManager.execute` for what happens when that guard fires.
    let clientEditedAt: String?
}

/// Editable review of an estimate before logging — either a live
/// `AIMealSheet` estimate (pushed within that sheet's stack, Back returns to
/// the form) or an `AiTaskProcessor` review-first result opened from
/// `AiTasksView` (`taskContext` set). Matched items log against the matched
/// food (by servings, falling back to a grams/serving size conversion); a
/// `taskContext` item pending its own not-yet-created food is created on
/// confirm; everything else logs as a quick entry with the AI's macro
/// estimate. `onLogged` reports how many items were logged so the presenting
/// screen can show its own toast and tear this view down.
struct AIMealReviewView: View {
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(SyncManager.self) private var syncManager

    let estimate: MealEstimate
    let date: String
    let mealType: String
    var eatenAt: String?
    var taskContext: AiTaskReviewContext?
    var onLogged: (Int) -> Void = { _ in }

    @State private var items: [EditableItem] = []
    @State private var isLogging = false
    @State private var errorMessage: String?

    fileprivate struct EditableItem: Identifiable {
        let id = UUID()
        var isIncluded: Bool
        var name: String
        var matchedFood: Food?
        /// Set instead of `matchedFood` for a `taskContext` item
        /// `AiTaskProcessor` identified (a label or link match) but has not
        /// created yet — created on confirm, in `logItem`.
        var pendingFoodCreate: FoodCreate?
        let quantityDescription: String
        let grams: Double?
        let servings: Double?
        var calories: String
        var protein: String
        var carbs: String
        var fat: String
        var fiber: String
        let confidence: Double
        /// Findings from generation time that cannot be recomputed from the
        /// editable fields (a recalculation, a probable duplicate); the
        /// plausibility of the numbers themselves is re-checked live in
        /// `displayedWarnings(for:)` as the user edits them.
        let estimateNotes: [MealEstimateWarning]
    }

    private var includedCount: Int {
        items.filter(\.isIncluded).count
    }

    var body: some View {
        ScrollView {
            if items.isEmpty {
                LedgerEmptyState(title: L10n.aiMealNoItemsFound)
                    .padding(.horizontal, Ledger.Metric.screenPadding)
                    .padding(.top, 12)
            } else {
                VStack(alignment: .leading, spacing: 28) {
                    AIMealReviewNotes(source: estimate.source)
                    ForEach($items) { $item in
                        AIMealReviewItemView(
                            item: $item,
                            number: (items.firstIndex(where: { $0.id == item.id }) ?? 0) + 1,
                            warnings: displayedWarnings(for: item)
                        )
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 12)
                .padding(.bottom, 24)
            }
        }
        .keyboardDismissable()
        .ledgerScreenBackground()
        .safeAreaInset(edge: .bottom) {
            if !items.isEmpty {
                LedgerBottomBar {
                    Button(L10n.aiMealLogItems(includedCount)) {
                        Task { await logAll() }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(includedCount == 0 || isLogging)
                }
            }
        }
        .navigationTitle(L10n.aiMealReviewTitle)
        .navigationBarTitleDisplayMode(.inline)
        .alert(
            L10n.error,
            isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
        ) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
        .onAppear { populateItemsIfNeeded() }
    }

    /// The estimate-time warnings that stay on screen however the numbers are
    /// edited; every other kind is re-derived live.
    private static let persistedNotes: Set<MealEstimateWarning> = [.caloriesRecalculated, .duplicatesListedIngredients]

    /// What to flag under an item right now: the sanity checks re-run on the
    /// numbers as currently typed (so the warning goes away once the user fixes
    /// them), plus the notes recorded when the estimate was made. An item
    /// logged from a food in the database never uses the estimated numbers, so
    /// those are not second-guessed.
    private func displayedWarnings(for item: EditableItem) -> [MealEstimateWarning] {
        var warnings: [MealEstimateWarning] = []
        if item.matchedFood == nil, item.pendingFoodCreate == nil {
            warnings = MealEstimateValidator.warnings(
                name: item.name,
                grams: item.grams,
                calories: Double.parseUserInput(item.calories),
                protein: Double.parseUserInput(item.protein),
                carbs: Double.parseUserInput(item.carbs),
                fat: Double.parseUserInput(item.fat),
                fiber: Double.parseUserInput(item.fiber)
            )
        }
        for note in item.estimateNotes where !warnings.contains(note) {
            warnings.append(note)
        }
        return warnings
    }

    private func populateItemsIfNeeded() {
        guard items.isEmpty else { return }
        items = estimate.items.map { item in
            let pendingFoodCreate = item.matchedFoodId.flatMap { taskContext?.pendingFoods[$0] }
            let notes = (item.warnings ?? []).filter { Self.persistedNotes.contains($0) }
            return EditableItem(
                // A probable duplicate of the ingredients listed with it starts
                // switched off; one tap on its toggle brings it back.
                isIncluded: !notes.contains(.duplicatesListedIngredients),
                name: item.name,
                matchedFood: pendingFoodCreate == nil ? item.matchedFoodId.flatMap { foodRepository.food(id: $0) } : nil,
                pendingFoodCreate: pendingFoodCreate,
                quantityDescription: item.quantityDescription,
                grams: item.grams,
                servings: item.servings,
                calories: Self.formatted(item.calories),
                protein: Self.formatted(item.protein),
                carbs: Self.formatted(item.carbs),
                fat: Self.formatted(item.fat),
                fiber: Self.formatted(item.fiber),
                confidence: item.confidence,
                estimateNotes: notes
            )
        }
    }

    private static func formatted(_ value: Double?) -> String {
        guard let value else { return "" }
        return MacroFormat.kcal(value)
    }

    private func logAll() async {
        isLogging = true
        errorMessage = nil
        var loggedCount = 0
        var localEntryIds: [String] = []
        var loggedItems: [EditableItem] = []
        for item in items where item.isIncluded {
            do {
                localEntryIds.append(try await logItem(item))
                loggedItems.append(item)
                loggedCount += 1
            } catch {
                // Keep logging the remaining items; surface a single error if
                // nothing at all made it through.
                ErrorReporter.captureWarning("AI meal review item log failed", context: ["reason": ErrorReporter.reason(for: error)])
            }
        }
        isLogging = false
        if loggedCount > 0 {
            if let taskContext {
                syncManager.enqueue(.completeAiTask(
                    taskId: taskContext.taskId,
                    localEntryIds: localEntryIds,
                    resultSummary: Self.summaryText(for: loggedItems),
                    processedBy: AiTaskProcessor.processedBy(for: taskContext.source),
                    clientEditedAt: taskContext.clientEditedAt
                ))
            }
            onLogged(loggedCount)
        } else {
            errorMessage = L10n.failedToLog
        }
    }

    /// Returns the local id of the entry it created, so `logAll` can complete
    /// the `taskContext` task once every included item has logged.
    @discardableResult
    private func logItem(_ item: EditableItem) async throws -> String {
        if let pendingFoodCreate = item.pendingFoodCreate {
            let food = try await foodRepository.createFood(pendingFoodCreate)
            let entry = EntryCreate(
                foodId: food.id, mealType: mealType, servings: item.servings ?? 1, date: date, eatenAt: eatenAt
            )
            return try await entryRepository.createEntry(entry, food: food).id
        }

        if let food = item.matchedFood, let servings = resolvedServings(for: item, food: food) {
            let entry = EntryCreate(foodId: food.id, mealType: mealType, servings: servings, date: date, eatenAt: eatenAt)
            return try await entryRepository.createEntry(entry, food: food).id
        }

        let entry = EntryCreate(
            mealType: mealType,
            servings: 1,
            date: date,
            quickName: item.name,
            quickCalories: Double.parseUserInput(item.calories),
            quickProtein: Double.parseUserInput(item.protein),
            quickCarbs: Double.parseUserInput(item.carbs),
            quickFat: Double.parseUserInput(item.fat),
            quickFiber: Double.parseUserInput(item.fiber),
            eatenAt: eatenAt
        )
        return try await entryRepository.createEntry(entry).id
    }

    /// e.g. "Logged egg, toast (≈420 kcal)" — mirrors
    /// `AiTaskProcessor.summarize(items:)`, but over the post-edit
    /// `EditableItem` values the user actually confirmed rather than the raw
    /// estimate.
    private static func summaryText(for items: [EditableItem]) -> String {
        let joined = items.map(\.name).joined(separator: ", ")
        let totalCalories = items.reduce(0.0) { $0 + (Double.parseUserInput($1.calories) ?? 0) }
        return L10n.aiTaskProcessorResultSummary(joined, Int(totalCalories.rounded()))
    }

    /// Prefers the LLM's own serving count; otherwise converts an estimated
    /// gram amount using the matched food's serving size, but only when that
    /// food's serving unit is grams (a serving in ml/cup/etc can't be derived
    /// from a gram estimate). Returns `nil` when neither is usable, so the
    /// caller falls back to a quick entry with the AI's macro estimate.
    private func resolvedServings(for item: EditableItem, food: Food) -> Double? {
        if let servings = item.servings {
            return servings
        }
        if let grams = item.grams, food.servingUnit == .g, food.servingSize > 0 {
            return grams / food.servingSize
        }
        return nil
    }
}

/// The reminder that the numbers are an estimate, and where it was made.
private struct AIMealReviewNotes: View {
    let source: MealEstimateSource

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            LedgerFormNote(L10n.aiMealDisclaimer, systemImage: "sparkles")
            if source == .privateCloudCompute {
                LedgerFormNote(L10n.aiMealPrivateCloudDisclaimer, systemImage: "cloud")
            }
        }
    }
}

/// One estimated item as a ledger group: its portion as the header, the name
/// with the include switch, what the estimate matched or flagged, then the
/// editable macros. Switched off, the group fades and is not logged.
private struct AIMealReviewItemView: View {
    @Binding var item: AIMealReviewView.EditableItem
    let number: Int
    let warnings: [MealEstimateWarning]

    private var title: String {
        item.quantityDescription.isEmpty ? L10n.ledgerItemNumber(number) : item.quantityDescription
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(title)
            HStack(spacing: 12) {
                TextField(L10n.name, text: $item.name, prompt: ledgerPrompt(L10n.name))
                    .ledgerOutlinedField()
                Toggle("", isOn: $item.isIncluded)
                    .labelsHidden()
                    .accessibilityLabel(L10n.aiMealIncludeItem(item.name))
            }
            .padding(.top, 12)
            AIMealReviewItemStatus(item: item, warnings: warnings)
                .padding(.top, 10)
                .padding(.bottom, 4)
            NutrientInputField(label: L10n.calories, text: $item.calories, unit: "kcal")
            NutrientInputField(label: L10n.protein, text: $item.protein, unit: "g")
            NutrientInputField(label: L10n.carbs, text: $item.carbs, unit: "g")
            NutrientInputField(label: L10n.fat, text: $item.fat, unit: "g")
            NutrientInputField(label: L10n.fiber, text: $item.fiber, unit: "g")
        }
        .opacity(item.isIncluded ? 1 : 0.5)
    }
}

/// What the estimate found out about an item: the food it matched or the one
/// it will create, low confidence, and the plausibility warnings.
private struct AIMealReviewItemStatus: View {
    let item: AIMealReviewView.EditableItem
    let warnings: [MealEstimateWarning]

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let matchedFood = item.matchedFood {
                LedgerFormNote(
                    L10n.aiMealMatched(matchedFood.name),
                    tint: Ledger.positive,
                    systemImage: "checkmark.circle.fill"
                )
            } else if item.pendingFoodCreate != nil {
                LedgerFormNote(L10n.aiTaskProcessorNewFoodBadge, tint: Ledger.accent, systemImage: "plus.circle.fill")
            }
            if item.confidence < 0.5 {
                LedgerFormNote(L10n.aiMealLowConfidence, tint: Ledger.warning, systemImage: "exclamationmark.triangle")
            }
            ForEach(warnings, id: \.self) { warning in
                LedgerFormNote(
                    L10n.aiMealWarning(warning),
                    tint: warning.isBlocking ? Ledger.warning : Ledger.secondary,
                    systemImage: warning.isBlocking ? "exclamationmark.triangle.fill" : "info.circle"
                )
            }
        }
    }
}
