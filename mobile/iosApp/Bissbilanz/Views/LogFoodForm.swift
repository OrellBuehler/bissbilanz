import SwiftData
import SwiftUI

/// Presentation wrapper for `LogFoodForm`: supplies the `NavigationStack` a
/// flat sheet needs, and makes the form draw its own header with Close.
/// Flows that push the form into their own stack (the barcode scanner) use
/// `LogFoodForm` directly.
struct LogFoodSheet: View {
    @Environment(\.dismiss) private var dismiss

    let food: Food
    let date: String
    /// Fired after a successful log, once this sheet has dismissed itself —
    /// lets a presenting flow (e.g. the barcode scanner) collapse its own
    /// sheet stack instead of leaving the user on an intermediate screen.
    var onLogged: (() -> Void)?
    var showsDetailsLink = false

    init(food: Food, date: String, showsDetailsLink: Bool = false, onLogged: (() -> Void)? = nil) {
        self.food = food
        self.date = date
        self.showsDetailsLink = showsDetailsLink
        self.onLogged = onLogged
    }

    var body: some View {
        NavigationStack {
            LogFoodForm(food: food, date: date, showsDetailsLink: showsDetailsLink, onFoodRemoved: { dismiss() }) {
                dismiss()
                onLogged?()
            }
            .closable { dismiss() }
        }
    }
}

/// Bare log form: no `NavigationStack`, and it never dismisses itself —
/// `@Environment(\.dismiss)` pops when pushed and dismisses when presented, so
/// the enclosing container decides what happens after `onLogged` and one body
/// stays correct in both modes.
///
/// Laid out as a ledger: the food's calorie figure and macro columns for the
/// picked amount first, then the entry's inputs (meal, servings, date, time),
/// the note, and the food's nutrient groups; "Log to <meal>" sits in the
/// bottom bar. Pushed, it keeps the navigation bar; as a sheet root
/// (`closable`) it draws Close and its actions itself.
struct LogFoodForm: View {
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(AppModeManager.self) private var appMode
    @Environment(\.modelContext) private var modelContext

    /// State, not a constant: the editor and the food's page, both reachable
    /// from here, can change the food while it is being logged.
    @State private var food: Food
    /// Fired after a successful log; the enclosing flow dismisses (or pops)
    /// from here.
    var onLogged: () -> Void
    /// The food was deleted, or merged into another one, on its page: there is
    /// nothing left to log or edit, so the enclosing flow closes this form.
    var onFoodRemoved: (() -> Void)?
    /// Offers the food's editor and a link through to its detail page. Only
    /// for flows that reach this form without passing the detail page on the
    /// way in — the detail page has its own Edit and presents this form
    /// itself, so linking back from there would let the two stack on each
    /// other indefinitely.
    var showsDetailsLink = false
    /// Set by `LogFoodSheet`: the form is the root of a sheet, hides the
    /// navigation bar and puts Close in its own top line.
    private var onClose: (() -> Void)?

    @State private var logDate: Date
    @State private var servings: Double = 1.0
    @State private var mealType: String
    /// The same list the watch offers, learned from the log rather than
    /// hardcoded. A custom meal type created on the web was visible on the
    /// phone (entries carry it, `MealGrouping` renders it) and pickable on the
    /// watch, but could not be chosen when logging here. Seeded with the
    /// standard set so the picker is never momentarily empty.
    @State private var mealTypes = WidgetSnapshotWriter.standardMealTypes
    @State private var eatenTime = Date()
    @State private var notes = ""
    @State private var isLogging = false
    @State private var showShareSheet = false
    @State private var editingFood: Food?
    @State private var hasAppeared = false
    @State private var errorMessage: String?

    init(
        food: Food,
        date: String,
        showsDetailsLink: Bool = false,
        onFoodRemoved: (() -> Void)? = nil,
        onLogged: @escaping () -> Void = {}
    ) {
        _food = State(initialValue: food)
        self.onLogged = onLogged
        self.onFoodRemoved = onFoodRemoved
        self.showsDetailsLink = showsDetailsLink
        _logDate = State(initialValue: DateFormatting.date(from: date) ?? Date())
        // The quick-log path picks the meal from the clock; this form defaulted
        // to "Lunch" regardless, so the two disagreed about the meal at 8 a.m.
        _mealType = State(initialValue: MealTiming.mealForCurrentTime())
    }

    /// The form as the root of a sheet: Close in its own top line instead of
    /// the navigation bar.
    func closable(_ action: @escaping () -> Void) -> LogFoodForm {
        var form = self
        form.onClose = action
        return form
    }

    /// A food that hasn't synced yet has a `temp_` id the server can't export;
    /// on-device export works off the local store whatever the id looks like.
    private var canShare: Bool { appMode.isLocal || !LocalStore.isTempId(food.id) }

    private var storedFood: Food { foodRepository.food(id: food.id) ?? food }

    /// Loaded once in `.task` rather than computed in `body`: it reads the
    /// store, and `body` re-evaluates on every servings tick.
    private func loadMealTypes() {
        var types = WidgetSnapshotWriter.mealTypes(context: modelContext)
        // The current selection may predate the window the list is learned
        // from; a picker whose selection isn't among its options renders blank.
        if !types.contains(mealType) {
            types.append(mealType)
        }
        mealTypes = types
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if let onClose {
                    LedgerSheetTopBar(onClose: onClose) {
                        actions
                    }
                    .padding(.top, 8)
                }
                LogFoodHeadline(food: food, servings: servings)
                LogFoodInputs(
                    food: food,
                    servings: $servings,
                    mealType: $mealType,
                    mealTypes: mealTypes,
                    logDate: $logDate,
                    eatenTime: $eatenTime
                )
                LedgerTextAreaSection(L10n.notes, text: $notes)
                LogFoodNutrients(food: food, servings: servings)
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, onClose == nil ? 12 : 0)
            .padding(.bottom, 24)
        }
        .keyboardDismissable()
        .ledgerScreenBackground()
        .safeAreaInset(edge: .bottom) {
            LedgerBottomBar {
                ServingsField(servings: $servings)
                Button(L10n.ledgerLogToMeal(L10n.mealName(mealType))) {
                    Task { await logFood() }
                }
                .buttonStyle(.ledgerPrimaryWide)
                .controlSize(.large)
                .disabled(isLogging)
            }
        }
        .task { loadMealTypes() }
        .onAppear {
            // Back from the food's page, where it may have been edited.
            if hasAppeared { food = storedFood }
            hasAppeared = true
        }
        .navigationTitle(L10n.logFood)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(onClose == nil ? .automatic : .hidden, for: .navigationBar)
        // Pushed (the scanner's log step): the system back button stays, the
        // actions sit in the bar.
        .ledgerToolbarActions {
            if onClose == nil {
                actions
            }
        }
        .sheet(isPresented: $showShareSheet) {
            FoodPackageExportView(foodIds: [food.id])
                .ledgerSheet()
        }
        .sheet(item: $editingFood) { stored in
            FoodEditSheet(food: stored) { food = $0 }
                .ledgerSheet()
        }
        .alert(
            L10n.error,
            isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
        ) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
    }

    /// Logging is the fast path, but correcting the food (a wrong serving size
    /// from the barcode lookup) and its full detail stay one tap away. Saving
    /// the correction comes back to this form; logging from the detail page
    /// completes this flow the same way logging here does.
    private var actions: some View {
        LogFoodActions(
            food: food,
            showsDetailsLink: showsDetailsLink,
            canShare: canShare,
            onLogged: onLogged,
            onFoodRemoved: onFoodRemoved,
            onShare: { showShareSheet = true },
            onEdit: { editingFood = storedFood }
        )
    }

    private func logFood() async {
        isLogging = true
        let trimmedNotes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        let entry = EntryCreate(
            foodId: food.id,
            mealType: mealType,
            servings: servings,
            date: logDate.isoDateString,
            notes: trimmedNotes.isEmpty ? nil : trimmedNotes,
            eatenAt: eatenAtString()
        )
        do {
            try await entryRepository.createEntry(entry, food: food)
            onLogged()
        } catch {
            errorMessage = error.localizedDescription
        }
        isLogging = false
    }

    /// The picked time-of-day on the picked log date, as the UTC ISO-8601
    /// `eatenAt` wire value. `nil` (log time falls back to `createdAt`) only if
    /// the components can't be combined.
    private func eatenAtString() -> String? {
        DateFormatting.eatenAtString(time: eatenTime, on: logDate)
    }
}

/// The detail link, share and edit buttons of the log form, as 44-point icons.
private struct LogFoodActions: View {
    let food: Food
    let showsDetailsLink: Bool
    let canShare: Bool
    let onLogged: () -> Void
    let onFoodRemoved: (() -> Void)?
    let onShare: () -> Void
    let onEdit: () -> Void

    var body: some View {
        HStack(spacing: 2) {
            if showsDetailsLink {
                NavigationLink {
                    FoodDetailView(
                        foodId: food.id,
                        onLogged: onLogged,
                        initialFood: food,
                        onRemoved: onFoodRemoved
                    )
                } label: {
                    LedgerIconGlyph(systemImage: "info.circle")
                }
                .buttonStyle(.ledgerPress)
                .accessibilityLabel(L10n.details)
            }
            if canShare {
                LedgerIconButton(
                    systemImage: "square.and.arrow.up",
                    accessibilityLabel: L10n.foodPackageShare,
                    action: onShare
                )
            }
            if showsDetailsLink {
                LedgerIconButton(
                    systemImage: "pencil",
                    accessibilityLabel: L10n.editFood,
                    action: onEdit
                )
            }
        }
    }
}

/// Brand and the picked amount as eyebrow, the food's name, its photo, and
/// the calories and macros for the picked servings.
private struct LogFoodHeadline: View {
    let food: Food
    let servings: Double

    private var eyebrow: String {
        let amount = "\(MacroFormat.nutrient(food.servingSize * servings)) \(food.servingUnit.displayName)"
        return [food.brand, amount]
            .compactMap { $0 }
            .filter { !$0.isEmpty }
            .joined(separator: " \u{00B7} ")
    }

    var body: some View {
        LedgerFigureHeadline(
            eyebrow: eyebrow,
            title: food.name,
            imageUrl: food.imageUrl,
            totals: DashboardTotals(
                calories: food.calories * servings,
                protein: food.protein * servings,
                carbs: food.carbs * servings,
                fat: food.fat * servings,
                fiber: food.fiber * servings
            )
        )
    }
}

/// Meal, the amount the servings make (the stepper is in the bottom bar),
/// date and time.
private struct LogFoodInputs: View {
    let food: Food
    @Binding var servings: Double
    @Binding var mealType: String
    let mealTypes: [String]
    @Binding var logDate: Date
    @Binding var eatenTime: Date

    /// "2 × 100 g = 200 g" — without the total there is no way to tell what a
    /// multiplier actually amounts to.
    private var servingSizeText: String {
        let count = MacroFormat.servings(servings)
        let unit = food.servingUnit.displayName
        let perServing = "\(MacroFormat.nutrient(food.servingSize)) \(unit)"
        let total = "\(MacroFormat.nutrient(food.servingSize * servings)) \(unit)"
        return "\(count) \u{00D7} \(perServing) = \(total)"
    }

    var body: some View {
        LedgerFormSection(L10n.ledgerEntryGroup) {
            LedgerChoiceRow(L10n.meal, selection: $mealType, options: mealTypes) { L10n.mealName($0) }
            LedgerValueRow(label: L10n.servingSize, value: servingSizeText)
            LedgerDateRow(L10n.date, selection: $logDate)
            LedgerTimeRow(L10n.time, selection: $eatenTime)
        }
    }
}

/// The food's extended nutrients scaled to the picked servings, group by
/// group, and its quality block — the same ledgers as the food detail.
private struct LogFoodNutrients: View {
    let food: Food
    let servings: Double

    private func scaled(_ nutrients: [(String, Double, String)]) -> [(String, Double, String)] {
        nutrients.map { ($0.0, $0.1 * servings, $0.2) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Ledger.Metric.sectionGap + 4) {
            FoodNutrientLedger(title: L10n.fatBreakdown, nutrients: scaled(food.fatBreakdownNutrients))
            FoodNutrientLedger(title: L10n.sugarsCarbs, nutrients: scaled(food.sugarCarbNutrients))
            FoodNutrientLedger(title: L10n.minerals, nutrients: scaled(food.mineralNutrients))
            FoodNutrientLedger(title: L10n.vitamins, nutrients: scaled(food.vitaminNutrients))
            FoodNutrientLedger(title: L10n.other, nutrients: scaled(food.otherNutrients))
            if FoodQualityRows.hasContent(food) {
                VStack(alignment: .leading, spacing: 0) {
                    LedgerSectionHeader(L10n.quality)
                    FoodQualityRows(food: food)
                }
            }
        }
    }
}
