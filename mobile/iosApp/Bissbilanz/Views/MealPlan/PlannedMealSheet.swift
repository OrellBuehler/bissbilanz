import SwiftData
import SwiftUI

/// One planned meal: its day, meal, servings, people and what is cooked, with
/// logging, swapping, the leftovers and removing. Changes are saved on "Done".
struct PlannedMealSheet: View {
    @Environment(MealPlanRepository.self) private var repository
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss

    let meal: PlannedMeal

    @State private var day: Date
    @State private var mealType: String
    @State private var servings: Double
    @State private var people: Int
    /// Nil until the user turns the cooked stepper.
    @State private var cooked: Double?
    @State private var mealTypes = WidgetSnapshotWriter.standardMealTypes
    @State private var planRequest: PlanRequest?
    /// The plan's revision when the planning sheet opened, to tell a choice from a cancel.
    @State private var revisionBeforePlanning = 0
    @State private var showQuickEntry = false
    @State private var isLogging = false
    @State private var errorMessage: String?

    init(meal: PlannedMeal) {
        self.meal = meal
        _day = State(initialValue: DateFormatting.date(from: meal.date) ?? Date())
        _mealType = State(initialValue: meal.mealType)
        _servings = State(initialValue: meal.servings)
        _people = State(initialValue: meal.people)
    }

    private var around: [PlannedMeal] {
        repository.mealsAround(meal.date)
    }

    private var eaten: Double {
        MealPlanText.eaten(of: meal, servings: servings, people: people, meals: around)
    }

    private var cookedShown: Double {
        max(cooked ?? meal.cookedServings ?? 0, eaten)
    }

    private var showsCooked: Bool {
        meal.quickName == nil && meal.leftoverOfId == nil
    }

    private var rest: Double {
        MealPlanText.rest(meal, meals: around)
    }

    private var canLog: Bool {
        !meal.logged && day.isoDateString <= DateFormatting.today
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    LedgerSheetTopBar(onClose: { dismiss() }) {
                        Button(L10n.done) {
                            if save() { dismiss() }
                        }
                        .buttonStyle(.ledgerTertiary)
                    }
                    .padding(.top, 8)
                    PlannedMealHeadline(meal: meal, servings: servings)
                    VStack(alignment: .leading, spacing: 0) {
                        LedgerDateRow(L10n.mealPlanDay, selection: $day)
                        LedgerChoiceRow(L10n.meal, selection: $mealType, options: mealTypes) { L10n.mealName($0) }
                        PlannedStepperRow(
                            label: L10n.mealPlanYourServings, value: servings, range: 0.5 ... 100, step: 0.5
                        ) { servings = $0 }
                        PlannedStepperRow(label: L10n.mealPlanPeople, value: Double(people), range: 1 ... 50, step: 1) {
                            people = Int($0)
                        }
                        if showsCooked {
                            PlannedStepperRow(
                                label: L10n.mealPlanCooked, value: cookedShown, range: eaten ... max(eaten, 100),
                                step: 0.5
                            ) { cooked = $0 }
                        }
                    }
                    VStack(alignment: .leading, spacing: 0) {
                        actionRows
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .ledgerScreenBackground()
            .safeAreaInset(edge: .bottom) {
                if canLog {
                    LedgerBottomBar {
                        Button(L10n.mealPlanLogNow) {
                            Task { await logNow() }
                        }
                        .buttonStyle(.ledgerPrimaryWide)
                        .controlSize(.large)
                        .disabled(isLogging)
                    }
                }
            }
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
        .task {
            var types = WidgetSnapshotWriter.mealTypes(context: modelContext)
            if !types.contains(mealType) { types.append(mealType) }
            mealTypes = types
        }
        .sheet(item: $planRequest, onDismiss: {
            if repository.revision != revisionBeforePlanning { dismiss() }
        }) { request in
            NavigationStack {
                FoodSearchView(date: request.date, initialMealType: request.mealType, plan: request)
            }
            .ledgerSheet()
        }
        .sheet(isPresented: $showQuickEntry) {
            QuickEntrySheet(
                date: day.isoDateString, initialName: meal.name, initialMealType: mealType, plannedMealId: meal.id
            ) {
                dismiss()
            }
            .ledgerSheet()
        }
    }

    @ViewBuilder private var actionRows: some View {
        Button {
            guard save() else { return }
            revisionBeforePlanning = repository.revision
            planRequest = PlanRequest(date: day.isoDateString, mealType: mealType, swapMealId: meal.id)
        } label: {
            PlannedActionLabel(title: L10n.mealPlanSwap, systemImage: "arrow.left.arrow.right")
        }
        .buttonStyle(.ledgerPress)
        if rest > 0 {
            Button {
                guard save() else { return }
                revisionBeforePlanning = repository.revision
                planRequest = PlanRequest(
                    date: MealPlanRepository.shifted(day.isoDateString, by: 1), mealType: mealType
                )
            } label: {
                PlannedActionLabel(title: L10n.mealPlanPlanLeftovers, systemImage: "takeoutbag.and.cup.and.straw")
            }
            .buttonStyle(.ledgerPress)
        }
        if let recipeId = meal.recipeId {
            NavigationLink {
                RecipeDetailView(recipeId: recipeId)
            } label: {
                PlannedActionLabel(title: L10n.mealPlanOpenRecipe, systemImage: "book")
            }
            .buttonStyle(.ledgerPress)
        }
        if let foodId = meal.foodId {
            NavigationLink {
                FoodDetailView(foodId: foodId)
            } label: {
                PlannedActionLabel(title: L10n.mealPlanOpenFood, systemImage: "fork.knife")
            }
            .buttonStyle(.ledgerPress)
        }
        Button(role: .destructive) {
            repository.delete(id: meal.id)
            dismiss()
        } label: {
            PlannedActionLabel(title: L10n.mealPlanRemove, systemImage: "trash", tint: Ledger.destructive)
        }
        .buttonStyle(.ledgerPress)
    }

    /// Writes what was changed; false when it could not be saved.
    private func save() -> Bool {
        var update = PlannedMealUpdate()
        var changed = false
        if day.isoDateString != meal.date {
            update.date = day.isoDateString
            changed = true
        }
        if mealType != meal.mealType {
            update.mealType = mealType
            changed = true
        }
        if abs(servings - meal.servings) > 0.001 {
            update.servings = servings
            changed = true
        }
        if people != meal.people {
            update.people = people
            changed = true
        }
        if showsCooked {
            let stored: Double? = cookedShown > eaten + 0.001 ? cookedShown : nil
            if stored != meal.cookedServings {
                update.cookedServings = .some(stored)
                changed = true
            }
        }
        guard changed else { return true }
        do {
            try repository.update(id: meal.id, update)
            return true
        } catch {
            ErrorReporter.capture(error, context: ["operation": "PlannedMealSheet.save"])
            errorMessage = L10n.mealPlanSaveFailed
            return false
        }
    }

    private func logNow() async {
        guard !isLogging, save() else { return }
        isLogging = true
        defer { isLogging = false }
        do {
            let current = repository.meal(id: meal.id) ?? meal
            let logged = try await PlannedMealLogger.log(
                current, entries: entryRepository, foods: foodRepository, recipes: recipeRepository
            )
            if logged {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                dismiss()
            } else {
                showQuickEntry = true
            }
        } catch {
            ErrorReporter.capture(error, context: ["operation": "PlannedMealSheet.logNow"])
            errorMessage = L10n.failedToLog
        }
    }
}

private struct PlannedMealHeadline: View {
    let meal: PlannedMeal
    let servings: Double

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            LedgerTitle(meal.name)
            if let calories = meal.calories {
                LedgerHeroNumber(value: MacroFormat.kcal(calories * servings), unit: "kcal", type: .figure)
            }
        }
    }
}

private struct PlannedStepperRow: View {
    let label: String
    let value: Double
    let range: ClosedRange<Double>
    let step: Double
    let onChange: (Double) -> Void

    var body: some View {
        LedgerFormRow(label) {
            LedgerStepper(
                value: MealPlanText.servings(value),
                accessibilityLabel: label,
                accessibilityValue: MealPlanText.servings(value),
                canDecrement: value > range.lowerBound + 0.001,
                canIncrement: value < range.upperBound - 0.001,
                onDecrement: { onChange(max(value - step, range.lowerBound)) },
                onIncrement: { onChange(min(value + step, range.upperBound)) }
            )
        }
    }
}

private struct PlannedActionLabel: View {
    let title: String
    let systemImage: String
    var tint: Color = Ledger.ink

    var body: some View {
        LedgerRowFrame {
            HStack(spacing: 10) {
                Image(systemName: systemImage)
                    .font(.ledger(.subheadline, weight: .semibold))
                    .frame(minWidth: 18)
                    .accessibilityHidden(true)
                Text(title)
                    .ledgerType(.bodyDense)
                Spacer(minLength: 0)
            }
            .foregroundStyle(tint)
        }
    }
}
