import SwiftUI

/// A recipe on its own page, laid out like Food detail: the calorie figure and
/// macro split for the amount on the stepper, "Start cooking", then the
/// ingredients, the numbered steps and the whole batch as ledgers. The
/// servings stepper sits beside "Log to <meal>" in the bottom bar, which logs
/// straight to the meal the clock suggests; "Log with details" in the
/// overflow menu opens the full form (meal, date, time, notes).
struct RecipeDetailView: View {
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(FoodImageLoader.self) private var imageLoader
    @Environment(\.dismiss) private var dismiss

    let recipeId: String
    /// The detail is the root of a sheet (a deep link): it draws its own
    /// header with Close instead of the navigation bar.
    var showsCloseButton = false

    @State private var recipe: Recipe?
    @State private var isLoading = true
    @State private var error: Error?
    @State private var showEditSheet = false
    @State private var showShareSheet = false
    @State private var showDeleteConfirmation = false
    @State private var showLogSheet = false
    @State private var showCooking = false
    @State private var errorMessage: String?
    @State private var toastMessage: String?
    @State private var deleteConflict: DeleteConflict?
    @State private var showUsage = false
    @State private var duplicatedRecipe: Recipe?
    @State private var isDuplicating = false
    @State private var servings: Double = 1
    @State private var isLogging = false
    /// The page cooking mode opens on (the ingredients unless a screenshot
    /// run asks for a step).
    @State private var cookingStartPage = 0
    // The server's recipe response has no embedded `food` on ingredients — resolved
    // separately (cache first, then API) so the list shows real names instead of
    // the raw food id.
    @State private var foodNames: [String: String] = [:]

    /// The half-serving nudge of the stepper and its bounds.
    private static let servingStep = 0.5
    private static let servingRange = 0.5 ... 50.0

    /// The meal "Log to …" files under: the one the clock suggests.
    private var logMeal: String {
        MealTiming.mealForCurrentTime()
    }

    var body: some View {
        Group {
            if isLoading {
                LoadingView()
            } else if let error {
                ErrorView(error: error) { Task { await loadRecipe() } }
            } else if let recipe {
                RecipeDetailContent(
                    recipe: recipe,
                    servings: servings,
                    foodNames: foodNames,
                    showsHeader: showsCloseButton,
                    header: { headerRow(recipe) },
                    onRate: { patch in Task { await rate(patch) } },
                    onCook: { showCooking = true }
                )
            }
        }
        .ledgerScreenBackground()
        // The stepper takes a typed amount; its decimal pad needs a Done.
        .keyboardDismissable()
        .safeAreaInset(edge: .bottom) {
            if let recipe, !isLoading, error == nil {
                logBar(recipe)
            }
        }
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(showsCloseButton ? .hidden : .automatic, for: .navigationBar)
        // Pushed: the system back button stays, the actions sit in the bar
        // without the glass capsule.
        .ledgerToolbarActions {
            if !showsCloseButton, let recipe {
                actions(recipe)
            }
        }
        .sheet(isPresented: $showShareSheet) {
            FoodPackageExportView(recipeIds: [recipeId])
                .ledgerSheet()
        }
        .sheet(isPresented: $showEditSheet) {
            Group {
                if let recipe {
                    RecipeEditSheet(recipe: recipe) { updatedRecipe in
                        self.recipe = updatedRecipe
                    }
                }
            }
            .ledgerSheet()
        }
        .sheet(isPresented: $showLogSheet) {
            Group {
                if let recipe {
                    LogRecipeSheet(recipe: recipe, initialServings: servings) {
                        showLogSheet = false
                    }
                }
            }
            .ledgerSheet()
        }
        .sheet(item: $duplicatedRecipe) { copy in
            RecipeEditSheet(recipe: copy) { _ in }
                .ledgerSheet()
        }
        .fullScreenCover(isPresented: $showCooking) {
            Group {
                if let recipe {
                    RecipeCookingView(recipe: recipe, foodNames: foodNames, initialPage: cookingStartPage)
                }
            }
            .ledgerSheet()
        }
        .confirmationDialog(L10n.delete, isPresented: $showDeleteConfirmation, titleVisibility: .visible) {
            Button(L10n.delete, role: .destructive) {
                Task { await deleteRecipe() }
            }
            Button(L10n.cancel, role: .cancel) {}
        }
        .task { await loadRecipe() }
        .toast(message: $toastMessage)
        .alert(L10n.error, isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
        .alert(
            L10n.recipeDeleteBlockedTitle,
            isPresented: .init(get: { deleteConflict != nil }, set: { if !$0 { deleteConflict = nil } })
        ) {
            Button(L10n.whereItsLogged) {
                deleteConflict = nil
                showUsage = true
            }
            Button(L10n.ok, role: .cancel) { deleteConflict = nil }
        } message: {
            if let deleteConflict { Text(L10n.recipeDeleteBlockedMessage(deleteConflict.entryCount)) }
        }
        .sheet(isPresented: $showUsage) {
            WhereUsedSheet(title: L10n.whereItsLogged, name: recipe?.name ?? "") {
                try await recipeRepository.whereUsed(id: recipeId)
            }
            .ledgerSheet()
        }
    }

    // MARK: - Header and actions

    /// Close on the left, the recipe's actions on the right — the sheet-root
    /// header that stands in for the navigation bar.
    private func headerRow(_ recipe: Recipe) -> some View {
        LedgerSheetTopBar(onClose: { dismiss() }) {
            actions(recipe)
        }
    }

    private func actions(_: Recipe) -> some View {
        RecipeDetailActions(
            isDuplicating: isDuplicating,
            onEdit: { showEditSheet = true },
            onLogWithDetails: { showLogSheet = true },
            onDuplicate: { Task { await duplicateRecipe() } },
            onShare: { showShareSheet = true },
            onDelete: { showDeleteConfirmation = true }
        )
    }

    // MARK: - Bottom bar

    private func logBar(_ recipe: Recipe) -> some View {
        LedgerBottomBar {
            LedgerStepper(
                value: "\(MacroFormat.servings(servings)) \u{00D7}",
                accessibilityLabel: L10n.servings,
                accessibilityValue: MacroFormat.servings(servings),
                canDecrement: servings > Self.servingRange.lowerBound,
                canIncrement: servings < Self.servingRange.upperBound,
                height: Ledger.Metric.largeControlHeight,
                onDecrement: { stepServings(by: -Self.servingStep) },
                onIncrement: { stepServings(by: Self.servingStep) },
                entry: LedgerStepperEntry(number: MacroFormat.servings(servings), suffix: "\u{00D7}") { amount in
                    servings = min(max(amount, 0.01), Self.servingRange.upperBound)
                }
            )
            Button(L10n.ledgerLogToMeal(L10n.mealName(logMeal))) {
                Task { await logNow(recipe) }
            }
            .buttonStyle(.ledgerPrimaryWide)
            .controlSize(.large)
            .disabled(isLogging)
        }
    }

    private func stepServings(by delta: Double) {
        let next = ((servings + delta) / Self.servingStep).rounded() * Self.servingStep
        servings = min(max(next, Self.servingRange.lowerBound), Self.servingRange.upperBound)
    }

    private func logNow(_ recipe: Recipe) async {
        guard !isLogging else { return }
        isLogging = true
        defer { isLogging = false }
        let entry = EntryCreate(
            recipeId: recipe.id,
            mealType: logMeal,
            servings: servings,
            date: DateFormatting.today
        )
        do {
            try await entryRepository.createEntry(entry, recipe: recipe)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            toastMessage = "\(recipe.name) \(L10n.logged)"
        } catch {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            errorMessage = error.localizedDescription
        }
    }

    // MARK: - Actions

    private func loadRecipe() async {
        recipe = recipeRepository.recipe(id: recipeId)
        isLoading = recipe == nil
        error = nil
        do {
            try await recipeRepository.refreshRecipe(id: recipeId)
            recipe = recipeRepository.recipe(id: recipeId) ?? recipe
        } catch {
            if recipe == nil { self.error = error }
        }
        isLoading = false
        #if DEBUG
        openStoreScreenshotSheet()
        #endif
        if let recipe {
            await resolveFoodNames(for: recipe)
            // Cooking mode is used at the stove, often with a weak connection:
            // fetch the step photos to disk now so it doesn't need one then.
            _ = await imageLoader.warmCache(for: recipe.orderedSteps.compactMap(\.imageUrl))
        }
    }

    #if DEBUG
    /// Store screenshots: a `sheet` query on the launch link
    /// (`bissbilanz://recipe/<id>?sheet=cook`) opens cooking mode (`cook`, or
    /// `cook-step` on the first step), the editor (`edit`), the log form
    /// (`log`), the share sheet (`share`) or where it is logged (`usage`)
    /// over the recipe.
    private func openStoreScreenshotSheet() {
        guard StoreScreenshotSeed.isRequested, recipe != nil,
              let raw = UserDefaults.standard.string(forKey: StoreScreenshotSeed.launchLinkKey),
              let sheet = URLComponents(string: raw)?.queryItems?.first(where: { $0.name == "sheet" })?.value
        else { return }
        switch sheet {
        case "cook": showCooking = true
        case "cook-step":
            cookingStartPage = 1
            showCooking = true
        case "edit": showEditSheet = true
        case "log": showLogSheet = true
        case "share": showShareSheet = true
        case "usage": showUsage = true
        default: break
        }
    }
    #endif

    private func resolveFoodNames(for recipe: Recipe) async {
        var names: [String: String] = [:]
        for ingredient in recipe.ingredients ?? [] {
            if let food = ingredient.food ?? foodRepository.food(id: ingredient.foodId) {
                names[ingredient.foodId] = food.name
                continue
            }
            try? await foodRepository.refreshFood(id: ingredient.foodId)
            if let food = foodRepository.food(id: ingredient.foodId) {
                names[ingredient.foodId] = food.name
            }
        }
        foodNames = names
    }

    private func deleteRecipe() async {
        do {
            switch try await recipeRepository.deleteRecipeChecked(id: recipeId) {
            case .deleted:
                dismiss()
            case let .blocked(conflict):
                deleteConflict = conflict
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func rate(_ patch: RatingPatch) async {
        do {
            recipe = try await recipeRepository.rate(id: recipeId, patch)
        } catch {
            ErrorReporter.captureWarning("Rating a recipe failed", context: ["reason": ErrorReporter.reason(for: error)])
            toastMessage = L10n.ratingSaveFailed
        }
    }

    /// Copies the recipe under a new name and opens the copy in the editor —
    /// see `RecipeRepository.duplicateRecipe` for why the image is never copied.
    private func duplicateRecipe() async {
        guard let recipe, !isDuplicating else { return }
        isDuplicating = true
        defer { isDuplicating = false }
        do {
            duplicatedRecipe = try await recipeRepository.duplicateRecipe(
                id: recipe.id,
                name: L10n.recipeCopyName(recipe.name)
            )
        } catch {
            if error is CancellationError { return }
            ErrorReporter.captureWarning("Recipe duplicate failed", context: ["reason": ErrorReporter.reason(for: error)])
            errorMessage = L10n.duplicateRecipeFailed
        }
    }
}

/// "Edit", and the overflow menu (log with details, duplicate, share, delete).
private struct RecipeDetailActions: View {
    let isDuplicating: Bool
    let onEdit: () -> Void
    let onLogWithDetails: () -> Void
    let onDuplicate: () -> Void
    let onShare: () -> Void
    let onDelete: () -> Void

    var body: some View {
        HStack(spacing: 2) {
            Menu {
                Button(action: onLogWithDetails) {
                    Label(L10n.ledgerLogWithDetails, systemImage: "square.and.pencil")
                }
                Button(action: onDuplicate) {
                    Label(L10n.duplicateRecipe, systemImage: "doc.on.doc")
                }
                .disabled(isDuplicating)
                Button(action: onShare) {
                    Label(L10n.foodPackageShareRecipe, systemImage: "square.and.arrow.up")
                }
                Divider()
                Button(role: .destructive, action: onDelete) {
                    Label(L10n.delete, systemImage: "trash")
                }
            } label: {
                LedgerIconGlyph(systemImage: "ellipsis")
            }
            .accessibilityLabel(L10n.more)

            // More, then Edit, as on Android.
            Button(L10n.edit, action: onEdit)
                .buttonStyle(.ledgerTertiary)
        }
    }
}

/// The scrolling page: the headline, the user's rating, "Start cooking" when
/// there are steps, then the ledgers.
private struct RecipeDetailContent<Header: View>: View {
    let recipe: Recipe
    let servings: Double
    let foodNames: [String: String]
    let showsHeader: Bool
    @ViewBuilder let header: () -> Header
    let onRate: (RatingPatch) -> Void
    let onCook: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                if showsHeader {
                    header()
                        .padding(.top, 8)
                }
                RecipeDetailHeadline(recipe: recipe, servings: servings)
                RatingSection(rating: recipe.rating, note: recipe.ratingNote, onEdit: onRate)
                // Cooking mode is about following steps — the ingredient list
                // is already on this screen — so it is only offered once there
                // are some.
                if !recipe.orderedSteps.isEmpty {
                    Button(action: onCook) {
                        Label(L10n.startCooking, systemImage: "flame")
                    }
                    .buttonStyle(.ledgerSecondaryWide)
                }
                VStack(alignment: .leading, spacing: Ledger.Metric.sectionGap + 4) {
                    RecipeIngredientLedger(recipe: recipe, foodNames: foodNames)
                    RecipeStepLedger(steps: recipe.orderedSteps)
                    RecipeWholeLedger(recipe: recipe)
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, showsHeader ? 0 : 8)
            .padding(.bottom, 24)
        }
    }
}

/// Eyebrow (the amount the figures are for) over the name, the calorie
/// figure, then the macro split and columns.
private struct RecipeDetailHeadline: View {
    let recipe: Recipe
    let servings: Double

    @ScaledMetric(relativeTo: .title) private var imageSize: CGFloat = 64

    private var protein: Double { (recipe.proteinPerServing ?? 0) * servings }
    private var carbs: Double { (recipe.carbsPerServing ?? 0) * servings }
    private var fat: Double { (recipe.fatPerServing ?? 0) * servings }
    private var fiber: Double { (recipe.fiberPerServing ?? 0) * servings }

    private var split: (Int, Int, Int) {
        LedgerSplitBar.macroPercents(protein: protein, carbs: carbs, fat: fat)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(L10n.ledgerRecipesPerServings(servings))
                        .ledgerType(.eyebrow)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(2)
                    RecipeDetailTitle(name: recipe.name, isFavorite: recipe.isFavorite)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if recipe.imageUrl != nil {
                    FoodImageView(imageUrl: recipe.imageUrl)
                        .frame(width: imageSize, height: imageSize)
                        .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                        .accessibilityHidden(true)
                }
            }
            LedgerHeroNumber(
                value: MacroFormat.kcal((recipe.caloriesPerServing ?? 0) * servings),
                unit: "kcal",
                type: .display
            )
            VStack(alignment: .leading, spacing: 10) {
                LedgerSplitBar(
                    segments: LedgerSplitBar.macros(protein: protein, carbs: carbs, fat: fat),
                    accessibilityLabel: L10n.ledgerCalorieSplit(protein: split.0, carbs: split.1, fat: split.2)
                )
                LedgerMacroColumns(columns: [
                    LedgerMacroColumn(id: "protein", label: L10n.protein, value: MacroFormat.nutrient(protein), suffix: " g"),
                    LedgerMacroColumn(id: "carbs", label: L10n.carbs, value: MacroFormat.nutrient(carbs), suffix: " g"),
                    LedgerMacroColumn(id: "fat", label: L10n.fat, value: MacroFormat.nutrient(fat), suffix: " g"),
                    LedgerMacroColumn(id: "fiber", label: L10n.fiber, value: MacroFormat.nutrient(fiber), suffix: " g"),
                ], spacing: 2)
            }
        }
    }
}

/// The name in the detail title style, with a quiet heart for a favourite.
private struct RecipeDetailTitle: View {
    let name: String
    let isFavorite: Bool

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            LedgerTitle(name, type: .titleLarge)
            if isFavorite {
                Image(systemName: "heart.fill")
                    .font(.ledger(.subheadline))
                    .foregroundStyle(Ledger.tertiary)
                    .accessibilityLabel(L10n.favorite)
            }
        }
    }
}

/// The ingredients with their mono amounts. A resolved food opens its page
/// (a label-based link, so no destination has to be registered).
private struct RecipeIngredientLedger: View {
    let recipe: Recipe
    let foodNames: [String: String]

    private var ingredients: [RecipeIngredient] {
        (recipe.ingredients ?? []).sorted { $0.sortOrder < $1.sortOrder }
    }

    var body: some View {
        if !ingredients.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                LedgerSectionHeader(L10n.ingredients) {
                    LedgerSectionTotal("\(ingredients.count)")
                }
                ForEach(Array(ingredients.enumerated()), id: \.offset) { _, ingredient in
                    row(ingredient)
                }
            }
            .ledgerHidingLastDivider()
        }
    }

    @ViewBuilder
    private func row(_ ingredient: RecipeIngredient) -> some View {
        let amount = "\(MacroFormat.nutrient(ingredient.quantity)) \(ingredient.servingUnit.displayName)"
        // Only a resolved food can be opened; an unknown ingredient stays a plain row.
        if let name = ingredient.food?.name ?? foodNames[ingredient.foodId] {
            NavigationLink {
                FoodDetailView(foodId: ingredient.foodId)
            } label: {
                LedgerRow(label: name, value: amount, minHeight: Ledger.Metric.detailRowHeight)
            }
            .buttonStyle(.ledgerPress)
            .accessibilityHint(L10n.ingredientOpenFoodHint)
        } else {
            LedgerRow(
                label: L10n.unknownIngredient,
                value: amount,
                labelColor: Ledger.secondary,
                minHeight: Ledger.Metric.detailRowHeight
            )
        }
    }
}

/// The numbered steps: a mono number, the text, and the photo when there is one.
private struct RecipeStepLedger: View {
    let steps: [RecipeStep]

    var body: some View {
        if !steps.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                LedgerSectionHeader(L10n.recipeSteps) {
                    LedgerSectionTotal("\(steps.count)")
                }
                ForEach(Array(steps.enumerated()), id: \.element.id) { index, step in
                    RecipeStepRow(step: step, number: index + 1)
                }
            }
            .ledgerHidingLastDivider()
        }
    }
}

private struct RecipeStepRow: View {
    let step: RecipeStep
    let number: Int

    @ScaledMetric(relativeTo: .body) private var numberWidth: CGFloat = 22

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 14) {
            Text(verbatim: "\(number)")
                .ledgerType(.rowValueStrong)
                .foregroundStyle(Ledger.ink)
                .frame(minWidth: numberWidth, alignment: .leading)
            VStack(alignment: .leading, spacing: 10) {
                Text(step.text)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let imageUrl = step.imageUrl, !imageUrl.isEmpty {
                    FoodImageView(imageUrl: imageUrl, contentMode: .fit)
                        .frame(maxWidth: 280, minHeight: 96, maxHeight: 200, alignment: .leading)
                        .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 12)
        .ledgerDivider()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(L10n.recipeStepNumber(number)): \(step.text)")
    }
}

/// The whole batch: how many servings it makes, its totals and, when weighed,
/// the cooked weight and calories per 100 g.
private struct RecipeWholeLedger: View {
    let recipe: Recipe

    private func grams(_ value: Double?) -> String? {
        value.map { "\(MacroFormat.nutrient($0)) g" }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.ledgerRecipesWholeRecipe)
            row(L10n.totalServings, MacroFormat.servings(recipe.totalServings))
            if let calories = recipe.calories {
                row(L10n.calories, "\(MacroFormat.kcal(calories)) kcal")
            }
            if let value = grams(recipe.protein) { row(L10n.protein, value) }
            if let value = grams(recipe.carbs) { row(L10n.carbs, value) }
            if let value = grams(recipe.fat) { row(L10n.fat, value) }
            if let value = grams(recipe.fiber) { row(L10n.fiber, value) }
            if let cookedWeight = recipe.cookedWeight, cookedWeight > 0 {
                row(L10n.cookedWeight, "\(MacroFormat.nutrient(cookedWeight)) g")
                if let perHundred = recipe.caloriesPerHundredGrams {
                    row(L10n.ledgerRecipesPer100g, "\(MacroFormat.kcal(perHundred)) kcal")
                }
            }
        }
        .ledgerHidingLastDivider()
    }

    private func row(_ label: String, _ value: String) -> some View {
        LedgerRow(label: label, value: value, minHeight: Ledger.Metric.detailRowHeight)
    }
}
