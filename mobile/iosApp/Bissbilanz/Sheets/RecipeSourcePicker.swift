import SwiftUI

enum RecipeSourceError: LocalizedError {
    case noIngredients

    var errorDescription: String? {
        switch self {
        case .noIngredients: L10n.addFromRecipeNoIngredients
        }
    }
}

/// Recipe search step for "Add from recipe", pushed within the recipe editor's
/// stack. Picking a recipe pushes `RecipeAmountStep`; confirming there copies
/// the scaled ingredients into the editor and `onAdd` pops back to it.
struct RecipeSourcePicker: View {
    @Environment(RecipeRepository.self) private var recipeRepository

    let currentIngredientCount: Int
    var excludeRecipeId: String?
    let onAdd: ([RecipeIngredient], Double) async -> Void

    @State private var recipes: [Recipe] = []
    @State private var isLoading = true
    @State private var hasLoaded = false
    @State private var errorMessage: String?
    @State private var query = ""
    @State private var pickedRecipe: Recipe?

    nonisolated static func candidates(_ recipes: [Recipe], excluding id: String?) -> [Recipe] {
        guard let id else { return recipes }
        return recipes.filter { $0.id != id }
    }

    private var filteredRecipes: [Recipe] {
        let candidates = Self.candidates(recipes, excluding: excludeRecipeId)
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            return RecipeSearch.matching(candidates, query: trimmed)
        }
        return candidates.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            RecipeSearchField(query: $query, prompt: L10n.addFromRecipeSearchPrompt)
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 12)
                .padding(.bottom, 4)
            content
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                .scrollDismissesKeyboard(.immediately)
        }
        .ledgerScreenBackground()
        .navigationTitle(L10n.addFromRecipeSelectTitle)
        .navigationBarTitleDisplayMode(.inline)
        .navigationDestination(item: $pickedRecipe) { recipe in
            RecipeAmountStep(recipe: recipe, currentIngredientCount: currentIngredientCount, onAdd: onAdd)
        }
        .task { await load() }
    }

    @ViewBuilder
    private var content: some View {
        if isLoading {
            LoadingView()
        } else if let errorMessage, recipes.isEmpty {
            emptyState(L10n.error, message: errorMessage)
        } else if recipes.isEmpty {
            emptyState(L10n.recipeSuggestionsNoRecipesTitle, message: nil)
        } else if filteredRecipes.isEmpty {
            emptyState(L10n.noResults, message: "\(L10n.noResults): \"\(query)\"")
        } else {
            List {
                ForEach(filteredRecipes) { recipe in
                    Button {
                        pickedRecipe = recipe
                    } label: {
                        RecipeListRow(recipe: recipe)
                    }
                    .buttonStyle(.ledgerPress)
                    .accessibilityElement(children: .combine)
                    .accessibilityAddTraits(.isButton)
                    .ledgerListRow()
                }
            }
            .ledgerList()
        }
    }

    private func emptyState(_ title: String, message: String?) -> some View {
        LedgerEmptyState(title: title, message: message)
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 12)
    }

    private func load() async {
        guard !hasLoaded else { return }
        recipes = recipeRepository.recipes()
        isLoading = recipes.isEmpty
        do {
            try await recipeRepository.refresh()
            recipes = recipeRepository.recipes()
        } catch {
            ErrorReporter.captureWarning(
                "Recipe source list refresh failed",
                context: ["reason": ErrorReporter.reason(for: error)]
            )
            if recipes.isEmpty { errorMessage = error.localizedDescription }
        }
        isLoading = false
        hasLoaded = true
    }
}

/// Amount step: how much of the source recipe to copy, as servings or (when it
/// has a cooked weight) grams, with a calorie preview. Nothing is added until
/// the user confirms, and the ingredients are only fetched then.
struct RecipeAmountStep: View {
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(AppModeManager.self) private var appMode

    let recipe: Recipe
    let currentIngredientCount: Int
    let onAdd: ([RecipeIngredient], Double) async -> Void

    @State private var amountText: String
    @State private var mode: RecipeScaleMode = .servings
    @State private var isAdding = false
    @State private var errorMessage: String?

    init(recipe: Recipe, currentIngredientCount: Int, onAdd: @escaping ([RecipeIngredient], Double) async -> Void) {
        self.recipe = recipe
        self.currentIngredientCount = currentIngredientCount
        self.onAdd = onAdd
        _amountText = State(initialValue: Self.formatted(recipe.totalServings))
    }

    private var hasCookedWeight: Bool { (recipe.cookedWeight ?? 0) > 0 }

    private var factor: Double? {
        guard let amount = Double.parseUserInput(amountText) else { return nil }
        return recipeScaleFactor(
            totalServings: recipe.totalServings,
            cookedWeight: recipe.cookedWeight,
            amount: amount,
            mode: mode
        )
    }

    private var amountHint: String {
        switch mode {
        case .servings: L10n.addFromRecipeOfServings(Self.formatted(recipe.totalServings))
        case .grams: L10n.addFromRecipeOfGrams(Self.formatted(recipe.cookedWeight ?? 0))
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(L10n.addFromRecipe)
                        .ledgerType(.eyebrow)
                        .foregroundStyle(Ledger.secondary)
                    LedgerTitle(recipe.name)
                }
                RecipeAmountInput(
                    hasCookedWeight: hasCookedWeight,
                    mode: $mode,
                    amountText: $amountText,
                    amountHint: amountHint
                )
                if let factor, let calories = recipe.calories {
                    Text(L10n.addFromRecipePreview(Int((calories * factor).rounded())))
                        .ledgerType(.metaLarge)
                        .foregroundStyle(Ledger.ink)
                }
                LedgerFormNote(L10n.addFromRecipeSnapshotFooter)
                if let errorMessage {
                    LedgerFormNote(errorMessage, tint: Ledger.destructive)
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 8)
            .padding(.bottom, 24)
        }
        .keyboardDismissable()
        .ledgerScreenBackground()
        .safeAreaInset(edge: .bottom) {
            LedgerBottomBar {
                Button(L10n.addFromRecipeConfirm) {
                    Task { await add() }
                }
                .buttonStyle(.ledgerPrimaryWide)
                .controlSize(.large)
                .disabled(factor == nil || isAdding)
            }
        }
        .navigationTitle(L10n.amount)
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: mode) { _, newMode in
            switch newMode {
            case .servings: amountText = Self.formatted(recipe.totalServings)
            case .grams: amountText = Self.formatted(recipe.cookedWeight ?? 0)
            }
        }
    }

    private static func formatted(_ value: Double) -> String {
        value == value.rounded() ? "\(Int(value))" : "\(value)"
    }

    private func add() async {
        guard let factor else { return }
        isAdding = true
        errorMessage = nil
        defer { isAdding = false }
        do {
            let source = try await Self.sourceIngredients(
                of: recipe,
                recipeRepository: recipeRepository,
                appMode: appMode
            )
            guard currentIngredientCount + source.count <= RecipeIngredientLimits.maxIngredients else {
                errorMessage = L10n.addFromRecipeTooMany(RecipeIngredientLimits.maxIngredients)
                return
            }
            await onAdd(source, factor)
        } catch let error as RecipeSourceError {
            errorMessage = error.localizedDescription
        } catch {
            ErrorReporter.captureWarning(
                "Add from recipe failed",
                context: ["reason": ErrorReporter.reason(for: error)]
            )
            errorMessage = L10n.addFromRecipeFailed
        }
    }

    /// The source recipe's ingredients in display order: the cached detail when it
    /// has any, otherwise the detail refreshed from the server (the list endpoint
    /// carries none). Throws the refresh error when that fails, and
    /// `RecipeSourceError.noIngredients` when there is still nothing to copy.
    /// Internal (not private) so it's directly testable.
    @MainActor
    static func sourceIngredients(
        of recipe: Recipe,
        recipeRepository: RecipeRepository,
        appMode: AppModeManager
    ) async throws -> [RecipeIngredient] {
        var current = recipeRepository.recipe(id: recipe.id) ?? recipe
        if (current.ingredients ?? []).isEmpty, !appMode.isLocal, !LocalStore.isTempId(recipe.id) {
            try await recipeRepository.refreshRecipe(id: recipe.id)
            current = recipeRepository.recipe(id: recipe.id) ?? current
        }
        guard let ingredients = current.ingredients, !ingredients.isEmpty else {
            throw RecipeSourceError.noIngredients
        }
        return ingredients.sorted { $0.sortOrder < $1.sortOrder }
    }
}

/// Servings or grams of the source recipe: the choice as a segmented range
/// when the recipe has a cooked weight, then the amount in an outlined field.
private struct RecipeAmountInput: View {
    let hasCookedWeight: Bool
    @Binding var mode: RecipeScaleMode
    @Binding var amountText: String
    let amountHint: String

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if hasCookedWeight {
                LedgerSegmentedRange(
                    selection: $mode,
                    options: [RecipeScaleMode.servings, .grams],
                    label: { $0 == .grams ? L10n.logByWeight : L10n.logByServings },
                    accessibilityLabel: L10n.amount
                )
            }
            VStack(alignment: .leading, spacing: 0) {
                LedgerSectionHeader(L10n.amount)
                LedgerFieldRow(L10n.amount, supportingText: amountHint, fieldWidth: 104) {
                    TextField("", text: $amountText)
                        .keyboardType(.decimalPad)
                        .multilineTextAlignment(.trailing)
                        .ledgerType(.rowValueLarge)
                        .accessibilityLabel(L10n.amount)
                }
                .ledgerDivider()
            }
        }
    }
}
