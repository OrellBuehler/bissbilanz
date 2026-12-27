import SwiftUI
import TipKit

/// A food on its own page: the calorie number and the macro split first, then
/// the nutrient groups as ledgers, with the amount stepper beside the log button
/// in a bottom bar. Logging there goes straight to the meal the clock suggests;
/// "Log with details" in the overflow menu opens the full form (meal, date,
/// time, notes).
struct FoodDetailView: View {
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(AppModeManager.self) private var appMode
    @Environment(ConnectivityMonitor.self) private var connectivity
    @Environment(\.dismiss) private var dismiss

    let foodId: String
    /// Forwarded to `LogFoodSheet` — set by flows (barcode scanner) that
    /// should collapse entirely once a log succeeds.
    var onLogged: (() -> Void)?
    /// The food the caller already holds. A just-scanned food carries a
    /// `temp_` id whose row the sync drain replaces with the server record
    /// while the log form is still open, so the id can stop resolving locally.
    var initialFood: Food?
    /// Called instead of going back once the food was deleted or merged into
    /// another one, for a caller that has nothing left to show without it.
    var onRemoved: (() -> Void)?
    /// The detail is the root of a sheet (a deep link): it draws its own
    /// header with Close instead of the navigation bar.
    var showsCloseButton = false

    @State private var food: Food?
    @State private var isLoading = true
    @State private var error: Error?
    @State private var servings: Double = 1
    @State private var isLogging = false
    @State private var showEditSheet = false
    @State private var showLogSheet = false
    @State private var showShareSheet = false
    @State private var showDeleteConfirmation = false
    @State private var isTogglingFavorite = false
    @State private var isEnriching = false
    @State private var errorMessage: String?
    @State private var toastMessage: String?
    @State private var showTipHelp = false
    private let favoritesLoggingTip = FavoritesLoggingTip()
    @State private var deleteConflict: DeleteConflict?
    @State private var showUsage = false
    @State private var showMergePicker = false
    /// Picked in the merge picker; turned into `mergeCandidates` once that
    /// sheet is gone, since two sheets can't be up at once.
    @State private var mergeTarget: Food?
    @State private var mergeCandidates: FoodMergeCandidates?

    /// The meal "Log to …" files under: the one the clock suggests.
    private var logMeal: String {
        MealTiming.mealForCurrentTime()
    }

    var body: some View {
        Group {
            if isLoading {
                LoadingView()
            } else if let error {
                ErrorView(error: error) { Task { await loadFood() } }
            } else if let food {
                FoodDetailContent(
                    food: food,
                    servings: servings,
                    showsHeader: showsCloseButton,
                    onRate: { patch in Task { await rate(patch) } },
                    header: { headerRow(food) }
                )
            }
        }
        .ledgerScreenBackground()
        // The stepper takes a typed amount; its decimal pad needs a Done.
        .keyboardDismissable()
        .safeAreaInset(edge: .bottom) {
            if let food, !isLoading, error == nil {
                FoodDetailLogBar(
                    food: food,
                    servings: $servings,
                    title: L10n.ledgerLogToMeal(L10n.mealName(logMeal)),
                    isLogging: isLogging
                ) {
                    Task { await logNow(food) }
                }
            }
        }
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(showsCloseButton ? .hidden : .automatic, for: .navigationBar)
        // Pushed: the system back button stays, the actions sit in the bar
        // without the glass capsule.
        .ledgerToolbarActions {
            if !showsCloseButton, let food {
                actions(food)
            }
        }
        .sheet(isPresented: $showEditSheet) {
            Group {
                if let food {
                    FoodEditSheet(food: food) { updated in
                        self.food = updated
                    }
                }
            }
            .ledgerSheet()
        }
        .sheet(isPresented: $showShareSheet) {
            Group {
                if let food {
                    FoodPackageExportView(foodIds: [food.id])
                }
            }
            .ledgerSheet()
        }
        .sheet(isPresented: $showLogSheet) {
            Group {
                if let food {
                    LogFoodSheet(food: food, date: DateFormatting.today, onLogged: onLogged)
                }
            }
            .ledgerSheet()
        }
        .sheet(isPresented: $showMergePicker, onDismiss: {
            if let target = mergeTarget, let food {
                mergeCandidates = FoodMergeCandidates(foods: [target, food], keeperId: target.id)
            }
            mergeTarget = nil
        }) {
            NavigationStack {
                FoodPicker(
                    onPicked: { picked in mergeTarget = picked },
                    excludingIds: [food?.id ?? foodId],
                    allowsOpenFoodFacts: false
                )
                .ledgerToolbarItems {
                    Button(L10n.close) { showMergePicker = false }
                        .buttonStyle(.ledgerQuiet)
                } trailing: {
                    EmptyView()
                }
            }
            .ledgerSheet()
        }
        .confirmationDialog(L10n.delete, isPresented: $showDeleteConfirmation, titleVisibility: .visible) {
            Button(L10n.delete, role: .destructive) {
                Task { await deleteFood() }
            }
            Button(L10n.cancel, role: .cancel) {}
        }
        .sheet(item: $mergeCandidates) { candidates in
            FoodMergeSheet(candidates: candidates) { merged in
                // Kept this food: stay and show the merged values. Merged it
                // away: it no longer exists, so go back to the list.
                if merged.id == (food?.id ?? foodId) {
                    food = merged
                    toastMessage = L10n.foodsMergeSuccess
                } else {
                    leaveRemovedFood()
                }
            }
            .ledgerSheet()
        }
        .sheet(isPresented: $showTipHelp) {
            SafariView(url: HelpLink.url(for: .logging))
                .ledgerSheet()
        }
        .task { await loadFood() }
        .toast(message: $toastMessage)
        .alert(L10n.error, isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
        .alert(
            L10n.stillInUse,
            isPresented: .init(get: { deleteConflict != nil }, set: { if !$0 { deleteConflict = nil } })
        ) {
            Button(L10n.whereItsUsed) {
                deleteConflict = nil
                showUsage = true
            }
            if deleteConflict?.forceUnavailable != true {
                Button(L10n.deleteAnyway, role: .destructive) {
                    deleteConflict = nil
                    Task { await forceDeleteFood() }
                }
            }
            Button(L10n.cancel, role: .cancel) { deleteConflict = nil }
        } message: {
            if let deleteConflict {
                // "Delete anyway" is withheld when force cannot work; say why.
                Text([deleteConflict.message, deleteConflict.forceUnavailableReason]
                    .compactMap { $0 }
                    .joined(separator: "\n\n"))
            }
        }
        .sheet(isPresented: $showUsage) {
            WhereUsedSheet(title: L10n.whereItsUsed, name: food?.name ?? "") {
                try await foodRepository.whereUsed(id: foodId)
            }
            .ledgerSheet()
        }
    }

    // MARK: - Header and actions

    /// Close on the left, the food's actions on the right — the sheet-root
    /// header that stands in for the navigation bar.
    private func headerRow(_ food: Food) -> some View {
        LedgerSheetTopBar(onClose: { dismiss() }) {
            actions(food)
        }
    }

    private func actions(_ food: Food) -> some View {
        FoodDetailActions(
            food: food,
            isTogglingFavorite: isTogglingFavorite,
            isEnriching: isEnriching,
            canShare: appMode.isLocal || !LocalStore.isTempId(food.id),
            canMerge: !appMode.isLocal,
            favoritesLoggingTip: favoritesLoggingTip,
            onToggleFavorite: { Task { await toggleFavorite() } },
            onEdit: { showEditSheet = true },
            onLogWithDetails: { showLogSheet = true },
            onEnrich: { Task { await enrich() } },
            onShare: { showShareSheet = true },
            onMerge: { showMergePicker = true },
            onDelete: { showDeleteConfirmation = true },
            onTipLearnMore: { showTipHelp = true }
        )
    }

    // MARK: - Logging

    private func logNow(_ food: Food) async {
        guard !isLogging else { return }
        isLogging = true
        defer { isLogging = false }
        let entry = EntryCreate(
            foodId: food.id,
            mealType: logMeal,
            servings: servings,
            date: DateFormatting.today
        )
        do {
            try await entryRepository.createEntry(entry, food: food)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            if let onLogged {
                onLogged()
            } else {
                toastMessage = "\(food.name) \(L10n.logged)"
            }
        } catch {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            errorMessage = error.localizedDescription
        }
    }

    // MARK: - Actions

    private func toggleFavorite() async {
        guard let food else { return }
        isTogglingFavorite = true
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        do {
            self.food = try await foodRepository.toggleFavorite(foodId: food.id, isFavorite: !food.isFavorite)
        } catch {
            errorMessage = error.localizedDescription
            // The optimistic local flip persisted — keep the view in sync with it.
            self.food = foodRepository.food(id: food.id) ?? food
        }
        isTogglingFavorite = false
    }

    private func rate(_ patch: RatingPatch) async {
        do {
            food = try await foodRepository.rate(id: foodId, patch)
        } catch {
            ErrorReporter.captureWarning("Rating a food failed", context: ["reason": ErrorReporter.reason(for: error)])
            toastMessage = L10n.ratingSaveFailed
        }
    }

    private func enrich() async {
        guard !isEnriching else { return }
        guard connectivity.isOnline else {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            toastMessage = L10n.enhanceFoodsOffline
            return
        }
        isEnriching = true
        defer { isEnriching = false }
        do {
            let result = try await foodRepository.enrichFood(id: foodId)
            food = result.food
            switch result.outcome {
            case .updated:
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                toastMessage = L10n.enrichSuccess
            case .unchanged:
                toastMessage = L10n.enrichNothingNew
            case .notFound:
                toastMessage = L10n.enrichProductNotFound
            }
        } catch {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            toastMessage = L10n.enrichFailureMessage(for: error)
        }
    }

    private func loadFood() async {
        food = foodRepository.food(id: foodId) ?? initialFood
        isLoading = food == nil
        error = nil
        do {
            try await foodRepository.refreshFood(id: foodId)
            food = foodRepository.food(id: foodId) ?? food
        } catch {
            if food == nil { self.error = error }
        }
        if food == nil, self.error == nil { self.error = APIError.notFound }
        isLoading = false
    }

    private func deleteFood() async {
        do {
            switch try await foodRepository.deleteFoodChecked(id: foodId) {
            case .deleted:
                leaveRemovedFood()
            case let .blocked(conflict):
                deleteConflict = conflict
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func forceDeleteFood() async {
        do {
            try await foodRepository.forceDeleteFood(id: foodId)
            leaveRemovedFood()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func leaveRemovedFood() {
        if let onRemoved {
            onRemoved()
        } else {
            dismiss()
        }
    }
}

/// Favourite heart, "Edit", and the overflow menu (log with details, Open Food
/// Facts, share, merge, delete).
private struct FoodDetailActions: View {
    let food: Food
    let isTogglingFavorite: Bool
    let isEnriching: Bool
    let canShare: Bool
    let canMerge: Bool
    let favoritesLoggingTip: FavoritesLoggingTip
    let onToggleFavorite: () -> Void
    let onEdit: () -> Void
    let onLogWithDetails: () -> Void
    let onEnrich: () -> Void
    let onShare: () -> Void
    let onMerge: () -> Void
    let onDelete: () -> Void
    let onTipLearnMore: () -> Void

    var body: some View {
        HStack(spacing: 2) {
            LedgerIconButton(
                systemImage: food.isFavorite ? "heart.fill" : "heart",
                accessibilityLabel: food.isFavorite ? L10n.removeFromFavorites : L10n.addToFavorites,
                action: onToggleFavorite
            )
            .disabled(isTogglingFavorite)
            .popoverTip(favoritesLoggingTip) { action in
                guard action.id == "learn_more" else { return }
                onTipLearnMore()
            }

            Menu {
                Button(action: onLogWithDetails) {
                    Label(L10n.ledgerLogWithDetails, systemImage: "square.and.pencil")
                }
                // Only a barcode gives Open Food Facts something to look the
                // product up by.
                if let barcode = food.barcode, !barcode.isEmpty {
                    Button(action: onEnrich) {
                        Label(L10n.enrichFromOpenFoodFacts, systemImage: "wand.and.stars")
                    }
                    .disabled(isEnriching)
                }
                // A food that hasn't synced yet has a `temp_` id the server
                // can't export.
                if canShare {
                    Button(action: onShare) {
                        Label(L10n.foodPackageShare, systemImage: "square.and.arrow.up")
                    }
                }
                // Merging requires an account — there is no server to merge on
                // in Local mode.
                if canMerge {
                    Button(action: onMerge) {
                        Label(L10n.foodsMerge, systemImage: "arrow.triangle.merge")
                    }
                }
                Divider()
                Button(role: .destructive, action: onDelete) {
                    Label(L10n.delete, systemImage: "trash")
                }
            } label: {
                LedgerIconGlyph(systemImage: "ellipsis")
            }
            .accessibilityLabel(L10n.more)

            // Favourite, more, then Edit, as on Android.
            Button(L10n.edit, action: onEdit)
                .buttonStyle(.ledgerTertiary)
        }
    }
}

/// The amount stepper beside the log button, the bottom bar of a food's page.
struct FoodDetailLogBar: View {
    let food: Food
    @Binding var servings: Double
    let title: String
    let isLogging: Bool
    let onLog: () -> Void

    /// The half-serving nudge of the amount stepper and its bounds (as on
    /// Android); a typed amount may be any positive one up to the maximum.
    private static let servingStep = 0.5
    private static let servingRange = 0.5 ... 100.0
    private static let typedRange = 0.01 ... 100.0

    var body: some View {
        LedgerBottomBar {
            LedgerStepper(
                value: "\(MacroFormat.nutrient(food.servingSize * servings)) \(food.servingUnit.displayName)",
                accessibilityLabel: L10n.ledgerAmount,
                canDecrement: servings > Self.servingRange.lowerBound,
                canIncrement: servings < Self.servingRange.upperBound,
                height: Ledger.Metric.largeControlHeight,
                onDecrement: { step(by: -Self.servingStep) },
                onIncrement: { step(by: Self.servingStep) },
                entry: LedgerStepperEntry(
                    number: MacroFormat.nutrient(food.servingSize * servings),
                    suffix: food.servingUnit.displayName
                ) { amount in
                    guard food.servingSize > 0 else { return }
                    servings = min(max(amount / food.servingSize, Self.typedRange.lowerBound), Self.typedRange.upperBound)
                }
            )
            Button(title, action: onLog)
                .buttonStyle(.ledgerPrimaryWide)
                .controlSize(.large)
                .disabled(isLogging)
        }
    }

    private func step(by delta: Double) {
        let next = ((servings + delta) / Self.servingStep).rounded() * Self.servingStep
        servings = min(max(next, Self.servingRange.lowerBound), Self.servingRange.upperBound)
    }
}

/// The scrolling page: eyebrow (brand and amount) over the name, the calorie
/// figure, the macro split and columns, then the nutrient ledgers. Values of
/// the Swiss Food Composition Database name it under the figures, not in the
/// eyebrow. The user's rating sits under the figures too, for a food of their own
/// (`onRate`).
struct FoodDetailContent<Header: View>: View {
    let food: Food
    let servings: Double
    let showsHeader: Bool
    var sourceURL = SwissFoodSource.defaultURL
    var onRate: ((RatingPatch) -> Void)?
    @ViewBuilder let header: () -> Header

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                if showsHeader {
                    header()
                        .padding(.top, 8)
                }
                FoodDetailHeadline(food: food, servings: servings)
                if let source = SwissFoodSource.source(of: food) {
                    SwissFoodAttribution(
                        source: source,
                        url: sourceURL,
                        perHundredGrams: SwissFoodSource.isPerHundredGrams(food)
                    )
                }
                if let onRate {
                    RatingSection(rating: food.rating, note: food.ratingNote, onEdit: onRate)
                }
                FoodDetailLedgers(food: food, servings: servings)
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, showsHeader ? 0 : 8)
            .padding(.bottom, 24)
        }
    }
}

private struct FoodDetailHeadline: View {
    let food: Food
    let servings: Double

    @ScaledMetric(relativeTo: .title) private var imageSize: CGFloat = 64

    /// A brand that names the Swiss Food Composition Database is left out:
    /// the attribution under the figures names it, with its link.
    private var eyebrow: String {
        let amount = "\(MacroFormat.nutrient(food.servingSize * servings)) \(food.servingUnit.displayName)"
        let brand = SwissFoodSource.source(of: food) == nil ? food.brand : nil
        return [brand, L10n.ledgerPerAmount(amount)]
            .compactMap { $0 }
            .filter { !$0.isEmpty }
            .joined(separator: " \u{00B7} ")
    }

    private var split: (Int, Int, Int) {
        LedgerSplitBar.macroPercents(protein: food.protein, carbs: food.carbs, fat: food.fat)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(eyebrow)
                        .ledgerType(.eyebrow)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(2)
                    LedgerTitle(food.name, type: .titleLarge)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if food.imageUrl != nil {
                    FoodImageView(imageUrl: food.imageUrl)
                        .frame(width: imageSize, height: imageSize)
                        .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                        .accessibilityHidden(true)
                }
            }
            LedgerHeroNumber(
                value: MacroFormat.kcal(food.calories * servings),
                unit: "kcal",
                type: .display
            )
            VStack(alignment: .leading, spacing: 10) {
                LedgerSplitBar(
                    segments: LedgerSplitBar.macros(protein: food.protein, carbs: food.carbs, fat: food.fat),
                    accessibilityLabel: L10n.ledgerCalorieSplit(protein: split.0, carbs: split.1, fat: split.2)
                )
                LedgerMacroColumns(columns: columns, spacing: 2)
            }
        }
    }

    private var columns: [LedgerMacroColumn] {
        [
            column("protein", L10n.protein, food.protein),
            column("carbs", L10n.carbs, food.carbs),
            column("fat", L10n.fat, food.fat),
            column("fiber", L10n.fiber, food.fiber),
        ]
    }

    private func column(_ id: String, _ name: String, _ perServing: Double) -> LedgerMacroColumn {
        LedgerMacroColumn(id: id, label: name, value: MacroFormat.nutrient(perServing * servings), suffix: " g")
    }
}

/// Details, the five nutrient groups and the quality block, each a ledger.
private struct FoodDetailLedgers: View {
    let food: Food
    let servings: Double

    private func scaled(_ nutrients: [(String, Double, String)]) -> [(String, Double, String)] {
        nutrients.map { ($0.0, $0.1 * servings, $0.2) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Ledger.Metric.sectionGap + 4) {
            FoodDetailFacts(food: food)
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

private struct FoodDetailFacts: View {
    let food: Food

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.ledgerDetailsGroup)
            LedgerRow(
                label: L10n.servingSize,
                value: "\(MacroFormat.nutrient(food.servingSize)) \(food.servingUnit.displayName)",
                minHeight: Ledger.Metric.detailRowHeight
            )
            if let barcode = food.barcode, !barcode.isEmpty {
                LedgerRow(label: L10n.barcode, value: barcode, minHeight: Ledger.Metric.detailRowHeight)
            }
        }
        .ledgerHidingLastDivider()
    }
}

/// One nutrient group as a ledger: section header, then name and mono amount
/// per row. Hidden when the food has none of the group's nutrients.
struct FoodNutrientLedger: View {
    let title: String
    let nutrients: [(String, Double, String)]

    var body: some View {
        if !nutrients.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                LedgerSectionHeader(title)
                ForEach(nutrients, id: \.0) { key, value, unit in
                    LedgerRow(
                        label: nutrientDisplayName(key),
                        value: "\(MacroFormat.nutrient(value)) \(unit)",
                        minHeight: Ledger.Metric.detailRowHeight
                    )
                }
            }
            .ledgerHidingLastDivider()
        }
    }
}
