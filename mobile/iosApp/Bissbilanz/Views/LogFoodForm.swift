import SwiftData
import SwiftUI

/// Presentation wrapper for `LogFoodForm`: supplies the `NavigationStack` and
/// Cancel button a flat sheet needs. Flows that push the form into their own
/// stack (the barcode scanner) use `LogFoodForm` directly.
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
            LogFoodForm(food: food, date: date, showsDetailsLink: showsDetailsLink) {
                dismiss()
                onLogged?()
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.cancel) { dismiss() }
                }
            }
        }
    }
}

/// Bare log form: no `NavigationStack`, no Cancel item, and it never dismisses
/// itself — `@Environment(\.dismiss)` pops when pushed and dismisses when
/// presented, so the enclosing container decides what happens after `onLogged`
/// and one body stays correct in both modes.
struct LogFoodForm: View {
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(AppModeManager.self) private var appMode
    @Environment(\.modelContext) private var modelContext

    let food: Food
    /// Fired after a successful log; the enclosing flow dismisses (or pops)
    /// from here.
    var onLogged: () -> Void
    /// Offers a link through to the food's detail page. Only for flows that
    /// reach this form without passing the detail page on the way in — the
    /// detail page presents this form itself, so linking back from there
    /// would let the two stack on each other indefinitely.
    var showsDetailsLink = false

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
    @State private var errorMessage: String?

    init(food: Food, date: String, showsDetailsLink: Bool = false, onLogged: @escaping () -> Void = {}) {
        self.food = food
        self.onLogged = onLogged
        self.showsDetailsLink = showsDetailsLink
        _logDate = State(initialValue: DateFormatting.date(from: date) ?? Date())
        // The quick-log path picks the meal from the clock; this form defaulted
        // to "Lunch" regardless, so the two disagreed about the meal at 8 a.m.
        _mealType = State(initialValue: MealTiming.mealForCurrentTime())
    }

    /// A food that hasn't synced yet has a `temp_` id the server can't export;
    /// on-device export works off the local store whatever the id looks like.
    private var canShare: Bool { appMode.isLocal || !LocalStore.isTempId(food.id) }

    /// "2 × 100 g = 200 g" — without the total there is no way to tell what a
    /// multiplier actually amounts to.
    private var servingSizeText: String {
        let count = MacroFormat.servings(servings)
        let unit = food.servingUnit.displayName
        let perServing = "\(MacroFormat.nutrient(food.servingSize)) \(unit)"
        let total = "\(MacroFormat.nutrient(food.servingSize * servings)) \(unit)"
        return "\(count) × \(perServing) = \(total)"
    }

    /// Loaded once in `.task` rather than computed in `body`: it reads the
    /// store, and `body` re-evaluates on every servings tick.
    private func loadMealTypes() {
        var types = WidgetSnapshotWriter.mealTypes(context: modelContext)
        // The current selection may predate the window the list is learned
        // from; a Picker whose selection isn't among its options renders blank.
        if !types.contains(mealType) {
            types.append(mealType)
        }
        mealTypes = types
    }

    var body: some View {
        Form {
            Section {
                FoodHeaderImage(imageUrl: food.imageUrl)
                    .accessibilityHidden(true)
                HStack {
                    Text(food.name)
                        .font(.ledger(.headline))
                    Spacer()
                    if let brand = food.brand {
                        Text(brand)
                            .font(.ledger(.caption))
                            .foregroundStyle(.secondary)
                    }
                }
                .accessibilityElement(children: .combine)
            }

            Section(L10n.servings) {
                ServingsField(servings: $servings)
                HStack {
                    Text(L10n.servingSize)
                    Spacer()
                    Text(servingSizeText)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                }
                .accessibilityElement(children: .combine)
            }

            Section {
                Picker(L10n.meal, selection: $mealType) {
                    ForEach(mealTypes, id: \.self) { meal in
                        Text(L10n.mealName(meal)).tag(meal)
                    }
                }
                .pickerStyle(.menu)
                DatePicker(L10n.date, selection: $logDate, displayedComponents: .date)
                TimePickerRow(L10n.time, selection: $eatenTime)
            }

            Section(L10n.notes) {
                TextField(L10n.notes, text: $notes, axis: .vertical)
                    .lineLimit(2 ... 4)
            }

            Section(L10n.nutrition) {
                NutrientRow(label: L10n.calories, value: food.calories * servings, unit: "kcal")
                NutrientRow(label: L10n.protein, value: food.protein * servings, unit: "g")
                NutrientRow(label: L10n.carbs, value: food.carbs * servings, unit: "g")
                NutrientRow(label: L10n.fat, value: food.fat * servings, unit: "g")
                NutrientRow(label: L10n.fiber, value: food.fiber * servings, unit: "g")
            }

            NutrientSection(title: L10n.fatBreakdown, nutrients: scaled(food.fatBreakdownNutrients))
            NutrientSection(title: L10n.sugarsCarbs, nutrients: scaled(food.sugarCarbNutrients))
            NutrientSection(title: L10n.minerals, nutrients: scaled(food.mineralNutrients))
            NutrientSection(title: L10n.vitamins, nutrients: scaled(food.vitaminNutrients))
            NutrientSection(title: L10n.other, nutrients: scaled(food.otherNutrients))

            FoodQualitySection(food: food)
        }
        .brandForm()
        .task { loadMealTypes() }
        .navigationTitle(L10n.logFood)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button(L10n.log) {
                    Task { await logFood() }
                }
                .disabled(isLogging)
                .fontWeight(.semibold)
            }
            // Logging is the fast path, but the full detail — and the edit
            // action on it — stays one tap away. Logging from the detail page
            // completes this flow the same way logging here does. Share sits
            // last in the group so it lands directly beside Log.
            ToolbarItemGroup(placement: .topBarTrailing) {
                if showsDetailsLink {
                    NavigationLink {
                        FoodDetailView(foodId: food.id, onLogged: onLogged, initialFood: food)
                    } label: {
                        Image(systemName: "info.circle")
                    }
                    .accessibilityLabel(L10n.details)
                }
                if canShare {
                    Button {
                        showShareSheet = true
                    } label: {
                        Image(systemName: "square.and.arrow.up")
                    }
                    .accessibilityLabel(L10n.foodPackageShare)
                }
            }
        }
        .sheet(isPresented: $showShareSheet) {
            FoodPackageExportView(foodIds: [food.id])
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

    /// Extended nutrients scaled to the picked serving count, matching the
    /// per-serving macro rows above.
    private func scaled(_ nutrients: [(String, Double, String)]) -> [(String, Double, String)] {
        nutrients.map { ($0.0, $0.1 * servings, $0.2) }
    }

    /// The picked time-of-day on the picked log date, as the UTC ISO-8601
    /// `eatenAt` wire value. `nil` (log time falls back to `createdAt`) only if
    /// the components can't be combined.
    private func eatenAtString() -> String? {
        DateFormatting.eatenAtString(time: eatenTime, on: logDate)
    }
}
